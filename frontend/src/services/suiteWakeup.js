/**
 * suiteWakeup.js
 *
 * Sends non-blocking background wake-up pings to all 4 sister backends
 * (Render free-tier instances sleep after 15 minutes of inactivity).
 * Pinging them upon visiting any one application prevents cold-start delays.
 */

export const SUITE_BACKEND_TARGETS = [
  {
    id: "system-design",
    name: "System Design Studio",
    duckdnsUrl: "https://systemsdesign-backend.duckdns.org/api/health",
    renderUrl: "https://system-design-backend.onrender.com/api/health",
  },
  {
    id: "api-design",
    name: "API Design Studio",
    duckdnsUrl: "https://api-design-studio-backend.duckdns.org/api/health",
    renderUrl: "https://api-design-api.onrender.com/api/health",
  },
  {
    id: "rca-simulator",
    name: "RCA Incident Studio",
    duckdnsUrl: "https://rca-analysis-studio-backend.duckdns.org/api/health",
    renderUrl: "https://rca-analysis-api.onrender.com/api/health",
  },
  {
    id: "interview-pal",
    name: "InterviewPal",
    duckdnsUrl: "https://interview-pal-backend.duckdns.org/api/health",
    renderUrl: "https://interview-pal-api.onrender.com/api/health",
  },
];

export function getTargetUrl(target) {
  if (typeof window !== "undefined") {
    // If running on DuckDNS: strictly ping DuckDNS backend
    if (window.location.hostname.includes("duckdns.org")) {
      return target.duckdnsUrl;
    }
  }
  // Otherwise (Render, corporate VPN): STRICTLY ping Render backend! NEVER touch DuckDNS!
  return target.renderUrl;
}

async function pingEndpoint(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000); // 45s timeout for sleeping containers

  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      mode: "cors",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return res.ok || res.status < 500;
  } catch {
    // If CORS or timeout, attempt with no-cors to still hit Render's router
    try {
      await fetch(url, {
        method: "GET",
        cache: "no-store",
        mode: "no-cors",
      });
      clearTimeout(timeoutId);
      return true;
    } catch {
      clearTimeout(timeoutId);
      return false;
    }
  }
}

/**
 * Wake up all 4 sister backends simultaneously in the background.
 */
export function wakeUpAllBackends() {
  for (const target of SUITE_BACKEND_TARGETS) {
    const url = getTargetUrl(target);
    pingEndpoint(url).catch(() => {});
  }
}

/**
 * Wake up a specific sister backend (e.g. on link hover).
 */
export function wakeUpBackend(appId) {
  const target = SUITE_BACKEND_TARGETS.find((t) => t.id === appId);
  if (!target) return;
  const url = getTargetUrl(target);
  pingEndpoint(url).catch(() => {});
}

let isInitialized = false;

/**
 * Initializes automatic wake-up: fires immediately and sets a 9-minute keep-alive interval.
 */
export function initSuiteWakeup() {
  if (typeof window === "undefined") return;
  if (isInitialized) return;
  isInitialized = true;

  // Immediate wake-up call
  wakeUpAllBackends();

  // Keep-alive every 9 minutes while tab is open
  window.setInterval(() => {
    wakeUpAllBackends();
  }, 9 * 60 * 1000);
}
