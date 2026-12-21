import { extractQuestionsPdfAPI } from "../services/api";

/**
 * Generates and downloads a clean, beautifully formatted PDF document of assessment questions.
 * Works 100% client-side with zero external dependencies, compatible with re-uploading into InterviewPal.
 */
export const downloadQuestionsPdf = (questions, metadata = {}) => {
  if (!questions || questions.length === 0) return;

  const escapePdf = (str) => {
    if (!str) return "";
    return String(str)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2026]/g, "...")
      .replace(/[\u2022]/g, "*")
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)")
      .replace(/[^\x20-\x7E]/g, " ");
  };

  const wrapText = (text, maxChars = 78) => {
    if (!text) return [];
    const words = String(text).split(/\s+/);
    const lines = [];
    let cur = "";
    for (const w of words) {
      if ((cur ? cur + " " + w : w).length <= maxChars) {
        cur = cur ? cur + " " + w : w;
      } else {
        if (cur) lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  };

  const title = metadata.title || "Technical Interview Assessment Questions";
  const topics = metadata.topics || "General Technical Assessment";
  const dateStr = new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  const total = questions.length;

  const topicSlug = (metadata.topics || metadata.title || "assessment")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 30);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 45;
  const marginTop = 50;
  const marginBottom = 50;

  const pages = [];
  let currentCommands = [];
  let currentY = pageHeight - marginTop;

  function startNewPage() {
    if (currentCommands.length > 0) {
      pages.push(currentCommands.join("\n"));
      currentCommands = [];
    }
    currentY = pageHeight - marginTop;

    if (pages.length > 0) {
      currentCommands.push(
        "BT",
        "/F1 8 Tf",
        "0.5 0.5 0.5 rg",
        `${marginX} ${pageHeight - 35} Td`,
        `(${escapePdf(title)} - InterviewPal) Tj`,
        "ET",
        "0.85 0.85 0.85 RG",
        "0.5 w",
        `${marginX} ${pageHeight - 40} m`,
        `${pageWidth - marginX} ${pageHeight - 40} l`,
        "S"
      );
      currentY = pageHeight - 60;
    }
  }

  // First page header
  currentCommands.push(
    "BT",
    "/F2 18 Tf",
    "0.1 0.15 0.3 rg",
    `${marginX} ${currentY} Td`,
    `(${escapePdf(title)}) Tj`,
    "ET"
  );
  currentY -= 24;

  currentCommands.push(
    "BT",
    "/F2 11 Tf",
    "0.3 0.3 0.3 rg",
    `${marginX} ${currentY} Td`,
    `(Topics: ${escapePdf(topics)}) Tj`,
    "ET"
  );
  currentY -= 16;

  let subHeaderInfo = `Generated on: ${escapePdf(dateStr)} | Total Questions: ${total}`;
  if (metadata.roomId) {
    subHeaderInfo += ` | Assessment Code: ${escapePdf(metadata.roomId)}`;
  }

  currentCommands.push(
    "BT",
    "/F1 9 Tf",
    "0.45 0.45 0.45 rg",
    `${marginX} ${currentY} Td`,
    `(${subHeaderInfo}) Tj`,
    "ET",
    "0.3 0.4 0.85 RG",
    "1.5 w",
    `${marginX} ${currentY - 10} m`,
    `${pageWidth - marginX} ${currentY - 10} l`,
    "S"
  );
  currentY -= 30;

  questions.forEach((q, idx) => {
    const qNum = idx + 1;
    const text = typeof q === "string" ? q : (q.text || q.question || "");
    const diff = typeof q === "object"
      ? (q.difficulty || metadata.difficulties?.[idx] || "Medium")
      : (metadata.difficulties?.[idx] || "Medium");
    const timerSec = typeof q === "object" && q.timerSeconds
      ? q.timerSeconds
      : (metadata.timers?.[diff.toLowerCase()] || 90);

    const wrappedLines = wrapText(text, 78);
    const neededHeight = 22 + wrappedLines.length * 14 + 16;

    if (currentY - neededHeight < marginBottom) {
      startNewPage();
    }

    const diffUpper = String(diff).toUpperCase();
    let badgeColor = "0.2 0.5 0.3";
    if (diffUpper === "MEDIUM") badgeColor = "0.1 0.5 0.7";
    if (diffUpper === "HARD") badgeColor = "0.8 0.5 0.1";
    if (diffUpper === "SCENARIO") badgeColor = "0.5 0.2 0.8";
    if (diffUpper === "IMPOSSIBLE") badgeColor = "0.8 0.1 0.2";

    currentCommands.push(
      "BT",
      "/F2 11 Tf",
      "0.1 0.1 0.1 rg",
      `${marginX} ${currentY} Td`,
      `( Q${qNum}. ) Tj`,
      "ET",
      "BT",
      "/F2 9 Tf",
      `${badgeColor} rg`,
      `${marginX + 45} ${currentY} Td`,
      `([${diffUpper}] Time: ${timerSec}s ) Tj`,
      "ET"
    );
    currentY -= 16;

    wrappedLines.forEach((line) => {
      currentCommands.push(
        "BT",
        "/F1 10 Tf",
        "0.15 0.15 0.15 rg",
        `${marginX + 8} ${currentY} Td`,
        `(${escapePdf(line)} ) Tj`,
        "ET"
      );
      currentY -= 14;
    });

    currentY -= 8;
    currentCommands.push(
      "0.9 0.9 0.9 RG",
      "0.5 w",
      `${marginX} ${currentY} m`,
      `${pageWidth - marginX} ${currentY} l`,
      "S"
    );
    currentY -= 14;
  });

  pages.push(currentCommands.join("\n"));

  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const footerCmds = [
      "0.85 0.85 0.85 RG",
      "0.5 w",
      `${marginX} 35 m`,
      `${pageWidth - marginX} 35 l`,
      "S",
      "BT",
      "/F1 8 Tf",
      "0.5 0.5 0.5 rg",
      `${marginX} 22 Td`,
      "(InterviewPal AI - Assessment Questions) Tj",
      "ET",
      "BT",
      "/F1 8 Tf",
      "0.5 0.5 0.5 rg",
      `${pageWidth - marginX - 55} 22 Td`,
      `(Page ${i + 1} of ${totalPages}) Tj`,
      "ET",
    ].join("\n");
    pages[i] = pages[i] + "\n" + footerCmds;
  }

  const objects = [];
  let objCount = 0;

  function addObj(content) {
    objCount++;
    objects.push({ id: objCount, content });
    return objCount;
  }

  addObj("<< /Type /Catalog /Pages 2 0 R >>");
  objCount++; // placeholder for obj 2

  const fontF1Id = addObj(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
  );
  const fontF2Id = addObj(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"
  );

  const pageIds = [];
  for (let i = 0; i < totalPages; i++) {
    const pageId = objCount + 1;
    const contentId = objCount + 2;
    objCount += 2;

    pageIds.push(pageId);

    const stream = pages[i];
    const streamLen = stream.length;

    objects.push({
      id: pageId,
      content: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontF1Id} 0 R /F2 ${fontF2Id} 0 R >> >> /Contents ${contentId} 0 R >>`,
    });

    objects.push({
      id: contentId,
      content: `<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`,
    });
  }

  const kidsStr = pageIds.map((id) => `${id} 0 R`).join(" ");
  objects.splice(1, 0, {
    id: 2,
    content: `<< /Type /Pages /Kids [${kidsStr}] /Count ${totalPages} >>`,
  });

  let pdf = "%PDF-1.4\n%InterviewPal\n";
  const offsets = [];

  for (const obj of objects) {
    offsets.push({ id: obj.id, offset: pdf.length });
    pdf += `${obj.id} 0 obj\n${obj.content}\nendobj\n`;
  }

  offsets.sort((a, b) => a.id - b.id);

  const xrefOffset = pdf.length;
  let xref = `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) {
    xref += String(o.offset).padStart(10, "0") + " 00000 n \n";
  }

  pdf += xref;
  pdf += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const blob = new Blob([pdf], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `quiz-questions-${topicSlug || "assessment"}-${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * Downloads questions array as a clean, structured JSON file.
 * Compatible with re-uploading into InterviewPal.
 */
export const downloadQuestionsJson = (questions, metadata = {}) => {
  if (!questions || questions.length === 0) return;

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const topicSlug = (metadata.topics || metadata.title || "interview")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 30);

  const payload = {
    title: metadata.title || "Technical Interview Assessment",
    topics: metadata.topics || "General Technical",
    downloadedAt: new Date().toISOString(),
    roomId: metadata.roomId || null,
    totalQuestions: questions.length,
    counts: metadata.counts || null,
    timers: metadata.timers || null,
    questions: questions.map((q, idx) => {
      if (typeof q === "string") {
        const diff = metadata.difficulties?.[idx] || "Medium";
        return {
          id: idx + 1,
          text: q,
          difficulty: diff,
          timerSeconds:
            metadata.timers?.[diff.toLowerCase()] || 90,
        };
      }
      const diff = q.difficulty || metadata.difficulties?.[idx] || "Medium";
      return {
        id: idx + 1,
        text: q.text || q.question || String(q),
        difficulty: diff,
        timerSeconds:
          q.timerSeconds || metadata.timers?.[diff.toLowerCase()] || 90,
      };
    }),
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `quiz-questions-${topicSlug || "assessment"}-${timestamp.slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * Downloads questions as a formatted readable plain text file.
 */
export const downloadQuestionsTxt = (questions, metadata = {}) => {
  if (!questions || questions.length === 0) return;

  const timestamp = new Date().toISOString().slice(0, 10);
  const topicSlug = (metadata.topics || metadata.title || "interview")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 30);

  let content = `==========================================================\n`;
  content += `INTERVIEWPAL TECHNICAL ASSESSMENT QUESTIONS\n`;
  content += `==========================================================\n`;
  content += `Title: ${metadata.title || "Technical Assessment"}\n`;
  content += `Topics: ${metadata.topics || "General Technical"}\n`;
  if (metadata.roomId) content += `Room Code: ${metadata.roomId}\n`;
  content += `Generated On: ${new Date().toLocaleString()}\n`;
  content += `Total Questions: ${questions.length}\n`;
  content += `==========================================================\n\n`;

  questions.forEach((q, idx) => {
    const text = typeof q === "string" ? q : (q.text || q.question || "");
    const diff =
      typeof q === "object"
        ? q.difficulty || metadata.difficulties?.[idx] || "Medium"
        : metadata.difficulties?.[idx] || "Medium";
    const timer = metadata.timers?.[diff.toLowerCase()] ? ` (${metadata.timers[diff.toLowerCase()]}s)` : "";
    content += `[Q${idx + 1}] [${diff.toUpperCase()}${timer}]\n${text}\n\n`;
  });

  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `quiz-questions-${topicSlug || "assessment"}-${timestamp}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * Parses uploaded questions file (.json, .pdf, .txt, .csv)
 * Returns { source: string, type: string, questions: [{ id, text, difficulty }] }
 */
export const parseQuestionsFile = async (file) => {
  if (!file) throw new Error("No file provided for upload");

  const name = file.name.toLowerCase();

  // 1. PDF File (uses backend parser /api/extract-questions-pdf)
  if (name.endsWith(".pdf") || file.type === "application/pdf") {
    const formData = new FormData();
    formData.append("file", file);
    const res = await extractQuestionsPdfAPI(formData);
    const rawQuestions = res.data?.questions || [];
    if (!rawQuestions || rawQuestions.length === 0) {
      throw new Error("No assessment questions could be found in this PDF.");
    }
    return {
      source: file.name,
      type: "pdf",
      questions: rawQuestions.map((text, idx) => ({
        id: `pdf-${Date.now()}-${idx}`,
        text: text.trim(),
        difficulty: "Medium",
      })),
    };
  }

  // 2. JSON File (supports multiple formats)
  if (name.endsWith(".json") || file.type === "application/json") {
    const text = await file.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("The uploaded JSON file is invalid or corrupted.");
    }

    let items = [];
    if (Array.isArray(data)) {
      items = data;
    } else if (Array.isArray(data.questions)) {
      items = data.questions;
    } else if (Array.isArray(data.possibleQuestions)) {
      const diffs = Array.isArray(data.questionDifficulties)
        ? data.questionDifficulties
        : [];
      items = data.possibleQuestions.map((q, i) => ({
        text: q,
        difficulty: diffs[i] || "Medium",
      }));
    } else if (data.data && Array.isArray(data.data.possibleQuestions)) {
      const diffs = Array.isArray(data.data.questionDifficulties)
        ? data.data.questionDifficulties
        : [];
      items = data.data.possibleQuestions.map((q, i) => ({
        text: q,
        difficulty: diffs[i] || "Medium",
      }));
    } else {
      throw new Error("Could not find a questions array in this JSON file.");
    }

    const parsed = items
      .map((item, idx) => {
        if (typeof item === "string" && item.trim().length > 3) {
          return {
            id: `json-${Date.now()}-${idx}`,
            text: item.trim(),
            difficulty: "Medium",
          };
        }
        if (typeof item === "object" && item !== null) {
          const qText = item.text || item.question || item.title || "";
          if (qText.trim().length > 3) {
            return {
              id: `json-${Date.now()}-${idx}`,
              text: qText.trim(),
              difficulty: item.difficulty || "Medium",
            };
          }
        }
        return null;
      })
      .filter(Boolean);

    if (parsed.length === 0) {
      throw new Error("No valid questions found in the JSON file.");
    }

    return {
      source: file.name,
      type: "json",
      questions: parsed,
    };
  }

  // 3. Plain Text or CSV
  const text = await file.text();
  const lines = text.split(/\r?\n/);
  const parsed = [];

  lines.forEach((line) => {
    let cleaned = line.trim();
    if (!cleaned) return;
    cleaned = cleaned.replace(/^"|"$/g, "").trim();
    cleaned = cleaned.replace(/^(\d+[\.\)]\s*|[-*•]\s*|Q\d+[:.]\s*)/i, "").trim();
    if (cleaned.length > 5) {
      parsed.push({
        id: `txt-${Date.now()}-${parsed.length}`,
        text: cleaned,
        difficulty: "Medium",
      });
    }
  });

  if (parsed.length === 0) {
    throw new Error("No valid questions found in this text file.");
  }

  return {
    source: file.name,
    type: "text",
    questions: parsed,
  };
};
