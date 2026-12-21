package main

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/xml"
	"fmt"
	"html"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/ledongthuc/pdf"
)

func extractTextFromDocx(data []byte) (string, error) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	for _, f := range zr.File {
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return "", err
		}
		xmlBytes, readErr := io.ReadAll(rc)
		rc.Close()
		if readErr != nil {
			return "", readErr
		}
		dec := xml.NewDecoder(bytes.NewReader(xmlBytes))
		var sb strings.Builder
		for {
			tok, err := dec.Token()
			if err != nil {
				break
			}
			switch t := tok.(type) {
			case xml.StartElement:
				if t.Name.Local == "br" || t.Name.Local == "tab" {
					sb.WriteByte(' ')
				}
			case xml.EndElement:
				if t.Name.Local == "p" || t.Name.Local == "tr" {
					sb.WriteByte('\n')
				}
			case xml.CharData:
				sb.Write(t)
			}
		}
		return strings.TrimSpace(sb.String()), nil
	}
	return "", fmt.Errorf("word/document.xml not found in docx")
}

func extractPdfTextViaPython(data []byte, extraArgs ...string) (string, error) {
	candidates := []string{
		"./scripts/extract_pdf_text.py",
		"scripts/extract_pdf_text.py",
		"/app/scripts/extract_pdf_text.py",
		"/home/ubuntu/apps/interview-pal/backend-go/scripts/extract_pdf_text.py",
		"/home/ec2-user/scripts/extract_pdf_text.py",
	}
	scriptPath := ""
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			scriptPath = p
			break
		}
	}
	if scriptPath == "" {
		return "", fmt.Errorf("extract_pdf_text.py not found")
	}
	pythonBin := os.Getenv("PYTHON_BIN")
	if pythonBin == "" {
		if !isLinux {
			pythonBin = "python"
		} else if _, err := os.Stat("/usr/bin/python3"); err == nil {
			pythonBin = "/usr/bin/python3"
		} else {
			pythonBin = "python3"
		}
	}
	args := append([]string{scriptPath}, extraArgs...)
	cmd := exec.Command(pythonBin, args...)
	cmd.Stdin = bytes.NewReader(data)
	var out, stderr bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("pypdf failed (%v): %s", err, stderr.String())
	}
	return strings.TrimSpace(out.String()), nil
}

func extractTextFromPdf(data []byte) (res string, err error) {
	defer func() {
		if r := recover(); r != nil {
			logError("Recovered from panic in extractTextFromPdf: %v", r)
			err = fmt.Errorf("pdf text extraction panic: %v", r)
		}
	}()
	logInfo("Extracting text from file (%d bytes)", len(data))

	// 1. Handle DOCX (ZIP magic bytes PK\x03\x04)
	if len(data) >= 4 && data[0] == 'P' && data[1] == 'K' {
		if docxText, docxErr := extractTextFromDocx(data); docxErr == nil && len(strings.TrimSpace(docxText)) > 0 {
			logInfo("DOCX text extraction successful (%d chars)", len(docxText))
			return strings.TrimSpace(docxText), nil
		}
	}

	// 2. Handle plain UTF-8 text uploads gracefully
	if !bytes.Contains(data[:minInt(len(data), 1024)], []byte("%PDF")) && utf8.Valid(data) {
		plain := strings.TrimSpace(string(data))
		if len(plain) > 20 && !strings.ContainsRune(plain, '\x00') {
			return plain, nil
		}
	}

	tmp, err := os.CreateTemp("", "resume-*.pdf")
	if err != nil {
		logError("Failed to create temp file: %v", err)
		return "", err
	}
	defer os.Remove(tmp.Name())
	tmp.Write(data)
	tmp.Close()

	var sb strings.Builder
	f, r, openErr := pdf.Open(tmp.Name())
	if openErr == nil {
		defer f.Close()
		for i := 1; i <= r.NumPage(); i++ {
			p := r.Page(i)
			if p.V.IsNull() {
				continue
			}
			text, pageErr := p.GetPlainText(nil)
			if pageErr != nil {
				logWarn("Could not extract text from page %d: %v", i, pageErr)
				continue
			}
			sb.WriteString(text)
			sb.WriteString("\n")
		}
		res = strings.TrimSpace(sb.String())
		logInfo("Go PDF text extraction: %d pages, %d chars", r.NumPage(), len(res))
	} else {
		logWarn("Go ledongthuc/pdf open failed: %v; trying pypdf fallback", openErr)
	}

	// 3. If Go PDF reader failed or extracted virtually no text, fall back cleanly to Python pypdf (with embedded hyperlinks)
	if len(strings.TrimSpace(res)) < 25 {
		if pyText, pyErr := extractPdfTextViaPython(data); pyErr == nil && len(pyText) > len(strings.TrimSpace(res)) {
			logInfo("pypdf fallback extraction succeeded (%d chars)", len(pyText))
			return pyText, nil
		} else if openErr != nil {
			return "", openErr
		}
	}

	// Also recover embedded PDF /URI hyperlink annotations so links hidden behind text ("LinkedIn", "Live Demo") are not lost
	if linksBlock, err := extractPdfTextViaPython(data, "--links-only"); err == nil && strings.TrimSpace(linksBlock) != "" {
		res = strings.TrimSpace(res + "\n" + linksBlock)
	}

	return res, nil
}

var (
	reMarkdownCodeBlock = regexp.MustCompile(`(?s)^` + "```" + `(?:html)?\s*(.*?)\s*` + "```" + `$`)
	rePageMargin        = regexp.MustCompile(`(?i)@page\s*\{[^}]*margin\s*:[^};]+;?`)
	reLinkWithLabel     = regexp.MustCompile(`(?i)\b(LinkedIn|GitHub|Portfolio|LeetCode|YouTube|Website|InterviewPal|SystemsDesigns|RCA\s*Analysis\s*Studio|API\s*Design\s*Studio|[A-Za-z0-9\-_]{2,30}):\s*(?:<a\s+[^>]*?href=["']([^"']+)["'][^>]*>(?:.*?)<\/a>|(https?:\/\/[^\s<"'>]+))`)
	reAnchorTag         = regexp.MustCompile(`(?i)<a\s+([^>]*?)>`)
	rePlaceholderLink   = regexp.MustCompile(`(?i)(?:\s*[•|]\s*)?<a\s+[^>]*?href=["'](?:#|https?:\/\/(?:www\.)?github\.com\/?|https?:\/\/(?:www\.)?github\.com\/(?:username|your-username|example|\.\.\.)\/?|https?:\/\/(?:www\.)?example\.com\/?)["'][^>]*>.*?<\/a>(?:\s*[•|]\s*)?`)
)

func sanitizeAndFormatResumeHTML(htmlContent string) string {
	raw := strings.TrimSpace(htmlContent)
	if raw == "" {
		return ""
	}

	// 1. Strip markdown code block wrappers if any
	if matches := reMarkdownCodeBlock.FindStringSubmatch(raw); len(matches) > 1 {
		raw = strings.TrimSpace(matches[1])
	}

	// 1.5 Unescape literal escaped bold/strong tags emitted inside HTML templates
	raw = strings.NewReplacer(
		"&lt;b&gt;", "<strong>",
		"&lt;/b&gt;", "</strong>",
		"&lt;B&gt;", "<strong>",
		"&lt;/B&gt;", "</strong>",
		"&lt;strong&gt;", "<strong>",
		"&lt;/strong&gt;", "</strong>",
	).Replace(raw)

	// 2. Transform "Label: https://..." or "Label: <a href="...">...</a>" into clean clickable blue hyperlinks
	raw = reLinkWithLabel.ReplaceAllStringFunc(raw, func(match string) string {
		sub := reLinkWithLabel.FindStringSubmatch(match)
		if len(sub) < 3 {
			return match
		}
		label := strings.TrimSpace(sub[1])
		targetUrl := strings.TrimSpace(sub[2])
		if targetUrl == "" && len(sub) >= 4 {
			targetUrl = strings.TrimSpace(sub[3])
		}
		if targetUrl == "" {
			return match
		}
		return fmt.Sprintf(`<a href="%s" target="_blank" style="color: #0b57d0; text-decoration: none; font-weight: 500;">%s</a>`, targetUrl, label)
	})

	// 2.5 Strip dummy placeholder links (e.g. href="#", github.com without profile, etc.)
	raw = rePlaceholderLink.ReplaceAllString(raw, " ")

	// 3. Ensure any existing <a ...> tags have blue color style
	raw = reAnchorTag.ReplaceAllStringFunc(raw, func(aTag string) string {
		if !strings.Contains(strings.ToLower(aTag), "color:") {
			return strings.Replace(aTag, "<a ", `<a style="color: #0b57d0; text-decoration: none;" `, 1)
		}
		return aTag
	})

	// 4. Inject global styling for crisp alignment, non-breaking project links, and clean page flow
	styleInjection := `
<style id="interview-pal-resume-tuning">
@page { size: A4; margin: 8mm 10mm; }
body { line-height: 1.28 !important; text-align: left !important; }
a, a:link, a:visited { color: #0b57d0 !important; text-decoration: none !important; }
a:hover { text-decoration: underline !important; }
p, li { margin-top: 1px; margin-bottom: 1.5px; text-align: left !important; }
ul { margin-top: 2px; margin-bottom: 3px; padding-left: 16px; }
h1 { margin-bottom: 3px !important; }
h2, .section-title, .section-heading { break-after: avoid !important; page-break-after: avoid !important; }
.entry, article.entry, .skills-table tr { break-inside: avoid !important; page-break-inside: avoid !important; }
.project-links a, .project-links-group a, .project-links-area a, .project-actions a { white-space: nowrap !important; }
</style>`

	// Replace loose @page margin if already present
	if strings.Contains(strings.ToLower(raw), "@page") {
		raw = rePageMargin.ReplaceAllString(raw, `@page { size: A4; margin: 8mm 10mm; `)
	}

	if strings.Contains(strings.ToLower(raw), "</head>") {
		raw = strings.Replace(raw, "</head>", styleInjection+"\n</head>", 1)
	} else if strings.Contains(strings.ToLower(raw), "<body") {
		raw = strings.Replace(raw, "<body", styleInjection+"\n<body", 1)
	} else {
		raw = styleInjection + "\n" + raw
	}

	return raw
}

func convertHtmlToPdf(html string) []byte {
	logInfo("Converting HTML to PDF via Python/weasyprint")
	scriptPath := os.Getenv("PDF_SCRIPT_PATH")
	if scriptPath == "" {
		if _, err := os.Stat("./scripts/html_to_pdf.py"); err == nil {
			scriptPath = "./scripts/html_to_pdf.py"
		} else if _, err := os.Stat("/home/ec2-user/scripts/html_to_pdf.py"); err == nil {
			scriptPath = "/home/ec2-user/scripts/html_to_pdf.py"
		} else {
			scriptPath = "scripts/html_to_pdf.py"
		}
	}

	pythonBin := os.Getenv("PYTHON_BIN")
	if pythonBin == "" {
		if !isLinux {
			pythonBin = "python"
		} else {
			pythonBin = "python3"
		}
	}

	cmd := newCmd(pythonBin, scriptPath)

	cmd.Stdin = strings.NewReader(html)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		logError("Python PDF conversion failed: %v", err)
		return nil
	}
	result := strings.TrimSpace(out.String())
	result = strings.ReplaceAll(result, " ", "")
	result = strings.ReplaceAll(result, "\n", "")
	result = strings.ReplaceAll(result, "\r", "")
	result = strings.ReplaceAll(result, "\t", "")
	if result == "" {
		logWarn("Python PDF conversion returned empty output")
		return nil
	}
	decoded, err := base64.StdEncoding.DecodeString(result)
	if err != nil {
		logError("Failed to base64 decode PDF output: %v", err)
		return nil
	}
	logInfo("HTML to PDF conversion successful (%d bytes)", len(decoded))
	return decoded
}

func generateInterviewSummaryPdf(evaluations []EvaluateAllAnswersResponse) []byte {
	logInfo("Generating interview summary PDF for %d evaluations", len(evaluations))
	var sb strings.Builder
	sb.WriteString(`<!DOCTYPE html><html><head><style>`)
	sb.WriteString(`body{font-family:'Segoe UI',Tahoma,sans-serif;padding:35px;background:#f8fafc;color:#1e293b;line-height:1.5}`)
	sb.WriteString(`h1{color:#1e293b;text-align:center;border-bottom:3px solid #6366f1;padding-bottom:12px;margin-bottom:24px;font-size:24px}`)
	sb.WriteString(`.qa-card{margin-bottom:24px;page-break-inside:avoid;border:1px solid #e2e8f0;border-radius:10px;padding:18px;background:#ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.05)}`)
	sb.WriteString(`.q-header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #f1f5f9;padding-bottom:8px;margin-bottom:12px}`)
	sb.WriteString(`.question{font-weight:bold;color:#1e293b;font-size:15px}`)
	sb.WriteString(`.score-tag{font-weight:bold;font-size:13px;padding:3px 10px;border-radius:4px;background:#e0e7ff;color:#4338ca}`)
	sb.WriteString(`.box{font-size:12px;margin-bottom:10px;padding:10px 12px;border-radius:6px;line-height:1.6}`)
	sb.WriteString(`.box-label{font-size:10px;font-weight:bold;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px}`)
	sb.WriteString(`.resp-box{background:#f8fafc;border-left:3px solid #94a3b8;color:#475569}`)
	sb.WriteString(`.resp-box .box-label{color:#64748b}`)
	sb.WriteString(`.feedback-box{background:#f5f3ff;border-left:3px solid #8b5cf6;color:#334155}`)
	sb.WriteString(`.feedback-box .box-label{color:#7c3aed}`)
	sb.WriteString(`.ideal-box{background:#f0fdf4;border-left:3px solid #10b981;color:#1e3a2f;white-space:pre-wrap}`)
	sb.WriteString(`.ideal-box .box-label{color:#059669}`)
	sb.WriteString(`.how-box{background:#fffbeb;border-left:3px solid #f59e0b;color:#451a03;white-space:pre-wrap}`)
	sb.WriteString(`.how-box .box-label{color:#d97706}`)
	sb.WriteString(`</style></head><body><h1>Interview Performance & Solution Summary</h1>`)
	for i, eval := range evaluations {
		ans := eval.Answer
		if ans == "" {
			ans = "No answer provided."
		}
		diffTag := ""
		if eval.Difficulty != "" {
			diffTag = fmt.Sprintf(` <span style="font-size:10px;padding:2px 7px;border-radius:4px;background:#e2e8f0;color:#334155;margin-left:6px;font-weight:600;text-transform:uppercase;">%s</span>`, html.EscapeString(eval.Difficulty))
		}
		sb.WriteString(fmt.Sprintf(`<div class="qa-card"><div class="q-header"><div class="question">Q%d. %s%s</div><span class="score-tag">%d / 10</span></div>`, i+1, html.EscapeString(eval.Question), diffTag, eval.Score))
		sb.WriteString(fmt.Sprintf(`<div class="box resp-box"><div class="box-label">Your Response</div>%s</div>`, html.EscapeString(ans)))
		if eval.Feedback != "" {
			sb.WriteString(fmt.Sprintf(`<div class="box feedback-box"><div class="box-label">AI Evaluation & What Could Be Better</div>%s</div>`, html.EscapeString(eval.Feedback)))
		}
		if eval.IdealAnswer != "" {
			sb.WriteString(fmt.Sprintf(`<div class="box ideal-box"><div class="box-label">Model Answer</div>%s</div>`, html.EscapeString(eval.IdealAnswer)))
		}
		if eval.HowToAnswer != "" {
			sb.WriteString(fmt.Sprintf(`<div class="box how-box"><div class="box-label">How to Answer (Strategy & Key Points)</div>%s</div>`, html.EscapeString(eval.HowToAnswer)))
		}
		sb.WriteString(`</div>`)
	}
	sb.WriteString(`</body></html>`)
	return convertHtmlToPdf(sb.String())
}

var (
	reQMarker       = regexp.MustCompile(`(?i)(?:^|[\s\n]|[a-z0-9_>])Q\s*(\d+)[\.:\-–\)]\s*`)
	reCutoffMarker  = regexp.MustCompile(`(?i)(?:\bYOUR\s*RESPONSE|\bAI\s*EVALUATION|\bMODEL\s*ANSWER|\bHOW\s*TO\s*ANSWER|\bEVALUATION\s*&|\d+\s*/\s*10|\bInterviewPal\b|\bPage\s*\d+\s*of\b)`)
	reDifficultyTag = regexp.MustCompile(`(?i)\s*\b(?:EASY|MEDIUM|HARD|SCENARIO|SCENARIO-BASED|IMPOSSIBLE|ADAPTIVE\s+PROBING|ADAPTIVE\s+HIGH-SCALE|SCALE|EXPERT)\b\s*$`)
	reScoreTag      = regexp.MustCompile(`(?i)\s*\d+\s*/\s*10\s*$`)
	reBracketTag    = regexp.MustCompile(`(?i)\s*\[(?:EASY|MEDIUM|HARD|SCENARIO.*?|IMPOSSIBLE|ADAPTIVE.*?)\]\s*$`)
	reLeadingQNum   = regexp.MustCompile(`(?i)^\s*(?:Q\s*\d+|Question\s*\d*|\d+)\s*[\.:\-–\)]\s*`)
)

func cleanTextSymbols(s string) string {
	s = strings.ReplaceAll(s, "\u202f", " ")
	s = strings.ReplaceAll(s, "\u00a0", " ")
	s = strings.ReplaceAll(s, "\u2011", "-")
	s = strings.ReplaceAll(s, "‑", "-")
	s = strings.ReplaceAll(s, "–", "-")
	s = strings.ReplaceAll(s, "—", "-")
	return s
}

func cleanExtractedQuestion(raw string) string {
	s := cleanTextSymbols(raw)
	s = reScoreTag.ReplaceAllString(s, "")
	s = reDifficultyTag.ReplaceAllString(s, "")
	s = reBracketTag.ReplaceAllString(s, "")
	s = reDifficultyTag.ReplaceAllString(s, "")
	s = reScoreTag.ReplaceAllString(s, "")
	s = reLeadingQNum.ReplaceAllString(s, "")

	// Normalize whitespace
	s = strings.Join(strings.Fields(s), " ")
	s = strings.TrimSpace(s)

	if qIdx := strings.Index(s, "?"); qIdx != -1 {
		s = strings.TrimSpace(s[:qIdx+1])
	}

	if len(s) > 240 {
		idx := strings.LastIndex(s[:240], " ")
		if idx > 40 {
			s = s[:idx] + "..."
		} else {
			s = s[:240] + "..."
		}
	}

	return s
}

var stopWords = map[string]bool{
	"what": true, "is": true, "the": true, "are": true, "explain": true,
	"describe": true, "discuss": true, "how": true, "does": true, "do": true,
	"can": true, "you": true, "in": true, "of": true, "and": true,
	"a": true, "an": true, "to": true, "for": true, "with": true,
	"between": true, "versus": true, "vs": true, "using": true, "when": true,
	"should": true, "each": true, "work": true, "works": true, "mechanism": true,
	"purpose": true, "role": true, "use": true, "used": true, "which": true,
	"by": true, "from": true, "at": true, "or": true, "on": true, "its": true,
	"it": true, "be": true, "as": true, "that": true, "this": true,
	"detail": true, "compare": true, "outline": true, "propose": true,
}

var rePunct = regexp.MustCompile(`[^a-z0-9@_#\-]`)

func extractKeywords(s string) map[string]bool {
	s = strings.ToLower(s)
	s = rePunct.ReplaceAllString(s, " ")
	words := strings.Fields(s)
	res := make(map[string]bool)
	for _, w := range words {
		if len(w) > 4 && strings.HasSuffix(w, "s") && !strings.HasSuffix(w, "ss") {
			w = strings.TrimSuffix(w, "s")
		}
		if len(w) > 2 && !stopWords[w] {
			res[w] = true
		}
	}
	return res
}

func areQuestionsSemanticallySimilar(q1, q2 string) bool {
	kw1 := extractKeywords(q1)
	kw2 := extractKeywords(q2)
	if len(kw1) == 0 || len(kw2) == 0 {
		return false
	}
	intersection := 0
	for k := range kw1 {
		if kw2[k] {
			intersection++
		}
	}
	union := len(kw1) + len(kw2) - intersection
	if union == 0 {
		return false
	}
	jaccard := float64(intersection) / float64(union)
	minLen := len(kw1)
	if len(kw2) < minLen {
		minLen = len(kw2)
	}
	overlapRatio := float64(intersection) / float64(minLen)
	return jaccard >= 0.65 || (minLen >= 3 && overlapRatio >= 0.85)
}

func extractQuestionsFromPdfText(text string) []string {
	if strings.TrimSpace(text) == "" {
		return nil
	}

	text = cleanTextSymbols(text)
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")

	var questions []string
	seen := make(map[string]bool)

	addQuestion := func(q string) {
		q = cleanExtractedQuestion(q)
		if len(q) < 10 {
			return
		}
		lower := strings.ToLower(q)
		if strings.HasPrefix(lower, "interview performance") || strings.HasPrefix(lower, "solution summary") {
			return
		}
		if strings.HasPrefix(lower, "a process is") || strings.HasPrefix(lower, "in react,") || strings.HasPrefix(lower, "good job") {
			return
		}
		normKey := strings.ToLower(strings.TrimRight(q, ".?! "))
		if seen[normKey] {
			return
		}
		// Semantic similarity check against already collected questions
		for _, existing := range questions {
			if areQuestionsSemanticallySimilar(q, existing) {
				return
			}
		}
		seen[normKey] = true
		questions = append(questions, q)
	}

	// Strategy 1: Match Q<number>. cards across continuous PDF page text
	locs := reQMarker.FindAllStringIndex(text, -1)
	if len(locs) > 0 {
		for i, loc := range locs {
			startIdx := loc[1]
			endIdx := len(text)
			if i+1 < len(locs) {
				endIdx = locs[i+1][0]
			}
			chunk := text[startIdx:endIdx]

			// Truncate at answer/evaluation/score header
			if cutoffLoc := reCutoffMarker.FindStringIndex(chunk); cutoffLoc != nil {
				chunk = chunk[:cutoffLoc[0]]
			}

			addQuestion(chunk)
		}
	}

	// Strategy 2: If Strategy 1 found none, fallback to line-by-line parsing for generic question lists
	if len(questions) == 0 {
		lines := strings.Split(text, "\n")
		for _, line := range lines {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" {
				continue
			}
			if reLeadingQNum.MatchString(trimmed) {
				addQuestion(trimmed)
			} else if strings.HasSuffix(trimmed, "?") && len(trimmed) >= 15 && !strings.Contains(strings.ToLower(trimmed), "http") {
				addQuestion(trimmed)
			}
		}
	}

	return questions
}

func extractQuestionsFromPdfData(pdfBytes []byte) (qs []string, err error) {
	defer func() {
		if r := recover(); r != nil {
			logError("Recovered from panic in extractQuestionsFromPdfData: %v", r)
			err = fmt.Errorf("pdf question extraction panic: %v", r)
		}
	}()
	text, err := extractTextFromPdf(pdfBytes)
	if err != nil {
		return nil, err
	}
	return extractQuestionsFromPdfText(text), nil
}


