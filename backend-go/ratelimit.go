package main

import (
	"net"
	"net/http"
	"sync"
	"time"
)

// Allow 10 requests per IP per minute
const (
	rateLimitMax    = 10
	rateLimitWindow = time.Minute
)

type ipEntry struct {
	mu        sync.Mutex
	count     int
	windowEnd time.Time
}

var ipMap sync.Map // map[string]*ipEntry

func getIP(r *http.Request) string {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	// respect X-Forwarded-For if behind a proxy/nginx
	if fwd := r.Header.Get("X-Forwarded-For"); fwd != "" {
		ip = fwd
	}
	return ip
}

func isRateLimited(r *http.Request) bool {
	ip := getIP(r)
	now := time.Now()

	val, _ := ipMap.LoadOrStore(ip, &ipEntry{windowEnd: now.Add(rateLimitWindow)})
	entry := val.(*ipEntry)

	entry.mu.Lock()
	defer entry.mu.Unlock()

	if now.After(entry.windowEnd) {
		entry.count = 0
		entry.windowEnd = now.Add(rateLimitWindow)
	}

	entry.count++
	return entry.count > rateLimitMax
}
