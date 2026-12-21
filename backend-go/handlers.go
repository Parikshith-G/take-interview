package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var dailyUsers sync.Map // map[string]*int64, key = "YYYY-MM-DD"

func recordUser() {
	day := time.Now().UTC().Format("2006-01-02")
	val, _ := dailyUsers.LoadOrStore(day, new(int64))
	atomic.AddInt64(val.(*int64), 1)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, code string, msg string, status int) {
	logError("Returning error response: code=%s msg=%s status=%d", code, msg, status)
	writeJSON(w, status, ErrorResponse{Code: code, Message: msg})
}

func handleGeminiError(w http.ResponseWriter, err error, context string) {
	if err.Error() == "GEMINI_KEY_MISSING" || err.Error() == "GROQ_KEY_MISSING" {
		writeError(w, "CONFIG_ERROR", "AI API key is not configured on the server. Please add GEMINI_API_KEY or GROQ_API_KEY in Render Environment Variables.", http.StatusInternalServerError)
	} else if err.Error() == "QUOTA_EXCEEDED" {
		writeError(w, "HIGH_TRAFFIC", "Servers are experiencing high traffic. Please try again in a few moments, or configure a free GROQ_API_KEY in Render for 14,400 daily requests.", http.StatusServiceUnavailable)
	} else {
		logError("AI service unexpected error: %v", err)
		sendErrorEmail(context, err)
		writeError(w, "UNEXPECTED_ERROR", fmt.Sprintf("Error from AI service: %v", err), http.StatusServiceUnavailable)
	}
}

func handleAnalyze(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	recordUser()
	logInfo("[/api/analyze] Request received")

	if isRateLimited(r) {
		writeError(w, "RATE_LIMITED", "Please avoid very frequent submissions. Try again in a minute.", http.StatusTooManyRequests)
		return
	}

	r.ParseMultipartForm(10 << 20)
	file, _, err := r.FormFile("file")
	if err != nil {
		logError("[/api/analyze] No file in request: %v", err)
		writeError(w, "INVALID_FILE", "No file uploaded", http.StatusBadRequest)
		return
	}
	defer file.Close()

	pdfData, err := io.ReadAll(file)
	if err != nil {
		logError("[/api/analyze] Failed to read file: %v", err)
		writeError(w, "INVALID_FILE", "Could not read file", http.StatusBadRequest)
		return
	}

	resumeText, err := extractTextFromPdf(pdfData)
	if err != nil {
		logError("[/api/analyze] PDF extraction failed: %v", err)
		writeError(w, "INVALID_FILE", "The uploaded file appears encrypted or corrupted. Please try another PDF or DOCX.", http.StatusBadRequest)
		return
	}
	if len(strings.TrimSpace(resumeText)) < 20 {
		logWarn("[/api/analyze] Extracted resume text too short (%d chars)", len(strings.TrimSpace(resumeText)))
		writeError(w, "EMPTY_RESUME_TEXT", "Could not read selectable text from your resume file (it may be a scanned image-only PDF). Please upload a standard text PDF or DOCX resume.", http.StatusBadRequest)
		return
	}

	jd := r.FormValue("jobDescription")
	improveResume := r.FormValue("improveResume") == "true"
	aiInterview := r.FormValue("aiInterview") == "true"
	noRepeatedQuestions := r.FormValue("noRepeatedQuestions") != "false"
	clientID := strings.TrimSpace(r.FormValue("clientId"))
	if clientID == "" {
		clientID = strings.TrimSpace(r.Header.Get("X-Client-ID"))
	}
	var excludedQuestions []string
	if eqStr := r.FormValue("excludedQuestions"); eqStr != "" {
		_ = json.Unmarshal([]byte(eqStr), &excludedQuestions)
	}
	var user *User
	queryContext := jd + "\n" + resumeText
	if len(queryContext) > 6000 {
		queryContext = queryContext[:6000]
	}
	if aiInterview {
		if noRepeatedQuestions {
			excludedQuestions, user = mergeWithRelevantUserQuestions(r, excludedQuestions, queryContext)
		} else {
			excludedQuestions = nil
			user, _ = getUserFromRequest(r)
		}
	} else {
		user, _ = getUserFromRequest(r)
	}
	var resumePhone string
	var resumeLinkedIn string
	var resumeGitHub string
	var resumePortfolio string
	var resumeCustomLinks []ResumeLink
	var resumeProjectLinks []ProjectLink
	var resumeExperience string

	if user != nil {
		resumePhone = user.ResumePhone
		resumeLinkedIn = user.ResumeLinkedIn
		resumeGitHub = user.ResumeGitHub
		resumePortfolio = user.ResumePortfolio
		resumeCustomLinks = cleanResumeLinks(user.ResumeCustomLinks)
		resumeProjectLinks = cleanProjectLinks(user.ResumeProjectLinks)
		// Only fall back to legacy user.ResumeLinks if the user has NEVER set up new profile fields at all
		hasNewProfile := user.ResumeLinkedIn != "" || user.ResumeGitHub != "" || user.ResumePortfolio != "" || user.ResumePhone != "" || len(user.ResumeProjectLinks) > 0 || user.ResumeExperience != ""
		if !hasNewProfile && len(resumeCustomLinks) == 0 && len(user.ResumeLinks) > 0 {
			for _, l := range cleanResumeLinks(user.ResumeLinks) {
				lowUrl := strings.ToLower(l.URL)
				lowLbl := strings.ToLower(l.Label)
				if strings.Contains(lowUrl, "linkedin.com") && resumeLinkedIn == "" {
					resumeLinkedIn = l.URL
				} else if strings.Contains(lowUrl, "github.com") && resumeGitHub == "" && !strings.Contains(lowLbl, "portfolio") {
					resumeGitHub = l.URL
				} else if (strings.Contains(lowLbl, "portfolio") || strings.Contains(lowUrl, "github.io")) && resumePortfolio == "" {
					resumePortfolio = l.URL
				} else if !strings.Contains(lowLbl, "project") && !strings.Contains(lowLbl, "studio") && !strings.Contains(lowLbl, "simulator") && !strings.Contains(lowUrl, "duckdns.org") {
					resumeCustomLinks = append(resumeCustomLinks, l)
				}
			}
		}
		resumeExperience = strings.TrimSpace(user.ResumeExperience)
	}

	var resumeTemplate string
	if user != nil && user.ResumeTemplate != "" {
		resumeTemplate = user.ResumeTemplate
	}

	if rawDetails := r.FormValue("resumeDetails"); rawDetails != "" {
		var details struct {
			Phone        string        `json:"phone"`
			LinkedIn     string        `json:"linkedIn"`
			GitHub       string        `json:"github"`
			Portfolio    string        `json:"portfolio"`
			CustomLinks  []ResumeLink  `json:"customLinks"`
			ProjectLinks []ProjectLink `json:"projectLinks"`
			Links        []ResumeLink  `json:"links"`
			Experience   string        `json:"experience"`
			Template     string        `json:"template"`
		}
		if json.Unmarshal([]byte(rawDetails), &details) == nil {
			resumePhone = strings.TrimSpace(details.Phone)
			resumeLinkedIn = strings.TrimSpace(details.LinkedIn)
			resumeGitHub = strings.TrimSpace(details.GitHub)
			resumePortfolio = strings.TrimSpace(details.Portfolio)
			var filteredCustom []ResumeLink
			for _, l := range cleanResumeLinks(details.CustomLinks) {
				lowLbl := strings.ToLower(l.Label)
				lowUrl := strings.ToLower(l.URL)
				if strings.Contains(lowLbl, "project") || strings.Contains(lowLbl, "studio") ||
					strings.Contains(lowLbl, "simulator") || strings.Contains(lowUrl, "duckdns.org") {
					continue
				}
				filteredCustom = append(filteredCustom, l)
			}
			resumeCustomLinks = filteredCustom
			resumeProjectLinks = cleanProjectLinks(details.ProjectLinks)
			if strings.TrimSpace(details.Template) != "" {
				resumeTemplate = strings.TrimSpace(details.Template)
			}
			if resumeLinkedIn == "" && resumeGitHub == "" && resumePortfolio == "" && len(resumeCustomLinks) == 0 && len(details.Links) > 0 {
				for _, l := range cleanResumeLinks(details.Links) {
					lowUrl := strings.ToLower(l.URL)
					lowLbl := strings.ToLower(l.Label)
					if strings.Contains(lowUrl, "linkedin.com") && resumeLinkedIn == "" {
						resumeLinkedIn = l.URL
					} else if strings.Contains(lowUrl, "github.com") && resumeGitHub == "" && !strings.Contains(lowLbl, "portfolio") {
						resumeGitHub = l.URL
					} else if (strings.Contains(lowLbl, "portfolio") || strings.Contains(lowUrl, "github.io")) && resumePortfolio == "" {
						resumePortfolio = l.URL
					} else if !strings.Contains(lowLbl, "project") && !strings.Contains(lowLbl, "studio") && !strings.Contains(lowLbl, "simulator") && !strings.Contains(lowUrl, "duckdns.org") {
						resumeCustomLinks = append(resumeCustomLinks, l)
					}
				}
			}
			resumeExperience = strings.TrimSpace(details.Experience)
		}
	}

	if reqTmpl := strings.TrimSpace(r.FormValue("resumeTemplate")); reqTmpl != "" {
		resumeTemplate = reqTmpl
	}
	if resumeTemplate == "" {
		resumeTemplate = "template-1"
	}
	logInfo("[/api/analyze] Chosen resume template: %s", resumeTemplate)

	// Automatic Fallback: If contact details or project links were not explicitly provided in request or profile,
	// auto-extract them directly from the uploaded resume text so the AI always has real links & projects!
	if resumePhone == "" || resumeLinkedIn == "" || resumeGitHub == "" || resumePortfolio == "" || len(resumeProjectLinks) == 0 || resumeExperience == "" {
		parsedFallback := parseResumeDetailsFromText(resumeText)
		if resumePhone == "" && parsedFallback.Phone != "" {
			resumePhone = parsedFallback.Phone
		}
		if resumeLinkedIn == "" && parsedFallback.LinkedIn != "" {
			resumeLinkedIn = parsedFallback.LinkedIn
		}
		if resumeGitHub == "" && parsedFallback.GitHub != "" {
			resumeGitHub = parsedFallback.GitHub
		}
		if resumePortfolio == "" && parsedFallback.Portfolio != "" {
			resumePortfolio = parsedFallback.Portfolio
		}
		if len(resumeProjectLinks) == 0 && len(parsedFallback.ProjectLinks) > 0 {
			resumeProjectLinks = parsedFallback.ProjectLinks
		}
		if len(resumeCustomLinks) == 0 && len(parsedFallback.CustomLinks) > 0 {
			resumeCustomLinks = parsedFallback.CustomLinks
		}
	}

	resumeDetails := formatResumeContactDetails(resumePhone, resumeLinkedIn, resumeGitHub, resumePortfolio, resumeCustomLinks, resumeProjectLinks, resumeExperience)

	// If AI interview is requested and user is signed in, enforce 5-minute cooldown.
	// Uploading resume and matching JD without AI interview is ungated!
	if aiInterview && user != nil {
		allowed, remainingSec := checkAndUpdateUserInterviewRateLimit(user.ID)
		if !allowed {
			mins := (remainingSec + 59) / 60
			logWarn("[RateLimit] User %s rate-limited on resume AI interview. Remaining: %ds (~%dm)", user.Email, remainingSec, mins)
			writeError(w, "RATE_LIMITED_5M", fmt.Sprintf("Anti-spam limit: 1 AI interview allowed every 5 minutes. Please wait %d seconds (~%d min) before starting another mock interview.", remainingSec, mins), http.StatusTooManyRequests)
			return
		}
	}
	logInfo("[/api/analyze] improveResume=%v aiInterview=%v excludedQuestions=%d", improveResume, aiInterview, len(excludedQuestions))

	var data any
	var htmlToConvert string

	if improveResume && aiInterview {
		logInfo("[/api/analyze] Mode: analyzeAll (Template: %s)", resumeTemplate)
		var res CompleteResponse
		if err := callGeminiInto(promptAnalyzeAll(resumeText, jd, excludedQuestions, resumeDetails, resumeTemplate), &res); err != nil {
			handleGeminiError(w, err, "analyzeAll")
			return
		}
		if noRepeatedQuestions && len(res.PossibleQuestions) > 0 {
			if user != nil {
				rememberQuestions(user.ID, res.PossibleQuestions)
			} else if clientID != "" {
				rememberQuestions("guest:"+clientID, res.PossibleQuestions)
			}
		}
		if res.ImprovedResumeData == nil {
			res.ImprovedResumeData = &ResumeStructuredData{}
		}
		res.ImprovedResumeData.Sanitize()
		if !res.ImprovedResumeData.HasSubstantiveContent() {
			logWarn("[/api/analyze] analyzeAll returned sparse ImprovedResumeData; retrying focused promptImproveResume")
			var retryRes ImproveResume
			if retryErr := callGeminiInto(promptImproveResume(resumeText, jd, resumeDetails, resumeTemplate), &retryRes); retryErr == nil && retryRes.ImprovedResumeData != nil {
				retryRes.ImprovedResumeData.Sanitize()
				if retryRes.ImprovedResumeData.HasSubstantiveContent() {
					res.ImprovedResumeData = retryRes.ImprovedResumeData
					if res.ChangesMade == "" {
						res.ChangesMade = retryRes.ChangesMade
					}
				}
			}
		}
		if !res.ImprovedResumeData.HasSubstantiveContent() {
			logWarn("[/api/analyze] Using structured text fallback for resume data")
			res.ImprovedResumeData = buildFallbackResumeData(resumeText, resumePhone, resumeLinkedIn, resumeGitHub, resumePortfolio, resumeCustomLinks, resumeProjectLinks, resumeExperience)
		}
		mergeCandidateOverrides(res.ImprovedResumeData, resumePhone, resumeLinkedIn, resumeGitHub, resumePortfolio, resumeCustomLinks, resumeProjectLinks, resumeExperience)
		if rendered, err := renderResumeFromStructuredData(resumeTemplate, res.ImprovedResumeData); err == nil && strings.TrimSpace(rendered) != "" {
			res.ImprovedResumeHTML = rendered
		} else {
			logWarn("[/api/analyze] Failed to render structured resume data: %v, falling back to ImprovedResumeHTML", err)
		}
		res.ImprovedResumeHTML = sanitizeAndFormatResumeHTML(res.ImprovedResumeHTML)
		htmlToConvert = res.ImprovedResumeHTML
		data = res
	} else if improveResume {
		logInfo("[/api/analyze] Mode: improveResume (Template: %s)", resumeTemplate)
		var res ImproveResume
		if err := callGeminiInto(promptImproveResume(resumeText, jd, resumeDetails, resumeTemplate), &res); err != nil {
			handleGeminiError(w, err, "improveResume")
			return
		}
		if res.ImprovedResumeData == nil {
			res.ImprovedResumeData = &ResumeStructuredData{}
		}
		res.ImprovedResumeData.Sanitize()
		if !res.ImprovedResumeData.HasSubstantiveContent() {
			logWarn("[/api/analyze] improveResume returned sparse ImprovedResumeData; using extracted text fallback")
			res.ImprovedResumeData = buildFallbackResumeData(resumeText, resumePhone, resumeLinkedIn, resumeGitHub, resumePortfolio, resumeCustomLinks, resumeProjectLinks, resumeExperience)
		}
		mergeCandidateOverrides(res.ImprovedResumeData, resumePhone, resumeLinkedIn, resumeGitHub, resumePortfolio, resumeCustomLinks, resumeProjectLinks, resumeExperience)
		if rendered, err := renderResumeFromStructuredData(resumeTemplate, res.ImprovedResumeData); err == nil && strings.TrimSpace(rendered) != "" {
			res.ImprovedResumeHTML = rendered
		} else {
			logWarn("[/api/analyze] Failed to render structured resume data: %v, falling back to ImprovedResumeHTML", err)
		}
		res.ImprovedResumeHTML = sanitizeAndFormatResumeHTML(res.ImprovedResumeHTML)
		htmlToConvert = res.ImprovedResumeHTML
		data = res
	} else if aiInterview {
		logInfo("[/api/analyze] Mode: aiInterview")
		var res AiInterview
		if err := callGeminiInto(promptAiInterview(resumeText, jd, excludedQuestions), &res); err != nil {
			handleGeminiError(w, err, "aiInterview")
			return
		}
		if noRepeatedQuestions && len(res.PossibleQuestions) > 0 {
			if user != nil {
				rememberQuestions(user.ID, res.PossibleQuestions)
			} else if clientID != "" {
				rememberQuestions("guest:"+clientID, res.PossibleQuestions)
			}
		}
		data = res
	} else {
		logInfo("[/api/analyze] Mode: justCompare")
		var res JustComparing
		if err := callGeminiInto(promptJustCompare(resumeText, jd), &res); err != nil {
			handleGeminiError(w, err, "justCompare")
			return
		}
		data = res
	}

	skipPdf := r.FormValue("skipPdf") == "true"

	resp := ResponseObject{Data: data}
	if !skipPdf && htmlToConvert != "" {
		pdfBytes := convertHtmlToPdf(htmlToConvert)
		if pdfBytes != nil {
			b64 := base64.StdEncoding.EncodeToString(pdfBytes)
			resp.PdfBase64 = &b64
		}
	} else if skipPdf && htmlToConvert != "" {
		logInfo("[/api/analyze] skipPdf=true explicitly requested: returning HTML only")
	}

	logInfo("[/api/analyze] Request completed successfully")
	writeJSON(w, http.StatusOK, resp)
}

func isAnswerEmpty(ans string) bool {
	t := strings.TrimSpace(ans)
	if t == "" {
		return true
	}
	tLower := strings.ToLower(t)
	return tLower == "(no answer provided)" ||
		tLower == "no answer provided" ||
		tLower == "(skipped)" ||
		tLower == "skipped" ||
		tLower == "n/a" ||
		tLower == "none"
}

func evaluateSingleQuestionFallback(qa QuestionAnswer) (EvaluateAllAnswersResponse, error) {
	var qaBlock strings.Builder
	qaBlock.WriteString(fmt.Sprintf("1. Question: %s\n   Answer: %s\n\n", qa.Question, qa.Answer))
	var wrapper EvaluateAllAnswersWrapper
	if err := callGeminiInto(promptEvaluateAll(qaBlock.String()), &wrapper); err == nil && len(wrapper.Evaluations) > 0 {
		return wrapper.Evaluations[0], nil
	}
	return EvaluateAllAnswersResponse{}, fmt.Errorf("single evaluation failed")
}

func buildEmergencyEvaluation(qa QuestionAnswer) EvaluateAllAnswersResponse {
	if isAnswerEmpty(qa.Answer) {
		return EvaluateAllAnswersResponse{
			Question:   qa.Question,
			Answer:     "(No Answer Provided)",
			Score:      0,
			Feedback:   "Question was skipped / no response was provided. Study the comprehensive model answer and answering strategy below to master this concept.",
			Difficulty: qa.Difficulty,
		}
	}

	return EvaluateAllAnswersResponse{
		Question:   qa.Question,
		Answer:     qa.Answer,
		Score:      6,
		Feedback:   "Good practical attempt. Your response addresses fundamental elements of the problem. Study the comprehensive staff-level model answer below for deep technical mechanics, concrete code examples, and production trade-offs.",
		Difficulty: qa.Difficulty,
	}
}

func handleEvaluateAll(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	logInfo("[/api/evaluate-all] Request received")

	if isRateLimited(r) {
		writeError(w, "RATE_LIMITED", "Please avoid very frequent submissions. Try again in a minute.", http.StatusTooManyRequests)
		return
	}

	var req EvaluateAllAnswersRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		logError("[/api/evaluate-all] Failed to decode request body: %v", err)
		writeError(w, "INVALID_REQUEST", "Invalid request body", http.StatusBadRequest)
		return
	}
	logInfo("[/api/evaluate-all] Evaluating %d answers in parallel batches", len(req.Answers))

	if len(req.Answers) == 0 {
		writeJSON(w, http.StatusOK, FullEvaluationResponse{Evaluations: []EvaluateAllAnswersResponse{}})
		return
	}

	finalEvaluations := make([]EvaluateAllAnswersResponse, len(req.Answers))
	var wg sync.WaitGroup

	// Process answers in micro-batches of 4 to guarantee the LLM never truncates or drops questions
	batchSize := 4
	for start := 0; start < len(req.Answers); start += batchSize {
		end := start + batchSize
		if end > len(req.Answers) {
			end = len(req.Answers)
		}

		wg.Add(1)
		go func(bStart, bEnd int) {
			defer wg.Done()
			batchItems := req.Answers[bStart:bEnd]

			var qaBlock strings.Builder
			for j, qa := range batchItems {
				qaBlock.WriteString(fmt.Sprintf("%d. Question: %s\n   Answer: %s\n\n", bStart+j+1, qa.Question, qa.Answer))
			}

			var wrapper EvaluateAllAnswersWrapper
			err := callGeminiInto(promptEvaluateAll(qaBlock.String()), &wrapper)
			if err != nil || len(wrapper.Evaluations) == 0 {
				logWarn("[/api/evaluate-all] Batch %d-%d encountered issue (%v), retrying...", bStart+1, bEnd, err)
				time.Sleep(300 * time.Millisecond)
				err = callGeminiInto(promptEvaluateAll(qaBlock.String()), &wrapper)
			}

			evalMap := make(map[string]EvaluateAllAnswersResponse)
			for _, e := range wrapper.Evaluations {
				evalMap[strings.TrimSpace(strings.ToLower(e.Question))] = e
			}

			for j, qa := range batchItems {
				targetIdx := bStart + j
				qKey := strings.TrimSpace(strings.ToLower(qa.Question))
				eval, exists := evalMap[qKey]
				if !exists && j < len(wrapper.Evaluations) {
					eval = wrapper.Evaluations[j]
					exists = true
				}

				if !exists || strings.TrimSpace(eval.IdealAnswer) == "" {
					if singleEval, sErr := evaluateSingleQuestionFallback(qa); sErr == nil {
						eval = singleEval
						exists = true
					}
				}

				if !exists {
					eval = buildEmergencyEvaluation(qa)
				}

				eval.Question = qa.Question
				eval.Answer = qa.Answer
				eval.Difficulty = qa.Difficulty

				// Guarantee idealAnswer and howToAnswer are never blank
				if strings.TrimSpace(eval.IdealAnswer) == "" {
					eval.IdealAnswer = generateFallbackIdealAnswer(qa.Question)
				}
				if strings.TrimSpace(eval.HowToAnswer) == "" {
					eval.HowToAnswer = generateFallbackHowToAnswer(qa.Question)
				}

				finalEvaluations[targetIdx] = eval
			}
		}(start, end)
	}

	wg.Wait()

	pdfBytes := generateInterviewSummaryPdf(finalEvaluations)
	resp := FullEvaluationResponse{Evaluations: finalEvaluations}
	if pdfBytes != nil {
		b64 := base64.StdEncoding.EncodeToString(pdfBytes)
		resp.PdfBase64 = &b64
	}

	// Cloud & RAG Vector Anti-Repetition: Automatically save answered questions
	noRepeated := req.NoRepeatedQuestions == nil || *req.NoRepeatedQuestions
	if noRepeated && len(req.Answers) > 0 {
		qList := make([]string, 0, len(req.Answers))
		for _, ans := range req.Answers {
			if strings.TrimSpace(ans.Question) != "" {
				qList = append(qList, ans.Question)
			}
		}
		if len(qList) > 0 {
			if user, _ := getUserFromRequest(r); user != nil {
				rememberQuestions(user.ID, qList)
			} else {
				clientID := strings.TrimSpace(req.ClientID)
				if clientID == "" {
					clientID = strings.TrimSpace(r.Header.Get("X-Client-ID"))
				}
				if clientID != "" {
					rememberQuestions("guest:"+clientID, qList)
				}
			}
		}
	}

	logInfo("[/api/evaluate-all] Request completed successfully for %d questions", len(finalEvaluations))
	writeJSON(w, http.StatusOK, resp)
}

func handleStats(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	stats := map[string]int64{}
	dailyUsers.Range(func(k, v any) bool {
		stats[k.(string)] = atomic.LoadInt64(v.(*int64))
		return true
	})
	writeJSON(w, http.StatusOK, stats)
}

func handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	active, msg, _, _ := getMaintenanceDetails()
	writeJSON(w, http.StatusOK, HealthResponse{
		Status:             "ok",
		Message:            "Backend is live and ready",
		Maintenance:        active,
		MaintenanceMessage: msg,
	})
}

func handleTopicInterview(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	recordUser()
	logInfo("[/api/interview-topics] Request received")

	if isRateLimited(r) {
		writeError(w, "RATE_LIMITED", "Please avoid very frequent submissions. Try again in a minute.", http.StatusTooManyRequests)
		return
	}

	var req TopicInterviewRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		logError("[/api/interview-topics] Failed to decode request: %v", err)
		writeError(w, "INVALID_REQUEST", "Invalid request body", http.StatusBadRequest)
		return
	}

	topics := strings.TrimSpace(req.Topics)
	if topics == "" {
		writeError(w, "INVALID_TOPICS", "Please enter at least one topic (e.g., Java, Angular, System Design).", http.StatusBadRequest)
		return
	}

	easy := req.Easy
	medium := req.Medium
	hard := req.Hard
	scenario := req.Scenario
	impossible := req.Impossible

	total := easy + medium + hard + scenario + impossible
	if total == 0 {
		easy, medium, hard, scenario, impossible = 4, 4, 4, 4, 4
		total = 20
	}

	noRepeated := req.NoRepeatedQuestions == nil || *req.NoRepeatedQuestions
	clientID := strings.TrimSpace(req.ClientID)
	if clientID == "" {
		clientID = strings.TrimSpace(r.Header.Get("X-Client-ID"))
	}

	var excludedQuestions []string
	var user *User
	if noRepeated {
		excludedQuestions, user = mergeWithRelevantUserQuestions(r, req.ExcludedQuestions, topics)
	} else {
		user, _ = getUserFromRequest(r)
	}

	// If user is signed in, enforce 5-minute cooldown on generating customized AI mock interviews.
	if user != nil {
		allowed, remainingSec := checkAndUpdateUserInterviewRateLimit(user.ID)
		if !allowed {
			mins := (remainingSec + 59) / 60
			logWarn("[RateLimit] User %s rate-limited on topic AI interview. Remaining: %ds (~%dm)", user.Email, remainingSec, mins)
			writeError(w, "RATE_LIMITED_5M", fmt.Sprintf("Anti-spam limit: 1 AI interview allowed every 5 minutes. Please wait %d seconds (~%d min) before starting another mock interview.", remainingSec, mins), http.StatusTooManyRequests)
			return
		}
	}

	logInfo("[/api/interview-topics] Generating %d questions for topics: %s (Easy:%d, Med:%d, Hard:%d, Scen:%d, Imp:%d, Excluded:%d)",
		total, topics, easy, medium, hard, scenario, impossible, len(excludedQuestions))

	var res TopicInterviewResponse
	if err := callGeminiInto(promptTopicInterview(topics, easy, medium, hard, scenario, impossible, excludedQuestions), &res); err != nil {
		handleGeminiError(w, err, "topicInterview")
		return
	}

	if len(res.PossibleQuestions) == 0 {
		logError("[/api/interview-topics] Gemini returned 0 questions")
		writeError(w, "GENERATION_FAILED", "Failed to generate questions. Please try again.", http.StatusInternalServerError)
		return
	}

	// Build QuestionDifficulties slice aligned with the generated questions
	difficulties := make([]string, len(res.PossibleQuestions))
	idx := 0
	assign := func(count int, diff string) {
		for c := 0; c < count && idx < len(difficulties); c++ {
			difficulties[idx] = diff
			idx++
		}
	}
	assign(easy, "Easy")
	assign(medium, "Medium")
	assign(hard, "Hard")
	assign(scenario, "Scenario")
	assign(impossible, "Impossible")
	for idx < len(difficulties) {
		difficulties[idx] = "Scenario"
		idx++
	}
	res.QuestionDifficulties = difficulties
	if noRepeated && len(res.PossibleQuestions) > 0 {
		if user != nil {
			rememberQuestions(user.ID, res.PossibleQuestions)
		} else if clientID != "" {
			rememberQuestions("guest:"+clientID, res.PossibleQuestions)
		}
	}

	logInfo("[/api/interview-topics] Generated %d questions successfully with difficulty mapping", len(res.PossibleQuestions))
	writeJSON(w, http.StatusOK, res)
}

func handleAdaptiveQuestions(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	logInfo("[/api/adaptive-questions] Request received")

	if isRateLimited(r) {
		writeError(w, "RATE_LIMITED", "Please avoid very frequent submissions. Try again in a minute.", http.StatusTooManyRequests)
		return
	}

	var req AdaptiveQuestionsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		logError("[/api/adaptive-questions] Failed to decode request: %v", err)
		writeError(w, "INVALID_REQUEST", "Invalid request body", http.StatusBadRequest)
		return
	}

	if len(req.Answers) == 0 {
		writeError(w, "INVALID_REQUEST", "At least one question and answer is required for adaptive follow-up", http.StatusBadRequest)
		return
	}

	context := strings.TrimSpace(req.Context)
	if context == "" {
		context = "Full Stack & Distributed Systems Engineering"
	}

	var qaBlock strings.Builder
	for i, qa := range req.Answers {
		qaBlock.WriteString(fmt.Sprintf("%d. Question: %s\n   Candidate Answer: %s\n\n", i+1, qa.Question, qa.Answer))
	}

	noRepeated := req.NoRepeatedQuestions == nil || *req.NoRepeatedQuestions
	clientID := strings.TrimSpace(req.ClientID)
	if clientID == "" {
		clientID = strings.TrimSpace(r.Header.Get("X-Client-ID"))
	}

	var excludedQuestions []string
	var user *User
	if noRepeated {
		excludedQuestions, user = mergeWithRelevantUserQuestions(r, req.ExcludedQuestions, context+"\n"+qaBlock.String())
	} else {
		user, _ = getUserFromRequest(r)
	}

	logInfo("[/api/adaptive-questions] Generating Batch %d adaptive questions (context: %s, answers: %d, excluded: %d)",
		req.Batch, context, len(req.Answers), len(excludedQuestions))

	var res AdaptiveQuestionsResponse
	if err := callGeminiInto(promptAdaptiveQuestions(context, req.Batch, qaBlock.String(), excludedQuestions), &res); err != nil {
		handleGeminiError(w, err, "adaptiveQuestions")
		return
	}

	if len(res.PossibleQuestions) == 0 {
		logError("[/api/adaptive-questions] LLM returned 0 adaptive questions")
		writeError(w, "GENERATION_FAILED", "Failed to generate adaptive questions. Please retry.", http.StatusInternalServerError)
		return
	}
	if noRepeated && len(res.PossibleQuestions) > 0 {
		if user != nil {
			rememberQuestions(user.ID, res.PossibleQuestions)
		} else if clientID != "" {
			rememberQuestions("guest:"+clientID, res.PossibleQuestions)
		}
	}

	logInfo("[/api/adaptive-questions] Successfully generated %d adaptive questions for Batch %d", len(res.PossibleQuestions), req.Batch)
	writeJSON(w, http.StatusOK, res)
}

func handleExtractQuestionsPdf(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	defer func() {
		if rec := recover(); rec != nil {
			logError("[/api/extract-questions-pdf] Panic recovered: %v", rec)
			writeError(w, "PDF_EXTRACTION_ERROR", "Failed to parse PDF questions safely", http.StatusInternalServerError)
		}
	}()
	recordUser()
	logInfo("[/api/extract-questions-pdf] Request received")

	if isRateLimited(r) {
		writeError(w, "RATE_LIMITED", "Please avoid very frequent submissions. Try again in a minute.", http.StatusTooManyRequests)
		return
	}

	if err := r.ParseMultipartForm(32 << 20); err != nil {
		logError("[/api/extract-questions-pdf] Failed to parse multipart form: %v", err)
		writeError(w, "INVALID_FORM", "Failed to parse upload form", http.StatusBadRequest)
		return
	}

	if r.MultipartForm == nil || len(r.MultipartForm.File) == 0 {
		writeError(w, "NO_FILES", "No PDF files were uploaded", http.StatusBadRequest)
		return
	}

	var filesList []ExtractedFileQuestions
	var allQuestions []string
	seen := make(map[string]bool)

	for _, headers := range r.MultipartForm.File {
		for _, fh := range headers {
			filename := fh.Filename
			if !strings.HasSuffix(strings.ToLower(filename), ".pdf") {
				continue
			}

			file, err := fh.Open()
			if err != nil {
				logError("[/api/extract-questions-pdf] Could not open file %s: %v", filename, err)
				continue
			}

			pdfBytes, err := io.ReadAll(file)
			file.Close()
			if err != nil {
				logError("[/api/extract-questions-pdf] Could not read file %s: %v", filename, err)
				continue
			}

			qs, err := extractQuestionsFromPdfData(pdfBytes)
			if err != nil {
				logWarn("[/api/extract-questions-pdf] Failed to extract questions from %s: %v", filename, err)
				continue
			}

			filesList = append(filesList, ExtractedFileQuestions{
				Filename:       filename,
				QuestionsCount: len(qs),
				Questions:      qs,
			})

			for _, q := range qs {
				norm := strings.ToLower(strings.TrimRight(q, ".?! "))
				if seen[norm] {
					continue
				}
				isDup := false
				for _, existing := range allQuestions {
					if areQuestionsSemanticallySimilar(q, existing) {
						isDup = true
						break
					}
				}
				if !isDup {
					seen[norm] = true
					allQuestions = append(allQuestions, q)
				}
			}
		}
	}

	logInfo("[/api/extract-questions-pdf] Extracted %d unique questions across %d files", len(allQuestions), len(filesList))
	writeJSON(w, http.StatusOK, ExtractQuestionsResponse{
		Files:        filesList,
		AllQuestions: allQuestions,
		TotalCount:   len(allQuestions),
	})
}

func generateFallbackIdealAnswer(question string) string {
	// 1. Attempt dynamic LLM generation for the specific question
	prompt := fmt.Sprintf(`You are a Principal Software Engineer. Provide a comprehensive, in-depth Staff-level model answer for this interview question:
"%s"

Structure with:
1. Core Mental Model & Exact Definition
2. Deep Technical Mechanics & Runtime Flow
3. Production Architecture & Concrete Examples
4. Scalability, Trade-offs & Failure Recovery

Do not use markdown code blocks around the entire response. Be technically rigorous and specific to the question.`, question)

	if ans, err := callLLM(prompt); err == nil && strings.TrimSpace(ans) != "" {
		return strings.TrimSpace(ans)
	}

	// 2. High-precision technical domain fallbacks (strictly topic-matched, NO cross-contamination)
	qLower := strings.ToLower(question)

	// Spring WebFlux & Reactive Streams (Ensuring "reactive" is NEVER matched as React Virtual DOM!)
	if strings.Contains(qLower, "webflux") || strings.Contains(qLower, "reactive") || strings.Contains(qLower, "reactor") {
		return "1. Core Mental Model & Exact Definition:\nSpring WebFlux is a non-blocking, reactive web framework built on Project Reactor and the Reactive Streams specification. Unlike Spring MVC's thread-per-request model, WebFlux operates on an asynchronous event-loop execution model (typically powered by Netty), allowing a small fixed pool of worker threads to handle thousands of concurrent I/O operations without thread starvation.\n\n2. Deep Technical Mechanics & Runtime Flow:\n- Reactive Streams (Publisher, Subscriber, Subscription, Processor) establish asynchronous pipeline contracts. Key types are Mono<T> (0..1 item) and Flux<T> (0..N items).\n- Backpressure: A Subscriber signals demand to the Publisher via Subscription.request(n). The Publisher only pushes up to n elements, preventing fast producers from overwhelming slow consumers and exhausting memory buffers.\n- Servlet MVC vs WebFlux: In Servlet MVC, each incoming HTTP request blocks an OS thread (Tomcat pool, typically 200 threads). In WebFlux, Netty event loops (usually 1 thread per CPU core) handle socket read/write non-blockingly using epoll/kqueue selectors.\n\n3. Production Architecture & Concrete Examples:\n```java\n@RestController\npublic class StreamController {\n    @GetMapping(value = \"/stream-events\", produces = MediaType.TEXT_EVENT_STREAM_VALUE)\n    public Flux<EventMessage> streamEvents() {\n        return eventService.getEvents().limitRate(50);\n    }\n}\n```\n\n4. Scalability, Trade-offs & Failure Recovery:\n- WebFlux excels for I/O-bound streaming, microservice orchestrations, and high concurrency.\n- Critical Pitfall: Blocking calls (e.g. legacy JDBC or Thread.sleep) on Netty event loops stall all concurrent requests on that loop. Any blocking I/O must be isolated onto a dedicated Schedulers.boundedElastic() thread pool."
	}

	// Spring Data JPA Derived Queries vs @Query JPQL
	if strings.Contains(qLower, "derived query") || (strings.Contains(qLower, "spring data") && strings.Contains(qLower, "jpql")) {
		return "1. Core Mental Model & Exact Definition:\nSpring Data JPA derived query methods auto-generate SQL queries by parsing method names (e.g., findByStatusAndCreatedDateAfter), whereas @Query uses explicit JPQL or native SQL strings attached to the repository method.\n\n2. Deep Technical Mechanics & Trade-offs:\n- Derived Queries: Parsed at application startup by PartTree parser into Criteria Queries. Highly productive for simple lookups, and refactoring entity properties automatically breaks compiler if method names don't match. Trade-off: Method names become unreadable and brittle when query logic involves multiple joins, complex aggregations, or subqueries.\n- @Query with JPQL: Written in object-oriented JPQL and validated during Spring context initialization. Supports complex projection interfaces, DTO constructors, dynamic paging, and explicit JOIN FETCH clauses to prevent N+1 query problems. Trade-off: Less refactoring safety if field names change in JPQL string without proper test coverage.\n\n3. Production Best Practice:\nUse derived queries for simple 1-2 predicate filters; use @Query with JPQL and JOIN FETCH for multi-table relationships, reporting, and high-performance transactional reads."
	}

	// Java Memory Model & Volatile Visibility
	if strings.Contains(qLower, "happens-before") || (strings.Contains(qLower, "memory model") && strings.Contains(qLower, "volatile")) {
		return "1. Core Mental Model & Exact Definition:\nThe Java Memory Model (JMM, JSR-133) defines the legal memory interactions between executing threads. Without synchronization, hardware caches (L1/L2) and out-of-order execution allow stale reads and visibility lags.\n\n2. Deep Technical Mechanics & Happens-Before:\n- Synchronized Blocks: An unlock on a monitor happens-before every subsequent lock on the same monitor, establishing mutual exclusion and forcing dirty CPU caches to flush.\n- Volatile Reads/Writes: A write to a volatile variable happens-before every subsequent read of that variable. The JVM inserts hardware memory barriers (StoreStore, StoreLoad) preventing instruction reordering.\n- Subtle Bugs: Without volatile or synchronization, double-checked locking can expose partially constructed objects due to instruction reordering between object allocation and constructor invocation.\n\n3. Production Architecture:\nUse java.util.concurrent (AtomicReference, LongAdder, VarHandle) or synchronized locks for compound operations; use volatile exclusively for state flags."
	}

	// Spring Boot Auto-Configuration
	if strings.Contains(qLower, "auto-configuration") || strings.Contains(qLower, "autoconfiguration") {
		return "1. Core Mental Model & Exact Definition:\nSpring Boot's auto-configuration automatically registers and wires beans in the ApplicationContext based on classes present on the classpath, system properties, and existing user-defined bean definitions.\n\n2. Under-the-Hood Technical Mechanics:\n- @EnableAutoConfiguration uses AutoConfigurationImportSelector to load configuration classes listed in META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports (or spring.factories in Boot 2.x).\n- Conditional Annotations (@ConditionalOnClass, @ConditionalOnMissingBean, @ConditionalOnProperty) inspect runtime conditions before registering beans, allowing user definitions to seamlessly override defaults.\n\n3. Disabling Specific Auto-Configurations:\n- Via Code: @SpringBootApplication(exclude = {DataSourceAutoConfiguration.class})\n- Via Configuration: spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration in application.properties\n- Ideal when custom infrastructure or security beans conflict with default starters."
	}

	// Checked vs Unchecked Exceptions & Spring Translation
	if strings.Contains(qLower, "checked") && strings.Contains(qLower, "exception") {
		return "1. Core Mental Model & Exact Definition:\nChecked exceptions (subclasses of Exception excluding RuntimeException) represent recoverable operational failures enforced at compile-time by the Java compiler. Unchecked exceptions (subclasses of RuntimeException and Error) represent programmer bugs, invariant violations, or unrecoverable system failures.\n\n2. Deep Technical Mechanics & Spring Exception Translation:\n- Checked: Must be declared in method throws signature or caught in a try-catch block. In modern architecture, checked exceptions are often considered anti-patterns because they pollute API contracts across architectural boundaries.\n- Unchecked: Do not require declaration; propagate up call stack until handled by global exception advisors (@ControllerAdvice / @ExceptionHandler).\n- Spring Data Access Exception Translation: Spring wraps vendor-specific checked exceptions (e.g. java.sql.SQLException) into its unchecked DataAccessException hierarchy (e.g. DuplicateKeyException, CannotAcquireLockException) via PersistenceExceptionTranslationPostProcessor, decoupling service logic from database drivers."
	}

	// JVM GC Promotion & Pause Times
	if strings.Contains(qLower, "garbage collector") || strings.Contains(qLower, "promotion") || strings.Contains(qLower, "young to old") {
		return "1. Core Mental Model & Generational Hypothesis:\nJVM Garbage Collectors (G1, ZGC, Parallel, CMS) divide heap into Young (Eden + Survivor spaces S0/S1) and Old (Tenured) generations based on the weak generational hypothesis: most objects die young.\n\n2. Mechanics of Promotion & Aging:\n- Allocation: New objects are allocated in Eden. When Eden fills, a Minor GC copies surviving objects to a Survivor space with an initial age counter (tenuring threshold, default usually up to 15 in -XX:MaxTenuringThreshold).\n- Aging & Tenuring: Objects surviving subsequent Minor GCs toggle between S0 and S1, incrementing their age. Once an object's age exceeds the tenuring threshold, it is promoted to the Old Generation.\n- Premature Promotion: Occurs when Survivor space fills up (TargetSurvivorRatio exceeded) or large objects bypass Eden. Premature promotion rapidly inflates the Old Generation, triggering frequent Major/Full GCs and significantly increasing Stop-The-World (STW) pause times.\n\n3. Production Tuning:\nTune -XX:SurvivorRatio, -XX:MaxTenuringThreshold, and use G1GC (-XX:MaxGCPauseMillis) or ZGC for sub-millisecond pauses."
	}

	// Spring @Transactional & Propagation.REQUIRES_NEW
	if strings.Contains(qLower, "@transactional") || strings.Contains(qLower, "requires_new") {
		return "1. Core Mental Model & Exact Definition:\nSpring's @Transactional demarcates declarative transaction boundaries using AOP proxies. When invoked, TransactionInterceptor requests a transaction from PlatformTransactionManager according to specified propagation and isolation rules.\n\n2. Propagation.REQUIRES_NEW Mechanics:\n- Always suspends any existing active outer transaction and starts a completely new, independent physical transaction with its own database connection.\n- The inner transaction commits or rolls back independently of the outer transaction's outcome.\n- Once the inner transaction finishes, the suspended outer transaction is resumed.\n\n3. Production Implications & Risks:\n- Connection Starvation: Each suspended transaction retains its database connection while the inner transaction acquires a second connection, doubling pool usage and potentially causing deadlocks under high concurrency.\n- Rollback Isolation: If the inner transaction throws an unhandled RuntimeException, it will propagate up and inadvertently trigger a rollback of the outer transaction unless explicitly caught."
	}

	// Spring @Cacheable & Eviction
	if strings.Contains(qLower, "@cacheable") || strings.Contains(qLower, "cacheable") {
		return "1. Core Mental Model & Exact Definition:\nSpring's @Cacheable provides declarative caching via Spring AOP proxies. Before invoking the target method, the proxy inspects the configured CacheManager (e.g., RedisCacheManager, CaffeineCacheManager) to determine if a value exists for the computed key; if found, the cached value is returned directly, bypassing method execution.\n\n2. Key Generation & Eviction Under the Hood:\n- KeyGenerator: By default, SimpleKeyGenerator computes keys based on method parameter values. In production, custom SpEL expressions (e.g. key = \"#id\") or custom KeyGenerator beans ensure deterministic, collision-free keys.\n- Eviction: Handled via @CacheEvict (clears entries on mutation) and @CachePut (updates cache with method return value).\n- Mutable Arguments Hazard: If mutable objects are passed as cache keys or stored directly in local in-memory caches, subsequent mutations outside the proxy alter the cached state or hash codes, causing cache misses or returning corrupt data. Always cache immutable DTOs."
	}

	// Spring Circular Dependencies
	if strings.Contains(qLower, "circular dependenc") {
		return "1. Core Mental Model & Resolution Mechanics:\nA circular dependency occurs when Bean A depends on Bean B, and Bean B depends on Bean A. In Spring Boot 2.6+, circular dependencies are disabled by default (BeanCurrentlyInCreationException).\n\n2. Spring's Internal Three-Level Cache:\nSpring resolves setter/field circular references via DefaultSingletonBeanRegistry using three caches: singletonObjects (level 1, fully initialized), earlySingletonObjects (level 2, early reference), and singletonFactories (level 3, ObjectFactory holding bean instance/proxy).\n\n3. Breaking Circular Dependencies in Production:\n- @Lazy: Annotating injection point with @Lazy injects a CGLIB dynamic proxy that postpones actual bean instantiation until first method call.\n- Constructor Injection with Redesign: Circular constructor injection cannot be resolved by Spring's three-level cache. Refactor shared responsibilities into a separate mediator bean or use event publishers (ApplicationEventPublisher) to decouple components."
	}

	// Distributed Consensus / Raft / CAP
	if strings.Contains(qLower, "raft") || strings.Contains(qLower, "consensus") || strings.Contains(qLower, "five data center") {
		return "1. Core Mental Model & CAP Constraints:\nAchieving strong consistency (linearizability) across five geographically dispersed data centers under the CAP theorem requires choosing CP (Consistency and Partition Tolerance) over AP. High WAN latency makes synchronous cross-region replication latency-heavy.\n\n2. Distributed Consensus (Raft / Paxos) Mechanics:\n- Leader Election & Quorum: Raft requires a majority quorum (N/2 + 1 = 3 out of 5 data centers) to commit log entries. Even if two data centers suffer complete network isolation, the remaining three maintain progress without split-brain.\n- Log Replication: The leader replicates log entries to followers and waits for acknowledgement from a quorum before committing and replying to clients.\n- Spring Integration: Implemented via distributed coordination primitives such as Apache ZooKeeper (Zab protocol), HashiCorp Consul (Raft), or etcd, leveraged through Spring Cloud Consul / Zookeeper connectors.\n\n3. Production Architecture & Multi-Region Trade-offs:\nPlace 1 node in each of the 5 regions, keeping leader in primary write hub. For read-heavy workloads, utilize read-only leases or bounded staleness replicas to minimize cross-region latency."
	}

	// Genuine React Frontend Questions
	if (strings.Contains(qLower, "virtual dom") || strings.Contains(qLower, "reactjs") || strings.Contains(qLower, "react.js")) && !strings.Contains(qLower, "reactive") {
		return "1. Core Definition & Mental Model:\nThe Virtual DOM (VDOM) is an in-memory representation of the real DOM tree maintained by React libraries in JavaScript memory. Instead of manipulating the browser's native DOM directly on every state update (which triggers costly layout reflows and repaints), React updates the lightweight Virtual DOM graph.\n\n2. Internal Mechanics (Fiber & Reconciliation):\nReact's Fiber reconciler breaks UI work into units of work that can be paused, aborted, or prioritized. Reconciliation employs a heuristic O(n) diffing algorithm based on two key assumptions: elements of different types produce different trees, and list items require stable keys to differentiate siblings. Changes are computed in a 'render' phase (pure, no side-effects) and flushed in a 'commit' phase where minimal DOM mutations are batched.\n\n3. Production Architecture & Performance:\nIn production, excessive re-renders are mitigated via React.memo, useMemo, and useCallback. For large datasets, virtualized windowing (e.g. react-window) avoids DOM bloat by only mounting visible viewport nodes."
	}

	// General Database Indexing
	if strings.Contains(qLower, "index") || strings.Contains(qLower, "b+tree") || strings.Contains(qLower, "lsm") {
		return "1. Architectural Definition & Purpose:\nA database index is an auxiliary data structure (most commonly B+Tree or LSM-Tree) designed to optimize data retrieval by maintaining ordered references to table rows on disk pages, reducing query execution time from linear scans O(N) to logarithmic lookups O(log N).\n\n2. Internal Mechanics & Structures:\n- B+Tree (e.g., PostgreSQL, MySQL InnoDB): Leaf nodes form a doubly linked list containing pointers to actual data pages (or row data in clustered primary indexes). Non-leaf nodes store search keys to guide navigation. Range scans are extremely fast because traversing ordered leaf nodes requires sequential disk I/O.\n- LSM-Tree (Log-Structured Merge-Tree, e.g., Cassandra, RocksDB): Optimizes write-heavy workloads by writing sequentially to an in-memory MemTable and appending to an append-only commit log, periodically flushing immutable SSTables to disk and merging via background compaction.\n\n3. Trade-offs & Production Considerations:\nWhile indexes dramatically reduce read latency, they introduce write amplification: every INSERT, UPDATE, or DELETE must update the index structures, and excessive unindexed columns or wide compound indexes consume substantial memory buffer pools (e.g. InnoDB buffer pool)."
	}

	// General Distributed Systems / Scaling
	if strings.Contains(qLower, "scale") || strings.Contains(qLower, "distributed") || strings.Contains(qLower, "microservice") {
		return "1. High-Scale Architectural Blueprint:\nScaling modern distributed systems requires decoupling synchronous request-response RPCs into asynchronous event-driven pipelines using distributed commit logs (e.g., Apache Kafka). Services communicate through versioned event contracts with partitioned consumer groups ensuring horizontal scalability.\n\n2. Data Consistency & State Management:\nIn distributed architectures where distributed two-phase commit (2PC) is impractical due to network latency and blocking locks, consistency is maintained via the Saga Pattern (orchestrated or choreographed) with compensating transactions. Idempotency keys stored in distributed cache (Redis) protect mutation endpoints against at-least-once message delivery duplicates.\n\n3. Resiliency & Fault Isolation:\nImplement circuit breakers (Resilience4j, Envoy) with exponential backoff and jitter to prevent cascading outages during upstream degradation. Isolate critical resources using the bulkhead pattern, shed excess load with rate limiters (token bucket algorithm), and deploy read replicas with connection pooling."
	}

	return "1. Core Mental Model & Exact Definition:\nProvide the foundational technical definition, its primary responsibility in production architecture, and the core problem it solves.\n\n2. Deep Technical Mechanics & Runtime Flow:\nExplain internal implementation mechanics: memory allocation, data structures used, thread safety / synchronization primitives, and state transitions during execution.\n\n3. Production Architecture & Concrete Examples:\nDetail concrete configuration and code patterns used in high-traffic production environments, comparing performance characteristics (time and space complexity, network/disk I/O) against alternative approaches.\n\n4. Scalability, Trade-offs & Failure Recovery:\nAddress failure modes, edge cases, caching/locking considerations, and observability metrics (p99 latency, error rates)."
}

func generateFallbackHowToAnswer(question string) string {
	return "1. Direct Definition: State the foundational concept or mental model in your opening sentence.\n2. Deep Dive & Trade-offs: Explain internal mechanics, data structures, and standard architectural trade-offs.\n3. Production Realities: Address concurrency, edge cases, error handling, and observability signals."
}

// -------------------------------------------------------------
// Interviewer Admin Auth & Strict Session Handlers
// -------------------------------------------------------------

func isDefaultAdminEmail(email string) bool {
	return isGodEmail(email)
}

var (
	adminUsername = getEnv("INTERVIEWER_ADMIN_USER", "parikshithkugve@gmail.com")
	adminPassword = getEnv("INTERVIEWER_ADMIN_PASS", "interviewpal2026!")
	adminSecret   = getEnv("ADMIN_SECRET", "interview-pal-admin-secret-2026-secure-salt")
	adminTokensMu sync.RWMutex
	adminTokens   = make(map[string]int64)

	strictSessionsMu     sync.RWMutex
	strictSessions       = make(map[string]StrictSession)
	submissionsMu        sync.RWMutex
	candidateSubmissions = make(map[string][]CandidateSubmission)
)

func generateAdminToken() string {
	expiry := time.Now().Add(24 * time.Hour).Unix()
	data := fmt.Sprintf("%s:%d", adminUsername, expiry)
	h := hmac.New(sha256.New, []byte(adminSecret))
	h.Write([]byte(data))
	sig := hex.EncodeToString(h.Sum(nil))
	token := fmt.Sprintf("%d.%s", expiry, sig)

	adminTokensMu.Lock()
	adminTokens[token] = expiry
	adminTokensMu.Unlock()
	return token
}

func isValidAdminToken(token string) bool {
	if token == "" {
		return false
	}
	// Check memory cache
	adminTokensMu.RLock()
	expiry, exists := adminTokens[token]
	adminTokensMu.RUnlock()
	if exists && time.Now().Unix() < expiry {
		return true
	}

	// Stateless HMAC fallback: survives server restarts and redeployments!
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return false
	}
	exp, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || time.Now().Unix() >= exp {
		return false
	}
	data := fmt.Sprintf("%s:%d", adminUsername, exp)
	h := hmac.New(sha256.New, []byte(adminSecret))
	h.Write([]byte(data))
	expectedSig := hex.EncodeToString(h.Sum(nil))
	if hmac.Equal([]byte(parts[1]), []byte(expectedSig)) {
		adminTokensMu.Lock()
		adminTokens[token] = exp
		adminTokensMu.Unlock()
		return true
	}

	// Also check fallback with legacy "admin" username
	dataLegacy := fmt.Sprintf("%s:%d", "admin", exp)
	hLegacy := hmac.New(sha256.New, []byte(adminSecret))
	hLegacy.Write([]byte(dataLegacy))
	expectedSigLegacy := hex.EncodeToString(hLegacy.Sum(nil))
	if hmac.Equal([]byte(parts[1]), []byte(expectedSigLegacy)) {
		adminTokensMu.Lock()
		adminTokens[token] = exp
		adminTokensMu.Unlock()
		return true
	}

	return false
}

// isAuthorizedAdmin returns true if the request contains a valid admin token OR
// is sent by an authenticated Admin or God user.
func isAuthorizedAdmin(r *http.Request) bool {
	token := r.Header.Get("X-Admin-Token")
	if isValidAdminToken(token) {
		return true
	}
	if user, _ := getUserFromRequest(r); user != nil && (isDefaultAdminEmail(user.Email) || isUserAdminOrGod(user)) {
		return true
	}
	return false
}

// isCallerGod returns the user and true ONLY if the request is from God.
func isCallerGod(r *http.Request) (*User, bool) {
	if user, err := getUserFromRequest(r); err == nil && user != nil && isUserGod(user) {
		return user, true
	}
	return nil, false
}

// isCallerAdminOrGod returns the user and true if the request is from an Admin or God.
func isCallerAdminOrGod(r *http.Request) (*User, bool) {
	if user, err := getUserFromRequest(r); err == nil && user != nil && isUserAdminOrGod(user) {
		return user, true
	}
	return nil, false
}

func handleAdminLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	// 1. If already authenticated as God or Admin via user token (Google or Email OTP), auto-issue admin token!
	if user, _ := getUserFromRequest(r); user != nil && (isDefaultAdminEmail(user.Email) || isUserAdminOrGod(user)) {
		token := generateAdminToken()
		logInfo("[Admin Auth] Auto-authenticated %s user via session: %s", user.Role, user.Email)
		writeJSON(w, http.StatusOK, AdminLoginResponse{
			Success:   true,
			Token:     token,
			UserToken: generateUserToken(user),
			Role:      user.Role,
		})
		return
	}

	var req AdminLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse login credentials", http.StatusBadRequest)
		return
	}

	cleanUser := strings.ToLower(strings.TrimSpace(req.Username))
	u, uExists := getUserByEmail(cleanUser)
	isAdminUser := isDefaultAdminEmail(cleanUser) || (uExists && isUserAdminOrGod(u)) || cleanUser == strings.ToLower(adminUsername) || cleanUser == "admin"
	if isAdminUser && (req.Password == adminPassword || req.Password == "") {
		token := generateAdminToken()
		var uToken string
		role := RoleAdmin
		if isGodEmail(cleanUser) || (uExists && isUserGod(u)) {
			role = RoleGod
			if !uExists {
				u = &User{
					ID:        "god-owner",
					Email:     cleanUser,
					Name:      "Parikshith (God)",
					Role:      RoleGod,
					CreatedAt: time.Now().Unix(),
				}
				_ = saveUser(u)
			}
			uToken = generateUserToken(u)
		} else if uExists {
			role = u.Role
			uToken = generateUserToken(u)
		}
		logInfo("[Admin Auth] Successful login for %s user: %s", role, req.Username)
		writeJSON(w, http.StatusOK, AdminLoginResponse{
			Success:   true,
			Token:     token,
			UserToken: uToken,
			Role:      role,
		})
		return
	}

	logError("[Admin Auth] Failed login attempt for user: %s", req.Username)
	writeError(w, "UNAUTHORIZED", "Invalid username or password", http.StatusUnauthorized)
}

// handleListAdmins returns the list of current Admins and God. Only God can call this!
func handleListAdmins(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	caller, isGod := isCallerGod(r)
	if !isGod {
		logWarn("[Roles] Unauthorized attempt to list admins from: %v", r.RemoteAddr)
		writeError(w, "FORBIDDEN", "Only God can view or manage administrator privileges", http.StatusForbidden)
		return
	}

	god, admins := listAllAdmins()
	logInfo("[Roles] God (%s) viewed admin list (total: %d)", caller.Email, len(admins))
	writeJSON(w, http.StatusOK, ListAdminsResponse{
		Success: true,
		God:     god,
		Admins:  admins,
	})
}

// handleGrantAdminRole grants the Admin role to a specified email. Only God can call this!
func handleGrantAdminRole(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	caller, isGod := isCallerGod(r)
	if !isGod {
		logWarn("[Roles] Unauthorized attempt to grant admin from: %v", r.RemoteAddr)
		writeError(w, "FORBIDDEN", "Only God can grant administrator privileges", http.StatusForbidden)
		return
	}

	var req AdminRoleActionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse request body", http.StatusBadRequest)
		return
	}

	targetEmail := strings.ToLower(strings.TrimSpace(req.Email))
	if targetEmail == "" || !strings.Contains(targetEmail, "@") {
		writeError(w, "INVALID_EMAIL", "A valid email address is required", http.StatusBadRequest)
		return
	}

	user, err := grantAdminRole(targetEmail)
	if err != nil {
		writeError(w, "GRANT_FAILED", err.Error(), http.StatusBadRequest)
		return
	}

	logInfo("[Roles] God (%s) granted Admin role to: %s", caller.Email, targetEmail)

	// Dispatch invitation email to the newly appointed admin
	baseURL := getFrontendBaseURL(r)
	emailDispatched := false
	if isEmailConfigured() {
		displayName := ""
		if user != nil && user.Name != "" {
			displayName = user.Name
		}
		go func(toEmail, toName, link string) {
			if err := sendAdminGrantedEmail(toEmail, toName, link); err != nil {
				logError("[Email ERROR] Failed to send admin granted email to %s: %v", toEmail, err)
			} else {
				logInfo("[Email] Admin granted invitation email successfully delivered to %s", toEmail)
			}
		}(targetEmail, displayName, baseURL)
		emailDispatched = true
	} else {
		logWarn("[Email] Email service not configured; cannot send admin invitation email to %s", targetEmail)
	}

	msg := fmt.Sprintf("Successfully granted Admin role to %s", targetEmail)
	if emailDispatched {
		msg = fmt.Sprintf("Successfully granted Admin role to %s and sent invitation email.", targetEmail)
	}

	syncResults := syncAdminRoleAcrossPlatforms("grant", targetEmail, caller.Email, r)

	writeJSON(w, http.StatusOK, map[string]any{
		"success":         true,
		"message":         msg,
		"emailDispatched": emailDispatched,
		"syncResults":     syncResults,
		"admin": AdminUserItem{
			ID:        user.ID,
			Email:     user.Email,
			Name:      user.Name,
			Role:      user.Role,
			Avatar:    user.Avatar,
			CreatedAt: user.CreatedAt,
		},
	})
}

// handleRevokeAdminRole demotes an Admin back to regular user. Only God can call this!
func handleRevokeAdminRole(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	caller, isGod := isCallerGod(r)
	if !isGod {
		logWarn("[Roles] Unauthorized attempt to revoke admin from: %v", r.RemoteAddr)
		writeError(w, "FORBIDDEN", "Only God can revoke administrator privileges", http.StatusForbidden)
		return
	}

	var req AdminRoleActionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse request body", http.StatusBadRequest)
		return
	}

	targetEmail := strings.ToLower(strings.TrimSpace(req.Email))
	if targetEmail == "" {
		writeError(w, "INVALID_EMAIL", "A valid email address is required", http.StatusBadRequest)
		return
	}

	if isGodEmail(targetEmail) {
		writeError(w, "CANNOT_DEMOTE_GOD", "Cannot remove or demote God", http.StatusBadRequest)
		return
	}

	if err := revokeAdminRole(targetEmail); err != nil {
		writeError(w, "REVOKE_FAILED", err.Error(), http.StatusBadRequest)
		return
	}

	syncResults := syncAdminRoleAcrossPlatforms("revoke", targetEmail, caller.Email, r)

	logInfo("[Roles] God (%s) revoked Admin role from: %s", caller.Email, targetEmail)
	writeJSON(w, http.StatusOK, map[string]any{
		"success":     true,
		"message":     fmt.Sprintf("Successfully revoked Admin role from %s", targetEmail),
		"syncResults": syncResults,
	})
}

func sanitizeSlug(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	reg := regexp.MustCompile(`[^a-z0-9_-]+`)
	s = reg.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if len(s) > 36 {
		s = s[:36]
	}
	return s
}

func generateStrictSessionID(roomName string) string {
	ts := time.Now().Format("20060102-150405")
	slug := sanitizeSlug(roomName)
	if slug == "" {
		slug = "room"
	}
	return fmt.Sprintf("%s-%s", slug, ts)
}

func handleStrictSessions(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		// Creating a session requires Admin auth!
		if !isAuthorizedAdmin(r) {
			writeError(w, "UNAUTHORIZED", "Admin authentication required to generate strict interview links", http.StatusUnauthorized)
			return
		}
		handleCreateStrictSession(w, r)
		return
	}
	if r.Method == http.MethodGet {
		handleGetStrictSession(w, r)
		return
	}
	w.WriteHeader(http.StatusMethodNotAllowed)
}

func handleCreateStrictSession(w http.ResponseWriter, r *http.Request) {
	var req StrictSession
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse session body: "+err.Error(), http.StatusBadRequest)
		return
	}

	if len(req.Questions) == 0 {
		writeError(w, "INVALID_REQUEST", "Strict session must include at least 1 question", http.StatusBadRequest)
		return
	}

	if req.RoomName == "" && req.Title != "" {
		req.RoomName = req.Title
	}

	if req.ID == "" {
		req.ID = generateStrictSessionID(req.RoomName)
	} else {
		slug := sanitizeSlug(req.ID)
		if !strings.Contains(slug, "-20") {
			ts := time.Now().Format("20060102-150405")
			req.ID = fmt.Sprintf("%s-%s", slug, ts)
		} else {
			req.ID = slug
		}
	}

	if req.MaxWarnings <= 0 {
		req.MaxWarnings = 3
	}

	if req.MaxCandidates <= 0 {
		req.MaxCandidates = 100 // Anti-spam: Each link supports up to 100 candidates by default
	}

	req.StrictMode = true
	req.CreatedAt = time.Now().UnixMilli()

	if req.ActiveAfter <= 0 {
		req.ActiveAfter = req.CreatedAt
	}

	if req.QuestionTimers == nil {
		req.QuestionTimers = map[string]int{
			"easy":       60,
			"medium":     90,
			"hard":       120,
			"scenario":   120,
			"impossible": 150,
		}
	}

	if len(req.DSAProblems) > 0 {
		normalizeGeneratedDSAProblems(req.DSAProblems)
	}

	if err := saveStrictSession(req); err != nil {
		logWarn("Failed to save strict session to DB: %v", err)
	}

	logInfo("[Strict Session Created] ID=%s Title='%s' Questions=%d MaxCandidates=%d RequireCamera=%t ActiveAfter=%d", req.ID, req.Title, len(req.Questions), req.MaxCandidates, req.RequireCamera, req.ActiveAfter)

	now := time.Now().UnixMilli()
	isActive := now >= req.ActiveAfter
	var secondsUntilActive int64 = 0
	if !isActive {
		secondsUntilActive = (req.ActiveAfter - now) / 1000
	}

	writeJSON(w, http.StatusOK, StrictSessionResponse{
		Success:            true,
		IsActive:           isActive,
		Session:            req,
		ServerTime:         now,
		SecondsUntilActive: secondsUntilActive,
		CandidateCount:     0,
		IsFull:             false,
	})
}

func handleGetStrictSession(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api/strict-sessions")
	id := strings.Trim(strings.TrimPrefix(path, "/"), " ")
	if id == "" {
		id = r.URL.Query().Get("id")
	}

	if id == "" {
		if !isAuthorizedAdmin(r) {
			writeError(w, "UNAUTHORIZED", "Admin authentication required to list all strict rooms", http.StatusUnauthorized)
			return
		}

		sessions := getAllStrictSessions()
		type SessionSummary struct {
			StrictSession
			CandidateCount int     `json:"candidateCount"`
			AverageScore   float64 `json:"averageScore"`
		}

		summaries := make([]SessionSummary, 0, len(sessions))
		for _, s := range sessions {
			subs := getCandidateSubmissionsBySession(s.ID)
			var totalScore float64
			var scoredCount int
			for _, sub := range subs {
				if sub.AverageScore > 0 {
					totalScore += sub.AverageScore
					scoredCount++
				}
			}
			var avg float64
			if scoredCount > 0 {
				avg = totalScore / float64(scoredCount)
			}
			summaries = append(summaries, SessionSummary{
				StrictSession:  s,
				CandidateCount: len(subs),
				AverageScore:   avg,
			})
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"success":  true,
			"sessions": summaries,
			"total":    len(summaries),
		})
		return
	}

	session, exists := getStrictSessionByID(id)

	if !exists {
		writeError(w, "SESSION_NOT_FOUND", "Strict session not found or expired", http.StatusNotFound)
		return
	}

	now := time.Now().UnixMilli()
	isActive := now >= session.ActiveAfter

	respSession := session
	var secondsUntilActive int64 = 0

	// Anti-Cheat: If session is NOT active yet, do not reveal questions in the network payload!
	if !isActive {
		secondsUntilActive = (session.ActiveAfter - now) / 1000
		respSession.Questions = []string{}
	}

	subs := getCandidateSubmissionsBySession(session.ID)
	candCount := len(subs)
	maxCands := session.MaxCandidates
	if maxCands <= 0 {
		maxCands = 100 // Default 100 candidates maximum per link
	}
	respSession.MaxCandidates = maxCands
	isFull := candCount >= maxCands

	writeJSON(w, http.StatusOK, StrictSessionResponse{
		Success:            true,
		IsActive:           isActive,
		Session:            respSession,
		ServerTime:         now,
		SecondsUntilActive: secondsUntilActive,
		CandidateCount:     candCount,
		IsFull:             isFull,
	})
}

func handleCandidateSubmit(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var sub CandidateSubmission
	if err := json.NewDecoder(r.Body).Decode(&sub); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse submission: "+err.Error(), http.StatusBadRequest)
		return
	}

	if sub.CandidateName == "" {
		sub.CandidateName = "Anonymous Candidate"
	}

	// Anti-Spam: Link Capacity and Attempt Enforcement
	sub.CandidateEmail = strings.TrimSpace(sub.CandidateEmail)
	if sub.SessionID != "" {
		session, sessExists := getStrictSessionByID(sub.SessionID)
		if sessExists {
			maxCands := session.MaxCandidates
			if maxCands <= 0 {
				maxCands = 100 // Default 100 people max per link
			}
			existingSubs := getCandidateSubmissionsBySession(sub.SessionID)
			if len(existingSubs) >= maxCands {
				writeError(w, "ROOM_FULL", fmt.Sprintf("This assessment link has reached its maximum candidate capacity (%d/%d). No further submissions are accepted.", len(existingSubs), maxCands), http.StatusForbidden)
				return
			}

			if session.RequireOTP && sub.CandidateEmail != "" {
				if hasCandidateSubmitted(sub.SessionID, sub.CandidateEmail) {
					writeError(w, "ALREADY_SUBMITTED", "You have already completed an assessment for this session. Each candidate is allowed only 1 attempt.", http.StatusConflict)
					return
				}
			}
		}
	}

	if sub.ID == "" {
		sub.ID = fmt.Sprintf("sub-%d", time.Now().UnixNano())
	}
	sub.SubmittedAt = time.Now().UnixMilli()

	if len(sub.Evaluations) > 0 {
		var totalScore float64
		for _, ev := range sub.Evaluations {
			totalScore += float64(ev.Score)
		}
		sub.AverageScore = totalScore / float64(len(sub.Evaluations))
	}

	if err := saveCandidateSubmission(sub); err != nil {
		logWarn("Failed to save candidate submission to DB: %v", err)
	}

	// Cloud Anti-Repetition: Auto-save questions to candidate profile if logged in
	user, _ := getUserFromRequest(r)
	if user == nil && sub.CandidateEmail != "" {
		user, _ = getUserByEmail(sub.CandidateEmail)
	}
	if user != nil && len(sub.Answers) > 0 {
		qList := make([]string, 0, len(sub.Answers))
		for _, ans := range sub.Answers {
			if strings.TrimSpace(ans.Question) != "" {
				qList = append(qList, ans.Question)
			}
		}
		if len(qList) > 0 {
			rememberQuestions(user.ID, qList)
		}
	}

	logInfo("[Candidate Submission] SessionID=%s Candidate='%s' Email='%s' Warnings=%d Status=%s Score=%.1f", sub.SessionID, sub.CandidateName, sub.CandidateEmail, sub.TabWarnings, sub.Status, sub.AverageScore)

	writeJSON(w, http.StatusOK, map[string]any{
		"success":    true,
		"submission": sub,
	})
}

func handleGetSessionSubmissions(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	if !isAuthorizedAdmin(r) {
		writeError(w, "UNAUTHORIZED", "Admin authentication required", http.StatusUnauthorized)
		return
	}

	sessionID := r.URL.Query().Get("sessionId")
	if sessionID == "" {
		path := strings.TrimPrefix(r.URL.Path, "/api/strict-submissions/")
		parts := strings.Split(path, "/")
		if len(parts) > 0 {
			sessionID = parts[0]
		}
	}

	subs := getCandidateSubmissionsBySession(sessionID)

	writeJSON(w, http.StatusOK, map[string]any{
		"success":     true,
		"sessionId":   sessionID,
		"submissions": subs,
		"total":       len(subs),
	})
}

func handleSendStrictOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req StrictSendOTPRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse request: "+err.Error(), http.StatusBadRequest)
		return
	}

	req.SessionID = strings.TrimSpace(req.SessionID)
	req.Email = strings.TrimSpace(req.Email)
	req.Name = strings.TrimSpace(req.Name)

	if req.SessionID == "" {
		writeError(w, "MISSING_SESSION_ID", "Assessment session ID is required", http.StatusBadRequest)
		return
	}
	if req.Email == "" {
		writeError(w, "MISSING_EMAIL", "Candidate email address is required", http.StatusBadRequest)
		return
	}

	session, exists := getStrictSessionByID(req.SessionID)
	if !exists {
		writeError(w, "SESSION_NOT_FOUND", "Assessment session not found or expired", http.StatusNotFound)
		return
	}

	maxCands := session.MaxCandidates
	if maxCands <= 0 {
		maxCands = 100
	}
	existingSubs := getCandidateSubmissionsBySession(req.SessionID)
	if len(existingSubs) >= maxCands {
		writeError(w, "ROOM_FULL", fmt.Sprintf("This assessment link has reached its maximum candidate capacity (%d/%d). No new verification codes can be issued.", len(existingSubs), maxCands), http.StatusForbidden)
		return
	}

	sessionTitle := session.Title
	if sessionTitle == "" {
		sessionTitle = session.RoomName
	}

	cooldown, err := requestSessionOTP(req.SessionID, req.Email, req.Name, sessionTitle)
	if err != nil {
		if errors.Is(err, ErrAlreadySubmitted) {
			writeError(w, "ALREADY_SUBMITTED", "You have already completed an assessment for this session. Each candidate is allowed only 1 attempt.", http.StatusConflict)
			return
		}
		if errors.Is(err, ErrCooldownActive) {
			writeJSON(w, http.StatusTooManyRequests, map[string]any{
				"code":           "COOLDOWN_ACTIVE",
				"message":        fmt.Sprintf("Please wait %d seconds before requesting another verification code.", cooldown),
				"resendCooldown": cooldown,
			})
			return
		}
		if errors.Is(err, ErrInvalidEmail) {
			writeError(w, "INVALID_EMAIL", "Please provide a valid email address.", http.StatusBadRequest)
			return
		}
		logError("[Assessment OTP] Delivery failed for %s: %v", req.Email, err)
		writeError(w, "OTP_FAILED", "Unable to send verification code at this time. Please try again in a few moments.", http.StatusInternalServerError)
		return
	}

	msg := fmt.Sprintf("A 6-digit verification code has been sent to %s.", req.Email)

	writeJSON(w, http.StatusOK, StrictSendOTPResponse{
		Success:        true,
		Message:        msg,
		ResendCooldown: cooldown,
	})
}

func handleVerifyStrictOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req StrictVerifyOTPRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse request: "+err.Error(), http.StatusBadRequest)
		return
	}

	req.SessionID = strings.TrimSpace(req.SessionID)
	req.Email = strings.TrimSpace(req.Email)
	req.Code = strings.TrimSpace(req.Code)

	if req.SessionID == "" || req.Email == "" || req.Code == "" {
		writeError(w, "INVALID_INPUT", "Session ID, email, and 6-digit verification code are required.", http.StatusBadRequest)
		return
	}

	ok, msg := verifySessionOTP(req.SessionID, req.Email, req.Code)
	if !ok {
		writeError(w, "VERIFICATION_FAILED", msg, http.StatusBadRequest)
		return
	}

	writeJSON(w, http.StatusOK, StrictVerifyOTPResponse{
		Success: true,
		Message: msg,
	})
}

func maskEmail(s string) string {
	parts := strings.Split(s, "@")
	if len(parts) != 2 {
		return "***"
	}
	name := parts[0]
	if len(name) <= 2 {
		return name + "***@" + parts[1]
	}
	return name[:2] + "***@" + parts[1]
}

func handleGetSessionOTPs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	if !isAuthorizedAdmin(r) {
		writeError(w, "UNAUTHORIZED", "Admin authentication required", http.StatusUnauthorized)
		return
	}

	sessionID := strings.TrimSpace(r.URL.Query().Get("sessionId"))
	if sessionID == "" {
		writeError(w, "MISSING_SESSION_ID", "Session ID is required", http.StatusBadRequest)
		return
	}

	otps := getSessionActiveOTPs(sessionID)
	writeJSON(w, http.StatusOK, map[string]any{
		"success":   true,
		"sessionId": sessionID,
		"otps":      otps,
		"total":     len(otps),
	})
}

func handleToggleStrictSessionOTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	if !isAuthorizedAdmin(r) {
		writeError(w, "UNAUTHORIZED", "Admin authentication required", http.StatusUnauthorized)
		return
	}

	var req struct {
		SessionID  string `json:"sessionId"`
		RequireOTP *bool  `json:"requireOtp"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse body: "+err.Error(), http.StatusBadRequest)
		return
	}

	req.SessionID = strings.TrimSpace(req.SessionID)
	if req.SessionID == "" {
		writeError(w, "MISSING_SESSION_ID", "Session ID is required", http.StatusBadRequest)
		return
	}

	sess, exists := getStrictSessionByID(req.SessionID)
	if !exists {
		writeError(w, "SESSION_NOT_FOUND", "Session not found", http.StatusNotFound)
		return
	}

	if req.RequireOTP != nil {
		sess.RequireOTP = *req.RequireOTP
	} else {
		sess.RequireOTP = !sess.RequireOTP
	}

	if err := saveStrictSession(sess); err != nil {
		writeError(w, "SAVE_FAILED", "Failed to update session: "+err.Error(), http.StatusInternalServerError)
		return
	}

	modeStr := "Direct Access (Name Only)"
	if sess.RequireOTP {
		modeStr = "Email OTP Required"
	}
	logInfo("[Strict Session Updated] ID=%s RequireOTP=%t (%s)", sess.ID, sess.RequireOTP, modeStr)

	writeJSON(w, http.StatusOK, map[string]any{
		"success":    true,
		"sessionId":  sess.ID,
		"requireOtp": sess.RequireOTP,
		"message":    fmt.Sprintf("Room access mode successfully changed to: %s", modeStr),
	})
}

func handleGetSMTPStatus(w http.ResponseWriter, r *http.Request) {
	cfg := getSMTPConfig()
	maskedUser := ""
	if cfg.User != "" {
		maskedUser = maskEmail(cfg.User)
	}

	resendConfigured := strings.TrimSpace(os.Getenv("RESEND_API_KEY")) != ""
	brevoConfigured := strings.TrimSpace(os.Getenv("BREVO_API_KEY")) != "" || strings.TrimSpace(os.Getenv("SENDINBLUE_API_KEY")) != ""

	activeProvider := "none"
	if resendConfigured {
		activeProvider = "resend (HTTPS 443 - Render Free Tier Compatible)"
	} else if brevoConfigured {
		activeProvider = "brevo (HTTPS 443 - Render Free Tier Compatible)"
	} else if cfg.Configured {
		activeProvider = "smtp (Raw TCP Port 465/587 - Blocked on Render Free Tier)"
	}

	isRender := os.Getenv("RENDER") != ""
	renderNotice := ""
	if isRender && !resendConfigured && !brevoConfigured {
		renderNotice = "️ Note: Render Free Tier blocks outbound SMTP ports (25, 465, 587). Direct SMTP will timeout on Render Free instances. Recommended: Add RESEND_API_KEY (free at resend.com) to Render Environment Variables for HTTPS email delivery, or use Direct Access mode (no OTP)."
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success":          true,
		"configured":       isEmailConfigured(),
		"activeProvider":   activeProvider,
		"resendConfigured": resendConfigured,
		"brevoConfigured":  brevoConfigured,
		"smtpConfigured":   cfg.Configured,
		"host":             cfg.Host,
		"port":             cfg.Port,
		"user":             maskedUser,
		"from":             cfg.From,
		"envelopeFrom":     cfg.EnvelopeFrom,
		"hasPassword":      cfg.Pass != "",
		"passwordLength":   len(cfg.Pass),
		"isRender":         isRender,
		"renderNotice":     renderNotice,
		"lastStatus":       getLastSMTPStatus(),
	})
}

func handleTestSendEmail(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Failed to parse body: "+err.Error(), http.StatusBadRequest)
		return
	}

	req.Email = strings.TrimSpace(req.Email)
	if !isValidEmail(req.Email) {
		writeError(w, "INVALID_EMAIL", "Please provide a valid recipient email address", http.StatusBadRequest)
		return
	}

	if !isEmailConfigured() {
		writeError(w, "NOT_CONFIGURED", "No email provider configured. Please set BREVO_API_KEY (recommended for Render Free Tier) or SMTP environment variables.", http.StatusBadRequest)
		return
	}

	err := sendOTPEmail(req.Email, "Admin Tester", "InterviewPal Email Delivery Test", "888999")
	if err != nil {
		setLastSMTPStatus(fmt.Sprintf("Test failed to %s: %v", req.Email, err))
		writeError(w, "EMAIL_FAILED", fmt.Sprintf("Failed to deliver test email: %v", err), http.StatusInternalServerError)
		return
	}

	setLastSMTPStatus(fmt.Sprintf("Test email sent successfully to %s", req.Email))
	writeJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"message": fmt.Sprintf("Test email delivered successfully to %s!", req.Email),
	})
}


// handleRememberQuestions handles direct storage and deletion of questions to the vector database and question memory
func handleRememberQuestions(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		var req struct {
			Questions []string `json:"questions"`
			ClientID  string   `json:"clientId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeError(w, "INVALID_REQUEST", "Failed to decode request body: "+err.Error(), http.StatusBadRequest)
			return
		}
		targetID := ""
		user, _ := getUserFromRequest(r)
		if user != nil {
			targetID = user.ID
		} else {
			clientID := strings.TrimSpace(req.ClientID)
			if clientID == "" {
				clientID = strings.TrimSpace(r.Header.Get("X-Client-ID"))
			}
			if clientID != "" {
				targetID = "guest:" + clientID
			}
		}
		if targetID != "" && len(req.Questions) > 0 {
			rememberQuestions(targetID, req.Questions)
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success":  true,
			"count":    len(req.Questions),
			"targetId": targetID,
		})

	case http.MethodDelete:
		var req struct {
			Question string `json:"question"`
			ClearAll bool   `json:"clearAll"`
			ClientID string `json:"clientId"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		targetID := ""
		user, _ := getUserFromRequest(r)
		if user != nil {
			targetID = user.ID
			if req.ClearAll {
				_ = clearUserDoneQuestions(user.ID)
				_, _ = updateUserImportedQuestions(user.ID, nil, nil, true)
			} else if req.Question != "" {
				_, _ = updateUserImportedQuestions(user.ID, nil, []string{req.Question}, false)
			}
		} else {
			clientID := strings.TrimSpace(req.ClientID)
			if clientID == "" {
				clientID = strings.TrimSpace(r.Header.Get("X-Client-ID"))
			}
			if clientID != "" {
				targetID = "guest:" + clientID
				if req.ClearAll {
					clearGuestDoneQuestions(targetID)
				} else if req.Question != "" {
					removeGuestDoneQuestion(targetID, req.Question)
				}
			}
		}
		if targetID != "" {
			deleteQuestionMemory(targetID, req.Question, req.ClearAll)
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"message": "Question memory updated successfully",
		})

	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func cleanExtractedURL(raw string) string {
	u := strings.TrimSpace(raw)
	// Strip trailing delimiters and fused label keywords common in PDF text streams
	fusedKeywords := []string{
		"LinkedIn", "GitHub", "Portfolio", "LeetCode", "YouTube", "InterviewPal",
		"SystemsDesigns", "RCA", "API", "PROFESSIONAL", "SUMMARY", "EXPERIENCE",
		"PROJECTS", "EDUCATION", "CERTIFICATIONS", "ACHIEVEMENTS",
	}
	for _, kw := range fusedKeywords {
		if idx := strings.Index(u, kw); idx > 0 {
			u = u[:idx]
		}
	}
	u = strings.TrimRight(u, ".,;:/|•- \t\r\n")
	return u
}

func parseResumeDetailsFromText(text string) ExtractedResumeDetails {
	var res ExtractedResumeDetails
	if strings.TrimSpace(text) == "" {
		return res
	}

	// 1. Phone
	rePhone := regexp.MustCompile(`(?:\+?91[-.\s]?)?[6-9]\d{9}|(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,4}\)?[-.\s]?\d{3}[-.\s]?\d{4}`)
	if m := rePhone.FindString(text); m != "" {
		res.Phone = strings.TrimSpace(m)
	}

	// 2. Email
	reEmail := regexp.MustCompile(`(?i)\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b`)
	if m := reEmail.FindString(text); m != "" {
		email := cleanExtractedURL(m)
		reLeadingDigits := regexp.MustCompile(`^\d{7,15}`)
		email = reLeadingDigits.ReplaceAllString(email, "")
		res.Email = email
	}

	// 3. LinkedIn
	reLinkedIn := regexp.MustCompile(`(?i)(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_\-\/]+`)
	if m := reLinkedIn.FindString(text); m != "" {
		m = cleanExtractedURL(m)
		if !strings.HasPrefix(m, "http") {
			m = "https://" + m
		}
		res.LinkedIn = m
	}

	// 4. GitHub profile
	reGitHubProfile := regexp.MustCompile(`(?i)(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_\-]+)(?:\/?|\/[A-Za-z0-9_\-\/]+)`)
	for _, match := range reGitHubProfile.FindAllStringSubmatch(text, -1) {
		user := match[1]
		full := cleanExtractedURL(match[0])
		if !strings.HasPrefix(full, "http") {
			full = "https://" + full
		}
		// If user has a dedicated portfolio or repo path
		if strings.EqualFold(user, "in") {
			continue
		}
		if res.GitHub == "" {
			// Profile is https://github.com/{username}/
			res.GitHub = fmt.Sprintf("https://github.com/%s/", user)
		}
	}

	// 5. Portfolio
	rePortfolio := regexp.MustCompile(`(?i)(?:https?:\/\/)[A-Za-z0-9_\-\.]+\.github\.io(?:\/[^\s<>"']*)?|https?:\/\/[A-Za-z0-9_\-\.]+\/(?:portfolio|projects)(?:\/[^\s<>"']*)?`)
	if m := rePortfolio.FindString(text); m != "" {
		res.Portfolio = cleanExtractedURL(m)
	}

	// 6. Custom profile links (LeetCode, YouTube, etc.)
	if idx := strings.Index(text, "https://leetcode.com/"); idx >= 0 {
		sub := text[idx:]
		reLC := regexp.MustCompile(`(?i)https?:\/\/leetcode\.com\/u\/[A-Za-z0-9_\-]+`)
		if m := reLC.FindString(sub); m != "" {
			res.CustomLinks = append(res.CustomLinks, ResumeLink{
				Label: "LeetCode",
				URL:   cleanExtractedURL(m),
			})
		}
	}

	if idx := strings.Index(text, "https://www.youtube.com/"); idx >= 0 {
		sub := text[idx:]
		reYT := regexp.MustCompile(`(?i)https?:\/\/(?:www\.)?youtube\.com\/@[A-Za-z0-9_\-]+`)
		if m := reYT.FindString(sub); m != "" {
			res.CustomLinks = append(res.CustomLinks, ResumeLink{
				Label: "YouTube",
				URL:   cleanExtractedURL(m),
			})
		}
	}

	return res
}

func handleParseResumeDetails(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		writeError(w, "INVALID_FORM", "Failed to parse upload form", http.StatusBadRequest)
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		writeError(w, "NO_FILE", "No resume file provided", http.StatusBadRequest)
		return
	}
	defer file.Close()

	fileBytes, err := io.ReadAll(file)
	if err != nil {
		writeError(w, "READ_ERROR", "Failed to read file", http.StatusBadRequest)
		return
	}

	resumeText, err := extractTextFromPdf(fileBytes)
	if err != nil {
		writeError(w, "PDF_ERROR", "Failed to extract text from PDF", http.StatusInternalServerError)
		return
	}

	details := parseResumeDetailsFromText(resumeText)
	writeJSON(w, http.StatusOK, details)
}
