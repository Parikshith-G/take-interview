import { useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import {
  Box,
  Container,
  Typography,
  Button,
  Grid,
  Paper,
  LinearProgress,
  Tabs,
  Tab,
  Chip,
  IconButton,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Snackbar,
  Alert,
  Divider,
  Tooltip,
} from "@mui/material";
import HomeIcon from "@mui/icons-material/Home";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DownloadIcon from "@mui/icons-material/Download";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LightModeIcon from "@mui/icons-material/LightMode";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import { useThemeMode } from "../../context/ThemeContext";
import SisterProjectsNav from "../SisterProjectsNav/SisterProjectsNav";

const InterviewResults = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { mode, toggleTheme, isDark } = useThemeMode();

  const evaluationResults = location.state?.evaluationResults || [];
  const summaryPdf = location.state?.summaryPdf;

  const [filter, setFilter] = useState("all");
  const [toastMessage, setToastMessage] = useState("");
  const [showToast, setShowToast] = useState(false);

  useEffect(() => {
    if (!evaluationResults || evaluationResults.length === 0) {
      navigate("/", { replace: true });
    }
  }, [evaluationResults, navigate]);

  if (!evaluationResults.length) return null;

  const triggerToast = (msg) => {
    setToastMessage(msg);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 3000);
  };

  // Calculations
  const totalScore = evaluationResults.reduce(
    (sum, a) => sum + (a.score || 0),
    0,
  );
  const maxPossibleScore = evaluationResults.length * 10;
  const passingPercentage = Math.round((totalScore / maxPossibleScore) * 100);

  // Difficulty Category Score Calculations
  const calcAvg = (items) => {
    if (!items || items.length === 0) return 0;
    const sum = items.reduce((acc, curr) => acc + (curr.score || 0), 0);
    return Number((sum / items.length).toFixed(1));
  };

  const getDiffClass = (diff) => {
    if (!diff) return "medium";
    const d = diff.toLowerCase();
    if (d.includes("easy")) return "easy";
    if (d.includes("medium")) return "medium";
    if (d.includes("hard")) return "hard";
    if (d.includes("scenario")) return "scenario";
    if (d.includes("impossible") || d.includes("scale")) return "impossible";
    return "adaptive";
  };

  const hasDifficultyTags = evaluationResults.some((q) => q.difficulty);
  const is20Questions = evaluationResults.length >= 20;
  const is15Questions = evaluationResults.length === 15;

  let easyQuestions = [];
  let mediumQuestions = [];
  let hardQuestions = [];
  let scenarioQuestions = [];
  let adaptiveProbingQuestions = [];
  let adaptiveScaleQuestions = [];

  if (hasDifficultyTags) {
    easyQuestions = evaluationResults.filter((q) => q.difficulty?.toLowerCase().includes("easy"));
    mediumQuestions = evaluationResults.filter((q) => q.difficulty?.toLowerCase().includes("medium"));
    hardQuestions = evaluationResults.filter((q) => q.difficulty?.toLowerCase().includes("hard"));
    scenarioQuestions = evaluationResults.filter((q) => q.difficulty?.toLowerCase().includes("scenario"));
    adaptiveScaleQuestions = evaluationResults.filter(
      (q) =>
        q.difficulty?.toLowerCase().includes("impossible") ||
        q.difficulty?.toLowerCase().includes("scale"),
    );
  } else if (is20Questions) {
    easyQuestions = evaluationResults.slice(0, 3);
    mediumQuestions = evaluationResults.slice(3, 6);
    hardQuestions = evaluationResults.slice(6, 9);
    scenarioQuestions = evaluationResults.slice(9, 10);
    adaptiveProbingQuestions = evaluationResults.slice(10, 15);
    adaptiveScaleQuestions = evaluationResults.slice(15, 20);
  } else if (is15Questions) {
    easyQuestions = evaluationResults.slice(0, 3);
    mediumQuestions = evaluationResults.slice(3, 6);
    hardQuestions = evaluationResults.slice(6, 9);
    scenarioQuestions = evaluationResults.slice(12, 15);
    adaptiveScaleQuestions = evaluationResults.slice(9, 12);
  } else {
    easyQuestions = evaluationResults.slice(0, Math.ceil(evaluationResults.length * 0.25));
    mediumQuestions = evaluationResults.slice(
      Math.ceil(evaluationResults.length * 0.25),
      Math.ceil(evaluationResults.length * 0.5),
    );
    hardQuestions = evaluationResults.slice(
      Math.ceil(evaluationResults.length * 0.5),
      Math.ceil(evaluationResults.length * 0.75),
    );
    adaptiveScaleQuestions = evaluationResults.slice(Math.ceil(evaluationResults.length * 0.75));
  }

  const categoryScores = [];
  if (easyQuestions.length > 0) {
    categoryScores.push({ label: "Easy Questions", avg: calcAvg(easyQuestions), count: easyQuestions.length, color: "#22c55e" });
  }
  if (mediumQuestions.length > 0) {
    categoryScores.push({ label: "Medium Questions", avg: calcAvg(mediumQuestions), count: mediumQuestions.length, color: "#3b82f6" });
  }
  if (hardQuestions.length > 0) {
    categoryScores.push({ label: "Hard Questions", avg: calcAvg(hardQuestions), count: hardQuestions.length, color: "#f97316" });
  }
  if (scenarioQuestions.length > 0) {
    categoryScores.push({
      label: hasDifficultyTags ? "Scenario-Based" : "Core Scenario",
      avg: calcAvg(scenarioQuestions),
      count: scenarioQuestions.length,
      color: "#a855f7",
    });
  }
  if (adaptiveProbingQuestions.length > 0) {
    categoryScores.push({
      label: "Adaptive Probing (Stage 2)",
      avg: calcAvg(adaptiveProbingQuestions),
      count: adaptiveProbingQuestions.length,
      color: "#06b6d4",
    });
  }
  if (adaptiveScaleQuestions.length > 0) {
    categoryScores.push({
      label: hasDifficultyTags
        ? "Impossible / High-Scale"
        : is20Questions
        ? "Adaptive Scale & Architecture (Stage 3)"
        : "Impossible / Expert",
      avg: calcAvg(adaptiveScaleQuestions),
      count: adaptiveScaleQuestions.length,
      color: "#ef4444",
    });
  }

  // Filtered Questions
  const filteredResults = evaluationResults.filter((item) => {
    if (filter === "high") return item.score >= 8;
    if (filter === "low") return item.score < 6;
    return true;
  });

  const highCount = evaluationResults.filter((q) => q.score >= 8).length;
  const lowCount = evaluationResults.filter((q) => q.score < 6).length;

  const handleDownloadSummary = () => {
    if (!summaryPdf) return;
    const link = document.createElement("a");
    link.href = `data:application/pdf;base64,${summaryPdf}`;
    link.download = `Interview_Summary_${new Date().toISOString().split("T")[0]}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerToast(" Interview Summary PDF downloaded!");
  };

  const handleCopyReport = () => {
    const lines = [
      `# InterviewPal Technical Mock Interview Report`,
      `**Overall Score**: ${passingPercentage}% (${totalScore}/${maxPossibleScore} Points)`,
      `**Evaluated Questions**: ${evaluationResults.length}`,
      ``,
      `###  Performance by Difficulty:`,
      ...categoryScores.map(
        (c) => `- **${c.label}**: ${c.avg}/10 avg (${c.count} questions)`,
      ),
      ``,
      `###  Performance Highlights:`,
      `- Strong Answers (≥8/10): ${highCount}`,
      `- Areas to Review (<6/10): ${lowCount}`,
      ``,
      `---`,
      `###  Detailed Question Review & Solutions:`,
      ``,
      ...evaluationResults.map((q, i) => {
        const parts = [
          `#### Q${i + 1}. ${q.question}`,
          `**Score**: ${q.score}/10`,
          `**Your Response**: ${q.answer || "(No Answer Provided)"}`,
          `**AI Evaluation & What Could Be Better**: ${q.feedback}`,
        ];
        const ideal = q.idealAnswer || q.ideal_answer || q.modelAnswer;
        if (ideal) {
          parts.push(`**Model Answer**: ${ideal}`);
        }
        const howTo = q.howToAnswer || q.how_to_answer || q.strategy;
        if (howTo) {
          parts.push(`**How to Answer**: ${howTo}`);
        }
        parts.push(``);
        return parts.join("\n");
      }),
      `*Generated by InterviewPal AI*`,
    ];

    navigator.clipboard
      .writeText(lines.join("\n"))
      .then(() => triggerToast(" Interview Report & Solutions copied to clipboard!"))
      .catch(() => triggerToast("Failed to copy report."));
  };

  const getScoreColor = (score) => {
    if (score >= 8) return "success";
    if (score >= 5) return "warning";
    return "error";
  };

  const getDifficultyChipColor = (diff) => {
    const cls = getDiffClass(diff);
    if (cls === "easy") return "success";
    if (cls === "medium") return "info";
    if (cls === "hard") return "warning";
    if (cls === "scenario") return "secondary";
    if (cls === "impossible") return "error";
    return "default";
  };

  return (
    <Box
      sx={{
        minHeight: "100vh",
        background: isDark
          ? "radial-gradient(ellipse at 50% 0%, #171717 0%, #0a0a0a 70%, #040404 100%)"
          : "linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)",
        color: "text.primary",
        py: 4,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <Container maxWidth="lg" sx={{ position: "relative", zIndex: 1 }}>

        {/* Top Navigation Bar */}
        <Box sx={{ mb: 3, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <Button
            variant="outlined"
            startIcon={<HomeIcon />}
            onClick={() => navigate("/", { replace: true })}
            title="Return to Home Dashboard"
            sx={{
              borderColor: isDark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.18)",
              color: "text.primary",
              "&:hover": {
                borderColor: isDark ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.4)",
                background: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)",
              },
            }}
          >
            Go to Home
          </Button>

          {/* Sister Projects Navigation */}
          <SisterProjectsNav currentApp="interview-pal" />

          {/* Theme Toggle Button */}
          <Tooltip title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}>
            <IconButton
              onClick={toggleTheme}
              size="small"
              sx={{
                border: "1px solid",
                borderColor: isDark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.14)",
                color: isDark ? "#facc15" : "#475569",
                background: isDark ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)",
                p: 0.8,
                transition: "all 0.2s",
                "&:hover": {
                  background: isDark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)",
                  transform: "scale(1.05)",
                },
              }}
            >
              {isDark ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Box>

        {/* Header */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 3,
            mb: 4,
          }}
        >
          <Box>
            <Typography variant="h4" fontWeight={700} color="white" gutterBottom>
              Interview Performance Report
            </Typography>
            <Typography variant="subtitle1" color="rgba(255,255,255,0.6)">
              Comprehensive evaluation across progressive technical difficulty levels.
            </Typography>
          </Box>

          {/* Overall Score Circle */}
          <Box
            sx={{
              width: 120,
              height: 120,
              borderRadius: "50%",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              border: "3px solid",
              borderColor:
                passingPercentage >= 80
                  ? "#22c55e"
                  : passingPercentage >= 50
                  ? "#f59e0b"
                  : "#ef4444",
              background: "rgba(255,255,255,0.04)",
              flexShrink: 0,
            }}
          >
            <Typography variant="h5" fontWeight={800} color="white" lineHeight={1}>
              {passingPercentage}%
            </Typography>
            <Typography variant="caption" color="rgba(255,255,255,0.55)" mt={0.5}>
              Overall
            </Typography>
          </Box>
        </Box>

        {/* Difficulty Performance Breakdown */}
        <Paper
          elevation={0}
          sx={{
            background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 3,
            p: 3,
            mb: 4,
          }}
        >
          <Typography variant="h6" color="white" fontWeight={600} mb={2}>
             Difficulty Performance Breakdown
          </Typography>
          <Grid container spacing={2}>
            {categoryScores.map((cat, idx) => (
              <Grid item xs={12} sm={6} md={4} key={idx}>
                <Paper
                  elevation={0}
                  sx={{
                    p: 2,
                    background: "rgba(255,255,255,0.04)",
                    border: `1px solid ${cat.color}33`,
                    borderRadius: 2,
                  }}
                >
                  <Box sx={{ display: "flex", justifyContent: "space-between", mb: 1 }}>
                    <Typography variant="body2" color="rgba(255,255,255,0.8)" fontWeight={600}>
                      {cat.label}
                    </Typography>
                    <Typography variant="body2" color={cat.color} fontWeight={700}>
                      {cat.avg} / 10
                    </Typography>
                  </Box>
                  <LinearProgress
                    variant="determinate"
                    value={Math.min(100, cat.avg * 10)}
                    sx={{
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: "rgba(255,255,255,0.08)",
                      "& .MuiLinearProgress-bar": {
                        backgroundColor: cat.color,
                        borderRadius: 3,
                      },
                    }}
                  />
                  <Typography variant="caption" color="rgba(255,255,255,0.4)" mt={0.75} display="block">
                    {cat.count} questions evaluated
                  </Typography>
                </Paper>
              </Grid>
            ))}
          </Grid>
        </Paper>

        {/* Action Toolbar */}
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 2,
            mb: 3,
          }}
        >
          {/* Filter Tabs */}
          <Tabs
            value={filter}
            onChange={(_, val) => setFilter(val)}
            textColor="inherit"
            sx={{
              "& .MuiTabs-indicator": { backgroundColor: "#6366f1" },
              "& .MuiTab-root": { color: "rgba(255,255,255,0.5)", minHeight: 40, py: 0.5 },
              "& .Mui-selected": { color: "white" },
            }}
          >
            <Tab label={`All (${evaluationResults.length})`} value="all" />
            <Tab label={` Strong (${highCount})`} value="high" />
            <Tab label={`Needs Review (${lowCount})`} value="low" />
          </Tabs>

          {/* Export Buttons */}
          <Box sx={{ display: "flex", gap: 1.5 }}>
            <Button
              variant="outlined"
              startIcon={<ContentCopyIcon />}
              onClick={handleCopyReport}
              sx={{
                borderColor: "rgba(255,255,255,0.2)",
                color: "rgba(255,255,255,0.85)",
                "&:hover": { borderColor: "#6366f1", color: "#6366f1" },
              }}
            >
              Copy Summary
            </Button>

            {summaryPdf && (
              <Button
                variant="contained"
                startIcon={<DownloadIcon />}
                onClick={handleDownloadSummary}
                sx={{
                  background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
                  "&:hover": { background: "linear-gradient(135deg, #4f46e5, #7c3aed)" },
                }}
              >
                Download PDF
              </Button>
            )}
          </Box>
        </Box>

        {/* Question Evaluation Cards */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2.5, mb: 4 }}>
          {filteredResults.map((a, idx) => {
            const originalIndex = evaluationResults.indexOf(a);
            const isSkipped = !a.answer || a.answer === "(No Answer Provided)" || a.answer.trim() === "";

            const fallbackIdeal = (q) => {
              const ql = (q || "").toLowerCase();
              if (ql.includes("webflux") || ql.includes("reactive") || ql.includes("reactor")) {
                return "1. Core Mental Model & Exact Definition:\nSpring WebFlux is a non-blocking, reactive web framework built on Project Reactor and the Reactive Streams specification. Operating on an asynchronous event loop (Netty), a small fixed pool of worker threads handles high concurrent I/O throughput without thread starvation.\n\n2. Deep Technical Mechanics & Runtime Flow:\n- Reactive Streams (Publisher, Subscriber, Subscription) establish asynchronous pipeline contracts with Mono<T> and Flux<T>.\n- Backpressure: Subscribers signal demand via Subscription.request(n) to prevent producers from overwhelming memory buffers.\n- MVC vs WebFlux: Servlet MVC allocates a dedicated OS thread per request (Tomcat 200 threads). WebFlux uses Netty event loops (1 thread per core) non-blockingly via epoll/kqueue.\n\n3. Scalability & Pitfalls:\nBlocking operations (legacy JDBC, Thread.sleep) stall event loops. Any blocking I/O must be isolated to Schedulers.boundedElastic().";
              }
              if (ql.includes("derived query") || (ql.includes("spring data") && ql.includes("jpql"))) {
                return "1. Core Mental Model & Exact Definition:\nSpring Data JPA derived query methods auto-generate SQL queries by parsing method names (e.g. findByStatusAndCreatedDateAfter), whereas @Query uses explicit JPQL or native SQL strings.\n\n2. Deep Technical Mechanics & Trade-offs:\n- Derived Queries: Parsed at startup into Criteria queries. Highly productive for simple lookups with compile-time entity refactoring safety, but method names become brittle and unreadable for multi-table joins or subqueries.\n- @Query with JPQL: Validated during Spring context initialization. Supports complex projection interfaces, DTO constructors, dynamic paging, and explicit JOIN FETCH clauses to prevent N+1 query problems.\n\n3. Production Best Practice:\nUse derived queries for simple 1-2 predicate filters; use @Query with JPQL and JOIN FETCH for multi-table relationships, reporting, and high-performance transactional reads.";
              }
              if (ql.includes("happens-before") || (ql.includes("memory model") && ql.includes("volatile"))) {
                return "1. Core Mental Model & Exact Definition:\nThe Java Memory Model (JMM, JSR-133) defines legal memory interactions between threads. Without synchronization, hardware CPU caches (L1/L2) and out-of-order execution allow stale reads and visibility lags.\n\n2. Deep Technical Mechanics & Happens-Before:\n- Volatile Semantics: Declaring a field volatile inserts hardware memory barriers (StoreStore, StoreLoad) preventing instruction reordering and ensuring immediate visibility across CPU cores.\n- Happens-Before: A write to a volatile variable happens-before every subsequent read of that variable.\n- Atomicity Limitation: Volatile guarantees visibility and ordering, but NOT atomicity for compound operations (e.g. count++). Use AtomicInteger or VarHandle for compound updates.";
              }
              if (ql.includes("auto-configuration") || ql.includes("autoconfiguration")) {
                return "1. Core Mental Model & Exact Definition:\nSpring Boot auto-configuration automatically registers and wires beans based on classpath dependencies, properties, and existing user beans.\n\n2. Technical Mechanics:\n- @EnableAutoConfiguration uses AutoConfigurationImportSelector to inspect imports.\n- Conditional Annotations (@ConditionalOnClass, @ConditionalOnMissingBean) ensure user definitions override defaults.\n- Disabling: Use @SpringBootApplication(exclude = {DataSourceAutoConfiguration.class}) or spring.autoconfigure.exclude in application.properties.";
              }
              if (ql.includes("checked") && ql.includes("exception")) {
                return "1. Core Mental Model & Exact Definition:\nChecked exceptions represent recoverable operational failures enforced at compile-time by the Java compiler. Unchecked exceptions (subclasses of RuntimeException) represent programmer bugs, invariant violations, or unrecoverable system failures.\n\n2. Spring Exception Translation:\nSpring wraps vendor-specific checked exceptions (e.g. SQLException) into its unchecked DataAccessException hierarchy via PersistenceExceptionTranslationPostProcessor, decoupling service logic from database drivers.";
              }
              if (ql.includes("garbage collector") || ql.includes("promotion") || ql.includes("young to old")) {
                return "1. Core Mental Model & Generational Hypothesis:\nJVM Garbage Collectors divide heap into Young (Eden + Survivor S0/S1) and Old generations based on the hypothesis that most objects die young.\n\n2. Promotion Mechanics & Tuning:\nObjects surviving Minor GCs age in Survivor spaces. Once age exceeds MaxTenuringThreshold, they promote to Old Gen. Premature promotion prematurely fills Old Gen, triggering frequent Stop-The-World (STW) Major/Full GCs. Tune SurvivorRatio and MaxTenuringThreshold or utilize G1GC / ZGC.";
              }
              if (ql.includes("@transactional") || ql.includes("requires_new")) {
                return "1. Core Mental Model & Exact Definition:\nSpring's @Transactional demarcates declarative transaction boundaries via AOP proxies.\n\n2. Propagation.REQUIRES_NEW Mechanics:\nSuspends any existing active outer transaction and opens a completely new physical transaction with its own database connection. The inner transaction commits or rolls back independently. Suspended outer transactions resume afterwards.\n\n3. Pitfall:\nEach suspended transaction holds its connection while the inner acquires a second connection, doubling pool usage and increasing deadlock risks under concurrency.";
              }
              if (ql.includes("@cacheable") || ql.includes("cacheable")) {
                return "1. Core Mental Model & Exact Definition:\nSpring's @Cacheable provides declarative caching via AOP proxies. The proxy inspects the configured CacheManager (e.g., Redis, Caffeine); if a cached value exists for the key, it bypasses method execution.\n\n2. Mechanics & Mutable Arguments Hazard:\nBy default SimpleKeyGenerator computes keys from parameters. If mutable objects are cached, subsequent mutations outside the proxy alter cached state or hash codes, corrupting data. Always cache immutable DTOs.";
              }
              if ((ql.includes("virtual dom") || ql.includes("reactjs") || ql.includes("react.js")) && !ql.includes("reactive")) {
                return "1. Core Definition & Mental Model:\nThe Virtual DOM (VDOM) is an in-memory representation of the real DOM tree maintained by React in JavaScript memory. React diffs the lightweight Virtual DOM graph using Fiber reconciliation to batch minimal mutations to the real DOM.\n\n2. Internal Mechanics & Performance:\nFiber reconciliation prioritizes UI work across render and commit phases. Over-rendering is mitigated with React.memo, useMemo, and useCallback.";
              }
              if (ql.includes("index") || ql.includes("sql") || ql.includes("database")) {
                return "1. Architectural Definition & Purpose:\nA database index (B+Tree or LSM-Tree) optimizes data retrieval by maintaining ordered references to rows, reducing query execution from linear scans O(N) to logarithmic lookups O(log N).\n\n2. Internal Mechanics & Trade-offs:\nB+Tree leaf nodes form a doubly linked list enabling fast range scans. While indexes accelerate reads, they introduce write amplification because every mutation must update index trees.";
              }
              if (ql.includes("scale") || ql.includes("distributed") || ql.includes("microservice")) {
                return "1. High-Scale Architectural Blueprint:\nScaling distributed systems requires decoupling synchronous RPCs into event-driven pipelines via distributed logs (e.g., Apache Kafka). Consistency across microservices is maintained via Saga Patterns with idempotency keys.\n\n2. Resiliency:\nApply circuit breakers (Resilience4j), bulkheads, rate limiters, and read replicas with connection pooling.";
              }
              return "1. Core Mental Model & Exact Definition:\nProvide the foundational technical definition, its primary responsibility in production architecture, and the core problem it solves.\n\n2. Deep Technical Mechanics & Runtime Flow:\nExplain internal implementation mechanics: memory allocation, data structures used, thread safety / synchronization primitives, and state transitions during execution.\n\n3. Production Architecture & Concrete Examples:\nDetail concrete configuration and code patterns used in high-traffic production environments, comparing performance characteristics (time and space complexity, network/disk I/O) against alternative approaches.\n\n4. Scalability, Trade-offs & Failure Recovery:\nAddress failure modes, edge cases, caching/locking considerations, and observability metrics (p99 latency, error rates).";
            };

            const fallbackHowTo = () =>
              "1. Define Concept: State the precise definition and mental model in your opening sentence.\n2. Technical Deep-Dive: Explain under-the-hood data structures, execution flow, and architectural trade-offs.\n3. Production Nuance: Address concurrency, edge cases, failure recovery, and real-world scale.";

            const idealAns = a.idealAnswer || a.ideal_answer || a.modelAnswer || a.model_answer || fallbackIdeal(a.question);
            const howToAns = a.howToAnswer || a.how_to_answer || a.strategy || fallbackHowTo();

            const scoreColor = getScoreColor(a.score);
            const borderColorMap = { success: "#22c55e", warning: "#f59e0b", error: "#ef4444" };
            const borderColor = borderColorMap[scoreColor] || "#6366f1";

            return (
              <Paper
                key={idx}
                elevation={0}
                sx={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderLeft: `4px solid ${borderColor}`,
                  borderRadius: 3,
                  overflow: "hidden",
                }}
              >
                {/* Card Header */}
                <Box sx={{ p: 2.5, pb: 1.5 }}>
                  <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2, flexWrap: "wrap" }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body1" color="white" fontWeight={600} sx={{ lineHeight: 1.5 }}>
                        <Typography component="span" color={borderColor} fontWeight={700} mr={1}>
                          Q{originalIndex + 1}.
                        </Typography>
                        {a.question}
                      </Typography>
                    </Box>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0, flexWrap: "wrap" }}>
                      {a.difficulty && (
                        <Chip
                          label={a.difficulty}
                          size="small"
                          color={getDifficultyChipColor(a.difficulty)}
                          variant="outlined"
                        />
                      )}
                      {isSkipped && (
                        <Chip label="Skipped" size="small" color="default" variant="outlined" />
                      )}
                      <Chip
                        label={`${a.score} / 10`}
                        size="small"
                        color={scoreColor}
                        variant="filled"
                        sx={{ fontWeight: 700 }}
                      />
                    </Box>
                  </Box>
                </Box>

                <Divider sx={{ borderColor: "rgba(255,255,255,0.06)" }} />

                {/* Expandable Sections */}
                {/* Your Response */}
                <Accordion
                  defaultExpanded
                  elevation={0}
                  disableGutters
                  sx={{
                    background: "transparent",
                    "&:before": { display: "none" },
                  }}
                >
                  <AccordionSummary
                    expandIcon={<ExpandMoreIcon sx={{ color: "rgba(255,255,255,0.4)" }} />}
                    sx={{
                      px: 2.5,
                      minHeight: 44,
                      "& .MuiAccordionSummary-content": { my: 0.5 },
                    }}
                  >
                    <Typography variant="body2" color="rgba(255,255,255,0.7)" fontWeight={600}>
                      Your Response
                    </Typography>
                  </AccordionSummary>
                  <AccordionDetails sx={{ px: 2.5, pt: 0, pb: 2 }}>
                    <Typography
                      variant="body2"
                      color={isSkipped ? "rgba(255,180,0,0.8)" : "rgba(255,255,255,0.75)"}
                      sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}
                    >
                      {isSkipped ? "(No response provided — Question was skipped)" : a.answer}
                    </Typography>
                  </AccordionDetails>
                </Accordion>

                {/* AI Feedback */}
                <Accordion
                  defaultExpanded
                  elevation={0}
                  disableGutters
                  sx={{
                    background: "transparent",
                    "&:before": { display: "none" },
                  }}
                >
                  <AccordionSummary
                    expandIcon={<ExpandMoreIcon sx={{ color: "rgba(255,255,255,0.4)" }} />}
                    sx={{
                      px: 2.5,
                      minHeight: 44,
                      "& .MuiAccordionSummary-content": { my: 0.5 },
                    }}
                  >
                    <Typography variant="body2" color="rgba(255,255,255,0.7)" fontWeight={600}>
                      AI Evaluation & What Could Be Better
                    </Typography>
                  </AccordionSummary>
                  <AccordionDetails sx={{ px: 2.5, pt: 0, pb: 2 }}>
                    <Typography
                      variant="body2"
                      color="rgba(255,255,255,0.75)"
                      sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}
                    >
                      {a.feedback
                        ? a.feedback
                        : isSkipped
                        ? "Question was skipped / no response was provided. Study the model answer and answering strategy below to master this concept."
                        : "Review the comprehensive staff-level model answer below to compare key technical depth, runtime mechanics, and trade-offs."}
                    </Typography>
                  </AccordionDetails>
                </Accordion>

                {/* Model Answer */}
                {idealAns && (
                  <Accordion
                    elevation={0}
                    disableGutters
                    sx={{
                      background: "transparent",
                      "&:before": { display: "none" },
                    }}
                  >
                    <AccordionSummary
                      expandIcon={<ExpandMoreIcon sx={{ color: "rgba(255,255,255,0.4)" }} />}
                      sx={{
                        px: 2.5,
                        minHeight: 44,
                        "& .MuiAccordionSummary-content": { my: 0.5 },
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                        <Typography variant="body2" color="rgba(255,255,255,0.7)" fontWeight={600}>
                          Model / Reference Answer
                        </Typography>
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigator.clipboard.writeText(idealAns);
                            triggerToast(` Q${originalIndex + 1} Model Answer copied!`);
                          }}
                          title="Copy Model Answer"
                          sx={{ color: "rgba(255,255,255,0.45)", mr: 1, "&:hover": { color: "white" } }}
                        >
                          <ContentCopyIcon fontSize="small" />
                        </IconButton>
                      </Box>
                    </AccordionSummary>
                    <AccordionDetails sx={{ px: 2.5, pt: 0, pb: 2 }}>
                      <Typography
                        variant="body2"
                        color="rgba(255,255,255,0.75)"
                        sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}
                      >
                        {idealAns}
                      </Typography>
                    </AccordionDetails>
                  </Accordion>
                )}

                {/* How to Answer */}
                {howToAns && (
                  <Accordion
                    elevation={0}
                    disableGutters
                    sx={{
                      background: "transparent",
                      "&:before": { display: "none" },
                    }}
                  >
                    <AccordionSummary
                      expandIcon={<ExpandMoreIcon sx={{ color: "rgba(255,255,255,0.4)" }} />}
                      sx={{
                        px: 2.5,
                        minHeight: 44,
                        "& .MuiAccordionSummary-content": { my: 0.5 },
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                        <Typography variant="body2" color="rgba(255,255,255,0.7)" fontWeight={600}>
                          How to Answer (Strategy & Key Points)
                        </Typography>
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigator.clipboard.writeText(howToAns);
                            triggerToast(` Q${originalIndex + 1} Strategy Guide copied!`);
                          }}
                          title="Copy Answering Strategy"
                          sx={{ color: "rgba(255,255,255,0.45)", mr: 1, "&:hover": { color: "white" } }}
                        >
                          <ContentCopyIcon fontSize="small" />
                        </IconButton>
                      </Box>
                    </AccordionSummary>
                    <AccordionDetails sx={{ px: 2.5, pt: 0, pb: 2 }}>
                      <Typography
                        variant="body2"
                        color="rgba(255,255,255,0.75)"
                        sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}
                      >
                        {howToAns}
                      </Typography>
                    </AccordionDetails>
                  </Accordion>
                )}
              </Paper>
            );
          })}
        </Box>

        {/* Recommended System Design Simulator Card */}
        <Paper
          elevation={0}
          sx={{
            background: "linear-gradient(135deg, rgba(99,102,241,0.15) 0%, rgba(139,92,246,0.15) 100%)",
            border: "1px solid rgba(99,102,241,0.3)",
            borderRadius: 3,
            p: 3,
            mb: 4,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 2,
          }}
        >
          <Box>
            <Chip
              label="Next Step Recommended"
              size="small"
              sx={{
                background: "rgba(99,102,241,0.25)",
                color: "#a5b4fc",
                fontWeight: 600,
                mb: 1,
              }}
            />
            <Typography variant="h6" color="white" fontWeight={700}>
               Master System Design & Architecture
            </Typography>
            <Typography variant="body2" color="rgba(255,255,255,0.6)" mt={0.5}>
              Simulate distributed systems, load balancing, caching, sharding, and fault tolerance in an interactive visual playground.
            </Typography>
          </Box>
          <Button
            variant="contained"
            href={typeof window !== "undefined" && window.location.hostname.includes("duckdns.org") ? "https://system-design.duckdns.org/" : "https://systems-designs.onrender.com/"}
            target="_blank"
            rel="noopener noreferrer"
            sx={{
              background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
              fontWeight: 600,
              whiteSpace: "nowrap",
              "&:hover": { background: "linear-gradient(135deg, #4f46e5, #7c3aed)" },
            }}
          >
            Launch System Design Simulator ↗
          </Button>
        </Paper>

        {/* Footer Navigation */}
        <Box sx={{ display: "flex", justifyContent: "center", pb: 2 }}>
          <Button
            variant="outlined"
            startIcon={<HomeIcon />}
            onClick={() => navigate("/", { replace: true })}
            size="large"
            sx={{
              borderColor: "rgba(255,255,255,0.2)",
              color: "rgba(255,255,255,0.8)",
              "&:hover": {
                borderColor: "rgba(255,255,255,0.5)",
                background: "rgba(255,255,255,0.05)",
              },
            }}
          >
            Go to Home
          </Button>
        </Box>
      </Container>

      {/* Toast Notification */}
      <Snackbar
        open={showToast}
        autoHideDuration={3000}
        onClose={() => setShowToast(false)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          onClose={() => setShowToast(false)}
          severity="success"
          variant="filled"
          sx={{ width: "100%" }}
        >
          {toastMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default InterviewResults;
