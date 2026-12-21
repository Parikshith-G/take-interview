package main

import (
	"encoding/json"
	"fmt"
	"html"
	"html/template"
	"net/url"
	"regexp"
	"sort"
	"strings"
)

type JustComparing struct {
	MatchScore      int      `json:"matchScore"`
	MatchedSkills   []string `json:"matchedSkills"`
	MissingSkills   []string `json:"missingSkills"`
	ExperienceLevel string   `json:"experienceLevel"`
	Strengths       []string `json:"strengths"`
	Improvements    []string `json:"improvements"`
	FinalVerdict    string   `json:"finalVerdict"`
}

type AiInterview struct {
	MatchScore        int      `json:"matchScore"`
	MatchedSkills     []string `json:"matchedSkills"`
	MissingSkills     []string `json:"missingSkills"`
	ExperienceLevel   string   `json:"experienceLevel"`
	Strengths         []string `json:"strengths"`
	Improvements      []string `json:"improvements"`
	PossibleQuestions []string `json:"possibleQuestions"`
	FinalVerdict      string   `json:"finalVerdict"`
}

type ResumeCustomLink struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

func (c *ResumeCustomLink) UnmarshalJSON(data []byte) error {
	type Alias ResumeCustomLink
	var aux struct {
		Alias
		Label string `json:"label"`
		Name  string `json:"name"`
		Link  string `json:"link"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*c = ResumeCustomLink(aux.Alias)
	if c.Title == "" {
		if aux.Label != "" {
			c.Title = aux.Label
		} else if aux.Name != "" {
			c.Title = aux.Name
		}
	}
	if c.URL == "" && aux.Link != "" {
		c.URL = aux.Link
	}
	return nil
}

type ResumeSkillGroup struct {
	Category string `json:"category"`
	Items    string `json:"items"`
}

// ResumeSkillList tolerates LLM responses returning []ResumeSkillGroup, []string, map[string]any, or string.
type ResumeSkillList []ResumeSkillGroup

func (sl *ResumeSkillList) UnmarshalJSON(data []byte) error {
	trimmed := strings.TrimSpace(string(data))
	if trimmed == "" || trimmed == "null" {
		*sl = nil
		return nil
	}

	// 1. Check if array of plain strings first so we group them into a single clean row
	var stringSlice []string
	if err := json.Unmarshal(data, &stringSlice); err == nil {
		var flat []string
		var categorized []ResumeSkillGroup
		for _, item := range stringSlice {
			t := strings.TrimSpace(item)
			if t == "" {
				continue
			}
			if idx := strings.Index(t, ":"); idx > 0 && idx < 40 {
				categorized = append(categorized, ResumeSkillGroup{
					Category: strings.TrimSpace(t[:idx]),
					Items:    strings.TrimSpace(t[idx+1:]),
				})
			} else {
				flat = append(flat, t)
			}
		}
		if len(flat) > 0 {
			categorized = append(categorized, ResumeSkillGroup{
				Category: "Technical Skills",
				Items:    strings.Join(flat, ", "),
			})
		}
		*sl = ResumeSkillList(categorized)
		return nil
	}

	// 2. Standard array of ResumeSkillGroup
	var groups []ResumeSkillGroup
	if err := json.Unmarshal(data, &groups); err == nil {
		*sl = ResumeSkillList(groups)
		return nil
	}

	// 3. Mixed array (objects + strings)
	var anySlice []any
	if err := json.Unmarshal(data, &anySlice); err == nil {
		var flat []string
		var out []ResumeSkillGroup
		for _, elem := range anySlice {
			switch v := elem.(type) {
			case string:
				if t := strings.TrimSpace(v); t != "" {
					flat = append(flat, t)
				}
			case map[string]any:
				rawBytes, _ := json.Marshal(v)
				var g ResumeSkillGroup
				if err := json.Unmarshal(rawBytes, &g); err == nil && (strings.TrimSpace(g.Category) != "" || strings.TrimSpace(g.Items) != "") {
					out = append(out, g)
				}
			}
		}
		if len(flat) > 0 {
			out = append(out, ResumeSkillGroup{
				Category: "Technical Skills",
				Items:    strings.Join(flat, ", "),
			})
		}
		*sl = ResumeSkillList(out)
		return nil
	}

	// 4. Object map e.g. {"Languages": ["Go", "Java"], "Cloud": "AWS"}
	var obj map[string]any
	if err := json.Unmarshal(data, &obj); err == nil {
		keys := make([]string, 0, len(obj))
		for k := range obj {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		var out []ResumeSkillGroup
		for _, k := range keys {
			v := obj[k]
			var itemsStr string
			switch typed := v.(type) {
			case string:
				itemsStr = strings.TrimSpace(typed)
			case []any:
				var parts []string
				for _, item := range typed {
					if s := strings.TrimSpace(fmt.Sprint(item)); s != "" {
						parts = append(parts, s)
					}
				}
				itemsStr = strings.Join(parts, ", ")
			default:
				itemsStr = strings.TrimSpace(fmt.Sprint(typed))
			}
			if itemsStr != "" {
				out = append(out, ResumeSkillGroup{
					Category: strings.TrimSpace(k),
					Items:    itemsStr,
				})
			}
		}
		*sl = ResumeSkillList(out)
		return nil
	}

	// 4. Plain comma/newline separated string
	var plain string
	if err := json.Unmarshal(data, &plain); err == nil && strings.TrimSpace(plain) != "" {
		*sl = ResumeSkillList{{
			Category: "Technical Skills",
			Items:    strings.TrimSpace(plain),
		}}
		return nil
	}

	*sl = nil
	return nil
}

func (s *ResumeSkillGroup) UnmarshalJSON(data []byte) error {
	// Also tolerate a bare JSON string element when decoding directly
	var strVal string
	if err := json.Unmarshal(data, &strVal); err == nil {
		strVal = strings.TrimSpace(strVal)
		if idx := strings.Index(strVal, ":"); idx > 0 && idx < 40 {
			s.Category = strings.TrimSpace(strVal[:idx])
			s.Items = strings.TrimSpace(strVal[idx+1:])
		} else {
			s.Category = "Technical Skills"
			s.Items = strVal
		}
		return nil
	}

	type Alias ResumeSkillGroup
	var aux struct {
		Alias
		Name     string `json:"name"`
		Title    string `json:"title"`
		Skills   any    `json:"skills"`
		ItemsRaw any    `json:"items"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*s = ResumeSkillGroup(aux.Alias)
	if s.Category == "" {
		if aux.Name != "" {
			s.Category = aux.Name
		} else if aux.Title != "" {
			s.Category = aux.Title
		}
	}
	if s.Items == "" {
		if str, ok := aux.ItemsRaw.(string); ok {
			s.Items = str
		} else if arr, ok := aux.ItemsRaw.([]any); ok {
			var parts []string
			for _, item := range arr {
				parts = append(parts, fmt.Sprint(item))
			}
			s.Items = strings.Join(parts, ", ")
		} else if arr, ok := aux.Skills.([]any); ok {
			var parts []string
			for _, item := range arr {
				parts = append(parts, fmt.Sprint(item))
			}
			s.Items = strings.Join(parts, ", ")
		} else if str, ok := aux.Skills.(string); ok {
			s.Items = str
		}
	}
	return nil
}

var (
	rePlaceholder         = regexp.MustCompile(`(?i)<\s*(?:number|percentage|metric|placeholder)\s*>`)
	reAngleNum            = regexp.MustCompile(`<\s*(\d[^>]*?)>`)
	reUnderNum            = regexp.MustCompile(`<\s*(\d+(?:\.\d+)?%?)`)
	reAnyHTMLTag          = regexp.MustCompile(`(?is)</?[a-z][a-z0-9]*(?:\s+[^>]*)?>`)
	reDangerousBlockTag   = regexp.MustCompile(`(?is)<(?:script|style|iframe|object|embed)(?:\s[^>]*)?>.*?</(?:script|style|iframe|object|embed)>`)
	reMarkdownBold        = regexp.MustCompile(`\*\*(.+?)\*\*|__(.+?)__`)
	reBalancedBoldTag     = regexp.MustCompile(`(?is)<(?:b|strong)(?:\s+[^>]*)?>(.*?)</(?:b|strong)>`)
	reAnchorHrefExtract   = regexp.MustCompile(`(?is)href\s*=\s*["']([^"']+)["']`)
	reHTTPURLExtract      = regexp.MustCompile(`https?://[^\s<>"']+`)
	reAnchorWithInnerText = regexp.MustCompile(`(?is)<a\b[^>]*>(.*?)</a>`)
	reBrTag               = regexp.MustCompile(`(?i)<br\s*/?>`)
)

func unescapeHTMLLoop(s string) string {
	cur := s
	for i := 0; i < 2; i++ {
		next := html.UnescapeString(cur)
		if next == cur {
			break
		}
		cur = next
	}
	return cur
}

func isSchemaPlaceholder(s string) bool {
	low := strings.ToLower(strings.TrimSpace(s))
	if low == "" {
		return true
	}
	exactPlaceholders := []string{
		"candidate full name",
		"target or current role title",
		"role title",
		"company name",
		"city, state",
		"city, country",
		"candidate@example.com",
		"+1 234 567 890",
		"project title",
		"university name",
		"b.s. in computer science",
		"certification name",
		"issuing organization",
		"not specified",
		"not available",
		"n/a",
		"none",
	}
	for _, p := range exactPlaceholders {
		if low == p {
			return true
		}
	}
	if strings.Contains(low, "not specified in resume") || strings.HasPrefix(low, "university name (") {
		return true
	}
	if strings.Contains(low, "accomplished [x]") && strings.Contains(low, "measured by [y]") {
		return true
	}
	return false
}

func isPlaceholderURL(u string) bool {
	low := strings.ToLower(strings.TrimSpace(u))
	if low == "" || low == "#" {
		return true
	}
	placeholders := []string{
		"linkedin.com/in/username",
		"github.com/username",
		"github.com/...",
		"portfolio.dev",
		"leetcode.com/username",
	}
	for _, p := range placeholders {
		if strings.Contains(low, p) {
			return true
		}
	}
	if parsed, err := url.Parse(low); err == nil {
		host := strings.ToLower(parsed.Hostname())
		if host == "example.com" || host == "www.example.com" {
			return true
		}
	}
	trimmedPath := strings.TrimRight(low, "/")
	return trimmedPath == "https://github.com" || trimmedPath == "http://github.com" ||
		trimmedPath == "https://linkedin.com" || trimmedPath == "https://linkedin.com/in"
}

// extractCleanURL recovers a bare HTTP(S) URL even if an LLM wrapped it in <a href="...">Label</a>.
func extractCleanURL(raw string) string {
	s := strings.TrimSpace(unescapeHTMLLoop(raw))
	if s == "" {
		return ""
	}
	if m := reAnchorHrefExtract.FindStringSubmatch(s); len(m) > 1 {
		s = strings.TrimSpace(m[1])
	} else if u := reHTTPURLExtract.FindString(s); u != "" {
		s = strings.TrimSpace(u)
	}
	s = reAnyHTMLTag.ReplaceAllString(s, "")
	s = strings.TrimSpace(s)
	if strings.Contains(s, "@") && !strings.HasPrefix(strings.ToLower(s), "http") {
		return ""
	}
	if isPlaceholderURL(s) {
		return ""
	}
	if !strings.HasPrefix(strings.ToLower(s), "http://") && !strings.HasPrefix(strings.ToLower(s), "https://") {
		if strings.Contains(s, ".") && !strings.Contains(s, " ") {
			s = "https://" + s
		} else {
			return ""
		}
	}
	return s
}

// stripAllHTMLAndMarkdown removes all HTML tags, unescapes entities, and converts **bold** -> plain text.
func stripAllHTMLAndMarkdown(s string) string {
	s = unescapeHTMLLoop(s)
	s = reBrTag.ReplaceAllString(s, " ")
	s = reDangerousBlockTag.ReplaceAllString(s, " ")
	s = reAnchorWithInnerText.ReplaceAllString(s, "$1")
	s = reAnyHTMLTag.ReplaceAllString(s, "")
	s = reMarkdownBold.ReplaceAllString(s, "$1$2")
	s = cleanBulletText(s)
	s = strings.Join(strings.Fields(s), " ")
	if isSchemaPlaceholder(s) {
		return ""
	}
	return strings.TrimSpace(s)
}

func cleanBulletText(s string) string {
	s = rePlaceholder.ReplaceAllString(s, "")
	s = reAngleNum.ReplaceAllString(s, "under $1")
	s = reUnderNum.ReplaceAllString(s, "under $1")
	return strings.TrimSpace(s)
}

// formatSafeRichInlineHTML guarantees zero raw/literal escaped HTML tags ever render visually:
// - Unescapes &lt;b&gt; -> <b> first
// - Preserves balanced <b>...</b>, <strong>...</strong>, and **...** as safe <b>...</b>
// - Strips dangerous <script>/<style>/<iframe> blocks, other HTML tags, and orphan unclosed <b>
func formatSafeRichInlineHTML(raw string) template.HTML {
	s := unescapeHTMLLoop(raw)
	s = reBrTag.ReplaceAllString(s, " ")
	s = reDangerousBlockTag.ReplaceAllString(s, " ")
	s = reAnchorWithInnerText.ReplaceAllString(s, "$1")
	s = cleanBulletText(s)
	if strings.TrimSpace(s) == "" || isSchemaPlaceholder(s) {
		return ""
	}

	var boldSegments []string
	saveSegment := func(inner string) string {
		cleanInner := reAnyHTMLTag.ReplaceAllString(inner, "")
		cleanInner = strings.ReplaceAll(cleanInner, "**", "")
		cleanInner = strings.TrimSpace(cleanInner)
		if cleanInner == "" {
			return ""
		}
		// Use delimiter free of underscores/asterisks so Markdown regex never touches tokens
		token := fmt.Sprintf("\x00IPALBOLD:%d\x00", len(boldSegments))
		boldSegments = append(boldSegments, cleanInner)
		return token
	}

	// Extract valid innermost <b>...</b> and <strong>...</strong> spans safely (immune to earlier orphan/unclosed <b>)
	for {
		lowS := strings.ToLower(s)
		bestStart, bestOpenEnd, bestCloseStart, bestCloseEnd := -1, -1, -1, -1
		pos := 0
		for pos < len(lowS) {
			idx := strings.IndexByte(lowS[pos:], '<')
			if idx == -1 {
				break
			}
			abs := pos + idx
			rem := lowS[abs:]
			isBoldOpen := strings.HasPrefix(rem, "<b>") || strings.HasPrefix(rem, "<b ") ||
				strings.HasPrefix(rem, "<strong>") || strings.HasPrefix(rem, "<strong ")
			if isBoldOpen {
				closeAngle := strings.IndexByte(rem, '>')
				if closeAngle == -1 {
					break
				}
				bestStart = abs
				bestOpenEnd = abs + closeAngle + 1
				pos = bestOpenEnd
				continue
			}
			if strings.HasPrefix(rem, "</b>") && bestStart != -1 {
				bestCloseStart = abs
				bestCloseEnd = abs + len("</b>")
				break
			}
			if strings.HasPrefix(rem, "</strong>") && bestStart != -1 {
				bestCloseStart = abs
				bestCloseEnd = abs + len("</strong>")
				break
			}
			pos = abs + 1
		}
		if bestStart == -1 || bestCloseStart == -1 {
			break
		}
		tok := saveSegment(s[bestOpenEnd:bestCloseStart])
		s = s[:bestStart] + tok + s[bestCloseEnd:]
	}

	// Capture **bold** / __bold__
	s = reMarkdownBold.ReplaceAllStringFunc(s, func(match string) string {
		sub := reMarkdownBold.FindStringSubmatch(match)
		inner := ""
		if len(sub) > 1 && sub[1] != "" {
			inner = sub[1]
		} else if len(sub) > 2 {
			inner = sub[2]
		}
		return saveSegment(inner)
	})

	// Strip any stray/unclosed HTML tags that remain
	s = reAnyHTMLTag.ReplaceAllString(s, "")
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}

	// Escape everything cleanly, then restore protected <b>inner</b> segments
	escaped := html.EscapeString(s)
	for i, seg := range boldSegments {
		token := fmt.Sprintf("\x00IPALBOLD:%d\x00", i)
		escaped = strings.ReplaceAll(escaped, token, "<b>"+html.EscapeString(seg)+"</b>")
	}
	return template.HTML(escaped)
}

func parseBullets(raw any) []template.HTML {
	if raw == nil {
		return nil
	}
	appendClean := func(dst []template.HTML, text string) []template.HTML {
		if formatted := formatSafeRichInlineHTML(text); strings.TrimSpace(string(formatted)) != "" {
			return append(dst, formatted)
		}
		return dst
	}
	switch v := raw.(type) {
	case []any:
		var bullets []template.HTML
		for _, item := range v {
			if s, ok := item.(string); ok {
				bullets = appendClean(bullets, s)
			} else if item != nil {
				bullets = appendClean(bullets, fmt.Sprint(item))
			}
		}
		return bullets
	case []string:
		var bullets []template.HTML
		for _, s := range v {
			bullets = appendClean(bullets, s)
		}
		return bullets
	case string:
		lines := strings.Split(v, "\n")
		var bullets []template.HTML
		for _, line := range lines {
			trimmed := strings.TrimSpace(line)
			trimmed = strings.TrimPrefix(trimmed, "- ")
			trimmed = strings.TrimPrefix(trimmed, "* ")
			trimmed = strings.TrimPrefix(trimmed, "• ")
			bullets = appendClean(bullets, trimmed)
		}
		return bullets
	default:
		return nil
	}
}

type ResumeExperienceItem struct {
	Role     string          `json:"role"`
	Company  string          `json:"company"`
	Dates    string          `json:"dates"`
	Location string          `json:"location"`
	Bullets  []template.HTML `json:"bullets"`
}

func (e *ResumeExperienceItem) UnmarshalJSON(data []byte) error {
	type Alias ResumeExperienceItem
	var aux struct {
		Alias
		Title   string `json:"title"`
		Bullets any    `json:"bullets"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*e = ResumeExperienceItem(aux.Alias)
	if e.Role == "" && aux.Title != "" {
		e.Role = aux.Title
	}
	if aux.Bullets != nil {
		e.Bullets = parseBullets(aux.Bullets)
	}
	return nil
}

type ResumeProjectItem struct {
	Title     string          `json:"title"`
	TechStack string          `json:"techStack"`
	GithubURL string          `json:"githubUrl"`
	LiveURL   string          `json:"liveUrl"`
	Bullets   []template.HTML `json:"bullets"`
}

func (p *ResumeProjectItem) UnmarshalJSON(data []byte) error {
	type Alias ResumeProjectItem
	var aux struct {
		Alias
		Name      string `json:"name"`
		Project   string `json:"project"`
		GitHub    string `json:"github"`
		GitHubURL string `json:"githubURL"`
		Live      string `json:"live"`
		LiveURL   string `json:"liveURL"`
		DemoURL   string `json:"demoUrl"`
		Bullets   any    `json:"bullets"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*p = ResumeProjectItem(aux.Alias)
	if p.Title == "" {
		if aux.Name != "" {
			p.Title = aux.Name
		} else if aux.Project != "" {
			p.Title = aux.Project
		}
	}
	if p.GithubURL == "" {
		if aux.GitHubURL != "" {
			p.GithubURL = aux.GitHubURL
		} else if aux.GitHub != "" {
			p.GithubURL = aux.GitHub
		}
	}
	if p.LiveURL == "" {
		if aux.LiveURL != "" {
			p.LiveURL = aux.LiveURL
		} else if aux.Live != "" {
			p.LiveURL = aux.Live
		} else if aux.DemoURL != "" {
			p.LiveURL = aux.DemoURL
		}
	}
	if aux.Bullets != nil {
		p.Bullets = parseBullets(aux.Bullets)
	}
	return nil
}

type ResumeEducationItem struct {
	Degree      string `json:"degree"`
	Institution string `json:"institution"`
	Dates       string `json:"dates"`
	Location    string `json:"location"`
	Details     string `json:"details"`
}

func (e *ResumeEducationItem) UnmarshalJSON(data []byte) error {
	type Alias ResumeEducationItem
	var aux struct {
		Alias
		School     string `json:"school"`
		University string `json:"university"`
		College    string `json:"college"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*e = ResumeEducationItem(aux.Alias)
	if e.Institution == "" {
		if aux.School != "" {
			e.Institution = aux.School
		} else if aux.University != "" {
			e.Institution = aux.University
		} else if aux.College != "" {
			e.Institution = aux.College
		}
	}
	return nil
}

type ResumeCertificationItem struct {
	Title  string `json:"title"`
	Issuer string `json:"issuer"`
}

func (c *ResumeCertificationItem) UnmarshalJSON(data []byte) error {
	type Alias ResumeCertificationItem
	var aux struct {
		Alias
		Name string `json:"name"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*c = ResumeCertificationItem(aux.Alias)
	if c.Title == "" && aux.Name != "" {
		c.Title = aux.Name
	}
	return nil
}

// Rich HTML helpers for embedded Go templates (guarantees balanced <strong> only, never raw escaped tags)
func (r ResumeStructuredData) SummaryHTML() template.HTML {
	return formatSafeRichInlineHTML(r.Summary)
}

func (s ResumeSkillGroup) ItemsHTML() template.HTML {
	return formatSafeRichInlineHTML(s.Items)
}

func (p ResumeProjectItem) TechStackHTML() template.HTML {
	return formatSafeRichInlineHTML(p.TechStack)
}

func (e ResumeEducationItem) DetailsHTML() template.HTML {
	return formatSafeRichInlineHTML(e.Details)
}

// Sanitize normalizes every field in ResumeStructuredData, stripping accidental HTML/placeholder strings.
func (r *ResumeStructuredData) Sanitize() {
	if r == nil {
		return
	}
	r.FullName = stripAllHTMLAndMarkdown(r.FullName)
	r.JobTitle = stripAllHTMLAndMarkdown(r.JobTitle)
	r.Location = stripAllHTMLAndMarkdown(r.Location)
	r.Phone = stripAllHTMLAndMarkdown(r.Phone)
	r.Email = stripAllHTMLAndMarkdown(r.Email)
	r.LinkedIn = extractCleanURL(r.LinkedIn)
	r.GitHub = extractCleanURL(r.GitHub)
	r.Portfolio = extractCleanURL(r.Portfolio)
	r.Summary = strings.TrimSpace(reDangerousBlockTag.ReplaceAllString(unescapeHTMLLoop(r.Summary), ""))
	if isSchemaPlaceholder(r.Summary) {
		r.Summary = ""
	}

	var cleanCustom []ResumeCustomLink
	for _, cl := range r.CustomLinks {
		cl.Title = stripAllHTMLAndMarkdown(cl.Title)
		cl.URL = extractCleanURL(cl.URL)
		if cl.URL != "" {
			if cl.Title == "" {
				cl.Title = "Profile"
			}
			cleanCustom = append(cleanCustom, cl)
		}
	}
	r.CustomLinks = cleanCustom

	var cleanSkills ResumeSkillList
	for _, sg := range r.Skills {
		sg.Category = stripAllHTMLAndMarkdown(sg.Category)
		catLow := strings.ToLower(strings.TrimSpace(sg.Category))
		if strings.Contains(catLow, "mandatory") || strings.Contains(catLow, "jd requirement") || strings.Contains(catLow, "job requirement") {
			continue
		}
		sg.Items = strings.TrimSpace(string(formatSafeRichInlineHTML(sg.Items)))
		// Store stripped plain+strong? No, store cleaned source or keep bold markers — wait: if Items already got escaped via formatSafeRichInlineHTML, keep unescaped clean text in sg.Items and let ItemsHTML render <strong>!
		sg.Items = reAnyHTMLTag.ReplaceAllString(unescapeHTMLLoop(sg.Items), "")
		sg.Items = cleanBulletText(sg.Items)
		if strings.TrimSpace(sg.Items) != "" {
			if sg.Category == "" {
				sg.Category = "Technical Skills"
			}
			cleanSkills = append(cleanSkills, sg)
		}
	}
	r.Skills = cleanSkills

	var cleanExp []ResumeExperienceItem
	for _, ex := range r.Experience {
		ex.Role = stripAllHTMLAndMarkdown(ex.Role)
		ex.Company = stripAllHTMLAndMarkdown(ex.Company)
		ex.Dates = stripAllHTMLAndMarkdown(ex.Dates)
		ex.Location = stripAllHTMLAndMarkdown(ex.Location)
		var cleanBullets []template.HTML
		for _, b := range ex.Bullets {
			if formatted := formatSafeRichInlineHTML(string(b)); strings.TrimSpace(string(formatted)) != "" {
				cleanBullets = append(cleanBullets, formatted)
			}
		}
		ex.Bullets = cleanBullets
		if ex.Role != "" || ex.Company != "" || len(ex.Bullets) > 0 {
			cleanExp = append(cleanExp, ex)
		}
	}
	r.Experience = cleanExp

	var cleanProj []ResumeProjectItem
	for _, pr := range r.Projects {
		pr.Title = stripAllHTMLAndMarkdown(pr.Title)
		pr.TechStack = strings.TrimSpace(cleanBulletText(reAnchorWithInnerText.ReplaceAllString(unescapeHTMLLoop(pr.TechStack), "$1")))
		pr.GithubURL = extractCleanURL(pr.GithubURL)
		pr.LiveURL = extractCleanURL(pr.LiveURL)
		var cleanBullets []template.HTML
		for _, b := range pr.Bullets {
			if formatted := formatSafeRichInlineHTML(string(b)); strings.TrimSpace(string(formatted)) != "" {
				cleanBullets = append(cleanBullets, formatted)
			}
		}
		pr.Bullets = cleanBullets
		if pr.Title != "" || len(pr.Bullets) > 0 {
			cleanProj = append(cleanProj, pr)
		}
	}
	r.Projects = cleanProj

	var cleanEdu []ResumeEducationItem
	for _, ed := range r.Education {
		ed.Degree = stripAllHTMLAndMarkdown(ed.Degree)
		ed.Institution = stripAllHTMLAndMarkdown(ed.Institution)
		ed.Dates = stripAllHTMLAndMarkdown(ed.Dates)
		ed.Location = stripAllHTMLAndMarkdown(ed.Location)
		ed.Details = strings.TrimSpace(cleanBulletText(unescapeHTMLLoop(ed.Details)))
		if ed.Degree != "" || ed.Institution != "" {
			cleanEdu = append(cleanEdu, ed)
		}
	}
	r.Education = cleanEdu

	var cleanCert []ResumeCertificationItem
	for _, ct := range r.Certifications {
		ct.Title = stripAllHTMLAndMarkdown(ct.Title)
		ct.Issuer = stripAllHTMLAndMarkdown(ct.Issuer)
		if ct.Title != "" && ct.Issuer != "" {
			lowTitle := strings.ToLower(ct.Title)
			lowIssuer := strings.ToLower(ct.Issuer)
			for _, sep := range []string{" — ", " - ", " – ", ", "} {
				if strings.HasSuffix(lowTitle, sep+lowIssuer) {
					ct.Title = strings.TrimSpace(ct.Title[:len(ct.Title)-len(sep+ct.Issuer)])
					break
				}
			}
			if strings.EqualFold(ct.Title, ct.Issuer) {
				ct.Issuer = ""
			}
		}
		if ct.Title != "" {
			cleanCert = append(cleanCert, ct)
		}
	}
	r.Certifications = cleanCert
}

// HasSubstantiveContent verifies the resume data actually contains real resume sections (not an empty shell).
func (r *ResumeStructuredData) HasSubstantiveContent() bool {
	if r == nil {
		return false
	}
	hasContent := len(r.Experience) > 0 || len(r.Projects) > 0 || len(r.Skills) > 0 || len(r.Education) > 0
	return hasContent && (r.FullName != "" || r.Summary != "" || len(r.Experience) > 0 || len(r.Skills) > 0)
}

type ResumeStructuredData struct {
	FullName       string                    `json:"fullName"`
	JobTitle       string                    `json:"jobTitle"`
	Location       string                    `json:"location"`
	Phone          string                    `json:"phone"`
	Email          string                    `json:"email"`
	LinkedIn       string                    `json:"linkedIn"`
	GitHub         string                    `json:"github"`
	Portfolio      string                    `json:"portfolio"`
	CustomLinks    []ResumeCustomLink        `json:"customLinks"`
	Summary        string                    `json:"summary"`
	Skills         ResumeSkillList           `json:"skills"`
	Experience     []ResumeExperienceItem    `json:"experience"`
	Projects       []ResumeProjectItem       `json:"projects"`
	Education      []ResumeEducationItem     `json:"education"`
	Certifications []ResumeCertificationItem `json:"certifications"`
}

type ImproveResume struct {
	ChangesMade        string                `json:"changesMade"`
	ImprovedResumeHTML string                `json:"improvedResumeHTML"`
	ImprovedResumeData *ResumeStructuredData `json:"improvedResumeData,omitempty"`
}

func (ir *ImproveResume) UnmarshalJSON(data []byte) error {
	type Alias ImproveResume
	var aux struct {
		Alias
		ChangesRaw     any                   `json:"changesMade"`
		ResumeDataAlt1 *ResumeStructuredData `json:"improved_resume_data"`
		ResumeDataAlt2 *ResumeStructuredData `json:"resumeData"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*ir = ImproveResume(aux.Alias)
	if ir.ImprovedResumeData == nil {
		if aux.ResumeDataAlt1 != nil {
			ir.ImprovedResumeData = aux.ResumeDataAlt1
		} else if aux.ResumeDataAlt2 != nil {
			ir.ImprovedResumeData = aux.ResumeDataAlt2
		}
	}
	switch v := aux.ChangesRaw.(type) {
	case string:
		ir.ChangesMade = stripAllHTMLAndMarkdown(v)
	case []any:
		var lines []string
		for _, item := range v {
			if s := stripAllHTMLAndMarkdown(fmt.Sprint(item)); s != "" {
				lines = append(lines, "• "+s)
			}
		}
		ir.ChangesMade = strings.Join(lines, "\n")
	}
	return nil
}

type CompleteResponse struct {
	MatchScore         int                   `json:"matchScore"`
	MatchedSkills      []string              `json:"matchedSkills"`
	MissingSkills      []string              `json:"missingSkills"`
	ExperienceLevel    string                `json:"experienceLevel"`
	Strengths          []string              `json:"strengths"`
	Improvements       []string              `json:"improvements"`
	PossibleQuestions  []string              `json:"possibleQuestions"`
	FinalVerdict       string                `json:"finalVerdict"`
	ChangesMade        string                `json:"changesMade,omitempty"`
	ImprovedResumeHTML string                `json:"improvedResumeHTML"`
	ImprovedResumeData *ResumeStructuredData `json:"improvedResumeData,omitempty"`
}

func (cr *CompleteResponse) UnmarshalJSON(data []byte) error {
	type Alias CompleteResponse
	var aux struct {
		Alias
		ChangesRaw     any                   `json:"changesMade"`
		ResumeDataAlt1 *ResumeStructuredData `json:"improved_resume_data"`
		ResumeDataAlt2 *ResumeStructuredData `json:"resumeData"`
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	*cr = CompleteResponse(aux.Alias)
	if cr.ImprovedResumeData == nil {
		if aux.ResumeDataAlt1 != nil {
			cr.ImprovedResumeData = aux.ResumeDataAlt1
		} else if aux.ResumeDataAlt2 != nil {
			cr.ImprovedResumeData = aux.ResumeDataAlt2
		}
	}
	switch v := aux.ChangesRaw.(type) {
	case string:
		cr.ChangesMade = stripAllHTMLAndMarkdown(v)
	case []any:
		var lines []string
		for _, item := range v {
			if s := stripAllHTMLAndMarkdown(fmt.Sprint(item)); s != "" {
				lines = append(lines, "• "+s)
			}
		}
		cr.ChangesMade = strings.Join(lines, "\n")
	}
	return nil
}

type ResponseObject struct {
	Data      any     `json:"data"`
	PdfBase64 *string `json:"pdfBase64,omitempty"`
}

type QuestionAnswer struct {
	Question   string `json:"question" bson:"question"`
	Answer     string `json:"answer" bson:"answer"`
	Difficulty string `json:"difficulty,omitempty" bson:"difficulty,omitempty"`
}

type EvaluateAllAnswersRequest struct {
	Answers             []QuestionAnswer `json:"answers"`
	NoRepeatedQuestions *bool            `json:"noRepeatedQuestions,omitempty"`
	ClientID            string           `json:"clientId,omitempty"`
}

type EvaluateAllAnswersResponse struct {
	Question    string `json:"question" bson:"question"`
	Answer      string `json:"answer" bson:"answer"`
	Score       int    `json:"score" bson:"score"`
	Feedback    string `json:"feedback" bson:"feedback"`
	IdealAnswer string `json:"idealAnswer,omitempty" bson:"idealAnswer,omitempty"`
	HowToAnswer string `json:"howToAnswer,omitempty" bson:"howToAnswer,omitempty"`
	Difficulty  string `json:"difficulty,omitempty" bson:"difficulty,omitempty"`
}

func (e *EvaluateAllAnswersResponse) UnmarshalJSON(data []byte) error {
	type Alias EvaluateAllAnswersResponse
	aux := struct {
		*Alias
		AltIdeal1 string `json:"ideal_answer"`
		AltIdeal2 string `json:"modelAnswer"`
		AltIdeal3 string `json:"model_answer"`
		AltHow1   string `json:"how_to_answer"`
		AltHow2   string `json:"strategy"`
		AltHow3   string `json:"howTo"`
	}{
		Alias: (*Alias)(e),
	}
	if err := json.Unmarshal(data, &aux); err != nil {
		return err
	}
	if e.IdealAnswer == "" {
		if aux.AltIdeal1 != "" {
			e.IdealAnswer = aux.AltIdeal1
		} else if aux.AltIdeal2 != "" {
			e.IdealAnswer = aux.AltIdeal2
		} else if aux.AltIdeal3 != "" {
			e.IdealAnswer = aux.AltIdeal3
		}
	}
	if e.HowToAnswer == "" {
		if aux.AltHow1 != "" {
			e.HowToAnswer = aux.AltHow1
		} else if aux.AltHow2 != "" {
			e.HowToAnswer = aux.AltHow2
		} else if aux.AltHow3 != "" {
			e.HowToAnswer = aux.AltHow3
		}
	}
	return nil
}

type EvaluateAllAnswersWrapper struct {
	Evaluations []EvaluateAllAnswersResponse `json:"evaluations"`
}

type FullEvaluationResponse struct {
	Evaluations []EvaluateAllAnswersResponse `json:"evaluations"`
	PdfBase64   *string                      `json:"pdfBase64,omitempty"`
}

type ErrorResponse struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type HealthResponse struct {
	Status             string `json:"status"`
	Message            string `json:"message"`
	Maintenance        bool   `json:"maintenance,omitempty"`
	MaintenanceMessage string `json:"maintenanceMessage,omitempty"`
}

type TopicInterviewRequest struct {
	Topics              string   `json:"topics"`
	Easy                int      `json:"easy,omitempty"`
	Medium              int      `json:"medium,omitempty"`
	Hard                int      `json:"hard,omitempty"`
	Scenario            int      `json:"scenario,omitempty"`
	Impossible          int      `json:"impossible,omitempty"`
	ExcludedQuestions   []string `json:"excludedQuestions,omitempty"`
	NoRepeatedQuestions *bool    `json:"noRepeatedQuestions,omitempty"`
	ClientID            string   `json:"clientId,omitempty"`
}

type TopicInterviewResponse struct {
	PossibleQuestions    []string `json:"possibleQuestions"`
	QuestionDifficulties []string `json:"questionDifficulties,omitempty"`
}

type AdaptiveQuestionsRequest struct {
	Context             string           `json:"context"` // Topics or resume/JD context
	Batch               int              `json:"batch"`   // 1 (after Q5) or 2 (after Q10)
	Answers             []QuestionAnswer `json:"answers"` // Prior 5 Q&A pairs
	ExcludedQuestions   []string         `json:"excludedQuestions,omitempty"`
	NoRepeatedQuestions *bool            `json:"noRepeatedQuestions,omitempty"`
	ClientID            string           `json:"clientId,omitempty"`
}

type AdaptiveQuestionsResponse struct {
	PossibleQuestions []string `json:"possibleQuestions"`
}

type ExtractedFileQuestions struct {
	Filename       string   `json:"filename"`
	QuestionsCount int      `json:"questionsCount"`
	Questions      []string `json:"questions"`
}

type ExtractQuestionsResponse struct {
	Files        []ExtractedFileQuestions `json:"files"`
	AllQuestions []string                 `json:"allQuestions"`
	TotalCount   int                      `json:"totalCount"`
}

type StrictSession struct {
	ID                   string         `json:"id" bson:"id"`
	RoomName             string         `json:"roomName,omitempty" bson:"roomName,omitempty"`
	Title                string         `json:"title" bson:"title"`
	Topics               string         `json:"topics" bson:"topics"`
	Questions            []string       `json:"questions" bson:"questions"`
	QuestionDifficulties []string       `json:"questionDifficulties,omitempty" bson:"questionDifficulties,omitempty"`
	DSAProblems          []DSAProblem   `json:"dsaProblems,omitempty" bson:"dsaProblems,omitempty"`
	QuestionTimers       map[string]int `json:"questionTimers" bson:"questionTimers"`
	StrictMode           bool           `json:"strictMode" bson:"strictMode"`
	RequireCamera        bool           `json:"requireCamera" bson:"requireCamera"`
	RequireOTP           bool           `json:"requireOtp" bson:"requireOtp"`
	MaxCandidates        int            `json:"maxCandidates" bson:"maxCandidates"` // Max allowed candidates (default 100)
	ActiveAfter          int64          `json:"activeAfter" bson:"activeAfter"`     // epoch milliseconds
	CreatedAt            int64          `json:"createdAt" bson:"createdAt"`
	MaxWarnings          int            `json:"maxWarnings" bson:"maxWarnings"`
	CreatedBy            string         `json:"createdBy,omitempty" bson:"createdBy,omitempty"`
}

type StrictSessionResponse struct {
	Success            bool          `json:"success"`
	IsActive           bool          `json:"isActive"`
	Session            StrictSession `json:"session"`
	ServerTime         int64         `json:"serverTime"`
	SecondsUntilActive int64         `json:"secondsUntilActive"`
	CandidateCount     int           `json:"candidateCount"`
	IsFull             bool          `json:"isFull"`
}

type AdminLoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type AdminLoginResponse struct {
	Success   bool   `json:"success"`
	Token     string `json:"token,omitempty"`
	UserToken string `json:"userToken,omitempty"`
	Role      string `json:"role,omitempty"`
	Message   string `json:"message,omitempty"`
}

type CandidateSubmission struct {
	ID             string                       `json:"id" bson:"id"`
	SessionID      string                       `json:"sessionId" bson:"sessionId"`
	CandidateName  string                       `json:"candidateName" bson:"candidateName"`
	CandidateEmail string                       `json:"candidateEmail,omitempty" bson:"candidateEmail,omitempty"`
	Answers        []QuestionAnswer             `json:"answers" bson:"answers"`
	Evaluations    []EvaluateAllAnswersResponse `json:"evaluations,omitempty" bson:"evaluations,omitempty"`
	AverageScore   float64                      `json:"averageScore" bson:"averageScore"`
	TabWarnings    int                          `json:"tabWarnings" bson:"tabWarnings"`
	Status         string                       `json:"status" bson:"status"` // "completed" or "terminated_proctor_violation"
	SubmittedAt    int64                        `json:"submittedAt" bson:"submittedAt"`
}

type StrictSendOTPRequest struct {
	SessionID string `json:"sessionId"`
	Email     string `json:"email"`
	Name      string `json:"name"`
}

type StrictSendOTPResponse struct {
	Success        bool   `json:"success"`
	Message        string `json:"message"`
	ResendCooldown int    `json:"resendCooldown,omitempty"`
}

type StrictVerifyOTPRequest struct {
	SessionID string `json:"sessionId"`
	Email     string `json:"email"`
	Code      string `json:"code"`
}

type StrictVerifyOTPResponse struct {
	Success bool   `json:"success"`
	Message string `json:"message"`
}

// -------------------------------------------------------------
// User Authentication & Cloud Anti-Repetition Models
// -------------------------------------------------------------

// Role constants
const (
	RoleGod   = "god"
	RoleAdmin = "admin"
	RoleUser  = "user"
)

type User struct {
	ID                     string       `json:"id" bson:"id"`
	Email                  string       `json:"email" bson:"email"`
	Name                   string       `json:"name" bson:"name"`
	Avatar                 string       `json:"avatar,omitempty" bson:"avatar,omitempty"`
	ResumePhone            string        `json:"resumePhone,omitempty" bson:"resumePhone,omitempty"`
	ResumeLinkedIn         string        `json:"resumeLinkedIn,omitempty" bson:"resumeLinkedIn,omitempty"`
	ResumeGitHub           string        `json:"resumeGitHub,omitempty" bson:"resumeGitHub,omitempty"`
	ResumePortfolio        string        `json:"resumePortfolio,omitempty" bson:"resumePortfolio,omitempty"`
	ResumeCustomLinks      []ResumeLink  `json:"resumeCustomLinks,omitempty" bson:"resumeCustomLinks,omitempty"`
	ResumeProjectLinks     []ProjectLink `json:"resumeProjectLinks,omitempty" bson:"resumeProjectLinks,omitempty"`
	ResumeTemplate         string        `json:"resumeTemplate,omitempty" bson:"resumeTemplate,omitempty"`
	ResumeLinks            []ResumeLink  `json:"resumeLinks,omitempty" bson:"resumeLinks,omitempty"`
	ResumeLiveLinks        []ResumeLink  `json:"resumeLiveLinks,omitempty" bson:"resumeLiveLinks,omitempty"`
	ResumeGithubLinks      []ResumeLink  `json:"resumeGithubLinks,omitempty" bson:"resumeGithubLinks,omitempty"`
	ResumeExperience       string        `json:"resumeExperience,omitempty" bson:"resumeExperience,omitempty"`
	AuthProvider           string       `json:"authProvider" bson:"authProvider"` // "google" or "email"
	PasswordHash           string       `json:"-" bson:"passwordHash,omitempty"`
	HasPassword            bool         `json:"hasPassword" bson:"-"`
	NameCustomized         bool         `json:"-" bson:"nameCustomized,omitempty"`
	AvatarCustomized       bool         `json:"-" bson:"avatarCustomized,omitempty"`
	IsVerified             bool         `json:"isVerified" bson:"isVerified"`
	Role                   string       `json:"role" bson:"role"` // "god", "admin", "user"
	DoneQuestions          []string     `json:"doneQuestions" bson:"doneQuestions"`
	ImportedQuestions      []string     `json:"importedQuestions,omitempty" bson:"importedQuestions,omitempty"`
	LastInterviewStartedAt int64        `json:"lastInterviewStartedAt,omitempty" bson:"lastInterviewStartedAt,omitempty"`
	CodeRunsMonth          string       `json:"codeRunsMonth,omitempty" bson:"codeRunsMonth,omitempty"`
	CodeRunsCount          int          `json:"codeRunsCount,omitempty" bson:"codeRunsCount,omitempty"`
	CreatedAt              int64        `json:"createdAt" bson:"createdAt"`
	UpdatedAt              int64        `json:"updatedAt" bson:"updatedAt"`
}

type AdminRoleActionRequest struct {
	Email string `json:"email"`
}

type AdminUserItem struct {
	ID        string `json:"id"`
	Email     string `json:"email"`
	Name      string `json:"name"`
	Role      string `json:"role"`
	Avatar    string `json:"avatar,omitempty"`
	CreatedAt int64  `json:"createdAt"`
}

type ListAdminsResponse struct {
	Success bool            `json:"success"`
	God     AdminUserItem   `json:"god"`
	Admins  []AdminUserItem `json:"admins"`
}

type AuthSignupRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Name     string `json:"name"`
}

type AuthVerifyOTPRequest struct {
	Email string `json:"email"`
	Code  string `json:"code"`
}

type AuthResendOTPRequest struct {
	Email string `json:"email"`
}

type AuthLoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type GoogleAuthRequest struct {
	Credential string `json:"credential"`
}

type UpdateProfileRequest struct {
	Name               string        `json:"name"`
	Avatar             string        `json:"avatar"`
	ResumePhone        string        `json:"resumePhone"`
	ResumeLinkedIn     string        `json:"resumeLinkedIn"`
	ResumeGitHub       string        `json:"resumeGitHub"`
	ResumePortfolio    string        `json:"resumePortfolio"`
	ResumeCustomLinks  []ResumeLink  `json:"resumeCustomLinks"`
	ResumeProjectLinks []ProjectLink `json:"resumeProjectLinks"`
	ResumeTemplate     string        `json:"resumeTemplate"`
	ResumeLinks        []ResumeLink  `json:"resumeLinks,omitempty"`
	ResumeLiveLinks    []ResumeLink  `json:"resumeLiveLinks,omitempty"`
	ResumeGithubLinks  []ResumeLink  `json:"resumeGithubLinks,omitempty"`
	ResumeExperience   string        `json:"resumeExperience"`
}

type ProjectLink struct {
	Title     string `json:"title"`
	GithubURL string `json:"githubUrl"`
	LiveURL   string `json:"liveUrl"`
}

type ExtractedResumeDetails struct {
	Phone        string        `json:"phone"`
	Email        string        `json:"email"`
	LinkedIn     string        `json:"linkedIn"`
	GitHub       string        `json:"github"`
	Portfolio    string        `json:"portfolio"`
	CustomLinks  []ResumeLink  `json:"customLinks"`
	ProjectLinks []ProjectLink `json:"projectLinks"`
	Experience   string        `json:"experience"`
}

func cleanProjectLinks(projects []ProjectLink) []ProjectLink {
	clean := make([]ProjectLink, 0, len(projects))
	for _, p := range projects {
		title := strings.TrimSpace(p.Title)
		gh := strings.TrimSpace(p.GithubURL)
		live := strings.TrimSpace(p.LiveURL)
		if title == "" && gh == "" && live == "" {
			continue
		}
		if (gh != "" && !validResumeURL(gh)) || (live != "" && !validResumeURL(live)) {
			continue
		}
		clean = append(clean, ProjectLink{
			Title:     title,
			GithubURL: gh,
			LiveURL:   live,
		})
	}
	return clean
}

type ResumeLink struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

func cleanResumeLinks(links []ResumeLink) []ResumeLink {
	clean := make([]ResumeLink, 0, len(links))
	for _, link := range links {
		label, linkURL := strings.TrimSpace(link.Label), strings.TrimSpace(link.URL)
		if len(clean) < 20 && len([]rune(label)) <= 80 && len(linkURL) <= 2048 && label != "" && linkURL != "" && validResumeURL(linkURL) {
			clean = append(clean, ResumeLink{Label: label, URL: linkURL})
		}
	}
	return clean
}

func validResumeURL(raw string) bool {
	u, err := url.ParseRequestURI(strings.TrimSpace(raw))
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != ""
}

type UpdatePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

type AuthResponse struct {
	Success              bool   `json:"success"`
	Token                string `json:"token,omitempty"`
	User                 *User  `json:"user,omitempty"`
	Message              string `json:"message,omitempty"`
	RequiresVerification bool   `json:"requiresVerification,omitempty"`
	ResendCooldown       int    `json:"resendCooldown,omitempty"`
}

type UserDoneQuestionsResponse struct {
	Success   bool     `json:"success"`
	Count     int      `json:"count"`
	Questions []string `json:"questions"`
}

type AddDoneQuestionsRequest struct {
	Questions []string `json:"questions"`
}
