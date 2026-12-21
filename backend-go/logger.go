package main

import (
	"fmt"
	"net/http"
	"os"
	"time"
)

var logLevel string

func initLogger(mode string) {
	if mode == "prod" {
		logLevel = "info" // show info+warn+error in prod too
	} else {
		logLevel = "info"
	}
}

func logInfo(format string, args ...any) {
	log("INFO", format, args...)
}

func logWarn(format string, args ...any) {
	log("WARN", format, args...)
}

func logError(format string, args ...any) {
	log("ERROR", format, args...)
}

func log(level, format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	fmt.Fprintf(os.Stdout, "[%s] [%s] %s\n", time.Now().Format("2006-01-02 15:04:05"), level, msg)
}

// requestLogger wraps a handler and logs method, path, IP, status, and duration
func requestLogger(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rw := &responseWriter{ResponseWriter: w, status: http.StatusOK}
		next(rw, r)
		logInfo("REQUEST %s %s | ip=%s status=%d duration=%s",
			r.Method, r.URL.Path, getIP(r), rw.status, time.Since(start).Round(time.Millisecond))
	}
}

type responseWriter struct {
	http.ResponseWriter
	status int
}

func (rw *responseWriter) WriteHeader(code int) {
	rw.status = code
	rw.ResponseWriter.WriteHeader(code)
}
