import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useMaintenance } from "../../context/MaintenanceContext";
import AuthModal from "../Auth/AuthModal";
import {
  getPlatformStatusAPI,
  togglePlatformMaintenanceAPI,
  listAdminsAPI,
  grantAdminRoleAPI,
  revokeAdminRoleAPI,
  syncPlatformAdminsAPI,
} from "../../services/api";
import "./AdminDashboard.css";

const AdminDashboard = ({ onOpenStrictModal }) => {
  const navigate = useNavigate();
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const { isGod, isAdminOrGod, checkMaintenance } = useMaintenance();

  const [showAuthModal, setShowAuthModal] = useState(false);

  // Environment selector: "duckdns" | "render" | "all"
  const defaultEnv =
    typeof window !== "undefined" && window.location.hostname.includes("onrender.com")
      ? "render"
      : "duckdns";
  const [selectedEnv, setSelectedEnv] = useState(defaultEnv);

  // Platform status & maintenance
  const [apps, setApps] = useState([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [togglingAll, setTogglingAll] = useState(false);
  const [togglingAppId, setTogglingAppId] = useState("");
  const [customMessage, setCustomMessage] = useState("Sorry, the site is under maintenance.");
  const [platformBanner, setPlatformBanner] = useState(null);

  // Admin roles (God-only write, Admin read-only notice)
  const [admins, setAdmins] = useState([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [adminSearch, setAdminSearch] = useState("");
  const [submittingAdmin, setSubmittingAdmin] = useState(false);
  const [revokingEmail, setRevokingEmail] = useState("");
  const [confirmRevokeEmail, setConfirmRevokeEmail] = useState("");
  const [syncingRoster, setSyncingRoster] = useState(false);
  const [syncResults, setSyncResults] = useState([]);
  const [roleFeedback, setRoleFeedback] = useState(null);

  const loadPlatformStatus = useCallback(async () => {
    if (!isAdminOrGod) return;
    setLoadingApps(true);
    try {
      const res = await getPlatformStatusAPI(selectedEnv);
      if (res.data?.apps) {
        setApps(res.data.apps);
      }
    } catch (err) {
      setPlatformBanner({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to fetch platform status",
      });
    } finally {
      setLoadingApps(false);
    }
  }, [isAdminOrGod, selectedEnv]);

  const loadAdmins = useCallback(async () => {
    if (!isGod) return;
    setLoadingAdmins(true);
    try {
      const res = await listAdminsAPI();
      if (res.data?.admins) {
        setAdmins(res.data.admins);
      }
    } catch (err) {
      setRoleFeedback({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to load admin list",
      });
    } finally {
      setLoadingAdmins(false);
    }
  }, [isGod]);

  useEffect(() => {
    if (isAdminOrGod) {
      loadPlatformStatus();
    }
    if (isGod) {
      loadAdmins();
    }
  }, [isAdminOrGod, isGod, loadPlatformStatus, loadAdmins]);

  const handleToggleAll = async (targetState) => {
    setTogglingAll(true);
    setPlatformBanner(null);
    const envLabel =
      selectedEnv === "render"
        ? "Render"
        : selectedEnv === "all"
        ? "DuckDNS + Render"
        : "DuckDNS";
    try {
      const res = await togglePlatformMaintenanceAPI({
        maintenance: targetState,
        message: customMessage.trim() || "Sorry, the site is under maintenance.",
        targets: [],
        env: selectedEnv,
      });
      const results = res.data?.results || [];
      const failed = results.filter((r) => !r.success);
      if (failed.length === 0) {
        setPlatformBanner({
          type: "success",
          text: targetState
            ? `Maintenance enabled across ${envLabel} (${results.length} apps).`
            : `All ${results.length} ${envLabel} apps are now LIVE.`,
        });
      } else {
        setPlatformBanner({
          type: "warning",
          text: `Updated with ${failed.length} issue(s): ${failed.map((f) => `${f.name} (${f.env || selectedEnv}: ${f.error})`).join(", ")}`,
        });
      }
      await Promise.all([loadPlatformStatus(), checkMaintenance()]);
    } catch (err) {
      setPlatformBanner({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to toggle platforms",
      });
    } finally {
      setTogglingAll(false);
    }
  };

  const handleToggleSingleApp = async (app) => {
    const appKey = `${app.env || selectedEnv}:${app.id}`;
    setTogglingAppId(appKey);
    setPlatformBanner(null);
    try {
      const nextState = !app.maintenance;
      const res = await togglePlatformMaintenanceAPI({
        maintenance: nextState,
        message: customMessage.trim() || "Sorry, the site is under maintenance.",
        targets: [appKey],
        env: app.env || selectedEnv,
      });
      const result = res.data?.results?.[0];
      if (result && !result.success) {
        setPlatformBanner({
          type: "error",
          text: `${app.name} (${app.env || selectedEnv}): ${result.error || "Failed to update"}`,
        });
      } else {
        setPlatformBanner({
          type: "success",
          text: `${app.name} (${app.env || selectedEnv}) switched to ${nextState ? "Maintenance ON" : "LIVE"}.`,
        });
      }
      await Promise.all([loadPlatformStatus(), checkMaintenance()]);
    } catch (err) {
      setPlatformBanner({
        type: "error",
        text: err?.response?.data?.message || err?.message || `Failed to update ${app.name}`,
      });
    } finally {
      setTogglingAppId("");
    }
  };

  const handleGrantAdmin = async (e) => {
    e.preventDefault();
    const email = newAdminEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      setRoleFeedback({ type: "error", text: "Please enter a valid email address." });
      return;
    }

    setSubmittingAdmin(true);
    setRoleFeedback(null);
    setSyncResults([]);
    try {
      const res = await grantAdminRoleAPI(email);
      setNewAdminEmail("");
      setRoleFeedback({
        type: "success",
        text: res.data?.message || `Granted Admin role to ${email} across all 4 apps.`,
      });
      if (Array.isArray(res.data?.syncResults)) {
        setSyncResults(res.data.syncResults);
      }
      await loadAdmins();
    } catch (err) {
      setRoleFeedback({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to add admin",
      });
    } finally {
      setSubmittingAdmin(false);
    }
  };

  const handleRevokeAdmin = async (email) => {
    setRevokingEmail(email);
    setRoleFeedback(null);
    setSyncResults([]);
    try {
      const res = await revokeAdminRoleAPI(email);
      setConfirmRevokeEmail("");
      setRoleFeedback({
        type: "success",
        text: res.data?.message || `Revoked Admin role from ${email} across all 4 apps.`,
      });
      if (Array.isArray(res.data?.syncResults)) {
        setSyncResults(res.data.syncResults);
      }
      await loadAdmins();
    } catch (err) {
      setRoleFeedback({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to revoke admin",
      });
    } finally {
      setRevokingEmail("");
    }
  };

  const handleSyncAllAdmins = async () => {
    setSyncingRoster(true);
    setRoleFeedback(null);
    setSyncResults([]);
    try {
      const res = await syncPlatformAdminsAPI();
      const results = res.data?.results || [];
      setSyncResults(results);
      const failed = results.filter((r) => !r.success);
      setRoleFeedback({
        type: failed.length === 0 ? "success" : "warning",
        text:
          failed.length === 0
            ? "Synced full admin roster to all 4 applications."
            : `Synced with ${failed.length} warning(s).`,
      });
    } catch (err) {
      setRoleFeedback({
        type: "error",
        text: err?.response?.data?.message || err?.message || "Failed to sync admin roster",
      });
    } finally {
      setSyncingRoster(false);
    }
  };

  const filteredAdmins = useMemo(() => {
    const q = adminSearch.trim().toLowerCase();
    if (!q) return admins;
    return admins.filter(
      (a) =>
        (a.email || "").toLowerCase().includes(q) ||
        (a.name || "").toLowerCase().includes(q)
    );
  }, [admins, adminSearch]);

  const anyMaintenanceOn = apps.some((a) => a.maintenance);
  const allMaintenanceOn = apps.length > 0 && apps.every((a) => a.maintenance);

  if (authLoading) {
    return (
      <div className="admin-dash-shell">
        <div className="admin-gate-card">
          <div className="admin-spinner" />
          <h2>Verifying Session...</h2>
          <p>Checking your profile permissions.</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !isAdminOrGod) {
    return (
      <div className="admin-dash-shell">
        <div className="admin-gate-card">
          <div className="admin-gate-icon">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <h1>Admin Dashboard Restricted</h1>
          <p>
            {isAuthenticated
              ? `Signed in as ${user?.email || "user"}. Only Admin or God profiles can access unified platform controls.`
              : "Sign in with an Admin or God account to manage maintenance flags and platform administrators."}
          </p>
          <div className="admin-gate-actions">
            {!isAuthenticated && (
              <button
                type="button"
                className="admin-btn-primary"
                onClick={() => setShowAuthModal(true)}
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={() => navigate("/")}
            >
              Back to InterviewPal
            </button>
          </div>
        </div>
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          initialTab="login"
        />
      </div>
    );
  }

  return (
    <div className="admin-dash-shell">
      <div className="admin-dash-container">
        <header className="admin-dash-header">
          <div>
            <div className="admin-breadcrumb">
              <button type="button" className="admin-back-link" onClick={() => navigate("/")}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 12H5M12 19l-7-7 7-7" />
                </svg>
                InterviewPal Home
              </button>
              <span className={`admin-role-badge ${isGod ? "god" : "admin"}`}>
                {isGod ? "God Profile" : "Admin Profile"}
              </span>
            </div>
            <h1>Site Operations</h1>
            <p className="admin-subtitle">
              Signed in as <strong>{user?.email}</strong> &middot; Manage maintenance across all four apps
              {isGod ? " and who has admin access." : "."}
            </p>
          </div>

          <div className="admin-header-actions">
            {onOpenStrictModal && (
              <button type="button" className="admin-btn-secondary" onClick={onOpenStrictModal}>
                Strict Sessions &amp; Questions
              </button>
            )}
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={loadPlatformStatus}
              disabled={loadingApps}
            >
              {loadingApps ? "Refreshing..." : "Refresh Status"}
            </button>
          </div>
        </header>

        {/* Section 1: Unified 4-App Maintenance Control */}
        <section className="admin-section-card">
          <div className="admin-section-head">
            <div>
              <h2>Maintenance Controls</h2>
              <p>
                Pick <strong>DuckDNS (OCI)</strong>, <strong>Render</strong>, or <strong>Both</strong> to pause traffic for just that environment or everything at once.
              </p>
            </div>
            <div className="admin-master-actions">
              <button
                type="button"
                className="admin-btn-danger"
                onClick={() => handleToggleAll(true)}
                disabled={togglingAll || allMaintenanceOn}
              >
                {togglingAll
                  ? "Updating..."
                  : selectedEnv === "render"
                  ? "Turn Render ON"
                  : selectedEnv === "all"
                  ? "Turn Both ON"
                  : "Turn DuckDNS ON"}
              </button>
              <button
                type="button"
                className="admin-btn-success"
                onClick={() => handleToggleAll(false)}
                disabled={togglingAll || !anyMaintenanceOn}
              >
                {togglingAll
                  ? "Updating..."
                  : selectedEnv === "render"
                  ? "Switch Render LIVE"
                  : selectedEnv === "all"
                  ? "Switch Both LIVE"
                  : "Switch DuckDNS LIVE"}
              </button>
            </div>
          </div>

          <div className="admin-env-tabs" role="tablist" aria-label="Target Deployment Environment">
            {[
              { id: "duckdns", label: "DuckDNS (OCI)" },
              { id: "render", label: "Render" },
              { id: "all", label: "Both (DuckDNS + Render)" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selectedEnv === tab.id}
                className={`admin-env-tab ${selectedEnv === tab.id ? "active" : ""}`}
                onClick={() => {
                  setPlatformBanner(null);
                  setSelectedEnv(tab.id);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="admin-message-row">
            <label htmlFor="maintenance-msg-input">Maintenance Banner Message</label>
            <input
              id="maintenance-msg-input"
              type="text"
              value={customMessage}
              onChange={(e) => setCustomMessage(e.target.value)}
              placeholder="Sorry, the site is under maintenance."
            />
          </div>

          {platformBanner && (
            <div className={`admin-alert ${platformBanner.type}`}>{platformBanner.text}</div>
          )}

          <div className="admin-apps-grid">
            {apps.map((app) => {
              const appKey = `${app.env || selectedEnv}:${app.id}`;
              return (
              <div
                key={appKey}
                className={`admin-app-card ${app.maintenance ? "is-maint" : "is-live"} ${
                  !app.reachable ? "is-offline" : ""
                }`}
              >
                <div className="admin-app-card-top">
                  <div>
                    <div className="admin-app-title-row">
                      <h3>{app.name}</h3>
                      {app.env && (
                        <span className={`admin-env-pill ${app.env}`}>
                          {app.env === "render" ? "Render" : "DuckDNS"}
                        </span>
                      )}
                    </div>
                    <a href={app.publicUrl} target="_blank" rel="noreferrer" className="admin-app-url">
                      {app.publicUrl.replace("https://", "")}
                    </a>
                  </div>
                  <span
                    className={`admin-status-pill ${
                      !app.reachable ? "offline" : app.maintenance ? "maint" : "live"
                    }`}
                  >
                    <span className="dot" />
                    {!app.reachable ? "Unreachable" : app.maintenance ? "Maintenance" : "Live"}
                  </span>
                </div>

                <div className="admin-app-meta">
                  {app.reachable ? (
                    <span>
                      Updated by <strong>{app.updatedBy || "system"}</strong>
                    </span>
                  ) : (
                    <span className="admin-error-text">{app.error || "Connection failed"}</span>
                  )}
                </div>

                <div className="admin-app-card-footer">
                  <button
                    type="button"
                    className={app.maintenance ? "admin-btn-success-sm" : "admin-btn-warning-sm"}
                    onClick={() => handleToggleSingleApp(app)}
                    disabled={togglingAppId === appKey || togglingAll}
                  >
                    {togglingAppId === appKey
                      ? "Updating..."
                      : app.maintenance
                      ? "Switch LIVE"
                      : "Enable Maintenance"}
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </section>

        {/* Section 2: Admin Role Management (God-Only) */}
        <section className="admin-section-card">
          <div className="admin-section-head">
            <div>
              <h2>Administrator Access (Synced Across All 4 Apps)</h2>
              <p>
                Adding or removing an administrator here in InterviewPal automatically grants or revokes Admin access on InterviewPal, Visual System Design Simulator, RCA Analysis Studio, and API Design Studio.
              </p>
            </div>
            {isGod && (
              <button
                type="button"
                className="admin-btn-secondary"
                onClick={handleSyncAllAdmins}
                disabled={syncingRoster}
              >
                {syncingRoster ? "Syncing..." : "Sync Roster to All 4 Apps"}
              </button>
            )}
          </div>

          {!isGod ? (
            <div className="admin-alert info">
              You are signed in as an <strong>Admin</strong>. You can toggle maintenance flags across all 4 applications above, while adding or removing administrators is restricted to the <strong>God</strong> profile.
            </div>
          ) : (
            <>
              <form className="admin-add-form" onSubmit={handleGrantAdmin}>
                <input
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="Enter email address to grant Admin across all 4 apps..."
                  required
                />
                <button type="submit" className="admin-btn-primary" disabled={submittingAdmin}>
                  {submittingAdmin ? "Adding & Syncing..." : "Add Admin"}
                </button>
              </form>

              {roleFeedback && (
                <div className={`admin-alert ${roleFeedback.type}`}>{roleFeedback.text}</div>
              )}

              {syncResults.length > 0 && (
                <div className="admin-sync-pills">
                  {syncResults.map((sr) => (
                    <span key={sr.id} className={`sync-pill ${sr.success ? "ok" : "fail"}`}>
                      {sr.name}: {sr.success ? "Synced" : sr.error || "Failed"}
                    </span>
                  ))}
                </div>
              )}

              <div className="admin-roster-toolbar">
                <input
                  type="search"
                  className="admin-search-input"
                  value={adminSearch}
                  onChange={(e) => setAdminSearch(e.target.value)}
                  placeholder="Filter administrators by name or email..."
                />
                <span className="admin-count-label">
                  {filteredAdmins.length} account{filteredAdmins.length === 1 ? "" : "s"}
                </span>
              </div>

              {loadingAdmins ? (
                <p className="admin-muted">Loading administrators...</p>
              ) : (
                <div className="admin-roster-list">
                  {filteredAdmins.map((account) => {
                    const accountIsGod = account.role === "god";
                    const isConfirming = confirmRevokeEmail === account.email;
                    return (
                      <div key={account.email} className="admin-roster-row">
                        <div className="admin-roster-info">
                          <div className={`admin-avatar ${accountIsGod ? "god" : ""}`}>
                            {(account.name?.[0] || account.email?.[0] || "A").toUpperCase()}
                          </div>
                          <div>
                            <div className="admin-roster-name">
                              {account.name || account.email}
                              <span className={`admin-role-badge sm ${accountIsGod ? "god" : "admin"}`}>
                                {accountIsGod ? "God" : "Admin"}
                              </span>
                            </div>
                            <div className="admin-roster-email">{account.email}</div>
                          </div>
                        </div>

                        {!accountIsGod && (
                          <div className="admin-roster-actions">
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  className="admin-btn-danger-sm"
                                  onClick={() => handleRevokeAdmin(account.email)}
                                  disabled={revokingEmail === account.email}
                                >
                                  {revokingEmail === account.email ? "Removing..." : "Confirm Remove"}
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-secondary-sm"
                                  onClick={() => setConfirmRevokeEmail("")}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="admin-btn-danger-outline-sm"
                                onClick={() => setConfirmRevokeEmail(account.email)}
                              >
                                Remove Admin
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default AdminDashboard;
