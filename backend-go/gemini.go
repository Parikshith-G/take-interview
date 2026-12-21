package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"
)

var (
	geminiKey       string
	groqKey         string
	cachedGroqModel string
	lastGroqFetch   time.Time
)

func initGeminiKey() {
	geminiKey = os.Getenv("GEMINI_API_KEY")
	groqKey = os.Getenv("GROQ_API_KEY")

	if geminiKey != "" && geminiKey != "YOUR_GEMINI_KEY_HERE" {
		logInfo("Gemini API key loaded successfully")
	}
	if groqKey != "" {
		logInfo("Groq API key loaded successfully (14,400 free requests/day enabled)")
	}

	if (geminiKey == "" || geminiKey == "YOUR_GEMINI_KEY_HERE") && groqKey == "" {
		logWarn("WARNING: Neither GEMINI_API_KEY nor GROQ_API_KEY is configured!")
	}
}

// Groq API Types (OpenAI-compatible)
type groqChatRequest struct {
	Model          string              `json:"model"`
	Messages       []groqChatMessage   `json:"messages"`
	ResponseFormat *groqResponseFormat `json:"response_format,omitempty"`
	Temperature    float64             `json:"temperature"`
	MaxTokens      int                 `json:"max_tokens,omitempty"`
}

type groqChatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type groqResponseFormat struct {
	Type string `json:"type"`
}

type groqChatResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
	Error *struct {
		Message string `json:"message"`
		Type    string `json:"type"`
		Code    any    `json:"code"`
	} `json:"error,omitempty"`
}

// fetchGroqModels dynamically queries Groq to see which models are active on the account
func fetchGroqModels() []string {
	if groqKey == "" {
		return nil
	}
	req, err := http.NewRequest("GET", "https://api.groq.com/openai/v1/models", nil)
	if err != nil {
		return nil
	}
	req.Header.Set("Authorization", "Bearer "+groqKey)
	req.Header.Set("User-Agent", "InterviewPal/1.0")
	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	var data struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return nil
	}

	var chatModels []string
	for _, m := range data.Data {
		id := strings.ToLower(m.ID)
		// Exclude audio transcription (whisper), speech synthesis (orpheus), and prompt-guard models
		if strings.Contains(id, "whisper") || strings.Contains(id, "orpheus") || strings.Contains(id, "prompt-guard") || strings.Contains(id, "safeguard") {
			continue
		}
		chatModels = append(chatModels, m.ID)
	}
	return chatModels
}

// getPreferredGroqModels returns a prioritized list of models available on Groq
func getPreferredGroqModels() []string {
	var list []string

	// 1. If user explicitly provided GROQ_MODEL in env, try that first
	if custom := os.Getenv("GROQ_MODEL"); custom != "" {
		list = append(list, custom)
	}

	// 2. If we already found a working model recently, prioritize it
	if cachedGroqModel != "" {
		list = append(list, cachedGroqModel)
	}

	// 3. Dynamically inspect available models from Groq account
	if time.Since(lastGroqFetch) > 10*time.Minute || len(list) == 0 {
		avail := fetchGroqModels()
		if len(avail) > 0 {
			// Prioritize versatile high-TPM models first, then Maverick/Scout, Qwen, and GPT-OSS
			for _, m := range avail {
				if strings.Contains(m, "llama-3.3-70b") {
					list = append(list, m)
				}
			}
			for _, m := range avail {
				if strings.Contains(m, "gpt-oss-120b") {
					list = append(list, m)
				}
			}
			for _, m := range avail {
				if strings.Contains(m, "llama-4") {
					list = append(list, m)
				}
			}
			for _, m := range avail {
				if strings.Contains(m, "llama") && !strings.Contains(m, "llama-3.3-70b") && !strings.Contains(m, "llama-4") {
					list = append(list, m)
				}
			}
			for _, m := range avail {
				if strings.Contains(m, "qwen") {
					list = append(list, m)
				}
			}
			for _, m := range avail {
				if strings.Contains(m, "gpt-oss") && !strings.Contains(m, "gpt-oss-120b") {
					list = append(list, m)
				}
			}
			lastGroqFetch = time.Now()
		}
	}

	// 4. Fallback defaults ordered by active Groq models first
	defaults := []string{
		"openai/gpt-oss-120b",
		"qwen/qwen3.8-27b",
		"openai/gpt-oss-20b",
		"llama-3.3-70b-versatile",
		"meta-llama/llama-4-maverick-17b-128e-instruct",
		"meta-llama/llama-4-scout-17b-16e-instruct",
		"qwen/qwen3-32b",
		"llama-3.1-8b-instant",
	}

	for _, d := range defaults {
		found := false
		for _, item := range list {
			if item == d {
				found = true
				break
			}
		}
		if !found {
			list = append(list, d)
		}
	}

	return list
}

// callGroqSingle executes a chat completion against Groq with a specific model ID
func callGroqSingle(prompt string, model string) (string, error) {
	logInfo("Calling Groq Cloud API (model: %s)", model)

	reqBody := groqChatRequest{
		Model: model,
		Messages: []groqChatMessage{
			{Role: "user", Content: prompt},
		},
		ResponseFormat: &groqResponseFormat{Type: "json_object"},
		Temperature:    0.2,
		MaxTokens:      8192,
	}
	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return "", err
	}

	req, err := http.NewRequest("POST", "https://api.groq.com/openai/v1/chat/completions", bytes.NewReader(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+groqKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "InterviewPal/1.0")

	client := &http.Client{Timeout: 60 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		logError("Groq HTTP request failed: %v", err)
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode == 429 {
		logWarn("Groq rate limit reached (429) on model %s", model)
		return "", fmt.Errorf("QUOTA_EXCEEDED")
	}

	var groqResp groqChatResponse
	if err := json.NewDecoder(resp.Body).Decode(&groqResp); err != nil {
		return "", err
	}

	if groqResp.Error != nil && groqResp.Error.Message != "" {
		errMsg := groqResp.Error.Message
		logWarn("Groq model %s error: %s", model, errMsg)
		if strings.Contains(strings.ToLower(errMsg), "rate limit") {
			return "", fmt.Errorf("QUOTA_EXCEEDED")
		}
		return "", fmt.Errorf("groq error: %s", errMsg)
	}

	if len(groqResp.Choices) == 0 {
		return "", fmt.Errorf("groq returned no choices for model %s", model)
	}

	text := groqResp.Choices[0].Message.Content
	text = strings.TrimPrefix(text, "```json")
	text = strings.TrimPrefix(text, "```")
	text = strings.TrimSuffix(text, "```")
	logInfo("Groq API call successful (%s)", model)
	return strings.TrimSpace(text), nil
}

// callGroq tries models sequentially until a supported, working model responds
func callGroq(prompt string) (string, error) {
	if groqKey == "" {
		return "", fmt.Errorf("GROQ_KEY_MISSING")
	}

	models := getPreferredGroqModels()
	var lastErr error
	for _, m := range models {
		res, err := callGroqSingle(prompt, m)
		if err == nil {
			cachedGroqModel = m
			return res, nil
		}
		lastErr = err
		// If model does not exist or account lacks access, seamlessly try next model
		logWarn("Groq model %s unavailable (%v), trying next available model...", m, err)
	}

	return "", lastErr
}

// callGeminiSingle calls a specific Gemini model on Google AI Studio
func callGeminiSingle(prompt string, model string) (string, error) {
	if geminiKey == "" || geminiKey == "YOUR_GEMINI_KEY_HERE" {
		return "", fmt.Errorf("GEMINI_KEY_MISSING")
	}
	logInfo("Calling Gemini API (model: %s)", model)
	url := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s", model, geminiKey)

	body, _ := json.Marshal(map[string]any{
		"contents": []any{
			map[string]any{
				"parts": []any{map[string]any{"text": prompt}},
			},
		},
		"generationConfig": map[string]any{
			"temperature":      0.2,
			"maxOutputTokens":  8192,
			"responseMimeType": "application/json",
		},
	})

	client := &http.Client{Timeout: 60 * time.Second}
	resp, err := client.Post(url, "application/json", bytes.NewReader(body))
	if err != nil {
		logError("Gemini HTTP request failed: %v", err)
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode == 429 || resp.StatusCode == 503 {
		logWarn("Gemini returned %d on model %s", resp.StatusCode, model)
		return "", fmt.Errorf("QUOTA_EXCEEDED")
	}

	var result map[string]any
	json.NewDecoder(resp.Body).Decode(&result)

	// Gemini sometimes returns 200 with an error body
	if errObj, ok := result["error"].(map[string]any); ok {
		code, _ := errObj["code"].(float64)
		status, _ := errObj["status"].(string)
		logWarn("Gemini error in response body: code=%.0f status=%s (model: %s)", code, status, model)
		if code == 429 || code == 503 || status == "UNAVAILABLE" || status == "RESOURCE_EXHAUSTED" {
			return "", fmt.Errorf("QUOTA_EXCEEDED")
		}
		return "", fmt.Errorf("gemini error: %v", errObj["message"])
	}

	candidates, _ := result["candidates"].([]any)
	if len(candidates) == 0 {
		return "", fmt.Errorf("no candidates in response from %s", model)
	}
	content := candidates[0].(map[string]any)["content"].(map[string]any)
	parts := content["parts"].([]any)
	text := parts[0].(map[string]any)["text"].(string)

	text = strings.TrimPrefix(text, "```json")
	text = strings.TrimPrefix(text, "```")
	text = strings.TrimSuffix(text, "```")
	logInfo("Gemini API call successful (%s)", model)
	return strings.TrimSpace(text), nil
}

// callGeminiMulti tries current active Gemini models sequentially
func callGeminiMulti(prompt string) (string, error) {
	models := []string{
		"gemini-3.5-flash",
		"gemini-3.5-flash-lite",
		"gemini-flash-lite-latest",
		"gemini-3.1-flash-lite-preview",
		"gemini-flash-latest",
	}
	if customModel := os.Getenv("GEMINI_MODEL"); customModel != "" {
		models = append([]string{customModel}, models...)
	}

	var lastErr error
	for _, m := range models {
		res, err := callGeminiSingle(prompt, m)
		if err == nil {
			return res, nil
		}
		lastErr = err
		logWarn("Gemini model %s failed (%v), trying next available model...", m, err)
	}
	return "", lastErr
}

// callLLM coordinates provider selection with automatic multi-model failover
func callLLM(prompt string) (string, error) {
	provider := strings.ToLower(os.Getenv("LLM_PROVIDER"))

	// 1. If Groq is explicitly requested, or if Groq is available and Gemini is not
	if provider == "groq" || (groqKey != "" && (geminiKey == "" || geminiKey == "YOUR_GEMINI_KEY_HERE")) {
		res, err := callGroq(prompt)
		if err == nil {
			return res, nil
		}
		logWarn("Groq call failed (%v), trying Gemini fallback...", err)
		if geminiKey != "" && geminiKey != "YOUR_GEMINI_KEY_HERE" {
			return callGeminiMulti(prompt)
		}
		return "", err
	}

	// 2. If Groq key is available, default to Groq for speed & high quota, with Gemini failover
	if groqKey != "" {
		res, err := callGroq(prompt)
		if err == nil {
			return res, nil
		}
		logWarn("Groq failed (%v). Automatically failing over to Gemini...", err)
		if geminiKey != "" && geminiKey != "YOUR_GEMINI_KEY_HERE" {
			return callGeminiMulti(prompt)
		}
		return "", err
	}

	// 3. Try Gemini with stable free-tier models (gemini-1.5-flash -> gemini-2.0-flash -> gemini-2.0-flash-lite)
	if geminiKey != "" && geminiKey != "YOUR_GEMINI_KEY_HERE" {
		return callGeminiMulti(prompt)
	}

	return "", fmt.Errorf("GEMINI_KEY_MISSING")
}

// callGemini maintains full backward compatibility for existing callers
func callGemini(prompt string) (string, error) {
	return callLLM(prompt)
}

// cleanLLMJSONResponse strips Qwen <think>...</think> blocks, code fences, and extracts the outermost JSON object.
func cleanLLMJSONResponse(raw string) string {
	s := strings.TrimSpace(raw)
	for {
		start := strings.Index(strings.ToLower(s), "<think>")
		if start == -1 {
			break
		}
		end := strings.Index(strings.ToLower(s[start:]), "</think>")
		if end == -1 {
			s = strings.TrimSpace(s[:start])
			break
		}
		s = strings.TrimSpace(s[:start] + " " + s[start+end+len("</think>"):])
	}
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "```json") {
		s = strings.TrimPrefix(s, "```json")
	} else if strings.HasPrefix(s, "```") {
		s = strings.TrimPrefix(s, "```")
	}
	s = strings.TrimSuffix(strings.TrimSpace(s), "```")
	s = strings.TrimSpace(s)
	// Extract outermost balanced {...} if extra prose surrounds it
	if firstBrace := strings.IndexByte(s, '{'); firstBrace >= 0 {
		depth := 0
		inStr := false
		escaped := false
		for i := firstBrace; i < len(s); i++ {
			c := s[i]
			if inStr {
				if escaped {
					escaped = false
					continue
				}
				if c == '\\' {
					escaped = true
					continue
				}
				if c == '"' {
					inStr = false
				}
				continue
			}
			if c == '"' {
				inStr = true
			} else if c == '{' {
				depth++
			} else if c == '}' {
				depth--
				if depth == 0 {
					return strings.TrimSpace(s[firstBrace : i+1])
				}
			}
		}
		if lastBrace := strings.LastIndexByte(s, '}'); lastBrace > firstBrace {
			return strings.TrimSpace(s[firstBrace : lastBrace+1])
		}
	}
	return s
}

func callGeminiInto(prompt string, target any) error {
	raw, err := callGemini(prompt)
	if err != nil {
		return err
	}
	raw = cleanLLMJSONResponse(raw)
	// Tolerant JSON decoder
	var tmp any
	d := json.NewDecoder(strings.NewReader(raw))
	d.UseNumber()
	if err := d.Decode(&tmp); err != nil {
		cleaned := sanitizeJsonString(raw)
		return json.Unmarshal([]byte(cleaned), target)
	}
	clean, _ := json.Marshal(tmp)
	return json.Unmarshal(clean, target)
}

// sanitizeJsonString escapes unescaped newlines/tabs that appear inside JSON string values
func sanitizeJsonString(s string) string {
	var buf strings.Builder
	inString := false
	escaped := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c == '"' && !escaped {
			inString = !inString
		}
		if inString && c == '\n' {
			buf.WriteString("\\n")
		} else if inString && c == '\r' {
			buf.WriteString("\\r")
		} else if inString && c == '\t' {
			buf.WriteString("\\t")
		} else {
			buf.WriteByte(c)
		}
		if c == '\\' && !escaped {
			escaped = true
		} else {
			escaped = false
		}
	}
	return buf.String()
}
