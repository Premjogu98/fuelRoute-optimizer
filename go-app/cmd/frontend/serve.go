package main

import (
	"bytes"
	"compress/gzip"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"
)

func acceptsGzip(r *http.Request) bool {
	for _, part := range strings.Split(r.Header.Get("Accept-Encoding"), ",") {
		name, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		if name == "gzip" {
			return strings.ReplaceAll(params, " ", "") != "q=0"
		}
	}
	return false
}

func compress(data []byte, level int) ([]byte, error) {
	var out bytes.Buffer
	writer, err := gzip.NewWriterLevel(&out, level)
	if err != nil {
		return nil, err
	}
	if _, err := writer.Write(data); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// static serves the built frontend. Text files are compressed once at startup.
// Vite puts a content hash in every name under assets/, so those never change.
func static(web fs.FS) (http.Handler, error) {
	zipped := map[string][]byte{}
	err := fs.WalkDir(web, ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		switch path.Ext(name) {
		case ".html", ".js", ".css", ".svg", ".txt":
			data, err := fs.ReadFile(web, name)
			if err != nil {
				return err
			}
			zipped[name], err = compress(data, gzip.BestCompression)
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	files := http.FileServerFS(web)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		if _, err := fs.Stat(web, name); err == nil {
			cache := "no-cache"
			if strings.HasPrefix(name, "assets/") {
				cache = "public, max-age=31536000, immutable"
			} else if path.Ext(name) == ".woff2" {
				cache = "public, max-age=86400"
			}
			w.Header().Set("Cache-Control", cache)
		}
		data, ok := zipped[name]
		if !ok {
			files.ServeHTTP(w, r)
			return
		}
		w.Header().Add("Vary", "Accept-Encoding")
		if !acceptsGzip(r) {
			files.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
	}), nil
}

// gzipResponse compresses proxied API replies, whose route geometry can be large.
func gzipResponse(res *http.Response) error {
	res.Header.Add("Vary", "Accept-Encoding")
	if !acceptsGzip(res.Request) || res.Header.Get("Content-Encoding") != "" ||
		res.Header.Get("Content-Type") == "image/png" {
		return nil
	}
	data, err := io.ReadAll(res.Body)
	if err != nil {
		return err
	}
	if err := res.Body.Close(); err != nil {
		return err
	}
	if len(data) >= 1024 {
		if data, err = compress(data, gzip.BestSpeed); err != nil {
			return err
		}
		res.Header.Set("Content-Encoding", "gzip")
	}
	res.Body = io.NopCloser(bytes.NewReader(data))
	res.ContentLength = int64(len(data))
	res.Header.Set("Content-Length", strconv.Itoa(len(data)))
	return nil
}

// The page may load only itself, the map tiles and place search. MapLibre needs blob workers.
const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob: https://tiles.openfreemap.org; font-src 'self'; worker-src blob:; " +
	"connect-src 'self' https://tiles.openfreemap.org https://photon.komoot.io; " +
	"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"

func secure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header := w.Header()
		header.Set("Content-Security-Policy", policy)
		header.Set("X-Content-Type-Options", "nosniff")
		header.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		header.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		next.ServeHTTP(w, r)
	})
}
