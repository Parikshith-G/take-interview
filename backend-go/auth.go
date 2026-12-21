package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

var (
	userAuthSecret = getEnv("USER_AUTH_SECRET", "interview-pal-user-token-secret-2026-very-secure-salt")
	userTokensMu   sync.RWMutex
	userTokens     = make(map[string]int64) // cache: token -> expiry unix
)

// -------------------------------------------------------------
// User Auth Tokens (Stateless HMAC SHA-256)
// -------------------------------------------------------------

func generateUserToken(user *User) string {
	expiry := time.Now().Add(30 * 24 * time.Hour).Unix()
	data := fmt.Sprintf("%s:%d", user.ID, expiry)
	h := hmac.New(sha256.New, []byte(userAuthSecret))
	h.Write([]byte(data))
	sig := hex.EncodeToString(h.Sum(nil))
	token := fmt.Sprintf("%s.%d.%s", user.ID, expiry, sig)

	userTokensMu.Lock()
	userTokens[token] = expiry
	userTokensMu.Unlock()
	return token
}

func parseUserToken(token string) (string, bool) {
	if token == "" {
		return "", false
	}

	userTokensMu.RLock()
	expiry, exists := userTokens[token]
	userTokensMu.RUnlock()
	if exists && time.Now().Unix() < expiry {
		parts := strings.Split(token, ".")
		if len(parts) == 3 {
			return parts[0], true
		}
	}

	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", false
	}

	userID := parts[0]
	exp, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || time.Now().Unix() >= exp {
		return "", false
	}

	data := fmt.Sprintf("%s:%d", userID, exp)
	h := hmac.New(sha256.New, []byte(userAuthSecret))
	h.Write([]byte(data))
	expectedSig := hex.EncodeToString(h.Sum(nil))

	if hmac.Equal([]byte(parts[2]), []byte(expectedSig)) {
		userTokensMu.Lock()
		userTokens[token] = exp
		userTokensMu.Unlock()
		return userID, true
	}
	return "", false
}

func getUserFromRequest(r *http.Request) (*User, error) {
	authHeader := r.Header.Get("Authorization")
	token := ""
	if strings.HasPrefix(authHeader, "Bearer ") {
		token = strings.TrimPrefix(authHeader, "Bearer ")
	} else if customToken := r.Header.Get("X-User-Token"); customToken != "" {
		token = customToken
	}

	if strings.TrimSpace(token) == "" {
		return nil, nil
	}

	userID, ok := parseUserToken(strings.TrimSpace(token))
	if !ok {
		return nil, errors.New("invalid or expired token")
	}

	user, exists := getUserByID(userID)
	if !exists {
		return nil, errors.New("user not found")
	}
	return user, nil
}

// -------------------------------------------------------------
// Auth OTP Management (Email Verification)
// -------------------------------------------------------------

type AuthOTPRecord struct {
	Email       string    `json:"email"`
	Name        string    `json:"name"`
	Code        string    `json:"code"`
	ExpiresAt   time.Time `json:"expiresAt"`
	ResendAfter time.Time `json:"resendAfter"`
	Attempts    int       `json:"attempts"`
}

var (
	authOTPStore   = make(map[string]*AuthOTPRecord)
	authOTPStoreMu sync.RWMutex
)

func requestAuthOTP(email, name string) (resendCooldown int, err error) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if !isValidEmail(cleanEmail) {
		return 0, ErrInvalidEmail
	}

	authOTPStoreMu.Lock()
	now := time.Now()
	rec, exists := authOTPStore[cleanEmail]
	if exists && now.Before(rec.ResendAfter) {
		remaining := int(rec.ResendAfter.Sub(now).Seconds())
		authOTPStoreMu.Unlock()
		return remaining, ErrCooldownActive
	}

	code := generate6DigitOTP()
	authOTPStore[cleanEmail] = &AuthOTPRecord{
		Email:       cleanEmail,
		Name:        name,
		Code:        code,
		ExpiresAt:   now.Add(10 * time.Minute),
		ResendAfter: now.Add(60 * time.Second),
		Attempts:    0,
	}
	authOTPStoreMu.Unlock()

	// Dispatch verification email
	if err := sendAuthOTPEmail(cleanEmail, name, code); err != nil {
		logError("[Auth OTP] Failed to send OTP to %s: %v", cleanEmail, err)
		return 0, fmt.Errorf("failed to send verification email: %w", err)
	}

	return 60, nil
}

func verifyAuthOTP(email, code string) (bool, string) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	cleanCode := strings.TrimSpace(code)

	authOTPStoreMu.Lock()
	defer authOTPStoreMu.Unlock()

	rec, exists := authOTPStore[cleanEmail]
	if !exists {
		return false, "No active verification code found for this email. Please request a new code."
	}

	now := time.Now()
	if now.After(rec.ExpiresAt) {
		delete(authOTPStore, cleanEmail)
		return false, "Verification code has expired. Please request a new code."
	}

	if rec.Attempts >= 5 {
		delete(authOTPStore, cleanEmail)
		return false, "Too many incorrect attempts. Please request a new verification code."
	}

	if rec.Code != cleanCode {
		rec.Attempts++
		remaining := 5 - rec.Attempts
		return false, fmt.Sprintf("Incorrect verification code. %d attempts remaining.", remaining)
	}

	delete(authOTPStore, cleanEmail)
	return true, "Email verified successfully."
}

// -------------------------------------------------------------
// Google OAuth Tokeninfo Verification
// -------------------------------------------------------------

type GoogleTokenInfo struct {
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified string `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
}

func verifyGoogleIDToken(credential string) (*GoogleTokenInfo, error) {
	cleanCred := strings.TrimSpace(credential)
	if cleanCred == "" {
		return nil, errors.New("empty Google credential")
	}

	endpoint := "https://oauth2.googleapis.com/tokeninfo?id_token=" + url.QueryEscape(cleanCred)
	client := &http.Client{Timeout: 10 * time.Second}

	resp, err := client.Get(endpoint)
	if err != nil {
		return nil, fmt.Errorf("failed to reach Google tokeninfo endpoint: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("invalid Google token (status %d)", resp.StatusCode)
	}

	var info GoogleTokenInfo
	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		return nil, fmt.Errorf("failed to decode Google tokeninfo: %w", err)
	}

	if info.Email == "" {
		return nil, errors.New("no email found in Google ID token")
	}

	// Verify email is verified by Google
	if info.EmailVerified != "true" && info.EmailVerified != "1" {
		return nil, errors.New("google email is not verified")
	}

	return &info, nil
}

func generateRandomUserID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return fmt.Sprintf("usr_%s", hex.EncodeToString(b))
}

// -------------------------------------------------------------
// HTTP Handlers
// -------------------------------------------------------------

// GET /api/auth/config
func handleAuthConfig(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	googleClientID := getEnv("VITE_GOOGLE_CLIENT_ID", "")
	if googleClientID == "" {
		googleClientID = getEnv("GOOGLE_CLIENT_ID", "")
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success":        true,
		"googleClientId": googleClientID,
	})
}

// POST /api/auth/signup
func handleAuthSignup(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req AuthSignupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse signup data", http.StatusBadRequest)
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(req.Email))
	if !isValidEmail(cleanEmail) {
		writeError(w, "INVALID_EMAIL", "Please enter a valid email address", http.StatusBadRequest)
		return
	}

	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = strings.Split(cleanEmail, "@")[0]
	}

	if len(req.Password) < 6 {
		writeError(w, "INVALID_PASSWORD", "Password must be at least 6 characters long", http.StatusBadRequest)
		return
	}

	existingUser, exists := getUserByEmail(cleanEmail)
	if exists && existingUser.IsVerified {
		writeError(w, "EMAIL_EXISTS", "An account with this email already exists. Please log in.", http.StatusBadRequest)
		return
	}

	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		logError("[Auth] Failed to hash password: %v", err)
		writeError(w, "SERVER_ERROR", "Failed to process security credentials", http.StatusInternalServerError)
		return
	}

	var user *User
	if exists {
		// Update pending unverified user with new credentials
		user = existingUser
		user.Name = name
		user.PasswordHash = string(hashedPassword)
		user.AuthProvider = "email"
		user.UpdatedAt = time.Now().UnixMilli()
	} else {
		user = &User{
			ID:            generateRandomUserID(),
			Email:         cleanEmail,
			Name:          name,
			AuthProvider:  "email",
			PasswordHash:  string(hashedPassword),
			IsVerified:    false,
			DoneQuestions: []string{},
			CreatedAt:     time.Now().UnixMilli(),
			UpdatedAt:     time.Now().UnixMilli(),
		}
	}

	if err := saveUser(user); err != nil {
		logError("[Auth] Failed to save user: %v", err)
		writeError(w, "SERVER_ERROR", "Failed to register account", http.StatusInternalServerError)
		return
	}

	cooldown, err := requestAuthOTP(cleanEmail, name)
	if err != nil {
		// In standalone FirstRound HQ mode without SMTP/OTP configured, activate account directly with password auth.
		logWarn("[Auth] OTP delivery unavailable for %s (%v); activating account directly with password auth.", cleanEmail, err)
		user.IsVerified = true
		user.UpdatedAt = time.Now().UnixMilli()
		if isGodEmail(user.Email) {
			user.Role = "god"
		} else if user.Role == "" {
			user.Role = "user"
		}
		if saveErr := saveUser(user); saveErr != nil {
			logError("[Auth] Failed to activate user %s: %v", cleanEmail, saveErr)
			writeError(w, "SERVER_ERROR", "Failed to activate account", http.StatusInternalServerError)
			return
		}
		token := generateUserToken(user)
		user.HasPassword = user.PasswordHash != ""
		writeJSON(w, http.StatusOK, AuthResponse{
			Success:              true,
			Token:                token,
			User:                 user,
			Message:              "Account created successfully!",
			RequiresVerification: false,
		})
		return
	}

	logInfo("[Auth] Signup initiated for %s (%s). OTP sent.", cleanEmail, name)
	writeJSON(w, http.StatusOK, AuthResponse{
		Success:              true,
		Message:              "Verification code sent to your email. Please verify to activate your account.",
		RequiresVerification: true,
		ResendCooldown:       cooldown,
	})
}

// POST /api/auth/verify-signup-otp
func handleAuthVerifySignupOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req AuthVerifyOTPRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse verification request", http.StatusBadRequest)
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(req.Email))
	user, exists := getUserByEmail(cleanEmail)
	if !exists {
		writeError(w, "USER_NOT_FOUND", "Account not found for this email address", http.StatusNotFound)
		return
	}

	ok, msg := verifyAuthOTP(cleanEmail, req.Code)
	if !ok {
		writeError(w, "INVALID_OTP", msg, http.StatusBadRequest)
		return
	}

	user.IsVerified = true
	user.UpdatedAt = time.Now().UnixMilli()
	if err := saveUser(user); err != nil {
		logError("[Auth] Failed to update user verified state: %v", err)
	}

	token := generateUserToken(user)
	user.HasPassword = user.PasswordHash != ""
	logInfo("[Auth] User %s verified successfully. Auth token issued.", cleanEmail)

	writeJSON(w, http.StatusOK, AuthResponse{
		Success: true,
		Token:   token,
		User:    user,
		Message: "Email verified successfully! Welcome to InterviewPal.",
	})
}

// POST /api/auth/resend-otp
func handleAuthResendOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req AuthResendOTPRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse request", http.StatusBadRequest)
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(req.Email))
	user, exists := getUserByEmail(cleanEmail)
	if !exists {
		writeError(w, "USER_NOT_FOUND", "Account not found for this email address", http.StatusNotFound)
		return
	}

	cooldown, err := requestAuthOTP(cleanEmail, user.Name)
	if err != nil {
		if errors.Is(err, ErrCooldownActive) {
			writeError(w, "COOLDOWN_ACTIVE", fmt.Sprintf("Please wait %d seconds before requesting another code", cooldown), http.StatusTooManyRequests)
			return
		}
		logError("[Auth OTP] Resend failed for %s: %v", cleanEmail, err)
		writeError(w, "OTP_FAILED", "Unable to send verification code at this time. Please try again in a few moments.", http.StatusInternalServerError)
		return
	}

	logInfo("[Auth] Resent OTP to %s", cleanEmail)
	writeJSON(w, http.StatusOK, AuthResponse{
		Success:        true,
		Message:        "A new verification code has been sent to your email.",
		ResendCooldown: cooldown,
	})
}

// POST /api/auth/login
func handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req AuthLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse login credentials", http.StatusBadRequest)
		return
	}

	cleanIdentifier := strings.TrimSpace(req.Email)
	user, exists := getUserByEmailOrUsername(cleanIdentifier)
	if !exists {
		writeError(w, "INVALID_CREDENTIALS", "Invalid email/username or password", http.StatusUnauthorized)
		return
	}

	if user.AuthProvider == "google" && user.PasswordHash == "" {
		writeError(w, "USE_GOOGLE_AUTH", "This account was created with Google and doesn't have a password set yet. Please sign in with Google once, open Account Settings, and set a password to enable password login on your work laptop.", http.StatusBadRequest)
		return
	}

	if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)); err != nil {
		writeError(w, "INVALID_CREDENTIALS", "Invalid email/username or password", http.StatusUnauthorized)
		return
	}

	if !user.IsVerified {
		cooldown, _ := requestAuthOTP(user.Email, user.Name)
		writeJSON(w, http.StatusForbidden, AuthResponse{
			Success:              false,
			RequiresVerification: true,
			ResendCooldown:       cooldown,
			Message:              "Your email is not verified yet. A verification code has been sent to your inbox.",
		})
		return
	}

	token := generateUserToken(user)
	user.HasPassword = true
	logInfo("[Auth] Successful login for user: %s", user.Email)
	writeJSON(w, http.StatusOK, AuthResponse{
		Success: true,
		Token:   token,
		User:    user,
		Message: "Logged in successfully",
	})
}

// POST /api/auth/google
func handleAuthGoogle(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req GoogleAuthRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse Google credential", http.StatusBadRequest)
		return
	}

	info, err := verifyGoogleIDToken(req.Credential)
	if err != nil {
		logError("[Google Auth] Token verification failed: %v", err)
		writeError(w, "GOOGLE_AUTH_FAILED", "Google authentication could not be completed. Please try again.", http.StatusUnauthorized)
		return
	}

	cleanEmail := strings.ToLower(strings.TrimSpace(info.Email))
	user, exists := getUserByEmail(cleanEmail)
	now := time.Now().UnixMilli()

	if exists {
		// Existing user: ensure marked verified and sync profile info
		user.IsVerified = true
		if !user.NameCustomized && user.Name == "" {
			user.Name = info.Name
		}
		if !user.AvatarCustomized && user.Avatar == "" && info.Picture != "" {
			user.Avatar = info.Picture
		}
		user.UpdatedAt = now
	} else {
		// New user from Google
		name := strings.TrimSpace(info.Name)
		if name == "" {
			name = strings.Split(cleanEmail, "@")[0]
		}
		user = &User{
			ID:            fmt.Sprintf("usr_g_%s", info.Sub),
			Email:         cleanEmail,
			Name:          name,
			Avatar:        info.Picture,
			AuthProvider:  "google",
			IsVerified:    true,
			DoneQuestions: []string{},
			CreatedAt:     now,
			UpdatedAt:     now,
		}
	}

	if err := saveUser(user); err != nil {
		logError("[Google Auth] Failed to save user %s: %v", cleanEmail, err)
		writeError(w, "SERVER_ERROR", "Failed to persist user profile", http.StatusInternalServerError)
		return
	}

	token := generateUserToken(user)
	user.HasPassword = user.PasswordHash != ""
	logInfo("[Google Auth] Successful Google sign-in for: %s", cleanEmail)
	writeJSON(w, http.StatusOK, AuthResponse{
		Success: true,
		Token:   token,
		User:    user,
		Message: "Signed in with Google successfully",
	})
}

// GET /api/auth/me
func handleAuthMe(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHORIZED", "Not authenticated", http.StatusUnauthorized)
		return
	}
	user.HasPassword = user.PasswordHash != ""

	writeJSON(w, http.StatusOK, map[string]any{
		"success":            true,
		"user":               user,
		"doneQuestionsCount": len(user.DoneQuestions) + len(user.ImportedQuestions),
	})
}

// PUT /api/auth/profile
func handleAuthProfile(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHORIZED", "Authentication required to update your profile", http.StatusUnauthorized)
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, (2<<20)+4096)
	var req UpdateProfileRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse profile settings", http.StatusBadRequest)
		return
	}

	name := strings.TrimSpace(req.Name)
	if name == "" || len([]rune(name)) > 60 {
		writeError(w, "INVALID_NAME", "Username must contain between 1 and 60 characters", http.StatusBadRequest)
		return
	}
	if !validProfileAvatar(req.Avatar) {
		writeError(w, "INVALID_AVATAR", "Profile photo must be a PNG, JPEG, or WebP image up to 1 MB, or an HTTPS image URL", http.StatusBadRequest)
		return
	}
	allLinksCount := len(req.ResumeLinks) + len(req.ResumeCustomLinks) + len(req.ResumeProjectLinks)
	if len([]rune(req.ResumePhone)) > 40 || allLinksCount > 40 || len([]rune(req.ResumeExperience)) > 3000 {
		writeError(w, "INVALID_PROFILE", "Phone number, links, or experience exceed the allowed limits", http.StatusBadRequest)
		return
	}
	checkUrl := func(u string) bool {
		u = strings.TrimSpace(u)
		return u == "" || validResumeURL(u)
	}
	if !checkUrl(req.ResumeLinkedIn) || !checkUrl(req.ResumeGitHub) || !checkUrl(req.ResumePortfolio) {
		writeError(w, "INVALID_PROFILE", "Profile URLs must be valid HTTP or HTTPS links", http.StatusBadRequest)
		return
	}
	for _, link := range req.ResumeCustomLinks {
		if len([]rune(link.Label)) > 80 || len(link.URL) > 2048 || (strings.TrimSpace(link.URL) != "" && !validResumeURL(link.URL)) {
			writeError(w, "INVALID_PROFILE", "Each custom link must have a valid URL", http.StatusBadRequest)
			return
		}
	}
	for _, p := range req.ResumeProjectLinks {
		if len([]rune(p.Title)) > 120 || (strings.TrimSpace(p.GithubURL) != "" && !validResumeURL(p.GithubURL)) || (strings.TrimSpace(p.LiveURL) != "" && !validResumeURL(p.LiveURL)) {
			writeError(w, "INVALID_PROFILE", "Project links must have valid URLs", http.StatusBadRequest)
			return
		}
	}

	user.Name = name
	user.Avatar = strings.TrimSpace(req.Avatar)
	user.ResumePhone = strings.TrimSpace(req.ResumePhone)
	user.ResumeLinkedIn = strings.TrimSpace(req.ResumeLinkedIn)
	user.ResumeGitHub = strings.TrimSpace(req.ResumeGitHub)
	user.ResumePortfolio = strings.TrimSpace(req.ResumePortfolio)
	user.ResumeCustomLinks = cleanResumeLinks(req.ResumeCustomLinks)
	user.ResumeProjectLinks = cleanProjectLinks(req.ResumeProjectLinks)
	user.ResumeTemplate = strings.TrimSpace(req.ResumeTemplate)

	// Keep user.ResumeLinks backward-compatible with all profile links
	var legacyLinks []ResumeLink
	if user.ResumeLinkedIn != "" {
		legacyLinks = append(legacyLinks, ResumeLink{Label: "LinkedIn", URL: user.ResumeLinkedIn})
	}
	if user.ResumeGitHub != "" {
		legacyLinks = append(legacyLinks, ResumeLink{Label: "GitHub", URL: user.ResumeGitHub})
	}
	if user.ResumePortfolio != "" {
		legacyLinks = append(legacyLinks, ResumeLink{Label: "Portfolio", URL: user.ResumePortfolio})
	}
	legacyLinks = append(legacyLinks, user.ResumeCustomLinks...)
	user.ResumeLinks = cleanResumeLinks(legacyLinks)

	user.ResumeExperience = strings.TrimSpace(req.ResumeExperience)
	user.NameCustomized = true
	user.AvatarCustomized = true
	user.UpdatedAt = time.Now().UnixMilli()
	user.HasPassword = user.PasswordHash != ""
	if err := saveUser(user); err != nil {
		writeError(w, "SERVER_ERROR", "Failed to save profile settings", http.StatusInternalServerError)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"success": true, "user": user})
}

func validProfileAvatar(avatar string) bool {
	avatar = strings.TrimSpace(avatar)
	if avatar == "" {
		return true
	}
	if strings.HasPrefix(avatar, "https://") {
		return len(avatar) <= 2048
	}

	comma := strings.IndexByte(avatar, ',')
	if comma < 0 || !strings.HasSuffix(strings.ToLower(avatar[:comma]), ";base64") {
		return false
	}
	header := strings.ToLower(avatar[:comma])
	if header != "data:image/png;base64" && header != "data:image/jpeg;base64" && header != "data:image/webp;base64" {
		return false
	}
	decoded, err := base64.StdEncoding.DecodeString(avatar[comma+1:])
	return err == nil && len(decoded) <= 1<<20
}

// PUT /api/auth/password
func handleAuthPassword(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHORIZED", "Authentication required to update your password", http.StatusUnauthorized)
		return
	}

	var req UpdatePasswordRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse password settings", http.StatusBadRequest)
		return
	}
	newPasswordBytes := []byte(req.NewPassword)
	if len(newPasswordBytes) < 8 || len(newPasswordBytes) > 72 {
		writeError(w, "INVALID_PASSWORD", "Password must contain between 8 and 72 bytes", http.StatusBadRequest)
		return
	}
	if user.PasswordHash != "" {
		if err := bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.CurrentPassword)); err != nil {
			writeError(w, "INVALID_PASSWORD", "Current password is incorrect", http.StatusUnauthorized)
			return
		}
	}

	hashedPassword, err := bcrypt.GenerateFromPassword(newPasswordBytes, bcrypt.DefaultCost)
	if err != nil {
		logError("[Auth] Failed to hash updated password: %v", err)
		writeError(w, "SERVER_ERROR", "Failed to update password", http.StatusInternalServerError)
		return
	}
	user.PasswordHash = string(hashedPassword)
	user.HasPassword = true
	user.UpdatedAt = time.Now().UnixMilli()
	if err := saveUser(user); err != nil {
		writeError(w, "SERVER_ERROR", "Failed to save password", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "user": user})
}

// GET, POST, DELETE /api/user/done-questions
func handleUserDoneQuestions(w http.ResponseWriter, r *http.Request) {
	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHORIZED", "Authentication required to access saved questions", http.StatusUnauthorized)
		return
	}

	switch r.Method {
	case http.MethodGet:
		questions := append([]string(nil), user.DoneQuestions...)
		seen := make(map[string]bool, len(questions))
		for _, question := range questions {
			seen[strings.ToLower(strings.TrimSpace(question))] = true
		}
		for _, question := range user.ImportedQuestions {
			key := strings.ToLower(strings.TrimSpace(question))
			if key != "" && !seen[key] {
				seen[key] = true
				questions = append(questions, question)
			}
		}
		writeJSON(w, http.StatusOK, UserDoneQuestionsResponse{
			Success:   true,
			Count:     len(questions),
			Questions: questions,
		})

	case http.MethodPost:
		var req AddDoneQuestionsRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, "INVALID_REQUEST", "Failed to parse questions", http.StatusBadRequest)
			return
		}
		updated, err := addUserDoneQuestions(user.ID, req.Questions)
		if err != nil {
			writeError(w, "UPDATE_FAILED", err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, UserDoneQuestionsResponse{
			Success:   true,
			Count:     len(updated),
			Questions: updated,
		})

	case http.MethodDelete:
		if err := clearUserDoneQuestions(user.ID); err != nil {
			writeError(w, "DELETE_FAILED", err.Error(), http.StatusInternalServerError)
			return
		}
		if _, err := updateUserImportedQuestions(user.ID, nil, nil, true); err != nil {
			writeError(w, "DELETE_FAILED", err.Error(), http.StatusInternalServerError)
			return
		}
		logInfo("[DoneQuestions] User %s cleared their saved questions history", user.ID)
		writeJSON(w, http.StatusOK, map[string]any{
			"success":   true,
			"count":     0,
			"questions": []string{},
			"message":   "Question memory successfully reset",
		})

	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

// GET, POST, DELETE /api/user/imported-questions
func handleUserImportedQuestions(w http.ResponseWriter, r *http.Request) {
	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHORIZED", "Authentication required to access your question archive", http.StatusUnauthorized)
		return
	}

	switch r.Method {
	case http.MethodPost:
		var req AddDoneQuestionsRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, "INVALID_REQUEST", "Failed to parse imported questions", http.StatusBadRequest)
			return
		}
		questions, err := updateUserImportedQuestions(user.ID, req.Questions, nil, false)
		if err != nil {
			writeError(w, "UPDATE_FAILED", err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, UserDoneQuestionsResponse{Success: true, Count: len(questions), Questions: questions})

	case http.MethodDelete:
		var req AddDoneQuestionsRequest
		if r.Body != nil && r.ContentLength != 0 {
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				writeError(w, "INVALID_REQUEST", "Failed to parse questions to remove", http.StatusBadRequest)
				return
			}
		}
		clear := len(req.Questions) == 0
		questions, err := updateUserImportedQuestions(user.ID, nil, req.Questions, clear)
		if err != nil {
			writeError(w, "UPDATE_FAILED", err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, UserDoneQuestionsResponse{Success: true, Count: len(questions), Questions: questions})

	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

// mergeWithUserDoneQuestions combines request-supplied excluded questions with cloud-stored questions
func mergeWithUserDoneQuestions(r *http.Request, explicitExcluded []string) ([]string, *User) {
	user, _ := getUserFromRequest(r)
	if user == nil || (len(user.DoneQuestions) == 0 && len(user.ImportedQuestions) == 0) {
		return explicitExcluded, user
	}

	seen := make(map[string]bool)
	merged := make([]string, 0, len(user.DoneQuestions)+len(user.ImportedQuestions)+len(explicitExcluded))

	for _, q := range append(append([]string(nil), user.DoneQuestions...), user.ImportedQuestions...) {
		k := strings.ToLower(strings.TrimSpace(q))
		if !seen[k] && len(k) > 5 {
			seen[k] = true
			merged = append(merged, q)
		}
	}

	for _, q := range explicitExcluded {
		k := strings.ToLower(strings.TrimSpace(q))
		if !seen[k] && len(k) > 5 {
			seen[k] = true
			merged = append(merged, q)
		}
	}

	logInfo("[CloudAntiRepetition] Loaded %d cloud-saved questions for user %s (total anti-repetition: %d)",
		len(user.DoneQuestions)+len(user.ImportedQuestions), user.Email, len(merged))
	return merged, user
}

// mergeWithRelevantUserQuestions keeps complete question history in storage but places only
// semantically relevant history in the current model prompt.
func mergeWithRelevantUserQuestions(r *http.Request, explicitExcluded []string, query string) ([]string, *User) {
	user, _ := getUserFromRequest(r)
	if user == nil {
		clientID := strings.TrimSpace(r.Header.Get("X-Client-ID"))
		if clientID != "" {
			guestID := "guest:" + clientID
			return retrieveGuestQuestionMemory(guestID, explicitExcluded, query), nil
		}
		return fitQuestionMemoryContext(prioritizeQuestionMemory(query, explicitExcluded)), nil
	}
	merged := prioritizeQuestionMemory(query, explicitExcluded)
	merged = append(merged, retrieveQuestionMemory(user, query)...)
	return fitQuestionMemoryContext(merged), user
}
