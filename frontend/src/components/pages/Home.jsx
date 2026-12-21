import { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";

import "./Home.css";
import ResumeUpload from "../resumeUpload/ResumeUpload";
import JDInput from "../JDInput";
import MatchResult from "../MatchResult/MatchResult";
import BackendWarmupModal from "../BackendWarmupModal/BackendWarmupModal";
import QuestionExclusionUpload from "../QuestionExclusion/QuestionExclusionUpload";
import InterviewerAdminModal from "../StrictSession/InterviewerAdminModal";
import AuthModal from "../Auth/AuthModal";
import SisterProjectsNav from "../SisterProjectsNav/SisterProjectsNav";
import DSAWorkspaceModal from "../DSA/DSAWorkspaceModal";
import { useAuth } from "../../context/AuthContext";
import { isUserAdminOrGod } from "../../utils/userRole";
import {
  analyzeStuff,
  checkBackendHealth,
  generateTopicQuestionsAPI,
  rememberQuestionsAPI,
  parseResumeDetailsAPI,
  renderResumeAPI,
  updateAuthProfileAPI,
} from "../../services/api";
import {
  getNoRepeatedQuestions,
  rememberQuestionsDirectly,
  getOrCreateClientId,
} from "../../utils/questionMemory";
import { downloadQuestionsPdf, downloadQuestionsJson } from "../../utils/questionExport";
import {
  getGuestSessionAllowance,
  consumeGuestSessionAllowance,
} from "../../utils/guestTelemetry";
import { useThemeMode } from "../../context/ThemeContext";

const DEFAULT_QUESTION_COUNTS = {
  easy: 4,
  medium: 4,
  hard: 4,
  scenario: 4,
  impossible: 4,
};

const DEFAULT_QUESTION_TIMERS = {
  easy: 60,
  medium: 90,
  hard: 120,
  scenario: 120,
  impossible: 150,
};

const RESUME_TEMPLATES = [
  {
    id: "template-1",
    name: "Template 1: Modern Tech",
    badge: "Recommended",
    description: "Royal blue accent headers, tech stack badges, clean single column.",
  },
  {
    id: "template-2",
    name: "Template 2: Clean Minimal (ATS)",
    badge: "High ATS",
    description: "Monochrome classic with pipe separators and traditional section borders.",
  },
  {
    id: "template-3",
    name: "Template 3: Compact Executive",
    badge: "Executive",
    description: "Left navy accent tags, compact grid skills, and high-density bullets.",
  },
  {
    id: "template-4",
    name: "Template 4: Software Architect",
    badge: "Architecture",
    description: "Systems focus with light accent headers, architecture tags, and action chips.",
  },
  {
    id: "template-5",
    name: "Template 5: Nordic Slate",
    badge: "Centered Header",
    description: "Centered name & contact header, slate blue markers, elegant spacing.",
  },
];

const getInitialQuestionCounts = () => {
  try {
    const saved = localStorage.getItem("interview_pal_question_counts");
    if (!saved) return DEFAULT_QUESTION_COUNTS;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object") return DEFAULT_QUESTION_COUNTS;

    const easy = Math.max(0, parseInt(parsed.easy, 10) || 0);
    const medium = Math.max(0, parseInt(parsed.medium, 10) || 0);
    const hard = Math.max(0, parseInt(parsed.hard, 10) || 0);
    const scenario = Math.max(0, parseInt(parsed.scenario, 10) || 0);
    const impossible = Math.max(0, parseInt(parsed.impossible, 10) || 0);

    const total = easy + medium + hard + scenario + impossible;
    if (total === 20) {
      return { easy, medium, hard, scenario, impossible };
    }
    return DEFAULT_QUESTION_COUNTS;
  } catch (e) {
    return DEFAULT_QUESTION_COUNTS;
  }
};

const getInitialQuestionTimers = () => {
  try {
    const saved = localStorage.getItem("interview_pal_question_timers");
    if (!saved) return DEFAULT_QUESTION_TIMERS;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object") return DEFAULT_QUESTION_TIMERS;
    return {
      easy: Math.max(15, parseInt(parsed.easy, 10) || 60),
      medium: Math.max(15, parseInt(parsed.medium, 10) || 90),
      hard: Math.max(15, parseInt(parsed.hard, 10) || 120),
      scenario: Math.max(15, parseInt(parsed.scenario, 10) || 120),
      impossible: Math.max(15, parseInt(parsed.impossible, 10) || 150),
    };
  } catch (e) {
    return DEFAULT_QUESTION_TIMERS;
  }
};

const Home = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isAuthenticated, doneQuestionsCount, refreshUser } = useAuth();
  const { mode: themeMode, toggleTheme, isDark } = useThemeMode();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalTab, setAuthModalTab] = useState("signin");
  const [showHomeDSA, setShowHomeDSA] = useState(false);

  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(location.search);
      const authParam = searchParams.get("auth");
      const adminInvite = searchParams.get("adminInvite");
      if (authParam === "signup" || authParam === "login" || adminInvite === "true") {
        if (authParam === "signup" || adminInvite === "true") {
          setAuthModalTab("signup");
        } else {
          setAuthModalTab("signin");
        }
        setShowAuthModal(true);
        if (adminInvite === "true" || authParam === "signup") {
          setToastMessage("Welcome to InterviewPal! Sign up or log in with your invited email to activate your Administrator role.");
          setShowToast(true);
          setTimeout(() => setShowToast(false), 7000);
        }
        try {
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch (_) {}
      }
    } catch (_) {}
  }, [location.search]);

  useEffect(() => {
    if (location.state?.limitReached) {
      setToastMessage(
        "Limit for using interview services without logging in for today reached. Please register/login to continue or come back tomorrow.",
      );
      setShowToast(true);
      setShowAuthModal(true);
      try {
        window.history.replaceState({}, document.title);
      } catch (_) {}
      setTimeout(() => setShowToast(false), 5000);
    }
  }, [location]);

  const [resume, setResume] = useState(null);
  const RESUME_DETAILS_STORAGE_KEY = "interview_pal_saved_resume_details";

  const [jd, setJd] = useState("");
  const [showResumeDetailsModal, setShowResumeDetailsModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState("template-1");
  const [guestResumeDetails, setGuestResumeDetails] = useState(() => {
    try {
      const saved = localStorage.getItem("interview_pal_saved_resume_details");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (_) {}
    return {
      phone: "",
      linkedIn: "",
      github: "",
      portfolio: "",
      customLinks: [],
      projectLinks: [{ title: "", githubUrl: "", liveUrl: "" }],
      experience: "",
      template: "template-1"
    };
  });
  const [result, setResult] = useState(null);
  const [resumePdfBase64, setResumePdfBase64] = useState("");
  const [showResumePreviewModal, setShowResumePreviewModal] = useState(false);
  const [previewRendering, setPreviewRendering] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [modalMessage, setModalMessage] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [pullingResume, setPullingResume] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(RESUME_DETAILS_STORAGE_KEY, JSON.stringify(guestResumeDetails));
    } catch (_) {}
  }, [guestResumeDetails]);

  const syncDetailsFromUser = (currentUser) => {
    if (!currentUser) return;
    let linkedIn = currentUser?.resumeLinkedIn || "";
    let gitHub = currentUser?.resumeGitHub || "";
    let portfolio = currentUser?.resumePortfolio || "";
    let custom = currentUser?.resumeCustomLinks ? [...currentUser.resumeCustomLinks] : [];
    let projects = currentUser?.resumeProjectLinks ? [...currentUser.resumeProjectLinks] : [];
    const hasExplicitProfile = linkedIn || gitHub || portfolio || currentUser?.resumePhone || projects.length > 0 || currentUser?.resumeExperience;
    if (!hasExplicitProfile && custom.length === 0 && currentUser?.resumeLinks?.length > 0) {
      currentUser.resumeLinks.forEach((l) => {
        const lowUrl = (l.url || "").toLowerCase();
        const lowLbl = (l.label || "").toLowerCase();
        if (lowUrl.includes("linkedin.com") && !linkedIn) linkedIn = l.url;
        else if (lowUrl.includes("github.com") && !gitHub && !lowLbl.includes("portfolio")) gitHub = l.url;
        else if ((lowLbl.includes("portfolio") || lowUrl.includes("github.io")) && !portfolio) portfolio = l.url;
        else if (!lowLbl.includes("project") && !lowLbl.includes("studio") && !lowLbl.includes("simulator") && !lowUrl.includes("duckdns.org")) {
          custom.push(l);
        }
      });
    }

    // Filter project links out of customLinks so they cannot contaminate header
    const cleanCustom = custom.filter((l) => {
      const lowLbl = (l.label || "").toLowerCase();
      const lowUrl = (l.url || "").toLowerCase();
      return !lowLbl.includes("project") && !lowLbl.includes("studio") && !lowLbl.includes("simulator") && !lowUrl.includes("duckdns.org");
    });

    setGuestResumeDetails((prev) => ({
      phone: currentUser.resumePhone || prev.phone || "",
      linkedIn: linkedIn || prev.linkedIn || "",
      github: gitHub || prev.github || "",
      portfolio: portfolio || prev.portfolio || "",
      customLinks: cleanCustom,
      projectLinks: (projects.length > 0)
        ? projects
        : (prev.projectLinks && prev.projectLinks.some((p) => p.title || p.githubUrl || p.liveUrl) ? prev.projectLinks : [{ title: "", githubUrl: "", liveUrl: "" }]),
      experience: currentUser.resumeExperience || prev.experience || "",
      template: currentUser.resumeTemplate || prev.template || "template-1",
    }));
    if (currentUser.resumeTemplate) {
      setSelectedTemplate(currentUser.resumeTemplate);
    }
  };

  useEffect(() => {
    if (isAuthenticated && user) {
      syncDetailsFromUser(user);
    }
  }, [user, isAuthenticated]);

  const handleAutoPullFromResume = async (fileToUse, showToastNotify = true, forceOverwrite = false) => {
    const targetFile = fileToUse || resume;
    if (!targetFile) {
      if (showToastNotify) showNotification("Please upload a resume first.");
      return;
    }
    setPullingResume(true);
    try {
      const fd = new FormData();
      fd.append("file", targetFile);
      const res = await parseResumeDetailsAPI(fd);
      const data = res.data;
      if (data) {
        setGuestResumeDetails((prev) => {
          const userHasProjects = prev.projectLinks && prev.projectLinks.some((p) => (p.title && p.title.trim() !== "") || (p.githubUrl && p.githubUrl.trim() !== "") || (p.liveUrl && p.liveUrl.trim() !== ""));
          let updatedProjects = prev.projectLinks || [];
          if (forceOverwrite || !userHasProjects) {
            if (data.projectLinks && data.projectLinks.length > 0) {
              updatedProjects = data.projectLinks;
            } else if (updatedProjects.length === 0) {
              updatedProjects = [{ title: "", githubUrl: "", liveUrl: "" }];
            }
          }

          let updatedCustom = prev.customLinks || [];
          if (forceOverwrite || (!prev.customLinks || prev.customLinks.length === 0)) {
            if (data.customLinks && data.customLinks.length > 0) {
              updatedCustom = data.customLinks;
            }
          }

          return {
            ...prev,
            phone: (forceOverwrite || !prev.phone) ? (data.phone || prev.phone || "") : prev.phone,
            linkedIn: (forceOverwrite || !prev.linkedIn) ? (data.linkedIn || prev.linkedIn || "") : prev.linkedIn,
            github: (forceOverwrite || !prev.github) ? (data.github || prev.github || "") : prev.github,
            portfolio: (forceOverwrite || !prev.portfolio) ? (data.portfolio || prev.portfolio || "") : prev.portfolio,
            customLinks: updatedCustom,
            projectLinks: updatedProjects,
            experience: (forceOverwrite || !prev.experience) ? (data.experience || prev.experience || "") : prev.experience,
          };
        });

        const detected = [];
        if (data.phone) detected.push("Phone");
        if (data.linkedIn) detected.push("LinkedIn");
        if (data.github) detected.push("GitHub");
        if (data.portfolio) detected.push("Portfolio");
        if (data.projectLinks?.length) detected.push(`${data.projectLinks.length} Project link(s)`);
        if (data.experience) detected.push("Experience Summary");
        if (showToastNotify) {
          if (detected.length > 0) {
            showNotification(`Pulled from your resume: ${detected.join(", ")}`);
          } else {
            showNotification("Resume parsed. No additional links found.");
          }
        }
      }
    } catch (e) {
      console.warn("Could not auto-parse resume details:", e);
      if (showToastNotify) showNotification("Could not parse resume details automatically.");
    } finally {
      setPullingResume(false);
    }
  };

  const handleResumeUpload = async (file) => {
    setResume(file);
    if (!file) return;
    handleAutoPullFromResume(file, true, false);
  };

  const openResumeDetailsModal = () => {
    if (isAuthenticated && user) {
      syncDetailsFromUser(user);
    }
    if (resume) {
      const hasMeaningfulProjects = guestResumeDetails.projectLinks && guestResumeDetails.projectLinks.some((p) => p.title || p.githubUrl || p.liveUrl);
      const hasHeaderLinks = guestResumeDetails.phone || guestResumeDetails.linkedIn || guestResumeDetails.github || guestResumeDetails.portfolio;
      if (!hasMeaningfulProjects && !hasHeaderLinks) {
        handleAutoPullFromResume(resume, false, false);
      }
    } else {
      setGuestResumeDetails((prev) => {
        if (!prev.projectLinks || prev.projectLinks.length === 0) {
          return {
            ...prev,
            projectLinks: [{ title: "", githubUrl: "", liveUrl: "" }],
          };
        }
        return prev;
      });
    }
    setShowResumeDetailsModal(true);
  };

  const handleSaveResumeDetails = async () => {
    try {
      setSavingDetails(true);
      const cleanedProjects = (guestResumeDetails.projectLinks || []).filter(
        (p) => p.title?.trim() || p.githubUrl?.trim() || p.liveUrl?.trim()
      );
      const finalDetails = {
        ...guestResumeDetails,
        projectLinks: cleanedProjects.length > 0 ? cleanedProjects : [{ title: "", githubUrl: "", liveUrl: "" }],
        template: selectedTemplate,
      };
      setGuestResumeDetails(finalDetails);
      try {
        localStorage.setItem(RESUME_DETAILS_STORAGE_KEY, JSON.stringify(finalDetails));
      } catch (_) {}

      if (isAuthenticated && user) {
        await updateAuthProfileAPI({
          name: user.name,
          avatar: user.avatar || "",
          resumePhone: finalDetails.phone || "",
          resumeLinkedIn: finalDetails.linkedIn || "",
          resumeGitHub: finalDetails.github || "",
          resumePortfolio: finalDetails.portfolio || "",
          resumeCustomLinks: finalDetails.customLinks || [],
          resumeProjectLinks: cleanedProjects,
          resumeTemplate: selectedTemplate,
          resumeExperience: finalDetails.experience || "",
        });
        if (typeof refreshUser === "function") {
          await refreshUser();
        }
        showNotification("Saved to your account profile & resume session!");
      } else {
        showNotification("Resume details & project links saved!");
      }
      setShowResumeDetailsModal(false);
    } catch (err) {
      console.warn("Could not save to profile API:", err);
      showNotification("Saved for this session!");
      setShowResumeDetailsModal(false);
    } finally {
      setSavingDetails(false);
    }
  };

  useEffect(() => {
    if (showResumeDetailsModal && resume) {
      const isProjectsEmpty = !guestResumeDetails.projectLinks || guestResumeDetails.projectLinks.length === 0 || guestResumeDetails.projectLinks.every((p) => !p.title && !p.githubUrl && !p.liveUrl);
      const isHeaderEmpty = !guestResumeDetails.phone && !guestResumeDetails.linkedIn && !guestResumeDetails.github && !guestResumeDetails.portfolio;
      if (isProjectsEmpty && isHeaderEmpty) {
        handleAutoPullFromResume(resume, false, false);
      }
    }
  }, [showResumeDetailsModal]);

  // Anti-Repetition & RAG Question Memory Mode
  const [noRepeatedQuestions, setNoRepeatedQuestions] = useState(getNoRepeatedQuestions);

  // Excluded Questions (Anti-Repetition from uploaded PDFs)
  const [excludedQuestions, setExcludedQuestions] = useState(() => {
    try {
      const saved = localStorage.getItem("interview_pal_excluded_questions");
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  const [excludedFiles, setExcludedFiles] = useState(() => {
    try {
      const saved = localStorage.getItem("interview_pal_excluded_files");
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "interview_pal_excluded_questions",
        JSON.stringify(excludedQuestions),
      );
    } catch (e) {}
  }, [excludedQuestions]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "interview_pal_excluded_files",
        JSON.stringify(excludedFiles),
      );
    } catch (e) {}
  }, [excludedFiles]);

  // Interview-only standalone app (always Topic-Based Interview, no resume upload)
  const [mode] = useState("topics");

  const [topics, setTopics] = useState(() => {
    try {
      return localStorage.getItem("interview_pal_topics") || "";
    } catch {
      return "";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("interview_pal_topics", topics);
    } catch (e) {}
  }, [topics]);

  const [topicLoading, setTopicLoading] = useState(false);

  const sampleTopics = [
    "Java & Spring Boot",
    "Angular & TypeScript",
    "System Design",
    "Microservices",
    "React & Node.js",
    "Docker & Kubernetes",
    "Python & SQL",
    "Kafka & Redis",
  ];

  // Backend status: 'warming' | 'ready_unconfirmed' | 'ready'
  const [backendStatus, setBackendStatus] = useState("warming");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const isBackendReady = backendStatus === "ready";

  // New state for checkboxes
  const [options, setOptions] = useState({
    improveResume: false,
    aiInterview: false,
  });

  const handleAddTopic = (t) => {
    setTopics((prev) => (prev ? `${prev}, ${t}` : t));
  };

  // Question Breakdown State (Strictly 20 total limit, persisted across sessions)
  const [questionCounts, setQuestionCounts] = useState(getInitialQuestionCounts);

  useEffect(() => {
    try {
      localStorage.setItem(
        "interview_pal_question_counts",
        JSON.stringify(questionCounts),
      );
    } catch (e) {
      console.warn("Failed to persist questionCounts to localStorage:", e);
    }
  }, [questionCounts]);

  // Question Timers State (Persisted across sessions)
  const [questionTimers, setQuestionTimers] = useState(getInitialQuestionTimers);

  useEffect(() => {
    try {
      localStorage.setItem(
        "interview_pal_question_timers",
        JSON.stringify(questionTimers),
      );
    } catch (e) {
      console.warn("Failed to persist questionTimers to localStorage:", e);
    }
  }, [questionTimers]);

  const handleTimerChange = (diffKey, delta) => {
    setQuestionTimers((prev) => {
      const current = prev[diffKey] || 60;
      const next = Math.max(15, Math.min(600, current + delta));
      return { ...prev, [diffKey]: next };
    });
  };

  // Interviewer Portal Admin Modal (Discreet / Hidden Behind Credentials)
  const [showAdminModal, setShowAdminModal] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        setShowAdminModal((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const totalQuestions =
    (Number(questionCounts.easy) || 0) +
    (Number(questionCounts.medium) || 0) +
    (Number(questionCounts.hard) || 0) +
    (Number(questionCounts.scenario) || 0) +
    (Number(questionCounts.impossible) || 0);

  const QUESTION_PRESETS = [
    {
      id: "balanced",
      name: "Balanced Mix",
      desc: "4 of each level",
      counts: { easy: 4, medium: 4, hard: 4, scenario: 4, impossible: 4 },
    },
    {
      id: "system-design",
      name: " System Design & Scenarios",
      desc: "Heavy scenario focus",
      counts: { easy: 1, medium: 2, hard: 5, scenario: 8, impossible: 4 },
    },
    {
      id: "internals",
      name: "Deep Internals & Scale",
      desc: "Hard + impossible focus",
      counts: { easy: 1, medium: 3, hard: 7, scenario: 4, impossible: 5 },
    },
    {
      id: "fundamentals",
      name: " Foundations First",
      desc: "Easy & medium focus",
      counts: { easy: 7, medium: 7, hard: 4, scenario: 2, impossible: 0 },
    },
  ];

  const CATEGORIES = [
    {
      key: "easy",
      label: "Easy",
      icon: "",
      tagClass: "pill-easy",
      desc: "Syntax fundamentals, definitions & core concepts",
    },
    {
      key: "medium",
      label: "Medium",
      icon: "",
      tagClass: "pill-medium",
      desc: "Practical application, trade-offs & idioms",
    },
    {
      key: "hard",
      label: "Hard",
      icon: "",
      tagClass: "pill-hard",
      desc: "Deep runtime internals, concurrency & locks",
    },
    {
      key: "scenario",
      label: "Scenario-Based",
      icon: "",
      tagClass: "pill-scenario",
      desc: "System design, real-world architecture & recovery",
    },
    {
      key: "impossible",
      label: "Impossible",
      icon: "",
      tagClass: "pill-impossible",
      desc: "Catastrophic scale, consensus & failover",
    },
  ];

  const handleCountChange = (cat, delta) => {
    setQuestionCounts((prev) => {
      const current = prev[cat] || 0;
      const next = Math.max(0, current + delta);
      const currTotal =
        (prev.easy || 0) +
        (prev.medium || 0) +
        (prev.hard || 0) +
        (prev.scenario || 0) +
        (prev.impossible || 0);
      const newTotal = currTotal + (next - current);

      if (delta > 0 && newTotal > 20) {
        showNotification("Total limit is 20 questions. Decrease another category to add here.");
        return prev;
      }
      return { ...prev, [cat]: next };
    });
  };

  const handleSetDirectCount = (cat, val) => {
    const num = Math.max(0, Math.min(20, parseInt(val, 10) || 0));
    setQuestionCounts((prev) => {
      const currTotal =
        (prev.easy || 0) +
        (prev.medium || 0) +
        (prev.hard || 0) +
        (prev.scenario || 0) +
        (prev.impossible || 0);
      const newTotal = currTotal + (num - (prev[cat] || 0));
      if (newTotal > 20) {
        showNotification("Total limit is 20 questions. Decrease another category to add here.");
        return prev;
      }
      return { ...prev, [cat]: num };
    });
  };

  const handleAutoBalance = () => {
    const diff = 20 - totalQuestions;
    if (diff === 0) return;
    if (diff > 0) {
      setQuestionCounts((prev) => ({
        ...prev,
        scenario: (prev.scenario || 0) + diff,
      }));
      showNotification(`Added ${diff} question(s) to Scenario-Based to reach 20!`);
    } else {
      let toReduce = -diff;
      const copy = { ...questionCounts };
      const order = ["scenario", "impossible", "hard", "medium", "easy"];
      for (const k of order) {
        if (copy[k] > 0 && toReduce > 0) {
          const deduct = Math.min(copy[k], toReduce);
          copy[k] -= deduct;
          toReduce -= deduct;
        }
      }
      setQuestionCounts(copy);
      showNotification(`Balanced question distribution back to exactly 20!`);
    }
  };

  const handleTopicInterviewSubmit = async () => {
    if (!topics.trim()) {
      showNotification(
        "Please enter at least one topic (e.g. Java, Angular, System Design).",
      );
      return;
    }

    if (totalQuestions !== 20) {
      showNotification(
        `Total questions must equal exactly 20 (currently ${totalQuestions}). Click "Auto-Balance to 20" or adjust counters.`,
      );
      return;
    }

    if (!isAuthenticated) {
      const allowance = getGuestSessionAllowance();
      if (allowance <= 0) {
        showNotification(
          "Limit for using interview services without logging in for today reached. Please register/login to continue or come back tomorrow.",
        );
        setShowAuthModal(true);
        return;
      }
    }

    try {
      setTopicLoading(true);
      const response = await generateTopicQuestionsAPI({
        topics: topics.trim(),
        easy: questionCounts.easy,
        medium: questionCounts.medium,
        hard: questionCounts.hard,
        scenario: questionCounts.scenario,
        impossible: questionCounts.impossible,
        excludedQuestions: noRepeatedQuestions ? excludedQuestions : [],
        noRepeatedQuestions,
        clientId: getOrCreateClientId(),
      });
      const questions = response.data?.possibleQuestions;
      const difficulties = response.data?.questionDifficulties;

      if (!questions || questions.length === 0) {
        showNotification("Failed to generate questions. Please try again.");
        return;
      }

      // Directly save questions to RAG Vector Memory when AI sends them
      let activeExcluded = excludedQuestions;
      if (noRepeatedQuestions) {
        activeExcluded = await rememberQuestionsDirectly(questions, rememberQuestionsAPI);
        setExcludedQuestions(activeExcluded);
      }

      if (!isAuthenticated) {
        consumeGuestSessionAllowance();
      }

      showNotification("20 Custom questions generated! Launching interview...");
      navigate("/interview", {
        state: {
          result: {
            possibleQuestions: questions,
            questionDifficulties: difficulties,
            topics: topics.trim(),
            isCustomDistribution: true,
            questionCounts,
            questionTimers,
            excludedQuestions: activeExcluded,
            noRepeatedQuestions,
          },
        },
      });
    } catch (error) {
      const code = error.response?.data?.code;
      const msg = error.response?.data?.message;
      if (code === "RATE_LIMITED_5M") {
        showNotification(` ${msg}`);
      } else if (code === "CONFIG_ERROR") {
        showNotification(`${msg}`);
      } else if (code === "HIGH_TRAFFIC") {
        showNotification(
          "Servers are experiencing high traffic. Please try again later.",
        );
      } else if (code === "RATE_LIMITED") {
        showNotification(
          " Please avoid very frequent submissions. Try again in a minute.",
        );
      } else {
        showNotification(
          `${msg || "Server is warming up. Please hold on a moment and try again."}`,
        );
      }
    } finally {
      setTopicLoading(false);
    }
  };


  // 1. Poll backend health on initial load
  useEffect(() => {
    let isMounted = true;
    let intervalId = null;
    let secondsElapsed = 0;

    const timerId = setInterval(() => {
      secondsElapsed += 1;
      setElapsedSeconds(secondsElapsed);
    }, 1000);

    const checkHealth = async () => {
      try {
        const response = await checkBackendHealth();
        if (response.status === 200 && response.data?.status === "ok") {
          if (isMounted) {
            // If backend replied quickly (within 3 seconds), it was already live!
            // Skip the blocking modal screen entirely and transition straight to "ready"
            if (secondsElapsed <= 3) {
              setBackendStatus("ready");
            } else {
              setBackendStatus((prev) =>
                prev === "ready" ? "ready" : "ready_unconfirmed",
              );
            }
            clearInterval(intervalId);
            clearInterval(timerId);
          }
        }
      } catch (err) {
        // Backend still spinning up
      }
    };

    checkHealth();
    intervalId = setInterval(checkHealth, 2500);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
      clearInterval(timerId);
    };
  }, []);

  // 2. Suggestion email popup (triggers only after backend is confirmed ready)
  useEffect(() => {
    if (!isBackendReady) return;

    const showTimer = setTimeout(() => {
      setModalMessage(
        <p>
          For any queries or suggestions, contact{" "}
          <a href="mailto:ai.interviewer.messenger@gmail.com">
            ai.interviewer.messenger@gmail.com
          </a>
        </p>,
      );
      setShowModal(true);

      const hideTimer = setTimeout(() => {
        setShowModal(false);
      }, 5000);

      return () => clearTimeout(hideTimer);
    }, 3000);

    return () => clearTimeout(showTimer);
  }, [isBackendReady]);

  const handleProceed = () => {
    setBackendStatus("ready");
    showNotification("Server is live! Ready for your interview.");
  };

  const handleManualRetry = async () => {
    try {
      const res = await checkBackendHealth();
      if (res.status === 200 && res.data?.status === "ok") {
        setBackendStatus("ready");
        showNotification("Server is live! Ready for your interview.");
      } else {
        showNotification(" Server is still warming up. Please hold on...");
      }
    } catch (err) {
      showNotification(" Server is still warming up. Please hold on...");
    }
  };

  const showNotification = (message) => {
    setToastMessage(message);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 4000);
  };

  const handleCheckboxChange = (e) => {
    const { name, checked } = e.target;
    setOptions((prev) => ({ ...prev, [name]: checked }));
  };

  const cleanChangeText = (raw) =>
    String(raw || "")
      .replace(/<[^>]*>/g, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .trim();

  const downloadPdfFromBase64 = (b64, baseName) => {
    if (!b64) return;
    const link = document.createElement("a");
    link.href = `data:application/pdf;base64,${b64}`;
    const name = baseName || (resume?.name ? resume.name.replace(/\.[^/.]+$/, "") : "Resume");
    link.download = `Improved_${name}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePreviewTemplateSwitch = async (nextTemplateId, triggerPdfDownload = false) => {
    setSelectedTemplate(nextTemplateId);
    if (!result?.improvedResumeData) {
      if (triggerPdfDownload && resumePdfBase64) {
        downloadPdfFromBase64(resumePdfBase64);
      }
      return;
    }
    try {
      setPreviewRendering(true);
      const res = await renderResumeAPI({
        templateId: nextTemplateId,
        data: result.improvedResumeData,
        includePdf: Boolean(triggerPdfDownload),
      });
      const data = res?.data;
      if (data?.improvedResumeHTML) {
        setResult((prev) => ({
          ...prev,
          improvedResumeHTML: data.improvedResumeHTML,
          improvedResumeData: data.improvedResumeData || prev?.improvedResumeData,
        }));
      }
      if (data?.pdfBase64) {
        setResumePdfBase64(data.pdfBase64);
        if (triggerPdfDownload) {
          downloadPdfFromBase64(data.pdfBase64);
          showNotification("PDF resume downloaded with updated template!");
        }
      } else if (triggerPdfDownload && resumePdfBase64) {
        downloadPdfFromBase64(resumePdfBase64);
      }
    } catch (err) {
      showNotification(err?.response?.data?.message || "Failed to switch resume template");
    } finally {
      setPreviewRendering(false);
    }
  };

  const downloadHtmlResume = (content, baseName) => {
    if (!content) return;
    const blob = new Blob([content], { type: "text/html;charset=utf-8" });
    const htmlUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = htmlUrl;
    const name = baseName || (resume?.name ? resume.name.replace(/\.[^/.]+$/, "") : "Resume");
    link.download = `Improved_${name}.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(htmlUrl), 1000);
  };

  const handleSubmit = async () => {
    if (!resume || !jd) {
      showNotification("Please upload a resume and paste the JD.");
      return;
    }

    if (options.aiInterview && !isAuthenticated) {
      const allowance = getGuestSessionAllowance();
      if (allowance <= 0) {
        showNotification(
          "Limit for using interview services without logging in for today reached. Please register/login to continue or come back tomorrow.",
        );
        setShowAuthModal(true);
        return;
      }
    }

    const formData = new FormData();
    formData.append("file", resume);
    formData.append("jobDescription", jd);
    formData.append("improveResume", options.improveResume);
    formData.append("aiInterview", options.aiInterview);
    formData.append("noRepeatedQuestions", noRepeatedQuestions);
    formData.append("clientId", getOrCreateClientId());
    formData.append("resumeTemplate", selectedTemplate);
    const hasDetails = guestResumeDetails.phone ||
      guestResumeDetails.linkedIn ||
      guestResumeDetails.github ||
      guestResumeDetails.portfolio ||
      (guestResumeDetails.customLinks && guestResumeDetails.customLinks.length > 0) ||
      (guestResumeDetails.projectLinks && guestResumeDetails.projectLinks.length > 0) ||
      guestResumeDetails.experience ||
      selectedTemplate;
    if (hasDetails) {
      formData.append("resumeDetails", JSON.stringify({
        ...guestResumeDetails,
        template: selectedTemplate,
      }));
    }
    if (noRepeatedQuestions && excludedQuestions.length > 0) {
      formData.append("excludedQuestions", JSON.stringify(excludedQuestions));
    }

    try {
      setLoading(true);
      setResumePdfBase64("");
      const response = await analyzeStuff(formData);
      const actualData = response.data.data;
      const pdfBase64 = response.data.pdfBase64;
      const htmlContent = actualData?.improvedResumeHTML;
      if (actualData) {
        setResult(actualData);
        if (noRepeatedQuestions && actualData.possibleQuestions && actualData.possibleQuestions.length > 0) {
          rememberQuestionsDirectly(actualData.possibleQuestions, rememberQuestionsAPI).then((updated) => {
            setExcludedQuestions(updated);
          });
        }
      }
      if (pdfBase64) {
        setResumePdfBase64(pdfBase64);
      }

      // 3. Trigger Resume download cleanly as PDF (or open preview if HTML only)
      if (pdfBase64) {
        downloadPdfFromBase64(pdfBase64);
        showNotification("Analysis complete & PDF Resume downloaded! Use Preview Resume to switch templates anytime.");
      } else if (htmlContent) {
        setShowResumePreviewModal(true);
        showNotification("Analysis complete! Opened live resume preview (PDF engine unavailable).");
      } else {
        showNotification("Analysis complete!");
      }
    } catch (error) {
      const code = error.response?.data?.code;
      const msg = error.response?.data?.message;
      if (code === "RATE_LIMITED_5M") {
        showNotification(` ${msg}`);
      } else if (code === "CONFIG_ERROR") {
        showNotification(`${msg}`);
      } else if (code === "HIGH_TRAFFIC") {
        showNotification("Servers are experiencing high traffic. Please try again later.");
      } else if (code === "RATE_LIMITED") {
        showNotification(" Please avoid very frequent submissions. Try again in a minute.");
      } else {
        showNotification(`${msg || "Server is warming up. Please hold on a moment and try again."}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleStartInterview = () => {
    if (!result) {
      showNotification("Please analyze resume first!");
      return;
    }
    if (!isAuthenticated) {
      const allowance = getGuestSessionAllowance();
      if (allowance <= 0) {
        showNotification(
          "Limit for using interview services without logging in for today reached. Please register/login to continue or come back tomorrow.",
        );
        setShowAuthModal(true);
        return;
      }
      consumeGuestSessionAllowance();
    }

    navigate("/interview", {
      state: {
        result: {
          ...result,
          questionTimers,
          excludedQuestions,
          noRepeatedQuestions,
        },
      },
    });
  };

  return (
    <div className="home-container unified-app-layout">
      {/* 1. Global Navigation Bar spanning the full page width */}
      <header className="app-top-nav">
        <div className="nav-inner-container">
          <div className="nav-brand-group">
            <span className="nav-brand-name">Take Interview</span>
          </div>

          <div className="nav-center-item">
            <SisterProjectsNav currentApp="interview-pal" />
          </div>

          <div className="nav-right-actions">
            {isAuthenticated && isUserAdminOrGod(user) && (
              <button
                type="button"
                className="nav-admin-link-btn"
                onClick={() => navigate("/admin")}
                title="Open Admin Dashboard"
              >
                Admin
              </button>
            )}
            {isAuthenticated ? (
              <button
                type="button"
                className="user-profile-chip"
                onClick={() => setShowAuthModal(true)}
                title="View Account & Cloud Anti-Repetition Status"
              >
                <div className="chip-avatar">
                  {user?.avatar ? (
                    <img src={user.avatar} alt="Avatar" />
                  ) : (
                    (user?.name?.[0] || user?.email?.[0] || "U").toUpperCase()
                  )}
                </div>
                <span className="chip-name">{user?.name || user?.email}</span>
                {!user?.hasPassword && (
                  <span className="chip-work-login-pill">Set Work Login</span>
                )}
                <span className="chip-memory-pill">
                  {doneQuestionsCount} Remembered
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="auth-login-trigger-btn"
                onClick={() => setShowAuthModal(true)}
              >
                Sign In / Sign Up
              </button>
            )}

            {/* Theme Toggle Button */}
            <button
              type="button"
              className="nav-theme-toggle-btn"
              onClick={toggleTheme}
              title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              <span className="material-symbols-outlined" style={{ fontSize: "18px", verticalAlign: "middle" }}>
                {isDark ? "light_mode" : "dark_mode"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* 2. Main Workspace Layout (Seamless full-page single part) */}
      <main className="home-workspace-container">
        <section className="workspace-hero-header">
          <h1>First-Round Technical Interview</h1>
          <p>
            Run structured technical screenings around any role or skill set, complete with live coding, MCQs, and instant evaluation.
          </p>
        </section>

        <div className="unified-workspace-body">

        {mode === "topics" ? (
          <div className="topic-interview-panel">
            <div className="topic-header">
              <h3>Target Interview Topics</h3>
              <p>
                Enter the technologies, frameworks, or concepts you want to be
                interviewed on (e.g., <strong>Java, Angular, System Design</strong>).
                Customize your exact 20-question difficulty distribution below.
              </p>
            </div>

            <textarea
              className="topic-textarea"
              placeholder="e.g. Java, Spring Boot, Angular, System Design, Microservices, SQL, Kafka..."
              value={topics}
              onChange={(e) => setTopics(e.target.value)}
              disabled={!isBackendReady || topicLoading}
              rows={3}
            />

            <div className="topic-suggestions">
              <span className="suggestion-label">Quick Suggestions (click to add):</span>
              <div className="suggestion-pills">
                {sampleTopics.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="suggestion-pill"
                    onClick={() => handleAddTopic(item)}
                    disabled={!isBackendReady || topicLoading}
                  >
                    + {item}
                  </button>
                ))}
              </div>
            </div>

            {/* Question Breakdown Configuration Section */}
            <div className="question-breakdown-section">
              <div className="breakdown-header-row">
                <div className="breakdown-title-box">
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "4px" }}>
                    <h4 style={{ margin: 0 }}>Customize Question Breakdown</h4>
                    <span className="saved-indicator-pill" title="Your chosen question counts are automatically saved across browser sessions">
                      Saved Across Sessions
                    </span>
                  </div>
                  <p>
                    Adjust question types to target your preparation goals (e.g. heavy system design, deep internals, or foundations). Total limit is strictly <strong>20 questions</strong>.
                  </p>
                </div>

                <div className="preset-selector-row">
                  <span className="preset-label">Quick Presets:</span>
                  <div className="preset-buttons">
                    {QUESTION_PRESETS.map((p) => {
                      const isActive =
                        questionCounts.easy === p.counts.easy &&
                        questionCounts.medium === p.counts.medium &&
                        questionCounts.hard === p.counts.hard &&
                        questionCounts.scenario === p.counts.scenario &&
                        questionCounts.impossible === p.counts.impossible;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`preset-btn ${isActive ? "active" : ""}`}
                          onClick={() => setQuestionCounts(p.counts)}
                          disabled={!isBackendReady || topicLoading}
                          title={p.desc}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Steppers Grid */}
              <div className="distribution-grid">
                {CATEGORIES.map((cat) => {
                  const count = questionCounts[cat.key] || 0;
                  return (
                    <div key={cat.key} className={`category-card ${cat.key}`}>
                      <div className="category-meta-row">
                        <span className="category-icon">{cat.icon}</span>
                        <div className="category-titles">
                          <span className="category-name">{cat.label}</span>
                          <span className="category-desc">{cat.desc}</span>
                        </div>
                      </div>

                      <div className="stepper-box">
                        <button
                          type="button"
                          className="stepper-btn minus"
                          onClick={() => handleCountChange(cat.key, -1)}
                          disabled={count <= 0 || !isBackendReady || topicLoading}
                          title="Decrease"
                        >
                          –
                        </button>

                        <input
                          type="number"
                          className="stepper-input"
                          min="0"
                          max="20"
                          value={count}
                          onChange={(e) => handleSetDirectCount(cat.key, e.target.value)}
                          disabled={!isBackendReady || topicLoading}
                        />

                        <button
                          type="button"
                          className="stepper-btn plus"
                          onClick={() => handleCountChange(cat.key, 1)}
                          disabled={totalQuestions >= 20 || !isBackendReady || topicLoading}
                          title={totalQuestions >= 20 ? "Total is already 20" : "Increase"}
                        >
                          +
                        </button>
                      </div>

                      {/* Question Timer Stepper */}
                      <div className="stepper-box timer-stepper-box" title={`Allowed time per question for ${cat.label}`}>
                        <span className="stepper-label-prefix" title="Question Timer"></span>
                        <button
                          type="button"
                          className="stepper-btn minus"
                          onClick={() => handleTimerChange(cat.key, -15)}
                          disabled={questionTimers[cat.key] <= 15 || !isBackendReady || topicLoading}
                          title="Decrease timer by 15s"
                        >
                          –
                        </button>
                        <span className="timer-display-val">
                          {questionTimers[cat.key] || 60}s
                        </span>
                        <button
                          type="button"
                          className="stepper-btn plus"
                          onClick={() => handleTimerChange(cat.key, 15)}
                          disabled={questionTimers[cat.key] >= 600 || !isBackendReady || topicLoading}
                          title="Increase timer by 15s"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* DSA Coding & MCQ Practice Card (Locked for guests to run/submit) */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "16px",
                  flexWrap: "wrap",
                  padding: "16px 20px",
                  marginTop: "14px",
                  borderRadius: "14px",
                  border: "1px solid var(--border-subtle)",
                  background: "var(--bg-card)",
                  boxShadow: "var(--shadow-card)",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", maxWidth: "580px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 600, fontSize: "0.95rem", color: "var(--text-main)" }}>
                      DSA Coding &amp; MCQs (Java, C++, Python, JS)
                    </span>
                    {!isAuthenticated ? (
                      <span
                        style={{
                          fontSize: "0.7rem",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "9999px",
                          background: "var(--status-warn-bg)",
                          color: "var(--status-warn)",
                          border: "1px solid var(--status-warn-border)",
                        }}
                      >
                        Locked &middot; Sign in to run
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: "0.7rem",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "9999px",
                          background: "var(--status-ok-bg)",
                          color: "var(--status-ok)",
                          border: "1px solid var(--status-ok-border)",
                        }}
                      >
                        Unlocked
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: "0.84rem", color: "var(--text-muted)", lineHeight: 1.45 }}>
                    {isAuthenticated
                      ? "Practice LeetCode-style coding problems and MCQs right alongside your interview. 100 runs/month for regular accounts; unlimited for admins."
                      : "Browse problems and MCQs freely. Sign in to run and submit code (100 runs/month free; unlimited for admins)."}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {!isAuthenticated && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: "8px 16px", fontSize: "0.84rem" }}
                      onClick={() => {
                        setAuthModalTab("signin");
                        setShowAuthModal(true);
                      }}
                    >
                      Sign In to Unlock
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: "8px 16px", fontSize: "0.84rem" }}
                    onClick={() => setShowHomeDSA(true)}
                  >
                    {isAuthenticated ? "Open DSA & MCQ Studio" : "Preview Questions"}
                  </button>
                </div>
              </div>

              {/* Total Question Tracker Bar */}
              <div className={`total-tracker-card ${totalQuestions === 20 ? "valid" : "invalid"}`}>
                <div className="tracker-info">
                  <div className="tracker-status-row">
                    <span className="tracker-title">Total Questions:</span>
                    <span className={`tracker-badge ${totalQuestions === 20 ? "badge-success" : "badge-warning"}`}>
                      {totalQuestions === 20 ? (
                        "Exactly 20 / 20 Questions Configured"
                      ) : totalQuestions < 20 ? (
                        `${totalQuestions} / 20 Questions (${20 - totalQuestions} more needed)`
                      ) : (
                        `${totalQuestions} / 20 Questions (${totalQuestions - 20} over limit)`
                      )}
                    </span>
                  </div>

                  <div className="tracker-progress-track">
                    <div
                      className={`tracker-progress-fill ${totalQuestions === 20 ? "fill-complete" : totalQuestions > 20 ? "fill-overflow" : "fill-building"}`}
                      style={{ width: `${Math.min(100, (totalQuestions / 20) * 100)}%` }}
                    ></div>
                  </div>
                </div>

                {totalQuestions !== 20 && (
                  <button
                    type="button"
                    className="auto-balance-btn"
                    onClick={handleAutoBalance}
                    disabled={!isBackendReady || topicLoading}
                  >
                    Auto-Balance to 20
                  </button>
                )}
              </div>
            </div>

            {/* Cloud Anti-Repetition Status Banner */}
            {isAuthenticated ? (
              <div className="cloud-anti-repetition-banner active">
                <div className="banner-icon-side">
                  <span className="sparkle-icon"></span>
                </div>
                <div className="banner-content-side">
                  <div className="banner-headline">
                    <strong>Cloud Anti-Repetition Active</strong>
                    <span className="banner-count-pill">
                      {doneQuestionsCount} questions remembered
                    </span>
                  </div>
                  <p className="banner-subtext">
                    All completed questions are saved in your account and automatically excluded so the AI will never repeat these concepts! (Manual PDF upload below is optional).
                  </p>
                </div>
                <button
                  type="button"
                  className="banner-manage-btn"
                  onClick={() => setShowAuthModal(true)}
                >
                  Manage Memory
                </button>
              </div>
            ) : (
              <div
                className="cloud-anti-repetition-banner guest"
                onClick={() => setShowAuthModal(true)}
                title="Click to Sign In or Sign Up"
              >
                <span className="material-symbols-outlined guest-icon" style={{ fontSize: "18px" }}>cloud_done</span>
                <div className="guest-text">
                  <strong>Save time with Cloud Memory:</strong> Sign in with Google or Email OTP to automatically remember answered questions across sessions without uploading PDFs.
                </div>
                <button type="button" className="guest-action-pill">
                  Sign In / Sign Up →
                </button>
              </div>
            )}

            {/* Question Memory & Anti-Repetition */}
            <QuestionExclusionUpload
              excludedQuestions={excludedQuestions}
              setExcludedQuestions={setExcludedQuestions}
              excludedFiles={excludedFiles}
              setExcludedFiles={setExcludedFiles}
              noRepeatedQuestions={noRepeatedQuestions}
              setNoRepeatedQuestions={setNoRepeatedQuestions}
              disabled={!isBackendReady || topicLoading}
              onNotify={showNotification}
            />

            <div className="actions" style={{ marginTop: "10px" }}>
              <button
                className="btn-primary"
                onClick={handleTopicInterviewSubmit}
                disabled={topicLoading || !isBackendReady || totalQuestions !== 20 || !topics.trim()}
              >
                {topicLoading
                  ? "Generating 20 Custom Questions..."
                  : !isBackendReady
                  ? "Waiting for Server..."
                  : totalQuestions !== 20
                  ? `Fix Total Questions (${totalQuestions}/20)`
                  : "Start 20-Question Customized Interview"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="input-grid">
              <div className="panel upload-area">
                <h3>1. Upload Resume</h3>
                <div className="panel-content">
                  <ResumeUpload
                    setResume={handleResumeUpload}
                    notify={showNotification}
                    disabled={!isBackendReady}
                  />
                </div>
              </div>

              <div className="panel jd-area">
                <h3>2. Job Description</h3>
                <div className="panel-content">
                  <JDInput jd={jd} setJd={setJd} disabled={!isBackendReady} />
                  <div style={{ marginTop: 10, display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="profile-settings-back-btn"
                      onClick={openResumeDetailsModal}
                    >
                      {isAuthenticated ? "Customize resume details, links & experience" : "Add contact details, links & experience"}
                    </button>
                    {isAuthenticated && (
                      <small style={{ opacity: 0.78 }}>
                        (Pre-filled from your profile)
                      </small>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* This is the only addition - wrapped to match your panel styling */}
            <div
              className="panel options-area"
              style={{ marginTop: "20px", textAlign: "center" }}
            >
              <h3>3. Select Services (Optional)</h3>
              <div
                style={{
                  display: "flex",
                  justifyContent: "center",
                  gap: "20px",
                  padding: "10px",
                }}
              >
                <label style={{ opacity: !isBackendReady ? 0.6 : 1, cursor: !isBackendReady ? "not-allowed" : "pointer" }}>
                  <input
                    type="checkbox"
                    name="improveResume"
                    checked={options.improveResume}
                    onChange={handleCheckboxChange}
                    disabled={!isBackendReady}
                  />
                  {" Improve Resume"}
                </label>
                <label style={{ opacity: !isBackendReady ? 0.6 : 1, cursor: !isBackendReady ? "not-allowed" : "pointer" }}>
                  <input
                    type="checkbox"
                    name="aiInterview"
                    checked={options.aiInterview}
                    onChange={handleCheckboxChange}
                    disabled={!isBackendReady}
                  />
                  {" AI Interview"}
                </label>
              </div>
            </div>

            {options.improveResume && (
              <div
                className="panel"
                style={{
                  marginTop: "16px",
                  padding: "18px 20px",
                  background: "rgba(15, 23, 42, 0.6)",
                  borderRadius: "12px",
                  border: "1px solid rgba(59, 130, 246, 0.35)",
                  textAlign: "left",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: "15px", fontWeight: "700", color: "#f8fafc", display: "flex", alignItems: "center", gap: "8px" }}>
                      <span>Select Resume Template</span>
                      <span style={{ fontSize: "11px", fontWeight: "600", padding: "2px 8px", borderRadius: "10px", background: "rgba(37, 99, 235, 0.2)", color: "#60a5fa", border: "1px solid rgba(37, 99, 235, 0.4)" }}>
                        Max 2 Pages
                      </span>
                    </h4>
                    <p style={{ margin: "4px 0 0 0", fontSize: "12px", color: "#94a3b8" }}>
                      Choose which design style the AI will use to build your tailored resume.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="profile-settings-back-btn"
                    onClick={openResumeDetailsModal}
                    style={{ fontSize: "12px", padding: "6px 14px", borderRadius: "8px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: "15px" }}>tune</span>
                    Edit Info &amp; Project Links
                  </button>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    gap: "10px",
                  }}
                >
                  {RESUME_TEMPLATES.map((tmpl) => {
                    const isSelected = selectedTemplate === tmpl.id;
                    return (
                      <div
                        key={tmpl.id}
                        onClick={() => {
                          setSelectedTemplate(tmpl.id);
                          setGuestResumeDetails((prev) => ({ ...prev, template: tmpl.id }));
                        }}
                        style={{
                          padding: "12px 14px",
                          borderRadius: "10px",
                          cursor: "pointer",
                          border: isSelected ? "2px solid #3b82f6" : "1px solid rgba(255, 255, 255, 0.1)",
                          background: isSelected ? "rgba(37, 99, 235, 0.2)" : "rgba(30, 41, 59, 0.5)",
                          boxShadow: isSelected ? "0 0 12px rgba(59, 130, 246, 0.3)" : "none",
                          transition: "all 0.2s ease",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                          <span style={{ fontWeight: "700", fontSize: "13px", color: isSelected ? "#93c5fd" : "#f1f5f9" }}>
                            {tmpl.name}
                          </span>
                          <span
                            style={{
                              fontSize: "10px",
                              fontWeight: "600",
                              padding: "2px 6px",
                              borderRadius: "6px",
                              background: isSelected ? "#2563eb" : "rgba(255, 255, 255, 0.08)",
                              color: isSelected ? "#ffffff" : "#94a3b8",
                            }}
                          >
                            {tmpl.badge}
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: "11px", color: isSelected ? "#cbd5e1" : "#94a3b8", lineHeight: "1.35" }}>
                          {tmpl.description}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {options.aiInterview && (
              <QuestionExclusionUpload
                excludedQuestions={excludedQuestions}
                setExcludedQuestions={setExcludedQuestions}
                excludedFiles={excludedFiles}
                setExcludedFiles={setExcludedFiles}
                noRepeatedQuestions={noRepeatedQuestions}
                setNoRepeatedQuestions={setNoRepeatedQuestions}
                disabled={!isBackendReady || loading}
                onNotify={showNotification}
              />
            )}

            <div className="actions">
              <button
                className="btn-primary"
                onClick={handleSubmit}
                disabled={loading || !isBackendReady}
              >
                {loading ? "Processing..." : !isBackendReady ? "Waiting for Server..." : "Run Selection"}
              </button>

              {result && options.aiInterview && (
                <button
                  className="btn-secondary"
                  onClick={handleStartInterview}
                  disabled={!isBackendReady}
                >
                  Start AI Interview
                </button>
              )}

              {result?.possibleQuestions && result.possibleQuestions.length > 0 && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    background: "rgba(99, 102, 241, 0.15)",
                    border: "1px solid rgba(99, 102, 241, 0.35)",
                    color: "#a5b4fc",
                  }}
                  onClick={() =>
                    downloadQuestionsPdf(result.possibleQuestions, {
                      title: "Resume & JD Tailored Assessment Questions",
                      topics: result.topics || "Software Engineering Assessment",
                      timers: questionTimers,
                      difficulties: result.questionDifficulties,
                    })
                  }
                  title="Download all generated assessment questions as a PDF file"
                >
                  Download Questions (PDF)
                </button>
              )}

              {result?.improvedResumeHTML && (
                <>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      background: "rgba(56, 189, 248, 0.14)",
                      border: "1px solid rgba(56, 189, 248, 0.35)",
                      color: "#7dd3fc",
                    }}
                    onClick={() => setShowResumePreviewModal(true)}
                    title="Preview your improved resume live and switch between 5 ATS templates"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>visibility</span>
                    Preview &amp; Switch Template
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      background: "rgba(16, 185, 129, 0.16)",
                      border: "1px solid rgba(16, 185, 129, 0.38)",
                      color: "#6ee7b7",
                    }}
                    disabled={previewRendering}
                    onClick={() => {
                      if (resumePdfBase64) {
                        downloadPdfFromBase64(resumePdfBase64);
                      } else {
                        handlePreviewTemplateSwitch(selectedTemplate, true);
                      }
                    }}
                    title="Download clean A4 PDF resume"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>picture_as_pdf</span>
                    {previewRendering ? "Generating PDF..." : "Download PDF Resume"}
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      background: "rgba(148, 163, 184, 0.1)",
                      border: "1px solid rgba(148, 163, 184, 0.28)",
                      color: "#cbd5e1",
                    }}
                    onClick={() => downloadHtmlResume(result.improvedResumeHTML)}
                    title="Download clean HTML version"
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>code</span>
                    Download HTML
                  </button>
                </>
              )}
            </div>

            {result && (
              <div className="results-container fade-in">
                <div className="divider"></div>

                {/*  NEW: Show the "Changes Made" card if the backend sent it */}
                {result.changesMade && cleanChangeText(result.changesMade) && (
                  <div
                    className="panel changes-made-card"
                    style={{ marginBottom: "20px" }}
                  >
                    <h3>Resume Improvements Applied</h3>
                    <div className="panel-content">
                      <p style={{ whiteSpace: "pre-line", lineHeight: "1.65" }}>
                        {cleanChangeText(result.changesMade)}
                      </p>
                    </div>
                  </div>
                )}

                {/* Show MatchResult ONLY if a matchScore exists */}
                {result.matchScore !== undefined && <MatchResult result={result} />}
              </div>
            )}
          </>
        )}
        </div>
      </main>

      {/* Render Free-Tier Cold-Start Modal */}
      <BackendWarmupModal
        status={backendStatus}
        elapsedSeconds={elapsedSeconds}
        onProceed={handleProceed}
        onRetry={handleManualRetry}
      />

      {showModal && (
        <div className="non-intrusive-modal glass-card">
          <div className="modal-content">
            <button
              className="close-mini-btn"
              onClick={() => setShowModal(false)}
            >
              ×
            </button>
            {modalMessage}
          </div>
          <div className="progress-bar-timer"></div>
        </div>
      )}

      {showToast && <div className="toast">{toastMessage}</div>}

      {showResumeDetailsModal && (
        <div className="resume-details-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowResumeDetailsModal(false); }}>
          <section className="resume-details-modal" role="dialog" aria-modal="true" aria-labelledby="resume-details-title">
            <button type="button" className="close-mini-btn" aria-label="Close" onClick={() => setShowResumeDetailsModal(false)}>×</button>
            <h2 id="resume-details-title">Resume Contact Details & Experience</h2>
            <p>Add phone, profile links, and your stated experience. Links will be formatted in clean clickable blue. What you state in experience will strictly take precedence over the JD.</p>

            {resume ? (
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  background: "rgba(37, 99, 235, 0.14)",
                  border: "1px solid rgba(59, 130, 246, 0.4)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  marginBottom: "14px",
                  gap: "10px",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontSize: "13px", fontWeight: "700", color: "#93c5fd" }}>
                    Uploaded Resume: {resume.name}
                  </div>
                  <div style={{ fontSize: "11.5px", color: "#cbd5e1", marginTop: "2px" }}>
                    {pullingResume
                      ? "Extracting phone, links & project repositories directly from your resume file..."
                      : "Auto-pulled contact details, profile links, project repos & experience."}
                  </div>
                </div>
                <button
                  type="button"
                  className="profile-settings-back-btn"
                  disabled={pullingResume}
                  onClick={() => handleAutoPullFromResume(resume, true, true)}
                  style={{
                    fontSize: "12px",
                    padding: "7px 15px",
                    background: "#2563eb",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "8px",
                    fontWeight: "600",
                    cursor: pullingResume ? "not-allowed" : "pointer",
                  }}
                >
                  {pullingResume ? "Pulling Details..." : "Re-pull from Resume"}
                </button>
              </div>
            ) : (
              <div
                style={{
                  background: "rgba(100, 116, 139, 0.12)",
                  border: "1px dashed rgba(148, 163, 184, 0.35)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  marginBottom: "14px",
                  fontSize: "12px",
                  color: "#cbd5e1",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <span className="material-symbols-outlined" style={{ fontSize: "16px", color: "#38bdf8" }}>lightbulb</span>
                <span>Tip: Upload your resume PDF in Step 1 to auto-pull all your contact links and GitHub project repos automatically, or enter them below.</span>
              </div>
            )}

            <label className="settings-field">
              <span>Resume Design Template <small>(Max 2 Pages)</small></span>
              <select
                className="auth-input"
                value={selectedTemplate}
                onChange={(e) => {
                  setSelectedTemplate(e.target.value);
                  setGuestResumeDetails((prev) => ({ ...prev, template: e.target.value }));
                }}
                style={{ background: "#1e293b", color: "#f8fafc" }}
              >
                {RESUME_TEMPLATES.map((tmpl) => (
                  <option key={tmpl.id} value={tmpl.id}>
                    {tmpl.name} ({tmpl.badge})
                  </option>
                ))}
              </select>
            </label>

            <label className="settings-field"><span>Phone number</span><input className="auth-input" type="tel" maxLength={40} placeholder="+1 555 010 1234" value={guestResumeDetails.phone} onChange={(e) => setGuestResumeDetails((prev) => ({ ...prev, phone: e.target.value }))} /></label>

            {/* Profile & Contact Links (Top Header) */}
            <div className="settings-field">
              <span>Profile & Contact Links <small>(Top Header Links)</small></span>
              
              <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                <span style={{ minWidth: 80, fontWeight: 600, fontSize: 12 }}>LinkedIn</span>
                <input
                  className="auth-input"
                  type="url"
                  placeholder="https://www.linkedin.com/in/username"
                  value={guestResumeDetails.linkedIn || ""}
                  onChange={(e) => setGuestResumeDetails((prev) => ({ ...prev, linkedIn: e.target.value }))}
                />
              </div>

              <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                <span style={{ minWidth: 80, fontWeight: 600, fontSize: 12 }}>GitHub</span>
                <input
                  className="auth-input"
                  type="url"
                  placeholder="https://github.com/username"
                  value={guestResumeDetails.github || ""}
                  onChange={(e) => setGuestResumeDetails((prev) => ({ ...prev, github: e.target.value }))}
                />
              </div>

              <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
                <span style={{ minWidth: 80, fontWeight: 600, fontSize: 12 }}>Portfolio</span>
                <input
                  className="auth-input"
                  type="url"
                  placeholder="https://yourportfolio.com"
                  value={guestResumeDetails.portfolio || ""}
                  onChange={(e) => setGuestResumeDetails((prev) => ({ ...prev, portfolio: e.target.value }))}
                />
              </div>

              {/* Custom profile links */}
              {(guestResumeDetails.customLinks || []).map((link, index) => (
                <div key={index} className="resume-link-row" style={{ marginTop: 8 }}>
                  <input
                    className="auth-input"
                    aria-label="Section or link title"
                    placeholder="Section/Link name (e.g. LeetCode, YouTube)…"
                    value={link.label}
                    onChange={(e) => setGuestResumeDetails((prev) => ({
                      ...prev,
                      customLinks: prev.customLinks.map((item, i) => i === index ? { ...item, label: e.target.value } : item)
                    }))}
                  />
                  <input
                    className="auth-input"
                    aria-label="Link URL"
                    type="url"
                    placeholder="https://…"
                    value={link.url}
                    onChange={(e) => setGuestResumeDetails((prev) => ({
                      ...prev,
                      customLinks: prev.customLinks.map((item, i) => i === index ? { ...item, url: e.target.value } : item)
                    }))}
                  />
                  <button
                    type="button"
                    className="profile-settings-back-btn"
                    onClick={() => setGuestResumeDetails((prev) => ({
                      ...prev,
                      customLinks: prev.customLinks.filter((_, i) => i !== index)
                    }))}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="profile-settings-back-btn"
                style={{ marginTop: 8 }}
                onClick={() => setGuestResumeDetails((prev) => ({
                  ...prev,
                  customLinks: [...(prev.customLinks || []), { label: "", url: "" }]
                }))}
              >
                + Add section / link
              </button>
            </div>

            {/* GitHub Section with GitHub Link and Live Link per project */}
            <div className="settings-field">
              <span>GitHub & Project Links <small>(GitHub link + Live link per project)</small></span>
              <small style={{ display: "block", marginBottom: 6 }}>
                These links will be attached directly to their corresponding projects in the Technical Projects section.
              </small>

              {pullingResume && (
                <div style={{ padding: "8px 12px", background: "rgba(37, 99, 235, 0.12)", border: "1px solid rgba(59, 130, 246, 0.3)", borderRadius: "8px", fontSize: "12px", color: "#93c5fa", marginBottom: "8px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>⏳ Auto-extracting projects &amp; repository links from your resume...</span>
                </div>
              )}

              {((guestResumeDetails.projectLinks && guestResumeDetails.projectLinks.length > 0)
                ? guestResumeDetails.projectLinks
                : [{ title: "", githubUrl: "", liveUrl: "" }]
              ).map((p, index) => (
                <div key={index} style={{ background: "rgba(0,0,0,0.03)", padding: 8, borderRadius: 6, marginTop: 8, display: "flex", flexDirection: "column", gap: 6 }}>
                  <input
                    className="auth-input"
                    placeholder="Project / Repository Name (e.g. InterviewPal, System Design)"
                    value={p.title || ""}
                    onChange={(e) => setGuestResumeDetails((prev) => {
                      const list = (prev.projectLinks && prev.projectLinks.length > 0) ? [...prev.projectLinks] : [{ title: "", githubUrl: "", liveUrl: "" }];
                      return {
                        ...prev,
                        projectLinks: list.map((item, i) => i === index ? { ...item, title: e.target.value } : item)
                      };
                    })}
                  />
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input
                      className="auth-input"
                      type="url"
                      placeholder="GitHub Link (https://github.com/…)"
                      value={p.githubUrl || ""}
                      onChange={(e) => setGuestResumeDetails((prev) => {
                        const list = (prev.projectLinks && prev.projectLinks.length > 0) ? [...prev.projectLinks] : [{ title: "", githubUrl: "", liveUrl: "" }];
                        return {
                          ...prev,
                          projectLinks: list.map((item, i) => i === index ? { ...item, githubUrl: e.target.value } : item)
                        };
                      })}
                    />
                    <input
                      className="auth-input"
                      type="url"
                      placeholder="Live Link (https://…)"
                      value={p.liveUrl || ""}
                      onChange={(e) => setGuestResumeDetails((prev) => {
                        const list = (prev.projectLinks && prev.projectLinks.length > 0) ? [...prev.projectLinks] : [{ title: "", githubUrl: "", liveUrl: "" }];
                        return {
                          ...prev,
                          projectLinks: list.map((item, i) => i === index ? { ...item, liveUrl: e.target.value } : item)
                        };
                      })}
                    />
                    <button
                      type="button"
                      className="profile-settings-back-btn"
                      onClick={() => setGuestResumeDetails((prev) => {
                        const list = (prev.projectLinks || []).filter((_, i) => i !== index);
                        return {
                          ...prev,
                          projectLinks: list.length > 0 ? list : [{ title: "", githubUrl: "", liveUrl: "" }]
                        };
                      })}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="profile-settings-back-btn"
                style={{ marginTop: 8 }}
                onClick={() => setGuestResumeDetails((prev) => ({
                  ...prev,
                  projectLinks: [...(prev.projectLinks || []), { title: "", githubUrl: "", liveUrl: "" }]
                }))}
              >
                + Add project (GitHub & Live link)
              </button>
            </div>
            <div className="settings-field">
              <span>Candidate Experience <small style={{ color: "#3b82f6", fontWeight: 600 }}>(Strict Precedence Over JD)</small></span>
              <textarea
                className="auth-input"
                rows={3}
                placeholder="e.g. 3+ years of experience with Rust, Svelte, distributed backend systems. The AI will strictly emphasize your stated technologies and actual seniority across all resume sections."
                value={guestResumeDetails.experience || ""}
                onChange={(e) => setGuestResumeDetails((prev) => ({ ...prev, experience: e.target.value }))}
                style={{ resize: "vertical", minHeight: "75px", fontFamily: "inherit", fontSize: "13px" }}
              />
              <small>Your stated experience & technologies strictly take precedence over your old resume text and the JD.</small>
            </div>
            <div className="resume-details-actions">
              <button type="button" className="profile-settings-back-btn" onClick={() => setShowResumeDetailsModal(false)}>
                Cancel
              </button>
              <button type="button" className="auth-submit-btn" disabled={savingDetails} onClick={handleSaveResumeDetails}>
                {savingDetails ? "Saving..." : "Save for this resume"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Interviewer Assessment Portal Trigger (Visible for God and Admins) */}
      {user && (user.role === "god" || user.role === "admin" || (user.email && (user.email.toLowerCase() === "parikshithkugve@gmail.com" || user.email.toLowerCase() === "parikshithkugve@gmail"))) && (
        <footer className="home-footer-discreet">
          <button
            type="button"
            className="interviewer-portal-btn admin-owner-btn"
            onClick={() => setShowAdminModal(true)}
            title="Interviewer Assessment Management Portal (Ctrl+Shift+L)"
          >
            Interviewer Assessment Portal ({(user.role === "god" || (user.email && (user.email.toLowerCase() === "parikshithkugve@gmail.com" || user.email.toLowerCase() === "parikshithkugve@gmail"))) ? "God" : "Admin"})
          </button>
        </footer>
      )}

      {/* Interviewer Admin Assessment Generator & Submissions Modal */}
      <InterviewerAdminModal
        isOpen={showAdminModal}
        onClose={() => setShowAdminModal(false)}
        defaultTopics={topics}
        questionCounts={questionCounts}
        questionTimers={questionTimers}
      />

      {/* User Authentication & Cloud Anti-Repetition Modal */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        initialTab={authModalTab}
      />

      {/* Interactive Live Resume Preview & Template Switcher Modal */}
      {showResumePreviewModal && result?.improvedResumeHTML && (
        <div
          className="resume-details-backdrop"
          style={{ zIndex: 10000, padding: "18px" }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowResumePreviewModal(false);
          }}
        >
          <section
            style={{
              width: "100%",
              maxWidth: "1080px",
              height: "90vh",
              background: "#0b1120",
              border: "1px solid rgba(56, 189, 248, 0.25)",
              borderRadius: "16px",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 25px 60px rgba(0, 0, 0, 0.75)",
            }}
          >
            <header
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                padding: "14px 20px",
                background: "rgba(15, 23, 42, 0.95)",
                borderBottom: "1px solid rgba(148, 163, 184, 0.16)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span className="material-symbols-outlined" style={{ color: "#10b981", fontSize: "20px" }}>
                  description
                </span>
                <div>
                  <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: "#f8fafc" }}>
                    ATS Resume Preview &amp; Export
                  </h3>
                  <span style={{ fontSize: "11px", color: "#94a3b8" }}>
                    Switch templates live with zero extra AI calls
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                {RESUME_TEMPLATES.map((tmpl) => {
                  const active = selectedTemplate === tmpl.id;
                  return (
                    <button
                      key={tmpl.id}
                      type="button"
                      disabled={previewRendering}
                      onClick={() => handlePreviewTemplateSwitch(tmpl.id, false)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "8px",
                        fontSize: "11px",
                        fontWeight: 600,
                        cursor: previewRendering ? "wait" : "pointer",
                        background: active ? "rgba(16, 185, 129, 0.2)" : "rgba(30, 41, 59, 0.75)",
                        border: active ? "1px solid #10b981" : "1px solid rgba(148, 163, 184, 0.22)",
                        color: active ? "#6ee7b7" : "#cbd5e1",
                      }}
                    >
                      {tmpl.badge}
                    </button>
                  );
                })}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <button
                  type="button"
                  disabled={previewRendering}
                  onClick={() => handlePreviewTemplateSwitch(selectedTemplate, true)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "7px 14px",
                    borderRadius: "8px",
                    border: "none",
                    background: "linear-gradient(135deg, #0d9488, #10b981)",
                    color: "#042f2e",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: previewRendering ? "wait" : "pointer",
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>picture_as_pdf</span>
                  {previewRendering ? "Rendering..." : "Download PDF"}
                </button>
                <button
                  type="button"
                  onClick={() => downloadHtmlResume(result.improvedResumeHTML)}
                  style={{
                    padding: "7px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(148, 163, 184, 0.3)",
                    background: "transparent",
                    color: "#e2e8f0",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  HTML
                </button>
                <button
                  type="button"
                  onClick={() => setShowResumePreviewModal(false)}
                  aria-label="Close resume preview"
                  style={{
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(148,163,184,0.2)",
                    color: "#cbd5e1",
                    width: "30px",
                    height: "30px",
                    borderRadius: "8px",
                    cursor: "pointer",
                    fontSize: "18px",
                    lineHeight: 1,
                  }}
                >
                  ×
                </button>
              </div>
            </header>

            <div style={{ flex: 1, padding: "16px", background: "#1e293b", overflow: "hidden" }}>
              <iframe
                title="Improved ATS Resume Preview"
                srcDoc={result.improvedResumeHTML}
                style={{
                  width: "100%",
                  height: "100%",
                  border: "none",
                  borderRadius: "8px",
                  background: "#ffffff",
                  boxShadow: "0 12px 35px rgba(0,0,0,0.45)",
                }}
              />
            </div>
          </section>
        </div>
      )}
      <DSAWorkspaceModal
        isOpen={showHomeDSA}
        onClose={() => setShowHomeDSA(false)}
        initialTopics={topicInput || ""}
      />
    </div>
  );
};

export default Home;
