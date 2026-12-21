import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { authMeAPI, clearUserDoneQuestionsAPI } from "../services/api";

const AuthContext = createContext(null);

const TOKEN_KEY = "interview_pal_user_token";
const USER_KEY = "interview_pal_user_data";

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) || "");
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(USER_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  // Automatically delete any legacy VITE_GOOGLE_CLIENT_ID from browser localStorage
  useEffect(() => {
    try {
      localStorage.removeItem("VITE_GOOGLE_CLIENT_ID");
    } catch (e) {}
  }, []);

  // Sync token to localStorage
  const saveAuthSession = useCallback((newToken, newUser) => {
    if (newToken) {
      localStorage.setItem(TOKEN_KEY, newToken);
      setToken(newToken);
    }
    if (newUser) {
      localStorage.setItem(USER_KEY, JSON.stringify(newUser));
      setUser(newUser);
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken("");
    setUser(null);
  }, []);

  // Fetch fresh profile & question counts
  const refreshUser = useCallback(async () => {
    const currentToken = localStorage.getItem(TOKEN_KEY);
    if (!currentToken) {
      setLoading(false);
      return null;
    }
    try {
      const res = await authMeAPI();
      if (res.data?.success && res.data?.user) {
        const freshUser = res.data.user;
        setUser(freshUser);
        localStorage.setItem(USER_KEY, JSON.stringify(freshUser));
        return freshUser;
      }
    } catch (err) {
      // If token expired or invalid (401), clean up
      if (err.response?.status === 401) {
        logout();
      }
    } finally {
      setLoading(false);
    }
    return null;
  }, [logout]);

  // Initial load: verify token if present
  useEffect(() => {
    if (token) {
      refreshUser();
    } else {
      setLoading(false);
    }
  }, [token, refreshUser]);

  const clearCloudQuestions = useCallback(async () => {
    try {
      await clearUserDoneQuestionsAPI();
      setUser((prev) => (prev ? { ...prev, doneQuestions: [], importedQuestions: [] } : null));
      return true;
    } catch (err) {
      console.error("Failed to clear cloud questions:", err);
      return false;
    }
  }, []);

  const value = {
    user,
    token,
    isAuthenticated: !!token && !!user,
    loading,
    saveAuthSession,
    logout,
    refreshUser,
    clearCloudQuestions,
    doneQuestionsCount: new Set(
      [...(user?.doneQuestions || []), ...(user?.importedQuestions || [])]
        .map((question) => question.trim().toLowerCase())
        .filter(Boolean),
    ).size,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export default AuthContext;
