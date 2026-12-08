package main

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strconv"
)

type station struct {
	Name    string  `json:"name"`
	Address string  `json:"address"`
	Lat     float64 `json:"lat"`
	Lng     float64 `json:"lng"`
}

// stations lists petrol stations around a point, using TomTom's petrol station category.
func (p tomtomRouter) stations(w http.ResponseWriter, r *http.Request) {
	lat, latErr := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	lng, lngErr := strconv.ParseFloat(r.URL.Query().Get("lng"), 64)
	if latErr != nil || lngErr != nil || !(math.Abs(lat) <= 90) || !(math.Abs(lng) <= 180) {
		reject(w, http.StatusBadRequest, "Enter a valid latitude and longitude.")
		return
	}
	found, err := p.nearby(r, lat, lng)
	if err != nil {
		reject(w, http.StatusBadGateway, "Petrol station search is unavailable right now.")
		return
	}
	send(w, http.StatusOK, map[string]any{"stations": found})
}

func (p tomtomRouter) nearby(r *http.Request, lat, lng float64) ([]station, error) {
	address := fmt.Sprintf("https://api.tomtom.com/search/2/nearbySearch/.json?lat=%.5f&lon=%.5f&radius=8000&categorySet=7311&limit=50&key=%s",
		lat, lng, url.QueryEscape(p.key))
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, address, nil)
	if err != nil {
		return nil, errors.New("could not build the station request")
	}
	var data struct {
		Results []struct {
			Poi      struct{ Name string }
			Address  struct{ FreeformAddress string }
			Position struct{ Lat, Lon float64 }
		}
	}
	status, err := fetchJSON(p.client, req, &data)
	if err != nil || status != http.StatusOK {
		return nil, errors.New("station search failed")
	}
	found := []station{}
	for _, item := range data.Results {
		found = append(found, station{item.Poi.Name, item.Address.FreeformAddress, item.Position.Lat, item.Position.Lon})
	}
	return found, nil
}
