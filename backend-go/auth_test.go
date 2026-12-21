package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestUserTokens(t *testing.T) {
	user := &User{
		ID:    "usr_test123",
		Email: "testuser@example.com",
		Name:  "Test User",
	}

	token := generateUserToken(user)
	if token == "" {
		t.Fatalf("expected non-empty token")
	}

	parsedID, ok := parseUserToken(token)
	if !ok || parsedID != user.ID {
		t.Fatalf("parseUserToken failed: got %s, expected %s", parsedID, user.ID)
	}

	// Invalid token check
	if _, ok := parseUserToken("invalid.token.here"); ok {
		t.Fatalf("expected invalid token to fail")
	}
}

func TestUserCRUDAndDoneQuestions(t *testing.T) {
	u := &User{
		ID:            "usr_unit_test",
		Email:         "candidate@test.com",
		Name:          "Candidate One",
		AuthProvider:  "email",
		IsVerified:    true,
		DoneQuestions: []string{"Explain Java volatile visibility mechanics"},
		CreatedAt:     time.Now().UnixMilli(),
		UpdatedAt:     time.Now().UnixMilli(),
	}

	if err := saveUser(u); err != nil {
		t.Fatalf("saveUser failed: %v", err)
	}

	loaded, exists := getUserByEmail("candidate@test.com")
	if !exists || loaded.ID != u.ID {
		t.Fatalf("getUserByEmail failed")
	}

	// Case insensitivity
	loadedCase, existsCase := getUserByEmail("CANDIDATE@TEST.COM")
	if !existsCase || loadedCase.ID != u.ID {
		t.Fatalf("getUserByEmail case-insensitivity failed")
	}

	// Add new questions
	newQs := []string{
		"How does Spring @Transactional propagation work?",
		"Explain Java volatile visibility mechanics", // duplicate, should be ignored
		"What is Raft consensus algorithm?",
	}

	updated, err := addUserDoneQuestions(u.ID, newQs)
	if err != nil {
		t.Fatalf("addUserDoneQuestions failed: %v", err)
	}

	if len(updated) != 3 {
		t.Fatalf("expected 3 unique done questions, got %d: %v", len(updated), updated)
	}

	// Test mergeWithUserDoneQuestions
	req := httptest.NewRequest(http.MethodPost, "/api/interview-topics", nil)
	token := generateUserToken(u)
	req.Header.Set("Authorization", "Bearer "+token)

	merged, userFromReq := mergeWithUserDoneQuestions(req, []string{"Custom uploaded exclusion question"})
	if userFromReq == nil {
		t.Fatalf("expected userFromReq to be found")
	}
	if len(merged) != 4 {
		t.Fatalf("expected 4 merged questions, got %d", len(merged))
	}

	// Clear questions
	if err := clearUserDoneQuestions(u.ID); err != nil {
		t.Fatalf("clearUserDoneQuestions failed: %v", err)
	}

	reloaded, _ := getUserByID(u.ID)
	if len(reloaded.DoneQuestions) != 0 {
		t.Fatalf("expected 0 done questions after clear, got %d", len(reloaded.DoneQuestions))
	}
}

func TestAuthOTPVerification(t *testing.T) {
	email := "test_otp@example.com"
	code := "123456"

	authOTPStoreMu.Lock()
	authOTPStore[email] = &AuthOTPRecord{
		Email:       email,
		Name:        "Test OTP",
		Code:        code,
		ExpiresAt:   time.Now().Add(10 * time.Minute),
		ResendAfter: time.Now().Add(60 * time.Second),
		Attempts:    0,
	}
	authOTPStoreMu.Unlock()

	// Wrong code
	ok, _ := verifyAuthOTP(email, "999999")
	if ok {
		t.Fatalf("expected wrong code to fail")
	}

	// Correct code
	ok, msg := verifyAuthOTP(email, code)
	if !ok {
		t.Fatalf("expected correct code to succeed: %s", msg)
	}

	// Reusing verified code should fail
	okAgain, _ := verifyAuthOTP(email, code)
	if okAgain {
		t.Fatalf("expected reused code to fail")
	}
}

func TestInterviewRateLimitAndAdmin(t *testing.T) {
	// 1. Admin Email Check
	if !isDefaultAdminEmail("parikshithkugve@gmail.com") {
		t.Fatalf("expected parikshithkugve@gmail.com to be default admin")
	}
	if !isDefaultAdminEmail("PARIKSHITHKUGVE@GMAIL.COM") {
		t.Fatalf("expected case-insensitive match for admin")
	}
	if !isDefaultAdminEmail("parikshithkugve@gmail") {
		t.Fatalf("expected parikshithkugve@gmail to be default admin")
	}
	if isDefaultAdminEmail("random@example.com") {
		t.Fatalf("expected non-admin email to fail")
	}

	// 2. 5-Minute Rate Limit Check
	u := &User{
		ID:    "usr_ratelimit_test",
		Email: "ratelimit@example.com",
		Name:  "Rate Limit Tester",
	}
	_ = saveUser(u)

	// First interview attempt should be allowed
	allowed1, rem1 := checkAndUpdateUserInterviewRateLimit(u.ID)
	if !allowed1 || rem1 != 0 {
		t.Fatalf("expected first interview to be allowed immediately, got allowed=%t, rem=%d", allowed1, rem1)
	}

	// Immediate second attempt within 5 minutes MUST be blocked for regular users
	allowed2, rem2 := checkAndUpdateUserInterviewRateLimit(u.ID)
	if allowed2 || rem2 <= 0 || rem2 > 300 {
		t.Fatalf("expected second interview to be blocked within 5m cooldown, got allowed=%t, rem=%d", allowed2, rem2)
	}

	// 3. Admin & God Cooldown Waiver Check
	godUser := &User{
		ID:    "usr_god_test",
		Email: "parikshithkugve@gmail.com",
		Name:  "Parikshith God",
	}
	_ = saveUser(godUser)
	if !isUserGod(godUser) || godUser.Role != "god" {
		t.Fatalf("expected Parikshith to have God role, got %s", godUser.Role)
	}
	// God should NEVER be rate-limited
	for i := 0; i < 5; i++ {
		gAllowed, gRem := checkAndUpdateUserInterviewRateLimit(godUser.ID)
		if !gAllowed || gRem != 0 {
			t.Fatalf("God should bypass 5m cooldown completely, got allowed=%t, rem=%d", gAllowed, gRem)
		}
	}

	// 4. God Granting and Revoking Admin Role
	colleagueEmail := "colleague@test.com"
	adminU, err := grantAdminRole(colleagueEmail)
	if err != nil {
		t.Fatalf("grantAdminRole failed: %v", err)
	}
	if adminU.Role != "admin" {
		t.Fatalf("expected colleague role to be admin, got %s", adminU.Role)
	}
	// Admin user should also bypass 5m cooldown!
	for i := 0; i < 5; i++ {
		aAllowed, aRem := checkAndUpdateUserInterviewRateLimit(adminU.ID)
		if !aAllowed || aRem != 0 {
			t.Fatalf("Admin should bypass 5m cooldown completely, got allowed=%t, rem=%d", aAllowed, aRem)
		}
	}

	// God cannot be revoked
	if err := revokeAdminRole("parikshithkugve@gmail.com"); err == nil {
		t.Fatalf("expected error when attempting to revoke God, got nil")
	}

	// Revoke Admin
	if err := revokeAdminRole(colleagueEmail); err != nil {
		t.Fatalf("revokeAdminRole failed: %v", err)
	}
	if adminU.Role != "user" {
		t.Fatalf("expected colleague role to be user after revocation, got %s", adminU.Role)
	}
}

func TestRememberQuestionsEndpoint(t *testing.T) {
	// 1. Post questions as guest with X-Client-ID
	payload := `{"questions": ["How does Cassandra achieve eventual consistency?", "Explain Raft log compaction"], "clientId": "test_client_99"}`
	req := httptest.NewRequest(http.MethodPost, "/api/remember-questions", strings.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	handleRememberQuestions(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d: %s", w.Code, w.Body.String())
	}

	// 2. Test retrieval for guest
	guestReq := httptest.NewRequest(http.MethodPost, "/api/interview-topics", nil)
	guestReq.Header.Set("X-Client-ID", "test_client_99")
	retrieved, _ := mergeWithRelevantUserQuestions(guestReq, nil, "Cassandra consistency and replication")
	if len(retrieved) == 0 {
		t.Fatalf("expected retrieved questions for guest, got empty")
	}

	// 3. Clear guest questions
	delPayload := `{"clearAll": true, "clientId": "test_client_99"}`
	delReq := httptest.NewRequest(http.MethodDelete, "/api/remember-questions", strings.NewReader(delPayload))
	delReq.Header.Set("Content-Type", "application/json")
	delW := httptest.NewRecorder()
	handleRememberQuestions(delW, delReq)
	if delW.Code != http.StatusOK {
		t.Fatalf("expected status 200 on delete, got %d", delW.Code)
	}
}

func TestPlatformAdminDashboardAndRoleSync(t *testing.T) {
	var syncMu sync.Mutex
	var sdsMaint, rcaMaint, adsMaint bool
	var syncActions []string

	makeMockSibling := func(maintPtr *bool) *httptest.Server {
		return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			switch r.URL.Path {
			case "/api/maintenance":
				syncMu.Lock()
				val := *maintPtr
				syncMu.Unlock()
				_, _ = w.Write([]byte(`{"success":true,"maintenance":` + map[bool]string{true: "true", false: "false"}[val] + `,"message":"test"}`))
			case "/api/admin/maintenance":
				if r.Header.Get("X-Platform-Sync-Key") != platformSyncSecret() {
					w.WriteHeader(http.StatusForbidden)
					return
				}
				syncMu.Lock()
				*maintPtr = !*maintPtr
				syncMu.Unlock()
				_, _ = w.Write([]byte(`{"success":true}`))
			case "/api/admin/roles/sync":
				if r.Header.Get("X-Platform-Sync-Key") != platformSyncSecret() {
					w.WriteHeader(http.StatusForbidden)
					return
				}
				syncMu.Lock()
				syncActions = append(syncActions, r.URL.Path)
				syncMu.Unlock()
				_, _ = w.Write([]byte(`{"success":true}`))
			default:
				w.WriteHeader(http.StatusNotFound)
			}
		}))
	}

	sdsSrv := makeMockSibling(&sdsMaint)
	defer sdsSrv.Close()
	rcaSrv := makeMockSibling(&rcaMaint)
	defer rcaSrv.Close()
	adsSrv := makeMockSibling(&adsMaint)
	defer adsSrv.Close()

	t.Setenv("SDS_BACKEND_URL", sdsSrv.URL)
	t.Setenv("RCA_BACKEND_URL", rcaSrv.URL)
	t.Setenv("ADS_BACKEND_URL", adsSrv.URL)

	godUser := &User{
		ID:           "usr_god_platform_test",
		Email:        "parikshithkugve@gmail.com",
		Name:         "God Owner",
		Role:         "god",
		AuthProvider: "email",
		IsVerified:   true,
	}
	_ = saveUser(godUser)
	godToken := generateUserToken(godUser)

	adminEmail := "platform.admin@test.com"
	adminUser := &User{
		ID:           "usr_admin_platform_test",
		Email:        adminEmail,
		Name:         "Platform Admin",
		Role:         "admin",
		AuthProvider: "email",
		IsVerified:   true,
	}
	_ = saveUser(adminUser)
	adminToken := generateUserToken(adminUser)

	regularUser := &User{
		ID:           "usr_regular_platform_test",
		Email:        "regular.user@test.com",
		Name:         "Regular User",
		Role:         "user",
		AuthProvider: "email",
		IsVerified:   true,
	}
	_ = saveUser(regularUser)
	regularToken := generateUserToken(regularUser)

	// 1. Regular user is forbidden from platform status & maintenance
	stReq := httptest.NewRequest(http.MethodGet, "/api/admin/platform/status", nil)
	stReq.Header.Set("Authorization", "Bearer "+regularToken)
	stW := httptest.NewRecorder()
	handlePlatformStatus(stW, stReq)
	if stW.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for regular user on platform status, got %d", stW.Code)
	}

	// 2. Admin user can view platform status & flip maintenance for all 4 apps
	stAdminReq := httptest.NewRequest(http.MethodGet, "/api/admin/platform/status", nil)
	stAdminReq.Header.Set("Authorization", "Bearer "+adminToken)
	stAdminW := httptest.NewRecorder()
	handlePlatformStatus(stAdminW, stAdminReq)
	if stAdminW.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin on platform status, got %d: %s", stAdminW.Code, stAdminW.Body.String())
	}

	mReq := httptest.NewRequest(http.MethodPost, "/api/admin/platform/maintenance", strings.NewReader(`{"maintenance":true,"message":"Deploying","targets":[]}`))
	mReq.Header.Set("Content-Type", "application/json")
	mReq.Header.Set("Authorization", "Bearer "+adminToken)
	mW := httptest.NewRecorder()
	handlePlatformMaintenance(mW, mReq)
	if mW.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin toggling all 4 apps, got %d: %s", mW.Code, mW.Body.String())
	}
	if !sdsMaint || !rcaMaint || !adsMaint {
		t.Fatalf("expected all 3 sibling mocks to be toggled ON, got sds=%v rca=%v ads=%v", sdsMaint, rcaMaint, adsMaint)
	}

	// Turn maintenance back OFF cleanly
	mOffReq := httptest.NewRequest(http.MethodPost, "/api/admin/platform/maintenance", strings.NewReader(`{"maintenance":false,"targets":[]}`))
	mOffReq.Header.Set("Content-Type", "application/json")
	mOffReq.Header.Set("Authorization", "Bearer "+adminToken)
	mOffW := httptest.NewRecorder()
	handlePlatformMaintenance(mOffW, mOffReq)
	if mOffW.Code != http.StatusOK {
		t.Fatalf("expected 200 turning maintenance off, got %d", mOffW.Code)
	}

	// 3. Admin cannot grant/revoke admins or sync roster (God only)
	gAdminReq := httptest.NewRequest(http.MethodPost, "/api/admin/roles/grant", strings.NewReader(`{"email":"someone@test.com"}`))
	gAdminReq.Header.Set("Content-Type", "application/json")
	gAdminReq.Header.Set("Authorization", "Bearer "+adminToken)
	gAdminW := httptest.NewRecorder()
	handleGrantAdminRole(gAdminW, gAdminReq)
	if gAdminW.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-god admin grant, got %d", gAdminW.Code)
	}

	// 4. God can grant & revoke admin and syncs across all 3 siblings
	syncActions = nil
	gGodReq := httptest.NewRequest(http.MethodPost, "/api/admin/roles/grant", strings.NewReader(`{"email":"new.synced.admin@test.com"}`))
	gGodReq.Header.Set("Content-Type", "application/json")
	gGodReq.Header.Set("Authorization", "Bearer "+godToken)
	gGodW := httptest.NewRecorder()
	handleGrantAdminRole(gGodW, gGodReq)
	if gGodW.Code != http.StatusOK {
		t.Fatalf("expected 200 for god grant, got %d: %s", gGodW.Code, gGodW.Body.String())
	}
	if len(syncActions) != 3 {
		t.Fatalf("expected 3 sibling sync calls on grant, got %d", len(syncActions))
	}

	rGodReq := httptest.NewRequest(http.MethodPost, "/api/admin/roles/revoke", strings.NewReader(`{"email":"new.synced.admin@test.com"}`))
	rGodReq.Header.Set("Content-Type", "application/json")
	rGodReq.Header.Set("Authorization", "Bearer "+godToken)
	rGodW := httptest.NewRecorder()
	handleRevokeAdminRole(rGodW, rGodReq)
	if rGodW.Code != http.StatusOK {
		t.Fatalf("expected 200 for god revoke, got %d: %s", rGodW.Code, rGodW.Body.String())
	}
	if len(syncActions) != 6 {
		t.Fatalf("expected 6 total sibling sync calls after revoke, got %d", len(syncActions))
	}
}


