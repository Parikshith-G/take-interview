package main

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"
)

const (
	defaultMaintenanceMessage = "Sorry, the site is under maintenance."
	maintenanceDocID           = "maintenance_config"
	systemSettingsCollection   = "system_settings"
)

var (
	maintenanceMu        sync.RWMutex
	isMaintenanceMode    bool   = false
	maintenanceMessage   string = defaultMaintenanceMessage
	maintenanceUpdatedBy string = ""
	maintenanceUpdatedAt string = ""
)

type MaintenanceDoc struct {
	ID          string    `bson:"_id" json:"id"`
	Maintenance bool      `bson:"maintenance" json:"maintenance"`
	Message     string    `bson:"message" json:"message"`
	UpdatedBy   string    `bson:"updatedBy" json:"updatedBy"`
	UpdatedAt   time.Time `bson:"updatedAt" json:"updatedAt"`
}

type MaintenanceStatusResponse struct {
	Success     bool   `json:"success"`
	Maintenance bool   `json:"maintenance"`
	Message     string `json:"message"`
	UpdatedBy   string `json:"updatedBy,omitempty"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
}

type MaintenanceToggleRequest struct {
	Maintenance bool   `json:"maintenance"`
	Message     string `json:"message,omitempty"`
}

// initMaintenanceMode loads the maintenance mode configuration from MongoDB
// or falls back to the MAINTENANCE_MODE environment variable.
func initMaintenanceMode() {
	maintenanceMu.Lock()
	defer maintenanceMu.Unlock()

	// 1. Fallback from environment variable
	envVal := strings.ToLower(strings.TrimSpace(os.Getenv("MAINTENANCE_MODE")))
	if envVal == "true" || envVal == "1" || envVal == "yes" || envVal == "on" {
		isMaintenanceMode = true
		maintenanceMessage = defaultMaintenanceMessage
		maintenanceUpdatedBy = "environment"
		maintenanceUpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}

	// 2. Override from MongoDB if available
	if mongoDatabase == nil {
		logInfo("[Maintenance] MongoDB not initialized yet; keeping initial mode: %v", isMaintenanceMode)
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	coll := mongoDatabase.Collection(systemSettingsCollection)
	var doc MaintenanceDoc
	err := coll.FindOne(ctx, bson.M{"_id": maintenanceDocID}).Decode(&doc)
	if err == nil {
		isMaintenanceMode = doc.Maintenance
		if strings.TrimSpace(doc.Message) != "" {
			maintenanceMessage = doc.Message
		}
		maintenanceUpdatedBy = doc.UpdatedBy
		maintenanceUpdatedAt = doc.UpdatedAt.UTC().Format(time.RFC3339)
		logInfo("[Maintenance] Loaded configuration from MongoDB: active=%v, updatedBy=%s", isMaintenanceMode, maintenanceUpdatedBy)
	} else {
		logInfo("[Maintenance] No existing MongoDB config found; initial mode=%v", isMaintenanceMode)
	}
}

// isMaintenanceActive returns whether maintenance mode is currently turned on.
func isMaintenanceActive() bool {
	maintenanceMu.RLock()
	defer maintenanceMu.RUnlock()
	return isMaintenanceMode
}

// getMaintenanceDetails returns current maintenance state and message.
func getMaintenanceDetails() (bool, string, string, string) {
	maintenanceMu.RLock()
	defer maintenanceMu.RUnlock()
	return isMaintenanceMode, maintenanceMessage, maintenanceUpdatedBy, maintenanceUpdatedAt
}

// setMaintenanceMode updates both in-memory cache and MongoDB persistence.
func setMaintenanceMode(enabled bool, message, updatedBy string) error {
	msg := strings.TrimSpace(message)
	if msg == "" {
		msg = defaultMaintenanceMessage
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)

	maintenanceMu.Lock()
	isMaintenanceMode = enabled
	maintenanceMessage = msg
	maintenanceUpdatedBy = updatedBy
	maintenanceUpdatedAt = nowStr
	maintenanceMu.Unlock()

	if mongoDatabase != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection(systemSettingsCollection)
		opts := options.Update().SetUpsert(true)
		_, err := coll.UpdateOne(
			ctx,
			bson.M{"_id": maintenanceDocID},
			bson.M{
				"$set": bson.M{
					"maintenance": enabled,
					"message":     msg,
					"updatedBy":   updatedBy,
					"updatedAt":   now,
				},
			},
			opts,
		)
		if err != nil {
			logWarn("[Maintenance] Failed to persist maintenance mode to MongoDB: %v", err)
			return err
		}
	}
	return nil
}

// handleGetMaintenanceStatus handles GET /api/maintenance (publicly readable)
func handleGetMaintenanceStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	w.Header().Set("Pragma", "no-cache")
	w.Header().Set("Expires", "0")

	active, msg, updatedBy, updatedAt := getMaintenanceDetails()

	writeJSON(w, http.StatusOK, MaintenanceStatusResponse{
		Success:     true,
		Maintenance: active,
		Message:     msg,
		UpdatedBy:   updatedBy,
		UpdatedAt:   updatedAt,
	})
}

// handleMaintenanceAdmin handles POST /api/admin/maintenance (God-only toggle)
func handleMaintenanceAdmin(w http.ResponseWriter, r *http.Request) {
	// Allow GET for admin checks
	if r.Method == http.MethodGet {
		handleGetMaintenanceStatus(w, r)
		return
	}

	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	caller, isAuthorized := isCallerAdminOrGod(r)
	syncAuthorized := isValidPlatformSyncRequest(r)
	if !isAuthorized && !syncAuthorized {
		logWarn("[Maintenance] Unauthorized toggle attempt from IP: %v", r.RemoteAddr)
		writeError(w, "FORBIDDEN", "Only Admin or God profile can switch maintenance mode", http.StatusForbidden)
		return
	}

	var req MaintenanceToggleRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse maintenance request", http.StatusBadRequest)
		return
	}

	if strings.TrimSpace(req.Message) == "" {
		req.Message = defaultMaintenanceMessage
	}

	actor := "God"
	if caller != nil && caller.Email != "" {
		actor = caller.Email
	} else if syncActor := strings.TrimSpace(r.Header.Get("X-Actor-Email")); syncActor != "" {
		actor = syncActor
	}

	if err := setMaintenanceMode(req.Maintenance, req.Message, actor); err != nil {
		logError("[Maintenance] Failed to set maintenance mode: %v", err)
		writeError(w, "INTERNAL_ERROR", "Failed to save maintenance state", http.StatusInternalServerError)
		return
	}

	logInfo("[Maintenance] God (%s) switched maintenance mode to %v", actor, req.Maintenance)

	w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
	writeJSON(w, http.StatusOK, MaintenanceStatusResponse{
		Success:     true,
		Maintenance: req.Maintenance,
		Message:     req.Message,
		UpdatedBy:   actor,
		UpdatedAt:   time.Now().UTC().Format(time.RFC3339),
	})
}
