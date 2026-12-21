import { useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import {
  evaluateAllAnswersAPI,
  generateAdaptiveQuestionsAPI,
  submitCandidateAnswersAPI,
  rememberQuestionsAPI,
} from "../../services/api";
import {
  rememberQuestionsDirectly,
  getOrCreateClientId,
} from "../../utils/questionMemory";
import {
  handleLiveAutoCorrect,
  correctFullText,
} from "../../utils/autocorrect";
import { downloadQuestionsPdf } from "../../utils/questionExport";
import { getGuestSessionAllowance } from "../../utils/guestTelemetry";
import "./Interviewer.css";
import DSAWorkspaceModal from "../DSA/DSAWorkspaceModal";
import { Box, Paper, Typography, Button, Chip, LinearProgress, Snackbar, Alert, IconButton } from "@mui/material";
import { useThemeMode } from "../../context/ThemeContext";


const MicIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </svg>
);

const StopIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <rect x="9" y="9" width="6" height="6" />
  </svg>
);

const TimerIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);

const VolumeIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07" />
  </svg>
);

const PauseIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="6" y="4" width="4" height="16" />
    <rect x="14" y="4" width="4" height="16" />
  </svg>
);

const PlayIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polygon points="5 3 19 12 5 21 5 3" />
  </svg>
);

const VideoCameraIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <polygon points="23 7 16 12 23 17 23 7" />
    <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
  </svg>
);

const VideoCameraOffIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2m4 0h5a2 2 0 0 1 2 2v3m4-4l-7 5 7 5V7z" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
);

const LightBulbIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="9" y1="18" x2="15" y2="18" />
    <line x1="10" y1="22" x2="14" y2="22" />
    <path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14" />
  </svg>
);

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 1.75];

const PERSONAS = {
  faang: {
    id: "faang",
    name: "FAANG Bar Raiser",
    role: "Principal Architect",
    avatarClass: "persona-faang",
    color: "#8b5cf6",
    tagline: "Rigorous standards, deep system design, and high technical bar.",
  },
  startup: {
    id: "startup",
    name: "Tech Startup CTO",
    role: "Pragmatic Builder",
    avatarClass: "persona-startup",
    color: "#06b6d4",
    tagline: "High speed, practical problem-solving, and production execution.",
  },
  mentor: {
    id: "mentor",
    name: "Engineering Mentor",
    role: "Senior Staff Lead",
    avatarClass: "persona-mentor",
    color: "#10b981",
    tagline: "Constructive feedback, supportive coaching, and collaborative probing.",
  },
};

const getQuestionMeta = (index, total, difficulties = [], customTimers = null) => {
  const easyTime = customTimers?.easy || 60;
  const medTime = customTimers?.medium || 90;
  const hardTime = customTimers?.hard || 120;
  const scenTime = customTimers?.scenario || 120;
  const impTime = customTimers?.impossible || 150;

  // If custom questionDifficulties provided from topic interview
  if (difficulties && difficulties[index]) {
    const diff = difficulties[index].toLowerCase();
    if (diff.includes("easy")) {
      return {
        level: "Easy",
        stage: "Core Fundamentals",
        time: easyTime,
        badgeClass: "badge-easy",
      };
    }
    if (diff.includes("medium")) {
      return {
        level: "Medium",
        stage: "Practical Concepts",
        time: medTime,
        badgeClass: "badge-medium",
      };
    }
    if (diff.includes("hard")) {
      return {
        level: "Hard",
        stage: "Deep Internals & Concurrency",
        time: hardTime,
        badgeClass: "badge-hard",
      };
    }
    if (diff.includes("scenario")) {
      return {
        level: "Scenario-Based",
        stage: "System Design & Architecture",
        time: scenTime,
        badgeClass: "badge-scenario",
      };
    }
    if (diff.includes("impossible")) {
      return {
        level: "Impossible",
        stage: "Catastrophic Scale & Consensus",
        time: impTime,
        badgeClass: "badge-impossible",
      };
    }
  }

  // Fallback for resume/adaptive multi-stage interview
  if (total >= 16 || index >= 10) {
    if (index < 3)
      return { level: "Easy", stage: "Stage 1: Core Fundamentals", time: easyTime, badgeClass: "badge-easy" };
    if (index < 6)
      return { level: "Medium", stage: "Stage 1: Practical Concepts", time: medTime, badgeClass: "badge-medium" };
    if (index < 9)
      return { level: "Hard", stage: "Stage 1: Internals & Concurrency", time: hardTime, badgeClass: "badge-hard" };
    if (index === 9)
      return { level: "Scenario", stage: "Stage 1: Practical Problem Solving", time: scenTime, badgeClass: "badge-scenario" };
    if (index < 15)
      return { level: "Adaptive Probing", stage: "Stage 2: Personalized Follow-Up", time: scenTime, badgeClass: "badge-adaptive" };
    return { level: "Adaptive High-Scale", stage: "Stage 3: Advanced Architecture", time: impTime, badgeClass: "badge-impossible" };
  }
  if (total === 15) {
    if (index < 3)
      return { level: "Easy", stage: "Fundamentals", time: easyTime, badgeClass: "badge-easy" };
    if (index < 6)
      return { level: "Medium", stage: "Trade-offs", time: medTime, badgeClass: "badge-medium" };
    if (index < 9)
      return { level: "Hard", stage: "Internals", time: hardTime, badgeClass: "badge-hard" };
    if (index < 12)
      return { level: "Impossible", stage: "High Scale", time: impTime, badgeClass: "badge-impossible" };
    if (index === 12)
      return { level: "Scenario (Easy)", stage: "Scenario", time: easyTime, badgeClass: "badge-easy" };
    if (index === 13)
      return { level: "Scenario (Medium)", stage: "Scenario", time: medTime, badgeClass: "badge-medium" };
    return { level: "Scenario (Hard)", stage: "Scenario", time: hardTime, badgeClass: "badge-hard" };
  }
  const ratio = index / Math.max(1, total - 1);
  if (ratio < 0.25)
    return { level: "Easy", stage: "Fundamentals", time: easyTime, badgeClass: "badge-easy" };
  if (ratio < 0.5)
    return { level: "Medium", stage: "Trade-offs", time: medTime, badgeClass: "badge-medium" };
  if (ratio < 0.75)
    return { level: "Hard", stage: "Internals", time: hardTime, badgeClass: "badge-hard" };
  return { level: "Impossible", stage: "High Scale", time: impTime, badgeClass: "badge-impossible" };
};

const getQuestionHint = (level) => {
  if (level.includes("Adaptive Probing")) {
    return {
      title: "Adaptive Follow-Up Tips",
      tips: [
        "Connect your response back to concepts you mentioned earlier to show consistent mastery.",
        "Defend your architectural decisions with specific trade-offs rather than absolute statements.",
        "Acknowledge known limitations or failure modes of the tools/patterns you recommended.",
      ],
    };
  }
  if (level.includes("Adaptive High-Scale")) {
    return {
      title: " Catastrophic Production Scale & Resiliency",
      tips: [
        "Assume high throughput (100k+ RPS), cross-region latency, and partial infrastructure outages.",
        "Incorporate backpressure, circuit breakers, idempotency tokens, and dead letter queues.",
        "Defend your choice on CAP theorem (strong consistency vs eventual availability).",
      ],
    };
  }
  if (level.includes("Easy")) {
    return {
      title: " Foundational Concept Tips",
      tips: [
        "State the exact definition or mental model clearly in your opening sentence.",
        "Provide a concrete 1-2 sentence real-world example or standard library feature.",
        "Clarify where this feature lives in runtime memory (e.g. heap vs. stack, event loop, scope).",
      ],
    };
  }
  if (level.includes("Medium")) {
    return {
      title: " Practical Application & Trade-Offs",
      tips: [
        "Explain when to use this approach versus common alternatives (trade-offs).",
        "Mention typical edge cases, null pointer handling, or standard exception patterns.",
        "Highlight performance considerations (time complexity, caching, indexing).",
      ],
    };
  }
  if (level.includes("Hard")) {
    return {
      title: " Deep Internals & Concurrency",
      tips: [
        "Discuss internal mechanics (under-the-hood data structures, garbage collection, thread pools).",
        "Address race conditions, thread safety, locks, or distributed consistency.",
        "Mention observability signals you would monitor in production (metrics, p99 latency).",
      ],
    };
  }
  if (level.includes("Impossible")) {
    return {
      title: " Architecture & Catastrophic Scale",
      tips: [
        "Approach the problem assuming 100k+ RPS, multi-region failover, and partial outages.",
        "Evaluate CAP theorem trade-offs (Consistency vs Availability under partitions).",
        "Incorporate backpressure, circuit breakers, caching tiers, and idempotency keys.",
      ],
    };
  }
  return {
    title: " STAR Method Framework",
    tips: [
      "Situation: Briefly describe the business context and symptom.",
      "Task: Identify the core constraint and what you needed to solve.",
      "Action: Detail your technical investigation and concrete fix.",
      "Result: Share the quantifiable outcome, metrics, and preventative guardrails.",
    ],
  };
};


const formatTime = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

const FALLBACK_BATCH_1 = [
  "Explain how you would handle database transaction rollbacks and data consistency across distributed services.",
  "What is the difference between optimistic and pessimistic locking, and when would you choose one over the other?",
  "How do you identify and mitigate memory leaks or connection pool exhaustion in high-throughput backend applications?",
  "Describe your strategy for securing RESTful APIs against common vulnerabilities like CSRF, SSRF, and injection.",
  "Walk through how you design an idempotent payment or order processing endpoint.",
];

const FALLBACK_BATCH_2 = [
  "How would you architect a rate-limiting service capable of handling 500,000 requests per second with sub-5ms latency?",
  "Explain how you handle cache stampede (thundering herd) and cache penetration in a multi-tier caching system.",
  "Walk through a time you debugged a catastrophic cascading failure or connection exhaustion in production.",
  "How would you design zero-downtime database schema migrations for a mission-critical table with 100M+ rows?",
  "Evaluate the CAP theorem trade-offs between Apache Kafka, RabbitMQ, and AWS SQS for event-driven architectures.",
];

// Helper to parse question text into word & whitespace tokens with character index ranges
const parseQuestionTokens = (text) => {
  if (!text) return { tokens: [], wordsCount: 0 };
  const regex = /(\s+)|(\S+)/g;
  const tokens = [];
  let match;
  let wordIndex = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match[1]) {
      tokens.push({
        text: match[1],
        isWord: false,
        startIndex: match.index,
        endIndex: match.index + match[1].length,
      });
    } else if (match[2]) {
      tokens.push({
        text: match[2],
        isWord: true,
        wordIndex: wordIndex++,
        startIndex: match.index,
        endIndex: match.index + match[2].length,
      });
    }
  }
  return { tokens, wordsCount: wordIndex };
};

const Interviewer = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { mode, toggleTheme, isDark } = useThemeMode();
  const result = location.state?.result;
  const noRepeatedQuestions = location.state?.result?.noRepeatedQuestions !== false;
  const [excludedQuestions, setExcludedQuestions] = useState(() => {
    let saved = [];
    try {
      const stored = localStorage.getItem("interview_pal_excluded_questions");
      saved = stored ? JSON.parse(stored) : [];
    } catch {}
    return Array.from(new Set([...(result?.excludedQuestions || []), ...(Array.isArray(saved) ? saved : [])]));
  });

  // Dynamic question pool initialized with initial questions (e.g. 10 core questions)
  const [questions, setQuestions] = useState(() => result?.possibleQuestions || []);
  const [adaptiveBatch1, setAdaptiveBatch1] = useState(null);
  const [adaptiveBatch2, setAdaptiveBatch2] = useState(null);
  const [isFetchingAdaptive, setIsFetchingAdaptive] = useState(false);
  const [adaptiveNotice, setAdaptiveNotice] = useState("");
  const isFetchingBatch1Ref = useRef(false);
  const isFetchingBatch2Ref = useRef(false);
  const pendingBatch1PromiseRef = useRef(null);
  const pendingBatch2PromiseRef = useRef(null);

  const [questionIndex, setQuestionIndex] = useState(0);
  const [activeWordIndex, setActiveWordIndex] = useState(-1);
  const boundaryFiredRef = useRef(false);
  const fallbackIntervalRef = useRef(null);
  const speechIdRef = useRef(0);

  const [answer, setAnswer] = useState("");
  const [listening, setListening] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [answers, setAnswers] = useState([]);
  const [loadingEval, setLoadingEval] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const finalTranscriptRef = useRef("");
  const [hasStarted, setHasStarted] = useState(() => {
    return Boolean(location.state?.result?.hasStarted || location.state?.result?.strictMode);
  });
  const [showDSAModal, setShowDSAModal] = useState(false);

  // Sync questions if result arrives or updates
  useEffect(() => {
    if (result?.possibleQuestions && result.possibleQuestions.length > 0 && questions.length === 0) {
      setQuestions(result.possibleQuestions);
    }
  }, [result]);

  useEffect(() => {
    if (!questions.length || !noRepeatedQuestions) return;
    rememberQuestionsDirectly(questions, rememberQuestionsAPI).then((updated) => {
      setExcludedQuestions(updated);
    });
  }, [questions, noRepeatedQuestions]);

  useEffect(() => {
    try {
      localStorage.setItem("interview_pal_excluded_questions", JSON.stringify(excludedQuestions));
    } catch (error) {
      console.warn("Could not save local interview question memory:", error);
    }
  }, [excludedQuestions]);

  const getInterviewContext = () => {
    if (result?.topics) return `Topics / Focus Areas: ${result.topics}`;
    const parts = [];
    if (result?.jobDescription) parts.push(`Job Description:\n${result.jobDescription.slice(0, 1500)}`);
    if (result?.matchedSkills?.length) parts.push(`Matched Skills: ${result.matchedSkills.join(", ")}`);
    if (result?.missingSkills?.length) parts.push(`Missing Skills: ${result.missingSkills.join(", ")}`);
    return parts.join("\n\n") || "Full Stack & Distributed Systems Engineering";
  };

  // Narrator Speed State (Persisted in localStorage)
  const [narratorSpeed, setNarratorSpeed] = useState(() => {
    const saved = localStorage.getItem("interview_narrator_speed");
    return saved ? parseFloat(saved) : 1.0;
  });

  // Persona State (faang | startup | mentor)
  const [persona, setPersona] = useState(() => {
    return localStorage.getItem("interview_persona") || "faang";
  });

  // Question Timer State (Global pause across all questions)
  const [timeLeft, setTimeLeft] = useState(60);
  const [totalTime, setTotalTime] = useState(60);
  const [isTimerPaused, setIsTimerPaused] = useState(() => {
    if (location.state?.result?.strictMode) return false;
    return localStorage.getItem("interview_timer_paused_global") === "true";
  });

  const toggleTimerPause = () => {
    if (strictMode) return;
    setIsTimerPaused((prev) => {
      const next = !prev;
      localStorage.setItem("interview_timer_paused_global", next.toString());
      return next;
    });
  };

  // Webcam Mock Video State
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef(null);

  // Hints Drawer State
  const [showHint, setShowHint] = useState(false);

  // Speed-Typing Auto-Correct State (Persisted in localStorage)
  const textareaRef = useRef(null);
  const typoTimerRef = useRef(null);
  const [autoCorrectEnabled, setAutoCorrectEnabled] = useState(() => {
    const saved = localStorage.getItem("interview_pal_autocorrect");
    return saved !== null ? JSON.parse(saved) : true;
  });
  const [typoFeedback, setTypoFeedback] = useState("");

  const toggleAutoCorrect = () => {
    setAutoCorrectEnabled((prev) => {
      const next = !prev;
      localStorage.setItem("interview_pal_autocorrect", JSON.stringify(next));
      return next;
    });
  };

  const handleManualFixTypos = () => {
    if (!answer || !answer.trim()) return;
    const { correctedText, fixesCount } = correctFullText(answer);
    if (fixesCount > 0 || correctedText !== answer) {
      setAnswer(correctedText);
      setTypoFeedback(`Fixed ${fixesCount} typo${fixesCount === 1 ? "" : "s"}!`);
    } else {
      setTypoFeedback("No typos found!");
    }
    if (typoTimerRef.current) clearTimeout(typoTimerRef.current);
    typoTimerRef.current = setTimeout(() => setTypoFeedback(""), 3200);
  };

  const [supportsSpeech, setSupportsSpeech] = useState(true);

  const recognitionRef = useRef(null);
  const synthRef = useRef(window.speechSynthesis);
  const handleNextRef = useRef(null);

  const strictMode = Boolean(result?.strictMode);
  const requireCamera = Boolean(result?.requireCamera);
  const candidateName = result?.candidateName || "";
  const candidateEmail = result?.candidateEmail || "";
  const sessionId = result?.sessionId || "";
  const questionTimers = result?.questionTimers || {
    easy: 60,
    medium: 90,
    hard: 120,
    scenario: 120,
    impossible: 150,
  };
  const currentQuestion =
    questions.length > 0 ? questions[questionIndex] : "Tell me about yourself.";
  const totalQuestionsCount = questions.length > 0 ? questions.length : 20;

  const questionDifficulties = result?.questionDifficulties || [];
  const isCustomDistribution = Boolean(result?.isCustomDistribution || result?.questionDifficulties?.length);

  const questionMeta = getQuestionMeta(questionIndex, questions.length, questionDifficulties, questionTimers);
  const activePersona = PERSONAS[persona] || PERSONAS.faang;

  useEffect(() => {
    if (!result && !isProcessing) {
      navigate("/", { replace: true });
      return;
    }

    const hasUserToken = Boolean(localStorage.getItem("token") || localStorage.getItem("interview_pal_user_token"));
    if (!strictMode && !hasUserToken && getGuestSessionAllowance() <= 0) {
      navigate("/", { replace: true, state: { limitReached: true } });
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSupportsSpeech(false);
      setErrorMsg(
        "Your browser doesn't support Voice recognition. Please type your answers.",
      );
    }
  }, [result, navigate, isProcessing]);

  // Synchronize timer whenever questionIndex changes (Preserves global pause state)
  useEffect(() => {
    const meta = getQuestionMeta(questionIndex, questions.length, questionDifficulties, questionTimers);
    setTotalTime(meta.time);
    setTimeLeft(meta.time);
    setShowHint(false);
  }, [questionIndex, questions.length, questionDifficulties, questionTimers]);

  // Strict Mode Proctoring States
  const [tabWarnings, setTabWarnings] = useState(0);
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [violationReason, setViolationReason] = useState("");
  const [isTerminated, setIsTerminated] = useState(false);
  const lastViolationTimeRef = useRef(0);

  // Anti-Cheat: Clipboard Restriction Feedback
  const [clipboardWarning, setClipboardWarning] = useState("");
  const clipboardTimerRef = useRef(null);

  const triggerClipboardWarning = useCallback((message) => {
    setClipboardWarning(message);
    if (clipboardTimerRef.current) clearTimeout(clipboardTimerRef.current);
    clipboardTimerRef.current = setTimeout(() => setClipboardWarning(""), 3500);
  }, []);

  // Unified Proctoring Violation Handler (with 1.5s debounce to prevent duplicate strikes)
  const recordViolation = useCallback((reason) => {
    if (!strictMode || !hasStarted || isTerminated || loadingEval || isProcessing) return;

    const now = Date.now();
    if (now - lastViolationTimeRef.current < 1500) {
      return; // Ignore rapid duplicate events triggered by single window switch
    }
    lastViolationTimeRef.current = now;

    setTabWarnings((prev) => {
      const next = prev + 1;
      setViolationReason(reason);

      if (next >= 3) {
        setIsTerminated(true);
        stopSpeech();
        try {
          recognitionRef.current?.stop();
        } catch (e) {}
        setListening(false);
        setShowWarningModal(false);

        if (sessionId) {
          submitCandidateAnswersAPI({
            sessionId,
            candidateName: candidateName || "Anonymous Candidate",
            candidateEmail,
            answers,
            tabWarnings: 3,
            status: "terminated_proctor_violation",
          }).catch((err) => console.warn("Failed to submit terminated assessment:", err));
        }
      } else {
        setShowWarningModal(true);
      }
      return next;
    });
  }, [strictMode, hasStarted, isTerminated, loadingEval, isProcessing, sessionId, candidateName, candidateEmail, answers]);

  // Request Fullscreen immediately if strictMode is active
  useEffect(() => {
    if (strictMode && hasStarted && !isTerminated) {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    }
  }, [strictMode, hasStarted, isTerminated]);

  // Anti-Cheat Proctoring: Tab Switches, Focus Loss, Fullscreen, and Copy/Paste/Right-Click Locks
  useEffect(() => {
    if (!strictMode || !hasStarted || isTerminated || loadingEval || isProcessing) return;

    // 1. Tab switch or window minimization
    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation("Tab switch or browser window minimized");
      }
    };

    // 2. Window blur (detects dragging to one side, clicking another application, split screen, second monitor)
    const handleWindowBlur = () => {
      setTimeout(() => {
        if (!document.hasFocus() || document.hidden) {
          recordViolation("Window focus lost (Split-screen or clicked outside browser)");
        }
      }, 100);
    };

    // 3. Exiting Fullscreen Mode
    const handleFullscreenChange = () => {
      const isFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (!isFullscreen) {
        recordViolation("Exited Fullscreen Mode (Fullscreen is strictly required)");
      }
    };

    // 4. Disable Copy, Cut, Paste globally
    const handleGlobalCopy = (e) => {
      e.preventDefault();
      triggerClipboardWarning(" Copying is disabled in Proctored Mode.");
    };

    const handleGlobalCut = (e) => {
      e.preventDefault();
      triggerClipboardWarning(" Cutting is disabled in Proctored Mode.");
    };

    const handleGlobalPaste = (e) => {
      e.preventDefault();
      triggerClipboardWarning(" Pasting is disabled in Proctored Mode. Answers must be typed or spoken.");
    };

    // 5. Disable Right-Click Context Menu globally
    const handleGlobalContextMenu = (e) => {
      e.preventDefault();
      triggerClipboardWarning(" Right-click context menu is disabled in Proctored Mode.");
    };

    // 6. Block Copy/Paste Keyboard Shortcuts (Ctrl+C, Ctrl+V, Ctrl+X, Shift+Insert, Ctrl+Insert)
    const handleGlobalKeyDown = (e) => {
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      const key = e.key?.toLowerCase();

      if (isCtrlOrMeta && (key === "c" || key === "v" || key === "x" || key === "insert")) {
        e.preventDefault();
        e.stopPropagation();
        const action = key === "v" ? "Paste (Ctrl+V)" : key === "c" || key === "insert" ? "Copy (Ctrl+C)" : "Cut (Ctrl+X)";
        triggerClipboardWarning(` ${action} shortcut is disabled in Proctored Mode.`);
        return;
      }

      if (e.shiftKey && key === "insert") {
        e.preventDefault();
        e.stopPropagation();
        triggerClipboardWarning(" Paste (Shift+Insert) shortcut is disabled in Proctored Mode.");
        return;
      }
    };

    // 7. Block Drag and Drop text insertion
    const handleGlobalDrop = (e) => {
      e.preventDefault();
      triggerClipboardWarning(" Drag & Drop text insertion is disabled in Proctored Mode.");
    };

    const handleGlobalDragOver = (e) => {
      e.preventDefault();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("copy", handleGlobalCopy, true);
    document.addEventListener("cut", handleGlobalCut, true);
    document.addEventListener("paste", handleGlobalPaste, true);
    document.addEventListener("contextmenu", handleGlobalContextMenu, true);
    document.addEventListener("drop", handleGlobalDrop, true);
    document.addEventListener("dragover", handleGlobalDragOver, true);
    window.addEventListener("keydown", handleGlobalKeyDown, true);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      document.removeEventListener("copy", handleGlobalCopy, true);
      document.removeEventListener("cut", handleGlobalCut, true);
      document.removeEventListener("paste", handleGlobalPaste, true);
      document.removeEventListener("contextmenu", handleGlobalContextMenu, true);
      document.removeEventListener("drop", handleGlobalDrop, true);
      document.removeEventListener("dragover", handleGlobalDragOver, true);
      window.removeEventListener("keydown", handleGlobalKeyDown, true);
    };
  }, [strictMode, hasStarted, isTerminated, loadingEval, isProcessing, recordViolation, triggerClipboardWarning]);

  // Parse question tokens for word-level highlighting
  const { tokens, wordsCount } = useMemo(
    () => parseQuestionTokens(currentQuestion),
    [currentQuestion]
  );

  const stopSpeech = () => {
    speechIdRef.current++;
    if (fallbackIntervalRef.current) {
      clearInterval(fallbackIntervalRef.current);
      fallbackIntervalRef.current = null;
    }
    synthRef.current?.cancel();
    setAiSpeaking(false);
    setActiveWordIndex(-1);
  };

  const speakQuestion = (text, speed) => {
    if (!text) return () => {};

    // 1. Invalidate any ongoing speech session so late cancel callbacks are ignored
    const currentId = ++speechIdRef.current;

    // 2. Clear any lingering fallback intervals
    if (fallbackIntervalRef.current) {
      clearInterval(fallbackIntervalRef.current);
      fallbackIntervalRef.current = null;
    }

    if (!synthRef.current) {
      setAiSpeaking(true);
      setActiveWordIndex(0);
      const timer = setTimeout(() => {
        if (speechIdRef.current === currentId) {
          setAiSpeaking(false);
          setActiveWordIndex(-1);
        }
      }, 1500);
      return () => clearTimeout(timer);
    }

    // Cancel old speech cleanly & wake up synth if paused
    synthRef.current.cancel();
    if (synthRef.current.paused) {
      synthRef.current.resume();
    }
    setAiSpeaking(true);
    setActiveWordIndex(0);
    boundaryFiredRef.current = false;

    // Direct token parsing from text to guarantee synchronous alignment
    const { tokens: parsedTokens } = parseQuestionTokens(text);
    const wordTokens = parsedTokens.filter((t) => t.isWord);
    const totalWords = wordTokens.length;
    const msPerWord = Math.max(110, Math.round(320 / speed));

    // 90ms buffer to allow Chromium speech audio queue to reset cleanly after cancel()
    const startTimer = setTimeout(() => {
      if (speechIdRef.current !== currentId) return;

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-US";
      utterance.rate = speed;

      let currentWordPointer = 0;
      let lastAdvanceTime = Date.now();

      utterance.onboundary = (event) => {
        if (speechIdRef.current !== currentId) return;
        boundaryFiredRef.current = true;

        if (!event.name || event.name === "word") {
          const charIdx = event.charIndex;
          if (typeof charIdx === "number") {
            for (let i = 0; i < totalWords; i++) {
              const isLast = i === totalWords - 1;
              const nextStart = isLast ? Infinity : wordTokens[i + 1].startIndex;
              if (charIdx >= wordTokens[i].startIndex && charIdx < nextStart) {
                currentWordPointer = i;
                lastAdvanceTime = Date.now();
                setActiveWordIndex(wordTokens[i].wordIndex);
                break;
              }
            }
          }
        }
      };

      utterance.onend = () => {
        if (speechIdRef.current !== currentId) return;
        setAiSpeaking(false);
        setActiveWordIndex(-1);
        if (fallbackIntervalRef.current) {
          clearInterval(fallbackIntervalRef.current);
          fallbackIntervalRef.current = null;
        }
      };

      utterance.onerror = (e) => {
        if (speechIdRef.current !== currentId) return;
        // In Chromium, switching rate or utterance quickly emits 'interrupted' or 'canceled'
        if (e.error === "interrupted" || e.error === "canceled") {
          return;
        }
        setAiSpeaking(false);
        setActiveWordIndex(-1);
        if (fallbackIntervalRef.current) {
          clearInterval(fallbackIntervalRef.current);
          fallbackIntervalRef.current = null;
        }
      };

      synthRef.current.speak(utterance);
      if (synthRef.current.paused) {
        synthRef.current.resume();
      }

      // Active Watchdog Pacer:
      // Guarantees words keep highlighting smoothly even if browser TTS skips onboundary events at high/custom speeds
      fallbackIntervalRef.current = setInterval(() => {
        if (speechIdRef.current !== currentId) {
          clearInterval(fallbackIntervalRef.current);
          return;
        }

        if (!synthRef.current?.speaking && !synthRef.current?.pending) {
          setAiSpeaking(false);
          setActiveWordIndex(-1);
          clearInterval(fallbackIntervalRef.current);
          fallbackIntervalRef.current = null;
          return;
        }

        if (Date.now() - lastAdvanceTime >= msPerWord && currentWordPointer < totalWords - 1) {
          currentWordPointer++;
          lastAdvanceTime = Date.now();
          setActiveWordIndex(wordTokens[currentWordPointer].wordIndex);
        }
      }, 70);
    }, 90);

    return () => {
      clearTimeout(startTimer);
      if (fallbackIntervalRef.current) {
        clearInterval(fallbackIntervalRef.current);
        fallbackIntervalRef.current = null;
      }
    };
  };


  // Question Speech Synthesis effect (All text loaded immediately, word highlights as spoken)
  useEffect(() => {
    if (!currentQuestion || !hasStarted) return;

    setAnswer("");
    setTypoFeedback("");
    const cancelTimeout = speakQuestion(currentQuestion, narratorSpeed);

    return () => {
      cancelTimeout?.();
      stopSpeech();
    };
  }, [currentQuestion, questionIndex, hasStarted]);


  // Clean up webcam stream on unmount
  useEffect(() => {
    return () => {
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Attach camera stream when camera toggled on
  useEffect(() => {
    if (isCameraOn && videoRef.current && !videoRef.current.srcObject) {
      navigator.mediaDevices
        ?.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
          audio: false,
        })
        .then((stream) => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        })
        .catch((err) => {
          console.warn("Camera stream error:", err);
          setIsCameraOn(false);
          setCameraError("Camera unavailable or permission denied");
        });
    }
  }, [isCameraOn]);

  // Auto-start camera if mandatory in proctored session
  useEffect(() => {
    if (requireCamera && hasStarted && !isTerminated && !isCameraOn) {
      setIsCameraOn(true);
    }
  }, [requireCamera, hasStarted, isTerminated, isCameraOn]);

  const toggleCamera = async () => {
    if (isCameraOn) {
      if (requireCamera) {
        triggerClipboardWarning("Live camera monitoring is mandatory for this assessment as configured by the interviewer.");
        return;
      }
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      setIsCameraOn(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
          audio: false,
        });
        setIsCameraOn(true);
        setCameraError("");
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        }, 100);
      } catch (err) {
        console.warn("Camera permission error:", err);
        setCameraError("Camera permission denied or camera not found");
        setTimeout(() => setCameraError(""), 4000);
      }
    }
  };

  const handleSpeedChange = (speed) => {
    setNarratorSpeed(speed);
    localStorage.setItem("interview_narrator_speed", speed.toString());

    if ((aiSpeaking || synthRef.current?.speaking) && currentQuestion) {
      speakQuestion(currentQuestion, speed);
    }
  };

  const handlePersonaChange = (newPersona) => {
    setPersona(newPersona);
    localStorage.setItem("interview_persona", newPersona);
  };

  const handleReplayQuestion = () => {
    if (!currentQuestion) return;
    speakQuestion(currentQuestion, narratorSpeed);
  };


  // Timer Countdown Effect
  useEffect(() => {
    if (!hasStarted || aiSpeaking || isTimerPaused || isProcessing || loadingEval) {
      return;
    }

    if (timeLeft <= 0) {
      setErrorMsg(" Time's up! Submitting your answer...");
      const autoAdvanceTimer = setTimeout(() => {
        if (handleNextRef.current) {
          handleNextRef.current();
        }
      }, 1000);
      return () => clearTimeout(autoAdvanceTimer);
    }

    const interval = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(interval);
  }, [hasStarted, aiSpeaking, isTimerPaused, isProcessing, loadingEval, timeLeft]);

  // Keyboard Shortcuts (Ctrl+Enter, P, R, H)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isTerminated) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (!loadingEval && !isProcessing) {
          handleNextRef.current?.();
        }
      }
      if (document.activeElement.tagName !== "TEXTAREA") {
        if (e.key.toLowerCase() === "p" && !strictMode) {
          e.preventDefault();
          toggleTimerPause();
        }
        if (e.key.toLowerCase() === "r") {
          e.preventDefault();
          handleReplayQuestion();
        }
        if (e.key.toLowerCase() === "h" && !strictMode) {
          e.preventDefault();
          setShowHint((prev) => !prev);
        }
        if (e.key.toLowerCase() === "c") {
          e.preventDefault();
          toggleCamera();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [loadingEval, isProcessing, isCameraOn, strictMode, isTerminated]);

  const startListening = () => {
    if (aiSpeaking) {
      stopSpeech();
    }

    if (!supportsSpeech) {
      alert("Voice input not available on this device.");
      return;
    }

    finalTranscriptRef.current = answer;

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onstart = () => setListening(true);

    recognition.onresult = (event) => {
      let interimTranscript = "";
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscriptRef.current += event.results[i][0].transcript + " ";
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }
      setAnswer(finalTranscriptRef.current + interimTranscript);
    };

    recognition.onend = () => setListening(false);
    recognition.onerror = (event) => {
      console.error("Speech error:", event.error);
      setListening(false);
    };

    recognition.start();
    recognitionRef.current = recognition;
  };

  const stopListening = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  const handleNext = async () => {
    stopSpeech();
    stopListening();
    setErrorMsg("");
    finalTranscriptRef.current = "";

    const currentMeta = getQuestionMeta(questionIndex, questions.length, questionDifficulties, questionTimers);
    const newAnswers = [
      ...answers,
      {
        question: currentQuestion,
        answer: answer || "(No Answer Provided)",
        difficulty: currentMeta.level,
      },
    ];
    setAnswers(newAnswers);

    let currentQuestionsList = questions;

    // Only run adaptive stages if NOT a custom 20-question distribution
    if (!isCustomDistribution) {
      // 1. SILENT BACKGROUND TRIGGER #1 (after finishing Q5, i.e. questionIndex === 4)
      if (questionIndex === 4 && !isFetchingBatch1Ref.current && !adaptiveBatch1) {
        isFetchingBatch1Ref.current = true;
        setIsFetchingAdaptive(true);
        setAdaptiveNotice(" AI Interviewer is reviewing your first 5 answers in the background...");

        const batch1Promise = generateAdaptiveQuestionsAPI({
          context: getInterviewContext(),
          batch: 1,
          answers: newAnswers.slice(0, 5),
          excludedQuestions,
        })
          .then((res) => {
            const newQ = res.data?.possibleQuestions;
            if (newQ && newQ.length > 0) {
              setAdaptiveBatch1(newQ);
              setAdaptiveNotice("Personalized follow-up questions formulated for Stage 2!");
              setTimeout(() => setAdaptiveNotice(""), 4500);
              return newQ;
            }
            setAdaptiveBatch1(FALLBACK_BATCH_1);
            return FALLBACK_BATCH_1;
          })
          .catch((err) => {
            console.warn("Background adaptive batch 1 failed, using fallback:", err);
            setAdaptiveBatch1(FALLBACK_BATCH_1);
            return FALLBACK_BATCH_1;
          })
          .finally(() => {
            setIsFetchingAdaptive(false);
          });

        pendingBatch1PromiseRef.current = batch1Promise;
      }

      // 2. STAGE 2 TRANSITION: When finishing Q10 (questionIndex === 9)
      if (questionIndex === 9) {
        let b1 = adaptiveBatch1;
        if (!b1 && pendingBatch1PromiseRef.current) {
          setIsProcessing(true);
          setAdaptiveNotice(" Finalizing personalized follow-up questions for Stage 2...");
          b1 = await pendingBatch1PromiseRef.current;
          setIsProcessing(false);
        }
        if (!b1 || b1.length === 0) {
          b1 = FALLBACK_BATCH_1;
        }
        currentQuestionsList = [...questions.slice(0, 10), ...b1];
        setQuestions(currentQuestionsList);
        setAdaptiveNotice("Stage 2: 5 Adaptive Follow-Up Questions Loaded!");
        setTimeout(() => setAdaptiveNotice(""), 4000);

        // SILENT BACKGROUND TRIGGER #2 (after finishing Q10, send Q6-Q10 answers to generate Stage 3)
        if (!isFetchingBatch2Ref.current && !adaptiveBatch2) {
          isFetchingBatch2Ref.current = true;
          setIsFetchingAdaptive(true);
          const batch2Promise = generateAdaptiveQuestionsAPI({
            context: getInterviewContext(),
            batch: 2,
            answers: newAnswers.slice(5, 10),
            excludedQuestions: Array.from(new Set([...excludedQuestions, ...currentQuestionsList])),
          })
            .then((res) => {
              const newQ = res.data?.possibleQuestions;
              if (newQ && newQ.length > 0) {
                setAdaptiveBatch2(newQ);
                return newQ;
              }
              setAdaptiveBatch2(FALLBACK_BATCH_2);
              return FALLBACK_BATCH_2;
            })
            .catch((err) => {
              console.warn("Background adaptive batch 2 failed, using fallback:", err);
              setAdaptiveBatch2(FALLBACK_BATCH_2);
              return FALLBACK_BATCH_2;
            })
            .finally(() => {
              setIsFetchingAdaptive(false);
            });

          pendingBatch2PromiseRef.current = batch2Promise;
        }
      }

      // 3. STAGE 3 TRANSITION: When finishing Q15 (questionIndex === 14)
      if (questionIndex === 14) {
        let b2 = adaptiveBatch2;
        if (!b2 && pendingBatch2PromiseRef.current) {
          setIsProcessing(true);
          setAdaptiveNotice(" Preparing Stage 3 High-Scale Architecture questions...");
          b2 = await pendingBatch2PromiseRef.current;
          setIsProcessing(false);
        }
        if (!b2 || b2.length === 0) {
          b2 = FALLBACK_BATCH_2;
        }
        currentQuestionsList = [...currentQuestionsList.slice(0, 15), ...b2];
        setQuestions(currentQuestionsList);
        setAdaptiveNotice(" Stage 3: High-Scale Architecture Scenarios Loaded!");
        setTimeout(() => setAdaptiveNotice(""), 4000);
      }
    }

    // 4. ADVANCE OR FINISH
    if (questionIndex < currentQuestionsList.length - 1) {
      setQuestionIndex((prev) => prev + 1);
    } else {
      setIsProcessing(true);
      setLoadingEval(true);
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((t) => t.stop());
      }
      try {
        const response = await evaluateAllAnswersAPI({
          answers: newAnswers,
          noRepeatedQuestions,
          clientId: getOrCreateClientId(),
        });
        const { evaluations, pdfBase64 } = response.data;

        // Directly persist all asked questions to RAG Vector Memory upon submit
        if (noRepeatedQuestions && questions.length > 0) {
          rememberQuestionsDirectly(questions, rememberQuestionsAPI).catch((err) =>
            console.warn("Failed to commit final questions to vector memory:", err)
          );
        }

        if (sessionId) {
          submitCandidateAnswersAPI({
            sessionId,
            candidateName: candidateName || "Anonymous Candidate",
            candidateEmail,
            answers: newAnswers,
            evaluations,
            tabWarnings,
            status: "completed",
          }).catch((e) => console.warn("Failed to store candidate submission:", e));
        }

        setTimeout(() => {
          if (document.fullscreenElement || document.webkitFullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
          }
          navigate("/interview-results", {
            replace: true,
            state: {
              evaluationResults: evaluations,
              summaryPdf: pdfBase64,
              isCustomDistribution,
              questionDifficulties,
              candidateName,
              strictMode,
              tabWarnings,
            },
          });
        }, 1500);
      } catch (err) {
        console.error("Evaluation Error:", err);
        const code = err.response?.data?.code;
        if (code === "HIGH_TRAFFIC") {
          setErrorMsg(
            "Servers are experiencing high traffic. Please try again later.",
          );
        } else if (code === "RATE_LIMITED") {
          setErrorMsg(
            " Please avoid very frequent submissions. Try again in a minute.",
          );
        } else {
          setErrorMsg(
            "Something went wrong during evaluation. Please try again.",
          );
        }
        setIsProcessing(false);
      } finally {
        setLoadingEval(false);
      }
    }
  };


  handleNextRef.current = handleNext;

  // Word count & fluency feedback
  const wordCount = answer.trim() ? answer.trim().split(/\s+/).filter(Boolean).length : 0;
  const getWordFeedback = (count) => {
    if (count === 0) return { text: "No input yet", cls: "count-empty" };
    if (count < 25) return { text: `${count} words • Brief response`, cls: "count-brief" };
    if (count <= 180) return { text: `${count} words • Good depth`, cls: "count-good" };
    return { text: `${count} words • Detailed explanation`, cls: "count-detailed" };
  };
  const wordFeedback = getWordFeedback(wordCount);

  // Initial Welcome / Setup Screen
  if (!hasStarted) {
    return (
      <Box sx={{
        minHeight: '100vh',
        background: isDark
          ? 'radial-gradient(ellipse at 50% 0%, #171717 0%, #0a0a0a 70%, #040404 100%)'
          : 'linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)',
        color: 'text.primary',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 3
      }}>
        <Box sx={{ maxWidth: 820, width: '100%' }}>
          <Paper elevation={isDark ? 0 : 2} sx={{
            p: 4,
            background: isDark ? 'rgba(255,255,255,0.03)' : '#ffffff',
            backdropFilter: 'blur(20px)',
            borderRadius: 3,
            border: '1px solid',
            borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
            boxShadow: isDark ? 'none' : '0 4px 20px rgba(0,0,0,0.06)'
          }}>
            <Typography variant="h5" fontWeight={700} mb={1} textAlign="center">
              Ready for Your Interactive 20-Question AI Mock Interview?
            </Typography>
            <Typography variant="body2" color="text.secondary" textAlign="center" mb={3}>
              {supportsSpeech
                ? "20 technical questions in an interactive 3-stage adaptive interview. Core questions (1–10) dynamically branch into personalized follow-ups (Q11–15) and high-scale architecture scenarios (Q16–20) based on your real-time responses."
                : "Note: Voice input is not supported in this browser. You can type your responses."}
            </Typography>

            {/* Persona Selector */}
            <Typography variant="subtitle2" color="primary" mb={1} fontWeight={600}> Choose Interviewer Persona:</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 2, mb: 3 }}>
              {Object.values(PERSONAS).map((p) => (
                <Paper
                  key={p.id}
                  onClick={() => handlePersonaChange(p.id)}
                  sx={{
                    p: 2, cursor: 'pointer', borderRadius: 2, transition: 'all 0.2s',
                    border: persona === p.id ? `2px solid ${p.color}` : '1px solid',
                    borderColor: persona === p.id ? p.color : isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
                    background: persona === p.id ? `${p.color}22` : isDark ? 'rgba(255,255,255,0.03)' : '#f8fafc',
                    '&:hover': { background: `${p.color}18`, borderColor: p.color }
                  }}
                >
                  <Typography variant="subtitle2" fontWeight={700} sx={{ color: p.color }}>{p.name}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block">{p.role}</Typography>
                  <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>{p.tagline}</Typography>
                </Paper>
              ))}
            </Box>

            {/* Time Breakdown */}
            <Typography variant="subtitle2" color="primary" mb={1} fontWeight={600}>Allocated Time Per Difficulty:</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 3 }}>
              {[
                { label: 'Easy', time: questionTimers?.easy || 60, range: 'Q1–Q3', color: '#22c55e' },
                { label: 'Medium', time: questionTimers?.medium || 90, range: 'Q4–Q6', color: '#3b82f6' },
                { label: 'Hard', time: questionTimers?.hard || 120, range: 'Q7–Q9', color: '#f97316' },
                { label: 'Scenario', time: questionTimers?.scenario || 120, range: 'Q10', color: '#a855f7' },
                { label: 'Adaptive', time: 120, range: 'Q11–Q15', color: '#06b6d4' },
                { label: 'High-Scale', time: questionTimers?.impossible || 150, range: 'Q16–Q20', color: '#ef4444' },
              ].map((d) => (
                <Box key={d.label} sx={{ textAlign: 'center', p: 1.5, borderRadius: 2, background: `${d.color}18`, border: `1px solid ${d.color}55`, minWidth: 80 }}>
                  <Typography variant="caption" display="block" sx={{ color: d.color, fontWeight: 600 }}>{d.label}</Typography>
                  <Typography variant="subtitle1" fontWeight={800} sx={{ color: d.color }}>{d.time}s</Typography>
                  <Typography variant="caption" color="text.secondary">{d.range}</Typography>
                </Box>
              ))}
            </Box>

            {/* Speed Selector */}
            <Typography variant="subtitle2" color="primary" mb={1} fontWeight={600}> Narrator Speech Speed:</Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 3 }}>
              {SPEED_OPTIONS.map((spd) => (
                <Button
                  key={spd}
                  variant={narratorSpeed === spd ? 'contained' : 'outlined'}
                  size="small"
                  onClick={() => handleSpeedChange(spd)}
                  sx={{ minWidth: 70 }}
                >
                  {spd}x{spd === 1.0 ? ' (Normal)' : ''}
                </Button>
              ))}
            </Box>

            {/* Timer Mode / Strict Banner */}
            {!strictMode ? (
              <>
                <Typography variant="subtitle2" color="primary" mb={1} fontWeight={600}>Question Timer Mode:</Typography>
                <Box sx={{ display: 'flex', gap: 1, mb: 3 }}>
                  <Button variant={!isTimerPaused ? 'contained' : 'outlined'} onClick={() => { setIsTimerPaused(false); localStorage.setItem('interview_timer_paused_global', 'false'); }}>
                    Active Countdown (Timed)
                  </Button>
                  <Button variant={isTimerPaused ? 'contained' : 'outlined'} onClick={() => { setIsTimerPaused(true); localStorage.setItem('interview_timer_paused_global', 'true'); }}>
                    ️ Paused (Untimed / Self-Paced)
                  </Button>
                </Box>
              </>
            ) : (
              <Paper sx={{ p: 2, mb: 3, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: 2 }}>
                <Typography variant="subtitle2" color="error" fontWeight={700} mb={1}>Strict Proctored Assessment Active</Typography>
                <Box component="ul" sx={{ pl: 2, m: 0 }}>
                  <li><Typography variant="body2"><strong>Difficulty Hidden:</strong> Question difficulty tiers and stages are masked.</Typography></li>
                  <li><Typography variant="body2"><strong>Enforced Timers:</strong> Untimed mode and timer pausing are locked.</Typography></li>
                  <li><Typography variant="body2"><strong>Anti-Cheat Tab Proctoring:</strong> Switching tabs triggers strikes. At <strong>3 strikes</strong>, assessment is permanently terminated.</Typography></li>
                </Box>
              </Paper>
            )}

            {/* System Design Promo */}
            <Paper sx={{ p: 2, mb: 3, background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.25)', borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
              <Typography variant="body2" color="text.secondary"> Need to practice Architecture & Distributed Systems?</Typography>
              <Button variant="outlined" size="small" href={typeof window !== "undefined" && window.location.hostname.includes("duckdns.org") ? "https://system-design.duckdns.org/" : "https://systems-designs.onrender.com/"} target="_blank" rel="noopener noreferrer" sx={{ borderColor: '#38bdf8', color: '#38bdf8' }}>
                System Design Simulator ↗
              </Button>
            </Paper>

            {/* Start Buttons */}
            <Box sx={{ display: 'flex', gap: 2, justifyContent: 'center', flexWrap: 'wrap' }}>
              <Button
                variant="contained"
                color="primary"
                size="large"
                onClick={() => {
                  const hasUserToken = Boolean(localStorage.getItem('token') || localStorage.getItem('interview_pal_user_token'));
                  if (!strictMode && !hasUserToken && getGuestSessionAllowance() <= 0) {
                    navigate('/', { replace: true, state: { limitReached: true } });
                    return;
                  }
                  setHasStarted(true);
                }}
                sx={{ px: 4, py: 1.5, fontWeight: 700, fontSize: '1rem' }}
              >
                Start Interview Now
              </Button>
              {!strictMode && questions && questions.length > 0 && (
                <Button
                  variant="outlined"
                  size="large"
                  onClick={() => downloadQuestionsPdf(questions, {
                    title: result?.topics ? `Technical Interview - ${result.topics}` : 'Technical Mock Interview',
                    topics: result?.topics || 'Technical Assessment',
                    difficulties: questionDifficulties,
                    timers: questionTimers,
                  })}
                  sx={{ px: 3 }}
                >
                  Download Questions (PDF)
                </Button>
              )}
            </Box>
          </Paper>
        </Box>
      </Box>
    );
  }

  const timePercentage = Math.max(0, Math.min(100, (timeLeft / totalTime) * 100));
  const isCriticalTime = timeLeft <= 10 && !aiSpeaking;
  const isWarningTime = timeLeft <= 25 && timeLeft > 10 && !aiSpeaking;
  const currentHint = getQuestionHint(questionMeta.level);

  return (
    <Box component="div" className={`interview-page ${strictMode ? "strict-mode-active" : ""}`}>
      {isProcessing && (
        <Box component="div" className="processing-overlay">
          <Box component="div" className="processing-card glass-card">
            <Box component="div" className="spinner"></Box>
            <h2>Analyzing Your Performance</h2>
            <p>Your submissions are being evaluated</p>
            <Box component="div" className="progress-bar-ind"></Box>
          </Box>
        </Box>
      )}
      <Box component="div" className="bg-glow"></Box>

      <Box component="div" className="glass-interface">
        {/* Top Bar: Difficulty badge & Narrator Speed & Video Toggle */}
        <Box component="div" className="interview-top-bar">
          <Box component="div" className="meta-badge-group">
            <span className="q-progress-tag">
              Q{questionIndex + 1}/{totalQuestionsCount}
            </span>
            {strictMode ? (
              <span className="difficulty-badge badge-strict" title="Question difficulty is hidden in Strict Mode">
                Strict Mode
              </span>
            ) : (
              <span className={`difficulty-badge ${questionMeta.badgeClass}`}>
                {questionMeta.level} • {questionMeta.time}s
              </span>
            )}
            {!strictMode && questionMeta.stage && (
              <span className="stage-pill">{questionMeta.stage}</span>
            )}
            {candidateName && (
              <span className="candidate-pill">
                {candidateName}
              </span>
            )}
            {!strictMode && (
              <span className="persona-pill" title={activePersona.tagline}>
                {activePersona.name}
              </span>
            )}
            {strictMode && (
              <span
                className={`proctor-warning-badge strikes-${tabWarnings}`}
                title="Proctoring active: 3-strike tab switch limit"
              >
                ️ {tabWarnings === 0 ? "Tab Monitored (3 Strikes)" : `Strike ${tabWarnings}/3`}
              </span>
            )}
          </Box>

          <Box component="div" className="narrator-speed-toolbar">

            {/* Webcam Toggle Button */}
            <Box component="button"
              type="button"
              className={`camera-toggle-btn ${isCameraOn ? "active" : ""} ${requireCamera ? "mandatory-cam" : ""}`}
              onClick={toggleCamera}
              title={requireCamera ? "Webcam monitoring is mandatory for this assessment" : "Toggle Live Video Camera"}
            >
              {isCameraOn ? <VideoCameraIcon /> : <VideoCameraOffIcon />}
              <span>{isCameraOn ? (requireCamera ? "Camera ON (Mandatory)" : "Camera ON") : "Camera OFF"}</span>
            </Box>

            {/* Replay Question Button */}
            <Box component="button"
              type="button"
              className="replay-btn"
              onClick={handleReplayQuestion}
              title="Repeat / replay question"
              disabled={isProcessing}
            >
              <VolumeIcon /> <span>Replay</span>
            </Box>

            {/* DSA & MCQ Coding Studio Button */}
            <Box component="button"
              type="button"
              className={`hint-btn ${showDSAModal ? "active" : ""}`}
              onClick={() => setShowDSAModal(true)}
              title="Open LeetCode-style DSA Compiler & MCQ Studio"
            >
              <span>DSA &amp; MCQ</span>
            </Box>

            {/* Hint / STAR Guide Button (Hidden in Strict Mode) */}
            {!strictMode && (
              <Box component="button"
                type="button"
                className={`hint-btn ${showHint ? "active" : ""}`}
                onClick={() => setShowHint((prev) => !prev)}
                title="Question Hints & STAR Framework"
              >
                <LightBulbIcon /> <span>{showHint ? "Hide Hint" : "Hint"}</span>
              </Box>
            )}

            {/* Speed Pills */}
            <Box component="div" className="speed-pill-group">
              <span className="speed-label">Speed:</span>
              {SPEED_OPTIONS.map((spd) => (
                <Box component="button"
                  key={spd}
                  type="button"
                  className={`speed-pill-mini ${narratorSpeed === spd ? "active" : ""}`}
                  onClick={() => handleSpeedChange(spd)}
                >
                  {spd}x
                </Box>
              ))}
            </Box>
          </Box>
        </Box>

        {adaptiveNotice && (
          <Box component="div" className="adaptive-status-strip">
            <span className="adaptive-pulse-dot"></span>
            <span>{adaptiveNotice}</span>
          </Box>
        )}

        {cameraError && <Box component="div" className="camera-error-banner">{cameraError}</Box>}

        {/* Video & AI Avatar Row */}
        <Box component="div" className="interviewer-visual-row">
          {/* AI Avatar */}
          <Box component="div"
            className={`ai-avatar-container ${
              strictMode ? "persona-proctor" : activePersona.avatarClass
            } ${aiSpeaking ? "speaking" : ""} ${listening ? "listening" : ""}`}
          >
            <Box component="div" className="ai-ring"></Box>
            <Box component="div" className="ai-core"></Box>
          </Box>

          {/* Picture-in-Picture Live Webcam Feed */}
          {isCameraOn && (
            <Box component="div" className="webcam-pip-container">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="webcam-video-feed"
              />
              <Box component="div" className="webcam-rec-badge">
                <span className="rec-dot"></span> LIVE VIDEO
              </Box>
            </Box>
          )}
        </Box>

        {/* Question Area: All text loaded immediately, word highlighted as spoken */}
        <Box component="div" className="question-area">
          <h3>
            Question {questionIndex + 1} of {totalQuestionsCount}
          </h3>
          <Box component="div" className="question-text">
            {tokens.map((token, idx) =>
              token.isWord ? (
                <span
                  key={idx}
                  className={`q-word ${
                    aiSpeaking && activeWordIndex === token.wordIndex
                      ? "q-word-speaking"
                      : ""
                  }`}
                >
                  {token.text}
                </span>
              ) : (
                <span key={idx}>{token.text}</span>
              )
            )}
          </Box>
        </Box>

        {/* Expandable Hint / STAR Guide Drawer */}
        {showHint && (
          <Box component="div" className="hint-drawer fade-in">
            <Box component="div" className="hint-header">
              <h4>{currentHint.title}</h4>
              <Box component="button"
                type="button"
                className="hint-close-btn"
                onClick={() => setShowHint(false)}
              >
                ×
              </Box>
            </Box>
            <ul className="hint-list">
              {currentHint.tips.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
            {(questionMeta.level.includes("Hard") ||
              questionMeta.level.includes("Impossible") ||
              questionMeta.level.includes("Scenario")) && (
              <Box component="div" className="hint-sd-recommendation">
                <span>️ Practice scaling & system trade-offs:</span>
                <a
                  href={typeof window !== "undefined" && window.location.hostname.includes("duckdns.org") ? "https://system-design.duckdns.org/" : "https://systems-designs.onrender.com/"}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  System Design Simulator ↗
                </a>
              </Box>
            )}
          </Box>
        )}

        {/* Question Timer Widget */}
        <Box component="div" className={`timer-widget ${isCriticalTime ? "critical" : ""}`}>
          <Box component="div" className="timer-info-row">
            <Box component="div"
              className={`timer-badge ${
                isCriticalTime ? "critical" : isWarningTime ? "warning" : ""
              }`}
            >
              <TimerIcon />
              <span className="timer-digits">{formatTime(timeLeft)}</span>
            </Box>

            <Box component="div" className="timer-status">
              {aiSpeaking ? (
                <span className="status-speaking">
                   Asking question... Timer starts when done
                </span>
              ) : isTimerPaused ? (
                <span className="status-paused">️ Timer Paused (Global)</span>
              ) : isCriticalTime ? (
                <span className="status-critical">
                  Final seconds! Wrap up response
                </span>
              ) : (
                <span className="status-running">Time Remaining</span>
              )}
            </Box>

            {!aiSpeaking && !strictMode && (
              <Box component="button"
                type="button"
                className={`timer-pause-toggle-btn ${isTimerPaused ? "paused" : ""}`}
                onClick={toggleTimerPause}
                title={isTimerPaused ? "Resume countdown for all questions (P)" : "Pause timer globally for all questions (P)"}
              >
                {isTimerPaused ? (
                  <>
                    <PlayIcon /> <span>Resume Timer</span>
                  </>
                ) : (
                  <>
                    <PauseIcon /> <span>Pause Timer</span>
                  </>
                )}
              </Box>
            )}
          </Box>

          <Box component="div" className="timer-bar-track">
            <Box component="div"
              className={`timer-bar-fill ${
                isCriticalTime
                  ? "critical"
                  : isWarningTime
                  ? "warning"
                  : "normal"
              }`}
              style={{ width: `${aiSpeaking ? 100 : timePercentage}%` }}
            ></Box>
          </Box>
        </Box>

        {/* Answer Area with Word Counter & Auto-Correct Controls */}
        <Box component="div" className="answer-area">
          <Box component="div" className="answer-header-row">
            <Box component="div" className="answer-header-left">
              <span className="answer-label">Your Response</span>
              <span className={`word-count-badge ${wordFeedback.cls}`}>
                {wordFeedback.text}
              </span>
            </Box>

            <Box component="div" className="answer-header-controls">
              {typoFeedback && (
                <span className="typo-pill" title="Auto-correct status">
                  {typoFeedback}
                </span>
              )}
              <Box component="button"
                type="button"
                className="btn-fix-typos"
                onClick={handleManualFixTypos}
                disabled={!answer || !answer.trim()}
                title="Scan and automatically fix typos and capitalize sentences"
              >
                Fix Typos
              </Box>
              <label
                className="autocorrect-toggle"
                title="Automatically fix typing slips when you hit Space or Enter"
              >
                <input
                  type="checkbox"
                  checked={autoCorrectEnabled}
                  onChange={toggleAutoCorrect}
                />
                <span>Auto-Correct</span>
              </label>
            </Box>
          </Box>

          {clipboardWarning && (
            <Box component="div" className="proctor-clipboard-banner">
              {clipboardWarning}
            </Box>
          )}

          <Box component="textarea"
            ref={textareaRef}
            className={`answer-text ${!answer ? "placeholder" : ""}`}
            value={answer}
            spellCheck={true}
            autoCorrect="on"
            autoCapitalize="sentences"
            onCopy={(e) => {
              if (strictMode) {
                e.preventDefault();
                triggerClipboardWarning(" Copying is disabled in Proctored Mode.");
              }
            }}
            onPaste={(e) => {
              if (strictMode) {
                e.preventDefault();
                triggerClipboardWarning(" Pasting is disabled in Proctored Mode. Please type or speak your answer.");
              }
            }}
            onCut={(e) => {
              if (strictMode) {
                e.preventDefault();
                triggerClipboardWarning(" Cutting is disabled in Proctored Mode.");
              }
            }}
            onContextMenu={(e) => {
              if (strictMode) {
                e.preventDefault();
                triggerClipboardWarning(" Right-click context menu is disabled in Proctored Mode.");
              }
            }}
            onDrop={(e) => {
              if (strictMode) {
                e.preventDefault();
                triggerClipboardWarning(" Drag and drop insertion is disabled in Proctored Mode.");
              }
            }}
            onDragOver={(e) => {
              if (strictMode) {
                e.preventDefault();
              }
            }}
            onChange={(e) => {
              if (aiSpeaking) {
                synthRef.current?.cancel();
                setAiSpeaking(false);
              }
              setAnswer(e.target.value);
            }}
            onKeyDown={(e) => {
              // Block Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+Insert, Shift+Insert in strict mode
              if (strictMode && (e.ctrlKey || e.metaKey)) {
                const k = e.key?.toLowerCase();
                if (k === "c" || k === "v" || k === "x" || k === "insert") {
                  e.preventDefault();
                  e.stopPropagation();
                  const actionName = k === "v" ? "Paste (Ctrl+V)" : k === "c" || k === "insert" ? "Copy (Ctrl+C)" : "Cut (Ctrl+X)";
                  triggerClipboardWarning(` ${actionName} is disabled in Proctored Mode.`);
                  return;
                }
              }
              if (strictMode && e.shiftKey && e.key?.toLowerCase() === "insert") {
                e.preventDefault();
                e.stopPropagation();
                triggerClipboardWarning(" Paste (Shift+Insert) is disabled in Proctored Mode.");
                return;
              }

              // Ignore Ctrl+Enter / Meta+Enter which triggers answer submission
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") return;

              // Live auto-correct when candidate presses Space, Enter, or sentence punctuation
              if (
                autoCorrectEnabled &&
                (e.key === " " ||
                  e.key === "Enter" ||
                  e.key === "." ||
                  e.key === "," ||
                  e.key === "!" ||
                  e.key === "?")
              ) {
                const cursorPos = e.target.selectionStart;
                const res = handleLiveAutoCorrect(e.target.value, cursorPos);
                if (res) {
                  e.preventDefault();
                  const insertKey = e.key === "Enter" ? "\n" : e.key;
                  const newText =
                    res.newText.substring(0, res.newCursor) +
                    insertKey +
                    res.newText.substring(res.newCursor);
                  setAnswer(newText);
                  const nextPos = res.newCursor + insertKey.length;
                  requestAnimationFrame(() => {
                    if (textareaRef.current) {
                      textareaRef.current.selectionStart = nextPos;
                      textareaRef.current.selectionEnd = nextPos;
                    }
                  });
                  setTypoFeedback(`Fixed "${res.original}" → "${res.fixed}"`);
                  if (typoTimerRef.current) clearTimeout(typoTimerRef.current);
                  typoTimerRef.current = setTimeout(() => setTypoFeedback(""), 2500);
                }
              }
            }}
            placeholder={
              listening
                ? "Listening... Speak your answer now..."
                : "Click Record to speak or type your answer here..."
            }
            maxLength={3000}
            readOnly={listening}
            style={{
              background: "transparent",
              border: "none",
              width: "100%",
              color: "white",
              resize: "none",
              fontSize: "1.05rem",
              outline: "none",
              minHeight: "75px",
            }}
          />
        </Box>

        {/* Audio Visualizer & Status Bar */}
        <Box component="div" className={`status-bar ${listening ? "active" : ""}`}>
          <Box component="div" className="dot"></Box>
          <span>
            {listening
              ? "Recording voice response..."
              : aiSpeaking
              ? `AI Speaking (${narratorSpeed}x)...`
              : "Ready to answer"}
          </span>

          {/* Animated Soundwave Visualizer while recording */}
          {listening && (
            <Box component="div" className="audio-visualizer-wave">
              <span className="wave-bar bar-1"></span>
              <span className="wave-bar bar-2"></span>
              <span className="wave-bar bar-3"></span>
              <span className="wave-bar bar-4"></span>
              <span className="wave-bar bar-5"></span>
            </Box>
          )}
        </Box>

        {errorMsg && <Box component="div" className="error-banner">{errorMsg}</Box>}

        {/* Control Buttons */}
        <Box component="div" className="controls-grid">
          {supportsSpeech &&
            (listening ? (
              <Box component="button"
                className="control-btn stop-btn active"
                onClick={stopListening}
              >
                <StopIcon /> <span>Stop Voice</span>
              </Box>
            ) : (
              <Box component="button"
                className="control-btn record-btn"
                onClick={startListening}
                disabled={loadingEval}
              >
                <MicIcon /> <span>Record Voice</span>
              </Box>
            ))}

          <Box component="button"
            className="control-btn next-btn"
            onClick={handleNext}
            disabled={loadingEval}
          >
            <span>
              {questionIndex >= 19 || (questions.length >= 20 && questionIndex === questions.length - 1)
                ? "Finish Interview"
                : "Next Question"}
            </span>
          </Box>
        </Box>

        {/* Keyboard Shortcuts Hint Bar */}
        <Box component="div" className="shortcuts-hint-bar">
          <span>️ Shortcuts:</span>
          <code>Ctrl+Enter</code> Next
          {!strictMode && (
            <>
              <span>•</span>
              <code>P</code> Pause
            </>
          )}
          <span>•</span>
          <code>R</code> Replay
          {!strictMode && (
            <>
              <span>•</span>
              <code>H</code> Hint
            </>
          )}
          <span>•</span>
          <code>C</code> Camera
        </Box>
      </Box>

      {/* Proctor Strike Warning Modal (Strikes 1 and 2) */}
      {showWarningModal && !isTerminated && (
        <Box component="div" className="proctor-warning-modal-backdrop">
          <Box component="div" className="proctor-warning-modal glass-card">
            <Box component="div" className="proctor-warning-icon"></Box>
            <h3 className="proctor-warning-title">Proctor Violation Warning!</h3>
            {violationReason && (
              <Box component="div" className="proctor-violation-reason-tag">
                {violationReason}
              </Box>
            )}
            <p className="proctor-warning-desc">
              Unauthorized action detected. Window focus and fullscreen are strictly monitored.
            </p>
            <Box component="div" className="proctor-warning-count">
              Strike <strong>{tabWarnings}</strong> of <strong>3</strong>
            </Box>
            <p className="proctor-warning-sub">
              {tabWarnings === 1
                ? "You have 2 warnings remaining before your assessment is terminated and marked as a violation."
                : "THIS IS YOUR FINAL WARNING. Any further tab switch, window loss, or fullscreen exit will immediately kill your interview!"}
            </p>
            <Box component="button"
              type="button"
              className="proctor-warning-ack-btn"
              onClick={() => {
                setShowWarningModal(false);
                if (!document.fullscreenElement && !document.webkitFullscreenElement) {
                  document.documentElement.requestFullscreen?.().catch(() => {});
                }
              }}
            >
              ️ Re-enter Fullscreen & Resume Assessment
            </Box>
          </Box>
        </Box>
      )}

      {/* Strict Mode Terminated Overlay (Strike 3) */}
      {isTerminated && (
        <Box component="div" className="strict-terminated-overlay">
          <Box component="div" className="strict-terminated-card glass-card">
            <Box component="div" className="strict-terminated-icon"></Box>
            <h2>Interview Terminated</h2>
            <Box component="div" className="strict-terminated-badge">3 Proctoring Strikes Reached</Box>
            <p className="strict-terminated-message">
              Your interview was permanently terminated due to repeated anti-cheat violations (tab switching, window focus loss, or exiting fullscreen).
            </p>
            <Box component="div" className="strict-terminated-details">
              <p><strong>Candidate:</strong> {candidateName || "Anonymous Candidate"}</p>
              {candidateEmail && <p><strong>Email:</strong> {candidateEmail}</p>}
              <p><strong>Status:</strong> Terminated Proctor Violation</p>
              <p><strong>Completed:</strong> {questionIndex} / {totalQuestionsCount} questions</p>
            </Box>
            <Box component="button"
              type="button"
              className="strict-terminated-btn"
              onClick={() => navigate("/")}
            >
              Return to Home
            </Box>
          </Box>
        </Box>
      )}
      <DSAWorkspaceModal
        isOpen={showDSAModal}
        onClose={() => setShowDSAModal(false)}
        initialTopics={result?.topics || ""}
        initialDifficulty={result?.difficulty || "Medium"}
        customProblems={result?.dsaProblems || []}
      />
    </Box>
  );
};

export default Interviewer;
