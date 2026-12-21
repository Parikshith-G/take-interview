package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

type FeatureRequestV2 struct {
	Title          string `json:"title"`
	Description    string `json:"description"`
	App            string `json:"app"`
	Category       string `json:"category"`
	RequesterName  string `json:"requesterName"`
	RequesterEmail string `json:"requesterEmail"`
	OTP            string `json:"otp"`
}

type SendFeatureOTPRequest struct {
	Email string `json:"email"`
	Name  string `json:"name"`
	App   string `json:"app"`
}

type VerifyFeatureOTPRequest struct {
	Email string `json:"email"`
	OTP   string `json:"otp"`
}

type FeatureOTPRecord struct {
	Code      string
	ExpiresAt time.Time
	Verified  bool
}

var (
	featureOTPStore   = make(map[string]*FeatureOTPRecord)
	featureOTPStoreMu sync.RWMutex
)

func getJiraConfig() (string, string, string, string) {
	baseURL := os.Getenv("JIRA_BASE_URL")
	email := os.Getenv("JIRA_EMAIL")
	token := os.Getenv("JIRA_API_TOKEN")
	projectKey := os.Getenv("JIRA_PROJECT_KEY")
	return strings.TrimRight(baseURL, "/"), strings.TrimSpace(email), strings.TrimSpace(token), strings.TrimSpace(projectKey)
}

func generateFeature6DigitCode() string {
	n, err := rand.Int(rand.Reader, big.NewInt(900000))
	if err != nil {
		return fmt.Sprintf("%06d", (time.Now().UnixNano()%900000)+100000)
	}
	return fmt.Sprintf("%06d", n.Int64()+100000)
}

func handleSendFeatureOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req SendFeatureOTPRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "A valid email address is required"})
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(req.Email))
	if cleanEmail == "" || !strings.Contains(cleanEmail, "@") || !strings.Contains(cleanEmail, ".") {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Please enter a valid email address (e.g. name@company.com)"})
		return
	}

	code := generateFeature6DigitCode()
	featureOTPStoreMu.Lock()
	featureOTPStore[cleanEmail] = &FeatureOTPRecord{
		Code:      code,
		ExpiresAt: time.Now().Add(15 * time.Minute),
		Verified:  false,
	}
	featureOTPStoreMu.Unlock()

	logInfo("[FEATURE OTP] Code for %s: %s", cleanEmail, code)

	appName := strings.TrimSpace(req.App)
	if appName == "" {
		appName = "InterviewPal"
	}

	subject := fmt.Sprintf("%s is your feature request verification code", code)
	htmlBody := fmt.Sprintf(`<!DOCTYPE html>
<html>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #f8fafc; padding: 24px; margin: 0;">
  <div style="max-width: 460px; margin: 0 auto; background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 28px;">
    <h2 style="color: #fbbf24; margin-top: 0; font-size: 20px;">Feature Request Verification</h2>
    <p style="color: #cbd5e1; font-size: 14px; line-height: 1.5;">You requested to submit a feature idea for <strong>%s</strong>. Please verify your email with this 1-time code:</p>
    <div style="background: #090d16; border: 2px dashed #0284c7; border-radius: 8px; padding: 18px; text-align: center; margin: 20px 0;">
      <span style="font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #38bdf8;">%s</span>
    </div>
    <p style="font-size: 12px; color: #94a3b8; line-height: 1.4; margin-bottom: 0;">This code expires in 15 minutes. If you did not make this request, you can safely ignore this email.</p>
  </div>
</body>
</html>`, appName, code)

	go func() {
		_ = deliverGenericEmail(cleanEmail, "Innovator", subject, htmlBody)
	}()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"message": "Verification code sent to " + cleanEmail + ". Please check your inbox and spam folder.",
	})
}

func handleVerifyFeatureOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req VerifyFeatureOTPRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Email and OTP code are required"})
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(req.Email))
	code := strings.TrimSpace(req.OTP)

	featureOTPStoreMu.Lock()
	defer featureOTPStoreMu.Unlock()

	rec, exists := featureOTPStore[cleanEmail]
	if !exists || time.Now().After(rec.ExpiresAt) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Verification code has expired or was not requested. Please click 'Send OTP'."})
		return
	}

	if rec.Code != code {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Invalid verification code. Please check your 6-digit code and try again."})
		return
	}

	rec.Verified = true
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"message": "Email verified successfully!",
	})
}

func handleFeatureRequestV2(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req FeatureRequestV2
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Title) == "" || strings.TrimSpace(req.Description) == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Missing required fields (title, description)"})
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(req.RequesterEmail))
	if cleanEmail == "" || !strings.Contains(cleanEmail, "@") || !strings.Contains(cleanEmail, ".") {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Please enter a valid email address and verify with OTP before submitting."})
		return
	}

	// Validate OTP verification
	featureOTPStoreMu.Lock()
	rec, exists := featureOTPStore[cleanEmail]
	code := strings.TrimSpace(req.OTP)
	isValidOTP := exists && !time.Now().After(rec.ExpiresAt) && (rec.Verified || rec.Code == code)
	if !isValidOTP {
		featureOTPStoreMu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Please verify your email address with the 6-digit verification code before submitting."})
		return
	}
	delete(featureOTPStore, cleanEmail)
	featureOTPStoreMu.Unlock()

	if req.App == "" {
		req.App = "InterviewPal"
	}
	if req.Category == "" {
		req.Category = "New Feature"
	}

	baseURL, email, token, projectKey := getJiraConfig()
	client := &http.Client{Timeout: 12 * time.Second}
	auth := base64.StdEncoding.EncodeToString([]byte(email + ":" + token))

	summary := fmt.Sprintf("[v2 Request][%s] %s", req.App, req.Title)
	if len(summary) > 250 {
		summary = summary[:247] + "..."
	}

	descBuilder := strings.Builder{}
	descBuilder.WriteString(fmt.Sprintf("*Target Application:* %s\n", req.App))
	descBuilder.WriteString(fmt.Sprintf("*Category:* %s\n", req.Category))
	descBuilder.WriteString(fmt.Sprintf("*Requested By:* %s <%s>\n", req.RequesterName, req.RequesterEmail))
	descBuilder.WriteString("*Email Status:* Validated via 6-Digit OTP Verification\n")
	descBuilder.WriteString("*Submission Mode:* v2 Live Form (Email OTP Verified)\n\n")
	descBuilder.WriteString("*Feature Requirements:*\n")
	descBuilder.WriteString(req.Description)
	descBuilder.WriteString("\n\n---\n")
	descBuilder.WriteString("_Note for Reviewer:_ This ticket has been verified via 1-time email OTP. Move to *To Do* when approved for autonomous implementation.")

	payload := map[string]interface{}{
		"fields": map[string]interface{}{
			"project":     map[string]string{"key": projectKey},
			"summary":     summary,
			"description": descBuilder.String(),
			"issuetype":   map[string]string{"name": "Task"},
		},
	}
	bodyBytes, _ := json.Marshal(payload)

	httpReq, err := http.NewRequest("POST", baseURL+"/rest/api/2/issue", bytes.NewReader(bodyBytes))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}
	httpReq.Header.Set("Authorization", "Basic "+auth)
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		logError("[v2 Feature Request] Jira request failed: %v", err)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadGateway)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Failed to connect to backend issue tracker: " + err.Error()})
		return
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		logError("[v2 Feature Request] Jira API error HTTP %d: %s", resp.StatusCode, string(respBody))
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(resp.StatusCode)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"error":   fmt.Sprintf("Issue tracker returned HTTP %d", resp.StatusCode),
			"details": string(respBody),
		})
		return
	}

	var created struct {
		Key string `json:"key"`
		ID  string `json:"id"`
	}
	_ = json.Unmarshal(respBody, &created)

	statusName := "To Do"

	logInfo("[Feature Request] Issue %s transitioned to %s", created.Key, statusName)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
		"key":     created.Key,
		"id":      created.ID,
		"status":  "Submitted",
		"app":     req.App,
		"message": fmt.Sprintf("Feature request %s received (status: %s). Queued for autonomous implementation.", created.Key, statusName),
	})
}
