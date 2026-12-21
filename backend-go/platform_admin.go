package main

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

type platformTarget struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Env        string `json:"env"`
	PublicURL  string `json:"publicUrl"`
	BackendURL string `json:"-"`
	IsLocal    bool   `json:"-"`
}

type platformAppStatus struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Env         string `json:"env"`
	PublicURL   string `json:"publicUrl"`
	Reachable   bool   `json:"reachable"`
	Maintenance bool   `json:"maintenance"`
	Message     string `json:"message,omitempty"`
	UpdatedBy   string `json:"updatedBy,omitempty"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
	Error       string `json:"error,omitempty"`
}

type platformSyncResult struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Env       string `json:"env,omitempty"`
	Success   bool   `json:"success"`
	Error     string `json:"error,omitempty"`
	Reachable bool   `json:"reachable"`
}

var platformHTTPClient = &http.Client{
	Timeout: 25 * time.Second,
}

func platformSyncSecret() string {
	if v := strings.TrimSpace(os.Getenv("PLATFORM_SYNC_SECRET")); v != "" {
		return v
	}
	return "parikshith-platform-sync-2026-internal-key"
}

func isValidPlatformSyncRequest(r *http.Request) bool {
	provided := strings.TrimSpace(r.Header.Get("X-Platform-Sync-Key"))
	expected := platformSyncSecret()
	if provided == "" || len(provided) != len(expected) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(provided), []byte(expected)) == 1
}

func isRenderDeployment(r *http.Request) bool {
	if strings.TrimSpace(os.Getenv("RENDER")) != "" || strings.TrimSpace(os.Getenv("RENDER_SERVICE_ID")) != "" {
		return true
	}
	if r != nil {
		if strings.Contains(strings.ToLower(r.Host), "onrender.com") ||
			strings.Contains(strings.ToLower(r.Header.Get("Origin")), "onrender.com") {
			return true
		}
	}
	return false
}

func isLocalhostRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	host := strings.ToLower(r.Host)
	origin := strings.ToLower(r.Header.Get("Origin"))
	return strings.Contains(host, "localhost") || strings.Contains(host, "127.0.0.1") ||
		strings.Contains(origin, "localhost") || strings.Contains(origin, "127.0.0.1")
}

func resolvePlatformEnv(requestedEnv string, r *http.Request) string {
	switch strings.ToLower(strings.TrimSpace(requestedEnv)) {
	case "duckdns", "oci":
		return "duckdns"
	case "render":
		return "render"
	case "all", "both":
		return "all"
	default:
		if isRenderDeployment(r) {
			return "render"
		}
		return "duckdns"
	}
}

func getEnvTargets(env string, r *http.Request) []platformTarget {
	runningOnRender := isRenderDeployment(r)
	useLocal := isLocalhostRequest(r)

	sdsOverride := strings.TrimRight(strings.TrimSpace(os.Getenv("SDS_BACKEND_URL")), "/")
	rcaOverride := strings.TrimRight(strings.TrimSpace(os.Getenv("RCA_BACKEND_URL")), "/")
	adsOverride := strings.TrimRight(strings.TrimSpace(os.Getenv("ADS_BACKEND_URL")), "/")

	if env == "render" {
		ipBackend := "https://interview-pal-api.onrender.com"
		if runningOnRender {
			ipBackend = ""
		}
		sdsBackend := "https://system-design-backend.onrender.com"
		if sdsOverride != "" {
			sdsBackend = sdsOverride
		}
		rcaBackend := "https://rca-analysis-api.onrender.com"
		if rcaOverride != "" {
			rcaBackend = rcaOverride
		}
		adsBackend := "https://api-design-api.onrender.com"
		if adsOverride != "" {
			adsBackend = adsOverride
		}

		return []platformTarget{
			{
				ID:         "interview-pal",
				Name:       "InterviewPal",
				Env:        "render",
				PublicURL:  "https://interview-pal.onrender.com",
				BackendURL: ipBackend,
				IsLocal:    runningOnRender,
			},
			{
				ID:         "system-design",
				Name:       "Visual System Design Simulator",
				Env:        "render",
				PublicURL:  "https://systems-designs.onrender.com",
				BackendURL: sdsBackend,
			},
			{
				ID:         "rca-simulator",
				Name:       "RCA Analysis Studio",
				Env:        "render",
				PublicURL:  "https://rca-analysis-studio.onrender.com",
				BackendURL: rcaBackend,
			},
			{
				ID:         "api-design-studio",
				Name:       "API Design Studio",
				Env:        "render",
				PublicURL:  "https://api-design-studio.onrender.com",
				BackendURL: adsBackend,
			},
		}
	}

	// Default: "duckdns" (OCI) or local dev
	ipPublic := "https://interview-pal.duckdns.org"
	sdsPublic := "https://system-design.duckdns.org"
	rcaPublic := "https://rca-analysis-studio.duckdns.org"
	adsPublic := "https://api-design-studio.duckdns.org"

	ipIsLocal := !runningOnRender
	ipBackend := "https://interview-pal-backend.duckdns.org"
	if ipIsLocal {
		ipBackend = ""
	}
	sdsBackend := "http://127.0.0.1:8085"
	rcaBackend := "http://127.0.0.1:8086"
	adsBackend := "http://127.0.0.1:8087"

	if runningOnRender {
		sdsBackend = "https://systemsdesign-backend.duckdns.org"
		rcaBackend = "https://rca-analysis-studio-backend.duckdns.org"
		adsBackend = "https://api-design-studio-backend.duckdns.org"
	} else if useLocal {
		ipPublic = "http://localhost:5174"
		sdsPublic = "http://localhost:5175"
		rcaPublic = "http://localhost:5173"
		adsPublic = "http://localhost:5176"
	}

	if sdsOverride != "" {
		sdsBackend = sdsOverride
	}
	if rcaOverride != "" {
		rcaBackend = rcaOverride
	}
	if adsOverride != "" {
		adsBackend = adsOverride
	}

	return []platformTarget{
		{
			ID:         "interview-pal",
			Name:       "InterviewPal",
			Env:        "duckdns",
			PublicURL:  ipPublic,
			BackendURL: ipBackend,
			IsLocal:    ipIsLocal,
		},
		{
			ID:         "system-design",
			Name:       "Visual System Design Simulator",
			Env:        "duckdns",
			PublicURL:  sdsPublic,
			BackendURL: sdsBackend,
		},
		{
			ID:         "rca-simulator",
			Name:       "RCA Analysis Studio",
			Env:        "duckdns",
			PublicURL:  rcaPublic,
			BackendURL: rcaBackend,
		},
		{
			ID:         "api-design-studio",
			Name:       "API Design Studio",
			Env:        "duckdns",
			PublicURL:  adsPublic,
			BackendURL: adsBackend,
		},
	}
}

func getPlatformTargetsForEnv(resolvedEnv string, r *http.Request) []platformTarget {
	if resolvedEnv == "all" {
		duck := getEnvTargets("duckdns", r)
		rend := getEnvTargets("render", r)
		return append(duck, rend...)
	}
	return getEnvTargets(resolvedEnv, r)
}

func fetchTargetMaintenanceStatus(target platformTarget) platformAppStatus {
	if target.IsLocal {
		maintenanceMu.RLock()
		st := platformAppStatus{
			ID:          target.ID,
			Name:        target.Name,
			Env:         target.Env,
			PublicURL:   target.PublicURL,
			Reachable:   true,
			Maintenance: isMaintenanceMode,
			Message:     maintenanceMessage,
			UpdatedBy:   maintenanceUpdatedBy,
			UpdatedAt:   maintenanceUpdatedAt,
		}
		maintenanceMu.RUnlock()
		return st
	}

	st := platformAppStatus{
		ID:        target.ID,
		Name:      target.Name,
		Env:       target.Env,
		PublicURL: target.PublicURL,
	}

	req, err := http.NewRequest(http.MethodGet, target.BackendURL+"/api/maintenance", nil)
	if err != nil {
		st.Error = err.Error()
		return st
	}
	resp, err := platformHTTPClient.Do(req)
	if err != nil {
		st.Error = err.Error()
		return st
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		st.Error = err.Error()
		return st
	}
	if resp.StatusCode >= 400 {
		st.Error = fmt.Sprintf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
		return st
	}

	var parsed struct {
		Maintenance bool   `json:"maintenance"`
		Message     string `json:"message"`
		UpdatedBy   string `json:"updatedBy"`
		UpdatedAt   string `json:"updatedAt"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		st.Error = "invalid JSON response"
		return st
	}

	st.Reachable = true
	st.Maintenance = parsed.Maintenance
	st.Message = parsed.Message
	st.UpdatedBy = parsed.UpdatedBy
	st.UpdatedAt = parsed.UpdatedAt
	return st
}

func postSiblingJSON(target platformTarget, path string, payload any, actorEmail string) platformSyncResult {
	res := platformSyncResult{
		ID:   target.ID,
		Name: target.Name,
		Env:  target.Env,
	}

	encoded, err := json.Marshal(payload)
	if err != nil {
		res.Error = err.Error()
		return res
	}

	req, err := http.NewRequest(http.MethodPost, target.BackendURL+path, bytes.NewReader(encoded))
	if err != nil {
		res.Error = err.Error()
		return res
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Platform-Sync-Key", platformSyncSecret())
	if strings.TrimSpace(actorEmail) != "" {
		req.Header.Set("X-Actor-Email", actorEmail)
	}

	resp, err := platformHTTPClient.Do(req)
	if err != nil {
		res.Error = err.Error()
		return res
	}
	defer resp.Body.Close()

	res.Reachable = true
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		res.Error = fmt.Sprintf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
		return res
	}

	res.Success = true
	return res
}

// syncAdminRoleAcrossPlatforms propagates a single grant/revoke or full roster replace to all sibling apps.
func syncAdminRoleAcrossPlatforms(action, email, actorEmail string, r *http.Request) []platformSyncResult {
	allTargets := getPlatformTargetsForEnv(resolvePlatformEnv("auto", r), r)
	siblings := make([]platformTarget, 0, len(allTargets))
	for _, t := range allTargets {
		if !t.IsLocal {
			siblings = append(siblings, t)
		}
	}

	results := make([]platformSyncResult, len(siblings))

	var payload map[string]any
	if action == "replace" {
		_, admins := listAllAdmins()
		emails := make([]string, 0, len(admins))
		for _, a := range admins {
			if strings.EqualFold(a.Role, "admin") && strings.TrimSpace(a.Email) != "" {
				emails = append(emails, strings.ToLower(strings.TrimSpace(a.Email)))
			}
		}
		payload = map[string]any{
			"action": "replace",
			"admins": emails,
		}
	} else {
		payload = map[string]any{
			"action": action,
			"email":  strings.ToLower(strings.TrimSpace(email)),
		}
	}

	var wg sync.WaitGroup
	for i, t := range siblings {
		wg.Add(1)
		go func(idx int, tgt platformTarget) {
			defer wg.Done()
			results[idx] = postSiblingJSON(tgt, "/api/admin/roles/sync", payload, actorEmail)
		}(i, t)
	}
	wg.Wait()
	return results
}

// handlePlatformStatus returns live maintenance status across the selected environment ("duckdns", "render", "all", or "auto").
// Accessible by Admin or God profiles.
func handlePlatformStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	if _, ok := isCallerAdminOrGod(r); !ok {
		writeError(w, "FORBIDDEN", "Only Admin or God profile can view platform status", http.StatusForbidden)
		return
	}

	resolvedEnv := resolvePlatformEnv(r.URL.Query().Get("env"), r)
	targets := getPlatformTargetsForEnv(resolvedEnv, r)
	statuses := make([]platformAppStatus, len(targets))

	var wg sync.WaitGroup
	for i, target := range targets {
		wg.Add(1)
		go func(idx int, tgt platformTarget) {
			defer wg.Done()
			statuses[idx] = fetchTargetMaintenanceStatus(tgt)
		}(i, target)
	}
	wg.Wait()

	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	writeJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"env":     resolvedEnv,
		"apps":    statuses,
	})
}

type platformMaintenanceRequest struct {
	Maintenance bool     `json:"maintenance"`
	Message     string   `json:"message"`
	Targets     []string `json:"targets"`
	Env         string   `json:"env"`
}

// handlePlatformMaintenance toggles maintenance mode across the selected environment ("duckdns", "render", "all", or "auto").
// Accessible by Admin or God profiles.
func handlePlatformMaintenance(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	caller, ok := isCallerAdminOrGod(r)
	if !ok {
		writeError(w, "FORBIDDEN", "Only Admin or God profile can toggle platform maintenance", http.StatusForbidden)
		return
	}

	var req platformMaintenanceRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse platform maintenance request", http.StatusBadRequest)
		return
	}

	msg := strings.TrimSpace(req.Message)
	if msg == "" {
		msg = defaultMaintenanceMessage
	}

	actor := caller.Email
	if actor == "" {
		actor = "Admin"
	}

	resolvedEnv := resolvePlatformEnv(req.Env, r)
	allTargets := getPlatformTargetsForEnv(resolvedEnv, r)

	targetSet := make(map[string]bool)
	for _, t := range req.Targets {
		if trimmed := strings.TrimSpace(t); trimmed != "" {
			targetSet[trimmed] = true
		}
	}
	shouldApply := func(t platformTarget) bool {
		if len(targetSet) == 0 {
			return true
		}
		return targetSet[t.ID] || targetSet[t.Env+":"+t.ID]
	}

	selected := make([]platformTarget, 0, len(allTargets))
	for _, t := range allTargets {
		if shouldApply(t) {
			selected = append(selected, t)
		}
	}

	results := make([]platformSyncResult, len(selected))
	var wg sync.WaitGroup
	payload := map[string]any{
		"maintenance": req.Maintenance,
		"message":     msg,
	}

	for i, tgt := range selected {
		if tgt.IsLocal {
			ipRes := platformSyncResult{
				ID:        tgt.ID,
				Name:      tgt.Name,
				Env:       tgt.Env,
				Reachable: true,
			}
			if err := setMaintenanceMode(req.Maintenance, msg, actor); err != nil {
				ipRes.Error = err.Error()
			} else {
				ipRes.Success = true
			}
			results[i] = ipRes
			continue
		}

		wg.Add(1)
		go func(idx int, target platformTarget) {
			defer wg.Done()
			results[idx] = postSiblingJSON(target, "/api/admin/maintenance", payload, actor)
		}(i, tgt)
	}
	wg.Wait()

	logInfo("[Platform] %s set maintenance=%v env=%s targets=%v", actor, req.Maintenance, resolvedEnv, req.Targets)

	writeJSON(w, http.StatusOK, map[string]any{
		"success":     true,
		"env":         resolvedEnv,
		"maintenance": req.Maintenance,
		"message":     msg,
		"results":     results,
	})
}

// handlePlatformSyncAdmins pushes the full InterviewPal admin roster to all 3 sibling apps.
// Strictly God-only.
func handlePlatformSyncAdmins(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	caller, isGod := isCallerGod(r)
	if !isGod {
		writeError(w, "FORBIDDEN", "Only God profile can sync admins across platforms", http.StatusForbidden)
		return
	}

	results := syncAdminRoleAcrossPlatforms("replace", "", caller.Email, r)
	writeJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"results": results,
	})
}
