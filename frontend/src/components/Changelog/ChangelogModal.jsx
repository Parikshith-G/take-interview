import { useState, useEffect } from "react";
import "./ChangelogModal.css";

const RELEASES = [
  {
    version: "v2.6.0",
    commit: "d83a113",
    date: "2026-09-30",
    tag: "Latest",
    title: "Strict Proctored Assessments, Locked Shareable Links & Custom Timers",
    badgeType: "major",
    items: [
      "Strict Proctoring & 3-Strike Kill Switch: Automatic tab switch and window blur detection triggers real-time warnings. On 3 strikes, the interview is permanently killed and submitted as a proctor violation.",
      "Masked Difficulty in Strict Mode: Question difficulty tiers (Easy, Medium, Hard, Scenario, Impossible) and stages are completely masked from candidates to simulate real assessment conditions.",
      "Custom Timers Per Question Type: Steppers inside each category card allow adjusting timers per question type (e.g. 45s for Easy, 120s for Hard), automatically saved across sessions.",
      "Deterministic Shareable Assessment Links: Generates a unique link (/strict/:sessionId) locking in the exact same 20 questions in identical order for all candidates.",
      "Scheduled Activation & Waiting Room: Interviewers can schedule future activation times. DevTools anti-cheat masks questions from network responses until the live countdown hits zero.",
      "Candidate Identity & Storage: Candidates input their name and email before entering, stored securely alongside their answers, evaluations, and tab warning strikes.",
      "Secure Interviewer Admin Portal: Hidden assessment creator protected by backend authentication (INTERVIEWER_ADMIN_USER / PASS, secret shortcut Ctrl+Shift+L) with candidate submission viewer.",
    ],
  },
  {
    version: "v2.5.1",
    commit: "b3cdee6",
    date: "2026-09-30",
    tag: "Patch",
    title: "Persistent Question Breakdown Across Sessions & Mode State Memory",
    badgeType: "patch",
    items: [
      "Cross-Session Breakdown Memory: Selected question counts for Easy, Medium, Hard, Scenario-Based (System Design), and Impossible are now automatically saved in localStorage and restored across sessions.",
      "Topic Mode & Input Persistence: Selected mode (Resume vs. Topic-Based) and entered topic keywords are preserved automatically so accidental page refreshes never wipe your configuration.",
      "Integrity Validation & Safe Defaults: Custom distributions are verified to equal exactly 20 questions upon load, with self-healing fallback to balanced default if data is tampered.",
      "Visual Persistence Indicator: Added a 'Saved Across Sessions' badge inside the question breakdown configuration panel.",
    ],
  },
  {
    version: "v2.5.0",
    commit: "80a82e0",
    date: "2026-09-29",
    tag: "Feature",
    title: "Intelligent Speed-Typing Auto-Correct & AI Typo Tolerance",
    badgeType: "feature",
    items: [
      "Live Boundary Auto-Correction: Automatically detects and replaces common fast-typing slips (e.g. 'trype' → 'type', 'thred' → 'thread', 'fuure' → 'future', 'exceptoin' → 'exception') instantly when you press Space, Enter, or punctuation.",
      "Comprehensive CS & Engineering Lexicon: 200+ curated programming, concurrency, architecture, and conversational speed-typing typo patterns with case preservation.",
      "One-Click 'Fix Typos' Tool: Full-response scanner that fixes typos, capitalizes sentence starts, and provides instant visual feedback count.",
      "Customizable & Non-Intrusive: Includes a dedicated [Auto-Correct] toggle in the response header (persisted in localStorage) so candidates maintain complete control.",
      "AI Evaluator Typo Tolerance: Evaluator LLM instructions explicitly protect candidates from point deductions for minor typing slips under countdown timer pressure.",
    ],
  },
  {
    version: "v2.4.1",
    commit: "fc6dd77",
    date: "2026-09-29",
    tag: "Patch",
    title: "Semantic Intent Deduplication & AI Rephrasing Prohibition",
    badgeType: "patch",
    items: [
      "Semantic Concept Deduplication: Cross-file semantic keyword analysis detects and consolidates questions testing the same core concept even when worded differently (e.g. checked vs unchecked exceptions across multiple mocks).",
      "Explicit AI Concept Rephrasing Ban: Injects strict semantic intent rules prohibiting the AI from repeating the same underlying mechanisms under different phrasing or alternative angles.",
      "High-Volume Category Navigation: Added instant filter tabs (All, Excluded, Allowed by Chance) for managing 100+ questions effortlessly without endless scrolling.",
    ],
  },
  {
    version: "v2.4.0",
    commit: "c4e2c15",
    date: "2026-09-29",
    tag: "Major",
    title: "Interactive Question Inspection & Selective Deselect/Allow Filter",
    badgeType: "major",
    items: [
      "Robust Chunk-Based PDF Parsing: Fixed extraction across continuous PDF streams, accurately capturing all questions across multi-page InterviewPal summary PDFs (including questions joined with header titles or without question marks).",
      "Interactive Question Selection / Deselection: Candidates can now review every detected question and toggle checkboxes: Excluded ( will not appear) vs. Allowed ( can appear by chance).",
      "Automatic Drawer Expansion: Uploading past PDFs automatically expands the question drawer so candidates immediately see all detected questions with live counters and status pills.",
      "Bulk Select/Deselect Actions: Added quick 'Exclude All' and 'Allow All by Chance' action buttons alongside real-time search filtering and permanent removal.",
    ],
  },
  {
    version: "v2.3.1",
    commit: "56fccbe",
    date: "2026-09-29",
    tag: "Patch",
    title: "Strict Question-Only PDF Extraction & Prompt Token Optimization",
    badgeType: "patch",
    items: [
      "Strict Question-Only Parsing: Enhanced PDF extraction with aggressive cutoff filters (reCutoffAnswerMarkers) that strip candidate responses, model answers, evaluations, and scorecards immediately at source.",
      "Question-Mark Boundary & Length Guardrails: Question strings terminate cleanly at the question mark with a hard 240-character maximum cap so paragraphs of answers never bleed into the question string.",
      "Prompt Token Optimization: formatExcludedQuestionsBlock sanitizes and truncates exclusions to concise <=220 character single lines, capped at 50 past questions to eliminate prompt bloat and conserve LLM tokens.",
      "Client-Side Privacy & Assurance: Added cleanClientQuestion sanitization on the frontend and an assurance privacy badge confirming answers and evaluations are 100% stripped.",
    ],
  },
  {
    version: "v2.3.0",
    commit: "ab2544a",
    date: "2026-09-29",
    tag: "Major",
    title: "Multi-PDF Past Question Exclusion & Anti-Repetition Filter",
    badgeType: "major",
    items: [
      "Multi-PDF Upload Section: Upload one or multiple past interview summary PDFs (or question PDFs) directly in the interview setup screen to eliminate question repetition.",
      "Automated PDF Question Extraction: High-performance server parser extracts questions from InterviewPal generated summary PDFs and generic question lists with zero manual typing.",
      "Strict Anti-Repetition AI Guardrails: Injects a critical anti-repetition directive into LLM prompts prohibiting repeating or re-asking any previously practiced questions.",
      "Full Multi-Stage Coverage: Excluded questions apply across initial question formulation, custom 20-question topic breakdowns, and adaptive Stage 2/3 follow-ups.",
      "Interactive Exclusions Manager: Real-time search filter, per-file question counts, individual question re-inclusion toggle, and persistent local storage across sessions.",
    ],
  },
  {
    version: "v2.2.0",
    commit: "e71148b",
    date: "2026-09-28",
    tag: "Feature",
    title: "Comprehensive Multi-Section In-Depth Model Answers & Formatting",
    badgeType: "minor",
    items: [
      "In-Depth Senior Model Answers: Evaluator prompt upgraded to strictly require multi-section, staff-level technical answers covering Mental Models, Under-the-Hood Mechanics, Production Blueprints, and Scalability/Failure Modes.",
      "Zero Text Clumping: Added 'white-space: pre-wrap' to .ideal-answer-box p in the results UI and .ideal-box in PDF export to cleanly preserve paragraphs, bullet points, and numbered lists.",
      "Deep Offline & Mock Fallbacks: Upgraded fallback reference answers in both Go backend and React frontend with comprehensive technical explanations for React/VDOM, Database Indexing, Caching/Redis, and High-Scale Distributed Systems.",
      "Production Study Guide Quality: Ensures candidates receive exhaustive, production-grade technical study materials for every evaluated question (including skipped questions).",
    ],
  },
  {
    version: "v2.1.0",
    commit: "8398930",
    date: "2026-09-28",
    tag: "Feature",
    title: "Global Timer Pause Across All Questions",
    badgeType: "minor",
    items: [
      "Global Timer Pause: Pausing the timer now stays active globally across ALL questions in the interview instead of resetting after each question.",
      "Persistent Preference: Global timer pause state is saved in local storage, preserving your preferred pacing (timed vs self-paced) across questions and sessions.",
      "Pre-Interview Timer Mode Toggle: Easily choose between 'Active Countdown (Timed)' or 'Paused (Untimed / Self-Paced)' on the setup screen before starting.",
      "Shortcut Key [P] & Visual Indicators: Seamlessly toggle pause/resume anytime with the [P] key or button, featuring dedicated '️ Timer Paused (Global)' status tags.",
    ],
  },
  {
    version: "v2.0.0",
    commit: "1ab05cc",
    date: "2026-09-28",
    tag: "Feature",
    title: "Customizable 20-Question Breakdown for Topic Interviews",
    badgeType: "major",
    items: [
      "Customizable Question Breakdown: Interactive steppers for Easy, Medium, Hard, Scenario-Based, and Impossible questions in Topic-Based interviews.",
      "Strict 20-Question Limit: Total question count strictly limited to 20 questions with real-time tracker, balance validator, and one-click auto-balance.",
      "System Design & Architecture Presets: Quick-select presets including 'Balanced Mix', 'System Design & Scenarios Heavy', 'Deep Internals & Scale', and 'Foundations First'.",
      "Dynamic Question Timers & Badges: Interview runner dynamically maps per-question difficulty tags, adapting timers (60s Easy, 90s Med, 120s Hard/Scenario, 150s Impossible) and hint strategies.",
      "Adaptive Difficulty Matrix: Results breakdown matrix dynamically categorizes and scores questions according to the user's chosen custom distribution.",
    ],
  },
  {
    version: "v1.9.0",
    commit: "99bb638",
    date: "2026-09-28",
    tag: "Feature",
    title: "Skipped Question Model Answers & Interactive Keystroke Changelog",
    badgeType: "major",
    items: [
      "Skipped Question Resilience: Model answers and how-to-answer strategy guides are now guaranteed to generate and display for ALL questions, including skipped or unanswered ones.",
      "Backend Evaluation Alignment: Reconciles all candidate questions with the AI response, preventing dropped questions or omitted solutions.",
      "Interactive Keystroke Changelog Modal: Press [Ctrl+Shift+Alt+I] anywhere across the app to view the complete per-push commit history and feature changelog.",
      "Question Cards Skipped Pill: Clear visual indicator distinguishing skipped questions from answered questions while preserving full reference solutions.",
    ],
  },
  {
    version: "v1.8.0",
    commit: "f371525",
    date: "2026-09-27",
    tag: "Feature",
    title: "Model Answers & How-To-Answer Strategy Guides",
    badgeType: "major",
    items: [
      "Model / Reference Answer: Added senior-level reference answers demonstrating technical depth, best practices, and production considerations for every question.",
      "How-to-Answer Strategy Guide: Step-by-step framework to approach each question in an actual interview (definition -> architecture/trade-offs -> edge cases) with crucial keywords.",
      " One-Click Copy Buttons: Added individual 'Copy Answer' and 'Copy Guide' buttons to each question card.",
      " Comprehensive PDF Export: Upgraded summary PDF generation to include questions, scores, candidate responses, critique, model answers, and strategies.",
    ],
  },
  {
    version: "v1.7.1",
    commit: "9fa8714",
    date: "2026-09-23",
    tag: "Fix",
    title: "Zero-Layout-Shift Word Highlighting & Speech Speed Recovery",
    badgeType: "patch",
    items: [
      "Zero Layout Shift: Replaced dimension-altering borders, bold font-weight jumps, and CSS transforms with glowing inline box-shadow and text-shadow (zero line wrapping or text bouncing).",
      "Speech Speed Change Session Recovery: Added session token ID (speechIdRef) and audio buffer to prevent Chrome from aborting speech on speed change.",
      "Adaptive Watchdog Pacer: Real-time interval pacing to ensure word highlights advance smoothly even if browser voices skip boundary events at non-1.0x speeds.",
    ],
  },
  {
    version: "v1.7.0",
    commit: "e648343",
    date: "2026-09-23",
    tag: "Feature",
    title: "Full Question Text Upfront with Real-Time Word Highlighting",
    badgeType: "minor",
    items: [
      "Full Question Text Loaded Upfront: Entire question text displays immediately instead of typewriter animation.",
      "Real-Time Word Highlighting: The specific word being spoken by the AI lights up in real-time and unhighlights as the AI finishes the word.",
    ],
  },
  {
    version: "v1.6.0",
    commit: "b391b05",
    date: "2026-09-23",
    tag: "Architecture",
    title: "20-Question 3-Stage Dynamic Adaptive AI Architecture",
    badgeType: "major",
    items: [
      "3-Stage Adaptive Pipeline: Core questions (Q1–10) dynamically branch into personalized follow-ups (Q11–15) and catastrophic scale scenarios (Q16–20).",
      "Silent Background Prefetching: Silently transmits answers after Q5 and Q10 to generate adaptive questions without blocking the candidate.",
    ],
  },
  {
    version: "v1.5.2",
    commit: "a8a5a0d",
    date: "2026-09-23",
    tag: "Enhancement",
    title: "Dynamic Groq Model Discovery & OpenAI GPT-OSS-120B",
    badgeType: "patch",
    items: [
      "Dynamic Groq Model Discovery: Real-time inspection of active Groq models with priority for openai/gpt-oss-120b, gpt-oss-20b, qwen, and llama.",
    ],
  },
  {
    version: "v1.5.1",
    commit: "7762958",
    date: "2026-09-23",
    tag: "Fix",
    title: "Full Viewport Vertical Scrollability Fix",
    badgeType: "patch",
    items: [
      "Full Viewport Scrollability Fix: Removed rigid overflow: hidden, enabled smooth vertical scrolling for smaller screens, fixed footer sizing and sticky cutoffs.",
    ],
  },
  {
    version: "v1.5.0",
    commit: "8b4d7bf",
    date: "2026-09-23",
    tag: "Feature",
    title: "Groq Cloud LLM Integration (14,400 Free Reqs/Day)",
    badgeType: "minor",
    items: [
      "Groq Cloud API Integration: Added 14,400 free requests/day via Groq Cloud LLM engine with automatic multi-model failover to Google Gemini.",
    ],
  },
  {
    version: "v1.4.0",
    commit: "ea5230c",
    date: "2026-09-23",
    tag: "Integration",
    title: "System Design Simulator Integration",
    badgeType: "minor",
    items: [
      "System Design Simulator Integration: Prominently linked and promoted the interactive System Design Simulator across Home, Interviewer, and Results pages.",
    ],
  },
  {
    version: "v1.3.0",
    commit: "07f3e49",
    date: "2026-09-23",
    tag: "Feature",
    title: "Webcam Mock Feed, STAR Hints Drawer & Fluency Metrics",
    badgeType: "minor",
    items: [
      "Webcam Mock Video Feed: Live picture-in-picture webcam toggle with recording badge.",
      "STAR Framework & Hints Drawer: Contextual question hints and structured answer frameworks.",
      "Answer Fluency Metrics: Word counter with depth feedback (Brief / Good / Detailed).",
      "Difficulty Performance Matrix: Categorized scoring across Easy, Medium, Hard, Scenario, and Adaptive levels.",
    ],
  },
  {
    version: "v1.2.0",
    commit: "56152e9",
    date: "2026-09-23",
    tag: "Feature",
    title: "Question Timers by Difficulty & Narrator Speed Controls",
    badgeType: "minor",
    items: [
      "Question Timers by Difficulty: Dynamic timers (Easy: 60s, Medium: 90s, Hard: 120s, Impossible: 150s) with auto-submission and warning threshold.",
      "Narrator Speed Controls: Speed toggle pills (0.75x, 1.0x, 1.25x, 1.5x, 1.75x) persisted in local storage.",
    ],
  },
  {
    version: "v1.1.0",
    commit: "1e6873d",
    date: "2026-09-23",
    tag: "Feature",
    title: "Topic-Based 15-Question Interview Mode",
    badgeType: "minor",
    items: [
      "Topic-Based Interview Mode: 15-question customized technical interview based on user-entered topics/skills (e.g. Java, Docker, AWS, React, Distributed Systems).",
    ],
  },
  {
    version: "v1.0.5",
    commit: "3188055",
    date: "2026-09-21",
    tag: "Optimization",
    title: "Latency Optimization & Clear Diagnostics",
    badgeType: "patch",
    items: [
      "Latency Optimization: Removed legacy AWS delays and added clear API key missing diagnostics with human-readable error messages.",
    ],
  },
  {
    version: "v1.0.4",
    commit: "c0343cf",
    date: "2026-09-21",
    tag: "Config",
    title: "Render Service Naming for Clean Domain",
    badgeType: "patch",
    items: [
      "Domain Customization: Configured clean frontend service naming for onrender.com deployment.",
    ],
  },
  {
    version: "v1.0.3",
    commit: "438c9d5",
    date: "2026-09-21",
    tag: "Fix",
    title: "Gitignore Fix & Frontend Component Tracking",
    badgeType: "patch",
    items: [
      "Git Tracking Fixes: Corrected .gitignore patterns and tracked interview components.",
    ],
  },
  {
    version: "v1.0.2",
    commit: "5c5167b",
    date: "2026-09-21",
    tag: "Deploy",
    title: "Render Blueprint Specification Update",
    badgeType: "patch",
    items: [
      "Render Blueprint Spec: Updated render.yaml to match official Render blueprint specifications.",
    ],
  },
  {
    version: "v1.0.1",
    commit: "dc15863",
    date: "2026-09-21",
    tag: "Deploy",
    title: "Render Static Site Plan & Type Fix",
    badgeType: "patch",
    items: [
      "Static Site Configuration: Fixed render.yaml static site runtime and plan settings.",
    ],
  },
  {
    version: "v1.0.0",
    commit: "2068492",
    date: "2026-09-21",
    tag: "Release",
    title: "Initial Launch of InterviewPal",
    badgeType: "major",
    items: [
      "Initial Launch: Complete AI mock interview platform with resume parsing, job description matching, voice recognition, and PDF evaluation.",
    ],
  },
];

const ChangelogModal = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    const handleKeyDown = (e) => {
      // Secret keystroke: Ctrl + Shift + Alt + I
      const isCtrl = e.ctrlKey || e.metaKey;
      const isShift = e.shiftKey;
      const isAlt = e.altKey;
      const isI = e.key?.toLowerCase() === "i" || e.code === "KeyI";

      if (isCtrl && isShift && isAlt && isI) {
        e.preventDefault();
        setIsOpen((prev) => !prev);
        return;
      }

      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const filteredReleases = RELEASES.filter((r) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.version.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      r.commit.toLowerCase().includes(q) ||
      r.items.some((item) => item.toLowerCase().includes(q))
    );
  });

  if (!isOpen) return null;

  return (
    <div className="changelog-overlay" onClick={() => setIsOpen(false)}>
      <div className="changelog-modal" onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div className="changelog-header">
          <div className="header-info">
            <h2>InterviewPal Per-Push Changelog</h2>
            <p>
              Full commit-by-commit version history tracking all deployed updates and features.
            </p>
          </div>
          <div className="header-actions">
            <button
              type="button"
              className="close-btn"
              onClick={() => setIsOpen(false)}
              title="Close"
            >
              
            </button>
          </div>
        </div>

        {/* Quick Stats Toolbar */}
        <div className="changelog-toolbar">
          <div className="changelog-stats">
            <div className="stat-pill">
              <span className="stat-num">{RELEASES.length}</span>
              <span className="stat-label">Total Pushes</span>
            </div>
            <div className="stat-pill highlight">
              <span className="stat-num">{RELEASES[0].version}</span>
              <span className="stat-label">Current Version</span>
            </div>
            <div className="stat-pill live">
              <span className="stat-indicator"></span>
              <span className="stat-label">Live On Render</span>
            </div>
          </div>

          <div className="search-box">
            <input
              type="text"
              placeholder="Filter changes (e.g., speed, groq, timer, answers)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="clear-search"
                onClick={() => setSearchQuery("")}
              >
                
              </button>
            )}
          </div>
        </div>

        {/* Timeline of Commits & Versions */}
        <div className="changelog-timeline">
          {filteredReleases.map((release, idx) => (
            <div key={idx} className={`timeline-card ${release.badgeType}`}>
              <div className="card-top-row">
                <div className="version-group">
                  <span className="ver-badge">{release.version}</span>
                  <span className="commit-tag">#{release.commit}</span>
                  <span className="date-tag">{release.date}</span>
                </div>
                <span className={`type-tag ${release.badgeType}`}>
                  {release.tag}
                </span>
              </div>

              <h3 className="card-title">{release.title}</h3>

              <ul className="changes-list">
                {release.items.map((item, itemIdx) => (
                  <li key={itemIdx}>{item}</li>
                ))}
              </ul>
            </div>
          ))}

          {filteredReleases.length === 0 && (
            <div className="no-results-box">
              <p>No changes matching "{searchQuery}" found.</p>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="changelog-footer">
          <span className="private-note">Private Release Log</span>
          <button
            type="button"
            className="modal-done-btn"
            onClick={() => setIsOpen(false)}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ChangelogModal;
