import { useState, useEffect, useRef } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  authSignupAPI,
  authVerifyOTPAPI,
  authResendOTPAPI,
  authLoginAPI,
  authGoogleAPI,
  getUserDoneQuestionsAPI,
  getAuthConfigAPI,
  updateAuthProfileAPI,
  updateAuthPasswordAPI,
} from "../../services/api";
import "./AuthModal.css";

const sanitizeAuthError = (err, fallback = "An unexpected error occurred. Please try again.") => {
  const raw =
    (typeof err === "string"
      ? err
      : err?.response?.data?.message || err?.message || "")
    .trim();

  if (!raw) return fallback;

  const lower = raw.toLowerCase();

  // Guard against server infrastructure, SMTP ports, Render, Resend, and connection traces
  if (
    lower.includes("smtp") ||
    lower.includes("render") ||
    lower.includes("free tier") ||
    lower.includes("resend") ||
    lower.includes("port 25") ||
    lower.includes("port 465") ||
    lower.includes("port 587") ||
    lower.includes("outbound") ||
    lower.includes("timeout") ||
    lower.includes("dial tcp") ||
    lower.includes("connection refused") ||
    lower.includes("no email provider") ||
    lower.includes("environment variables") ||
    lower.includes("failed to send verification email") ||
    lower.includes("otp_failed")
  ) {
    return "Unable to send verification code at this time. You can also sign up or sign in instantly with Google, or try again in a few moments.";
  }

  // Common user-friendly translations
  if (lower.includes("rate_limited") || lower.includes("too many requests") || lower.includes("cooldown")) {
    return raw;
  }
  if (lower.includes("account with this email already exists") || lower.includes("email_exists")) {
    return "An account with this email already exists. Please sign in instead.";
  }
  if (lower.includes("invalid email/username or password") || lower.includes("invalid_credentials")) {
    return "Incorrect email/username or password. Please try again.";
  }
  if (lower.includes("use_google_auth")) {
    return "This account was created with Google and doesn't have a password set yet. Please sign in with Google once on your personal device, open Account Settings, and set a password to use on your work laptop.";
  }

  // Strip technical prefix wrappers like "Failed to register account: " or "error: "
  return raw.replace(/^(error:|failed to \w+:\s*)/i, "").trim() || fallback;
};

const AuthModal = ({ isOpen, onClose, initialTab = "signin" }) => {
  const {
    user,
    isAuthenticated,
    saveAuthSession,
    logout,
    doneQuestionsCount,
    clearCloudQuestions,
    refreshUser,
  } = useAuth();

  const [googleClientId, setGoogleClientId] = useState(() => {
    return import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
  });

  // Auto-remove any legacy VITE_GOOGLE_CLIENT_ID left in user's browser localStorage
  useEffect(() => {
    try {
      localStorage.removeItem("VITE_GOOGLE_CLIENT_ID");
    } catch (e) {}
  }, []);

  const [tab, setTab] = useState(initialTab || "signin"); // "signin" | "signup" | "otp"

  useEffect(() => {
    if (isOpen && initialTab) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    otpCode: "",
  });

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  // Cloud question inspector
  const [showQuestionsList, setShowQuestionsList] = useState(false);
  const [rememberedQuestions, setRememberedQuestions] = useState([]);
  const [fetchingQuestions, setFetchingQuestions] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: "",
    avatar: "",
    resumePhone: "",
    resumeLinkedIn: "",
    resumeGitHub: "",
    resumePortfolio: "",
    resumeCustomLinks: [],
    resumeProjectLinks: [],
    resumeTemplate: "template-1",
    resumeExperience: ""
  });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const googleBtnRef = useRef(null);

  // Fetch client ID from backend into React memory state
  useEffect(() => {
    if (googleClientId) return;
    getAuthConfigAPI()
      .then((res) => {
        if (res.data?.googleClientId) {
          const fetchedId = res.data.googleClientId.trim();
          setGoogleClientId(fetchedId);
        }
      })
      .catch(() => {});
  }, [googleClientId]);

  // Reset state when opening/closing
  useEffect(() => {
    if (!isOpen) {
      setErrorMsg("");
      setSuccessMsg("");
      setShowQuestionsList(false);
      setShowSettings(false);
      setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    }
  }, [isOpen]);

  // Resend cooldown countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Handle Google GIS button rendering
  useEffect(() => {
    if (!isOpen || isAuthenticated || tab === "otp") return;

    const initializeGoogle = () => {
      const activeClientId = googleClientId || import.meta.env.VITE_GOOGLE_CLIENT_ID;
      if (window.google?.accounts?.id && activeClientId && googleBtnRef.current) {
        try {
          window.google.accounts.id.initialize({
            client_id: activeClientId,
            callback: handleGoogleSuccess,
            auto_select: false,
          });
          window.google.accounts.id.renderButton(googleBtnRef.current, {
            theme: "outline",
            size: "large",
            width: "360",
            text: tab === "signup" ? "signup_with" : "signin_with",
            shape: "rectangular",
          });
        } catch (err) {
          console.warn("Google GIS initialization error:", err);
        }
      }
    };

    if (!window.google?.accounts?.id) {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = initializeGoogle;
      document.body.appendChild(script);
    } else {
      initializeGoogle();
    }
  }, [isOpen, isAuthenticated, tab, googleClientId]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrorMsg("");
  };

  // Google credential callback
  const handleGoogleSuccess = async (response) => {
    if (!response.credential) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await authGoogleAPI(response.credential);
      if (res.data?.success && res.data?.token) {
        saveAuthSession(res.data.token, res.data.user);
        setSuccessMsg("Signed in with Google successfully!");
        setTimeout(() => {
          onClose();
        }, 800);
      }
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err, "Google sign-in could not be completed. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  // Sign In handler
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setLoading(true);

    try {
      const res = await authLoginAPI({
        email: formData.email,
        password: formData.password,
      });

      if (res.data?.success && res.data?.token) {
        saveAuthSession(res.data.token, res.data.user);
        setSuccessMsg("Logged in successfully!");
        setTimeout(() => {
          onClose();
        }, 800);
      }
    } catch (err) {
      const data = err.response?.data;
      if (data?.requiresVerification) {
        setTab("otp");
        setResendCooldown(data.resendCooldown || 60);
        setErrorMsg(sanitizeAuthError(data.message, "Please verify your email address with the 1-time code."));
      } else if (data?.code === "USE_GOOGLE_AUTH") {
        setErrorMsg(data.message || "This Google account does not have a password set yet. Please sign in with Google once on your personal device, open Account Settings, and set a password to use on your work laptop.");
      } else {
        setErrorMsg(sanitizeAuthError(err, "Failed to sign in. Please verify your credentials."));
      }
    } finally {
      setLoading(false);
    }
  };

  // Sign Up handler
  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!formData.name.trim()) {
      setErrorMsg("Please enter your name");
      return;
    }
    if (formData.password.length < 6) {
      setErrorMsg("Password must be at least 6 characters");
      return;
    }

    setLoading(true);
    try {
      const res = await authSignupAPI({
        name: formData.name,
        email: formData.email,
        password: formData.password,
      });

      if (res.data?.success) {
        setTab("otp");
        setResendCooldown(res.data.resendCooldown || 60);
        setSuccessMsg("Verification code sent to your email!");
      }
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err, "Unable to register account. Please try again or use Google sign-in."));
    } finally {
      setLoading(false);
    }
  };

  // OTP Verification handler
  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    const code = formData.otpCode.trim();
    if (code.length !== 6) {
      setErrorMsg("Please enter the complete 6-digit verification code");
      return;
    }

    setLoading(true);
    try {
      const res = await authVerifyOTPAPI({
        email: formData.email,
        code,
      });

      if (res.data?.success && res.data?.token) {
        saveAuthSession(res.data.token, res.data.user);
        setSuccessMsg("Email verified! Welcome to InterviewPal.");
        setTimeout(() => {
          onClose();
        }, 1000);
      }
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err, "Incorrect verification code. Please check your inbox."));
    } finally {
      setLoading(false);
    }
  };

  // Resend OTP
  const handleResendOTP = async () => {
    if (resendCooldown > 0 || loading) return;
    setErrorMsg("");
    setLoading(true);
    try {
      const res = await authResendOTPAPI({ email: formData.email });
      if (res.data?.success) {
        setResendCooldown(res.data.resendCooldown || 60);
        setSuccessMsg("A fresh verification code has been delivered to your email.");
      }
    } catch (err) {
      setErrorMsg(sanitizeAuthError(err, "Unable to resend code right now. Please try again shortly."));
    } finally {
      setLoading(false);
    }
  };

  // Inspect questions
  const handleToggleViewQuestions = async () => {
    if (showQuestionsList) {
      setShowQuestionsList(false);
      return;
    }
    setFetchingQuestions(true);
    try {
      const res = await getUserDoneQuestionsAPI();
      if (res.data?.questions) {
        setRememberedQuestions(res.data.questions);
      }
      setShowQuestionsList(true);
    } catch (err) {
      console.warn("Could not fetch remembered questions:", err);
    } finally {
      setFetchingQuestions(false);
    }
  };

  // Clear memory
  const handleClearHistory = async () => {
    if (
      window.confirm(
        "Are you sure you want to clear your cloud anti-repetition archive, including completed interview questions and questions imported from PDFs? They may appear again in future interviews."
      )
    ) {
      const ok = await clearCloudQuestions();
      if (ok) {
        setRememberedQuestions([]);
        setShowQuestionsList(false);
        setSuccessMsg("Question history cleared successfully!");
      }
    }
  };

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setLoading(true);
    try {
      const res = await updateAuthProfileAPI(profileForm);
      if (res.data?.success && res.data?.user) {
        saveAuthSession(undefined, { ...res.data.user, hasPassword: user?.hasPassword });
        try {
          localStorage.removeItem("interview_pal_saved_resume_details");
        } catch (_) {}
        setSuccessMsg("Username and profile updated! You can use this username to sign in.");
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || "Could not save profile settings.");
    } finally {
      setLoading(false);
    }
  };

  const handleAvatarFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setErrorMsg("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 1024 * 1024) {
      setErrorMsg("Profile photos must be 1 MB or smaller.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setProfileForm((prev) => ({ ...prev, avatar: reader.result }));
        setErrorMsg("");
      }
    };
    reader.onerror = () => setErrorMsg("Could not read that image file.");
    reader.readAsDataURL(file);
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    if (passwordForm.newPassword.length < 8) {
      setErrorMsg("Use a password with at least 8 characters.");
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setErrorMsg("The new passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const res = await updateAuthPasswordAPI({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      if (res.data?.success && res.data?.user) {
        saveAuthSession(undefined, { ...res.data.user, hasPassword: true });
        setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
        setSuccessMsg("Password saved! You can now sign in on your work laptop using your email or username.");
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || "Could not update your password.");
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="auth-modal-backdrop" onClick={onClose}>
      <div className="auth-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="auth-modal-header">
          <div className="auth-brand">
            <span className="auth-brand-icon"></span>
            <h3>{isAuthenticated ? "Candidate Profile" : "InterviewPal Account"}</h3>
          </div>
          <button className="auth-close-btn" onClick={onClose} title="Close">
            
          </button>
        </div>

        {isAuthenticated ? (
          /* Profile & Cloud Anti-Repetition View */
          <div className="auth-body">
            {successMsg && (
              <div className="auth-msg-banner success">
                
                <span>{successMsg}</span>
              </div>
            )}
            {errorMsg && (
              <div className="auth-msg-banner error">
                <span className="auth-msg-icon">ℹ️</span>
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="profile-view">
              <div className="profile-card-top">
                <div className="profile-avatar-circle">
                  {user?.avatar ? (
                    <img src={user.avatar} alt="Avatar" className="profile-avatar-img" />
                  ) : (
                    (user?.name?.[0] || user?.email?.[0] || "U").toUpperCase()
                  )}
                </div>
                <div className="profile-meta-info">
                  <div className="profile-name-row">
                    <span className="profile-name">{user?.name || "Candidate"}</span>
                    <span className="profile-provider-badge">
                      {user?.authProvider === "google" ? "Google" : "Email"}
                    </span>
                  </div>
                  <span className="profile-email">{user?.email}</span>
                </div>
              </div>

              {/* Work Laptop Direct Login Banner */}
              <div className="work-laptop-card">
                <div className="work-laptop-header">
                  <div className="work-laptop-title-row">
                    
                    <strong>Work Laptop Direct Login</strong>
                    {user?.hasPassword ? (
                      <span className="work-status-badge active">Password Set</span>
                    ) : (
                      <span className="work-status-badge pending">Password Not Set</span>
                    )}
                  </div>
                  <p className="work-laptop-desc">
                    {user?.hasPassword
                      ? `You can sign in without Google on any work laptop using your Username ("${user?.name}") or Email ("${user?.email}") and your password.`
                      : "Cannot use Google sign-in on your work laptop? Set a username & password here so you can log in directly from any restricted machine."}
                  </p>
                </div>
                <button
                  type="button"
                  className="work-laptop-action-btn"
                  onClick={() => {
                    let linkedIn = user?.resumeLinkedIn || "";
                    let gitHub = user?.resumeGitHub || "";
                    let portfolio = user?.resumePortfolio || "";
                    let custom = user?.resumeCustomLinks ? [...user.resumeCustomLinks] : [];
                    let projects = user?.resumeProjectLinks ? [...user.resumeProjectLinks] : [];
                    const hasExplicit = linkedIn || gitHub || portfolio || user?.resumePhone || projects.length > 0 || user?.resumeExperience;
                    if (!hasExplicit && custom.length === 0 && user?.resumeLinks?.length > 0) {
                      user.resumeLinks.forEach((l) => {
                        const lowUrl = (l.url || "").toLowerCase();
                        const lowLbl = (l.label || "").toLowerCase();
                        if (lowUrl.includes("linkedin.com") && !linkedIn) linkedIn = l.url;
                        else if (lowUrl.includes("github.com") && !gitHub && !lowLbl.includes("portfolio")) gitHub = l.url;
                        else if ((lowLbl.includes("portfolio") || lowUrl.includes("github.io")) && !portfolio) portfolio = l.url;
                        else if (!lowLbl.includes("project") && !lowLbl.includes("studio") && !lowLbl.includes("simulator") && !lowUrl.includes("duckdns.org")) {
                          custom.push(l);
                        }
                      });
                    }
                    custom = custom.filter((l) => {
                      const lowLbl = (l.label || "").toLowerCase();
                      const lowUrl = (l.url || "").toLowerCase();
                      return !lowLbl.includes("project") && !lowLbl.includes("studio") && !lowLbl.includes("simulator") && !lowUrl.includes("duckdns.org");
                    });
                    setProfileForm({
                      name: user?.name || "",
                      avatar: user?.avatar || "",
                      resumePhone: user?.resumePhone || "",
                      resumeLinkedIn: linkedIn,
                      resumeGitHub: gitHub,
                      resumePortfolio: portfolio,
                      resumeCustomLinks: custom,
                      resumeProjectLinks: projects,
                      resumeTemplate: user?.resumeTemplate || "template-1",
                      resumeExperience: user?.resumeExperience || ""
                    });
                    setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
                    setErrorMsg("");
                    setSuccessMsg("");
                    setShowSettings(true);
                  }}
                >
                  {user?.hasPassword ? "️ Update Username & Password →" : "Set Username & Password for Work Login →"}
                </button>
              </div>

              {!showSettings ? (
                <button
                  type="button"
                  className="profile-settings-btn"
                  onClick={() => {
                    let linkedIn = user?.resumeLinkedIn || "";
                    let gitHub = user?.resumeGitHub || "";
                    let portfolio = user?.resumePortfolio || "";
                    let custom = user?.resumeCustomLinks ? [...user.resumeCustomLinks] : [];
                    let projects = user?.resumeProjectLinks ? [...user.resumeProjectLinks] : [];
                    const hasExplicit = linkedIn || gitHub || portfolio || user?.resumePhone || projects.length > 0 || user?.resumeExperience;
                    if (!hasExplicit && custom.length === 0 && user?.resumeLinks?.length > 0) {
                      user.resumeLinks.forEach((l) => {
                        const lowUrl = (l.url || "").toLowerCase();
                        const lowLbl = (l.label || "").toLowerCase();
                        if (lowUrl.includes("linkedin.com") && !linkedIn) linkedIn = l.url;
                        else if (lowUrl.includes("github.com") && !gitHub && !lowLbl.includes("portfolio")) gitHub = l.url;
                        else if ((lowLbl.includes("portfolio") || lowUrl.includes("github.io")) && !portfolio) portfolio = l.url;
                        else if (!lowLbl.includes("project") && !lowLbl.includes("studio") && !lowLbl.includes("simulator") && !lowUrl.includes("duckdns.org")) {
                          custom.push(l);
                        }
                      });
                    }
                    custom = custom.filter((l) => {
                      const lowLbl = (l.label || "").toLowerCase();
                      const lowUrl = (l.url || "").toLowerCase();
                      return !lowLbl.includes("project") && !lowLbl.includes("studio") && !lowLbl.includes("simulator") && !lowUrl.includes("duckdns.org");
                    });
                    setProfileForm({
                      name: user?.name || "",
                      avatar: user?.avatar || "",
                      resumePhone: user?.resumePhone || "",
                      resumeLinkedIn: linkedIn,
                      resumeGitHub: gitHub,
                      resumePortfolio: portfolio,
                      resumeCustomLinks: custom,
                      resumeProjectLinks: projects,
                      resumeTemplate: user?.resumeTemplate || "template-1",
                      resumeExperience: user?.resumeExperience || ""
                    });
                    setPasswordForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
                    setErrorMsg("");
                    setSuccessMsg("");
                    setShowSettings(true);
                  }}
                >
                  ️ Additional Account Settings
                </button>
              ) : (
                <section className="profile-settings-panel" aria-label="Account settings">
                  <div className="profile-settings-heading">
                    <h4>Account & Login Settings</h4>
                    <button
                      type="button"
                      className="profile-settings-back-btn"
                      onClick={() => {
                        setShowSettings(false);
                        setErrorMsg("");
                        setSuccessMsg("");
                      }}
                    >
                      Back to profile
                    </button>
                  </div>

                  <div className="work-laptop-instruction-box">
                    
                    <div>
                      <strong>Work Laptop & Direct Login Credentials</strong>
                      <p>
                        Set your <strong>Username</strong> and <strong>Password</strong> below so you can sign in directly on any device without Google OAuth.
                        You will be able to sign in using either your Username (<code>{profileForm.name || "username"}</code>) or your Email (<code>{user?.email}</code>).
                      </p>
                    </div>
                  </div>

                  <form className="profile-settings-form" onSubmit={handleProfileSubmit}>
                    <label className="settings-field">
                      <span>Username</span>
                      <input
                        className="auth-input"
                        type="text"
                        value={profileForm.name}
                        onChange={(e) => setProfileForm((prev) => ({ ...prev, name: e.target.value }))}
                        maxLength={60}
                        autoComplete="name"
                        required
                      />
                    </label>

                    <label className="settings-field">
                      <span>Email address <small>Read only</small></span>
                      <input
                        className="auth-input settings-readonly-email"
                        type="email"
                        value={user?.email || ""}
                        readOnly
                        aria-readonly="true"
                        title="Email address cannot be changed"
                      />
                    </label>

                    <label className="settings-field">
                      <span>Preferred Resume Template <small>(Max 2 Pages)</small></span>
                      <select
                        className="auth-input"
                        value={profileForm.resumeTemplate || "template-1"}
                        onChange={(e) => setProfileForm((prev) => ({ ...prev, resumeTemplate: e.target.value }))}
                        style={{ background: "#1e293b", color: "#f8fafc" }}
                      >
                        <option value="template-1">Template 1: Modern Tech (Royal blue, stack badges)</option>
                        <option value="template-2">Template 2: Clean Minimal (ATS classic, pipe dividers)</option>
                        <option value="template-3">Template 3: Compact Executive (Left navy accents, grid skills)</option>
                        <option value="template-4">Template 4: Software Architect (Systems focus, tag chips)</option>
                        <option value="template-5">Template 5: Nordic Slate (Centered name & header)</option>
                      </select>
                    </label>

                    <label className="settings-field">
                      <span>Resume phone number</span>
                      <input className="auth-input" type="tel" value={profileForm.resumePhone} maxLength={40} placeholder="+1 555 010 1234" onChange={(e) => setProfileForm((prev) => ({ ...prev, resumePhone: e.target.value }))} />
                    </label>

                    {/* Profile Links with prefilled LinkedIn, GitHub, Portfolio + Add Custom Link */}
                    <div className="settings-field">
                      <span>Profile & contact links <small>(Displayed in resume top header)</small></span>
                      
                      {/* Prefilled LinkedIn */}
                      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                        <span style={{ minWidth: 80, fontWeight: 600, fontSize: 12 }}>LinkedIn</span>
                        <input
                          className="auth-input"
                          type="url"
                          placeholder="https://www.linkedin.com/in/username"
                          value={profileForm.resumeLinkedIn || ""}
                          onChange={(e) => setProfileForm((prev) => ({ ...prev, resumeLinkedIn: e.target.value }))}
                        />
                      </div>

                      {/* Prefilled GitHub Profile */}
                      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                        <span style={{ minWidth: 80, fontWeight: 600, fontSize: 12 }}>GitHub</span>
                        <input
                          className="auth-input"
                          type="url"
                          placeholder="https://github.com/username"
                          value={profileForm.resumeGitHub || ""}
                          onChange={(e) => setProfileForm((prev) => ({ ...prev, resumeGitHub: e.target.value }))}
                        />
                      </div>

                      {/* Prefilled Portfolio */}
                      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                        <span style={{ minWidth: 80, fontWeight: 600, fontSize: 12 }}>Portfolio</span>
                        <input
                          className="auth-input"
                          type="url"
                          placeholder="https://yourportfolio.com"
                          value={profileForm.resumePortfolio || ""}
                          onChange={(e) => setProfileForm((prev) => ({ ...prev, resumePortfolio: e.target.value }))}
                        />
                      </div>

                      {/* Custom Additional Profile Links */}
                      {(profileForm.resumeCustomLinks || []).map((link, index) => (
                        <div key={index} style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                          <input
                            className="auth-input"
                            aria-label="Section or link title"
                            placeholder="Section/Link name (e.g. LeetCode, YouTube)…"
                            value={link.label}
                            onChange={(e) => setProfileForm((prev) => ({
                              ...prev,
                              resumeCustomLinks: prev.resumeCustomLinks.map((item, i) => i === index ? { ...item, label: e.target.value } : item)
                            }))}
                          />
                          <input
                            className="auth-input"
                            aria-label="Link URL"
                            type="url"
                            placeholder="https://…"
                            value={link.url}
                            onChange={(e) => setProfileForm((prev) => ({
                              ...prev,
                              resumeCustomLinks: prev.resumeCustomLinks.map((item, i) => i === index ? { ...item, url: e.target.value } : item)
                            }))}
                          />
                          <button
                            type="button"
                            className="profile-settings-back-btn"
                            onClick={() => setProfileForm((prev) => ({
                              ...prev,
                              resumeCustomLinks: prev.resumeCustomLinks.filter((_, i) => i !== index)
                            }))}
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="profile-settings-back-btn"
                        style={{ marginTop: 8 }}
                        onClick={() => setProfileForm((prev) => ({
                          ...prev,
                          resumeCustomLinks: [...(prev.resumeCustomLinks || []), { label: "", url: "" }]
                        }))}
                      >
                        + Add section / link
                      </button>
                    </div>

                    {/* GitHub Section with GitHub Link and Live Link per project */}
                    <div className="settings-field">
                      <span>GitHub & Project links <small>(GitHub link + Live link per project)</small></span>
                      <small style={{ display: "block", marginBottom: 6 }}>
                        These links will be attached directly to their corresponding projects in the Projects section.
                      </small>
                      {(profileForm.resumeProjectLinks || []).map((p, index) => (
                        <div key={index} style={{ background: "rgba(0,0,0,0.03)", padding: 8, borderRadius: 6, marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                          <input
                            className="auth-input"
                            placeholder="Project / Repository Name (e.g. InterviewPal, System Design)"
                            value={p.title}
                            onChange={(e) => setProfileForm((prev) => ({
                              ...prev,
                              resumeProjectLinks: prev.resumeProjectLinks.map((item, i) => i === index ? { ...item, title: e.target.value } : item)
                            }))}
                          />
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <input
                              className="auth-input"
                              type="url"
                              placeholder="GitHub Link (https://github.com/…)"
                              value={p.githubUrl}
                              onChange={(e) => setProfileForm((prev) => ({
                                ...prev,
                                resumeProjectLinks: prev.resumeProjectLinks.map((item, i) => i === index ? { ...item, githubUrl: e.target.value } : item)
                              }))}
                            />
                            <input
                              className="auth-input"
                              type="url"
                              placeholder="Live Link (https://…)"
                              value={p.liveUrl}
                              onChange={(e) => setProfileForm((prev) => ({
                                ...prev,
                                resumeProjectLinks: prev.resumeProjectLinks.map((item, i) => i === index ? { ...item, liveUrl: e.target.value } : item)
                              }))}
                            />
                            <button
                              type="button"
                              className="profile-settings-back-btn"
                              onClick={() => setProfileForm((prev) => ({
                                ...prev,
                                resumeProjectLinks: prev.resumeProjectLinks.filter((_, i) => i !== index)
                              }))}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="profile-settings-back-btn"
                        style={{ marginTop: 8 }}
                        onClick={() => setProfileForm((prev) => ({
                          ...prev,
                          resumeProjectLinks: [...(prev.resumeProjectLinks || []), { title: "", githubUrl: "", liveUrl: "" }]
                        }))}
                      >
                        + Add project (GitHub & Live link)
                      </button>
                    </div>

                    <div className="settings-field">
                      <span>Resume experience summary <small style={{ color: "#3b82f6", fontWeight: 600 }}>(Takes precedence over JD)</small></span>
                      <textarea
                        className="auth-input"
                        rows={3}
                        placeholder="e.g. 2+ years of experience as Senior Analyst in R&D and backend systems. Highlight my actual experience level and tenure instead of inflating based on the JD."
                        value={profileForm.resumeExperience || ""}
                        maxLength={3000}
                        onChange={(e) => setProfileForm((prev) => ({ ...prev, resumeExperience: e.target.value }))}
                        style={{ resize: "vertical", minHeight: "75px", fontFamily: "inherit", fontSize: "13px" }}
                      />
                      <small>Saved to your account. Your stated experience strictly takes precedence over what is requested in the JD.</small>
                    </div>

                    <div className="settings-field">
                      <span>Profile photo</span>
                      <div className="settings-photo-row">
                        <div className="profile-avatar-circle settings-avatar-preview">
                          {profileForm.avatar ? (
                            <img src={profileForm.avatar} alt="Profile preview" className="profile-avatar-img" />
                          ) : (
                            (profileForm.name?.[0] || user?.email?.[0] || "U").toUpperCase()
                          )}
                        </div>
                        <div className="settings-photo-actions">
                          <label className="settings-file-label">
                            Choose image
                            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleAvatarFile} />
                          </label>
                          {profileForm.avatar && (
                            <button
                              type="button"
                              className="profile-settings-back-btn"
                              onClick={() => setProfileForm((prev) => ({ ...prev, avatar: "" }))}
                            >
                              Remove photo
                            </button>
                          )}
                          <small>PNG, JPEG, or WebP · up to 1 MB</small>
                        </div>
                      </div>
                    </div>

                    <button type="submit" className="auth-submit-btn" disabled={loading || !profileForm.name.trim()}>
                      {loading ? "Saving…" : "Save profile"}
                    </button>
                  </form>

                  <form className="profile-settings-form settings-password-form" onSubmit={handlePasswordSubmit}>
                    <div className="settings-section-title">
                      <h4>{user?.hasPassword ? "Change password" : "Add a password"}</h4>
                      <p>
                        {user?.hasPassword
                          ? "Enter your current password before choosing a new one."
                          : "Add a password so you can sign in without Google on your work laptop."}
                      </p>
                    </div>
                    {user?.hasPassword && (
                      <label className="settings-field">
                        <span>Current password</span>
                        <input
                          className="auth-input"
                          type="password"
                          value={passwordForm.currentPassword}
                          onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                          autoComplete="current-password"
                          required
                        />
                      </label>
                    )}
                    <label className="settings-field">
                      <span>New password</span>
                      <input
                        className="auth-input"
                        type="password"
                        value={passwordForm.newPassword}
                        onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={72}
                        required
                      />
                    </label>
                    <label className="settings-field">
                      <span>Confirm new password</span>
                      <input
                        className="auth-input"
                        type="password"
                        value={passwordForm.confirmPassword}
                        onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={72}
                        required
                      />
                    </label>
                    <button type="submit" className="auth-submit-btn" disabled={loading}>
                      {loading ? "Saving…" : user?.hasPassword ? "Update password" : "Add password"}
                    </button>
                  </form>
                </section>
              )}

              {/* Cloud Anti-Repetition Status Box */}
              <div className="cloud-memory-status-box">
                <div className="cloud-memory-header">
                  <div className="cloud-memory-title-row">
                    
                    <h4 className="cloud-memory-title">Cloud Anti-Repetition Memory</h4>
                  </div>
                  <span className="cloud-memory-badge">Active</span>
                </div>

                <p className="cloud-memory-desc">
                  Completed interview questions and questions imported from PDFs are saved to your cloud archive and excluded from future interviews.
                </p>

                <div className="cloud-memory-stats">
                  <span className="stats-number">{doneQuestionsCount}</span>
                  <span className="stats-label">
                    questions remembered in cloud (excluded from future quizzes)
                  </span>
                </div>

                <div className="cloud-actions-row">
                  {doneQuestionsCount > 0 && (
                    <>
                      <button
                        type="button"
                        className="cloud-action-btn cloud-view-btn"
                        onClick={handleToggleViewQuestions}
                        disabled={fetchingQuestions}
                      >
                        {fetchingQuestions
                          ? "Loading..."
                          : showQuestionsList
                          ? "Hide Questions"
                          : `Inspect Questions (${doneQuestionsCount})`}
                      </button>

                      <button
                        type="button"
                        className="cloud-action-btn cloud-clear-btn"
                        onClick={handleClearHistory}
                      >
                        Clear Memory
                      </button>
                    </>
                  )}
                </div>

                {showQuestionsList && rememberedQuestions.length > 0 && (
                  <div className="remembered-questions-scroll">
                    {rememberedQuestions.map((q, idx) => (
                      <div key={idx} className="remembered-q-item">
                        {idx + 1}. {q}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="profile-logout-btn"
                onClick={() => {
                  logout();
                  onClose();
                }}
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          /* Sign In / Sign Up / OTP View */
          <>
            {tab !== "otp" && (
              <div className="auth-tabs">
                <button
                  type="button"
                  className={`auth-tab-btn ${tab === "signin" ? "active" : ""}`}
                  onClick={() => {
                    setTab("signin");
                    setErrorMsg("");
                    setSuccessMsg("");
                  }}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className={`auth-tab-btn ${tab === "signup" ? "active" : ""}`}
                  onClick={() => {
                    setTab("signup");
                    setErrorMsg("");
                    setSuccessMsg("");
                  }}
                >
                  Create Account
                </button>
              </div>
            )}

            <div className="auth-body">
              {errorMsg && (
                <div className="auth-msg-banner error">
                  <span className="auth-msg-icon">ℹ️</span>
                  <span>{errorMsg}</span>
                </div>
              )}
              {successMsg && (
                <div className="auth-msg-banner success">
                  
                  <span>{successMsg}</span>
                </div>
              )}

              {tab === "otp" ? (
                /* Step 2: 1-Time OTP Screen */
                <form onSubmit={handleVerifyOTP} className="otp-view-box">
                  <div className="otp-icon-bubble">️</div>
                  <div className="otp-instructions">
                    <h4>Check Your Inbox</h4>
                    <p>
                      We sent a 6-digit verification code to:
                      <br />
                      <span className="otp-target-email">{formData.email}</span>
                    </p>
                  </div>

                  <input
                    type="text"
                    name="otpCode"
                    className="auth-input otp-input-code"
                    placeholder="••••••"
                    maxLength={6}
                    value={formData.otpCode}
                    onChange={handleInputChange}
                    autoFocus
                    required
                  />

                  <button
                    type="submit"
                    className="auth-submit-btn"
                    style={{ width: "100%" }}
                    disabled={loading || formData.otpCode.length !== 6}
                  >
                    {loading ? "Verifying..." : "Verify Code & Start Practicing"}
                  </button>

                  <div className="otp-resend-row">
                    <button
                      type="button"
                      className="otp-resend-btn"
                      onClick={() => setTab("signup")}
                    >
                      ← Change Email
                    </button>

                    <button
                      type="button"
                      className="otp-resend-btn"
                      onClick={handleResendOTP}
                      disabled={resendCooldown > 0 || loading}
                    >
                      {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend Code"}
                    </button>
                  </div>
                </form>
              ) : tab === "signin" ? (
                /* Sign In Form */
                <>
                  <p className="auth-intro-text">
                    Sign in to access your cloud profile, automatically prevent question repetition, and track mock interview history.
                  </p>

                  {/* Google OAuth Button */}
                  <div className="google-auth-section">
                    <div ref={googleBtnRef} className="google-btn-container"></div>
                    {!googleClientId && (
                      <button
                        type="button"
                        className="google-fallback-btn"
                        onClick={() => {
                          const id = window.prompt(
                            "Enter Google OAuth Client ID to test (or set VITE_GOOGLE_CLIENT_ID in your .env):",
                            ""
                          );
                          if (id) {
                            const trimmed = id.trim();
                            setGoogleClientId(trimmed);
                          }
                        }}
                      >
                        <svg className="google-icon-svg" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                        Sign in with Google
                      </button>
                    )}
                  </div>

                  <div className="auth-divider">
                    <span>OR SIGN IN WITH EMAIL OR USERNAME</span>
                  </div>

                  <form onSubmit={handleLoginSubmit} className="auth-form">
                    <div className="auth-input-group">
                      <label>Email Address or Username</label>
                      <div className="auth-input-wrapper">
                        
                        <input
                          type="text"
                          name="email"
                          className="auth-input"
                          placeholder="you@domain.com or username"
                          value={formData.email}
                          onChange={handleInputChange}
                          required
                        />
                      </div>
                    </div>

                    <div className="auth-input-group">
                      <label>Password</label>
                      <div className="auth-input-wrapper">
                        <span className="auth-input-icon"></span>
                        <input
                          type="password"
                          name="password"
                          className="auth-input"
                          placeholder="••••••••"
                          value={formData.password}
                          onChange={handleInputChange}
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="auth-submit-btn"
                      disabled={loading || !formData.email || !formData.password}
                    >
                      {loading ? "Signing in..." : "Sign In to Account"}
                    </button>
                  </form>
                </>
              ) : (
                /* Sign Up Form */
                <>
                  <p className="auth-intro-text">
                    Create a free account to activate automated cloud question memory and practice without question repetition.
                  </p>

                  {/* Google OAuth Button */}
                  <div className="google-auth-section">
                    <div ref={googleBtnRef} className="google-btn-container"></div>
                    {!googleClientId && (
                      <button
                        type="button"
                        className="google-fallback-btn"
                        onClick={() => {
                          const id = window.prompt(
                            "Enter Google OAuth Client ID to test (or set VITE_GOOGLE_CLIENT_ID in your .env):",
                            ""
                          );
                          if (id) {
                            const trimmed = id.trim();
                            setGoogleClientId(trimmed);
                          }
                        }}
                      >
                        <svg className="google-icon-svg" viewBox="0 0 24 24">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                        Sign up with Google
                      </button>
                    )}
                  </div>

                  <div className="auth-divider">
                    <span>OR SIGN UP WITH EMAIL & OTP</span>
                  </div>

                  <form onSubmit={handleSignupSubmit} className="auth-form">
                    <div className="auth-input-group">
                      <label>Your Full Name</label>
                      <div className="auth-input-wrapper">
                        
                        <input
                          type="text"
                          name="name"
                          className="auth-input"
                          placeholder="Candidate Name"
                          value={formData.name}
                          onChange={handleInputChange}
                          required
                        />
                      </div>
                    </div>

                    <div className="auth-input-group">
                      <label>Email Address</label>
                      <div className="auth-input-wrapper">
                        <span className="auth-input-icon">️</span>
                        <input
                          type="email"
                          name="email"
                          className="auth-input"
                          placeholder="you@domain.com"
                          value={formData.email}
                          onChange={handleInputChange}
                          required
                        />
                      </div>
                    </div>

                    <div className="auth-input-group">
                      <label>Password (min. 6 characters)</label>
                      <div className="auth-input-wrapper">
                        <span className="auth-input-icon"></span>
                        <input
                          type="password"
                          name="password"
                          className="auth-input"
                          placeholder="Create strong password"
                          value={formData.password}
                          onChange={handleInputChange}
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="auth-submit-btn"
                      disabled={loading || !formData.email || !formData.password || !formData.name}
                    >
                      {loading ? "Sending verification code..." : "Continue with 1-Time OTP →"}
                    </button>
                  </form>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AuthModal;
