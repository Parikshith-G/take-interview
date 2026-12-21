import { useEffect } from "react";
import "./BackendWarmupModal.css";

const BackendWarmupModal = ({ status, elapsedSeconds, onProceed, onRetry }) => {
  const isReady = status === "ready_unconfirmed";
  const shouldShow =
    (status === "warming" && elapsedSeconds >= 2) || isReady;

  // Automatically dismiss the modal 1.8s after becoming ready so mobile users aren't blocked
  useEffect(() => {
    if (shouldShow && isReady) {
      const timer = setTimeout(() => {
        onProceed();
      }, 1800);
      return () => clearTimeout(timer);
    }
  }, [shouldShow, isReady, onProceed]);

  if (!shouldShow) {
    return null;
  }

  return (
    <div
      className="warmup-overlay fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget && isReady) {
          onProceed();
        }
      }}
    >
      <div className="warmup-card" role="dialog" aria-modal="true">
        {/* Dismiss Button available when ready or to bypass */}
        {isReady && (
          <button
            type="button"
            className="warmup-close-btn"
            onClick={onProceed}
            title="Dismiss"
            aria-label="Dismiss"
          >
            ×
          </button>
        )}

        {!isReady ? (
          <>
            <div className="warmup-icon-wrapper">
              <div className="warmup-pulse-ring"></div>
              <div className="warmup-spinner"></div>
            </div>

            <div className="warmup-header">
              <span className="warmup-badge">Server Spin-Up</span>
              <h2>Waking Up Server...</h2>
              <p className="warmup-subtitle">
                Render free tier servers spin down after periods of inactivity.
                Usually takes <strong>20–40 seconds</strong> to wake up on first visit.
              </p>
            </div>

            <div className="warmup-status-box">
              <div className="status-indicator">
                <span className="dot pulse"></span>
                <span>Connecting to backend...</span>
              </div>
              <span className="warmup-timer">{elapsedSeconds}s</span>
            </div>

            <p className="warmup-note">
              <span className="material-symbols-outlined" style={{ fontSize: "14px", verticalAlign: "middle", marginRight: 4 }}>lock</span>
              Inputs will be enabled as soon as the server confirms it is live.
            </p>

            {/* Render to DuckDNS Fast VPS Callout with Corporate Warning */}
            {typeof window !== "undefined" && !window.location.hostname.includes("duckdns.org") && (
              <div
                style={{
                  margin: "12px 0",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  backgroundColor: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.3)",
                  textAlign: "left",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "4px" }}>
                  <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#fbbf24", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: "15px" }}>bolt</span>
                    <span>Fast VPS Available (Zero Cold Starts)</span>
                  </span>
                  <a
                    href="https://interview-pal.duckdns.org"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      background: "#f59e0b",
                      color: "#0f172a",
                      padding: "3px 8px",
                      borderRadius: "6px",
                      fontWeight: 700,
                      textDecoration: "none",
                      fontSize: "0.72rem",
                      boxShadow: "0 2px 6px rgba(245, 158, 11, 0.3)",
                    }}
                  >
                    <span>Go to DuckDNS</span>
                    <span className="material-symbols-outlined" style={{ fontSize: "12px" }}>open_in_new</span>
                  </a>
                </div>
                <p style={{ margin: 0, color: "#cbd5e1", fontSize: "0.7rem", lineHeight: 1.4 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: "14px", verticalAlign: "middle", marginRight: 4, color: "#fbbf24" }}>warning</span>
                  <strong>Corporate Network Notice:</strong> DuckDNS runs on a high-speed Always-On VPS without cold starts. However, DuckDNS domains may be blocked by corporate firewalls/VPNs. If you are on a corporate network, please stay here on Render.
                </p>
              </div>
            )}

            {elapsedSeconds > 60 && (
              <div className="warmup-retry-box">
                <p>Taking longer than expected?</p>
                <button
                  type="button"
                  className="warmup-retry-btn"
                  onClick={onRetry}
                >
                  Retry Connection Ping
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="warmup-icon-wrapper ready">
              <div className="ready-icon-circle">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
            </div>

            <div className="warmup-header">
              <span className="warmup-badge live">Server Online</span>
              <h2>Backend is Live</h2>
              <p className="warmup-subtitle">
                Connection established. You can now practice mock interviews,
                evaluate answers, and track your progress.
              </p>
            </div>

            <div className="warmup-actions">
              <button
                type="button"
                className="warmup-proceed-btn"
                onClick={onProceed}
              >
                Start Practicing
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="arrow-icon"
                >
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default BackendWarmupModal;
