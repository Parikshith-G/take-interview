import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import {
  Box, Paper, Typography, Button, TextField, Chip,
  CircularProgress, Alert, FormControlLabel, Checkbox, Stack
} from "@mui/material";
import { getStrictSessionAPI, sendStrictOTPAPI, verifyStrictOTPAPI } from "../../services/api";
import { useThemeMode } from "../../context/ThemeContext";


const formatCountdown = (totalSeconds) => {
  if (totalSeconds <= 0) return "00:00:00";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours.toString().padStart(2, "0")}:${minutes
    .toString()
    .padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
};

const isValidEmailStr = (email) => {
  if (!email) return false;
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email.trim());
};

const StrictWaitingRoom = () => {
  const { sessionId: paramId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { mode, toggleTheme, isDark } = useThemeMode();

  const sessionId = paramId || searchParams.get("session") || searchParams.get("id");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [session, setSession] = useState(null);

  // Candidate Identity State
  const [candidateName, setCandidateName] = useState(() => {
    return sessionStorage.getItem("interview_candidate_name") || "";
  });
  const [candidateEmail, setCandidateEmail] = useState(() => {
    return sessionStorage.getItem("interview_candidate_email") || "";
  });

  // Verification & Attempt State
  const [isEmailVerified, setIsEmailVerified] = useState(() => {
    const verifiedSession = sessionStorage.getItem("interview_verified_session");
    const verifiedEmail = sessionStorage.getItem("interview_candidate_email");
    return Boolean(verifiedSession === sessionId && verifiedEmail);
  });
  const [hasRegistered, setHasRegistered] = useState(() => {
    const verifiedSession = sessionStorage.getItem("interview_verified_session");
    const name = sessionStorage.getItem("interview_candidate_name");
    return Boolean(name && verifiedSession === sessionId);
  });
  const [agreedToRules, setAgreedToRules] = useState(false);

  // OTP Flow State
  const [otpCode, setOtpCode] = useState("");
  const [isOtpSent, setIsOtpSent] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpMessage, setOtpMessage] = useState("");
  const [otpError, setOtpError] = useState("");
  const [resendTimer, setResendTimer] = useState(0);
  const [alreadySubmittedError, setAlreadySubmittedError] = useState("");

  // Room Capacity Limit State (Anti-Spam Link Protection)
  const [isFull, setIsFull] = useState(false);
  const [candidateCount, setCandidateCount] = useState(0);
  const [maxCandidates, setMaxCandidates] = useState(100);
  const [manualCodeEntryAllowed, setManualCodeEntryAllowed] = useState(false);

  // Server Ping & Auto-Warmup State (Render Free Tier Sleep Mode Handling)
  const [isWarmingUp, setIsWarmingUp] = useState(false);
  const [warmupElapsed, setWarmupElapsed] = useState(0);
  const pollIntervalRef = useRef(null);
  const warmupTimerRef = useRef(null);

  // Countdown State
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const timerIntervalRef = useRef(null);
  const resendIntervalRef = useRef(null);

  // Is OTP required for this room?
  const isOtpRequired = Boolean(session?.requireOtp);

  // 1. Fetch Session from Backend with Auto-Pinging & Warmup Handling
  const fetchSession = async (silent = false) => {
    if (!sessionId) {
      setError("No session ID specified in the link.");
      setLoading(false);
      return;
    }

    if (!silent) {
      setLoading(true);
    }

    try {
      const res = await getStrictSessionAPI(sessionId);
      if (res.data?.success && res.data?.session) {
        const sess = res.data.session;
        setSession(sess);

        if (res.data.isFull) {
          setIsFull(true);
        }
        setCandidateCount(res.data.candidateCount || 0);
        setMaxCandidates(sess.maxCandidates || 100);

        const now = res.data.serverTime || Date.now();
        const diffMs = sess.activeAfter - now;
        const remainingSec = Math.max(0, Math.ceil(diffMs / 1000));
        setSecondsLeft(remainingSec);

        if (remainingSec <= 0 || res.data.isActive) {
          setIsUnlocked(true);
        }

        // Successfully connected! Stop warming up and polling
        setIsWarmingUp(false);
        setError("");
        setLoading(false);
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
        if (warmupTimerRef.current) {
          clearInterval(warmupTimerRef.current);
          warmupTimerRef.current = null;
        }
      } else {
        setError("Invalid session response from server.");
        setLoading(false);
      }
    } catch (err) {
      console.warn("Connection attempt to strict session failed:", err);
      const code = err.response?.data?.code;
      const status = err.response?.status;

      // 1. Session genuinely doesn't exist (Backend is awake, 404 confirmed)
      if (status === 404 || code === "SESSION_NOT_FOUND") {
        setError("Proctored assessment session not found or link has expired.");
        setLoading(false);
        setIsWarmingUp(false);
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
        if (warmupTimerRef.current) clearInterval(warmupTimerRef.current);
        return;
      }

      // 2. Room is full (Backend is awake, 403 confirmed)
      if (status === 403 || code === "ROOM_FULL") {
        setIsFull(true);
        setLoading(false);
        setIsWarmingUp(false);
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
        if (warmupTimerRef.current) clearInterval(warmupTimerRef.current);
        return;
      }

      // 3. Otherwise: Server is waking up (cold start, 502, 503, 504, timeout, network error)
      setIsWarmingUp(true);
      setLoading(false);
      // Keep polling in the background without throwing a fatal blocking error screen!
    }
  };

  useEffect(() => {
    // Start warmup elapsed timer
    warmupTimerRef.current = setInterval(() => {
      setWarmupElapsed((prev) => prev + 1);
    }, 1000);

    // Initial immediate fetch attempt
    fetchSession(false);

    // Start background ping loop every 2.5 seconds until connected
    pollIntervalRef.current = setInterval(() => {
      fetchSession(true);
    }, 2500);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      if (warmupTimerRef.current) clearInterval(warmupTimerRef.current);
    };
  }, [sessionId]);

  // 2. Countdown Timer Effect
  useEffect(() => {
    if (loading || !session) return;

    if (secondsLeft <= 0) {
      setIsUnlocked(true);
      return;
    }

    timerIntervalRef.current = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerIntervalRef.current);
          setIsUnlocked(true);
          fetchSession();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timerIntervalRef.current);
  }, [session, loading, isUnlocked]);

  // 3. Resend OTP Countdown Effect
  useEffect(() => {
    if (resendTimer <= 0) return;
    resendIntervalRef.current = setInterval(() => {
      setResendTimer((prev) => {
        if (prev <= 1) {
          clearInterval(resendIntervalRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(resendIntervalRef.current);
  }, [resendTimer]);

  // 4. Send Verification Code (Only for OTP-required rooms)
  const handleSendOTP = async () => {
    setOtpError("");
    setAlreadySubmittedError("");
    setOtpMessage("");

    const cleanEmail = candidateEmail.trim();
    if (!isValidEmailStr(cleanEmail)) {
      setOtpError("Please enter a valid email address (e.g. name@domain.com)");
      return;
    }

    try {
      setOtpLoading(true);
      const res = await sendStrictOTPAPI({
        sessionId,
        email: cleanEmail,
        name: candidateName.trim() || "Candidate",
      });

      if (res.data?.success) {
        setIsOtpSent(true);
        setOtpMessage(`Verification code sent to ${cleanEmail}`);
        setResendTimer(res.data.resendCooldown || 60);
      }
    } catch (err) {
      console.error("Failed to send OTP:", err);
      const errData = err.response?.data;
      if (errData?.code === "ALREADY_SUBMITTED") {
        setAlreadySubmittedError(
          errData.message || "You have already completed an assessment for this session. Only 1 attempt is allowed."
        );
      } else if (errData?.code === "ROOM_FULL") {
        setIsFull(true);
        setError(errData.message || "This assessment link has reached its maximum candidate capacity.");
      } else if (errData?.code === "COOLDOWN_ACTIVE") {
        setOtpError(errData.message);
        if (errData.resendCooldown) {
          setResendTimer(errData.resendCooldown);
        }
      } else {
        setOtpError(errData?.message || "Failed to send verification code. If you have an interviewer code, you can enter it below.");
        setManualCodeEntryAllowed(true);
      }
    } finally {
      setOtpLoading(false);
    }
  };

  // 5. Verify OTP
  const handleVerifyOTP = async () => {
    setOtpError("");
    setOtpMessage("");

    const cleanEmail = candidateEmail.trim();
    const cleanCode = otpCode.trim();

    if (!cleanCode || cleanCode.length !== 6) {
      setOtpError("Please enter the complete 6-digit verification code.");
      return;
    }

    try {
      setOtpVerifying(true);
      const res = await verifyStrictOTPAPI({
        sessionId,
        email: cleanEmail,
        code: cleanCode,
      });

      if (res.data?.success) {
        setIsEmailVerified(true);
        sessionStorage.setItem("interview_candidate_name", candidateName.trim());
        sessionStorage.setItem("interview_candidate_email", cleanEmail);
        sessionStorage.setItem("interview_verified_session", sessionId);
        setOtpMessage("Email verified successfully!");
      }
    } catch (err) {
      console.error("Failed to verify OTP:", err);
      setOtpError(err.response?.data?.message || "Invalid or expired verification code.");
    } finally {
      setOtpVerifying(false);
    }
  };

  // Reset Email / Re-verify
  const handleChangeEmail = () => {
    setIsEmailVerified(false);
    setIsOtpSent(false);
    setOtpCode("");
    setOtpError("");
    setOtpMessage("");
    setAlreadySubmittedError("");
    sessionStorage.removeItem("interview_verified_session");
  };

  // 6. Handle Candidate Registration
  const handleRegister = (e) => {
    e.preventDefault();
    if (!candidateName.trim()) return;

    if (isOtpRequired && !isEmailVerified) {
      setOtpError("Please verify your email address to enter the assessment.");
      return;
    }
    if (!agreedToRules) return;

    sessionStorage.setItem("interview_candidate_name", candidateName.trim());
    if (candidateEmail.trim()) {
      sessionStorage.setItem("interview_candidate_email", candidateEmail.trim());
    }
    sessionStorage.setItem("interview_verified_session", sessionId);
    setHasRegistered(true);
  };

  // 7. Start Assessment
  const handleStartAssessment = async () => {
    if (!session || !session.questions || session.questions.length === 0) {
      fetchSession().then(() => {
        if (!session?.questions?.length) {
          alert("Preparing questions... please click again in a moment.");
        }
      });
      return;
    }

    // Camera check if mandatory
    if (session?.requireCamera) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
          audio: false,
        });
        stream.getTracks().forEach((track) => track.stop());
      } catch (camErr) {
        console.warn("Camera check error:", camErr);
        alert("Webcam access is mandatory for this assessment as required by the interviewer. Please allow camera permissions in your browser to proceed.");
        return;
      }
    }

    // Request Fullscreen immediately upon user click gesture!
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else if (document.documentElement.webkitRequestFullscreen) {
        await document.documentElement.webkitRequestFullscreen();
      }
    } catch (e) {
      console.warn("Fullscreen request error:", e);
    }

    navigate("/interview", {
      replace: true,
      state: {
        result: {
          possibleQuestions: session.questions,
          questionDifficulties: session.questionDifficulties || [],
          dsaProblems: session.dsaProblems || [],
          dsaConfig: session.dsaProblems?.length
            ? { enabled: false, count: session.dsaProblems.length, difficulty: "Medium" }
            : undefined,
          questionTimers: session.questionTimers || {
            easy: 60,
            medium: 90,
            hard: 120,
            scenario: 120,
            impossible: 150,
          },
          topics: session.topics || "General Technical Interview",
          strictMode: true,
          requireCamera: Boolean(session.requireCamera),
          sessionId: session.id,
          candidateName: candidateName.trim(),
          candidateEmail: candidateEmail.trim(),
          isCustomDistribution: true,
          hasStarted: true,
        },
      },
    });
  };

  const PAGE_BG = {
    minHeight: "100vh",
    background: isDark
      ? "radial-gradient(ellipse at 50% 0%, #171717 0%, #0a0a0a 70%, #040404 100%)"
      : "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
    color: "text.primary",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    p: 3,
  };
  const CARD_SX = {
    p: 4,
    maxWidth: 560,
    width: "100%",
    background: isDark ? "rgba(255,255,255,0.03)" : "#ffffff",
    backdropFilter: "blur(20px)",
    border: "1px solid",
    borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
    borderRadius: 3,
    boxShadow: isDark ? "none" : "0 4px 20px rgba(0,0,0,0.06)",
  };
  const BADGE_SX = { display: "inline-block", px: 2, py: 0.5, borderRadius: 20, border: "1px solid rgba(56,189,248,0.4)", background: "rgba(56,189,248,0.12)", color: "#38bdf8", fontSize: "0.72rem", fontWeight: 700, letterSpacing: 1, mb: 2 };

  if (isWarmingUp || (loading && !session)) {
    return (
      <Box sx={PAGE_BG}>
        <Paper elevation={0} sx={CARD_SX}>
          <Box textAlign="center">
            <CircularProgress size={48} color="primary" sx={{ mb: 2 }} />
            <Box sx={BADGE_SX}>{isWarmingUp ? " FREE TIER SLEEP MODE • WAKING UP" : "PROCTORED ROOM CONNECTION"}</Box>
            <Typography variant="h5" fontWeight={700} mb={1}>{isWarmingUp ? "Waking Up Assessment Server..." : "Connecting to Proctored Assessment..."}</Typography>
            <Typography variant="body2" color="text.secondary" mb={3} sx={{ lineHeight: 1.7 }}>
              {isWarmingUp ? "Render's free tier spins down the backend during inactivity. It usually takes 30–50 seconds to boot up. Please hold on — you will be connected automatically." : "Verifying session security and proctoring credentials..."}
            </Typography>
            <Paper sx={{ display: "inline-flex", alignItems: "center", gap: 1.5, px: 2.5, py: 1, background: "rgba(2,6,23,0.6)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 20, mb: 2 }}>
              <Box sx={{ width: 8, height: 8, borderRadius: "50%", background: "#38bdf8", animation: "pulse 1.5s infinite" }} />
              <Typography variant="caption" color="text.secondary">{isWarmingUp ? `Connecting to server... (${warmupElapsed}s elapsed)` : "Establishing secure handshake..."}</Typography>
            </Paper>
            <Stack spacing={1} alignItems="center">
              <Button variant="outlined" size="small" onClick={() => fetchSession(false)} sx={{ textTransform: "none", borderColor: "rgba(99,102,241,0.5)", color: "#c7d2fe" }}>
                Ping Server Now
              </Button>
              <Typography variant="caption" color="text.disabled">Auto-pinging every 2.5 seconds • Do not close this window</Typography>
            </Stack>
          </Box>
        </Paper>
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={PAGE_BG}>
        <Paper elevation={0} sx={CARD_SX}>
          <Box textAlign="center">
            <Typography fontSize="3rem" mb={1}></Typography>
            <Typography variant="h5" fontWeight={700} mb={1}>Assessment Unavailable</Typography>
            <Alert severity="error" sx={{ mb: 3, textAlign: "left" }}>{error}</Alert>
            <Stack direction="row" spacing={2} justifyContent="center">
              <Button variant="outlined" onClick={() => { setError(""); fetchSession(false); }} sx={{ textTransform: "none" }}> Retry Connection</Button>
              <Button variant="contained" onClick={() => navigate("/")} sx={{ textTransform: "none" }}> Return Home</Button>
            </Stack>
          </Box>
        </Paper>
      </Box>
    );
  }

  if (isFull) {
    return (
      <Box sx={PAGE_BG}>
        <Paper elevation={0} sx={CARD_SX}>
          <Box textAlign="center">
            <Typography fontSize="3rem" mb={1}></Typography>
            <Typography variant="h5" fontWeight={700} mb={1}>Assessment Room Full</Typography>
            <Alert severity="warning" sx={{ mb: 2, textAlign: "left" }}>
              This assessment link has reached its maximum candidate capacity ({candidateCount}/{maxCandidates || 100}). No further submissions can be accepted.
            </Alert>
            <Typography variant="body2" color="text.secondary" mb={3}>
              If you were scheduled to take this assessment, please reach out to your interviewer for an updated link.
            </Typography>
            <Button variant="contained" onClick={() => navigate("/")} sx={{ textTransform: "none" }}> Return Home</Button>
          </Box>
        </Paper>
      </Box>
    );
  }

  // View A: Registration Screen
  if (!hasRegistered) {
    return (
      <Box sx={PAGE_BG}>
        <Paper elevation={0} sx={{ ...CARD_SX, maxWidth: 640 }}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", mb: 2, flexWrap: "wrap", gap: 1 }}>
            <Box sx={BADGE_SX}>{isOtpRequired ? "PROCTORED • OTP VERIFIED" : "PROCTORED • DIRECT ACCESS"}</Box>
            <Chip label={` Capacity: ${candidateCount}/${maxCandidates || 100}`} size="small" variant="outlined" sx={{ fontSize: "0.72rem" }} />
          </Box>

          <Typography variant="h5" fontWeight={700} mb={0.5}>{session?.title || "Technical Interview Assessment"}</Typography>
          <Typography variant="body2" color="text.secondary" mb={3}>{session?.topics ? `Focus Areas: ${session.topics}` : "20 Comprehensive Technical Questions"}</Typography>

          {alreadySubmittedError ? (
            <Paper sx={{ p: 3, background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 2, textAlign: "center" }}>
              <Typography fontSize="2rem" mb={1}></Typography>
              <Typography variant="h6" fontWeight={700} mb={1}>Assessment Attempt Already Completed</Typography>
              <Typography variant="body2" color="text.secondary" mb={1}>{alreadySubmittedError}</Typography>
              <Typography variant="caption" color="text.disabled" display="block" mb={2}>Each candidate is permitted strictly one verified attempt per assessment room.</Typography>
              <Button variant="outlined" size="small" onClick={handleChangeEmail} sx={{ textTransform: "none" }}>Use Different Email Address</Button>
            </Paper>
          ) : (
            <Box component="form" onSubmit={handleRegister}>
              <Stack spacing={2.5}>
                <TextField
                  label={<>Full Name <span style={{ color: "#ef4444" }}>*</span></>}
                  fullWidth
                  placeholder="Enter your full name (e.g. Jane Doe)"
                  value={candidateName}
                  onChange={(e) => setCandidateName(e.target.value)}
                  disabled={isOtpRequired && isEmailVerified}
                  required
                  autoFocus
                  size="small"
                  sx={{ "& .MuiOutlinedInput-root": { background: "rgba(255,255,255,0.03)" } }}
                />

                {isOtpRequired ? (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
                      Candidate Email <span style={{ color: "#ef4444" }}>*</span> (Required for verification & 1-attempt limit)
                    </Typography>
                    <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
                      <TextField
                        fullWidth
                        type="email"
                        placeholder="candidate@example.com"
                        value={candidateEmail}
                        onChange={(e) => setCandidateEmail(e.target.value)}
                        disabled={isEmailVerified || isOtpSent}
                        required
                        size="small"
                        sx={{ "& .MuiOutlinedInput-root": { background: "rgba(255,255,255,0.03)" } }}
                      />
                      {isEmailVerified ? (
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1, whiteSpace: "nowrap" }}>
                          <Chip label="Verified" color="success" size="small" />
                          <Button size="small" variant="text" onClick={handleChangeEmail} sx={{ textTransform: "none", fontSize: "0.75rem" }}>Change</Button>
                        </Box>
                      ) : (
                        <Button
                          variant="outlined"
                          size="small"
                          onClick={handleSendOTP}
                          disabled={otpLoading || !isValidEmailStr(candidateEmail) || resendTimer > 0}
                          sx={{ textTransform: "none", whiteSpace: "nowrap", minWidth: 100 }}
                        >
                          {otpLoading ? "Sending..." : resendTimer > 0 ? `Resend (${resendTimer}s)` : isOtpSent ? "Resend Code" : "Send Code"}
                        </Button>
                      )}
                    </Box>
                  </Box>
                ) : (
                  <TextField
                    label="Email Address (Optional)"
                    fullWidth
                    type="email"
                    placeholder="candidate@example.com (optional)"
                    value={candidateEmail}
                    onChange={(e) => setCandidateEmail(e.target.value)}
                    size="small"
                    sx={{ "& .MuiOutlinedInput-root": { background: "rgba(255,255,255,0.03)" } }}
                  />
                )}

                {isOtpRequired && !isEmailVerified && (isOtpSent || manualCodeEntryAllowed) && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
                      Enter 6-Digit Verification Code{manualCodeEntryAllowed && !isOtpSent && " (From Interviewer)"}
                    </Typography>
                    <Box sx={{ display: "flex", gap: 1 }}>
                      <TextField
                        fullWidth
                        type="text"
                        inputProps={{ inputMode: "numeric", maxLength: 6 }}
                        placeholder="123456"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                        autoFocus
                        size="small"
                        sx={{ "& .MuiOutlinedInput-root": { background: "rgba(255,255,255,0.03)", fontFamily: "monospace", letterSpacing: 8, fontSize: "1.2rem" } }}
                      />
                      <Button
                        variant="contained"
                        onClick={handleVerifyOTP}
                        disabled={otpVerifying || otpCode.length !== 6}
                        sx={{ textTransform: "none", whiteSpace: "nowrap", minWidth: 110 }}
                      >
                        {otpVerifying ? <CircularProgress size={18} color="inherit" /> : "Verify Code"}
                      </Button>
                    </Box>
                    {otpMessage && <Alert severity="success" sx={{ mt: 1 }}>{otpMessage}</Alert>}
                    {otpError && <Alert severity="error" sx={{ mt: 1 }}>{otpError}</Alert>}
                  </Box>
                )}

                {isOtpRequired && !isEmailVerified && !manualCodeEntryAllowed && !isOtpSent && (
                  <Box textAlign="right">
                    <Button size="small" variant="text" onClick={() => setManualCodeEntryAllowed(true)} sx={{ textTransform: "none", fontSize: "0.78rem", color: "#6366f1" }}>
                      Have a 6-digit code from your interviewer? Enter manually
                    </Button>
                  </Box>
                )}

                {/* Proctoring Rules */}
                <Paper sx={{ p: 2, background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: 2 }}>
                  <Typography variant="subtitle2" color="error" fontWeight={700} mb={1}>Strict Proctoring Rules:</Typography>
                  <Box component="ul" sx={{ pl: 2, m: 0 }}>
                    {isOtpRequired && <li><Typography variant="body2"><strong>1 Attempt Limit:</strong> You may submit this assessment only once.</Typography></li>}
                    <li><Typography variant="body2"><strong> 3-Strike Tab Focus Monitoring:</strong> Switching tabs or clicking outside triggers strikes. 3rd strike terminates your test.</Typography></li>
                    <li><Typography variant="body2"><strong> Copy & Paste Disabled:</strong> Clipboard operations are blocked.</Typography></li>
                    <li><Typography variant="body2"><strong>Strict Timers:</strong> Individual question countdowns auto-advance when time expires.</Typography></li>
                  </Box>
                </Paper>

                <FormControlLabel
                  control={<Checkbox checked={agreedToRules} onChange={(e) => setAgreedToRules(e.target.checked)} required sx={{ color: "rgba(255,255,255,0.4)" }} />}
                  label={
                    <Typography variant="body2">
                      {isOtpRequired ? "I agree to the strict proctoring rules and confirm this is my single permitted attempt." : "I understand and agree to the strict proctoring rules."}
                    </Typography>
                  }
                />

                <Button
                  type="submit"
                  variant="contained"
                  fullWidth
                  size="large"
                  disabled={!candidateName.trim() || (isOtpRequired && !isEmailVerified) || !agreedToRules}
                  sx={{ textTransform: "none", fontWeight: 700, py: 1.5, background: "linear-gradient(135deg,#009688,#3b82f6)" }}
                >
                  {isOtpRequired && !isEmailVerified ? "Verify Email Address to Proceed →" : "Enter Assessment Waiting Room →"}
                </Button>
              </Stack>
            </Box>
          )}
        </Paper>
      </Box>
    );
  }

  // View B: Waiting Room / Live Start Screen
  const scheduledTimeStr = session?.activeAfter
    ? new Date(session.activeAfter).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "";

  return (
    <Box sx={PAGE_BG}>
      <Paper elevation={0} sx={{ ...CARD_SX, maxWidth: 620 }}>
        <Box sx={BADGE_SX}>{isOtpRequired ? "PROCTORED ASSESSMENT • OTP VERIFIED" : "PROCTORED ASSESSMENT • DIRECT ACCESS"}</Box>

        <Typography variant="h5" fontWeight={700} mb={1}>{session?.title || "Technical Interview Assessment"}</Typography>

        <Paper sx={{ p: 1.5, mb: 3, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 2, display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Typography variant="body2">Candidate: <strong>{candidateName}</strong></Typography>
          {candidateEmail && <Typography variant="caption" color="text.secondary">({candidateEmail})</Typography>}
          {isOtpRequired && <Chip label="Verified" color="success" size="small" />}
        </Paper>

        {!isUnlocked ? (
          <Paper sx={{ p: 3, mb: 3, textAlign: "center", background: "rgba(255,193,7,0.06)", border: "1px solid rgba(255,193,7,0.25)", borderRadius: 2 }}>
            <Typography variant="overline" color="warning.main" fontWeight={700} display="block" mb={1}> ASSESSMENT UNLOCKS IN</Typography>
            <Typography variant="h3" fontWeight={800} sx={{ fontFamily: "monospace", color: "#fbbf24", letterSpacing: 4, mb: 1 }}>{formatCountdown(secondsLeft)}</Typography>
            {scheduledTimeStr && <Typography variant="caption" color="text.secondary" display="block" mb={1}>Scheduled Activation: <strong>{scheduledTimeStr}</strong></Typography>}
            <Typography variant="body2" color="text.secondary">Keep this tab active. The assessment will automatically unlock when the countdown completes.</Typography>
          </Paper>
        ) : (
          <Paper sx={{ p: 3, mb: 3, textAlign: "center", background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.3)", borderRadius: 2 }}>
            <Chip label=" ASSESSMENT IS LIVE!" color="success" sx={{ mb: 2, fontWeight: 700, fontSize: "0.85rem", px: 1 }} />
            <Typography variant="body2" color="text.secondary" mb={2.5}>
              {session?.questions?.length || 20} questions are unlocked and ready. Ensure your microphone is working and you are in a quiet room before clicking Start.
            </Typography>
            <Button
              variant="contained"
              size="large"
              fullWidth
              onClick={handleStartAssessment}
              sx={{ textTransform: "none", fontWeight: 700, py: 1.5, background: "linear-gradient(135deg,#009688,#3b82f6)", fontSize: "1rem" }}
            >
              Start Proctored Assessment (Engage Fullscreen)
            </Button>
          </Paper>
        )}

        {/* Rules Summary */}
        <Paper sx={{ p: 2, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 2 }}>
          <Typography variant="caption" color="text.secondary" fontWeight={700} display="block" mb={1.5}>ASSESSMENT RULES SUMMARY</Typography>
          <Stack spacing={1.5}>
            {[
              { icon: isOtpRequired ? "" : "", title: isOtpRequired ? "Verified 1-Attempt Policy" : "Direct Candidate Access", desc: isOtpRequired ? `Verified email (${candidateEmail}). This attempt is permanently recorded.` : `Room configured for direct link access. Candidate: ${candidateName}.` },
              { icon: "️", title: "Forced Fullscreen Enforcement", desc: "Fullscreen is required throughout. Exiting triggers a proctor strike." },
              { icon: "️", title: "Anti-Cheat Focus Monitoring", desc: "Tab switching or clicking outside triggers strikes. 3 strikes terminates interview." },
              { icon: "", title: "Copy & Paste Disabled", desc: "Clipboard actions (Ctrl+C, Ctrl+V, cut, drag-and-drop, right-click) are locked." },
              { icon: "", title: "Strict Question Countdown", desc: "Enforced countdown timers with automatic submission when expired." },
              { icon: "", title: `Webcam Monitoring (${session?.requireCamera ? "Mandatory" : "Optional"})`, desc: session?.requireCamera ? "Live camera feed must remain active continuously." : "Webcam monitoring is optional and can be enabled at your preference." },
            ].map((rule, i) => (
              <Box key={i} sx={{ display: "flex", gap: 1.5, alignItems: "flex-start" }}>
                <Typography fontSize="1rem" mt={0.2}>{rule.icon}</Typography>
                <Box>
                  <Typography variant="body2" fontWeight={600}>{rule.title}</Typography>
                  <Typography variant="caption" color="text.secondary">{rule.desc}</Typography>
                </Box>
              </Box>
            ))}
          </Stack>
        </Paper>
      </Paper>
    </Box>
  );
};

export default StrictWaitingRoom;
