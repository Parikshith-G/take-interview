import { useState, useEffect, useRef } from "react";
import "./SisterProjectsNav.css";
import { wakeUpBackend } from "../../services/suiteWakeup";
import FeatureRequestModalV2 from "./FeatureRequestModalV2";

export const SISTER_APPS = [
  {
    id: "system-design",
    name: "System Design Studio",
    shortName: "System Design",
    tagline: "Architecture Canvas & Simulation",
    description:
      "Interactive architecture canvas & discrete-event simulation to model, benchmark, and test distributed systems under load.",
    devPort: 5175,
    prodUrl: "https://system-design.duckdns.org",
    duckdnsUrl: "https://system-design.duckdns.org",
    renderUrl: "https://systems-designs.onrender.com",
    envKey: "VITE_SYSTEM_DESIGN_URL",
    badge: "Architecture & Simulation",
    accent: "#355d87",
    accentBg: "rgba(53, 93, 135, 0.11)",
    accentBorder: "rgba(53, 93, 135, 0.28)",
  },
  {
    id: "api-design",
    name: "API Design Studio",
    shortName: "API Studio",
    tagline: "Contracts, Protocols & Schemas",
    description:
      "Visual contract & protocol modeling for REST, gRPC/Protobuf, and GraphQL with idempotency and breaking-change detection.",
    devPort: 5176,
    prodUrl: "https://api-design-studio.duckdns.org",
    duckdnsUrl: "https://api-design-studio.duckdns.org",
    renderUrl: "https://api-design-studio.onrender.com",
    envKey: "VITE_API_DESIGN_URL",
    badge: "API Contracts & Protocols",
    accent: "#7a5b7c",
    accentBg: "rgba(122, 91, 124, 0.11)",
    accentBorder: "rgba(122, 91, 124, 0.28)",
  },
  {
    id: "rca-simulator",
    name: "RCA Incident Studio",
    shortName: "RCA Simulator",
    tagline: "Production Outage Triage & SRE Simulation",
    description:
      "Interactive SRE incident triage simulator to troubleshoot production outages, analyze telemetry waterfalls, and author post-mortems.",
    devPort: 5173,
    prodUrl: "https://rca-analysis-studio.duckdns.org",
    duckdnsUrl: "https://rca-analysis-studio.duckdns.org",
    renderUrl: "https://rca-analysis-studio.onrender.com",
    envKey: "VITE_RCA_SIMULATOR_URL",
    badge: "SRE Incident Triage",
    accent: "#b44a3a",
    accentBg: "rgba(180, 74, 58, 0.11)",
    accentBorder: "rgba(180, 74, 58, 0.28)",
  },
  {
    id: "interview-pal",
    name: "InterviewPal",
    shortName: "InterviewPal",
    tagline: "AI Mock Interviews & ATS Resume Drills",
    description:
      "AI-powered interactive technical mock interviews with speech recognition, difficulty breakdowns, and ATS resume scoring.",
    devPort: 5174,
    prodUrl: "https://interview-pal.duckdns.org",
    duckdnsUrl: "https://interview-pal.duckdns.org",
    renderUrl: "https://interview-pal.onrender.com",
    envKey: "VITE_INTERVIEW_PAL_URL",
    badge: "AI Mock Interviews & ATS",
    accent: "#2f6f52",
    accentBg: "rgba(47, 111, 82, 0.11)",
    accentBorder: "rgba(47, 111, 82, 0.28)",
  },
];

export function getAppUrl(app, targetEnv = "auto") {
  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1");

  if (targetEnv === "dev" || (targetEnv === "auto" && isLocal)) {
    return `http://localhost:${app.devPort}`;
  }

  if (targetEnv === "duckdns") {
    return app.duckdnsUrl;
  }

  if (targetEnv === "render") {
    return app.renderUrl;
  }

  // targetEnv === "auto":
  const isDuckDns =
    typeof window !== "undefined" &&
    window.location.hostname.includes("duckdns.org");

  const isRender =
    typeof window !== "undefined" &&
    window.location.hostname.includes("onrender.com");

  if (isDuckDns) {
    return app.duckdnsUrl;
  }

  if (isRender) {
    return app.renderUrl;
  }

  return app.renderUrl;
}

function AppIcon({ id, color }) {
  if (id === "system-design") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polygon points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 17 12 22 22 17" />
        <polyline points="2 12 12 17 22 12" />
      </svg>
    );
  }
  if (id === "api-design") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </svg>
    );
  }
  if (id === "rca-simulator") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    );
  }
  // interview-pal
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
    </svg>
  );
}

export default function SisterProjectsNav({ currentApp = "interview-pal" }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isFeatureModalOpen, setIsFeatureModalOpen] = useState(false);
  const isLocalHost =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1");
  const isRenderHost =
    typeof window !== "undefined" &&
    window.location.hostname.includes("onrender.com");
  const isDuckDnsHost =
    typeof window !== "undefined" &&
    window.location.hostname.includes("duckdns.org");

  const [selectedEnv, setSelectedEnv] = useState(
    isLocalHost ? "dev" : isDuckDnsHost ? "duckdns" : "render"
  );
  const menuRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(e) {
      if (e.key === "Escape") setIsOpen(false);
    }

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="sister-nav-container" ref={menuRef}>
      {/* "Visit other website" Dropdown Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`sister-launcher-btn ${isOpen ? "is-open" : ""}`}
        aria-expanded={isOpen}
        aria-label="Visit other website dropdown"
        title="Visit other website — explore sister projects"
      >
        <span className="material-symbols-outlined" style={{ fontSize: "16px", verticalAlign: "middle" }}>language</span>
        <span>Visit other website</span>
        <span
          className="material-symbols-outlined"
          style={{
            fontSize: "16px",
            transform: isOpen ? "rotate(180deg)" : "none",
            transition: "transform 0.15s ease",
          }}
        >
          expand_more
        </span>
      </button>

      {/* Feature Request Button */}
      <button
        type="button"
        onClick={() => setIsFeatureModalOpen(true)}
        className="sister-v2-feature-btn"
        title="Request a feature for the suite"
      >
        <span className="material-symbols-outlined" style={{ fontSize: "16px", verticalAlign: "middle" }}>lightbulb</span>
        <span>Request Feature</span>
      </button>

      {/* Dropdown Menu Modal/Popover */}
      {isOpen && (
        <div className="sister-popover-menu">
          {/* Header */}
          <div className="sister-popover-header">
            <div>
              <div className="sister-popover-title">Visit Other Website</div>
              <div className="sister-popover-subtitle">
                Integrated engineering & interview preparation suite
              </div>
            </div>

            {/* Environment Toggle */}
            <div className="sister-env-toggle">
              {isLocalHost && (
                <button
                  type="button"
                  onClick={() => setSelectedEnv("dev")}
                  className={`sister-env-btn ${
                    selectedEnv === "dev" ? "active" : ""
                  }`}
                  title="Link to local development ports (5173-5176)"
                >
                  Local
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedEnv("duckdns")}
                className={`sister-env-btn ${
                  selectedEnv === "duckdns" ? "active" : ""
                }`}
                title="DuckDNS VPS (Fast, Always-On, Zero Cold Starts)"
              >
                DuckDNS
              </button>
              <button
                type="button"
                onClick={() => setSelectedEnv("render")}
                className={`sister-env-btn ${
                  selectedEnv === "render" ? "active" : ""
                }`}
                title="Render Cloud (Corporate Safe)"
              >
                Render
              </button>
            </div>
          </div>

          {/* Corporate Network Advisory if on Render */}
          {isRenderHost && (
            <div
              style={{
                marginTop: "8px",
                padding: "7px 10px",
                borderRadius: "6px",
                background: "rgba(245, 158, 11, 0.1)",
                border: "1px solid rgba(245, 158, 11, 0.25)",
                fontSize: "0.7rem",
                color: "#fcd34d",
                lineHeight: 1.35,
              }}
            >
              <span className="material-symbols-outlined" style={{ fontSize: "15px", verticalAlign: "middle", marginRight: "4px" }}>apartment</span>
              <strong>Corporate Network:</strong> DuckDNS is often blocked on corporate firewalls. You are using Render links. If you are on personal Wi-Fi, you can switch to{" "}
              <a
                href="https://interview-pal.duckdns.org"
                style={{ color: "#34d399", fontWeight: 700, textDecoration: "underline" }}
              >
                DuckDNS VPS
              </a>{" "}
              for zero cold starts.
            </div>
          )}

          {/* Websites List with Name & Description */}
          <div className="sister-apps-list">
            {SISTER_APPS.map((app) => {
              const isCurrent = app.id === currentApp;
              const targetUrl = getAppUrl(app, selectedEnv);

              if (isCurrent) {
                return (
                  <div key={app.id} className="sister-app-card current">
                    <div
                      className="sister-card-icon"
                      style={{
                        background: app.accentBg,
                        border: `1px solid ${app.accentBorder}`,
                      }}
                    >
                      <AppIcon id={app.id} color={app.accent} />
                    </div>

                    <div className="sister-card-info">
                      <div className="sister-card-title-row">
                        <span className="sister-card-name">{app.name}</span>
                        <span className="sister-card-current-badge">
                          Current Website
                        </span>
                      </div>
                      <div className="sister-card-desc">{app.description}</div>
                    </div>
                  </div>
                );
              }

              return (
                <a
                  key={app.id}
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setIsOpen(false)}
                  onMouseEnter={() => wakeUpBackend(app.id)}
                  className="sister-app-card"
                  style={{ textDecoration: "none", cursor: "pointer" }}
                >
                  <div
                    className="sister-card-icon"
                    style={{
                      background: app.accentBg,
                      border: `1px solid ${app.accentBorder}`,
                    }}
                  >
                    <AppIcon id={app.id} color={app.accent} />
                  </div>

                  <div className="sister-card-info">
                    <div className="sister-card-title-row">
                      <span className="sister-card-name">{app.name}</span>
                      <span
                        className="sister-card-badge"
                        style={{
                          background: app.accentBg,
                          color: app.accent,
                          border: `1px solid ${app.accentBorder}`,
                        }}
                      >
                        {app.badge}
                      </span>
                      <span
                        style={{
                          marginLeft: "auto",
                          fontSize: "0.75rem",
                          fontWeight: 700,
                          color: app.accent,
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                          Visit <span className="material-symbols-outlined" style={{ fontSize: "14px" }}>open_in_new</span>
                        </span>
                      </span>
                    </div>

                    <div className="sister-card-desc">{app.description}</div>

                    {isLocalHost && (
                      <div className="sister-card-port-row">
                        <span>Target: Port :{app.devPort}</span>
                      </div>
                    )}
                  </div>
                </a>
              );
            })}
          </div>

          <div className="sister-popover-footer">
            <span>Unified Platform Navigation</span>
            <span>All 4 backends warming</span>
          </div>
        </div>
      )}

      {/* v2 Feature Request Modal */}
      <FeatureRequestModalV2
        isOpen={isFeatureModalOpen}
        onClose={() => setIsFeatureModalOpen(false)}
        currentApp={currentApp}
      />
    </div>
  );
}
