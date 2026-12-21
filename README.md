# FirstRound HQ (`firstround-hq`)

Live URL: https://firstround-hq.onrender.com

Standalone **First-Round Technical Interview** platform designed for team hiring and candidate screening.

## What's Included
- **Topic-Based Technical Interviews** with configurable difficulty distribution and timers (no resume upload / parsing UI).
- **Proctored Hiring Assessments (`/strict`)** with OTP verification, tab-switch monitoring, and **custom admin-authored questions + DSA coding problems (with stdin/expected output test cases)**.
- **DSA Coding & MCQ Studio** (Python, Java, C++, JavaScript via `onlinecompiler.io` + Monaco Editor).
- **Warm Editorial UI** with light (paper) and dark (warm charcoal) themes.

## Environment Variables (Render)

### Backend (`firstround-hq-api`)
- `GEMINI_API_KEY` or `GROQ_API_KEY` — for AI question generation and evaluation
- `ONLINECOMPILER_API_KEY` — for sandboxed DSA code execution (Python, Java, C++, JS)
- `MONGODB_URI` — optional, for persisting users, quotas, and strict sessions
- `PORT` — default `8080`

### Frontend (`firstround-hq`)
- `VITE_API_BACKEND_URL` — `https://firstround-hq-api.onrender.com`
