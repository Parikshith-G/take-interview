# take-interview

Standalone **First-Round Technical Interview** platform designed for team hiring and candidate screening.

## What's Included
- **Topic-Based Technical Interviews** with configurable difficulty distribution and timers (no resume upload / parsing UI).
- **Live Voice / Text Interviewer** with follow-up adaptive questions and instant structured evaluation.
- **Proctored Strict Sessions** (`/strict`) for hiring rounds with OTP verification and tab-switch monitoring.
- **DSA Coding & MCQ Studio** (Python, Java, C++, JavaScript via `onlinecompiler.io`): guests can preview problems and MCQs, while logged-in users can run and submit code (100 runs/month for regular users, unlimited for admins/god).
- **Warm Editorial UI** with light (paper) and dark (warm charcoal) themes.

## Environment Variables (Render)

### Backend (`backend-go`)
- `GEMINI_API_KEY` or `GROQ_API_KEY` — for AI question generation and evaluation
- `ONLINECOMPILER_API_KEY` — for sandboxed DSA code execution (Python, Java, C++, JS)
- `MONGODB_URI` — optional, for persisting users, quotas, and strict sessions
- `PORT` — default `8080`

### Frontend (`frontend`)
- `VITE_API_BACKEND_URL` — URL of the deployed `take-interview-api` Render web service

## Local Development
```bash
# Backend
cd backend-go
go run .

# Frontend
cd frontend
npm install
npm run dev
```
