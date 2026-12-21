import axios from "axios";
import { getOrCreateClientId } from "../utils/questionMemory";
export const getDynamicApiBase = () => {
  const raw = (import.meta.env.VITE_API_BACKEND_URL || "").replace(/\/$/, "");
  if (typeof window !== "undefined") {
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      return "http://localhost:8080";
    }
    if (window.location.hostname.includes("firstround-hq.onrender.com")) {
      return raw || "https://firstround-hq-api.onrender.com";
    }
    if (window.location.hostname.includes("onrender.com")) {
      return raw || "https://firstround-hq-api.onrender.com";
    }
    if (window.location.hostname.includes("duckdns.org")) {
      return "https://interview-pal-backend.duckdns.org";
    }
  }
  return raw || "http://localhost:8080";
};

const BACKEND_API = getDynamicApiBase();

const ANALYZE_RESUME = import.meta.env.VITE_APP_EVALUATE_RESUME;

const EVALUATE_ANSWERS = import.meta.env.VITE_APP_EVALUATE_ANSWERS;

const API = axios.create({
  baseURL: BACKEND_API,
});

// Attach authenticated user token automatically to all requests and ensure baseURL matches current host
API.interceptors.request.use((config) => {
  config.baseURL = getDynamicApiBase();
  const token = localStorage.getItem("interview_pal_user_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const clientId = getOrCreateClientId();
  if (clientId) {
    config.headers["X-Client-ID"] = clientId;
  }
  return config;
}, (error) => Promise.reject(error));

// export const evaluateAnswer = (data) => API.post("/evaluate", data);

export const evaluateAllAnswersAPI = (answersPayload) =>
  API.post(EVALUATE_ANSWERS, answersPayload, {
    headers: { "Content-Type": "application/json" },
  });

export const analyzeStuff = (formData) =>
  API.post(ANALYZE_RESUME, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

export const parseResumeDetailsAPI = (formData) =>
  API.post("/api/parse-resume-details", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

export const renderResumeAPI = (payload) =>
  API.post("/api/render-resume", payload, {
    headers: { "Content-Type": "application/json" },
  });

export const checkBackendHealth = () =>
  API.get("/api/health", { timeout: 6000 });

export const generateTopicQuestionsAPI = (payload) => {
  const body = typeof payload === "string" ? { topics: payload } : payload;
  return API.post("/api/interview-topics", body, {
    headers: { "Content-Type": "application/json" },
  });
};

export const generateAdaptiveQuestionsAPI = ({ context, batch, answers, excludedQuestions }) =>
  API.post(
    "/api/adaptive-questions",
    { context, batch, answers, excludedQuestions },
    { headers: { "Content-Type": "application/json" } },
  );

export const extractQuestionsPdfAPI = (formData) =>
  API.post("/api/extract-questions-pdf", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

export const loginAdminAPI = (credentials) =>
  API.post("/api/admin/login", credentials, {
    headers: { "Content-Type": "application/json" },
  });

export const createStrictSessionAPI = (sessionData, token) =>
  API.post("/api/strict-sessions", sessionData, {
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Token": token || "",
    },
  });

export const getStrictSessionAPI = (sessionId) =>
  API.get(`/api/strict-sessions/${sessionId}`, {
    timeout: 35000,
  });

export const getAllStrictSessionsAPI = (token) =>
  API.get("/api/strict-sessions", {
    headers: { "X-Admin-Token": token || "" },
    timeout: 8000,
  });

export const submitCandidateAnswersAPI = (submissionData) =>
  API.post("/api/strict-submissions", submissionData, {
    headers: { "Content-Type": "application/json" },
  });

export const getSessionSubmissionsAPI = (sessionId, token) =>
  API.get(`/api/strict-submissions/?sessionId=${sessionId}`, {
    headers: { "X-Admin-Token": token || "" },
    timeout: 8000,
  });

export const sendStrictOTPAPI = ({ sessionId, email, name }) =>
  API.post(
    "/api/strict-sessions/send-otp",
    { sessionId, email, name },
    { headers: { "Content-Type": "application/json" } }
  );

export const verifyStrictOTPAPI = ({ sessionId, email, code }) =>
  API.post(
    "/api/strict-sessions/verify-otp",
    { sessionId, email, code },
    { headers: { "Content-Type": "application/json" } }
  );

export const getSMTPStatusAPI = () =>
  API.get("/api/smtp-status", { timeout: 8000 });

export const testSMTPEmailAPI = (email) =>
  API.post(
    "/api/smtp-test",
    { email },
    { headers: { "Content-Type": "application/json" } }
  );

export const getSessionOTPsAPI = (sessionId, token) =>
  API.get(`/api/strict-sessions/otps?sessionId=${sessionId}`, {
    headers: { "X-Admin-Token": token || "" },
    timeout: 8000,
  });

export const toggleStrictSessionOTPAPI = (sessionId, requireOtp, token) =>
  API.post(
    "/api/strict-sessions/toggle-otp",
    { sessionId, requireOtp },
    { headers: { "Content-Type": "application/json", "X-Admin-Token": token || "" } }
  );

export const getAuthConfigAPI = () =>
  API.get("/api/auth/config", { timeout: 6000 });

export const authSignupAPI = ({ email, password, name }) =>
  API.post(
    "/api/auth/signup",
    { email, password, name },
    { headers: { "Content-Type": "application/json" } }
  );

export const authVerifyOTPAPI = ({ email, code }) =>
  API.post(
    "/api/auth/verify-signup-otp",
    { email, code },
    { headers: { "Content-Type": "application/json" } }
  );

export const authResendOTPAPI = ({ email }) =>
  API.post(
    "/api/auth/resend-otp",
    { email },
    { headers: { "Content-Type": "application/json" } }
  );

export const authLoginAPI = ({ email, password }) =>
  API.post(
    "/api/auth/login",
    { email, password },
    { headers: { "Content-Type": "application/json" } }
  );

export const authGoogleAPI = (credential) =>
  API.post(
    "/api/auth/google",
    { credential },
    { headers: { "Content-Type": "application/json" } }
  );

export const authMeAPI = () =>
  API.get("/api/auth/me", { timeout: 8000 });

export const updateAuthProfileAPI = (profileData) =>
  API.put(
    "/api/auth/profile",
    profileData,
    { headers: { "Content-Type": "application/json" } }
  );

export const updateAuthPasswordAPI = ({ currentPassword, newPassword }) =>
  API.put(
    "/api/auth/password",
    { currentPassword, newPassword },
    { headers: { "Content-Type": "application/json" } }
  );

export const getUserDoneQuestionsAPI = () =>
  API.get("/api/user/done-questions", { timeout: 8000 });

export const addUserDoneQuestionsAPI = (questions) =>
  API.post(
    "/api/user/done-questions",
    { questions },
    { headers: { "Content-Type": "application/json" } }
  );

export const addUserImportedQuestionsAPI = (questions) =>
  API.post(
    "/api/user/imported-questions",
    { questions },
    { headers: { "Content-Type": "application/json" } }
  );

export const removeUserImportedQuestionsAPI = (questions) =>
  API.delete("/api/user/imported-questions", { data: { questions } });

export const clearUserImportedQuestionsAPI = () =>
  API.delete("/api/user/imported-questions");

export const clearUserDoneQuestionsAPI = () =>
  API.delete("/api/user/done-questions", { timeout: 8000 });

export const listAdminsAPI = (token) =>
  API.get("/api/admin/roles/list", {
    headers: { "X-Admin-Token": token || "" },
    timeout: 8000,
  });

export const grantAdminRoleAPI = (email, token) =>
  API.post(
    "/api/admin/roles/grant",
    { email },
    { headers: { "Content-Type": "application/json", "X-Admin-Token": token || "" } }
  );

export const revokeAdminRoleAPI = (email, token) =>
  API.post(
    "/api/admin/roles/revoke",
    { email },
    { headers: { "Content-Type": "application/json", "X-Admin-Token": token || "" } }
  );

// RAG Vector Memory & Anti-Repetition API
export const rememberQuestionsAPI = (questions, clientId) =>
  API.post(
    "/api/remember-questions",
    { questions, clientId: clientId || getOrCreateClientId() },
    { headers: { "Content-Type": "application/json" } }
  );

export const clearRememberedQuestionsAPI = (clientId) =>
  API.delete("/api/remember-questions", {
    data: { clearAll: true, clientId: clientId || getOrCreateClientId() },
    headers: { "Content-Type": "application/json" },
  });

export const removeRememberedQuestionAPI = (question, clientId) =>
  API.delete("/api/remember-questions", {
    data: { question, clientId: clientId || getOrCreateClientId() },
    headers: { "Content-Type": "application/json" },
  });

// System Maintenance Mode APIs
export const getMaintenanceStatusAPI = () =>
  API.get("/api/maintenance", {
    headers: { "Cache-Control": "no-cache" },
  });

export const toggleMaintenanceAPI = (payload, adminToken) => {
  const headers = { "Content-Type": "application/json" };
  if (adminToken) {
    headers["X-Admin-Token"] = adminToken;
  }
  return API.post("/api/admin/maintenance", payload, { headers });
};

// Unified 4-App Platform Admin APIs
export const getPlatformStatusAPI = (env = "auto") =>
  API.get(`/api/admin/platform/status?env=${encodeURIComponent(env)}`, {
    headers: { "Cache-Control": "no-cache" },
  });

export const togglePlatformMaintenanceAPI = (payload) =>
  API.post("/api/admin/platform/maintenance", payload, {
    headers: { "Content-Type": "application/json" },
  });

export const syncPlatformAdminsAPI = () =>
  API.post("/api/admin/platform/sync-admins", {}, {
    headers: { "Content-Type": "application/json" },
  });

// DSA Coding Runner & MCQ Generator APIs
export const getDSAQuotaAPI = () =>
  API.get("/api/dsa/quota", {
    headers: { "Cache-Control": "no-cache" },
  });

export const runDSACodeAPI = (payload) =>
  API.post("/api/dsa/run", payload, {
    headers: { "Content-Type": "application/json" },
  });

export const generateDSASetAPI = (payload) =>
  API.post("/api/dsa/generate", payload, {
    headers: { "Content-Type": "application/json" },
  });
