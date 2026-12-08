package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const maxReply = 8 << 20

type route struct {
	Source          string          `json:"source"`
	Meters          float64         `json:"-"`
	DurationSeconds float64         `json:"duration_seconds"`
	StaticSeconds   *float64        `json:"no_traffic_seconds,omitempty"`
	Geometry        json.RawMessage `json:"geometry,omitempty"`
	DelaySeconds    *float64        `json:"traffic_delay_seconds,omitempty"`
	Jams            []jam           `json:"traffic_sections,omitempty"`
}

// jam is a delayed stretch, given as positions in the route's coordinate list.
type jam struct {
	From      int     `json:"from"`
	To        int     `json:"to"`
	Magnitude int     `json:"magnitude"`
	Delay     float64 `json:"delay_seconds"`
}

type cachedRoute struct {
	route   route
	expires time.Time
}

type osrmRouter struct {
	client *http.Client
	base   string
	mu     sync.Mutex
	last   time.Time
	cache  map[string]cachedRoute
}

func newOSRM(client *http.Client, base string) *osrmRouter {
	return &osrmRouter{client: client, base: strings.TrimRight(base, "/"), cache: make(map[string]cachedRoute)}
}

func fetchJSON(client *http.Client, req *http.Request, dst any) (int, error) {
	req.Header.Set("User-Agent", "FuelRouteGo/1.0 (local fuel calculator)")
	req.Header.Set("Accept", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests || res.StatusCode == http.StatusServiceUnavailable {
		return res.StatusCode, &apiError{http.StatusServiceUnavailable, "The routing provider is busy. Try again shortly."}
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxReply+1))
	if err != nil {
		return res.StatusCode, err
	}
	if len(raw) > maxReply {
		return res.StatusCode, errors.New("routing response too large")
	}
	return res.StatusCode, json.Unmarshal(raw, dst)
}

func (p *osrmRouter) route(ctx context.Context, start, finish coordinate) (route, error) {
	if start == finish {
		return route{Source: "OSRM", Geometry: json.RawMessage(fmt.Sprintf(
			`{"type":"LineString","coordinates":[[%f,%f],[%f,%f]]}`, start.Lng, start.Lat, finish.Lng, finish.Lat,
		))}, nil
	}
	key := fmt.Sprintf("%.7f,%.7f;%.7f,%.7f", start.Lng, start.Lat, finish.Lng, finish.Lat)
	now := time.Now()
	p.mu.Lock()
	if cached, ok := p.cache[key]; ok && now.Before(cached.expires) {
		p.mu.Unlock()
		return cached.route, nil
	}
	if now.Sub(p.last) < time.Second {
		p.mu.Unlock()
		return route{}, &apiError{http.StatusTooManyRequests, "Standard routing allows one uncached request per second. Try again shortly."}
	}
	p.last = now
	p.mu.Unlock()

	url := p.base + "/route/v1/driving/" + key + "?overview=full&geometries=geojson&steps=false"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return route{}, err
	}
	var data struct {
		Code   string
		Routes []struct {
			Distance, Duration float64
			Geometry           json.RawMessage
		}
	}
	status, err := fetchJSON(p.client, req, &data)
	if err != nil {
		return route{}, err
	}
	if data.Code == "NoRoute" || data.Code == "NoSegment" {
		return route{}, &apiError{http.StatusUnprocessableEntity, "No driving route was found between those points."}
	}
	if status != http.StatusOK || data.Code != "Ok" || len(data.Routes) == 0 {
		return route{}, errors.New("invalid OSRM response")
	}
	got := data.Routes[0]
	if !validNumber(got.Distance) || !validNumber(got.Duration) || len(got.Geometry) <= 4 {
		return route{}, errors.New("invalid OSRM route")
	}
	result := route{Source: "OSRM", Meters: got.Distance, DurationSeconds: got.Duration, Geometry: got.Geometry}
	if len(result.Geometry) <= 512<<10 {
		p.mu.Lock()
		if len(p.cache) >= 64 {
			clear(p.cache)
		}
		p.cache[key] = cachedRoute{result, time.Now().Add(10 * time.Minute)}
		p.mu.Unlock()
	}
	return result, nil
}

type googleRouter struct {
	client *http.Client
	key    string
}

func (p googleRouter) route(ctx context.Context, start, finish coordinate) (route, error) {
	type latLng struct {
		Latitude  float64 `json:"latitude"`
		Longitude float64 `json:"longitude"`
	}
	type location struct {
		LatLng latLng `json:"latLng"`
	}
	type waypoint struct {
		Location location `json:"location"`
	}
	body := struct {
		Origin            waypoint `json:"origin"`
		Destination       waypoint `json:"destination"`
		TravelMode        string   `json:"travelMode"`
		RoutingPreference string   `json:"routingPreference"`
	}{
		Origin:      waypoint{location{latLng{start.Lat, start.Lng}}},
		Destination: waypoint{location{latLng{finish.Lat, finish.Lng}}},
		TravelMode:  "DRIVE", RoutingPreference: "TRAFFIC_AWARE",
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return route{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://routes.googleapis.com/directions/v2:computeRoutes", bytes.NewReader(raw))
	if err != nil {
		return route{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Goog-Api-Key", p.key)
	req.Header.Set("X-Goog-FieldMask", "routes.distanceMeters,routes.duration,routes.staticDuration")
	var data struct {
		Routes []struct {
			DistanceMeters           float64
			Duration, StaticDuration string
		}
	}
	status, err := fetchJSON(p.client, req, &data)
	if err != nil {
		return route{}, err
	}
	if status != http.StatusOK {
		return route{}, errors.New("Google Routes returned an error")
	}
	if len(data.Routes) == 0 {
		return route{}, &apiError{http.StatusUnprocessableEntity, "No driving route was found between those points."}
	}
	got := data.Routes[0]
	dur, durationErr := time.ParseDuration(got.Duration)
	static, staticErr := time.ParseDuration(got.StaticDuration)
	if durationErr != nil || staticErr != nil || dur < 0 || static < 0 || !validNumber(got.DistanceMeters) {
		return route{}, errors.New("invalid Google route")
	}
	withoutTraffic := static.Seconds()
	return route{
		Source: "Google Maps", Meters: got.DistanceMeters, DurationSeconds: dur.Seconds(), StaticSeconds: &withoutTraffic,
	}, nil
}

// tomtomRouter returns routes that account for current traffic. Results are not cached.
type tomtomRouter struct {
	client *http.Client
	key    string
}

func (p tomtomRouter) route(ctx context.Context, start, finish coordinate) (route, error) {
	address := fmt.Sprintf("https://api.tomtom.com/routing/1/calculateRoute/%.6f,%.6f:%.6f,%.6f/json?traffic=true&travelMode=car&computeTravelTimeFor=all&sectionType=traffic",
		start.Lat, start.Lng, finish.Lat, finish.Lng)
	// This API version reads the key only from the query string.
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address+"&key="+url.QueryEscape(p.key), nil)
	if err != nil {
		return route{}, errors.New("could not build the TomTom request")
	}
	var data struct {
		Routes []struct {
			Summary struct {
				LengthInMeters, TravelTimeInSeconds, TrafficDelayInSeconds, NoTrafficTravelTimeInSeconds float64
			}
			Legs []struct {
				Points []struct{ Latitude, Longitude float64 }
			}
			Sections []struct {
				SectionType                                      string
				StartPointIndex, EndPointIndex, MagnitudeOfDelay int
				DelayInSeconds                                   float64
			}
		}
		DetailedError struct{ Code string }
	}
	status, err := fetchJSON(p.client, req, &data)
	if status == http.StatusForbidden || status == http.StatusUnauthorized {
		return route{}, &apiError{http.StatusBadGateway, "TomTom refused the request. Check the API key and its monthly allowance, or use standard routing."}
	}
	if err != nil {
		// Transport errors quote the URL, which holds the key.
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return route{}, err
	}
	if status == http.StatusBadRequest && (data.DetailedError.Code == "NO_ROUTE_FOUND" || data.DetailedError.Code == "MAP_MATCHING_FAILURE") {
		return route{}, &apiError{http.StatusUnprocessableEntity, "No driving route was found between those points."}
	}
	if status != http.StatusOK || len(data.Routes) == 0 {
		return route{}, errors.New("TomTom returned an error")
	}
	got := data.Routes[0]
	var line [][2]float64
	for _, leg := range got.Legs {
		for _, point := range leg.Points {
			line = append(line, [2]float64{point.Longitude, point.Latitude})
		}
	}
	sum := got.Summary
	if len(line) < 2 || !validNumber(sum.LengthInMeters) || !validNumber(sum.TravelTimeInSeconds) ||
		!validNumber(sum.TrafficDelayInSeconds) || !validNumber(sum.NoTrafficTravelTimeInSeconds) {
		return route{}, errors.New("invalid TomTom route")
	}
	var jams []jam
	for _, s := range got.Sections {
		if s.SectionType == "TRAFFIC" && s.StartPointIndex >= 0 && s.EndPointIndex > s.StartPointIndex && s.EndPointIndex < len(line) {
			jams = append(jams, jam{s.StartPointIndex, s.EndPointIndex, s.MagnitudeOfDelay, s.DelayInSeconds})
		}
	}
	geometry, err := json.Marshal(map[string]any{"type": "LineString", "coordinates": line})
	if err != nil {
		return route{}, err
	}
	return route{
		Source: "TomTom live traffic", Meters: sum.LengthInMeters, DurationSeconds: sum.TravelTimeInSeconds,
		StaticSeconds: &sum.NoTrafficTravelTimeInSeconds, DelaySeconds: &sum.TrafficDelayInSeconds, Geometry: geometry, Jams: jams,
	}, nil
}

// tile fetches one traffic flow picture. The browser never sees the key.
func (p tomtomRouter) tile(w http.ResponseWriter, r *http.Request) {
	z, zErr := strconv.Atoi(r.PathValue("z"))
	x, xErr := strconv.Atoi(r.PathValue("x"))
	y, yErr := strconv.Atoi(r.PathValue("y"))
	if zErr != nil || xErr != nil || yErr != nil || z < 0 || z > 22 || x < 0 || y < 0 || x >= 1<<z || y >= 1<<z {
		reject(w, http.StatusBadRequest, "That map tile does not exist.")
		return
	}
	address := fmt.Sprintf("https://api.tomtom.com/traffic/map/4/tile/flow/relative0/%d/%d/%d.png?key=%s", z, x, y, url.QueryEscape(p.key))
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, address, nil)
	if err != nil {
		reject(w, http.StatusBadGateway, "Traffic is unavailable.")
		return
	}
	res, err := p.client.Do(req)
	if err != nil {
		reject(w, http.StatusBadGateway, "Traffic is unavailable.")
		return
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK || res.Header.Get("Content-Type") != "image/png" {
		reject(w, http.StatusBadGateway, "Traffic is unavailable.")
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "private, max-age=60")
	_, _ = io.Copy(w, io.LimitReader(res.Body, 1<<20))
}

func validNumber(value float64) bool {
	return value >= 0 && !math.IsInf(value, 0)
}
