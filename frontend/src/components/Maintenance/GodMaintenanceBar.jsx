import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMaintenance } from "../../context/MaintenanceContext";
import "./GodMaintenanceBar.css";

const GodMaintenanceBar = ({ onOpenAdminModal }) => {
  const navigate = useNavigate();
  const { maintenance, updating, toggleMaintenance, isGod } = useMaintenance();
  const modeLabel = isGod ? "God Mode" : "Admin Mode";
  const [collapsed, setCollapsed] = useState(true);
  const [statusFeedback, setStatusFeedback] = useState("");

  const handleToggle = async () => {
    const nextState = !maintenance;
    setStatusFeedback(nextState ? "Enabling..." : "Disabling...");
    const res = await toggleMaintenance(nextState);
    if (res.success) {
      setStatusFeedback(nextState ? "Maintenance is now ON" : "Site is now LIVE");
      setTimeout(() => setStatusFeedback(""), 3500);
    } else {
      setStatusFeedback(res.message || "Toggle failed");
      setTimeout(() => setStatusFeedback(""), 4000);
    }
  };

  if (collapsed) {
    return (
      <button
        type="button"
        className="god-pill-collapsed"
        onClick={() => setCollapsed(false)}
        title="Click to expand God Maintenance Controls"
      >
        <span
          className={`status-dot-indicator ${maintenance ? "on" : "off"}`}
        />
        <span>{modeLabel} &bull; Maintenance {maintenance ? "ON" : "OFF"}</span>
      </button>
    );
  }

  return (
    <div className={`god-maintenance-bar ${maintenance ? "active-maintenance" : ""}`}>
      <div className="god-badge-pill">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
        <span>{modeLabel}</span>
      </div>

      <div className="god-status-text">
        <span className={`status-dot-indicator ${maintenance ? "on" : "off"}`} />
        <span>
          {statusFeedback ? (
            <strong style={{ color: maintenance ? "#fbbf24" : "#34d399" }}>
              {statusFeedback}
            </strong>
          ) : (
            <>
              Maintenance:{" "}
              <strong>{maintenance ? "ON (All Users Blocked)" : "OFF (Site Live)"}</strong>
            </>
          )}
        </span>
      </div>

      <button
        type="button"
        className={`btn-god-toggle ${maintenance ? "turn-off" : "turn-on"}`}
        onClick={handleToggle}
        disabled={updating}
      >
        {updating
          ? "Switching..."
          : maintenance
          ? "Switch Site LIVE"
          : "Turn Maintenance ON"}
      </button>

      <button
        type="button"
        onClick={() => navigate("/admin")}
        style={{
          background: "var(--primary-soft)",
          border: "1px solid var(--primary-border)",
          color: "var(--primary)",
          borderRadius: "9999px",
          padding: "5px 12px",
          fontSize: "0.76rem",
          cursor: "pointer",
          fontWeight: "600",
        }}
        title="Open Admin Dashboard"
      >
        Admin
      </button>

      {onOpenAdminModal && (
        <button
          type="button"
          onClick={onOpenAdminModal}
          style={{
            background: "var(--bg-subtle)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-secondary)",
            borderRadius: "9999px",
            padding: "5px 12px",
            fontSize: "0.76rem",
            cursor: "pointer",
            fontWeight: "600",
          }}
          title="Open Assessment Portal"
        >
          Portal
        </button>
      )}

      <button
        type="button"
        className="btn-god-collapse"
        onClick={() => setCollapsed(true)}
        title="Minimize"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
};

export default GodMaintenanceBar;
