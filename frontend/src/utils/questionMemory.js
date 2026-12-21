/**
 * Question Memory & RAG Vector Management Utility for InterviewPal.
 * Manages persistent question memory across sessions, local storage caching,
 * and direct sync with the backend RAG / Vector Database.
 */

const NO_REPEAT_KEY = "interview_pal_no_repeat_questions";
const EXCLUDED_QUESTIONS_KEY = "interview_pal_excluded_questions";
const CLIENT_ID_KEY = "interview_pal_client_id";

/**
 * Returns or generates a persistent anonymous Client ID for guest sessions.
 */
export const getOrCreateClientId = () => {
  try {
    let cid = localStorage.getItem(CLIENT_ID_KEY);
    if (!cid) {
      if (typeof crypto !== "undefined" && crypto.randomUUID) {
        cid = "client_" + crypto.randomUUID();
      } else {
        cid = "client_" + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
      }
      localStorage.setItem(CLIENT_ID_KEY, cid);
    }
    return cid;
  } catch (e) {
    return "client_fallback_session";
  }
};

/**
 * Gets user preference for "No repeated questions" (defaults to true).
 */
export const getNoRepeatedQuestions = () => {
  try {
    const val = localStorage.getItem(NO_REPEAT_KEY);
    return val !== null ? JSON.parse(val) : true;
  } catch (e) {
    return true;
  }
};

/**
 * Sets user preference for "No repeated questions".
 */
export const setNoRepeatedQuestions = (enabled) => {
  try {
    localStorage.setItem(NO_REPEAT_KEY, JSON.stringify(Boolean(enabled)));
  } catch (e) {}
};

/**
 * Cleans and normalizes question text.
 */
export const cleanQuestionText = (raw) => {
  if (!raw) return "";
  let s = String(raw).trim();
  s = s.replace(
    /\b(?:Your\s*Response|User\s*Response|Candidate\s*Response|AI\s*Evaluation|Evaluation\s*&|What\s*Could\s*Be\s*Better|Model\s*Answer|Ideal\s*Answer|Reference\s*Answer|How\s*to\s*Answer|Strategy\s*&|Score\s*:|\d+\s*\/\s*10)[\s\S]*$/i,
    ""
  );
  s = s.replace(/^(?:Q\s*\d+|Question\s*\d*|\d+)[\.:\-–\)]\s*/i, "");
  s = s.replace(
    /\s*(?:EASY|MEDIUM|HARD|SCENARIO|IMPOSSIBLE|ADAPTIVE.*?)?\s*\d*\s*\/\s*10\s*$/i,
    ""
  );
  s = s.replace(
    /\s*(\[|\()(?:EASY|MEDIUM|HARD|SCENARIO|IMPOSSIBLE|ADAPTIVE.*?)(\]|\))\s*$/i,
    ""
  );
  s = s.replace(
    /\s*\b(?:EASY|MEDIUM|HARD|SCENARIO|IMPOSSIBLE|ADAPTIVE\s+PROBING|ADAPTIVE\s+HIGH-SCALE|SCALE|EXPERT)\b\s*$/i,
    ""
  );
  s = s.replace(/\s+/g, " ").trim();
  if (s.includes("?")) {
    s = s.substring(0, s.indexOf("?") + 1).trim();
  }
  return s.length > 300 ? s.substring(0, 300) + "..." : s;
};

/**
 * Retrieves all stored questions from localStorage.
 */
export const getStoredQuestions = () => {
  try {
    const stored = localStorage.getItem(EXCLUDED_QUESTIONS_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const result = [];
    parsed.forEach((q) => {
      const clean = cleanQuestionText(typeof q === "string" ? q : (q.text || q.question || ""));
      const key = clean.toLowerCase();
      if (clean.length >= 10 && !seen.has(key)) {
        seen.add(key);
        result.push(clean);
      }
    });
    return result;
  } catch (e) {
    return [];
  }
};

/**
 * Saves a list of questions to localStorage deduplicated.
 */
export const saveStoredQuestions = (questions) => {
  try {
    if (!Array.isArray(questions)) return [];
    const seen = new Set();
    const cleanList = [];
    questions.forEach((q) => {
      const clean = cleanQuestionText(typeof q === "string" ? q : (q.text || q.question || ""));
      const key = clean.toLowerCase();
      if (clean.length >= 10 && !seen.has(key)) {
        seen.add(key);
        cleanList.push(clean);
      }
    });
    localStorage.setItem(EXCLUDED_QUESTIONS_KEY, JSON.stringify(cleanList));
    return cleanList;
  } catch (e) {
    return [];
  }
};

/**
 * Directly records new questions into Question Memory (localStorage + backend RAG vector database).
 */
export const rememberQuestionsDirectly = async (newQuestions, rememberApiFn) => {
  if (!newQuestions || newQuestions.length === 0) return getStoredQuestions();

  const current = getStoredQuestions();
  const seen = new Set(current.map((q) => q.toLowerCase()));
  const incomingClean = [];

  newQuestions.forEach((q) => {
    const clean = cleanQuestionText(typeof q === "string" ? q : (q.text || q.question || ""));
    const key = clean.toLowerCase();
    if (clean.length >= 10 && !seen.has(key)) {
      seen.add(key);
      incomingClean.push(clean);
    }
  });

  const updated = [...current, ...incomingClean];
  saveStoredQuestions(updated);

  // Sync to backend RAG / Vector Database asynchronously
  if (incomingClean.length > 0 && typeof rememberApiFn === "function") {
    try {
      const clientId = getOrCreateClientId();
      await rememberApiFn(incomingClean, clientId);
    } catch (e) {
      console.warn("[QuestionMemory] Backend vector memory sync warning:", e);
    }
  }

  return updated;
};

/**
 * Clears question memory locally and on backend.
 */
export const clearStoredQuestionsDirectly = async (clearApiFn) => {
  try {
    localStorage.removeItem(EXCLUDED_QUESTIONS_KEY);
    localStorage.removeItem("interview_pal_detected_pool");
    if (typeof clearApiFn === "function") {
      const clientId = getOrCreateClientId();
      await clearApiFn(clientId);
    }
  } catch (e) {
    console.warn("[QuestionMemory] Could not clear memory:", e);
  }
  return [];
};

/**
 * Removes a single question from memory.
 */
export const removeStoredQuestionDirectly = async (questionToRemove, removeApiFn) => {
  const current = getStoredQuestions();
  const target = questionToRemove.trim().toLowerCase();
  const updated = current.filter((q) => q.trim().toLowerCase() !== target);
  saveStoredQuestions(updated);

  if (typeof removeApiFn === "function") {
    try {
      const clientId = getOrCreateClientId();
      await removeApiFn(questionToRemove, clientId);
    } catch (e) {
      console.warn("[QuestionMemory] Could not remove question from server:", e);
    }
  }

  return updated;
};
