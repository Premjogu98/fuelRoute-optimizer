package main

import (
	"embed"
	"io/fs"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"time"
)

//go:embed web/*
var assets embed.FS

func main() {
	upstream := os.Getenv("BACKEND_URL")
	if upstream == "" {
		upstream = "http://backend:8080"
	}
	target, err := url.Parse(upstream)
	if err != nil || target.Host == "" || (target.Scheme != "http" && target.Scheme != "https") {
		log.Fatal("BACKEND_URL must be an HTTP URL")
	}
	proxy := &httputil.ReverseProxy{
		Rewrite: func(req *httputil.ProxyRequest) {
			req.SetURL(target)
			req.SetXForwarded()
		},
		ModifyResponse: gzipResponse,
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, err error) {
			log.Printf("backend unavailable: %v", err)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":"The calculator backend is unavailable."}`))
		},
	}
	web, err := fs.Sub(assets, "web")
	if err != nil {
		log.Fatal(err)
	}
	files, err := static(web)
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("GET /api/health", proxy)
	mux.Handle("GET /api/options", proxy)
	mux.Handle("POST /api/trip", proxy)
	mux.Handle("GET /api/traffic/", proxy)
	mux.Handle("GET /api/stations", proxy)
	mux.Handle("GET /", files)
	server := &http.Server{
		Addr: ":8080", Handler: secure(mux), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 10 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Printf("frontend listening on %s", server.Addr)
	if err := serve(server); err != nil {
		log.Fatal(err)
	}
}
