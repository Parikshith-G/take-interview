package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDSARunnerQuotaAndAuth(t *testing.T) {
	// 1. Guest rejected on quota & run
	qReq := httptest.NewRequest(http.MethodGet, "/api/dsa/quota", nil)
	qW := httptest.NewRecorder()
	handleDSAQuota(qW, qReq)
	if qW.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for guest on /api/dsa/quota, got %d", qW.Code)
	}

	rReq := httptest.NewRequest(http.MethodPost, "/api/dsa/run", strings.NewReader(`{"language":"python","code":"print(1)"}`))
	rW := httptest.NewRecorder()
	handleDSARun(rW, rReq)
	if rW.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for guest on /api/dsa/run, got %d", rW.Code)
	}

	// 2. Regular user quota: starts at 100 remaining, decrements by 1, blocks at 100
	regular := &User{
		ID:            "usr_dsa_regular",
		Email:         "dsa.regular@test.com",
		Name:          "DSA Regular",
		Role:          "user",
		CodeRunsMonth: currentQuotaMonth(),
		CodeRunsCount: 99,
		AuthProvider:  "email",
		IsVerified:    true,
	}
	_ = saveUser(regular)
	q := getUserCodeQuota(regular)
	if q.Unlimited || q.Remaining != 1 || q.Limit != 100 {
		t.Fatalf("expected regular quota remaining=1 limit=100, got %+v", q)
	}

	qAfter, err := consumeUserCodeQuota(regular)
	if err != nil || qAfter.Remaining != 0 || qAfter.Used != 100 {
		t.Fatalf("expected 100th run allowed with remaining=0, got %+v err=%v", qAfter, err)
	}

	if _, err := consumeUserCodeQuota(regular); err == nil {
		t.Fatalf("expected 101st run to return QUOTA_EXCEEDED error")
	}

	// 3. Admin and God are unlimited
	admin := &User{
		ID:            "usr_dsa_admin",
		Email:         "dsa.admin@test.com",
		Role:          "admin",
		CodeRunsMonth: currentQuotaMonth(),
		CodeRunsCount: 500,
	}
	_ = saveUser(admin)
	if qa := getUserCodeQuota(admin); !qa.Unlimited {
		t.Fatalf("expected admin to be unlimited, got %+v", qa)
	}
	if _, err := consumeUserCodeQuota(admin); err != nil {
		t.Fatalf("expected admin consume to succeed, got %v", err)
	}

	god := &User{
		ID:            "usr_dsa_god",
		Email:         "parikshithkugve@gmail.com",
		Role:          "god",
		CodeRunsMonth: currentQuotaMonth(),
		CodeRunsCount: 999,
	}
	if qg := getUserCodeQuota(god); !qg.Unlimited {
		t.Fatalf("expected god to be unlimited, got %+v", qg)
	}

	// 4. Logged-in user GET /api/dsa/quota returns JSON
	tok := generateUserToken(admin)
	authQReq := httptest.NewRequest(http.MethodGet, "/api/dsa/quota", nil)
	authQReq.Header.Set("Authorization", "Bearer "+tok)
	authQW := httptest.NewRecorder()
	handleDSAQuota(authQW, authQReq)
	if authQW.Code != http.StatusOK {
		t.Fatalf("expected 200 for authenticated quota, got %d: %s", authQW.Code, authQW.Body.String())
	}
	var parsed struct {
		Success bool          `json:"success"`
		Quota   CodeQuotaInfo `json:"quota"`
	}
	if err := json.Unmarshal(authQW.Body.Bytes(), &parsed); err != nil || !parsed.Success || !parsed.Quota.Unlimited {
		t.Fatalf("unexpected quota response: %s", authQW.Body.String())
	}
}
