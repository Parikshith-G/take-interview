package main

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
)

func handleAnalyzeDev(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	logInfo("[/api/analyze-dev] Request received (mock mode)")

	r.ParseMultipartForm(10 << 20)
	file, _, err := r.FormFile("file")
	if err != nil {
		logError("[/api/analyze-dev] No file in request: %v", err)
		writeError(w, "INVALID_FILE", "No file uploaded", http.StatusBadRequest)
		return
	}
	defer file.Close()
	pdfData, _ := io.ReadAll(file)
	if _, err := extractTextFromPdf(pdfData); err != nil {
		logError("[/api/analyze-dev] PDF extraction failed: %v", err)
		writeError(w, "INVALID_FILE", "The pdf is encrypted or corrupted check once.", http.StatusBadRequest)
		return
	}

	improveResume := r.FormValue("improveResume") == "true"
	aiInterview := r.FormValue("aiInterview") == "true"
	logInfo("[/api/analyze-dev] improveResume=%v aiInterview=%v", improveResume, aiInterview)

	var data any
	var htmlToConvert string

	if improveResume && aiInterview {
		logInfo("[/api/analyze-dev] Mode: analyzeAll (mock)")
		res := CompleteResponse{
			MatchScore:      26,
			MatchedSkills:   []string{"Java", "Spring Boot", "Microservices", "Docker", "AWS"},
			MissingSkills:   []string{"Rust", "Svelte", "Kafka", "WASM"},
			ExperienceLevel: "18 months (below required 3+ years)",
			Strengths:       []string{"Strong Java backend", "Cloud-native experience"},
			Improvements:    []string{"Learn Rust", "Learn SvelteKit"},
			PossibleQuestions: []string{
				"Explain the Spring Bean lifecycle.",
				"How do you handle distributed transactions in microservices?",
			},
			FinalVerdict:       "Strong Java dev but missing core stack (Rust/Svelte).",
			ImprovedResumeHTML: sanitizeAndFormatResumeHTML(mockResumeHTML()),
		}
		htmlToConvert = res.ImprovedResumeHTML
		data = res
	} else if improveResume {
		logInfo("[/api/analyze-dev] Mode: improveResume (mock)")
		res := ImproveResume{
			ChangesMade:        "Tailored skills and experience to match the JD requirements.",
			ImprovedResumeHTML: sanitizeAndFormatResumeHTML(mockResumeHTML()),
		}
		htmlToConvert = res.ImprovedResumeHTML
		data = res
	} else if aiInterview {
		logInfo("[/api/analyze-dev] Mode: aiInterview (mock)")
		data = AiInterview{
			MatchScore:      45,
			MatchedSkills:   []string{"Java", "Spring Boot", "Docker", "AWS"},
			MissingSkills:   []string{"Rust", "Tokio", "Svelte", "Kafka"},
			ExperienceLevel: "1.5 years (below required 3+ years)",
			Strengths:       []string{"Strong backend foundations in Java", "Cloud-native deployments"},
			Improvements:    []string{"Learn Rust memory management", "Build reactive frontend projects"},
			PossibleQuestions: []string{
				"Explain the Spring Bean lifecycle.",
				"How do you handle distributed transactions in microservices?",
				"What is the difference between a process and a thread in Java?",
				"Explain Rust ownership vs Java GC.",
				"How would you optimize a Docker image for Spring Boot?",
			},
			FinalVerdict: "Technically sound in Java but needs significant upskilling in Rust/Svelte.",
		}
	} else {
		logInfo("[/api/analyze-dev] Mode: justCompare (mock)")
		data = JustComparing{
			MatchScore:      65,
			MatchedSkills:   []string{"Python", "SQL", "Docker", "Kubernetes", "REST APIs"},
			MissingSkills:   []string{"Advanced System Design", "Redis Caching", "CI/CD Pipeline Setup"},
			ExperienceLevel: "Intermediate (matches role requirements)",
			Strengths:       []string{"Strong Python data manipulation", "Consistent containerization use"},
			Improvements:    []string{"Add metrics to project descriptions", "Highlight NoSQL experience"},
			FinalVerdict:    "Strong match for Backend Engineer, lacking high-scale system design experience.",
		}
	}

	resp := ResponseObject{Data: data}
	if htmlToConvert != "" {
		pdfBytes := convertHtmlToPdf(htmlToConvert)
		if pdfBytes != nil {
			b64 := base64.StdEncoding.EncodeToString(pdfBytes)
			resp.PdfBase64 = &b64
		}
	}
	logInfo("[/api/analyze-dev] Request completed successfully")
	writeJSON(w, http.StatusOK, resp)
}

func handleEvaluateAllDev(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	logInfo("[/api/evaluate-all-dev] Request received (mock mode)")

	var req EvaluateAllAnswersRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		logError("[/api/evaluate-all-dev] Failed to decode request body: %v", err)
		writeError(w, "INVALID_REQUEST", "Invalid request body", http.StatusBadRequest)
		return
	}
	logInfo("[/api/evaluate-all-dev] Mocking evaluation for %d answers", len(req.Answers))

	evaluations := make([]EvaluateAllAnswersResponse, len(req.Answers))
	for i, qa := range req.Answers {
		evaluations[i] = EvaluateAllAnswersResponse{
			Question:    qa.Question,
			Answer:      qa.Answer,
			Difficulty:  qa.Difficulty,
			Score:       8,
			Feedback:    "Great job! Your explanation was clear and structured. To make it even better, discuss production telemetry and failure recovery modes.",
			IdealAnswer: "1. Core Mental Model & Architecture:\nIn production distributed systems, robust reliability requires decoupling state mutation from presentation layers, leveraging event-driven messaging, idempotency keys, and circuit breakers.\n\n2. Technical Deep Dive & Mechanics:\nWhen handling high-concurrency workloads, stateful write operations should be buffered into partitioned log brokers (e.g., Apache Kafka) rather than synchronous blocking RPCs. Each transaction utilizes an idempotency token stored in an in-memory cache (Redis) with atomic SETNX and explicit TTLs to prevent double execution.\n\n3. Scalability, Trade-offs & Failure Recovery:\nSynchronous coupling creates cascading failures under load spikes. Introducing backpressure, dead-letter queues (DLQ), and exponential jitter retry policies ensures graceful degradation while safeguarding downstream database connection pools.",
			HowToAnswer: "1. State the core concept or architectural pattern immediately.\n2. Detail the primary trade-offs (e.g., latency vs. consistency).\n3. Conclude with a concrete production edge case (e.g. network partition, cache stampede) and how to mitigate it.",
		}
	}

	pdfBytes := generateInterviewSummaryPdf(evaluations)
	resp := FullEvaluationResponse{Evaluations: evaluations}
	if pdfBytes != nil {
		b64 := base64.StdEncoding.EncodeToString(pdfBytes)
		resp.PdfBase64 = &b64
	}
	logInfo("[/api/evaluate-all-dev] Request completed successfully")
	writeJSON(w, http.StatusOK, resp)
}

func mockResumeHTML() string {
	return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><style>body{font-family:Arial,sans-serif;line-height:1.6;padding:20px;color:#333}h1{font-size:18px}h2{font-size:14px;border-bottom:2px solid #3498db}p,li{font-size:12px}.container{display:flex}.main{flex:3;padding-right:20px;border-right:1px solid #eee}.sidebar{flex:1;padding-left:20px}</style></head><body><div class="container"><div class="main"><h1>MOCK CANDIDATE</h1><p>Full Stack Engineer - Rust &amp; Svelte Specialist</p><h2>EXPERIENCE</h2><ul><li>Architected APIs using Rust (Axum, Tokio).</li><li>Designed interfaces with SvelteKit.</li></ul></div><div class="sidebar"><h2>SKILLS</h2><p>Rust, Svelte, PostgreSQL, Docker</p></div></div></body></html>`
}

func handleExtractQuestionsPdfDev(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	logInfo("[/api/extract-questions-pdf-dev] Request received (mock mode)")
	mockQs := []string{
		"Explain the difference between process and thread in operating systems.",
		"How does React Fiber reconciler handle priority scheduling?",
		"Design a globally distributed rate limiter capable of handling 500,000 RPS.",
		"What is the CAP theorem and how does PACELC expand upon it?",
	}
	resp := ExtractQuestionsResponse{
		Files: []ExtractedFileQuestions{
			{
				Filename:       "Interview_Summary_Mock.pdf",
				QuestionsCount: len(mockQs),
				Questions:      mockQs,
			},
		},
		AllQuestions: mockQs,
		TotalCount:   len(mockQs),
	}
	writeJSON(w, http.StatusOK, resp)
}

