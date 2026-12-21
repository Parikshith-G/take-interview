/**
 * Guest Session Telemetry & Sequence Seed
 * Obfuscated 10-character sequence token with 5th character as the hidden marker.
 * Active sequence runs from 'o' -> 'b', and stops at 'a' when exhausted.
 * Stored under system-looking keys: _sys_seq_trace (and synced to _sys_seq_track) and _sys_mesh_cksum.
 * 
 * Randomization Rule:
 * Whenever a decrement of the 5th character occurs, ALL other 9 characters (indices 0..3 and 5..9)
 * are thoroughly re-randomized from an alphanumeric pool to keep the token completely inconspicuous.
 */

const SEQ_TOKEN_KEY = "_sys_seq_trace";
const ALT_SEQ_TOKEN_KEY = "_sys_seq_track";
const DATE_TOKEN_KEY = "_sys_mesh_cksum";
const LEGACY_SEQ_KEY = "_sys_seq_ord";

const STOP_CHAR_CODE = 97;  // 'a' = stops at 'a' (0 attempts left / limit reached)
const TOP_CHAR_CODE = 111;  // 'o' = full daily allowance (14 active attempts: o -> b)
const MAX_GUEST_INTERVIEWS_PER_DAY = TOP_CHAR_CODE - STOP_CHAR_CODE; // 14

const RANDOM_CHARSET = "0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * Generates cryptographically strong random alphanumeric character
 */
const generateRandomChar = () => {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buf = new Uint8Array(1);
    crypto.getRandomValues(buf);
    return RANDOM_CHARSET[buf[0] % RANDOM_CHARSET.length];
  }
  return RANDOM_CHARSET[Math.floor(Math.random() * RANDOM_CHARSET.length)];
};

/**
 * Generates random noise string of specified length
 */
const generateRandomNoise = (len) => {
  let res = "";
  for (let i = 0; i < len; i++) {
    res += generateRandomChar();
  }
  return res;
};

/**
 * Computes a running hash string for the current day, month, and year.
 * e.g. for (year=2026, month=10, day=2) -> running 32-bit polynomial hex hash.
 */
const computeDateRunningHash = (d = new Date()) => {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const dateStr = `seq_ivp_${y}_${m}_${day}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < dateStr.length; i++) {
    hash ^= dateStr.charCodeAt(i);
    hash = (hash * 0x01000193) >>> 0;
  }
  return hash.toString(16);
};

/**
 * Generates an opaque 10-character token where:
 * - Positions 0, 1, 2, 3 (prefix of 4 chars) are completely randomized
 * - Position 4 (the 5th character, 0-indexed 4) is the decremented marker: runs 'o' down to 'b', stops at 'a'
 * - Positions 5, 6, 7, 8, 9 (suffix of 5 chars) are completely randomized
 * 
 * On every decrement of the 5th character, ALL other 9 positions are freshly randomized
 * to keep the token entirely inconspicuous like a rotating session/trace hash.
 */
const formatSeqToken = (count) => {
  const validCount = Math.max(0, Math.min(MAX_GUEST_INTERVIEWS_PER_DAY, count));
  // Marker character: validCount=0 -> 'a', validCount=1 -> 'b', ..., validCount=14 -> 'o'
  const marker = String.fromCharCode(STOP_CHAR_CODE + validCount);
  
  // 4 random characters for positions 0-3
  const prefix = generateRandomNoise(4);
  // 5 random characters for positions 5-9
  const suffix = generateRandomNoise(5);
  
  // Exactly 10 characters total: prefix (4) + marker (1) + suffix (5)
  return `${prefix}${marker}${suffix}`;
};

/**
 * Extracts the allowance count from an opaque token using the 5th character (index 4).
 * Returns 0 if marker is 'a' or below (stops at 'a').
 */
const parseSeqToken = (raw) => {
  if (!raw || typeof raw !== "string") return null;

  // Modern 10-char token: 5th character (index 4) is our marker
  if (raw.length >= 5) {
    const marker = raw.charAt(4);
    const code = marker.charCodeAt(0);
    if (code <= STOP_CHAR_CODE) return 0; // Stops at 'a'
    const count = code - STOP_CHAR_CODE;
    return Math.max(0, Math.min(MAX_GUEST_INTERVIEWS_PER_DAY, count));
  }

  // Legacy single-char token fallback
  if (raw.length === 1) {
    const code = raw.charCodeAt(0);
    if (code <= STOP_CHAR_CODE) return 0;
    const count = code - STOP_CHAR_CODE;
    return Math.max(0, Math.min(MAX_GUEST_INTERVIEWS_PER_DAY, count));
  }

  return null;
};

/**
 * Returns remaining guest mock interview allowance for today (0 to 14).
 * Active range runs 'o' -> 'b', and stops at 'a'.
 * Resets back to 'o' automatically on every new day.
 */
export const getGuestSessionAllowance = () => {
  try {
    // Purge legacy key if it exists in user's browser
    if (localStorage.getItem(LEGACY_SEQ_KEY)) {
      try {
        localStorage.removeItem(LEGACY_SEQ_KEY);
      } catch (_) {}
    }

    const todayHash = computeDateRunningHash();
    const storedDateHash = localStorage.getItem(DATE_TOKEN_KEY);

    // If date changed (new day) or first visit, reset allowance to 'o'
    if (!storedDateHash || storedDateHash !== todayHash) {
      const initialToken = formatSeqToken(MAX_GUEST_INTERVIEWS_PER_DAY);
      localStorage.setItem(DATE_TOKEN_KEY, todayHash);
      localStorage.setItem(SEQ_TOKEN_KEY, initialToken);
      localStorage.setItem(ALT_SEQ_TOKEN_KEY, initialToken);
      return MAX_GUEST_INTERVIEWS_PER_DAY;
    }

    const raw = localStorage.getItem(SEQ_TOKEN_KEY) || localStorage.getItem(ALT_SEQ_TOKEN_KEY);
    if (!raw) {
      const initialToken = formatSeqToken(MAX_GUEST_INTERVIEWS_PER_DAY);
      localStorage.setItem(SEQ_TOKEN_KEY, initialToken);
      localStorage.setItem(ALT_SEQ_TOKEN_KEY, initialToken);
      return MAX_GUEST_INTERVIEWS_PER_DAY;
    }

    const parsed = parseSeqToken(raw);
    if (parsed !== null) {
      return parsed;
    }

    return MAX_GUEST_INTERVIEWS_PER_DAY;
  } catch (e) {
    return MAX_GUEST_INTERVIEWS_PER_DAY;
  }
};

/**
 * Consumes 1 guest AI interview session for today.
 * Generates a fresh 10-char token where the 5th character decrements (stopping at 'a'),
 * and all other 9 characters are completely re-randomized to keep it inconspicuous.
 * Returns the new remaining allowance.
 */
export const consumeGuestSessionAllowance = () => {
  try {
    const current = getGuestSessionAllowance();
    const todayHash = computeDateRunningHash();
    localStorage.setItem(DATE_TOKEN_KEY, todayHash);

    const next = Math.max(0, current - 1);
    const freshToken = formatSeqToken(next);
    localStorage.setItem(SEQ_TOKEN_KEY, freshToken);
    localStorage.setItem(ALT_SEQ_TOKEN_KEY, freshToken);
    return next;
  } catch (e) {
    return 0;
  }
};
