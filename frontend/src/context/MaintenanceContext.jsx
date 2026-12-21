import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { getMaintenanceStatusAPI, toggleMaintenanceAPI } from "../services/api";
import { useAuth } from "./AuthContext";
import { isUserGod, isUserAdminOrGod } from "../utils/userRole";

const MaintenanceContext = createContext(null);

export const MaintenanceProvider = ({ children }) => {
  const { user } = useAuth();
  const [maintenance, setMaintenance] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState("Sorry, the site is under maintenance.");
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [lastChecked, setLastChecked] = useState(Date.now());

  const isGod = isUserGod(user);
  const isAdminOrGod = isUserAdminOrGod(user);
  const isAdmin = isAdminOrGod && !isGod;

  const checkMaintenance = useCallback(async () => {
    try {
      const res = await getMaintenanceStatusAPI();
      if (res.data) {
        setMaintenance(Boolean(res.data.maintenance));
        if (res.data.message) {
          setMaintenanceMessage(res.data.message);
        }
      }
    } catch (err) {
      // If error (e.g. offline), preserve existing state
      console.warn("[Maintenance] Status check error:", err?.message || err);
    } finally {
      setLoading(false);
      setLastChecked(Date.now());
    }
  }, []);

  // Poll status on mount and periodically every 25 seconds
  useEffect(() => {
    checkMaintenance();
    const interval = setInterval(checkMaintenance, 25000);
    return () => clearInterval(interval);
  }, [checkMaintenance]);

  // Also check whenever user or auth status changes or window regains focus
  useEffect(() => {
    const onFocus = () => checkMaintenance();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [checkMaintenance]);

  const toggleMaintenance = useCallback(async (targetState, customMessage) => {
    setUpdating(true);
    try {
      const payload = {
        maintenance: Boolean(targetState),
        message: customMessage || "Sorry, the site is under maintenance.",
      };
      const res = await toggleMaintenanceAPI(payload);
      if (res.data && res.data.success) {
        setMaintenance(Boolean(res.data.maintenance));
        if (res.data.message) {
          setMaintenanceMessage(res.data.message);
        }
        return { success: true, maintenance: res.data.maintenance };
      }
      return { success: false, message: "Unexpected response from server" };
    } catch (err) {
      const msg = err?.response?.data?.message || err?.message || "Failed to toggle maintenance mode";
      return { success: false, message: msg };
    } finally {
      setUpdating(false);
    }
  }, []);

  const value = {
    maintenance,
    maintenanceMessage,
    loading,
    updating,
    isGod,
    isAdmin,
    isAdminOrGod,
    lastChecked,
    checkMaintenance,
    toggleMaintenance,
  };

  return <MaintenanceContext.Provider value={value}>{children}</MaintenanceContext.Provider>;
};

export const useMaintenance = () => {
  const ctx = useContext(MaintenanceContext);
  if (!ctx) {
    throw new Error("useMaintenance must be used within MaintenanceProvider");
  }
  return ctx;
};

export default MaintenanceContext;
