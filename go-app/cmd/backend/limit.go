package main

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// limiter caps calls per client each minute, and all calls each day, so one visitor
// cannot use up a provider's free allowance.
type limiter struct {
	perMinute, perDay int
	now               func() time.Time

	mu          sync.Mutex
	minute, day time.Time
	clients     map[string]int
	today       int
}

func newLimiter(perMinute, perDay int) *limiter {
	return &limiter{perMinute: perMinute, perDay: perDay, now: time.Now, clients: map[string]int{}}
}

func (l *limiter) allow(client string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if minute := now.Truncate(time.Minute); !minute.Equal(l.minute) {
		l.minute = minute
		clear(l.clients)
	}
	if day := now.Truncate(24 * time.Hour); !day.Equal(l.day) {
		l.day, l.today = day, 0
	}
	if l.clients[client] >= l.perMinute || l.today >= l.perDay {
		return false
	}
	l.clients[client]++
	l.today++
	return true
}

// clientOf reads the address the frontend proxy appended. The backend is not published,
// so only that proxy can reach it.
func clientOf(r *http.Request) string {
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" {
		parts := strings.Split(forwarded, ",")
		return strings.TrimSpace(parts[len(parts)-1])
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// withLimits guards the routes that spend a provider's allowance. The daily caps sit
// inside TomTom's listed monthly free allowances.
func withLimits(next http.Handler) http.Handler {
	trips, tiles, stations := newLimiter(30, 600), newLimiter(600, 6000), newLimiter(20, 80)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var l *limiter
		switch {
		case r.URL.Path == "/api/trip":
			l = trips
		case r.URL.Path == "/api/stations":
			l = stations
		case strings.HasPrefix(r.URL.Path, "/api/traffic/"):
			l = tiles
		}
		if l != nil && !l.allow(clientOf(r)) {
			w.Header().Set("Retry-After", "60")
			reject(w, http.StatusTooManyRequests, "Too many requests. Wait a minute and try again.")
			return
		}
		next.ServeHTTP(w, r)
	})
}
