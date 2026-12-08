package main

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestStaticCompressionAndCaching(t *testing.T) {
	body := strings.Repeat("console.log(1);", 200)
	handler, err := static(fstest.MapFS{
		"index.html":    {Data: []byte("<!doctype html>")},
		"assets/app.js": {Data: []byte(body)},
	})
	if err != nil {
		t.Fatal(err)
	}
	get := func(path, encoding string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Accept-Encoding", encoding)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		return w
	}

	zipped := get("/assets/app.js", "gzip, br")
	if zipped.Header().Get("Content-Encoding") != "gzip" || !strings.Contains(zipped.Header().Get("Cache-Control"), "immutable") ||
		!strings.Contains(zipped.Header().Get("Content-Type"), "javascript") {
		t.Fatalf("unexpected headers: %v", zipped.Header())
	}
	reader, err := gzip.NewReader(zipped.Body)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := io.ReadAll(reader); err != nil || string(got) != body {
		t.Fatal("compressed body does not match", err)
	}

	for _, encoding := range []string{"", "gzip;q=0"} {
		plain := get("/assets/app.js", encoding)
		if plain.Header().Get("Content-Encoding") != "" || plain.Body.String() != body {
			t.Fatalf("%q should get the plain file", encoding)
		}
	}
	if got := get("/", "gzip").Header().Get("Cache-Control"); got != "no-cache" {
		t.Fatalf("page cache header: %q", got)
	}
	if missing := get("/assets/gone.js", "gzip"); missing.Code != http.StatusNotFound || missing.Header().Get("Cache-Control") != "" {
		t.Fatal("missing files must not be cached")
	}
}

func TestProxyCompression(t *testing.T) {
	body := strings.Repeat("[72.8,19.0],", 500)
	req := httptest.NewRequest(http.MethodPost, "/api/trip", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	res := &http.Response{Request: req, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body))}
	if err := gzipResponse(res); err != nil {
		t.Fatal(err)
	}
	reader, err := gzip.NewReader(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := io.ReadAll(reader); err != nil || string(got) != body || res.ContentLength >= int64(len(body)) {
		t.Fatal("reply was not compressed correctly", err)
	}
}
