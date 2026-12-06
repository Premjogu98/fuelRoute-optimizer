package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

const testTrip = `{"start":{"lat":34,"lng":-118},"finish":{"lat":32,"lng":-117},"mpg":10,"fuel_in_tank_gallons":12,"tank_capacity_gallons":50,"reserve_gallons":3}`

type fixedRouter struct{ meters float64 }

func (f fixedRouter) route(context.Context, coordinate, coordinate) (route, error) {
	return route{Source: "test", Meters: f.meters}, nil
}

func TestCalculateTrip(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/trip", strings.NewReader(testTrip))
	w := httptest.NewRecorder()
	handler(map[string]router{"osrm": fixedRouter{280 * metersPerMile}}).ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatal(w.Code, w.Body.String())
	}
	var got tripResponse
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.DistanceMiles != 280 || got.Fuel.Consumption != 28 || got.Fuel.ToBuy != 19 || got.Fuel.StopNeeded {
		t.Fatalf("unexpected trip: %+v", got)
	}
}

func TestIdlingAndTankCapacity(t *testing.T) {
	inTank := 12.0
	got := estimate(490*metersPerMile, tripRequest{
		MPG: 10, Capacity: 50, InTank: &inTank, Reserve: 3, IdleMinutes: 30, IdleGPH: 2,
	})
	if got.Driving != 49 || got.Idling != 1 || got.Consumption != 50 || got.ToBuy != 41 || !got.StopNeeded {
		t.Fatalf("unexpected estimate: %+v", got)
	}
}

func TestCalculateTripCost(t *testing.T) {
	app := handler(map[string]router{"osrm": fixedRouter{280 * metersPerMile}})
	pricedTrip := strings.TrimSuffix(testTrip, "}") + `,"fuel_price":{"currency":"INR","per_gallon":378.5411784}}`
	w := httptest.NewRecorder()
	app.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/trip", strings.NewReader(pricedTrip)))
	if w.Code != http.StatusOK {
		t.Fatal(w.Code, w.Body.String())
	}
	var got tripResponse
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Cost == nil || got.Cost.Currency != "INR" || got.Cost.FuelConsumedCost != 10599.15 || got.Cost.FuelPurchaseCost != 7192.28 {
		t.Fatalf("unexpected trip costs: %+v", got.Cost)
	}
}

func TestInvalidRequests(t *testing.T) {
	app := handler(map[string]router{"osrm": fixedRouter{280 * metersPerMile}})
	cases := []string{
		`{}`, testTrip + `{}`,
		strings.Replace(testTrip, `"lat":34`, `"lat":95`, 1),
		strings.Replace(testTrip, `"fuel_in_tank_gallons":12`, `"fuel_in_tank_gallons":51`, 1),
		strings.Replace(testTrip, `"reserve_gallons":3`, `"idle_minutes":15`, 1),
		strings.TrimSuffix(testTrip, "}") + `,"fuel_price":{"currency":"INR","per_gallon":-1}}`,
	}
	for _, body := range cases {
		w := httptest.NewRecorder()
		app.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/trip", strings.NewReader(body)))
		if w.Code != http.StatusBadRequest {
			t.Fatalf("invalid body returned %d: %s", w.Code, body)
		}
	}
}

func TestConcurrentRequestsShareWarmRoute(t *testing.T) {
	var upstreamCalls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalls.Add(1)
		if !strings.Contains(r.URL.Path, "-118.0000000,34.0000000;-117.0000000,32.0000000") {
			t.Errorf("unexpected coordinates: %s", r.URL.Path)
		}
		_, _ = io.WriteString(w, `{"code":"Ok","routes":[{"distance":450616.32,"duration":10000,"geometry":{"type":"LineString","coordinates":[[-118,34],[-117,32]]}}]}`)
	}))
	defer upstream.Close()
	app := handler(map[string]router{"osrm": newOSRM(upstream.Client(), upstream.URL)})
	request := func() {
		w := httptest.NewRecorder()
		app.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/trip", strings.NewReader(testTrip)))
		if w.Code != http.StatusOK {
			t.Errorf("request returned %d: %s", w.Code, w.Body.String())
		}
	}
	request()
	var requests sync.WaitGroup
	for range 64 {
		requests.Add(1)
		go func() {
			defer requests.Done()
			request()
		}()
	}
	requests.Wait()
	if count := upstreamCalls.Load(); count != 1 {
		t.Fatalf("upstream called %d times", count)
	}
}

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }

func TestGoogleTraffic(t *testing.T) {
	client := &http.Client{Transport: transportFunc(func(req *http.Request) (*http.Response, error) {
		if req.Host != "routes.googleapis.com" || req.Header.Get("X-Goog-Api-Key") != "test-key" {
			t.Fatalf("bad provider request: %s", req.URL)
		}
		data, err := io.ReadAll(req.Body)
		if err != nil || !strings.Contains(string(data), `"routingPreference":"TRAFFIC_AWARE"`) {
			t.Fatalf("bad route options: %s", data)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(
			`{"routes":[{"distanceMeters":17000,"duration":"1200s","staticDuration":"970s"}]}`,
		))}, nil
	})}
	got, err := (googleRouter{client: client, key: "test-key"}).route(context.Background(), coordinate{34, -118}, coordinate{32, -117})
	if err != nil || got.DurationSeconds != 1200 || got.StaticSeconds == nil || *got.StaticSeconds != 970 || len(got.Geometry) != 0 {
		t.Fatalf("bad traffic result: %+v %v", got, err)
	}
}

func BenchmarkCalculateTrip(b *testing.B) {
	app := handler(map[string]router{"osrm": fixedRouter{280 * metersPerMile}})
	b.RunParallel(func(p *testing.PB) {
		for p.Next() {
			w := httptest.NewRecorder()
			app.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/trip", strings.NewReader(testTrip)))
			if w.Code != http.StatusOK {
				b.Error(w.Code)
			}
		}
	})
}
