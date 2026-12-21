package main

import (
	"net/http"
	"os"
)

func strPtr(s string) *string { return &s }

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

var appMode = getEnv("APP_MODE", "prod") // "prod" or "dev"
var isLinux = true                       // set to true on Linux/Docker/EC2

func main() {
	if os.Getenv("IS_LINUX") == "false" {
		isLinux = false
	}
	initLogger(appMode)
	logInfo("Starting server, mode=%s, isLinux=%v", appMode, isLinux)
	initGeminiKey()
	initMongoDB()
	initMaintenanceMode()

	http.HandleFunc("/api/health", corsMiddleware(handleHealth))
	http.HandleFunc("/api/maintenance", corsMiddleware(handleGetMaintenanceStatus))
	http.HandleFunc("/api/admin/maintenance", corsMiddleware(requestLogger(handleMaintenanceAdmin)))
	http.HandleFunc("/api/analyze", corsMiddleware(requestLogger(handleAnalyze)))
	http.HandleFunc("/api/render-resume", corsMiddleware(requestLogger(handleRenderResume)))
	http.HandleFunc("/api/evaluate-all", corsMiddleware(requestLogger(handleEvaluateAll)))
	http.HandleFunc("/api/interview-topics", corsMiddleware(requestLogger(handleTopicInterview)))
	http.HandleFunc("/api/adaptive-questions", corsMiddleware(requestLogger(handleAdaptiveQuestions)))
	http.HandleFunc("/api/analyze-dev", corsMiddleware(requestLogger(handleAnalyzeDev)))
	http.HandleFunc("/api/evaluate-all-dev", corsMiddleware(requestLogger(handleEvaluateAllDev)))
	http.HandleFunc("/api/stats", corsMiddleware(requestLogger(handleStats)))
	http.HandleFunc("/api/extract-questions-pdf", corsMiddleware(requestLogger(handleExtractQuestionsPdf)))
	http.HandleFunc("/api/extract-questions-pdf-dev", corsMiddleware(requestLogger(handleExtractQuestionsPdfDev)))
	http.HandleFunc("/api/parse-resume-details", corsMiddleware(requestLogger(handleParseResumeDetails)))
	http.HandleFunc("/api/admin/login", corsMiddleware(requestLogger(handleAdminLogin)))
	http.HandleFunc("/api/smtp-status", corsMiddleware(requestLogger(handleGetSMTPStatus)))
	http.HandleFunc("/api/smtp-test", corsMiddleware(requestLogger(handleTestSendEmail)))
	http.HandleFunc("/api/strict-sessions/send-otp", corsMiddleware(requestLogger(handleSendStrictOTP)))
	http.HandleFunc("/api/strict-sessions/verify-otp", corsMiddleware(requestLogger(handleVerifyStrictOTP)))
	http.HandleFunc("/api/strict-sessions/otps", corsMiddleware(requestLogger(handleGetSessionOTPs)))
	http.HandleFunc("/api/strict-sessions/toggle-otp", corsMiddleware(requestLogger(handleToggleStrictSessionOTP)))
	http.HandleFunc("/api/strict-sessions", corsMiddleware(requestLogger(handleStrictSessions)))
	http.HandleFunc("/api/strict-sessions/", corsMiddleware(requestLogger(handleStrictSessions)))
	http.HandleFunc("/api/strict-submissions", corsMiddleware(requestLogger(handleCandidateSubmit)))
	http.HandleFunc("/api/strict-submissions/", corsMiddleware(requestLogger(handleGetSessionSubmissions)))
	http.HandleFunc("/api/admin/roles/list", corsMiddleware(requestLogger(handleListAdmins)))
	http.HandleFunc("/api/admin/roles/grant", corsMiddleware(requestLogger(handleGrantAdminRole)))
	http.HandleFunc("/api/admin/roles/revoke", corsMiddleware(requestLogger(handleRevokeAdminRole)))
	http.HandleFunc("/api/admin/platform/status", corsMiddleware(requestLogger(handlePlatformStatus)))
	http.HandleFunc("/api/admin/platform/maintenance", corsMiddleware(requestLogger(handlePlatformMaintenance)))
	http.HandleFunc("/api/admin/platform/sync-admins", corsMiddleware(requestLogger(handlePlatformSyncAdmins)))

	// User Authentication & Cloud Anti-Repetition
	http.HandleFunc("/api/auth/config", corsMiddleware(requestLogger(handleAuthConfig)))
	http.HandleFunc("/api/auth/signup", corsMiddleware(requestLogger(handleAuthSignup)))
	http.HandleFunc("/api/auth/verify-signup-otp", corsMiddleware(requestLogger(handleAuthVerifySignupOTP)))
	http.HandleFunc("/api/auth/resend-otp", corsMiddleware(requestLogger(handleAuthResendOTP)))
	http.HandleFunc("/api/auth/login", corsMiddleware(requestLogger(handleAuthLogin)))
	http.HandleFunc("/api/auth/google", corsMiddleware(requestLogger(handleAuthGoogle)))
	http.HandleFunc("/api/auth/me", corsMiddleware(requestLogger(handleAuthMe)))
	http.HandleFunc("/api/auth/profile", corsMiddleware(requestLogger(handleAuthProfile)))
	http.HandleFunc("/api/auth/password", corsMiddleware(requestLogger(handleAuthPassword)))
	http.HandleFunc("/api/user/done-questions", corsMiddleware(requestLogger(handleUserDoneQuestions)))
	http.HandleFunc("/api/user/imported-questions", corsMiddleware(requestLogger(handleUserImportedQuestions)))
	http.HandleFunc("/api/remember-questions", corsMiddleware(requestLogger(handleRememberQuestions)))
	http.HandleFunc("/api/dsa/quota", corsMiddleware(requestLogger(handleDSAQuota)))
	http.HandleFunc("/api/dsa/run", corsMiddleware(requestLogger(handleDSARun)))
	http.HandleFunc("/api/dsa/generate", corsMiddleware(requestLogger(handleDSAGenerate)))
	http.HandleFunc("/api/v2/feature-request", corsMiddleware(requestLogger(handleFeatureRequestV2)))
	http.HandleFunc("/api/feature-request", corsMiddleware(requestLogger(handleFeatureRequestV2)))
	http.HandleFunc("/api/feature-request/otp/send", corsMiddleware(requestLogger(handleSendFeatureOTP)))
	http.HandleFunc("/api/feature-request/send-otp", corsMiddleware(requestLogger(handleSendFeatureOTP)))
	http.HandleFunc("/api/v2/feature-request/otp/send", corsMiddleware(requestLogger(handleSendFeatureOTP)))
	http.HandleFunc("/api/v2/feature-request/send-otp", corsMiddleware(requestLogger(handleSendFeatureOTP)))
	http.HandleFunc("/api/feature-request/otp/verify", corsMiddleware(requestLogger(handleVerifyFeatureOTP)))
	http.HandleFunc("/api/feature-request/verify-otp", corsMiddleware(requestLogger(handleVerifyFeatureOTP)))
	http.HandleFunc("/api/v2/feature-request/otp/verify", corsMiddleware(requestLogger(handleVerifyFeatureOTP)))
	http.HandleFunc("/api/v2/feature-request/verify-otp", corsMiddleware(requestLogger(handleVerifyFeatureOTP)))


	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	logInfo("Server listening on port %s", port)
	if err := http.ListenAndServe(":"+port, nil); err != nil {
		logError("Server failed to start: %v", err)
	}
}
