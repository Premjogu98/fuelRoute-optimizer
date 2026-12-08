package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// Synthetic reply, not real TomTom data.
func TestStations(t *testing.T) {
	api := handler(map[string]router{"tomtom": fakeTomTom(200,
		`{"results":[{"poi":{"name":"Test Fuel"},"address":{"freeformAddress":"Test Road"},"position":{"lat":1,"lon":2}}]}`)})
	for path, want := range map[string]int{"/api/stations?lat=1&lng=2": 200, "/api/stations?lat=NaN&lng=2": 400, "/api/stations": 400} {
		res := httptest.NewRecorder()
		api.ServeHTTP(res, httptest.NewRequest(http.MethodGet, path, nil))
		if res.Code != want {
			t.Fatalf("%s: got %d %s", path, res.Code, res.Body)
		}
		if want == 200 && !strings.Contains(res.Body.String(), `"name":"Test Fuel"`) {
			t.Fatalf("unexpected body %s", res.Body)
		}
	}
}

func TestLimiter(t *testing.T) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	l := newLimiter(2, 3)
	l.now = func() time.Time { return now }
	if !l.allow("a") || !l.allow("a") || l.allow("a") {
		t.Fatal("a client gets two calls a minute")
	}
	if !l.allow("b") || l.allow("c") {
		t.Fatal("everyone shares three calls a day")
	}
	now = now.Add(24 * time.Hour)
	if !l.allow("a") {
		t.Fatal("the next day starts again")
	}
}

func TestLimitsApplyToProviderRoutesOnly(t *testing.T) {
	api := withLimits(handler(map[string]router{}))
	status := func(path string) int {
		res := httptest.NewRecorder()
		api.ServeHTTP(res, httptest.NewRequest(http.MethodPost, path, strings.NewReader("{}")))
		return res.Code
	}
	for range 30 {
		status("/api/trip")
	}
	if got := status("/api/trip"); got != http.StatusTooManyRequests {
		t.Fatalf("the 31st trip got %d", got)
	}
	if got := status("/api/health"); got == http.StatusTooManyRequests {
		t.Fatal("health checks are not limited")
	}
}
