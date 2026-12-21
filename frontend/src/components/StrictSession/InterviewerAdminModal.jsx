import React, { useState, useEffect, useCallback } from "react";
import {
  loginAdminAPI,
  createStrictSessionAPI,
  generateTopicQuestionsAPI,
  getSessionSubmissionsAPI,
  getAllStrictSessionsAPI,
  getSMTPStatusAPI,
  testSMTPEmailAPI,
  getSessionOTPsAPI,
  toggleStrictSessionOTPAPI,
  listAdminsAPI,
  grantAdminRoleAPI,
  revokeAdminRoleAPI,
} from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useMaintenance } from "../../context/MaintenanceContext";
import {
  downloadQuestionsPdf,
  downloadQuestionsJson,
  downloadQuestionsTxt,
  parseQuestionsFile,
} from "../../utils/questionExport";
import "./InterviewerAdminModal.css";

const InterviewerAdminModal = ({ isOpen, onClose, defaultTopics = "", questionCounts = null, questionTimers = null }) => {
  const { user } = useAuth();
  const isParikshith = Boolean(
    user?.email &&
      (user.email.toLowerCase() === "parikshithkugve@gmail.com" ||
        user.email.toLowerCase() === "parikshithkugve@gmail")
  );
  const isGod = Boolean(user?.role === "god" || isParikshith);
  const isAdmin = Boolean(isGod || user?.role === "admin");
  const { maintenance, updating: updatingMaintenance, toggleMaintenance } = useMaintenance();

  const [activeTab, setActiveTab] = useState("create"); // "create" | "submissions" | "admins"
  const [token, setToken] = useState(() => sessionStorage.getItem("interview_admin_token") || "");

  // Login form - Default admin set to current user or parikshithkugve@gmail.com
  const [username, setUsername] = useState(() =>
    user?.email ? user.email : "parikshithkugve@gmail.com"
  );
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");

  // God: Admin Management State
  const [adminsList, setAdminsList] = useState([]);
  const [godUser, setGodUser] = useState(null);
  const [adminsLoading, setAdminsLoading] = useState(false);
  const [adminActionLoading, setAdminActionLoading] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [adminFeedback, setAdminFeedback] = useState(null); // { type: "success" | "error", message: string }
  const [adminSearchQuery, setAdminSearchQuery] = useState("");
  const [revokeTargetAdmin, setRevokeTargetAdmin] = useState(null);
  const [adminToast, setAdminToast] = useState("");

  const showAdminToast = (msg) => {
    setAdminToast(msg);
    setTimeout(() => setAdminToast(""), 3500);
  };

  // Auto-authenticate if God or Admin is logged in
  useEffect(() => {
    if (isOpen && isAdmin && !token) {
      let isMounted = true;
      (async () => {
        try {
          setLoginLoading(true);
          const res = await loginAdminAPI({ username: user.email, password: "" });
          if (isMounted && res.data?.success && res.data?.token) {
            setToken(res.data.token);
            sessionStorage.setItem("interview_admin_token", res.data.token);
            if (res.data.userToken && !localStorage.getItem("interview_pal_user_token")) {
              localStorage.setItem("interview_pal_user_token", res.data.userToken);
            }
          }
        } catch (e) {
          // If auto session login fails, allow manual entry
        } finally {
          if (isMounted) setLoginLoading(false);
        }
      })();
      return () => {
        isMounted = false;
      };
    }
  }, [isOpen, isAdmin, token, user?.email]);

  // Create form state
  const [title, setTitle] = useState("Technical Interview Assessment");
  const [roomSlug, setRoomSlug] = useState(""); // Custom room code/slug
  const [topics, setTopics] = useState(defaultTopics || "Java, Spring Boot, Distributed Systems, Microservices");
  const [timers, setTimers] = useState(
    questionTimers || {
      easy: 60,
      medium: 90,
      hard: 120,
      scenario: 120,
      impossible: 150,
    }
  );
  const [counts, setCounts] = useState(
    questionCounts || {
      easy: 4,
      medium: 4,
      hard: 4,
      scenario: 4,
      impossible: 4,
    }
  );

  // Activation scheduling
  const [activationOption, setActivationOption] = useState("immediate"); // "immediate" | "15m" | "30m" | "60m" | "custom"
  const [customDateTime, setCustomDateTime] = useState("");

  // Questions Manager State (Custom + AI questions)
  const [questionsList, setQuestionsList] = useState([]); // [{ id, text, difficulty }]
  const [dsaProblemsList, setDsaProblemsList] = useState([]); // [{ id, title, difficulty, topic, description, testCases: [{ input, expectedOutput }] }]
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [showAddSingle, setShowAddSingle] = useState(false);
  const [singleText, setSingleText] = useState("");
  const [singleDiff, setSingleDiff] = useState("Medium");
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkDefaultDiff, setBulkDefaultDiff] = useState("Medium");

  // Upload Already Done Questions & Anti-Repetition State
  const [showUploadDone, setShowUploadDone] = useState(false);
  const [uploadingDone, setUploadingDone] = useState(false);
  const [uploadDoneError, setUploadDoneError] = useState("");
  const [uploadPreviewData, setUploadPreviewData] = useState(null);
  const [excludedDoneQuestions, setExcludedDoneQuestions] = useState([]);

  // Camera requirement: interviewer controls whether webcam must be ON
  const [requireCamera, setRequireCamera] = useState(true);

  // Access control mode: OTP verification (anti-spam) vs Direct link (name only)
  const [requireOtp, setRequireOtp] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [generatedSession, setGeneratedSession] = useState(null);
  const [shareableUrl, setShareableUrl] = useState("");
  const [copySuccess, setCopySuccess] = useState(false);
  const [createError, setCreateError] = useState("");

  // Rooms & Submissions review
  const [allRooms, setAllRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomSearchQuery, setRoomSearchQuery] = useState("");
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [submissionsSessionId, setSubmissionsSessionId] = useState("");
  const [submissionsList, setSubmissionsList] = useState([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    if (defaultTopics) setTopics(defaultTopics);
  }, [defaultTopics]);

  useEffect(() => {
    if (questionTimers) setTimers(questionTimers);
  }, [questionTimers]);

  useEffect(() => {
    if (questionCounts) setCounts(questionCounts);
  }, [questionCounts]);

  // Fetch All Rooms from MongoDB / Backend
  const handleLoadAllRooms = async () => {
    if (!token) return;
    setLoadingRooms(true);
    try {
      const res = await getAllStrictSessionsAPI(token);
      if (res.data?.success && Array.isArray(res.data?.sessions)) {
        setAllRooms(res.data.sessions);
      }
    } catch (err) {
      console.error("Failed to load rooms:", err);
      if (err.response?.status === 401) {
        sessionStorage.removeItem("interview_admin_token");
        setToken("");
        setLoginError("Admin session expired. Please sign in again.");
      }
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    if (token && isOpen) {
      handleLoadAllRooms();
    }
  }, [token, isOpen]);

  // SMTP Diagnostics State
  const [smtpStatus, setSmtpStatus] = useState(null);
  const [smtpTestEmail, setSmtpTestEmail] = useState("");
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpTestMsg, setSmtpTestMsg] = useState("");
  const [smtpTestErr, setSmtpTestErr] = useState("");

  const fetchSMTPStatus = async () => {
    try {
      const res = await getSMTPStatusAPI();
      if (res.data?.success) {
        setSmtpStatus(res.data);
      }
    } catch (e) {
      console.warn("Failed to fetch SMTP status:", e);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchSMTPStatus();
    }
  }, [isOpen]);

  const handleSendTestEmail = async () => {
    setSmtpTestMsg("");
    setSmtpTestErr("");
    if (!smtpTestEmail.trim()) return;
    try {
      setSmtpTesting(true);
      const res = await testSMTPEmailAPI(smtpTestEmail.trim());
      if (res.data?.success) {
        setSmtpTestMsg(res.data.message || "Test email delivered successfully!");
        fetchSMTPStatus();
      }
    } catch (err) {
      console.error("Test email failed:", err);
      setSmtpTestErr(err.response?.data?.message || err.message || "Failed to deliver test email.");
      fetchSMTPStatus();
    } finally {
      setSmtpTesting(false);
    }
  };

  // Live Active OTPs for Admin Inspection
  const [activeOTPs, setActiveOTPs] = useState([]);
  const [loadingOTPs, setLoadingOTPs] = useState(false);
  const [showOTPsModal, setShowOTPsModal] = useState(false);
  const [otpTargetSession, setOtpTargetSession] = useState(null);
  const [copiedCodeIndex, setCopiedCodeIndex] = useState(null);

  const handleLoadSessionOTPs = async (targetSession) => {
    if (!targetSession || !token) return;
    setLoadingOTPs(true);
    setOtpTargetSession(targetSession);
    setShowOTPsModal(true);
    try {
      const res = await getSessionOTPsAPI(targetSession.id, token);
      setActiveOTPs(res.data?.otps || []);
    } catch (e) {
      console.error("Failed to load session OTPs:", e);
      setActiveOTPs([]);
    } finally {
      setLoadingOTPs(false);
    }
  };

  const handleToggleRoomOTP = async (room) => {
    if (!room || !token) return;
    const newMode = !room.requireOtp;
    try {
      const res = await toggleStrictSessionOTPAPI(room.id, newMode, token);
      if (res.data?.success) {
        setAllRooms((prev) =>
          prev.map((r) => (r.id === room.id ? { ...r, requireOtp: newMode } : r))
        );
        if (selectedRoom?.id === room.id) {
          setSelectedRoom((prev) => (prev ? { ...prev, requireOtp: newMode } : prev));
        }
        showAdminToast(res.data.message || (newMode ? "Switched room to Require Email OTP" : "Switched room to Direct Access (No OTP)"));
      }
    } catch (err) {
      console.error("Failed to toggle room OTP:", err);
      showAdminToast(err.response?.data?.message || "Failed to update room mode.");
    }
  };

  // 1. Handle Admin Login
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError("");

    try {
      const res = await loginAdminAPI({ username, password });
      if (res.data?.success && res.data?.token) {
        const receivedToken = res.data.token;
        setToken(receivedToken);
        sessionStorage.setItem("interview_admin_token", receivedToken);
        if (res.data.userToken && !localStorage.getItem("interview_pal_user_token")) {
          localStorage.setItem("interview_pal_user_token", res.data.userToken);
        }
      } else {
        setLoginError("Invalid username or password");
      }
    } catch (err) {
      setLoginError(err.response?.data?.message || "Authentication failed. Check credentials.");
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem("interview_admin_token");
    setToken("");
    setUsername("");
    setPassword("");
    setGeneratedSession(null);
    setQuestionsList([]);
    setDsaProblemsList([]);
  };

  // God Mode: Administrator Management Handlers
  const fetchAdminsList = useCallback(async () => {
    if (!isGod) return;
    try {
      setAdminsLoading(true);
      setAdminFeedback(null);
      const res = await listAdminsAPI(token);
      if (res.data?.success) {
        setGodUser(res.data.god);
        setAdminsList(res.data.admins || []);
      }
    } catch (err) {
      console.error("Failed to fetch admin list:", err);
      setAdminFeedback({
        type: "error",
        message: err.response?.data?.message || "Failed to load administrative team roster.",
      });
    } finally {
      setAdminsLoading(false);
    }
  }, [isGod, token]);

  const handleGrantAdmin = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const clean = newAdminEmail.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      setAdminFeedback({ type: "error", message: "Please enter a valid email address." });
      return;
    }
    try {
      setAdminActionLoading(true);
      setAdminFeedback(null);
      const res = await grantAdminRoleAPI(clean, token);
      if (res.data?.success) {
        setAdminFeedback({
          type: "success",
          message: res.data.message || `Granted Admin privileges to ${clean}.`,
        });
        setNewAdminEmail("");
        fetchAdminsList();
      }
    } catch (err) {
      console.error("Failed to grant admin role:", err);
      setAdminFeedback({
        type: "error",
        message: err.response?.data?.message || `Failed to promote ${clean} to Admin.`,
      });
    } finally {
      setAdminActionLoading(false);
    }
  };

  const handleInitiateRevokeAdmin = (adm) => {
    const email = (adm?.email || "").trim().toLowerCase();
    if (!email) return;
    if (email === "parikshithkugve@gmail.com" || email === "parikshithkugve@gmail") {
      setAdminFeedback({ type: "error", message: " Cannot revoke God / Owner privileges." });
      return;
    }
    setRevokeTargetAdmin(adm);
  };

  const handleConfirmRevokeAdmin = async () => {
    if (!revokeTargetAdmin) return;
    const clean = (revokeTargetAdmin.email || "").trim().toLowerCase();
    try {
      setAdminActionLoading(true);
      setAdminFeedback(null);
      const res = await revokeAdminRoleAPI(clean, token);
      if (res.data?.success) {
        setAdminFeedback({
          type: "success",
          message: res.data.message || `Revoked Admin role from ${clean}.`,
        });
        setRevokeTargetAdmin(null);
        showAdminToast(`️ Revoked Admin role from ${clean}`);
        fetchAdminsList();
      }
    } catch (err) {
      console.error("Failed to revoke admin role:", err);
      setAdminFeedback({
        type: "error",
        message: err.response?.data?.message || `Failed to revoke admin role from ${clean}.`,
      });
      setRevokeTargetAdmin(null);
    } finally {
      setAdminActionLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && token && isGod && activeTab === "admins") {
      fetchAdminsList();
    }
  }, [isOpen, token, isGod, activeTab, fetchAdminsList]);

  // 2. Compute Activation Epoch
  const computeActiveAfter = () => {
    const now = Date.now();
    if (activationOption === "15m") return now + 15 * 60 * 1000;
    if (activationOption === "30m") return now + 30 * 60 * 1000;
    if (activationOption === "60m") return now + 60 * 60 * 1000;
    if (activationOption === "custom" && customDateTime) {
      const parsed = new Date(customDateTime).getTime();
      if (!isNaN(parsed) && parsed > now) return parsed;
    }
    return now; // immediate
  };

  // Question Breakdown Counts Helpers
  const totalConfiguredCounts =
    (Number(counts.easy) || 0) +
    (Number(counts.medium) || 0) +
    (Number(counts.hard) || 0) +
    (Number(counts.scenario) || 0) +
    (Number(counts.impossible) || 0);

  const handleCountDelta = (diffKey, delta) => {
    setCounts((prev) => ({
      ...prev,
      [diffKey]: Math.max(0, Math.min(30, (Number(prev[diffKey]) || 0) + delta)),
    }));
  };

  const handleDirectCount = (diffKey, val) => {
    const num = Math.max(0, Math.min(30, parseInt(val, 10) || 0));
    setCounts((prev) => ({
      ...prev,
      [diffKey]: num,
    }));
  };

  // Upload already done questions (.json, .pdf, .txt, .csv)
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadDoneError("");
    setUploadingDone(true);
    try {
      const res = await parseQuestionsFile(file);
      setUploadPreviewData(res);
    } catch (err) {
      console.error("Upload error:", err);
      setUploadDoneError(err.message || "Failed to parse questions file.");
    } finally {
      setUploadingDone(false);
      if (e.target) e.target.value = "";
    }
  };

  // Questions Manager Actions
  const handleAiGenerateQuestions = async () => {
    if (!topics.trim()) {
      setCreateError("Please provide target topics before generating questions.");
      return;
    }
    setIsAiGenerating(true);
    setCreateError("");
    try {
      const qRes = await generateTopicQuestionsAPI({
        topics: topics.trim(),
        easy: counts.easy,
        medium: counts.medium,
        hard: counts.hard,
        scenario: counts.scenario,
        impossible: counts.impossible,
        excludedQuestions: excludedDoneQuestions,
      });

      const genQuestions = qRes.data?.possibleQuestions || [];
      const genDiffs = qRes.data?.questionDifficulties || [];

      if (genQuestions.length === 0) {
        throw new Error("No questions were generated by the AI.");
      }

      const newItems = genQuestions.map((q, idx) => ({
        id: `ai-${Date.now()}-${idx}`,
        text: q,
        difficulty: genDiffs[idx] || "Medium",
      }));

      setQuestionsList((prev) => [...prev, ...newItems]);


    } catch (err) {
      console.error("AI Generation error:", err);
      setCreateError(err.response?.data?.message || err.message || "Failed to generate questions with AI.");
    } finally {
      setIsAiGenerating(false);
    }
  };

  const handleAddSingleQuestion = (e) => {
    e.preventDefault();
    if (!singleText.trim()) return;

    setQuestionsList((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        text: singleText.trim(),
        difficulty: singleDiff,
      },
    ]);
    setSingleText("");
    setShowAddSingle(false);
  };

  const handleBulkImport = (e) => {
    e.preventDefault();
    if (!bulkText.trim()) return;

    const lines = bulkText.split(/\r?\n/);
    const parsed = [];

    lines.forEach((line) => {
      let cleaned = line.trim();
      if (!cleaned) return;
      cleaned = cleaned.replace(/^(\d+[\.\)]\s*|[-*•]\s*|Q\d+[:.]\s*)/i, "").trim();
      if (cleaned.length > 5) {
        parsed.push({
          id: `bulk-${Date.now()}-${parsed.length}`,
          text: cleaned,
          difficulty: bulkDefaultDiff,
        });
      }
    });

    if (parsed.length > 0) {
      setQuestionsList((prev) => [...prev, ...parsed]);
      setBulkText("");
      setShowBulkPaste(false);
    }
  };

  const handleUpdateQuestionText = (index, newText) => {
    setQuestionsList((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], text: newText };
      return copy;
    });
  };

  const handleUpdateQuestionDiff = (index, newDiff) => {
    setQuestionsList((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], difficulty: newDiff };
      return copy;
    });
  };

  const handleDeleteQuestion = (index) => {
    setQuestionsList((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleClearAllQuestions = () => {
    setQuestionsList([]);
    setDsaProblemsList([]);
    showAdminToast("️ All configured questions cleared.");
  };

  // 3. Handle Generating Strict Link
  const handleGenerateLink = async () => {
    if (questionsList.length === 0 && !topics.trim()) {
      setCreateError("Please provide topics or add questions to create an assessment.");
      return;
    }

    setGenerating(true);
    setCreateError("");
    setGeneratedSession(null);

    try {
      let finalQuestions = [];
      let finalDifficulties = [];

      if (questionsList.length > 0) {
        // Use custom questions configured by admin
        finalQuestions = questionsList.map((q) => q.text.trim()).filter(Boolean);
        finalDifficulties = questionsList.map((q) => q.difficulty || "Medium");
      } else {
        // Step A: Auto-generate questions via AI if none added manually
        const qRes = await generateTopicQuestionsAPI({
          topics: topics.trim(),
          easy: counts.easy,
          medium: counts.medium,
          hard: counts.hard,
          scenario: counts.scenario,
          impossible: counts.impossible,
          excludedQuestions: excludedDoneQuestions,
        });

        finalQuestions = qRes.data?.possibleQuestions || [];
        finalDifficulties = qRes.data?.questionDifficulties || [];
      }

      if (finalQuestions.length === 0) {
        throw new Error("No questions available for assessment. Please add at least one question.");
      }

      // Step B: Create Strict Session on Backend
      const activeAfterEpoch = computeActiveAfter();

      const sessionPayload = {
        title: title.trim() || "Technical Interview Assessment",
        roomName: roomSlug.trim() || title.trim() || "Technical Interview Assessment",
        id: roomSlug.trim() ? roomSlug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : "",
        topics: topics.trim() || "Custom Assessment Questions",
        questions: finalQuestions,
        questionDifficulties: finalDifficulties,
        dsaProblems: dsaProblemsList
          .filter((p) => (p.title || "").trim() && (p.description || "").trim())
          .map((p, i) => ({
            id: p.id || `admin-dsa-${i + 1}`,
            title: p.title.trim(),
            difficulty: p.difficulty || "Medium",
            topic: (p.topic || "DSA").trim(),
            description: p.description.trim(),
            constraints: [],
            examples: (p.testCases || [])
              .filter((tc) => tc.input !== "" || tc.expectedOutput !== "")
              .slice(0, 2)
              .map((tc) => ({ input: tc.input, expectedOutput: tc.expectedOutput })),
            testCases: (p.testCases || [])
              .filter((tc) => tc.input !== "" || tc.expectedOutput !== "")
              .map((tc) => ({ input: tc.input, expectedOutput: tc.expectedOutput })),
          })),
        questionTimers: timers,
        strictMode: true,
        requireCamera: Boolean(requireCamera),
        requireOtp: Boolean(requireOtp),
        activeAfter: activeAfterEpoch,
        maxWarnings: 3,
      };

      const sessionRes = await createStrictSessionAPI(sessionPayload, token);
      if (sessionRes.data?.success && sessionRes.data?.session) {
        const sess = sessionRes.data.session;
        setGeneratedSession(sess);
        setAllRooms((prev) => [sess, ...prev.filter((r) => r.id !== sess.id)]);

        const baseUrl = window.location.origin;
        const link = `${baseUrl}/strict/${sess.id}`;
        setShareableUrl(link);


      } else {
        throw new Error("Server failed to create session.");
      }
    } catch (err) {
      console.error("Failed to generate strict session:", err);
      if (err.response?.status === 401) {
        setToken("");
        sessionStorage.removeItem("interview_admin_token");
        setCreateError("Session expired. Please log in again.");
      } else {
        setCreateError(err.response?.data?.message || err.message || "Failed to create link.");
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyLink = () => {
    if (!shareableUrl) return;
    navigator.clipboard.writeText(shareableUrl);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 3000);
  };

  const formatCandidateSummaryText = (candidate) => {
    if (!candidate) return "";
    let out = `CANDIDATE ASSESSMENT REPORT\n`;
    out += `Candidate: ${candidate.candidateName}\n`;
    if (candidate.candidateEmail) out += `Email: ${candidate.candidateEmail}\n`;
    out += `Session ID: ${candidate.sessionId}\n`;
    out += `Status: ${candidate.status}\n`;
    out += `Average Score: ${candidate.averageScore ? candidate.averageScore.toFixed(1) : "N/A"}/10\n`;
    out += `Violations: ${candidate.tabWarnings || 0}/3 strikes\n`;
    out += `Submitted: ${new Date(candidate.submittedAt).toLocaleString()}\n`;
    out += `==================================================\n\n`;

    const evals = candidate.evaluations || [];
    const answers = candidate.answers || [];
    const count = Math.max(evals.length, answers.length);

    for (let i = 0; i < count; i++) {
      const ev = evals[i] || {};
      const ans = answers[i] || {};
      const q = ev.question || ans.question || `Question ${i + 1}`;
      const a = ev.answer || ans.answer || "(No response)";
      out += `[Q${i + 1}] ${q}\n`;
      out += `Candidate Answer: ${a}\n`;
      if (typeof ev.score === "number") out += `Score: ${ev.score}/10\n`;
      if (ev.feedback) out += `AI Feedback: ${ev.feedback}\n`;
      if (ev.howToAnswer) out += `Recommended Approach: ${ev.howToAnswer}\n`;
      if (ev.idealAnswer) out += `Ideal Model Answer:\n${ev.idealAnswer}\n`;
      out += `\n--------------------------------------------------\n\n`;
    }
    return out;
  };

  // 4. Fetch Submissions for a Specific Room
  const handleLoadSubmissions = async (forcedId) => {
    const targetId = (typeof forcedId === "string" ? forcedId : submissionsSessionId).trim();
    if (!targetId) return;
    setLoadingSubmissions(true);
    setSelectedCandidate(null);
    try {
      const res = await getSessionSubmissionsAPI(targetId, token);
      setSubmissionsList(res.data?.submissions || []);
    } catch (err) {
      console.error("Failed to load submissions:", err);
      if (err.response?.status === 401) {
        sessionStorage.removeItem("interview_admin_token");
        setToken("");
        setLoginError("Admin session expired. Please sign in again.");
      } else {
        showAdminToast(err.response?.data?.message || "Failed to load candidate submissions.");
      }
    } finally {
      setLoadingSubmissions(false);
    }
  };

  const handleSelectRoom = (room) => {
    setSelectedRoom(room);
    setSubmissionsSessionId(room.id);
    setSelectedCandidate(null);
    handleLoadSubmissions(room.id);
  };

  const handleBackToRooms = () => {
    setSelectedRoom(null);
    setSelectedCandidate(null);
    handleLoadAllRooms();
  };

  const handleTabSwitch = (tab) => {
    setActiveTab(tab);
    if (tab === "submissions") {
      handleLoadAllRooms();
    } else if (tab === "admins" && isGod) {
      fetchAdminsList();
    }
  };
  const filteredRooms = allRooms.filter((room) => {
    if (!roomSearchQuery.trim()) return true;
    const q = roomSearchQuery.toLowerCase().trim();
    const idMatch = room.id?.toLowerCase().includes(q);
    const roomNameMatch = room.roomName?.toLowerCase().includes(q);
    const titleMatch = room.title?.toLowerCase().includes(q);
    const topicsMatch = room.topics?.toLowerCase().includes(q);
    const dateMatch = room.createdAt
      ? new Date(room.createdAt).toLocaleString().toLowerCase().includes(q)
      : false;
    return idMatch || roomNameMatch || titleMatch || topicsMatch || dateMatch;
  });

  if (!isOpen) return null;

  return (
    <div className="admin-modal-backdrop" onClick={onClose}>
      <div className="admin-modal-container" onClick={(e) => e.stopPropagation()}>
        <div className="admin-modal-header">
          <div className="header-title-row">
            <span className="lock-icon">{isGod ? "" : ""}</span>
            <h3>Interviewer Proctored Assessment Portal {isGod ? "(God Mode)" : "(Admin)"}</h3>
          </div>
          <button className="admin-close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        {!token ? (
          /* Authentication Screen */
          <div className="admin-login-body">
            <p className="auth-desc">
              This feature is restricted to authorized interviewers. Enter your credentials to configure and generate proctored assessment links.
            </p>

            {isAdmin && (
              <div
                style={{
                  background: isGod ? "rgba(245, 158, 11, 0.12)" : "rgba(16, 185, 129, 0.12)",
                  border: isGod ? "1px solid rgba(245, 158, 11, 0.35)" : "1px solid rgba(16, 185, 129, 0.35)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  marginBottom: "14px",
                  fontSize: "0.85rem",
                  color: isGod ? "#fbbf24" : "#34d399",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px",
                }}
              >
                <span>
                  {isGod
                    ? " Welcome Parikshith! Verified as system God (Master Owner)."
                    : `Welcome ${user?.name || "Admin"}! Verified as privileged administrator.`}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    setLoginLoading(true);
                    try {
                      const res = await loginAdminAPI({ username: user.email, password: "" });
                      if (res.data?.success && res.data?.token) {
                        setToken(res.data.token);
                        sessionStorage.setItem("interview_admin_token", res.data.token);
                        if (res.data.userToken && !localStorage.getItem("interview_pal_user_token")) {
                          localStorage.setItem("interview_pal_user_token", res.data.userToken);
                        }
                      }
                    } catch (err) {
                      setLoginError("Could not auto-login. Please enter your admin password.");
                    } finally {
                      setLoginLoading(false);
                    }
                  }}
                  style={{
                    background: isGod ? "rgba(245, 158, 11, 0.25)" : "rgba(16, 185, 129, 0.25)",
                    border: isGod ? "1px solid #f59e0b" : "1px solid #10b981",
                    color: "#fff",
                    borderRadius: "6px",
                    padding: "4px 10px",
                    fontSize: "0.8rem",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  Enter Portal
                </button>
              </div>
            )}

            <form onSubmit={handleLogin} className="admin-login-form">
              {loginError && <div className="admin-error-banner">{loginError}</div>}

              <div className="admin-field">
                <label>Admin Username / Email</label>
                <input
                  type="text"
                  placeholder="parikshithkugve@gmail.com"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div className="admin-field">
                <label>Admin Password</label>
                <input
                  type="password"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="btn-admin-login" disabled={loginLoading}>
                {loginLoading ? "Authenticating..." : "Authenticate & Enter Portal"}
              </button>
            </form>
          </div>
        ) : (
          /* Authenticated Dashboard */
          <div className="admin-dashboard-body">
            <div className="dashboard-nav-bar">
              <div className="tab-buttons">
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "create" ? "active" : ""}`}
                  onClick={() => handleTabSwitch("create")}
                >
                   Create Strict Shareable Link
                </button>
                <button
                  type="button"
                  className={`tab-btn ${activeTab === "submissions" ? "active" : ""}`}
                  onClick={() => handleTabSwitch("submissions")}
                >
                   Candidate Responses
                </button>
                {isGod && (
                  <button
                    type="button"
                    className={`tab-btn tab-btn-god ${activeTab === "admins" ? "active" : ""}`}
                    onClick={() => handleTabSwitch("admins")}
                  >
                     Manage Admins
                  </button>
                )}
              </div>

              <button type="button" className="btn-logout" onClick={handleLogout} title="Log out">
                 Log Out
              </button>
            </div>

            {activeTab === "create" ? (
              <div className="create-session-panel">
                {createError && <div className="admin-error-banner">{createError}</div>}

                <div className="admin-grid-two">
                  <div className="admin-field">
                    <label>Assessment Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Senior Backend Engineer Technical Assessment"
                    />
                  </div>

                  <div className="admin-field">
                    <label>Target Topics</label>
                    <input
                      type="text"
                      value={topics}
                      onChange={(e) => setTopics(e.target.value)}
                      placeholder="e.g. Java, Spring Boot, Microservices, SQL"
                    />
                  </div>
                </div>

                <div className="admin-field" style={{ marginTop: "12px" }}>
                  <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>️ Custom Room Name / Slug (Optional)</span>
                    <span style={{ fontSize: "0.74rem", color: "#94a3b8", fontWeight: "normal" }}>
                      Auto-appends creation timestamp
                    </span>
                  </label>
                  <input
                    type="text"
                    value={roomSlug}
                    onChange={(e) => setRoomSlug(e.target.value)}
                    placeholder="e.g. Google-L5-Backend or Amazon-SDE2 (or leave blank to auto-generate)"
                  />
                  <small style={{ color: "#94a3b8", fontSize: "0.75rem", marginTop: "4px", display: "block" }}>
                    Room code format: <code>/strict/{roomSlug.trim() ? roomSlug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") : "room"}-[timestamp]</code>
                  </small>
                </div>

                {/* Question Counts by Difficulty Level Section */}
                <div className="counts-config-section">
                  <div className="counts-header-row">
                    <div>
                      <label className="section-label" style={{ marginBottom: "2px" }}>
                        Question Breakdown by Difficulty Level:
                        <span className="total-questions-pill">
                          Total: <strong>{totalConfiguredCounts}</strong> Questions
                        </span>
                      </label>
                    </div>
                    <div className="counts-presets-bar">
                      <span className="preset-label">Presets:</span>
                      <button
                        type="button"
                        className="btn-count-preset"
                        onClick={() => setCounts({ easy: 4, medium: 4, hard: 4, scenario: 4, impossible: 4 })}
                        title="4 of each difficulty level (20 total)"
                      >
                        Balanced (20)
                      </button>
                      <button
                        type="button"
                        className="btn-count-preset"
                        onClick={() => setCounts({ easy: 1, medium: 2, hard: 5, scenario: 8, impossible: 4 })}
                        title="Scenario and system design heavy (20 total)"
                      >
                         System Design (20)
                      </button>
                      <button
                        type="button"
                        className="btn-count-preset"
                        onClick={() => setCounts({ easy: 1, medium: 3, hard: 7, scenario: 4, impossible: 5 })}
                        title="Deep internals & hard/impossible (20 total)"
                      >
                        Deep Internals (20)
                      </button>
                      <button
                        type="button"
                        className="btn-count-preset"
                        onClick={() => setCounts({ easy: 7, medium: 7, hard: 4, scenario: 2, impossible: 0 })}
                        title="Fundamentals and core syntax (20 total)"
                      >
                         Fundamentals (20)
                      </button>
                      <button
                        type="button"
                        className="btn-count-preset"
                        onClick={() => setCounts({ easy: 2, medium: 2, hard: 2, scenario: 2, impossible: 2 })}
                        title="10 Questions tech screen"
                      >
                        10 Questions
                      </button>
                    </div>
                  </div>

                  <div className="counts-row">
                    <div className="count-badge-item easy">
                      <span className="count-level-label"> Easy</span>
                      <div className="count-stepper-control">
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("easy", -1)}
                          disabled={counts.easy <= 0}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={counts.easy}
                          onChange={(e) => handleDirectCount("easy", e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("easy", 1)}
                        >
                          +
                        </button>
                      </div>
                      <small>{timers.easy}s each</small>
                    </div>

                    <div className="count-badge-item medium">
                      <span className="count-level-label"> Medium</span>
                      <div className="count-stepper-control">
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("medium", -1)}
                          disabled={counts.medium <= 0}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={counts.medium}
                          onChange={(e) => handleDirectCount("medium", e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("medium", 1)}
                        >
                          +
                        </button>
                      </div>
                      <small>{timers.medium}s each</small>
                    </div>

                    <div className="count-badge-item hard">
                      <span className="count-level-label"> Hard</span>
                      <div className="count-stepper-control">
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("hard", -1)}
                          disabled={counts.hard <= 0}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={counts.hard}
                          onChange={(e) => handleDirectCount("hard", e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("hard", 1)}
                        >
                          +
                        </button>
                      </div>
                      <small>{timers.hard}s each</small>
                    </div>

                    <div className="count-badge-item scenario">
                      <span className="count-level-label"> Scenario</span>
                      <div className="count-stepper-control">
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("scenario", -1)}
                          disabled={counts.scenario <= 0}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={counts.scenario}
                          onChange={(e) => handleDirectCount("scenario", e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("scenario", 1)}
                        >
                          +
                        </button>
                      </div>
                      <small>{timers.scenario}s each</small>
                    </div>

                    <div className="count-badge-item impossible">
                      <span className="count-level-label"> Impossible</span>
                      <div className="count-stepper-control">
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("impossible", -1)}
                          disabled={counts.impossible <= 0}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="0"
                          max="30"
                          value={counts.impossible}
                          onChange={(e) => handleDirectCount("impossible", e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn-step"
                          onClick={() => handleCountDelta("impossible", 1)}
                        >
                          +
                        </button>
                      </div>
                      <small>{timers.impossible}s each</small>
                    </div>
                  </div>
                </div>

                {/* Question Type Timers Config */}
                <div className="timers-config-section">
                  <label className="section-label">Question Timers by Difficulty Level (seconds):</label>
                  <div className="timers-row">
                    <div className="timer-badge-item easy">
                      <span>Easy</span>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        step="15"
                        value={timers.easy}
                        onChange={(e) => setTimers({ ...timers, easy: parseInt(e.target.value, 10) || 60 })}
                      />
                      <small>sec</small>
                    </div>
                    <div className="timer-badge-item medium">
                      <span>Medium</span>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        step="15"
                        value={timers.medium}
                        onChange={(e) => setTimers({ ...timers, medium: parseInt(e.target.value, 10) || 90 })}
                      />
                      <small>sec</small>
                    </div>
                    <div className="timer-badge-item hard">
                      <span>Hard</span>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        step="15"
                        value={timers.hard}
                        onChange={(e) => setTimers({ ...timers, hard: parseInt(e.target.value, 10) || 120 })}
                      />
                      <small>sec</small>
                    </div>
                    <div className="timer-badge-item scenario">
                      <span>Scenario</span>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        step="15"
                        value={timers.scenario}
                        onChange={(e) => setTimers({ ...timers, scenario: parseInt(e.target.value, 10) || 120 })}
                      />
                      <small>sec</small>
                    </div>
                    <div className="timer-badge-item impossible">
                      <span>Impossible</span>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        step="15"
                        value={timers.impossible}
                        onChange={(e) => setTimers({ ...timers, impossible: parseInt(e.target.value, 10) || 150 })}
                      />
                      <small>sec</small>
                    </div>
                  </div>
                </div>

                {/* Questions Manager Section (Custom + AI questions) */}
                <div className="questions-manager-section">
                  <div className="qm-header-row">
                    <div>
                      <label className="section-label">
                         Assessment Questions ({questionsList.length} configured)
                      </label>
                      <p className="qm-sub-label">
                        Add your own custom company questions, upload previous quizzes, or auto-generate with AI.
                      </p>
                    </div>
                    <div className="qm-actions-bar">
                      <button
                        type="button"
                        className="btn-qm-action btn-ai-gen"
                        onClick={handleAiGenerateQuestions}
                        disabled={isAiGenerating}
                        title="Auto-generate questions using Gemini AI respecting selected difficulty counts"
                      >
                        {isAiGenerating ? "Generating..." : "Auto-Generate AI"}
                      </button>
                      <button
                        type="button"
                        className={`btn-qm-action ${showUploadDone ? "active" : ""}`}
                        onClick={() => {
                          setShowUploadDone((prev) => !prev);
                          setShowAddSingle(false);
                          setShowBulkPaste(false);
                        }}
                        title="Upload questions from previous quiz (.JSON, results .PDF, or .TXT)"
                      >
                         Upload Done Questions
                      </button>
                      <button
                        type="button"
                        className={`btn-qm-action ${showAddSingle ? "active" : ""}`}
                        onClick={() => {
                          setShowAddSingle((prev) => !prev);
                          setShowBulkPaste(false);
                          setShowUploadDone(false);
                        }}
                      >
                         Add Question
                      </button>
                      <button
                        type="button"
                        className={`btn-qm-action ${showBulkPaste ? "active" : ""}`}
                        onClick={() => {
                          setShowBulkPaste((prev) => !prev);
                          setShowAddSingle(false);
                          setShowUploadDone(false);
                        }}
                      >
                         Bulk Paste
                      </button>
                      {questionsList.length > 0 && (
                        <button
                          type="button"
                          className="btn-qm-action btn-dl-pdf"
                          onClick={() => downloadQuestionsPdf(questionsList, {
                            title,
                            topics,
                            counts,
                            timers,
                          })}
                          title="Download all configured questions as a PDF document"
                        >
                          Download PDF
                        </button>
                      )}
                      {questionsList.length > 0 && (
                        <button
                          type="button"
                          className="btn-qm-action btn-dl-json"
                          onClick={() => downloadQuestionsJson(questionsList, {
                            title,
                            topics,
                            counts,
                            timers,
                          })}
                          title="Download all configured questions as a JSON file"
                        >
                           Download JSON
                        </button>
                      )}
                      {questionsList.length > 0 && (
                        <button
                          type="button"
                          className="btn-qm-action btn-clear-all"
                          onClick={handleClearAllQuestions}
                          title="Clear all configured questions"
                        >
                          ️ Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Excluded Already-Done Questions Banner */}
                  {excludedDoneQuestions.length > 0 && (
                    <div className="excluded-banner-row">
                      <span><strong>{excludedDoneQuestions.length}</strong> already done questions excluded from AI generation</span>
                      <button
                        type="button"
                        className="btn-clear-excluded"
                        onClick={() => setExcludedDoneQuestions([])}
                        title="Clear excluded questions"
                      >
                        Clear Excluded 
                      </button>
                    </div>
                  )}

                  {/* Add Single Question Form */}
                  {showAddSingle && (
                    <form onSubmit={handleAddSingleQuestion} className="qm-form-box">
                      <div className="qm-form-header">
                        <strong> Add Custom Question</strong>
                        <button
                          type="button"
                          className="qm-form-close"
                          onClick={() => setShowAddSingle(false)}
                        >
                          
                        </button>
                      </div>
                      <textarea
                        className="qm-textarea"
                        rows="3"
                        placeholder="Type your interview question (e.g. How does the JVM garbage collector decide when to promote objects from Young Gen to Old Gen?)"
                        value={singleText}
                        onChange={(e) => setSingleText(e.target.value)}
                        autoFocus
                        required
                      />
                      <div className="qm-form-footer">
                        <div className="qm-diff-select-group">
                          <label>Difficulty:</label>
                          <select
                            value={singleDiff}
                            onChange={(e) => setSingleDiff(e.target.value)}
                            className="qm-diff-select"
                          >
                            <option value="Easy"> Easy ({timers.easy}s)</option>
                            <option value="Medium"> Medium ({timers.medium}s)</option>
                            <option value="Hard"> Hard ({timers.hard}s)</option>
                            <option value="Scenario"> Scenario ({timers.scenario}s)</option>
                            <option value="Impossible"> Impossible ({timers.impossible}s)</option>
                          </select>
                        </div>
                        <div className="qm-form-buttons">
                          <button
                            type="button"
                            className="btn-qm-cancel"
                            onClick={() => setShowAddSingle(false)}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="btn-qm-submit">
                            Add to Assessment
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {/* Bulk Paste Form */}
                  {showBulkPaste && (
                    <form onSubmit={handleBulkImport} className="qm-form-box">
                      <div className="qm-form-header">
                        <strong> Bulk Import Questions</strong>
                        <button
                          type="button"
                          className="qm-form-close"
                          onClick={() => setShowBulkPaste(false)}
                        >
                          
                        </button>
                      </div>
                      <textarea
                        className="qm-textarea"
                        rows="6"
                        placeholder={`Paste questions here, one per line:\n1. Explain database transaction rollbacks in distributed systems.\n2. How does optimistic locking differ from pessimistic locking?\n3. Walk through zero-downtime schema migrations for 100M+ rows.`}
                        value={bulkText}
                        onChange={(e) => setBulkText(e.target.value)}
                        autoFocus
                        required
                      />
                      <div className="qm-form-footer">
                        <div className="qm-diff-select-group">
                          <label>Default Difficulty for Imported:</label>
                          <select
                            value={bulkDefaultDiff}
                            onChange={(e) => setBulkDefaultDiff(e.target.value)}
                            className="qm-diff-select"
                          >
                            <option value="Easy"> Easy ({timers.easy}s)</option>
                            <option value="Medium"> Medium ({timers.medium}s)</option>
                            <option value="Hard"> Hard ({timers.hard}s)</option>
                            <option value="Scenario"> Scenario ({timers.scenario}s)</option>
                            <option value="Impossible"> Impossible ({timers.impossible}s)</option>
                          </select>
                        </div>
                        <div className="qm-form-buttons">
                          <button
                            type="button"
                            className="btn-qm-cancel"
                            onClick={() => setShowBulkPaste(false)}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="btn-qm-submit">
                            Import All Questions
                          </button>
                        </div>
                      </div>
                    </form>
                  )}

                  {/* Upload Already Done Questions Box */}
                  {showUploadDone && (
                    <div className="qm-form-box upload-done-box">
                      <div className="qm-form-header">
                        <strong> Upload Already Done Questions</strong>
                        <button
                          type="button"
                          className="qm-form-close"
                          onClick={() => {
                            setShowUploadDone(false);
                            setUploadPreviewData(null);
                          }}
                        >
                          
                        </button>
                      </div>
                      <p className="upload-box-desc">
                        Upload previous assessment files (<strong>.JSON</strong> quiz export, <strong>.PDF</strong> interview report, or <strong>.TXT</strong> list).
                        You can <strong>Import</strong> them directly into this test or <strong>Exclude</strong> them so the AI never repeats them!
                      </p>

                      {!uploadPreviewData ? (
                        <div className="upload-dropzone">
                          <input
                            type="file"
                            id="admin-questions-file-input"
                            accept=".json,.pdf,.txt,.csv"
                            onChange={handleFileUpload}
                            disabled={uploadingDone}
                            style={{ display: "none" }}
                          />
                          <label htmlFor="admin-questions-file-input" className="dropzone-label">
                            {uploadingDone ? (
                              <div className="upload-loading-state">
                                <span className="spinner-inline"></span>
                                <span>Extracting questions from file...</span>
                              </div>
                            ) : (
                              <>
                                
                                <span className="dropzone-title">Click to browse or drop questions file</span>
                                <span className="dropzone-sub">
                                  Accepts .JSON (downloaded quiz), .PDF (previous report), or .TXT / .CSV
                                </span>
                              </>
                            )}
                          </label>
                          {uploadDoneError && <div className="upload-err-msg">{uploadDoneError}</div>}
                        </div>
                      ) : (
                        <div className="upload-preview-area">
                          <div className="upload-summary-chip">
                            <span>
                              Extracted <strong>{uploadPreviewData.questions.length}</strong> questions from <code>{uploadPreviewData.source}</code>
                            </span>
                          </div>
                          <div className="upload-preview-list">
                            {uploadPreviewData.questions.slice(0, 6).map((q, idx) => (
                              <div key={idx} className="preview-q-line">
                                <span className="preview-badge">{q.difficulty || "Medium"}</span>
                                <span className="preview-text">{q.text}</span>
                              </div>
                            ))}
                            {uploadPreviewData.questions.length > 6 && (
                              <div className="preview-more-count">
                                + {uploadPreviewData.questions.length - 6} more questions...
                              </div>
                            )}
                          </div>

                          <div className="upload-action-buttons">
                            <button
                              type="button"
                              className="btn-upload-import"
                              onClick={() => {
                                setQuestionsList((prev) => [...prev, ...uploadPreviewData.questions]);
                                setUploadPreviewData(null);
                                setShowUploadDone(false);
                              }}
                              title="Add these questions to the current assessment list"
                            >
                               Import All ({uploadPreviewData.questions.length} Qs) to Assessment
                            </button>
                            <button
                              type="button"
                              className="btn-upload-exclude"
                              onClick={() => {
                                const texts = uploadPreviewData.questions.map((q) => q.text.trim());
                                setExcludedDoneQuestions((prev) => Array.from(new Set([...prev, ...texts])));
                                setUploadPreviewData(null);
                                setShowUploadDone(false);
                              }}
                              title="Exclude these questions from AI so it generates new ones"
                            >
                              Mark as Already Done (Exclude from AI)
                            </button>
                            <button
                              type="button"
                              className="btn-qm-cancel"
                              onClick={() => setUploadPreviewData(null)}
                            >
                              Choose Another File
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Configured Questions List */}
                  {questionsList.length === 0 ? (
                    <div className="qm-empty-box">
                      <span className="qm-empty-icon"></span>
                      <p>No questions configured yet.</p>
                      <small>
                        Click <strong>Auto-Generate AI</strong> to populate questions respecting your difficulty counts, upload previous questions via <strong> Upload Done Questions</strong>, or add questions manually.
                      </small>
                    </div>
                  ) : (
                    <div className="qm-questions-scroll-list">
                      {questionsList.map((q, idx) => (
                        <div key={q.id || idx} className="qm-question-item">
                          <span className="qm-q-num">#{idx + 1}</span>
                          <textarea
                            className="qm-q-input"
                            rows="2"
                            value={q.text}
                            onChange={(e) => handleUpdateQuestionText(idx, e.target.value)}
                          />
                          <div className="qm-q-meta-col">
                            <select
                              value={q.difficulty || "Medium"}
                              onChange={(e) => handleUpdateQuestionDiff(idx, e.target.value)}
                              className={`qm-q-diff-badge diff-${(q.difficulty || "medium").toLowerCase()}`}
                            >
                              <option value="Easy">Easy ({timers.easy}s)</option>
                              <option value="Medium">Medium ({timers.medium}s)</option>
                              <option value="Hard">Hard ({timers.hard}s)</option>
                              <option value="Scenario">Scenario ({timers.scenario}s)</option>
                              <option value="Impossible">Impossible ({timers.impossible}s)</option>
                            </select>
                            <button
                              type="button"
                              className="qm-q-del-btn"
                              onClick={() => handleDeleteQuestion(idx)}
                              title="Delete question"
                            >
                              ️
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Custom Admin DSA Coding Problems (with Input & Expected Output Test Cases) */}
                <div className="question-manager-section" style={{ marginTop: "16px" }}>
                  <div className="qm-header-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "10px" }}>
                    <div>
                      <label className="section-label" style={{ margin: 0 }}>
                        Custom DSA Coding Problems ({dsaProblemsList.length})
                      </label>
                      <small style={{ display: "block", color: "var(--text-muted)", fontSize: "0.78rem" }}>
                        Add coding problems with exact stdin inputs and expected outputs for candidates to run &amp; submit.
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn-qm-add"
                      onClick={() =>
                        setDsaProblemsList((prev) => [
                          ...prev,
                          {
                            id: `dsa-${Date.now()}`,
                            title: "",
                            difficulty: "Medium",
                            topic: "Algorithms",
                            description: "",
                            testCases: [{ input: "", expectedOutput: "" }],
                          },
                        ])
                      }
                    >
                      + Add DSA Problem
                    </button>
                  </div>

                  {dsaProblemsList.map((prob, pIdx) => (
                    <div
                      key={prob.id || pIdx}
                      style={{
                        border: "1px solid var(--border-subtle)",
                        borderRadius: "12px",
                        padding: "14px",
                        marginBottom: "12px",
                        background: "var(--bg-dark)",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                        <input
                          type="text"
                          className="admin-input"
                          style={{ flex: 2, minWidth: "180px" }}
                          placeholder="Problem title (e.g., Sum of Two Numbers)"
                          value={prob.title}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDsaProblemsList((prev) =>
                              prev.map((item, i) => (i === pIdx ? { ...item, title: val } : item))
                            );
                          }}
                        />
                        <select
                          className="qm-q-diff-badge"
                          value={prob.difficulty}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDsaProblemsList((prev) =>
                              prev.map((item, i) => (i === pIdx ? { ...item, difficulty: val } : item))
                            );
                          }}
                        >
                          <option value="Easy">Easy</option>
                          <option value="Medium">Medium</option>
                          <option value="Hard">Hard</option>
                        </select>
                        <button
                          type="button"
                          className="qm-q-del-btn"
                          onClick={() => setDsaProblemsList((prev) => prev.filter((_, i) => i !== pIdx))}
                          title="Remove DSA problem"
                        >
                          Remove
                        </button>
                      </div>

                      <textarea
                        className="qm-q-input"
                        rows="3"
                        placeholder="Describe the problem statement, exact stdin format, and stdout format..."
                        value={prob.description}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDsaProblemsList((prev) =>
                            prev.map((item, i) => (i === pIdx ? { ...item, description: val } : item))
                          );
                        }}
                      />

                      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" }}>
                            Test Cases ({prob.testCases.length})
                          </span>
                          <button
                            type="button"
                            className="btn-qm-cancel"
                            style={{ padding: "4px 10px", fontSize: "0.75rem" }}
                            onClick={() =>
                              setDsaProblemsList((prev) =>
                                prev.map((item, i) =>
                                  i === pIdx
                                    ? { ...item, testCases: [...item.testCases, { input: "", expectedOutput: "" }] }
                                    : item
                                )
                              )
                            }
                          >
                            + Add Test Case
                          </button>
                        </div>

                        {prob.testCases.map((tc, tIdx) => (
                          <div
                            key={tIdx}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr auto",
                              gap: "8px",
                              alignItems: "start",
                            }}
                          >
                            <textarea
                              className="qm-q-input"
                              rows="2"
                              placeholder={`Case ${tIdx + 1} Input (stdin)`}
                              value={tc.input}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDsaProblemsList((prev) =>
                                  prev.map((item, i) =>
                                    i === pIdx
                                      ? {
                                          ...item,
                                          testCases: item.testCases.map((c, j) =>
                                            j === tIdx ? { ...c, input: val } : c
                                          ),
                                        }
                                      : item
                                  )
                                );
                              }}
                            />
                            <textarea
                              className="qm-q-input"
                              rows="2"
                              placeholder={`Case ${tIdx + 1} Expected Output`}
                              value={tc.expectedOutput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setDsaProblemsList((prev) =>
                                  prev.map((item, i) =>
                                    i === pIdx
                                      ? {
                                          ...item,
                                          testCases: item.testCases.map((c, j) =>
                                            j === tIdx ? { ...c, expectedOutput: val } : c
                                          ),
                                        }
                                      : item
                                  )
                                );
                              }}
                            />
                            <button
                              type="button"
                              className="qm-q-del-btn"
                              disabled={prob.testCases.length <= 1}
                              onClick={() =>
                                setDsaProblemsList((prev) =>
                                  prev.map((item, i) =>
                                    i === pIdx
                                      ? { ...item, testCases: item.testCases.filter((_, j) => j !== tIdx) }
                                      : item
                                  )
                                )
                              }
                            >
                              &times;
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Scheduled Activation */}
                <div className="activation-section">
                  <label className="section-label"> When Should the Link Become Active?</label>
                  <div className="activation-options">
                    <button
                      type="button"
                      className={`act-pill ${activationOption === "immediate" ? "active" : ""}`}
                      onClick={() => setActivationOption("immediate")}
                    >
                      Immediately
                    </button>
                    <button
                      type="button"
                      className={`act-pill ${activationOption === "15m" ? "active" : ""}`}
                      onClick={() => setActivationOption("15m")}
                    >
                      In 15 min
                    </button>
                    <button
                      type="button"
                      className={`act-pill ${activationOption === "30m" ? "active" : ""}`}
                      onClick={() => setActivationOption("30m")}
                    >
                      In 30 min
                    </button>
                    <button
                      type="button"
                      className={`act-pill ${activationOption === "60m" ? "active" : ""}`}
                      onClick={() => setActivationOption("60m")}
                    >
                      In 1 hour
                    </button>
                    <button
                      type="button"
                      className={`act-pill ${activationOption === "custom" ? "active" : ""}`}
                      onClick={() => setActivationOption("custom")}
                    >
                       Specific Date/Time
                    </button>
                  </div>

                  {activationOption === "custom" && (
                    <input
                      type="datetime-local"
                      className="custom-datetime-picker"
                      value={customDateTime}
                      onChange={(e) => setCustomDateTime(e.target.value)}
                    />
                  )}
                  <p className="activation-hint">
                    Candidates who open the link before activation will enter a live countdown waiting room and cannot view questions until the scheduled time.
                  </p>
                </div>

                {/* Candidate Webcam Monitoring Toggle */}
                <div className="camera-config-section">
                  <label className="section-label"> Candidate Webcam Monitoring Requirement:</label>
                  <div className="camera-toggle-row">
                    <button
                      type="button"
                      className={`cam-toggle-pill ${requireCamera ? "active mandatory" : ""}`}
                      onClick={() => setRequireCamera(true)}
                    >
                      <span className="cam-dot on"></span>
                       Require Camera ON (Mandatory)
                    </button>
                    <button
                      type="button"
                      className={`cam-toggle-pill ${!requireCamera ? "active optional" : ""}`}
                      onClick={() => setRequireCamera(false)}
                    >
                      <span className="cam-dot off"></span>
                       Camera Optional (Candidate Choice)
                    </button>
                  </div>
                  <p className="camera-config-hint">
                    {requireCamera
                      ? "Mandatory: Candidates must grant camera access to begin. Live webcam stream stays ON continuously during the proctored assessment."
                      : " Optional: Webcam is not forced; candidates can manually turn their camera ON or OFF at their discretion."}
                  </p>
                </div>

                {/* Candidate Access & Verification Mode Toggle */}
                <div className="camera-config-section">
                  <label className="section-label">Candidate Access & Verification Mode:</label>
                  <div className="camera-toggle-row">
                    <button
                      type="button"
                      className={`cam-toggle-pill ${requireOtp ? "active mandatory" : ""}`}
                      onClick={() => setRequireOtp(true)}
                    >
                      <span className="cam-dot on"></span>
                      Email OTP Required (Anti-Spam)
                    </button>
                    <button
                      type="button"
                      className={`cam-toggle-pill ${!requireOtp ? "active optional" : ""}`}
                      onClick={() => setRequireOtp(false)}
                    >
                      <span className="cam-dot off"></span>
                       Direct Access (Name Only, No OTP)
                    </button>
                  </div>
                  <p className="camera-config-hint">
                    {requireOtp
                      ? "Email OTP Required: Candidates must verify a 6-digit email code and are restricted to 1 attempt. Best for public links (LinkedIn, social media)."
                      : "Direct Access: Candidates just provide their name and join immediately—no OTP code needed! Share directly with whoever you want."}
                  </p>

                  {requireOtp && (
                    <div className="smtp-diagnostic-box">
                      <div className="smtp-diag-header">
                        <span className={`smtp-diag-badge ${smtpStatus?.configured ? "configured" : "unconfigured"}`}>
                          {smtpStatus?.configured
                            ? ` Email Service Ready (${smtpStatus.activeProvider || "Configured"})`
                            : "Email Service Not Configured"}
                        </span>
                        <button type="button" className="btn-refresh-smtp" onClick={fetchSMTPStatus} title="Refresh Email Status">
                           Check Server
                        </button>
                      </div>

                      {smtpStatus?.renderNotice && (
                        <div className="smtp-render-notice">
                          <p>{smtpStatus.renderNotice}</p>
                        </div>
                      )}

                      {smtpStatus?.configured ? (
                        <div className="smtp-diag-body">
                          <small className="smtp-diag-sub">
                            Active Provider: <strong>{smtpStatus.activeProvider}</strong> {smtpStatus.from && `• Sender: ${smtpStatus.from}`}
                          </small>
                          <div className="smtp-test-row">
                            <input
                              type="email"
                              placeholder="Test sending to: your-email@gmail.com"
                              value={smtpTestEmail}
                              onChange={(e) => setSmtpTestEmail(e.target.value)}
                              className="smtp-test-input"
                            />
                            <button
                              type="button"
                              className="btn-send-test-email"
                              onClick={handleSendTestEmail}
                              disabled={smtpTesting || !smtpTestEmail.trim()}
                            >
                              {smtpTesting ? "Sending..." : "Send Test Mail"}
                            </button>
                          </div>
                          {smtpTestMsg && <div className="smtp-test-result success">{smtpTestMsg}</div>}
                          {smtpTestErr && <div className="smtp-test-result error">{smtpTestErr}</div>}
                          {smtpStatus.lastStatus && (
                            <div className="smtp-last-log">
                              <small>Server Log: {smtpStatus.lastStatus}</small>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="smtp-diag-hint">
                          <p>
                            <strong>To deliver OTP emails on Render Free Tier:</strong>
                          </p>
                          <p>
                            Add <code>RESEND_API_KEY</code> in Render Dashboard → Environment (free 3,000 emails/mo at <a href="https://resend.com" target="_blank" rel="noreferrer" style={{color: "#38bdf8"}}>resend.com</a>, sends via HTTPS port 443).
                          </p>
                          <p style={{marginTop: "6px"}}>
                            <em>Or switch to <strong>Direct Access</strong> mode above to skip OTP codes completely!</em>
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Strict Rules Summary */}
                <div className="strict-summary-card">
                  <div className="rule-badge">STRICT RULES ENFORCED</div>
                  <ul>
                    <li><strong>Access Control:</strong> {requireOtp ? "Email OTP Verification + 1 Attempt Limit" : "Direct Link (Name Only, Instant Access)"}</li>
                    <li><strong>3 Tab Switch Warnings:</strong> Monitored; session terminated on 3rd violation.</li>
                    <li><strong>Difficulty Concealed:</strong> Question difficulty ratings are hidden from candidates.</li>
                    <li><strong>Identical Questions:</strong> All candidates using this link get the exact same questions.</li>
                    <li><strong>Copy/Paste Locked:</strong> Clipboard actions and right-click menu are disabled.</li>
                    <li><strong>Webcam Monitoring:</strong> {requireCamera ? "Mandatory (camera forced ON)" : "Optional (candidate choice)"}</li>
                    <li><strong>Identity Tracking:</strong> Candidate must enter their name; responses stored for interviewer.</li>
                  </ul>
                </div>

                <button
                  type="button"
                  className="btn-generate-link"
                  onClick={handleGenerateLink}
                  disabled={generating}
                >
                  {generating
                    ? "Locking Questions & Generating Link..."
                    : questionsList.length > 0
                    ? `Generate Link (${questionsList.length} Questions Configured)`
                    : "Generate Strict Shareable Link"}
                </button>

                {/* Generated Link Card */}
                {shareableUrl && (
                  <div className="generated-link-box">
                    <span className="success-tag"> Shareable Proctored Link Ready!</span>
                    <div className="link-input-row">
                      <input type="text" readOnly value={shareableUrl} />
                      <button type="button" className="btn-copy" onClick={handleCopyLink}>
                        {copySuccess ? "Copied!" : " Copy Link"}
                      </button>
                    </div>
                    <div className="link-meta-row">
                      <span>Session ID: <code>{generatedSession?.id}</code></span>
                      <div className="link-action-buttons">
                        <button
                          type="button"
                          className="btn-quick-view-cand"
                          onClick={() => {
                            setActiveTab("submissions");
                            setSubmissionsSessionId(generatedSession.id);
                            handleLoadSubmissions(generatedSession.id);
                          }}
                        >
                           View Candidate Responses →
                        </button>
                        <a href={shareableUrl} target="_blank" rel="noopener noreferrer" className="preview-link">
                          Preview Candidate Experience ↗
                        </a>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "8px", marginTop: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-qm-action"
                        style={{ background: "rgba(16, 185, 129, 0.2)", borderColor: "rgba(16, 185, 129, 0.4)", color: "#6ee7b7" }}
                        onClick={() => downloadQuestionsPdf(generatedSession.questions, {
                          title: generatedSession.title,
                          topics: generatedSession.topics,
                          difficulties: generatedSession.questionDifficulties,
                          timers: generatedSession.questionTimers,
                          roomId: generatedSession.id,
                        })}
                        title="Download clean PDF document of all questions in this assessment link"
                      >
                        Download Questions (.PDF)
                      </button>
                      <button
                        type="button"
                        className="btn-qm-action"
                        onClick={() => downloadQuestionsTxt(generatedSession.questions, {
                          title: generatedSession.title,
                          topics: generatedSession.topics,
                          difficulties: generatedSession.questionDifficulties,
                          timers: generatedSession.questionTimers,
                          roomId: generatedSession.id,
                        })}
                        title="Download questions formatted as plain text"
                      >
                        Plain Text (.TXT)
                      </button>
                      <button
                        type="button"
                        className="btn-qm-action"
                        onClick={() => downloadQuestionsJson(generatedSession.questions, {
                          title: generatedSession.title,
                          topics: generatedSession.topics,
                          difficulties: generatedSession.questionDifficulties,
                          timers: generatedSession.questionTimers,
                          roomId: generatedSession.id,
                        })}
                        title="Download backup copy as JSON"
                      >
                         JSON
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === "submissions" ? (
              /* Submissions Review Tab */
              <div className="submissions-panel">
                {!selectedCandidate ? (
                  selectedRoom ? (
                    <div className="room-candidates-view">
                      <div className="room-nav-bar">
                        <button
                          type="button"
                          className="btn-back-to-rooms"
                          onClick={handleBackToRooms}
                        >
                          ← Back to All Rooms
                        </button>

                        <div className="room-nav-info">
                          <div className="room-nav-title-line">
                            <h4 className="room-nav-title">{selectedRoom.roomName || selectedRoom.title}</h4>
                            <span
                              className="room-nav-id-badge"
                              title="Click to copy Room ID"
                              onClick={() => {
                                navigator.clipboard.writeText(selectedRoom.id);
                                showAdminToast(` Copied Room ID: ${selectedRoom.id}`);
                              }}
                            >
                               {selectedRoom.id}
                            </span>
                          </div>
                          <div className="room-nav-subline">
                            <span className="room-nav-date">
                               {new Date(selectedRoom.createdAt || Date.now()).toLocaleString()}
                            </span>
                            {selectedRoom.topics && (
                              <span className="room-nav-topics">️ {selectedRoom.topics}</span>
                            )}
                          </div>
                        </div>

                        <div className="room-nav-actions">
                          <button
                            type="button"
                            className={`btn-toggle-room-mode ${selectedRoom.requireOtp ? "otp-mode" : "direct-mode"}`}
                            onClick={() => handleToggleRoomOTP(selectedRoom)}
                            title="Click to toggle between Direct Access and Email OTP"
                          >
                            {selectedRoom.requireOtp ? "Switch to Direct Access (No OTP)" : "Switch to Email OTP"}
                          </button>

                          {selectedRoom.requireOtp && (
                            <button
                              type="button"
                              className="btn-view-live-otps"
                              onClick={() => handleLoadSessionOTPs(selectedRoom)}
                              title="View active verification codes requested by candidates"
                            >
                              Live Candidate OTPs
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-copy-room-link"
                            onClick={() => {
                              const link = `${window.location.origin}/strict/${selectedRoom.id}`;
                              navigator.clipboard.writeText(link);
                              showAdminToast(" Copied Room Link to clipboard!");
                            }}
                          >
                             Copy Room Link
                          </button>
                        </div>
                      </div>

                    {submissionsList.length > 0 && (
                      <div className="submissions-summary-bar">
                        <div className="sub-stat-card">
                          <span className="sub-stat-num">{submissionsList.length}</span>
                          <span className="sub-stat-lbl">Candidates</span>
                        </div>
                        <div className="sub-stat-card">
                          <span className="sub-stat-num">
                            {submissionsList.filter((s) => s.status === "completed").length}
                          </span>
                          <span className="sub-stat-lbl">Completed</span>
                        </div>
                        <div className="sub-stat-card">
                          <span className="sub-stat-num">
                            {submissionsList.filter((s) => s.status !== "completed").length}
                          </span>
                          <span className="sub-stat-lbl">Terminated</span>
                        </div>
                        <div className="sub-stat-card">
                          <span className="sub-stat-num">
                            {(() => {
                              const withScore = submissionsList.filter((s) => typeof s.averageScore === "number" && s.averageScore > 0);
                              if (withScore.length === 0) return "N/A";
                              const avg = withScore.reduce((a, b) => a + b.averageScore, 0) / withScore.length;
                              return `${avg.toFixed(1)}/10`;
                            })()}
                          </span>
                          <span className="sub-stat-lbl">Avg Score</span>
                        </div>
                      </div>
                    )}

                    {submissionsList.length === 0 ? (
                      <div className="empty-submissions">
                        <p>No candidate submissions found for this session yet.</p>
                        <small>When candidates submit or terminate the assessment, their full answers will appear here.</small>
                      </div>
                    ) : (
                      <div className="submissions-table-container">
                        <table className="submissions-table">
                          <thead>
                            <tr>
                              <th>Candidate Name</th>
                              <th>Status</th>
                              <th>Violations</th>
                              <th>Score</th>
                              <th>Submitted At</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {submissionsList.map((sub, idx) => (
                              <tr
                                key={sub.id || idx}
                                className="candidate-table-row"
                                onClick={() => setSelectedCandidate(sub)}
                                title="Click to inspect all candidate responses and evaluations"
                              >
                                <td>
                                  <strong className="cand-name-text">{sub.candidateName}</strong>
                                  {sub.candidateEmail && <small className="cand-email-sub">{sub.candidateEmail}</small>}
                                </td>
                                <td>
                                  <span
                                    className={`status-pill ${
                                      sub.status === "completed" ? "completed" : "terminated"
                                    }`}
                                  >
                                    {sub.status === "completed" ? "Completed" : " Terminated"}
                                  </span>
                                </td>
                                <td>
                                  <span className={sub.tabWarnings >= 3 ? "text-danger-strikes" : "text-subtle-strikes"}>
                                    {sub.tabWarnings} / 3 strikes
                                  </span>
                                </td>
                                <td>
                                  <span className="score-badge">
                                    {typeof sub.averageScore === "number" && sub.averageScore > 0
                                      ? `${sub.averageScore.toFixed(1)}/10`
                                      : "N/A"}
                                  </span>
                                </td>
                                <td>
                                  <small>
                                    {new Date(sub.submittedAt).toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </small>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="btn-inspect-responses"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedCandidate(sub);
                                    }}
                                  >
                                    ️ View Answers
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : (
                  /* LEVEL 1: ALL ROOMS EXPLORER WITH SEARCH */
                  <div className="rooms-explorer-view">
                    <div className="rooms-top-controls">
                      <div className="rooms-search-box">
                        
                        <input
                          type="text"
                          placeholder="Search rooms by Room Name, ID, Title, or Topic..."
                          value={roomSearchQuery}
                          onChange={(e) => setRoomSearchQuery(e.target.value)}
                        />
                        {roomSearchQuery && (
                          <button
                            type="button"
                            className="clear-search-btn"
                            onClick={() => setRoomSearchQuery("")}
                            title="Clear search"
                          >
                            ×
                          </button>
                        )}
                      </div>

                      <div className="rooms-direct-open-box">
                        <input
                          type="text"
                          placeholder="Or enter Room ID..."
                          value={submissionsSessionId}
                          onChange={(e) => setSubmissionsSessionId(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && submissionsSessionId.trim()) {
                              handleSelectRoom({ id: submissionsSessionId.trim(), title: submissionsSessionId.trim() });
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn-direct-open"
                          onClick={() => {
                            if (submissionsSessionId.trim()) {
                              handleSelectRoom({ id: submissionsSessionId.trim(), title: submissionsSessionId.trim() });
                            }
                          }}
                          disabled={!submissionsSessionId.trim()}
                        >
                          Open
                        </button>
                      </div>

                      <button
                        type="button"
                        className="btn-refresh-rooms"
                        onClick={handleLoadAllRooms}
                        disabled={loadingRooms}
                        title="Reload all rooms from database"
                      >
                        {loadingRooms ? "..." : " Refresh"}
                      </button>
                    </div>

                    <div className="submissions-summary-bar rooms-stats-bar">
                      <div className="sub-stat-card">
                        <span className="sub-stat-num">{allRooms.length}</span>
                        <span className="sub-stat-lbl">Total Rooms</span>
                      </div>
                      <div className="sub-stat-card">
                        <span className="sub-stat-num">
                          {allRooms.reduce((acc, r) => acc + (r.candidateCount || 0), 0)}
                        </span>
                        <span className="sub-stat-lbl">Total Candidates</span>
                      </div>
                      <div className="sub-stat-card">
                        <span className="sub-stat-num">
                          {allRooms.filter((r) => (r.candidateCount || 0) > 0).length}
                        </span>
                        <span className="sub-stat-lbl">Active Rooms</span>
                      </div>
                    </div>

                    {loadingRooms ? (
                      <div className="empty-submissions">
                        <p> Loading assessment rooms from MongoDB...</p>
                      </div>
                    ) : filteredRooms.length === 0 ? (
                      <div className="empty-submissions">
                        <p>
                          {roomSearchQuery
                            ? `No assessment rooms matching "${roomSearchQuery}".`
                            : "No assessment rooms created yet."}
                        </p>
                        <small>Create your first room from the "Create Strict Shareable Link" tab, or enter a Room ID above.</small>
                      </div>
                    ) : (
                      <div className="rooms-cards-grid">
                        {filteredRooms.map((room) => (
                          <div
                            key={room.id}
                            className="room-card"
                            onClick={() => handleSelectRoom(room)}
                          >
                            <div className="room-card-header">
                              <div className="room-card-title-group">
                                <h4 className="room-card-title">{room.roomName || room.title}</h4>
                                <span
                                  className="room-card-id-pill"
                                  title="Click to copy Room ID"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigator.clipboard.writeText(room.id);
                                    showAdminToast(` Copied Room ID: ${room.id}`);
                                  }}
                                >
                                   {room.id}
                                </span>
                              </div>
                              <span className="room-card-timestamp">
                                 {new Date(room.createdAt || Date.now()).toLocaleString([], {
                                  month: "short",
                                  day: "numeric",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>

                            {room.topics && (
                              <div className="room-card-topics">
                                ️ {room.topics}
                              </div>
                            )}

                            <div className="room-card-meta-row">
                              <span className="room-meta-chip">
                                 {room.questions?.length || 20} Qs
                              </span>
                              <span className="room-meta-chip">
                                 {room.requireCamera ? "Camera ON" : "Camera Opt"}
                              </span>
                              <span className="room-meta-chip">
                                {room.requireOtp ? "OTP Required" : " Direct Access"}
                              </span>
                              <span className={`room-candidate-chip ${(room.candidateCount || 0) > 0 ? "has-cands" : ""}`}>
                                 {room.candidateCount || 0} Candidate{(room.candidateCount || 0) === 1 ? "" : "s"}
                              </span>
                              {typeof room.averageScore === "number" && room.averageScore > 0 && (
                                <span className="room-score-chip">
                                   {room.averageScore.toFixed(1)}/10 Avg
                                </span>
                              )}
                            </div>

                            <div className="room-card-footer">
                              <button
                                type="button"
                                className={`btn-card-toggle-mode ${room.requireOtp ? "otp" : "direct"}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleRoomOTP(room);
                                }}
                                title="Click to toggle between Direct Access and Email OTP"
                              >
                                {room.requireOtp ? "Make Direct" : "Require OTP"}
                              </button>

                              {room.requireOtp && (
                                <button
                                  type="button"
                                  className="btn-card-otps"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleLoadSessionOTPs(room);
                                  }}
                                  title="View active verification codes requested by candidates"
                                >
                                  View OTPs
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn-enter-room"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectRoom(room);
                                }}
                              >
                                ️ View Candidates & Responses →
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
                ) : (
                  /* Detailed Candidate Responses Inspector */
                  <div className="candidate-detail-view">
                    <div className="cand-detail-nav">
                      <button
                        type="button"
                        className="btn-back-to-candidates"
                        onClick={() => setSelectedCandidate(null)}
                      >
                        ← Back to Candidates List
                      </button>
                      <button
                        type="button"
                        className="btn-copy-candidate-summary"
                        onClick={() => {
                          const text = formatCandidateSummaryText(selectedCandidate);
                          navigator.clipboard.writeText(text);
                          setCopiedSummary(true);
                          setTimeout(() => setCopiedSummary(false), 2500);
                        }}
                      >
                        {copiedSummary ? "Copied Transcript!" : " Copy Full Transcript"}
                      </button>
                    </div>

                    {/* Candidate Summary Header Card */}
                    <div className="cand-meta-card">
                      <div className="cand-meta-header-top">
                        <div className="cand-title-block">
                          <h4>{selectedCandidate.candidateName}</h4>
                          {selectedCandidate.candidateEmail && (
                            <span className="cand-meta-email">{selectedCandidate.candidateEmail}</span>
                          )}
                        </div>
                        <div className="cand-badges-row">
                          <span
                            className={`status-pill ${
                              selectedCandidate.status === "completed" ? "completed" : "terminated"
                            }`}
                          >
                            {selectedCandidate.status === "completed"
                              ? "Assessment Completed"
                              : " Terminated: Proctor Violation"}
                          </span>
                          <span className="cand-score-pill">
                             {typeof selectedCandidate.averageScore === "number" && selectedCandidate.averageScore > 0
                              ? `${selectedCandidate.averageScore.toFixed(1)} / 10`
                              : "N/A"}
                          </span>
                        </div>
                      </div>

                      <div className="cand-meta-grid">
                        <div className="cand-meta-item">
                          <span className="cand-meta-label">Session ID:</span>
                          <span className="cand-meta-val"><code>{selectedCandidate.sessionId}</code></span>
                        </div>
                        <div className="cand-meta-item">
                          <span className="cand-meta-label">Proctoring Violations:</span>
                          <span className={`cand-meta-val ${selectedCandidate.tabWarnings >= 3 ? "text-danger-strikes" : ""}`}>
                            {selectedCandidate.tabWarnings || 0} / 3 tab violations
                          </span>
                        </div>
                        <div className="cand-meta-item">
                          <span className="cand-meta-label">Submitted At:</span>
                          <span className="cand-meta-val">
                             {new Date(selectedCandidate.submittedAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="cand-meta-item">
                          <span className="cand-meta-label">Questions Recorded:</span>
                          <span className="cand-meta-val">
                             {Math.max(selectedCandidate.evaluations?.length || 0, selectedCandidate.answers?.length || 0)} Questions
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Question Answers & Evaluations Breakdown */}
                    <div className="cand-qa-breakdown-list">
                      <h5 className="breakdown-heading">Detailed Question Responses & AI Grading</h5>

                      {(() => {
                        const evals = selectedCandidate.evaluations || [];
                        const answers = selectedCandidate.answers || [];
                        const count = Math.max(evals.length, answers.length);

                        if (count === 0) {
                          return (
                            <div className="cand-no-answers-box">
                              <p>No questions or responses were recorded for this submission.</p>
                            </div>
                          );
                        }

                        const items = [];
                        for (let i = 0; i < count; i++) {
                          const ev = evals[i] || {};
                          const ans = answers[i] || {};
                          items.push({
                            index: i + 1,
                            question: ev.question || ans.question || `Question #${i + 1}`,
                            candidateAnswer: ev.answer || ans.answer || "",
                            score: typeof ev.score === "number" ? ev.score : null,
                            feedback: ev.feedback || "",
                            idealAnswer: ev.idealAnswer || "",
                            howToAnswer: ev.howToAnswer || "",
                            difficulty: ev.difficulty || ans.difficulty || "Standard",
                          });
                        }

                        return items.map((item) => (
                          <div key={item.index} className="cand-qa-item-card">
                            <div className="cand-qa-header">
                              <div className="cand-q-num-diff">
                                <span className="cand-q-idx">Question #{item.index}</span>
                                <span className={`qm-q-diff-badge diff-${item.difficulty.toLowerCase()}`}>
                                  {item.difficulty}
                                </span>
                              </div>
                              {item.score !== null ? (
                                <span
                                  className={`cand-score-tag ${
                                    item.score >= 7 ? "score-high" : item.score >= 5 ? "score-mid" : "score-low"
                                  }`}
                                >
                                  Score: {item.score} / 10
                                </span>
                              ) : (
                                <span className="cand-score-tag score-none">
                                  Evaluation Pending / Terminated
                                </span>
                              )}
                            </div>

                            <div className="cand-q-prompt">
                              <strong>Question Prompt:</strong>
                              <p className="cand-prompt-text">{item.question}</p>
                            </div>

                            {/* Candidate's Actual Answer */}
                            <div className="cand-answer-section">
                              <div className="cand-section-title">
                                <span> Candidate's Exact Response:</span>
                                <span className="cand-word-count">
                                  {item.candidateAnswer.trim()
                                    ? `${item.candidateAnswer.trim().split(/\s+/).length} words`
                                    : "Empty / Skipped"}
                                </span>
                              </div>
                              {item.candidateAnswer.trim() ? (
                                <div className="cand-answer-bubble">
                                  <p>{item.candidateAnswer}</p>
                                </div>
                              ) : (
                                <div className="cand-skipped-bubble">
                                  <em>No answer submitted / Skipped by candidate.</em>
                                </div>
                              )}
                            </div>

                            {/* AI Feedback & Assessment */}
                            {item.feedback && (
                              <div className="cand-feedback-section">
                                <div className="cand-section-title">
                                  <span> AI Evaluation & Feedback:</span>
                                </div>
                                <div className="cand-feedback-bubble">
                                  <p>{item.feedback}</p>
                                </div>
                              </div>
                            )}

                            {/* Recommended Approach / Architecture */}
                            {item.howToAnswer && (
                              <div className="cand-strategy-section">
                                <div className="cand-section-title">
                                  <span>Recommended Approach & Key Concepts:</span>
                                </div>
                                <div className="cand-strategy-bubble">
                                  <p>{item.howToAnswer}</p>
                                </div>
                              </div>
                            )}

                            {/* Staff-Level Model / Ideal Answer */}
                            {item.idealAnswer && (
                              <div className="cand-ideal-section">
                                <div className="cand-section-title">
                                  <span>Staff-Level Model / Ideal Answer:</span>
                                </div>
                                <div className="cand-ideal-bubble">
                                  <pre>{item.idealAnswer}</pre>
                                </div>
                              </div>
                            )}
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === "admins" && isGod ? (
              /* Admin Management Tab (God Only) */
              <div className="admin-roles-panel">
                <div className="god-header-banner">
                  <div className="god-header-text">
                    <div className="god-badge-row">
                      <span className="badge-god-crown"> GOD MODE</span>
                      <span className="badge-god-sub">Master Access & Role Authority</span>
                    </div>
                    <h3>Administrator Access Control</h3>
                    <p>
                      As the system owner (God), you have exclusive authority to grant and revoke administrator privileges.
                      Admins can schedule proctored interviews, manage questions, and bypass the 5-minute cooldown.
                      Only you can appoint or remove admins.
                    </p>
                  </div>
                </div>

                {adminFeedback && (
                  <div className={`admin-feedback-banner ${adminFeedback.type}`}>
                    <span>{adminFeedback.type === "success" ? "" : ""} {adminFeedback.message}</span>
                    <button type="button" onClick={() => setAdminFeedback(null)} className="feedback-dismiss-btn">×</button>
                  </div>
                )}

                <div className="admin-roles-grid">
                  {/* Card 0: System Maintenance Flag Controller (God Exclusive) */}
                  <div
                    className="admin-roles-card maintenance-control-card"
                    style={{
                      gridColumn: "1 / -1",
                      border: maintenance ? "1px solid #f59e0b" : "1px solid rgba(16, 185, 129, 0.4)",
                      background: maintenance ? "rgba(245, 158, 11, 0.08)" : "rgba(16, 185, 129, 0.05)",
                      borderRadius: "12px",
                      padding: "18px 22px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "14px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <span
                          style={{
                            width: "12px",
                            height: "12px",
                            borderRadius: "50%",
                            background: maintenance ? "#f59e0b" : "#10b981",
                            boxShadow: maintenance ? "0 0 10px #f59e0b" : "0 0 8px #10b981",
                            display: "inline-block",
                          }}
                        />
                        <div>
                          <h4 style={{ margin: 0, fontSize: "1.05rem", color: "#f8fafc" }}>
                            Site-Wide Maintenance Mode Flag
                          </h4>
                          <span
                            style={{
                              fontSize: "0.82rem",
                              color: maintenance ? "#fbbf24" : "#34d399",
                              fontWeight: "600",
                            }}
                          >
                            Status: {maintenance ? "ON — All regular visitors see maintenance screen" : "OFF — Site is LIVE for everyone"}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          const next = !maintenance;
                          const res = await toggleMaintenance(next);
                          if (res.success) {
                            setAdminFeedback({
                              type: "success",
                              message: next
                                ? "Maintenance mode enabled. Visitors are now shown: 'Sorry, the site is under maintenance.'"
                                : "Maintenance mode disabled. Site is now live for all visitors.",
                            });
                          } else {
                            setAdminFeedback({
                              type: "error",
                              message: res.message || "Failed to toggle maintenance mode.",
                            });
                          }
                        }}
                        disabled={updatingMaintenance}
                        style={{
                          padding: "9px 20px",
                          borderRadius: "8px",
                          fontWeight: "700",
                          fontSize: "0.86rem",
                          border: "none",
                          cursor: updatingMaintenance ? "not-allowed" : "pointer",
                          background: maintenance ? "#10b981" : "#f59e0b",
                          color: maintenance ? "#064e3b" : "#451a03",
                          boxShadow: maintenance
                            ? "0 4px 14px rgba(16, 185, 129, 0.35)"
                            : "0 4px 14px rgba(245, 158, 11, 0.35)",
                          transition: "all 0.2s ease",
                        }}
                      >
                        {updatingMaintenance
                          ? "Saving..."
                          : maintenance
                          ? "Switch Site LIVE (Turn OFF)"
                          : "Turn Maintenance ON"}
                      </button>
                    </div>

                    <p
                      style={{
                        marginTop: "12px",
                        marginBottom: 0,
                        fontSize: "0.84rem",
                        color: "#94a3b8",
                        lineHeight: 1.5,
                      }}
                    >
                      When enabled, anyone visiting InterviewPal will see: <em>&ldquo;Sorry, the site is under maintenance.&rdquo;</em> As the system God, your session stays active so you can test features and switch maintenance off whenever ready.
                    </p>
                  </div>

                  {/* Card 1: Add New Administrator */}
                  <div className="admin-roles-card add-admin-card">
                    <div className="card-header-styled">
                      <span className="card-icon"></span>
                      <h4>Appoint New Administrator</h4>
                    </div>
                    <p className="card-desc">
                      Enter the email of the colleague you want to grant admin privileges to.
                      An official invitation email will automatically be sent to them containing their account creation link and portal instructions.
                    </p>

                    <form onSubmit={handleGrantAdmin} className="add-admin-form">
                      <div className="admin-input-group">
                        <input
                          type="email"
                          value={newAdminEmail}
                          onChange={(e) => setNewAdminEmail(e.target.value)}
                          placeholder="colleague@example.com"
                          disabled={adminActionLoading}
                          className="admin-email-input"
                          required
                        />
                        <button
                          type="submit"
                          disabled={adminActionLoading || !newAdminEmail.trim()}
                          className="btn-grant-role"
                        >
                          {adminActionLoading ? "Processing..." : "Grant Admin"}
                        </button>
                      </div>
                    </form>

                    <div className="admin-permissions-callout">
                      <strong>Administrator Privileges Include:</strong>
                      <ul>
                        <li>Unlimited AI interviews (5-minute cooldown bypassed)</li>
                        <li>Creation of scheduled proctored interview rooms</li>
                        <li>Real-time candidate monitoring & OTP generation</li>
                        <li>Full candidate response review and evaluations</li>
                        <li><em>Strictly forbidden from modifying other admins or God</em></li>
                      </ul>
                    </div>
                  </div>

                  {/* Card 2: Current Administrators List */}
                  <div className="admin-roles-card admin-roster-card">
                    <div className="roster-header">
                      <div className="roster-title-col">
                        <div className="card-header-styled">
                          
                          <h4>Active Administrators</h4>
                        </div>
                        <span className="roster-count-pill">{adminsList.length + 1} Authorized</span>
                      </div>

                      <button
                        type="button"
                        onClick={fetchAdminsList}
                        disabled={adminsLoading}
                        className="btn-refresh-roster"
                        title="Refresh Administrators"
                      >
                        {adminsLoading ? " Refreshing..." : " Refresh"}
                      </button>
                    </div>

                    <div className="admin-roster-search">
                      <input
                        type="text"
                        placeholder="Filter administrators by name or email..."
                        value={adminSearchQuery}
                        onChange={(e) => setAdminSearchQuery(e.target.value)}
                        className="admin-search-input"
                      />
                    </div>

                    {adminsLoading ? (
                      <div className="admin-roster-loading">
                        <span className="spinner-inline"></span> Loading administrator roster...
                      </div>
                    ) : (
                      <div className="admin-roster-list">
                        {/* God User - Permanent Owner */}
                        <div className="admin-roster-item god-item">
                          <div className="admin-user-avatar god-avatar"></div>
                          <div className="admin-user-details">
                            <div className="admin-user-name-row">
                              <span className="admin-user-name">{godUser?.name || "Parikshith (God)"}</span>
                              <span className="role-tag role-tag-god"> GOD / OWNER</span>
                            </div>
                            <span className="admin-user-email">{godUser?.email || "parikshithkugve@gmail.com"}</span>
                          </div>
                          <div className="admin-item-actions">
                            <span className="god-permanent-tag" title="God privileges are permanent and immutable">
                              Immutable Owner
                            </span>
                          </div>
                        </div>

                        {/* Appointed Administrators */}
                        {adminsList
                          .filter((adm) => {
                            if (!adminSearchQuery.trim()) return true;
                            const q = adminSearchQuery.toLowerCase().trim();
                            return (
                              (adm.email && adm.email.toLowerCase().includes(q)) ||
                              (adm.name && adm.name.toLowerCase().includes(q))
                            );
                          })
                          .map((adm) => (
                            <div key={adm.id || adm.email} className="admin-roster-item">
                              <div className="admin-user-avatar"></div>
                              <div className="admin-user-details">
                                <div className="admin-user-name-row">
                                  <span className="admin-user-name">{adm.name || "Administrator"}</span>
                                  <span className="role-tag role-tag-admin">ADMIN</span>
                                </div>
                                <span className="admin-user-email">{adm.email}</span>
                                {adm.createdAt ? (
                                  <small className="admin-user-meta">
                                    Added {new Date(adm.createdAt).toLocaleDateString()}
                                  </small>
                                ) : null}
                              </div>
                              <div className="admin-item-actions">
                                <button
                                  type="button"
                                  className="btn-revoke-role"
                                  disabled={adminActionLoading}
                                  onClick={() => handleInitiateRevokeAdmin(adm)}
                                  title={`Revoke admin privileges for ${adm.email}`}
                                >
                                  ️ Revoke Admin
                                </button>
                              </div>
                            </div>
                          ))}

                        {adminsList.length === 0 && (
                          <div className="empty-admins-roster">
                            <p>No additional administrators have been appointed yet.</p>
                            <small>Use the form on the left to appoint colleagues as Admins.</small>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* OTP Inspection Modal / Overlay */}
        {showOTPsModal && (
          <div className="admin-submodal-overlay" onClick={() => setShowOTPsModal(false)}>
            <div className="admin-submodal-card" onClick={(e) => e.stopPropagation()}>
              <div className="admin-submodal-header">
                <div className="admin-submodal-title-group">
                  <h3>Live Candidate Verification Codes</h3>
                  <small>Room: {otpTargetSession?.roomName || otpTargetSession?.title || otpTargetSession?.id}</small>
                </div>
                <div className="admin-submodal-header-actions">
                  <button
                    type="button"
                    className="btn-submodal-refresh"
                    onClick={() => handleLoadSessionOTPs(otpTargetSession)}
                    disabled={loadingOTPs}
                    title="Refresh codes"
                  >
                     Refresh
                  </button>
                  <button
                    type="button"
                    className="btn-submodal-close"
                    onClick={() => setShowOTPsModal(false)}
                    title="Close"
                  >
                    
                  </button>
                </div>
              </div>

              <div className="admin-submodal-body">
                {loadingOTPs ? (
                  <div className="submodal-loading">
                    <div className="spinner"></div>
                    <p>Fetching active OTP codes from server...</p>
                  </div>
                ) : activeOTPs.length === 0 ? (
                  <div className="submodal-empty">
                    <p>No active verification codes requested for this room yet.</p>
                    <small>When a candidate enters their email in the waiting room and requests a code, their 6-digit code will appear here in real-time.</small>
                  </div>
                ) : (
                  <div className="admin-otps-list">
                    <p className="admin-otps-instruction">
                      If an email is delayed or blocked by a spam filter, you can copy the code below and share it directly with your candidate:
                    </p>
                    <table className="admin-otps-table">
                      <thead>
                        <tr>
                          <th>Candidate Email</th>
                          <th>Verification Code</th>
                          <th>Status</th>
                          <th>Expires In</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeOTPs.map((otp, idx) => (
                          <tr key={idx} className={otp.verified ? "otp-row-verified" : "otp-row-pending"}>
                            <td>
                              <strong className="otp-email-text">{otp.email}</strong>
                            </td>
                            <td>
                              <code className="otp-code-highlight">{otp.code}</code>
                            </td>
                            <td>
                              <span className={`otp-status-pill ${otp.verified ? "verified" : "pending"}`}>
                                {otp.verified ? "Verified" : " Pending"}
                              </span>
                            </td>
                            <td>
                              <small>{Math.max(0, Math.floor((otp.expiresIn || 0) / 60))}m {(otp.expiresIn || 0) % 60}s</small>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn-copy-code"
                                onClick={() => {
                                  navigator.clipboard.writeText(otp.code);
                                  setCopiedCodeIndex(idx);
                                  setTimeout(() => setCopiedCodeIndex(null), 2000);
                                }}
                              >
                                {copiedCodeIndex === idx ? "Copied!" : " Copy Code"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Revoke Confirmation Modal Popup */}
        {revokeTargetAdmin && (
          <div
            className="admin-submodal-overlay"
            onClick={() => !adminActionLoading && setRevokeTargetAdmin(null)}
          >
            <div
              className="admin-submodal-card revoke-confirm-card"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="admin-submodal-header revoke-modal-header">
                <div className="admin-submodal-title-group">
                  <h3>Revoke Administrator Privileges</h3>
                  <small>Confirm removal of access rights</small>
                </div>
                <button
                  type="button"
                  className="btn-submodal-close"
                  onClick={() => !adminActionLoading && setRevokeTargetAdmin(null)}
                  disabled={adminActionLoading}
                >
                  
                </button>
              </div>

              <div className="admin-submodal-body revoke-modal-body">
                <div className="revoke-warning-icon"> </div>
                <h4>Are you sure you want to revoke Admin privileges?</h4>
                <div className="revoke-target-box">
                  <span className="revoke-target-name">
                    {revokeTargetAdmin.name || "Administrator"}
                  </span>
                  <span className="revoke-target-email">{revokeTargetAdmin.email}</span>
                </div>
                <p className="revoke-consequences">
                  This user will immediately lose access to the Interviewer Assessment Portal, proctored rooms creation, and will no longer bypass interview rate limits. Their account will be converted back to a regular candidate account.
                </p>
              </div>

              <div className="revoke-modal-footer">
                <button
                  type="button"
                  className="btn-cancel-revoke"
                  onClick={() => setRevokeTargetAdmin(null)}
                  disabled={adminActionLoading}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-confirm-revoke"
                  onClick={handleConfirmRevokeAdmin}
                  disabled={adminActionLoading}
                >
                  {adminActionLoading ? "Revoking..." : "️ Confirm Revoke Admin"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Admin Toast for alerts & confirmations */}
        {adminToast && (
          <div className="admin-floating-toast">
            <span>{adminToast}</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default InterviewerAdminModal;
