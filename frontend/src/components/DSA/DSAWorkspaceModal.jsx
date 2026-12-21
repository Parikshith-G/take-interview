import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  getDSAQuotaAPI,
  runDSACodeAPI,
  generateDSASetAPI,
} from "../../services/api";
import AuthModal from "../Auth/AuthModal";
import "./DSAWorkspace.css";

const LANGUAGES = [
  { id: "python", label: "Python 3.14" },
  { id: "java", label: "Java (JDK 25)" },
  { id: "cpp", label: "C++ (g++ 15)" },
  { id: "javascript", label: "JavaScript (Node 24)" },
];

const DSAWorkspaceModal = ({
  isOpen,
  onClose,
  initialTopics = "",
  initialDifficulty = "Medium",
  customProblems = [],
}) => {
  const { isAuthenticated } = useAuth();
  const [activeTab, setActiveTab] = useState("dsa"); // "dsa" | "mcq"
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Generated / curated content
  const [problems, setProblems] = useState([]);
  const [mcqs, setMcqs] = useState([]);
  const [selectedProblemIdx, setSelectedProblemIdx] = useState(0);
  const [loadingSet, setLoadingSet] = useState(false);
  const [setSource, setSetSource] = useState("");
  const [topicsInput, setTopicsInput] = useState(
    initialTopics || "Arrays, Hash Maps, Stacks, Dynamic Programming"
  );
  const [difficulty, setDifficulty] = useState(initialDifficulty || "Medium");

  // Editor state
  const [language, setLanguage] = useState("python");
  const [codeByKey, setCodeByKey] = useState({});
  const [customInput, setCustomInput] = useState("");
  const [bottomTab, setBottomTab] = useState("input"); // "input" | "result"

  // Execution state
  const [quota, setQuota] = useState(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [submitResult, setSubmitResult] = useState(null);
  const [execError, setExecError] = useState("");

  // MCQ state
  const [mcqAnswers, setMcqAnswers] = useState({});
  const [mcqChecked, setMcqChecked] = useState({});

  const activeProblem = problems[selectedProblemIdx] || null;
  const codeKey = activeProblem ? `${activeProblem.id}:${language}` : language;
  const currentCode =
    codeByKey[codeKey] !== undefined
      ? codeByKey[codeKey]
      : activeProblem?.starterCode?.[language] || "";

  const loadQuota = async () => {
    if (!isAuthenticated) {
      setQuota(null);
      return;
    }
    try {
      const res = await getDSAQuotaAPI();
      if (res.data?.quota) {
        setQuota(res.data.quota);
      }
    } catch {
      // ignore if offline
    }
  };

  const loadProblemSet = async (overrideTopics, overrideDiff) => {
    setLoadingSet(true);
    setExecError("");
    try {
      const res = await generateDSASetAPI({
        topics: overrideTopics ?? topicsInput,
        difficulty: overrideDiff ?? difficulty,
        dsaCount: 2,
        mcqCount: 4,
      });
      if (res.data?.problems?.length) {
        setProblems(res.data.problems);
        setSelectedProblemIdx(0);
        setCustomInput(res.data.problems[0]?.examples?.[0]?.input || "");
      }
      if (res.data?.mcqs?.length) {
        setMcqs(res.data.mcqs);
        setMcqAnswers({});
        setMcqChecked({});
      }
      setSetSource(res.data?.source || "");
      setRunResult(null);
      setSubmitResult(null);
    } catch (err) {
      setExecError(err?.response?.data?.message || "Could not load DSA problems.");
    } finally {
      setLoadingSet(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadQuota();
    if (customProblems && customProblems.length > 0 && problems.length === 0) {
      setProblems(customProblems);
      setSelectedProblemIdx(0);
      setCustomInput(customProblems[0]?.examples?.[0]?.input || customProblems[0]?.testCases?.[0]?.input || "");
      setSetSource("admin");
    } else if (problems.length === 0) {
      loadProblemSet();
    }
  }, [isOpen, isAuthenticated]);

  useEffect(() => {
    if (activeProblem?.examples?.[0]?.input && !customInput) {
      setCustomInput(activeProblem.examples[0].input);
    }
  }, [activeProblem]);

  const handleSelectProblem = (idx) => {
    setSelectedProblemIdx(idx);
    setRunResult(null);
    setSubmitResult(null);
    setExecError("");
    const nextProb = problems[idx];
    if (nextProb?.examples?.[0]?.input !== undefined) {
      setCustomInput(nextProb.examples[0].input);
    }
  };

  const handleCodeChange = (val) => {
    setCodeByKey((prev) => ({ ...prev, [codeKey]: val }));
  };

  const handleEditorKeyDown = (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const el = e.target;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const updated = currentCode.substring(0, start) + "  " + currentCode.substring(end);
      handleCodeChange(updated);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  const handleResetStarter = () => {
    if (!activeProblem?.starterCode?.[language]) return;
    setCodeByKey((prev) => ({
      ...prev,
      [codeKey]: activeProblem.starterCode[language],
    }));
  };

  const handleRun = async () => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    setRunning(true);
    setExecError("");
    setRunResult(null);
    setSubmitResult(null);
    setBottomTab("result");
    try {
      const res = await runDSACodeAPI({
        language,
        code: currentCode,
        input: customInput,
      });
      setRunResult(res.data);
      if (res.data?.quota) setQuota(res.data.quota);
    } catch (err) {
      const data = err?.response?.data;
      if (data?.quota) setQuota(data.quota);
      if (err?.response?.status === 401) {
        setShowAuthModal(true);
      }
      setExecError(data?.message || err?.message || "Failed to execute code.");
    } finally {
      setRunning(false);
    }
  };

  const handleSubmit = async () => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    if (!activeProblem?.testCases?.length) {
      handleRun();
      return;
    }
    setSubmitting(true);
    setExecError("");
    setRunResult(null);
    setSubmitResult(null);
    setBottomTab("result");
    try {
      const res = await runDSACodeAPI({
        language,
        code: currentCode,
        testCases: activeProblem.testCases,
      });
      setSubmitResult(res.data);
      if (res.data?.quota) setQuota(res.data.quota);
    } catch (err) {
      const data = err?.response?.data;
      if (data?.quota) setQuota(data.quota);
      if (err?.response?.status === 401) {
        setShowAuthModal(true);
      }
      setExecError(data?.message || err?.message || "Failed to submit solution.");
    } finally {
      setSubmitting(false);
    }
  };

  const mcqScore = useMemo(() => {
    let correct = 0;
    let checked = 0;
    mcqs.forEach((m) => {
      if (mcqChecked[m.id]) {
        checked++;
        if (mcqAnswers[m.id] === m.correctIndex) correct++;
      }
    });
    return { correct, checked, total: mcqs.length };
  }, [mcqs, mcqAnswers, mcqChecked]);

  if (!isOpen) return null;

  return (
    <div className="dsa-overlay" role="dialog" aria-modal="true" aria-label="DSA and MCQ Studio">
      <div className="dsa-shell">
        {/* Top Bar */}
        <header className="dsa-topbar">
          <div className="dsa-topbar-left">
            <button type="button" className="dsa-close-btn" onClick={onClose} title="Back to Interview">
              &larr; Back
            </button>
            <h2 className="dsa-title">DSA &amp; MCQ Studio</h2>
            <div className="dsa-mode-tabs">
              <button
                type="button"
                className={activeTab === "dsa" ? "active" : ""}
                onClick={() => setActiveTab("dsa")}
              >
                Coding ({problems.length})
              </button>
              <button
                type="button"
                className={activeTab === "mcq" ? "active" : ""}
                onClick={() => setActiveTab("mcq")}
              >
                MCQs ({mcqs.length})
              </button>
            </div>
          </div>

          <div className="dsa-topbar-right">
            {isAuthenticated ? (
              <span className={`dsa-quota-pill ${quota?.unlimited ? "unlimited" : ""}`}>
                {quota?.unlimited
                  ? "Unlimited runs (Admin/God)"
                  : quota
                  ? `${quota.remaining} / ${quota.limit} runs left`
                  : "Loading quota..."}
              </span>
            ) : (
              <button
                type="button"
                className="dsa-signin-pill"
                onClick={() => setShowAuthModal(true)}
              >
                Sign in to run code
              </button>
            )}
          </div>
        </header>

        {/* Generator Strip */}
        <div className="dsa-gen-bar">
          <input
            type="text"
            className="dsa-gen-input"
            value={topicsInput}
            onChange={(e) => setTopicsInput(e.target.value)}
            placeholder="Topics (e.g., Arrays, Trees, Graphs, Dynamic Programming)"
          />
          <select
            className="dsa-gen-select"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="Easy">Easy</option>
            <option value="Medium">Medium</option>
            <option value="Hard">Hard</option>
          </select>
          <button
            type="button"
            className="dsa-btn-secondary"
            onClick={() => loadProblemSet()}
            disabled={loadingSet}
          >
            {loadingSet ? "Generating..." : "Generate New Set"}
          </button>
          {setSource && (
            <span className="dsa-source-note">
              {setSource === "ai" ? "AI generated" : "Starter set"}
            </span>
          )}
        </div>

        {/* Main Workspace */}
        {activeTab === "dsa" ? (
          <div className="dsa-split">
            {/* Left Pane: Problem Description */}
            <section className="dsa-problem-pane">
              <div className="dsa-problem-switcher">
                {problems.map((p, idx) => (
                  <button
                    key={p.id || idx}
                    type="button"
                    className={`dsa-prob-chip ${idx === selectedProblemIdx ? "active" : ""}`}
                    onClick={() => handleSelectProblem(idx)}
                  >
                    {idx + 1}. {p.title}
                  </button>
                ))}
              </div>

              {loadingSet && !activeProblem ? (
                <div className="dsa-empty-state">Generating coding problems and MCQs...</div>
              ) : activeProblem ? (
                <div className="dsa-problem-body">
                  <div className="dsa-prob-head">
                    <h3>{activeProblem.title}</h3>
                    <div className="dsa-prob-badges">
                      <span className={`dsa-diff ${(activeProblem.difficulty || "medium").toLowerCase()}`}>
                        {activeProblem.difficulty}
                      </span>
                      {activeProblem.topic && (
                        <span className="dsa-topic-tag">{activeProblem.topic}</span>
                      )}
                    </div>
                  </div>

                  <p className="dsa-prob-desc">{activeProblem.description}</p>

                  {activeProblem.examples?.length > 0 && (
                    <div className="dsa-section">
                      <h4>Examples</h4>
                      {activeProblem.examples.map((ex, i) => (
                        <div key={i} className="dsa-example-card">
                          <div>
                            <span className="dsa-ex-label">Input</span>
                            <pre>{ex.input}</pre>
                          </div>
                          <div>
                            <span className="dsa-ex-label">Output</span>
                            <pre>{ex.expectedOutput}</pre>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeProblem.constraints?.length > 0 && (
                    <div className="dsa-section">
                      <h4>Constraints</h4>
                      <ul className="dsa-constraints">
                        {activeProblem.constraints.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <div className="dsa-empty-state">Click &ldquo;Generate New Set&rdquo; to load DSA problems.</div>
              )}
            </section>

            {/* Right Pane: Code Editor + Output */}
            <section className="dsa-editor-pane">
              <div className="dsa-editor-toolbar">
                <select
                  className="dsa-lang-select"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>

                <div className="dsa-editor-actions">
                  <button
                    type="button"
                    className="dsa-btn-ghost"
                    onClick={handleResetStarter}
                    title="Reset to starter template"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    className="dsa-btn-secondary"
                    onClick={handleRun}
                    disabled={running || submitting}
                  >
                    {running ? "Running..." : "Run"}
                  </button>
                  <button
                    type="button"
                    className="dsa-btn-primary"
                    onClick={handleSubmit}
                    disabled={running || submitting}
                  >
                    {submitting ? "Checking..." : "Submit"}
                  </button>
                </div>
              </div>

              <textarea
                className="dsa-code-textarea"
                value={currentCode}
                onChange={(e) => handleCodeChange(e.target.value)}
                onKeyDown={handleEditorKeyDown}
                spellCheck={false}
                placeholder="Write your solution reading from stdin and printing to stdout..."
              />

              <div className="dsa-console">
                <div className="dsa-console-tabs">
                  <button
                    type="button"
                    className={bottomTab === "input" ? "active" : ""}
                    onClick={() => setBottomTab("input")}
                  >
                    Custom Input
                  </button>
                  <button
                    type="button"
                    className={bottomTab === "result" ? "active" : ""}
                    onClick={() => setBottomTab("result")}
                  >
                    Output &amp; Test Cases
                  </button>
                  <span className="dsa-console-hint">
                    1 Run or Submit click = 1 quota unit
                  </span>
                </div>

                <div className="dsa-console-body">
                  {bottomTab === "input" ? (
                    <textarea
                      className="dsa-stdin-textarea"
                      value={customInput}
                      onChange={(e) => setCustomInput(e.target.value)}
                      placeholder="Enter stdin for Run..."
                      spellCheck={false}
                    />
                  ) : execError ? (
                    <div className="dsa-error-box">{execError}</div>
                  ) : submitResult ? (
                    <div className="dsa-submit-results">
                      <div className={`dsa-verdict ${submitResult.allPassed ? "pass" : "fail"}`}>
                        {submitResult.allPassed
                          ? `Accepted — ${submitResult.passedCount}/${submitResult.totalCount} test cases passed`
                          : `Wrong Answer / Error — ${submitResult.passedCount}/${submitResult.totalCount} passed`}
                      </div>
                      <div className="dsa-cases-list">
                        {submitResult.results?.map((tc) => (
                          <div key={tc.index} className={`dsa-case-card ${tc.passed ? "pass" : "fail"}`}>
                            <div className="dsa-case-head">
                              <span>Case {tc.index}</span>
                              <span className="dsa-case-status">{tc.passed ? "Passed" : "Failed"}</span>
                              {tc.time && <span className="dsa-case-meta">{tc.time}s</span>}
                            </div>
                            <div className="dsa-case-grid">
                              <div>
                                <small>Expected</small>
                                <pre>{tc.expectedOutput}</pre>
                              </div>
                              <div>
                                <small>Output</small>
                                <pre>{tc.error || tc.actualOutput || "(empty)"}</pre>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : runResult ? (
                    <div className="dsa-run-result">
                      <div className="dsa-run-meta">
                        <span className={runResult.exitCode === 0 && !runResult.error ? "ok" : "err"}>
                          {runResult.exitCode === 0 && !runResult.error ? "Finished" : "Runtime / Compile Error"}
                        </span>
                        {runResult.time && <span>Time: {runResult.time}s</span>}
                        {runResult.memory && <span>Mem: {runResult.memory} KB</span>}
                      </div>
                      <pre className="dsa-stdout">{runResult.output || "(no stdout)"}</pre>
                      {runResult.error && <pre className="dsa-stderr">{runResult.error}</pre>}
                    </div>
                  ) : (
                    <div className="dsa-empty-state sm">
                      Click <strong>Run</strong> to test with custom input or <strong>Submit</strong> to check all test cases.
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="dsa-mcq-wrap">
            <div className="dsa-mcq-header">
              <div>
                <h3>Concept Check MCQs</h3>
                <p>Quick multiple-choice drills tailored to your interview topics.</p>
              </div>
              <span className="dsa-quota-pill">
                Score: {mcqScore.correct} / {mcqScore.total}
              </span>
            </div>

            <div className="dsa-mcq-list">
              {mcqs.map((m, idx) => {
                const picked = mcqAnswers[m.id];
                const isChecked = Boolean(mcqChecked[m.id]);
                const isRight = picked === m.correctIndex;
                return (
                  <div key={m.id || idx} className="dsa-mcq-card">
                    <div className="dsa-prob-head">
                      <h4>
                        {idx + 1}. {m.question}
                      </h4>
                      <span className={`dsa-diff ${(m.difficulty || "easy").toLowerCase()}`}>
                        {m.difficulty || "Easy"}
                      </span>
                    </div>

                    <div className="dsa-mcq-options">
                      {m.options?.map((opt, oIdx) => {
                        const cls = ["dsa-mcq-opt"];
                        if (picked === oIdx) cls.push("selected");
                        if (isChecked && oIdx === m.correctIndex) cls.push("correct");
                        if (isChecked && picked === oIdx && oIdx !== m.correctIndex) cls.push("wrong");
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            className={cls.join(" ")}
                            onClick={() => {
                              setMcqAnswers((prev) => ({ ...prev, [m.id]: oIdx }));
                              setMcqChecked((prev) => ({ ...prev, [m.id]: false }));
                            }}
                          >
                            <span className="dsa-opt-letter">{String.fromCharCode(65 + oIdx)}</span>
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="dsa-mcq-footer">
                      <button
                        type="button"
                        className="dsa-btn-secondary"
                        disabled={picked === undefined}
                        onClick={() => setMcqChecked((prev) => ({ ...prev, [m.id]: true }))}
                      >
                        Check Answer
                      </button>
                      {isChecked && (
                        <div className={`dsa-mcq-explain ${isRight ? "ok" : "err"}`}>
                          <strong>{isRight ? "Correct — " : "Not quite — "}</strong>
                          {m.explanation}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        initialTab="login"
      />
    </div>
  );
};

export default DSAWorkspaceModal;
