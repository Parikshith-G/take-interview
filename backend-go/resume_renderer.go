package main

import (
	"bytes"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html/template"
	"net/http"
	"strings"
)

//go:embed templates/*.html
var resumeTemplateFS embed.FS

var (
	parsedTemplates = make(map[string]*template.Template)
)

func init() {
	funcMap := template.FuncMap{
		"safeHTML": func(s any) template.HTML {
			return template.HTML(fmt.Sprint(s))
		},
		"hasText": func(s string) bool {
			return strings.TrimSpace(s) != ""
		},
	}

	files := []string{
		"template-1-modern-tech.html",
		"template-2-clean-minimal.html",
		"template-3-compact-executive.html",
		"template-4-software-architect.html",
		"template-5-nordic-elegant.html",
	}

	for _, fname := range files {
		content, err := resumeTemplateFS.ReadFile("templates/" + fname)
		if err != nil {
			logWarn("Could not read embedded template %s: %v", fname, err)
			continue
		}
		tmpl, err := template.New(fname).Funcs(funcMap).Parse(string(content))
		if err != nil {
			logWarn("Could not parse embedded template %s: %v", fname, err)
			continue
		}
		parsedTemplates[fname] = tmpl
	}
}

func getTemplateFileName(templateID string) string {
	switch strings.ToLower(strings.TrimSpace(templateID)) {
	case "template-2", "clean-minimal":
		return "template-2-clean-minimal.html"
	case "template-3", "compact-executive":
		return "template-3-compact-executive.html"
	case "template-4", "software-architect":
		return "template-4-software-architect.html"
	case "template-5", "nordic-elegant", "nordic-slate":
		return "template-5-nordic-elegant.html"
	default: // template-1
		return "template-1-modern-tech.html"
	}
}

// renderResumeFromStructuredData sanitizes and renders structured JSON into the selected HTML template.
func renderResumeFromStructuredData(templateID string, data *ResumeStructuredData) (string, error) {
	if data == nil {
		return "", fmt.Errorf("no resume data provided")
	}

	data.Sanitize()

	fname := getTemplateFileName(templateID)
	tmpl, exists := parsedTemplates[fname]
	if !exists {
		// Fallback to template 1
		fname = "template-1-modern-tech.html"
		tmpl = parsedTemplates[fname]
	}
	if tmpl == nil {
		return "", fmt.Errorf("template %s not found", fname)
	}

	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, data); err != nil {
		return "", fmt.Errorf("failed to render resume template %s: %w", fname, err)
	}

	return buf.String(), nil
}

// buildFallbackResumeData constructs usable structured resume data from parsed PDF/DOCX text
// and user overrides if an upstream LLM returned empty or unparseable fields.
func buildFallbackResumeData(resumeText, phone, linkedIn, github, portfolio string, customLinks []ResumeLink, projectLinks []ProjectLink, experience string) *ResumeStructuredData {
	parsed := parseResumeDetailsFromText(resumeText)
	data := &ResumeStructuredData{
		Email:     strings.TrimSpace(parsed.Email),
		Phone:     strings.TrimSpace(parsed.Phone),
		LinkedIn:  strings.TrimSpace(parsed.LinkedIn),
		GitHub:    strings.TrimSpace(parsed.GitHub),
		Portfolio: strings.TrimSpace(parsed.Portfolio),
	}

	// Best-effort candidate name and summary from leading resume lines
	lines := strings.Split(strings.ReplaceAll(resumeText, "\r\n", "\n"), "\n")
	var bodyLines []string
	for _, line := range lines {
		clean := stripAllHTMLAndMarkdown(line)
		if clean == "" {
			continue
		}
		if data.FullName == "" && len(clean) <= 50 && !strings.Contains(clean, "@") && !strings.Contains(strings.ToLower(clean), "http") && len(strings.Fields(clean)) <= 5 {
			data.FullName = clean
			continue
		}
		bodyLines = append(bodyLines, clean)
	}
	if data.FullName == "" {
		data.FullName = "Candidate Profile"
	}

	if exp := strings.TrimSpace(experience); exp != "" {
		data.Summary = stripAllHTMLAndMarkdown(exp)
	} else if len(bodyLines) > 0 {
		limit := len(bodyLines)
		if limit > 4 {
			limit = 4
		}
		data.Summary = strings.Join(bodyLines[:limit], " ")
	}

	// Capture remaining resume lines into structured experience bullets so no resume data is lost
	if len(bodyLines) > 0 {
		var bullets []template.HTML
		startIdx := 0
		if len(bodyLines) > 4 && strings.TrimSpace(experience) == "" {
			startIdx = 4
		}
		for i := startIdx; i < len(bodyLines) && len(bullets) < 12; i++ {
			if len(bodyLines[i]) >= 18 {
				bullets = append(bullets, formatSafeRichInlineHTML(bodyLines[i]))
			}
		}
		if len(bullets) > 0 {
			data.Experience = []ResumeExperienceItem{{
				Role:    "Extracted Resume Highlights",
				Company: "Uploaded Resume",
				Bullets: bullets,
			}}
		}
	}

	mergeCandidateOverrides(data, phone, linkedIn, github, portfolio, customLinks, projectLinks, experience)
	data.Sanitize()
	return data
}

type RenderResumeRequest struct {
	TemplateID string                `json:"templateId"`
	Data       *ResumeStructuredData `json:"data"`
	IncludePDF bool                  `json:"includePdf"`
}

// handleRenderResume handles POST /api/render-resume for instant live template preview & PDF export.
func handleRenderResume(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, "METHOD_NOT_ALLOWED", "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req RenderResumeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Invalid resume payload", http.StatusBadRequest)
		return
	}
	if req.Data == nil {
		writeError(w, "MISSING_DATA", "Resume data is required", http.StatusBadRequest)
		return
	}
	rendered, err := renderResumeFromStructuredData(req.TemplateID, req.Data)
	if err != nil {
		writeError(w, "RENDER_FAILED", err.Error(), http.StatusInternalServerError)
		return
	}
	rendered = sanitizeAndFormatResumeHTML(rendered)
	resp := map[string]any{
		"success":            true,
		"improvedResumeHTML": rendered,
		"improvedResumeData": req.Data,
	}
	if req.IncludePDF {
		if pdfBytes := convertHtmlToPdf(rendered); pdfBytes != nil {
			resp["pdfBase64"] = base64.StdEncoding.EncodeToString(pdfBytes)
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// mergeCandidateOverrides guarantees that any explicit user contact details or project links
// strictly override and replace what the AI generated from resume text.
func mergeCandidateOverrides(data *ResumeStructuredData, phone, linkedIn, github, portfolio string, customLinks []ResumeLink, projectLinks []ProjectLink, experience string) {
	if data == nil {
		return
	}

	if p := strings.TrimSpace(phone); p != "" {
		data.Phone = p
	}
	if l := strings.TrimSpace(linkedIn); l != "" {
		data.LinkedIn = l
	}
	if g := strings.TrimSpace(github); g != "" {
		data.GitHub = g
	}
	if pf := strings.TrimSpace(portfolio); pf != "" {
		data.Portfolio = pf
	}

	// Filter out any project links from candidate header custom links so they never pollute the title/header
	filterHeaderCustomLinks := func(links []ResumeCustomLink) []ResumeCustomLink {
		var filtered []ResumeCustomLink
		for _, l := range links {
			titleLow := strings.ToLower(l.Title)
			urlLow := strings.ToLower(l.URL)
			if strings.Contains(titleLow, "project") || strings.Contains(titleLow, "studio") ||
				strings.Contains(titleLow, "simulator") || strings.Contains(urlLow, "duckdns.org") {
				continue
			}
			filtered = append(filtered, l)
		}
		return filtered
	}

	if len(customLinks) > 0 {
		var customs []ResumeCustomLink
		for _, cl := range cleanResumeLinks(customLinks) {
			customs = append(customs, ResumeCustomLink{
				Title: cl.Label,
				URL:   cl.URL,
			})
		}
		data.CustomLinks = filterHeaderCustomLinks(customs)
	} else if len(data.CustomLinks) > 0 {
		data.CustomLinks = filterHeaderCustomLinks(data.CustomLinks)
	}

	// Strictly override project links
	if len(projectLinks) > 0 {
		cleanProjects := cleanProjectLinks(projectLinks)
		
		// If AI returned projects, map explicit project links to them
		if len(data.Projects) > 0 {
			matched := make(map[int]bool)
			for i := range data.Projects {
				pTitle := strings.ToLower(strings.TrimSpace(data.Projects[i].Title))
				found := false
				for j, cp := range cleanProjects {
					cTitle := strings.ToLower(strings.TrimSpace(cp.Title))
					if cTitle != "" && (strings.Contains(pTitle, cTitle) || strings.Contains(cTitle, pTitle)) {
						data.Projects[i].GithubURL = cp.GithubURL
						data.Projects[i].LiveURL = cp.LiveURL
						matched[j] = true
						found = true
						break
					}
				}
				// If not matched by title, match by sequential index if within bounds
				if !found && i < len(cleanProjects) && !matched[i] {
					data.Projects[i].GithubURL = cleanProjects[i].GithubURL
					data.Projects[i].LiveURL = cleanProjects[i].LiveURL
					matched[i] = true
				}
			}
		} else {
			// If AI didn't output a projects array, construct from cleanProjects
			for _, cp := range cleanProjects {
				data.Projects = append(data.Projects, ResumeProjectItem{
					Title:     cp.Title,
					GithubURL: cp.GithubURL,
					LiveURL:   cp.LiveURL,
				})
			}
		}
	}
}
