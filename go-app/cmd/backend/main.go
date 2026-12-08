package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"time"
)

const metersPerMile = 1609.344

type inputPoint struct {
	Lat *float64 `json:"lat"`
	Lng *float64 `json:"lng"`
}

type coordinate struct{ Lat, Lng float64 }

func (p inputPoint) parse() (coordinate, bool) {
	if p.Lat == nil || p.Lng == nil || math.Abs(*p.Lat) > 90 || math.Abs(*p.Lng) > 180 {
		return coordinate{}, false
	}
	return coordinate{*p.Lat, *p.Lng}, true
}

type tripRequest struct {
	Start       inputPoint `json:"start"`
	Finish      inputPoint `json:"finish"`
	MPG         float64    `json:"mpg"`
	InTank      *float64   `json:"fuel_in_tank_gallons"`
	Capacity    float64    `json:"tank_capacity_gallons"`
	Reserve     float64    `json:"reserve_gallons"`
	IdleMinutes float64    `json:"idle_minutes"`
	IdleGPH     float64    `json:"idle_gallons_per_hour"`
	Provider    string     `json:"provider"`
	Price       *fuelPrice `json:"fuel_price"`
}

type fuelEstimate struct {
	Driving     float64 `json:"driving_gallons"`
	Idling      float64 `json:"idling_gallons"`
	Consumption float64 `json:"consumption_gallons"`
	ToBuy       float64 `json:"gallons_to_buy"`
	Reserve     float64 `json:"reserve_gallons"`
	StopNeeded  bool    `json:"stop_needed_en_route"`
}

type fuelPrice struct {
	Currency  string  `json:"currency"`
	PerGallon float64 `json:"per_gallon"`
}

type tripCost struct {
	Currency         string  `json:"currency"`
	FuelConsumedCost float64 `json:"fuel_consumed_cost"`
	FuelPurchaseCost float64 `json:"fuel_purchase_cost"`
}

func (p *fuelPrice) estimate(fuel fuelEstimate) *tripCost {
	if p == nil {
		return nil
	}
	return &tripCost{
		Currency:         p.Currency,
		FuelConsumedCost: math.Round(fuel.Consumption*p.PerGallon*100) / 100,
		FuelPurchaseCost: math.Round(fuel.ToBuy*p.PerGallon*100) / 100,
	}
}

func estimate(distanceMeters float64, req tripRequest) fuelEstimate {
	driving := distanceMeters / metersPerMile / req.MPG
	idling := req.IdleMinutes / 60 * req.IdleGPH
	total := driving + idling
	return fuelEstimate{
		Driving: driving, Idling: idling, Consumption: total, Reserve: req.Reserve,
		ToBuy: math.Max(0, total+req.Reserve-*req.InTank), StopNeeded: total+req.Reserve > req.Capacity,
	}
}

type router interface {
	route(context.Context, coordinate, coordinate) (route, error)
}

type tripResponse struct {
	DistanceMiles float64      `json:"distance_miles"`
	Route         route        `json:"route"`
	Fuel          fuelEstimate `json:"fuel"`
	Cost          *tripCost    `json:"cost,omitempty"`
}

type apiError struct {
	Status  int
	Message string
}

func (err *apiError) Error() string { return err.Message }

func send(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("write response: %v", err)
	}
}

func reject(w http.ResponseWriter, status int, message string) {
	send(w, status, map[string]string{"error": message})
}

func handler(providers map[string]router) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		send(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/options", func(w http.ResponseWriter, _ *http.Request) {
		send(w, http.StatusOK, map[string]bool{
			"google_traffic": providers["google"] != nil, "tomtom_traffic": providers["tomtom"] != nil, "stations": providers["tomtom"] != nil,
		})
	})
	if tomtom, ok := providers["tomtom"].(tomtomRouter); ok {
		mux.HandleFunc("GET /api/traffic/{z}/{x}/{y}", tomtom.tile)
		mux.HandleFunc("GET /api/stations", tomtom.stations)
	}
	mux.HandleFunc("POST /api/trip", func(w http.ResponseWriter, r *http.Request) {
		defer r.Body.Close()
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		decoder.DisallowUnknownFields()
		var req tripRequest
		if err := decoder.Decode(&req); err != nil || decoder.Decode(new(any)) != io.EOF {
			reject(w, http.StatusBadRequest, "Send a single JSON object with the trip inputs.")
			return
		}
		start, startOK := req.Start.parse()
		finish, finishOK := req.Finish.parse()
		if !startOK || !finishOK {
			reject(w, http.StatusBadRequest, "Enter valid latitude and longitude for both points.")
			return
		}
		if req.MPG < 1 || req.MPG > 200 || req.Capacity <= 0 || req.Capacity > 1000 ||
			req.InTank == nil || *req.InTank < 0 || *req.InTank > req.Capacity ||
			req.Reserve < 0 || req.Reserve > req.Capacity {
			reject(w, http.StatusBadRequest, "Enter 1–200 mpg, a tank capacity, and fuel levels within that capacity.")
			return
		}
		if req.IdleMinutes < 0 || req.IdleMinutes > 1440 || req.IdleGPH < 0 || req.IdleGPH > 20 ||
			(req.IdleMinutes > 0 && req.IdleGPH == 0) {
			reject(w, http.StatusBadRequest, "Enter a positive burn rate if you include idling time.")
			return
		}
		if req.Price != nil && (req.Price.PerGallon < 0 || req.Price.PerGallon > 1_000_000 ||
			(req.Price.Currency != "INR" && req.Price.Currency != "USD")) {
			reject(w, http.StatusBadRequest, "Enter a valid nonnegative fuel price in INR or USD.")
			return
		}
		if req.Provider == "" {
			req.Provider = "osrm"
		}
		if req.Provider != "osrm" && req.Provider != "google" && req.Provider != "tomtom" {
			reject(w, http.StatusBadRequest, "Choose standard routing or live traffic.")
			return
		}
		provider := providers[req.Provider]
		if provider == nil {
			reject(w, http.StatusServiceUnavailable, "That live traffic provider is not configured on the server.")
			return
		}
		result, err := provider.route(r.Context(), start, finish)
		var providerErr *apiError
		switch {
		case errors.As(err, &providerErr):
			reject(w, providerErr.Status, providerErr.Message)
		case errors.Is(err, context.DeadlineExceeded):
			reject(w, http.StatusGatewayTimeout, "The routing provider timed out.")
		case err != nil:
			reject(w, http.StatusBadGateway, "The routing provider could not return a valid route.")
		default:
			fuel := estimate(result.Meters, req)
			send(w, http.StatusOK, tripResponse{result.Meters / metersPerMile, result, fuel, req.Price.estimate(fuel)})
		}
	})
	return mux
}

func main() {
	base := os.Getenv("OSRM_URL")
	if base == "" {
		base = "https://routing.openstreetmap.de/routed-car"
	}
	client := &http.Client{
		Timeout: 12 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	providers := map[string]router{"osrm": newOSRM(client, base)}
	if key := os.Getenv("GOOGLE_ROUTES_KEY"); key != "" {
		providers["google"] = googleRouter{client: client, key: key}
	}
	if key := os.Getenv("TOMTOM_API_KEY"); key != "" {
		providers["tomtom"] = tomtomRouter{client: client, key: key}
	}
	server := &http.Server{
		Addr: ":8080", Handler: withLimits(handler(providers)),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 16 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Printf("backend listening on %s", server.Addr)
	if err := serve(server); err != nil {
		log.Fatal(err)
	}
}
