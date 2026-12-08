package main

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// The replies below are synthetic fixtures, not real TomTom data.
func fakeTomTom(status int, body string) tomtomRouter {
	return tomtomRouter{key: "test-key", client: &http.Client{Transport: fakeTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Get("key") != "test-key" {
			status = http.StatusForbidden
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}, nil
	})}}
}

func TestTomTomRoute(t *testing.T) {
	got, err := fakeTomTom(200, `{"routes":[{"summary":{"lengthInMeters":1000,"travelTimeInSeconds":90,"trafficDelayInSeconds":30,"noTrafficTravelTimeInSeconds":60},"legs":[{"points":[{"latitude":1,"longitude":2},{"latitude":3,"longitude":4}]}],"sections":[{"sectionType":"TRAFFIC","startPointIndex":0,"endPointIndex":1,"magnitudeOfDelay":2,"delayInSeconds":30},{"sectionType":"TRAFFIC","startPointIndex":0,"endPointIndex":9}]}]}`).
		route(context.Background(), coordinate{1, 2}, coordinate{3, 4})
	if err != nil {
		t.Fatal(err)
	}
	if got.Meters != 1000 || *got.DelaySeconds != 30 || len(got.Jams) != 1 || string(got.Geometry) != `{"coordinates":[[2,1],[4,3]],"type":"LineString"}` {
		t.Fatalf("unexpected route: %+v %s", got, got.Geometry)
	}
}

func TestTomTomRefusal(t *testing.T) {
	_, err := fakeTomTom(403, `<h1>Forbidden</h1>`).route(context.Background(), coordinate{1, 2}, coordinate{3, 4})
	if err == nil || !strings.Contains(err.Error(), "API key") {
		t.Fatalf("expected a key message, got %v", err)
	}
}

func TestTomTomErrorsHideTheKey(t *testing.T) {
	router := tomtomRouter{key: "test-key", client: &http.Client{Transport: fakeTransport(func(*http.Request) (*http.Response, error) {
		return nil, io.ErrUnexpectedEOF
	})}}
	_, err := router.route(context.Background(), coordinate{1, 2}, coordinate{3, 4})
	if err == nil || strings.Contains(err.Error(), "test-key") {
		t.Fatalf("error must exist without the key: %v", err)
	}
}
