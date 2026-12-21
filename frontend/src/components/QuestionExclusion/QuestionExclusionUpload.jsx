import { useState, useRef, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  clearRememberedQuestionsAPI,
  removeRememberedQuestionAPI,
  rememberQuestionsAPI,
  extractQuestionsPdfAPI,
} from "../../services/api";
import {
  getNoRepeatedQuestions,
  setNoRepeatedQuestions as persistNoRepeatedQuestions,
  getStoredQuestions,
  saveStoredQuestions,
  clearStoredQuestionsDirectly,
  removeStoredQuestionDirectly,
  rememberQuestionsDirectly,
  cleanQuestionText,
} from "../../utils/questionMemory";
import "./QuestionExclusionUpload.css";

const STOP_WORDS = new Set([
  "what", "is", "the", "are", "explain", "describe", "discuss", "how", "does",
  "do", "can", "you", "in", "of", "and", "a", "an", "to", "for", "with",
  "between", "versus", "vs", "using", "when", "should", "each", "work", "works",
  "mechanism", "purpose", "role", "use", "used", "which", "by", "from", "at",
  "or", "on", "its", "it", "be", "as", "that", "this", "outline", "compare",
  "detail", "propose", "architect", "implement"
]);

const getQuestionKeywords = (text) => {
  if (!text) return new Set();
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9@_#-]/g, " ");
  const words = cleaned.split(/\s+/).filter(Boolean);
  const keywords = new Set();
  words.forEach((w) => {
    let word = w;
    if (word.length > 4 && word.endsWith("s") && !word.endsWith("ss")) {
      word = word.slice(0, -1);
    }
    if (word.length > 2 && !STOP_WORDS.has(word)) {
      keywords.add(word);
    }
  });
  return keywords;
};

const areSemanticallySimilar = (q1, q2) => {
  const kw1 = getQuestionKeywords(q1);
  const kw2 = getQuestionKeywords(q2);
  if (kw1.size === 0 || kw2.size === 0) return false;

  let intersection = 0;
  kw1.forEach((w) => {
    if (kw2.has(w)) intersection++;
  });

  const union = kw1.size + kw2.size - intersection;
  if (union === 0) return false;

  const jaccard = intersection / union;
  const minSize = Math.min(kw1.size, kw2.size);
  const overlapRatio = intersection / minSize;

  return jaccard >= 0.65 || (minSize >= 3 && overlapRatio >= 0.85);
};

const QuestionExclusionUpload = ({
  excludedQuestions,
  setExcludedQuestions,
  excludedFiles,
  setExcludedFiles,
  noRepeatedQuestions = true,
  setNoRepeatedQuestions,
  disabled,
  onNotify,
}) => {
  const { user, isAuthenticated } = useAuth();
  const [showModal, setShowModal] = useState(false);
  const [showImportSection, setShowImportSection] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  // Sync with localStorage on mount
  useEffect(() => {
    const stored = getStoredQuestions();
    if (stored.length > 0 && excludedQuestions.length === 0) {
      setExcludedQuestions(stored);
    }
  }, []);

  const handleToggleNoRepeat = (checked) => {
    persistNoRepeatedQuestions(checked);
    if (setNoRepeatedQuestions) {
      setNoRepeatedQuestions(checked);
    }
    onNotify?.(
      checked
        ? "Anti-Repetition Enabled: AI will use RAG & Vector Memory to avoid repeating previously asked questions."
        : "Anti-Repetition Disabled: Questions may repeat from previous sessions."
    );
  };

  const handleClearMemory = async () => {
    if (
      !window.confirm(
        `Clear all ${excludedQuestions.length} saved questions from Question Memory? This allows all questions to be asked again.`
      )
    ) {
      return;
    }

    try {
      await clearStoredQuestionsDirectly(clearRememberedQuestionsAPI);
      setExcludedQuestions([]);
      if (setExcludedFiles) setExcludedFiles([]);
      onNotify?.("Question memory reset. Fresh question generation enabled!");
    } catch (e) {
      onNotify?.("Failed to reset question memory. Please try again.");
    }
  };

  const handleRemoveSingleQuestion = async (qToRemove) => {
    try {
      const updated = await removeStoredQuestionDirectly(
        qToRemove,
        removeRememberedQuestionAPI
      );
      setExcludedQuestions(updated);
      onNotify?.("Question removed from exclusion list. It can now be asked again.");
    } catch (e) {
      onNotify?.("Could not remove question from memory.");
    }
  };

  // Optional manual file import handler (PDF / JSON)
  const handleFiles = async (files) => {
    if (!files || files.length === 0) return;
    const validPdfs = Array.from(files).filter(
      (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    );

    if (validPdfs.length === 0) {
      onNotify?.("Please upload valid PDF files.");
      return;
    }

    const formData = new FormData();
    validPdfs.forEach((file) => formData.append("files", file));

    try {
      setIsUploading(true);
      const res = await extractQuestionsPdfAPI(formData);
      const data = res.data;

      if (!data || !data.allQuestions || data.allQuestions.length === 0) {
        onNotify?.("No interview questions were detected in the uploaded PDF(s).");
        return;
      }

      const cleanedList = (data.allQuestions || [])
        .map(cleanQuestionText)
        .filter((q) => q && q.length >= 10);

      const updated = await rememberQuestionsDirectly(cleanedList, rememberQuestionsAPI);
      setExcludedQuestions(updated);
      onNotify?.(`Successfully imported and remembered ${cleanedList.length} questions into RAG Vector Memory!`);
      setShowImportSection(false);
    } catch (err) {
      onNotify?.("Failed to extract questions from file. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const filteredQuestions = (excludedQuestions || []).filter((q) => {
    if (!searchQuery.trim()) return true;
    return q.toLowerCase().includes(searchQuery.trim().toLowerCase());
  });

  const questionCount = excludedQuestions ? excludedQuestions.length : 0;

  return (
    <div className={`question-memory-card ${noRepeatedQuestions ? "active" : "inactive"}`}>
      {/* 1. Master Toggle & Status Header */}
      <div className="memory-card-top-row">
        <label className="memory-toggle-label" title="Toggle anti-repetition memory">
          <input
            type="checkbox"
            className="memory-checkbox-input"
            checked={noRepeatedQuestions}
            onChange={(e) => handleToggleNoRepeat(e.target.checked)}
            disabled={disabled}
          />
          <span className="memory-switch-slider"></span>
          <div className="memory-toggle-text">
            <div className="memory-toggle-title-line">
              <span className="memory-toggle-heading">No repeated questions</span>
              {noRepeatedQuestions ? (
                <span className="rag-active-pill">
                  <span className="material-symbols-outlined" style={{ fontSize: "14px" }}>psychology</span>
                  <span>RAG Vector Memory Active</span>
                </span>
              ) : (
                <span className="rag-inactive-pill">
                  <span className="material-symbols-outlined" style={{ fontSize: "14px" }}>toggle_off</span>
                  <span>Anti-Repetition Disabled</span>
                </span>
              )}
            </div>
            <p className="memory-toggle-description">
              {noRepeatedQuestions
                ? "Questions asked are stored directly when AI sends them and when you submit, using RAG vector similarity to guarantee fresh questions."
                : "Questions will not be saved and may repeat across interview sessions."}
            </p>
          </div>
        </label>
      </div>

      {/* 2. Memory Dashboard Actions (Visible when Anti-Repetition is ON) */}
      {noRepeatedQuestions && (
        <div className="memory-dashboard-actions">
          <div className="memory-stats-badge">
            <span className="material-symbols-outlined" style={{ fontSize: "16px", color: "#38bdf8" }}>memory</span>
            <span>
              <strong>{questionCount}</strong> questions remembered in Vector DB
            </span>
          </div>

          <div className="memory-buttons-group">
            <button
              type="button"
              className="memory-action-btn view-btn"
              onClick={() => setShowModal(true)}
              disabled={disabled || questionCount === 0}
              title="View all stored questions in memory"
            >
              <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>visibility</span>
              <span>View Stored Questions ({questionCount})</span>
            </button>

            {questionCount > 0 && (
              <button
                type="button"
                className="memory-action-btn clear-btn"
                onClick={handleClearMemory}
                disabled={disabled}
                title="Reset question memory"
              >
                <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>delete</span>
                <span>Clear Memory</span>
              </button>
            )}

            <button
              type="button"
              className="memory-action-btn import-toggle-btn"
              onClick={() => setShowImportSection((prev) => !prev)}
              disabled={disabled}
              title="Import past question PDFs into memory"
            >
              <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>upload_file</span>
              <span>{showImportSection ? "Hide Import" : "Import PDF / File"}</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. Optional File Import Section (Collapsed by default) */}
      {noRepeatedQuestions && showImportSection && (
        <div className="memory-import-drawer">
          <div
            className={`memory-dropzone ${isDragging ? "dragging" : ""} ${disabled ? "disabled" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => !disabled && !isUploading && fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf"
              multiple
              style={{ display: "none" }}
              onChange={(e) => handleFiles(e.target.files)}
              disabled={disabled || isUploading}
            />
            <div className="dropzone-inner">
              <span className="material-symbols-outlined" style={{ fontSize: "28px", color: "#38bdf8" }}>
                {isUploading ? "sync" : "cloud_upload"}
              </span>
              <div>
                <strong>{isUploading ? "Extracting and Indexing Questions..." : "Drop previous interview PDFs here or click to browse"}</strong>
                <small>Directly converts questions into RAG vector embeddings (optional)</small>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Modal Dialog for Viewing / Managing Stored Questions */}
      {showModal && (
        <div className="memory-modal-overlay" onClick={() => setShowModal(false)}>
          <div className="memory-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="memory-modal-header">
              <div className="memory-modal-title">
                <span className="material-symbols-outlined" style={{ fontSize: "22px", color: "#38bdf8" }}>psychology</span>
                <div>
                  <h3>Stored Questions ({questionCount})</h3>
                  <small>Questions stored in RAG Vector Memory to prevent repetition</small>
                </div>
              </div>
              <button
                type="button"
                className="memory-modal-close"
                onClick={() => setShowModal(false)}
                aria-label="Close"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="memory-modal-toolbar">
              <div className="memory-search-box">
                <span className="material-symbols-outlined" style={{ fontSize: "18px", color: "#64748b" }}>search</span>
                <input
                  type="text"
                  placeholder="Search stored questions..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button type="button" className="search-clear-btn" onClick={() => setSearchQuery("")}>
                    <span className="material-symbols-outlined" style={{ fontSize: "14px" }}>close</span>
                  </button>
                )}
              </div>

              {questionCount > 0 && (
                <button
                  type="button"
                  className="memory-action-btn clear-btn"
                  onClick={handleClearMemory}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: "15px" }}>delete</span>
                  <span>Clear All</span>
                </button>
              )}
            </div>

            <div className="memory-questions-list">
              {filteredQuestions.length === 0 ? (
                <div className="memory-empty-state">
                  <span className="material-symbols-outlined" style={{ fontSize: "36px", color: "#475569" }}>search_off</span>
                  <p>No questions matched your search query.</p>
                </div>
              ) : (
                filteredQuestions.map((q, idx) => (
                  <div key={idx} className="memory-question-row">
                    <span className="q-number-pill">#{idx + 1}</span>
                    <span className="q-text">{q}</span>
                    <button
                      type="button"
                      className="q-remove-btn"
                      onClick={() => handleRemoveSingleQuestion(q)}
                      title="Remove this question to allow AI to ask it again"
                    >
                      <span className="material-symbols-outlined" style={{ fontSize: "16px" }}>delete_outline</span>
                      <span>Allow Question</span>
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="memory-modal-footer">
              <span>Showing {filteredQuestions.length} of {questionCount} questions</span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuestionExclusionUpload;
