import React, { useState } from "react";
import { createPortal } from "react-dom";

const APPS = [
  { id: "interview-pal", name: "InterviewPal" },
  { id: "system-design", name: "System Design Simulator" },
  { id: "rca-simulator", name: "RCA Incident Studio" },
  { id: "api-design", name: "API Design Studio" },
];

const CATEGORIES = [
  "New Feature",
  "Enhancement",
  "Bug / Incident Fix",
  "UI / UX Improvement",
  "Performance & Scalability",
];

export const FeatureRequestModalV2 = ({
  isOpen,
  onClose,
  currentApp = "interview-pal",
}) => {
  const defaultAppName =
    APPS.find((a) => a.id === currentApp)?.name || "InterviewPal";

  const [selectedApp, setSelectedApp] = useState(defaultAppName);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("New Feature");
  const [description, setDescription] = useState("");
  const [requesterName, setRequesterName] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState(null);
  const [otpSuccessMsg, setOtpSuccessMsg] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [createdTicket, setCreatedTicket] = useState(null);

  if (!isOpen) return null;
  if (typeof document === "undefined") return null;

  const getDynamicApiBase = () => {
    if (typeof window !== "undefined") {
      if (window.location.hostname.includes("onrender.com")) {
        return "https://interview-pal-api.onrender.com";
      }
      if (window.location.hostname.includes("duckdns.org")) {
        return "https://interview-pal-backend.duckdns.org";
      }
    }
    return "https://interview-pal-api.onrender.com";
  };

  const handleSendOtp = async () => {
    setOtpError(null);
    setOtpSuccessMsg(null);

    const cleanEmail = requesterEmail.trim();
    if (!cleanEmail || !cleanEmail.includes("@") || !cleanEmail.includes(".")) {
      setOtpError("Please enter a valid email address first.");
      return;
    }

    setSendingOtp(true);
    const rawApiBase = getDynamicApiBase();

    try {
      const res = await fetch(`${rawApiBase}/api/feature-request/otp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          name: requesterName.trim() || "Innovator",
          app: selectedApp,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to send verification code.");
      }

      setOtpSent(true);
      setOtpSuccessMsg(`Verification code sent to ${cleanEmail}. Please check your inbox and Spam / Junk folder.`);
    } catch (err) {
      setOtpError(err.message || "Failed to send verification code.");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setOtpError(null);
    setOtpSuccessMsg(null);

    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      setOtpError("Please enter the 6-digit verification code.");
      return;
    }

    setVerifyingOtp(true);
    const rawApiBase = getDynamicApiBase();

    try {
      const res = await fetch(`${rawApiBase}/api/feature-request/otp/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: requesterEmail.trim(),
          otp: cleanOtp,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Invalid verification code.");
      }

      setOtpVerified(true);
      setOtpSuccessMsg("Email verified successfully!");
    } catch (err) {
      setOtpError(err.message || "Verification failed. Check the code.");
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      setError("Please fill in both the feature title and requirements.");
      return;
    }

    if (!requesterEmail.trim()) {
      setError("Please provide your email address.");
      return;
    }

    if (!otpVerified) {
      setError("Please verify your email with the 6-digit code before submitting.");
      return;
    }

    setLoading(true);
    setError(null);

    const rawApiBase = getDynamicApiBase();

    try {
      const res = await fetch(`${rawApiBase}/api/feature-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          app: selectedApp,
          category,
          requesterName: requesterName.trim(),
          requesterEmail: requesterEmail.trim(),
          otp: otp.trim(),
          project: "interview-pal",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.details || `Server returned HTTP ${res.status}`);
      }

      setCreatedTicket({
        key: data.key,
        id: data.id,
        status: data.status || "Submitted",
        title: title.trim(),
      });
    } catch (err) {
      setError(err.message || "Failed to submit feature request.");
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setTitle("");
    setDescription("");
    setRequesterName("");
    setRequesterEmail("");
    setOtp("");
    setOtpSent(false);
    setOtpVerified(false);
    setOtpError(null);
    setOtpSuccessMsg(null);
    setCreatedTicket(null);
    setError(null);
  };

  return createPortal(
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: "100vw",
        height: "100vh",
        zIndex: 99999999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflowY: "auto",
        padding: "24px 16px",
        backgroundColor: "rgba(0, 0, 0, 0.75)",
        backdropFilter: "blur(4px)",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          margin: "auto",
          maxHeight: "calc(100vh - 48px)",
          display: "flex",
          flexDirection: "column",
          overflowY: "auto",
          width: "100%",
          maxWidth: "600px",
          zIndex: 100000000,
          backgroundColor: "#0f172a",
          border: "1px solid rgba(245, 158, 11, 0.35)",
          borderRadius: 16,
          boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 30px rgba(245, 158, 11, 0.15)",
          color: "#f8fafc",
          fontFamily: "system-ui, -apple-system, sans-serif",
          padding: 24,
          boxSizing: "border-box",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="material-symbols-outlined" style={{ fontSize: "20px", color: "#fbbf24" }}>lightbulb</span>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#f8fafc" }}>
                Feature Request Portal
              </h2>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  background: "linear-gradient(135deg, rgba(245, 158, 11, 0.3), rgba(234, 88, 12, 0.3))",
                  color: "#fbbf24",
                  border: "1px solid rgba(245, 158, 11, 0.5)",
                  padding: "2px 7px",
                  borderRadius: 6,
                }}
              >
                Engineering Direct
              </span>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 13, color: "#94a3b8", lineHeight: 1.4 }}>
              Submit a feature idea or enhancement directly to our development engineering pipeline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "rgba(255, 255, 255, 0.06)",
              border: "none",
              borderRadius: 8,
              color: "#94a3b8",
              cursor: "pointer",
              fontSize: 16,
              width: 30,
              height: 30,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <span className="material-symbols-outlined" style={{ fontSize: "18px" }}>close</span>
          </button>
        </div>

        {/* Success View */}
        {createdTicket ? (
          <div style={{ textAlign: "center", padding: "20px 0" }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: "50%",
                background: "rgba(34, 197, 94, 0.15)",
                border: "2px solid #22c55e",
                color: "#22c55e",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: "32px", color: "#22c55e" }}>check_circle</span>
            </div>
            <h3 style={{ margin: "0 0 8px", fontSize: 18, color: "#f8fafc" }}>Feature Request Submitted!</h3>
            <p style={{ margin: "0 0 16px", fontSize: 14, color: "#94a3b8" }}>
              Your feature specification has been successfully delivered and registered with engineering.
            </p>

            <div
              style={{
                backgroundColor: "#1e293b",
                border: "1px solid #334155",
                borderRadius: 12,
                padding: 16,
                marginBottom: 20,
                textAlign: "left",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: 13, color: "#94a3b8" }}>Feature Reference:</span>
                <span style={{ fontSize: 14, fontWeight: 700, color: "#38bdf8" }}>#{createdTicket.key}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: 13, color: "#94a3b8" }}>Status:</span>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    backgroundColor: "rgba(34, 197, 94, 0.2)",
                    color: "#4ade80",
                    border: "1px solid rgba(34, 197, 94, 0.4)",
                    padding: "2px 8px",
                    borderRadius: 6,
                  }}
                >
                  Under Engineering Review
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: 13, color: "#94a3b8" }}>Target Service:</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: "#e2e8f0" }}>{selectedApp}</span>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
              <button
                type="button"
                onClick={resetForm}
                style={{
                  padding: "10px 20px",
                  borderRadius: 8,
                  backgroundColor: "#f59e0b",
                  border: "none",
                  color: "#0f172a",
                  cursor: "pointer",
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                Submit Another Request
              </button>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: "10px 16px",
                  borderRadius: 8,
                  backgroundColor: "rgba(255, 255, 255, 0.08)",
                  border: "1px solid #334155",
                  color: "#e2e8f0",
                  cursor: "pointer",
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          /* Form View */
          <form onSubmit={handleSubmit}>
            {error && (
              <div
                style={{
                  backgroundColor: "rgba(239, 68, 68, 0.15)",
                  border: "1px solid rgba(239, 68, 68, 0.4)",
                  color: "#fca5a5",
                  borderRadius: 8,
                  padding: "10px 14px",
                  fontSize: 13,
                  marginBottom: 16,
                }}
              >
                {error}
              </div>
            )}

            {/* Target Application & Category */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#cbd5e1", marginBottom: 6 }}>
                  Target Application
                </label>
                <select
                  value={selectedApp}
                  onChange={(e) => setSelectedApp(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: 8,
                    backgroundColor: "#1e293b",
                    border: "1px solid #334155",
                    color: "#f8fafc",
                    fontSize: 13,
                    outline: "none",
                  }}
                >
                  {APPS.map((app) => (
                    <option key={app.id} value={app.name}>
                      {app.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#cbd5e1", marginBottom: 6 }}>
                  Request Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    borderRadius: 8,
                    backgroundColor: "#1e293b",
                    border: "1px solid #334155",
                    color: "#f8fafc",
                    fontSize: 13,
                    outline: "none",
                  }}
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Feature Title */}
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#cbd5e1", marginBottom: 6 }}>
                Feature Title <span style={{ color: "#f87171" }}>*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Add System Design interview mock mode"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 8,
                  backgroundColor: "#1e293b",
                  border: "1px solid #334155",
                  color: "#f8fafc",
                  fontSize: 13,
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Feature Requirements */}
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#cbd5e1", marginBottom: 6 }}>
                Requirements & Description <span style={{ color: "#f87171" }}>*</span>
              </label>
              <textarea
                placeholder="Explain the functional requirements, expected questions/evaluations, or user experience..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                rows={3}
                style={{
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 8,
                  backgroundColor: "#1e293b",
                  border: "1px solid #334155",
                  color: "#f8fafc",
                  fontSize: 13,
                  outline: "none",
                  resize: "vertical",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Requester Info */}
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#cbd5e1", marginBottom: 6 }}>
                Your Name (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Parikshith"
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: 8,
                  backgroundColor: "#1e293b",
                  border: "1px solid #334155",
                  color: "#f8fafc",
                  fontSize: 13,
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            </div>

            {/* Email & OTP Verification Flow */}
            <div
              style={{
                backgroundColor: "#1e293b",
                border: otpVerified ? "1px solid #22c55e" : "1px solid #334155",
                borderRadius: 10,
                padding: 14,
                marginBottom: 16,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "#cbd5e1" }}>
                  Verified Email Address <span style={{ color: "#f87171" }}>*</span>
                </label>
                {otpVerified && (
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#22c55e", display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>check_circle</span>
                    <span>Email Verified</span>
                  </span>
                )}
              </div>

              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input
                  type="email"
                  placeholder="e.g. dev@example.com"
                  value={requesterEmail}
                  disabled={otpVerified}
                  onChange={(e) => {
                    setRequesterEmail(e.target.value);
                    if (otpVerified) {
                      setOtpVerified(false);
                      setOtpSent(false);
                    }
                  }}
                  required
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: 8,
                    backgroundColor: otpVerified ? "rgba(34, 197, 94, 0.08)" : "#0f172a",
                    border: otpVerified ? "1px solid rgba(34, 197, 94, 0.4)" : "1px solid #334155",
                    color: "#f8fafc",
                    fontSize: 13,
                    outline: "none",
                    boxSizing: "border-box",
                  }}
                />
                {!otpVerified && (
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={sendingOtp || !requesterEmail.trim()}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 8,
                      backgroundColor: "rgba(56, 189, 248, 0.15)",
                      border: "1px solid rgba(56, 189, 248, 0.4)",
                      color: "#38bdf8",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: sendingOtp || !requesterEmail.trim() ? "not-allowed" : "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {sendingOtp ? "Sending..." : otpSent ? "Resend OTP" : "Send OTP"}
                  </button>
                )}
              </div>

              {/* OTP Input & Verification Step */}
              {otpSent && !otpVerified && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #334155" }}>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#94a3b8", marginBottom: 6 }}>
                    Enter 6-Digit Verification Code
                  </label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="123456"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                      style={{
                        width: 140,
                        padding: "8px 12px",
                        letterSpacing: 4,
                        textAlign: "center",
                        fontWeight: 700,
                        borderRadius: 8,
                        backgroundColor: "#0f172a",
                        border: "1px solid #0284c7",
                        color: "#38bdf8",
                        fontSize: 16,
                        outline: "none",
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleVerifyOtp}
                      disabled={verifyingOtp || otp.trim().length !== 6}
                      style={{
                        padding: "8px 16px",
                        borderRadius: 8,
                        backgroundColor: "#0284c7",
                        border: "none",
                        color: "#ffffff",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: verifyingOtp || otp.trim().length !== 6 ? "not-allowed" : "pointer",
                      }}
                    >
                      {verifyingOtp ? "Verifying..." : "Verify Code"}
                    </button>
                  </div>
                  <div style={{ marginTop: 6, fontSize: 11, color: "#94a3b8", display: "flex", alignItems: "center", gap: 4 }}>
                    <span className="material-symbols-outlined" style={{ fontSize: "14px", color: "#38bdf8" }}>mail</span>
                    <span>Didn't receive the email? Please check your <strong>Spam / Junk</strong> folder.</span>
                  </div>
                </div>
              )}

              {otpSuccessMsg && (
                <div style={{ marginTop: 8, fontSize: 12, color: "#4ade80", display: "flex", alignItems: "center", gap: 4 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: "15px" }}>check_circle</span>
                  <span>{otpSuccessMsg}</span>
                </div>
              )}
              {otpError && (
                <div style={{ marginTop: 8, fontSize: 12, color: "#f87171", display: "flex", alignItems: "center", gap: 4 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: "15px" }}>error</span>
                  <span>{otpError}</span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: "9px 16px",
                  borderRadius: 8,
                  backgroundColor: "transparent",
                  border: "1px solid #334155",
                  color: "#cbd5e1",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !otpVerified}
                style={{
                  padding: "9px 20px",
                  borderRadius: 8,
                  backgroundColor: !otpVerified ? "#475569" : loading ? "#d97706" : "#f59e0b",
                  border: "none",
                  color: !otpVerified ? "#94a3b8" : "#0f172a",
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: loading || !otpVerified ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  boxShadow: otpVerified ? "0 2px 8px rgba(245, 158, 11, 0.4)" : "none",
                }}
              >
                {loading ? (
                  "Submitting Request..."
                ) : (
                  <>
                    <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>send</span>
                    <span>Submit Feature Request</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};

export default FeatureRequestModalV2;
