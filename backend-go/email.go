package main

import (
	"bytes"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	ErrAlreadySubmitted = errors.New("candidate has already submitted an assessment for this session")
	ErrCooldownActive   = errors.New("please wait before requesting another verification code")
	ErrInvalidEmail     = errors.New("please enter a valid email address")
	ErrSessionNotFound  = errors.New("assessment session not found")
)

type OTPRecord struct {
	Email       string    `json:"email"`
	SessionID   string    `json:"sessionId"`
	Code        string    `json:"code"`
	ExpiresAt   time.Time `json:"expiresAt"`
	ResendAfter time.Time `json:"resendAfter"`
	Attempts    int       `json:"attempts"`
	Verified    bool      `json:"verified"`
}

var (
	otpStore        = make(map[string]*OTPRecord)
	otpStoreMu      sync.RWMutex
	lastSMTPStatusMu sync.RWMutex
	lastSMTPStatus   = "No emails attempted yet"
)

func setLastSMTPStatus(status string) {
	lastSMTPStatusMu.Lock()
	lastSMTPStatus = fmt.Sprintf("[%s] %s", time.Now().Format("2006-01-02 15:04:05 MST"), status)
	lastSMTPStatusMu.Unlock()
}

func getLastSMTPStatus() string {
	lastSMTPStatusMu.RLock()
	defer lastSMTPStatusMu.RUnlock()
	return lastSMTPStatus
}

var emailRegex = regexp.MustCompile(`[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}`)

// extractCleanEmail extracts only the raw email address without names or brackets
func extractCleanEmail(s string) string {
	matches := emailRegex.FindStringSubmatch(s)
	if len(matches) > 0 {
		return strings.TrimSpace(matches[0])
	}
	return strings.TrimSpace(s)
}

// isValidEmail checks basic email format
func isValidEmail(email string) bool {
	clean := extractCleanEmail(email)
	if clean == "" || len(clean) > 254 {
		return false
	}
	_, err := mail.ParseAddress(clean)
	if err != nil {
		return false
	}
	return emailRegex.MatchString(clean)
}

type SMTPConfig struct {
	Host         string
	Port         int
	User         string
	Pass         string
	From         string
	EnvelopeFrom string
	Configured   bool
}

// getSMTPConfig retrieves configuration supporting multiple common env variable names
func getSMTPConfig() SMTPConfig {
	getEnvFirst := func(keys ...string) string {
		for _, k := range keys {
			if v := strings.TrimSpace(os.Getenv(k)); v != "" {
				return v
			}
		}
		return ""
	}

	host := getEnvFirst("SMTP_HOST", "SMTP_SERVER", "MAIL_HOST", "EMAIL_HOST")
	portStr := getEnvFirst("SMTP_PORT", "MAIL_PORT", "EMAIL_PORT")
	user := getEnvFirst("SMTP_USER", "SMTP_USERNAME", "MAIL_USER", "MAIL_USERNAME", "EMAIL_USER", "EMAIL_USERNAME")
	pass := getEnvFirst("SMTP_PASS", "SMTP_PASSWORD", "MAIL_PASS", "MAIL_PASSWORD", "EMAIL_PASS", "EMAIL_PASSWORD")
	from := getEnvFirst("SMTP_FROM", "MAIL_FROM", "EMAIL_FROM")

	if strings.Contains(host, ":") {
		if h, p, err := net.SplitHostPort(host); err == nil {
			host = h
			if portStr == "" {
				portStr = p
			}
		}
	}

	port := 587
	if portStr != "" {
		if p, err := strconv.Atoi(portStr); err == nil && p > 0 {
			port = p
		}
	}

	// Remove internal spaces if using Google App Password (e.g. "abcd efgh ijkl mnop")
	cleanPass := pass
	if strings.Contains(strings.ToLower(host), "gmail") || strings.Contains(strings.ToLower(host), "google") {
		cleanPass = strings.ReplaceAll(pass, " ", "")
	}

	cleanUser := extractCleanEmail(user)
	cleanFrom := extractCleanEmail(from)
	if cleanFrom == "" {
		cleanFrom = cleanUser
	}

	envelopeFrom := cleanFrom
	fromHeader := fmt.Sprintf("InterviewPal <%s>", cleanFrom)
	if strings.Contains(from, "<") && strings.Contains(from, ">") {
		fromHeader = from
	} else if cleanFrom == "" {
		fromHeader = "InterviewPal <no-reply@interviewpal.com>"
	}

	configured := host != "" && (cleanPass != "" || cleanUser != "")

	return SMTPConfig{
		Host:         host,
		Port:         port,
		User:         cleanUser,
		Pass:         cleanPass,
		From:         fromHeader,
		EnvelopeFrom: envelopeFrom,
		Configured:   configured,
	}
}

// isEmailConfigured returns true if Gmail API, Brevo, Resend, or SMTP settings are present
func isEmailConfigured() bool {
	if strings.TrimSpace(os.Getenv("GMAIL_REFRESH_TOKEN")) != "" {
		return true
	}
	if strings.TrimSpace(os.Getenv("BREVO_API_KEY")) != "" || strings.TrimSpace(os.Getenv("SENDINBLUE_API_KEY")) != "" {
		return true
	}
	if strings.TrimSpace(os.Getenv("RESEND_API_KEY")) != "" || strings.TrimSpace(os.Getenv("RESEND_KEY")) != "" {
		return true
	}
	return isSMTPConfigured()
}

// isSMTPConfigured returns true if SMTP settings are present
func isSMTPConfigured() bool {
	cfg := getSMTPConfig()
	return cfg.Configured
}

// generate6DigitOTP generates a secure 6-digit random code
func generate6DigitOTP() string {
	max := big.NewInt(1000000)
	n, err := rand.Int(rand.Reader, max)
	if err != nil {
		return fmt.Sprintf("%06d", time.Now().UnixNano()%1000000)
	}
	return fmt.Sprintf("%060d", n.Int64())[len(fmt.Sprintf("%060d", n.Int64()))-6:]
}

func getOTPKey(sessionID, email string) string {
	return strings.ToLower(fmt.Sprintf("%s:%s", strings.TrimSpace(sessionID), strings.TrimSpace(email)))
}

// requestSessionOTP initiates an OTP request for a candidate
func requestSessionOTP(sessionID, email, candidateName, sessionTitle string) (resendCooldown int, err error) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if !isValidEmail(cleanEmail) {
		return 0, ErrInvalidEmail
	}

	// 1. Check if candidate has already submitted this assessment
	if hasCandidateSubmitted(sessionID, cleanEmail) {
		return 0, ErrAlreadySubmitted
	}

	key := getOTPKey(sessionID, cleanEmail)

	otpStoreMu.Lock()
	now := time.Now()
	rec, exists := otpStore[key]

	if exists {
		// If already verified, allow re-use without re-sending
		if rec.Verified && now.Before(rec.ExpiresAt) {
			otpStoreMu.Unlock()
			return 0, nil
		}

		// Check resend cooldown (60 seconds)
		if now.Before(rec.ResendAfter) {
			remainingSec := int(rec.ResendAfter.Sub(now).Seconds())
			otpStoreMu.Unlock()
			return remainingSec, ErrCooldownActive
		}
	}

	// Generate new 6-digit code
	code := generate6DigitOTP()
	newRec := &OTPRecord{
		Email:       cleanEmail,
		SessionID:   sessionID,
		Code:        code,
		ExpiresAt:   now.Add(10 * time.Minute),
		ResendAfter: now.Add(60 * time.Second),
		Attempts:    0,
		Verified:    false,
	}
	otpStore[key] = newRec
	otpStoreMu.Unlock()

	if !isEmailConfigured() {
		errMsg := "Email delivery is not configured on the server. On Render Free Tier, please set RESEND_API_KEY (free at resend.com) or configure SMTP."
		setLastSMTPStatus(errMsg)
		logWarn("[Email] %s", errMsg)
		return 0, errors.New(errMsg)
	}

	// Send email synchronously with error feedback
	sendErr := sendOTPEmail(cleanEmail, candidateName, sessionTitle, code)
	if sendErr != nil {
		setLastSMTPStatus(fmt.Sprintf("Failed to send OTP to %s: %v", cleanEmail, sendErr))
		logError("[Email ERROR] Failed to deliver OTP email to %s: %v", cleanEmail, sendErr)
		return 0, fmt.Errorf("email delivery failed: %v", sendErr)
	}

	setLastSMTPStatus(fmt.Sprintf("Successfully delivered OTP to %s", cleanEmail))
	logInfo("[Email] Successfully sent OTP email to %s", cleanEmail)
	return 60, nil
}

// verifySessionOTP validates the code submitted by the candidate
func verifySessionOTP(sessionID, email, code string) (bool, string) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	cleanCode := strings.TrimSpace(code)
	key := getOTPKey(sessionID, cleanEmail)

	otpStoreMu.Lock()
	defer otpStoreMu.Unlock()

	rec, exists := otpStore[key]
	if !exists {
		return false, "No active verification code found for this email. Please request a code."
	}

	now := time.Now()
	if now.After(rec.ExpiresAt) {
		delete(otpStore, key)
		return false, "The verification code has expired. Please request a new code."
	}

	if rec.Attempts >= 5 {
		delete(otpStore, key)
		return false, "Too many incorrect attempts. Please request a new verification code."
	}

	if rec.Code != cleanCode {
		rec.Attempts++
		remaining := 5 - rec.Attempts
		return false, fmt.Sprintf("Incorrect verification code. %d attempts remaining.", remaining)
	}

	rec.Verified = true
	rec.ExpiresAt = now.Add(4 * time.Hour)
	logInfo("[OTP] Candidate %s verified successfully for session %s", cleanEmail, sessionID)
	return true, "Email verified successfully."
}

// isSessionEmailVerified checks if an email was verified for the given session
func isSessionEmailVerified(sessionID, email string) bool {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	key := getOTPKey(sessionID, cleanEmail)

	otpStoreMu.RLock()
	defer otpStoreMu.RUnlock()

	rec, exists := otpStore[key]
	if !exists {
		return false
	}
	return rec.Verified && time.Now().Before(rec.ExpiresAt)
}

// loginAuth implements the standard LOGIN authentication mechanism
type loginAuth struct {
	username, password string
}

func LoginAuth(username, password string) smtp.Auth {
	return &loginAuth{username, password}
}

func (a *loginAuth) Start(server *smtp.ServerInfo) (string, []byte, error) {
	return "LOGIN", []byte(a.username), nil
}

func (a *loginAuth) Next(fromServer []byte, more bool) ([]byte, error) {
	if more {
		prompt := strings.ToLower(string(fromServer))
		if strings.Contains(prompt, "user") {
			return []byte(a.username), nil
		}
		if strings.Contains(prompt, "pass") {
			return []byte(a.password), nil
		}
		return []byte(a.password), nil
	}
	return nil, nil
}

// getAppropriateAuth determines whether to use PLAIN or LOGIN auth
func getAppropriateAuth(client *smtp.Client, cfg SMTPConfig) smtp.Auth {
	if cfg.User == "" && cfg.Pass == "" {
		return nil
	}
	if ok, auths := client.Extension("AUTH"); ok {
		upperAuths := strings.ToUpper(auths)
		if strings.Contains(upperAuths, "PLAIN") {
			return smtp.PlainAuth("", cfg.User, cfg.Pass, cfg.Host)
		}
		if strings.Contains(upperAuths, "LOGIN") {
			return LoginAuth(cfg.User, cfg.Pass)
		}
	}
	return smtp.PlainAuth("", cfg.User, cfg.Pass, cfg.Host)
}

// sendViaResendAPI sends an email via Resend's HTTPS REST API (port 443 - works on Render Free Tier!)
func sendViaResendAPI(apiKey, toEmail, subject, htmlBody string) error {
	from := strings.TrimSpace(os.Getenv("RESEND_FROM"))
	if from == "" {
		from = "InterviewPal <onboarding@resend.dev>"
	}

	payload := map[string]any{
		"from":    from,
		"to":      []string{toEmail},
		"subject": subject,
		"html":    htmlBody,
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	client := &http.Client{Timeout: 12 * time.Second}
	req, err := http.NewRequest(http.MethodPost, "https://api.resend.com/emails", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("resend request failed: %w", err)
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("resend API error (%d): %s", resp.StatusCode, string(respBody))
	}
	return nil
}

// getGmailAccessToken exchanges an OAuth2 refresh token for a short-lived Gmail API access token
func getGmailAccessToken(clientID, clientSecret, refreshToken string) (string, error) {
	data := url.Values{}
	data.Set("client_id", clientID)
	data.Set("client_secret", clientSecret)
	data.Set("refresh_token", refreshToken)
	data.Set("grant_type", "refresh_token")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.PostForm("https://oauth2.googleapis.com/token", data)
	if err != nil {
		return "", fmt.Errorf("failed to reach Google OAuth endpoint: %w", err)
	}
	defer resp.Body.Close()

	bodyBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("Google token refresh error (%d): %s", resp.StatusCode, string(bodyBytes))
	}

	var tokenResp struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
	}
	if err := json.Unmarshal(bodyBytes, &tokenResp); err != nil {
		return "", fmt.Errorf("failed to parse Google token response: %w", err)
	}
	if tokenResp.AccessToken == "" {
		return "", errors.New("empty access token returned by Google")
	}
	return tokenResp.AccessToken, nil
}

// sendViaGmailAPI sends an email directly via the official Google Gmail REST API (port 443 - zero spam, authentic Google DKIM)
func sendViaGmailAPI(userEmail, clientID, clientSecret, refreshToken, toEmail, subject, htmlBody string) error {
	accessToken, err := getGmailAccessToken(clientID, clientSecret, refreshToken)
	if err != nil {
		return err
	}

	cleanUserEmail := extractCleanEmail(userEmail)
	cleanToEmail := extractCleanEmail(toEmail)

	var msg strings.Builder
	msg.WriteString(fmt.Sprintf("From: InterviewPal <%s>\r\n", cleanUserEmail))
	msg.WriteString(fmt.Sprintf("To: %s\r\n", cleanToEmail))
	msg.WriteString(fmt.Sprintf("Subject: %s\r\n", subject))
	msg.WriteString("MIME-Version: 1.0\r\n")
	msg.WriteString("Content-Type: text/html; charset=UTF-8\r\n")
	msg.WriteString("Content-Transfer-Encoding: 7bit\r\n\r\n")
	msg.WriteString(htmlBody)

	// RFC 4648 URL-safe base64 encoding without padding
	raw := base64.URLEncoding.EncodeToString([]byte(msg.String()))

	payload := map[string]string{
		"raw": raw,
	}
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal Gmail message payload: %w", err)
	}

	req, err := http.NewRequest(http.MethodPost, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return fmt.Errorf("failed to create Gmail API request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("Gmail API network error: %w", err)
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("Gmail API send error (%d): %s", resp.StatusCode, string(respBody))
	}
	return nil
}

// sendViaBrevoAPI sends an email via Brevo / Sendinblue HTTPS REST API (port 443 - works on Render Free Tier!)
func sendViaBrevoAPI(apiKey, toEmail, toName, subject, htmlBody string) error {
	senderEmail := extractCleanEmail(os.Getenv("BREVO_FROM"))
	if senderEmail == "" {
		senderEmail = extractCleanEmail(os.Getenv("BREVO_SENDER_EMAIL"))
	}
	if senderEmail == "" {
		senderEmail = extractCleanEmail(os.Getenv("BREVO_EMAIL"))
	}
	if senderEmail == "" {
		senderEmail = extractCleanEmail(os.Getenv("SMTP_USER"))
	}
	if senderEmail == "" {
		senderEmail = extractCleanEmail(os.Getenv("MAIL_USER"))
	}
	if senderEmail == "" {
		senderEmail = "interviewpal@assessment.com"
	}

	senderName := strings.TrimSpace(os.Getenv("BREVO_FROM_NAME"))
	if senderName == "" {
		senderName = "InterviewPal"
	}

	recipientName := strings.TrimSpace(toName)
	if recipientName == "" {
		recipientName = "Candidate"
	}

	payload := map[string]any{
		"sender": map[string]string{
			"name":  senderName,
			"email": senderEmail,
		},
		"to": []map[string]string{
			{"email": toEmail, "name": recipientName},
		},
		"subject":     subject,
		"htmlContent": htmlBody,
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	client := &http.Client{Timeout: 12 * time.Second}
	req, err := http.NewRequest(http.MethodPost, "https://api.brevo.com/v3/smtp/email", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return fmt.Errorf("failed to create request: %w", err)
	}
	req.Header.Set("api-key", apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("brevo request failed: %w", err)
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 400 {
		return fmt.Errorf("brevo API error (%d): %s", resp.StatusCode, string(respBody))
	}
	return nil
}

// sendEmailViaSMTP delivers an email using standard SMTP (ports 465 or 587)
func sendEmailViaSMTP(cfg SMTPConfig, toEmail, subject, htmlBody string) error {
	addr := net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))

	var msg strings.Builder
	msg.WriteString(fmt.Sprintf("From: %s\r\n", cfg.From))
	msg.WriteString(fmt.Sprintf("To: %s\r\n", toEmail))
	msg.WriteString(fmt.Sprintf("Subject: %s\r\n", subject))
	msg.WriteString("MIME-Version: 1.0\r\n")
	msg.WriteString("Content-Type: text/html; charset=UTF-8\r\n")
	msg.WriteString("X-Priority: 1 (Highest)\r\n")
	msg.WriteString(fmt.Sprintf("Date: %s\r\n", time.Now().Format(time.RFC1123Z)))
	msg.WriteString("\r\n")
	msg.WriteString(htmlBody)

	// Port 465 uses direct SSL/TLS
	if cfg.Port == 465 {
		tlsConfig := &tls.Config{
			ServerName: cfg.Host,
		}
		dialer := &net.Dialer{Timeout: 10 * time.Second}
		conn, dialErr := tls.DialWithDialer(dialer, "tcp", addr, tlsConfig)
		if dialErr != nil {
			return fmt.Errorf("tls connection failed to %s: %w", addr, dialErr)
		}
		defer conn.Close()

		client, err := smtp.NewClient(conn, cfg.Host)
		if err != nil {
			return fmt.Errorf("smtp client creation failed: %w", err)
		}
		defer client.Quit()

		auth := getAppropriateAuth(client, cfg)
		if auth != nil {
			if ok, _ := client.Extension("AUTH"); ok {
				if err = client.Auth(auth); err != nil {
					return fmt.Errorf("authentication failed: %w", err)
				}
			}
		}
		if err = client.Mail(cfg.EnvelopeFrom); err != nil {
			return fmt.Errorf("sender rejected (%s): %w", cfg.EnvelopeFrom, err)
		}
		if err = client.Rcpt(toEmail); err != nil {
			return fmt.Errorf("recipient rejected (%s): %w", toEmail, err)
		}
		w, err := client.Data()
		if err != nil {
			return fmt.Errorf("data command failed: %w", err)
		}
		if _, err = w.Write([]byte(msg.String())); err != nil {
			return fmt.Errorf("write email body failed: %w", err)
		}
		return w.Close()
	}

	// Port 587 or default STARTTLS
	conn, dialErr := net.DialTimeout("tcp", addr, 10*time.Second)
	if dialErr != nil {
		return fmt.Errorf("connection failed to %s: %w", addr, dialErr)
	}
	defer conn.Close()

	client, err := smtp.NewClient(conn, cfg.Host)
	if err != nil {
		return fmt.Errorf("smtp client failed: %w", err)
	}
	defer client.Quit()

	if ok, _ := client.Extension("STARTTLS"); ok {
		tlsConfig := &tls.Config{
			ServerName: cfg.Host,
		}
		if err = client.StartTLS(tlsConfig); err != nil {
			return fmt.Errorf("starttls failed: %w", err)
		}
	}

	auth := getAppropriateAuth(client, cfg)
	if auth != nil {
		if ok, _ := client.Extension("AUTH"); ok {
			if err = client.Auth(auth); err != nil {
				return fmt.Errorf("authentication failed: %w", err)
			}
		}
	}

	if err = client.Mail(cfg.EnvelopeFrom); err != nil {
		return fmt.Errorf("sender rejected (%s): %w", cfg.EnvelopeFrom, err)
	}
	if err = client.Rcpt(toEmail); err != nil {
		return fmt.Errorf("recipient rejected (%s): %w", toEmail, err)
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("data command failed: %w", err)
	}
	if _, err = w.Write([]byte(msg.String())); err != nil {
		return fmt.Errorf("write email body failed: %w", err)
	}
	return w.Close()
}

// sendOTPEmail formats and sends the OTP verification email via Resend, Brevo, or SMTP
func sendOTPEmail(toEmail, toName, sessionTitle, otpCode string) error {
	greetingName := strings.TrimSpace(toName)
	if greetingName == "" {
		greetingName = "Candidate"
	}
	assessmentTitle := strings.TrimSpace(sessionTitle)
	if assessmentTitle == "" {
		assessmentTitle = "Technical Interview Assessment"
	}

	subject := fmt.Sprintf("Your Verification Code: %s - InterviewPal Proctored Assessment", otpCode)

	htmlBody := fmt.Sprintf(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0f172a; color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 520px; margin: 0 auto; background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 32px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4); }
    .badge { display: inline-block; padding: 4px 12px; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 20px; color: #38bdf8; font-size: 12px; font-weight: 700; letter-spacing: 0.5px; margin-bottom: 20px; }
    h1 { font-size: 20px; font-weight: 700; color: #ffffff; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; color: #cbd5e1; line-height: 1.6; margin-bottom: 18px; }
    .otp-box { background: #090d16; border: 2px dashed #0284c7; border-radius: 8px; padding: 20px; text-align: center; margin: 24px 0; }
    .otp-code { font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #38bdf8; }
    .otp-hint { font-size: 12px; color: #94a3b8; margin-top: 8px; }
    .rules { background: rgba(239, 68, 68, 0.08); border-left: 3px solid #ef4444; padding: 12px 16px; border-radius: 4px; font-size: 12px; color: #fca5a5; margin: 20px 0; }
    .footer { font-size: 12px; color: #64748b; text-align: center; margin-top: 28px; border-top: 1px solid #334155; padding-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge"> PROCTORED ASSESSMENT VERIFICATION</div>
    <h1>Hello, %s</h1>
    <p>You requested a verification code to access your scheduled technical assessment: <strong>%s</strong>.</p>
    
    <div class="otp-box">
      <div class="otp-code">%s</div>
      <div class="otp-hint">This code is valid for 10 minutes. Do not share it with anyone.</div>
    </div>

    <div class="rules">
      <strong>️ Important Attempt Policy:</strong> Each candidate is permitted strictly <strong>one attempt</strong> for this assessment. Once submitted, your submission will be finalized.
    </div>

    <p>Please enter this code on the assessment waiting room screen to verify your email and unlock your test.</p>
    
    <div class="footer">
      InterviewPal Proctored Assessment Engine • Automated Security Notification
    </div>
  </div>
</body>
</html>`, greetingName, assessmentTitle, otpCode)

	return deliverGenericEmail(toEmail, greetingName, subject, htmlBody)
}

// deliverGenericEmail delivers an HTML email via Gmail REST API, Brevo, Resend, or SMTP
func deliverGenericEmail(toEmail, greetingName, subject, htmlBody string) error {
	// 1. Prioritize official Google Gmail REST API (HTTPS port 443 - 100% primary inbox deliverability, never goes to spam!)
	gmailRefreshToken := strings.TrimSpace(os.Getenv("GMAIL_REFRESH_TOKEN"))
	gmailClientID := strings.TrimSpace(os.Getenv("GMAIL_CLIENT_ID"))
	if gmailClientID == "" {
		gmailClientID = strings.TrimSpace(os.Getenv("VITE_GOOGLE_CLIENT_ID"))
	}
	gmailClientSecret := strings.TrimSpace(os.Getenv("GMAIL_CLIENT_SECRET"))
	gmailUser := strings.TrimSpace(os.Getenv("GMAIL_USER"))
	if gmailUser == "" {
		gmailUser = strings.TrimSpace(os.Getenv("BREVO_FROM"))
	}
	if gmailUser == "" {
		gmailUser = strings.TrimSpace(os.Getenv("SMTP_USER"))
	}

	var gmailErr error
	if gmailRefreshToken != "" && gmailClientID != "" && gmailClientSecret != "" && gmailUser != "" {
		gmailErr = sendViaGmailAPI(gmailUser, gmailClientID, gmailClientSecret, gmailRefreshToken, toEmail, subject, htmlBody)
		if gmailErr == nil {
			logInfo("[Email] Sent successfully via Google Gmail REST API to %s (Primary Inbox Delivered)", toEmail)
			return nil
		}
		logWarn("[Email] Gmail REST API failed: %v. Checking fallback...", gmailErr)
	}

	// 2. Check Brevo API (HTTPS port 443 - works on Render Free Tier to ANY email address without domain requirement!)
	brevoKey := strings.TrimSpace(os.Getenv("BREVO_API_KEY"))
	if brevoKey == "" {
		brevoKey = strings.TrimSpace(os.Getenv("SENDINBLUE_API_KEY"))
	}
	var brevoErr error
	if brevoKey != "" {
		brevoErr = sendViaBrevoAPI(brevoKey, toEmail, greetingName, subject, htmlBody)
		if brevoErr == nil {
			logInfo("[Email] Sent successfully via Brevo API to %s", toEmail)
			return nil
		}
		logWarn("[Email] Brevo API failed: %v. Checking fallback...", brevoErr)
	}

	// 3. Check Resend API (HTTPS port 443)
	resendKey := strings.TrimSpace(os.Getenv("RESEND_API_KEY"))
	if resendKey == "" {
		resendKey = strings.TrimSpace(os.Getenv("RESEND_KEY"))
	}
	var resendErr error
	if resendKey != "" {
		resendErr = sendViaResendAPI(resendKey, toEmail, subject, htmlBody)
		if resendErr == nil {
			logInfo("[Email] Sent successfully via Resend API to %s", toEmail)
			return nil
		}
		logWarn("[Email] Resend API failed: %v. Checking fallback...", resendErr)
	}

	// 4. Fallback to standard SMTP
	cfg := getSMTPConfig()
	if cfg.Configured {
		err := sendEmailViaSMTP(cfg, toEmail, subject, htmlBody)
		if err == nil {
			logInfo("[Email] Sent successfully via SMTP to %s", toEmail)
			return nil
		}
		if strings.Contains(err.Error(), "timeout") || strings.Contains(err.Error(), "i/o timeout") {
			return fmt.Errorf("SMTP connection timed out: Render Free Tier blocks outbound SMTP ports 25, 465, and 587. Please add GMAIL_REFRESH_TOKEN or BREVO_API_KEY to Render Environment Variables (works over HTTPS 443)")
		}
		return err
	}

	if gmailErr != nil {
		return fmt.Errorf("Gmail API email delivery failed: %w", gmailErr)
	}
	if brevoErr != nil {
		return fmt.Errorf("Brevo email delivery failed: %w", brevoErr)
	}
	if resendErr != nil {
		return fmt.Errorf("Resend email delivery failed: %w", resendErr)
	}

	if gmailRefreshToken == "" && brevoKey == "" && resendKey == "" && !cfg.Configured {
		logWarn("[Email DEV] No email provider configured on server. Please set GMAIL_REFRESH_TOKEN or BREVO_API_KEY (works over HTTPS 443).")
		return errors.New("no email provider configured. On Render Free Tier, please set GMAIL_REFRESH_TOKEN or BREVO_API_KEY in environment variables")
	}

	return errors.New("failed to deliver email via configured providers")
}

// sendAuthOTPEmail formats and delivers a 1-time signup/login verification OTP email
func sendAuthOTPEmail(toEmail, toName, otpCode string) error {
	greetingName := strings.TrimSpace(toName)
	if greetingName == "" {
		greetingName = "Candidate"
	}

	subject := fmt.Sprintf("%s is your InterviewPal verification code", otpCode)

	htmlBody := fmt.Sprintf(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f19; color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 500px; margin: 0 auto; background: #131b2e; border: 1px solid #1e293b; border-radius: 14px; padding: 32px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5); }
    .badge { display: inline-block; padding: 4px 12px; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 20px; color: #38bdf8; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; margin-bottom: 20px; }
    h1 { font-size: 22px; font-weight: 700; color: #ffffff; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; color: #cbd5e1; line-height: 1.6; margin-bottom: 18px; }
    .otp-box { background: #090d16; border: 2px dashed #0284c7; border-radius: 10px; padding: 22px; text-align: center; margin: 24px 0; }
    .otp-code { font-family: 'Courier New', Courier, monospace; font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #38bdf8; }
    .otp-hint { font-size: 12px; color: #94a3b8; margin-top: 8px; }
    .features { background: rgba(34, 197, 94, 0.08); border-left: 3px solid #22c55e; padding: 12px 16px; border-radius: 4px; font-size: 12px; color: #86efac; margin: 20px 0; }
    .footer { font-size: 12px; color: #64748b; text-align: center; margin-top: 28px; border-top: 1px solid #1e293b; padding-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge"> ACCOUNT VERIFICATION</div>
    <h1>Welcome to InterviewPal, %s!</h1>
    <p>Please use the following 1-time verification code to verify your email address and activate your account:</p>
    
    <div class="otp-box">
      <div class="otp-code">%s</div>
      <div class="otp-hint">This code expires in 10 minutes. Please do not share it with anyone.</div>
    </div>

    <div class="features">
      <strong> Cloud Anti-Repetition Activated:</strong> Once verified, questions you practice will automatically be saved to your cloud profile so you never repeat questions in future mock interviews!
    </div>

    <p>If you didn't request this verification code, you can safely ignore this email.</p>
    
    <div class="footer">
      InterviewPal • AI-Powered Interview Preparation & Assessment Engine
    </div>
  </div>
</body>
</html>`, greetingName, otpCode)

	logInfo("[AUTH OTP] Code for %s: %s", toEmail, otpCode)
	return deliverGenericEmail(toEmail, greetingName, subject, htmlBody)
}

// getSessionActiveOTPs returns all currently active OTP codes for an assessment session (for Admin visibility)
func getSessionActiveOTPs(sessionID string) []map[string]any {
	otpStoreMu.RLock()
	defer otpStoreMu.RUnlock()

	var list []map[string]any
	now := time.Now()
	cleanSessionID := strings.TrimSpace(sessionID)

	for _, rec := range otpStore {
		if strings.EqualFold(rec.SessionID, cleanSessionID) && now.Before(rec.ExpiresAt) {
			list = append(list, map[string]any{
				"email":     rec.Email,
				"code":      rec.Code,
				"verified":  rec.Verified,
				"attempts":  rec.Attempts,
				"expiresIn": int(rec.ExpiresAt.Sub(now).Seconds()),
			})
		}
	}
	return list
}

// getFrontendBaseURL determines the URL to the frontend for email links
func getFrontendBaseURL(r *http.Request) string {
	// 1. Explicit environment variables
	if envURL := strings.TrimSpace(os.Getenv("FRONTEND_URL")); envURL != "" {
		return strings.TrimRight(envURL, "/")
	}
	if envURL := strings.TrimSpace(os.Getenv("APP_URL")); envURL != "" {
		return strings.TrimRight(envURL, "/")
	}

	// 2. Incoming Origin or Referer header if available
	if r != nil {
		if origin := strings.TrimSpace(r.Header.Get("Origin")); origin != "" && strings.HasPrefix(origin, "http") {
			return strings.TrimRight(origin, "/")
		}
		if referer := strings.TrimSpace(r.Header.Get("Referer")); referer != "" && strings.HasPrefix(referer, "http") {
			if u, err := url.Parse(referer); err == nil && u.Host != "" {
				return fmt.Sprintf("%s://%s", u.Scheme, u.Host)
			}
		}
	}

	// 3. Live production fallback on DuckDNS
	return "https://interview-pal.duckdns.org"
}

// sendAdminGrantedEmail notifies a user that they have been granted Administrator position on InterviewPal
func sendAdminGrantedEmail(toEmail, toName, frontendURL string) error {
	cleanEmail := strings.ToLower(strings.TrimSpace(toEmail))
	greetingName := strings.TrimSpace(toName)
	if greetingName == "" {
		greetingName = "Colleague"
	}

	signupURL := fmt.Sprintf("%s/?auth=signup", strings.TrimRight(frontendURL, "/"))
	subject := "️ You have been granted an Admin position for InterviewPal"

	htmlBody := fmt.Sprintf(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0a0a0a; color: #f4f4f5; margin: 0; padding: 24px; }
    .card { max-width: 540px; margin: 0 auto; background: #141414; border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 16px; padding: 32px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6); }
    .badge { display: inline-block; padding: 5px 14px; background: rgba(0, 150, 136, 0.15); border: 1px solid rgba(0, 150, 136, 0.4); border-radius: 20px; color: #2dd4bf; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; margin-bottom: 20px; }
    h1 { font-size: 22px; font-weight: 700; color: #ffffff; margin-top: 0; margin-bottom: 12px; }
    p { font-size: 14px; color: #a1a1aa; line-height: 1.6; margin-bottom: 18px; }
    .highlight-box { background: rgba(0, 150, 136, 0.08); border-left: 4px solid #009688; border-radius: 8px; padding: 16px 20px; margin: 24px 0; }
    .highlight-box p { color: #e4e4e7; margin: 0; font-size: 14px; font-weight: 500; }
    .btn-container { text-align: center; margin: 30px 0 24px; }
    .action-btn { display: inline-block; background: linear-gradient(135deg, #009688, #10b981); color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700; font-size: 15px; box-shadow: 0 4px 14px rgba(0, 150, 136, 0.4); }
    .link-alt { font-size: 13px; color: #71717a; text-align: center; word-break: break-all; margin-top: 14px; }
    .link-alt a { color: #2dd4bf; text-decoration: underline; font-weight: 600; }
    .perks-list { background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 10px; padding: 16px 20px; margin: 20px 0; }
    .perks-list h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.5px; color: #e4e4e7; margin: 0 0 10px 0; }
    .perks-list ul { margin: 0; padding-left: 18px; color: #a1a1aa; font-size: 13px; line-height: 1.6; }
    .footer { font-size: 12px; color: #52525b; text-align: center; margin-top: 28px; border-top: 1px solid rgba(255, 255, 255, 0.08); padding-top: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">️ ADMINISTRATOR APPOINTMENT</div>
    <h1>Hello, %s</h1>
    <p>You have been granted an <strong>Administrator position</strong> for <strong>InterviewPal</strong> by the system owner.</p>
    
    <div class="highlight-box">
      <p>Please create an account in InterviewPal using this email (<strong>%s</strong>) to claim and activate your administrator privileges:</p>
    </div>

    <div class="btn-container">
      <a href="%s" class="action-btn">Create Account / Sign In</a>
      <div class="link-alt">
        Direct link: <a href="%s">%s</a>
      </div>
    </div>

    <div class="perks-list">
      <h3>Your Administrator Privileges Include:</h3>
      <ul>
        <li>Access to the secure <strong>Interviewer Assessment Management Portal</strong></li>
        <li>Creation & hosting of scheduled proctored interview rooms</li>
        <li>Real-time candidate monitoring, verification, and score assessment</li>
        <li>Bypass all interview usage cooldowns and rate limits</li>
      </ul>
    </div>

    <p style="font-size: 12px; color: #71717a;">Please make sure you register or log in with <strong>%s</strong> so your administrator privileges are automatically activated.</p>
    
    <div class="footer">
      InterviewPal • AI-Powered Interview Preparation & Assessment Engine
    </div>
  </div>
</body>
</html>`, greetingName, cleanEmail, signupURL, signupURL, signupURL, cleanEmail)

	logInfo("[Admin Email] Dispatching admin granted notification to %s", cleanEmail)
	return deliverGenericEmail(cleanEmail, greetingName, subject, htmlBody)
}

