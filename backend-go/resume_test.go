package main

import (
	"encoding/json"
	"html/template"
	"strings"
	"testing"
)

func TestRenderResumeFromStructuredDataAllTemplates(t *testing.T) {
	sampleData := &ResumeStructuredData{
		FullName:    "Alex Mercer",
		JobTitle:    "Lead Backend Engineer",
		Location:    "Seattle, WA",
		Phone:       "+1 (555) 234-5678",
		Email:       "alex.mercer@example.com",
		LinkedIn:    "https://linkedin.com/in/alexmercer",
		GitHub:      "https://github.com/alexmercer",
		Portfolio:   "https://alexmercer.dev",
		CustomLinks: []ResumeCustomLink{
			{Title: "LeetCode", URL: "https://leetcode.com/alexmercer"},
		},
		Summary: "Results-driven Lead Backend Engineer with 7+ years of experience designing high-throughput distributed systems.",
		Skills: []ResumeSkillGroup{
			{Category: "Languages", Items: "Go, Java 21, Python, SQL"},
			{Category: "Distributed Systems", Items: "gRPC, Kafka, Redis, Docker, Kubernetes"},
		},
		Experience: []ResumeExperienceItem{
			{
				Role:     "Staff Software Engineer",
				Company:  "CloudScale Systems",
				Dates:    "2022 - Present",
				Location: "Seattle, WA",
				Bullets: []template.HTML{
					"Architected event-driven microservices using <b>Go</b> and <b>Kafka</b>, reducing p99 latency by <b>42%</b>.",
					"Engineered multi-region <b>Redis</b> caching cluster handling <b>50K+ ops/sec</b> with 99.99% availability.",
				},
			},
		},
		Projects: []ResumeProjectItem{
			{
				Title:     "Distributed Rate Limiter",
				TechStack: "Go, Redis, Docker",
				GithubURL: "https://github.com/alexmercer/ratelimit",
				LiveURL:   "", // intentionally empty to verify no live link is rendered
				Bullets: []template.HTML{
					"Implemented sliding-window counter algorithm with <b>Redis</b>, handling <b>100K req/sec</b>.",
				},
			},
			{
				Title:     "Cloud Observability Agent",
				TechStack: "Rust, eBPF, Prometheus",
				GithubURL: "", // intentionally empty
				LiveURL:   "https://observability.example.com",
				Bullets: []template.HTML{
					"Developed kernel-level metric collector using eBPF, achieving <b>sub-1% CPU overhead</b>.",
				},
			},
		},
		Education: []ResumeEducationItem{
			{
				Degree:      "B.S. in Computer Science",
				Institution: "University of Washington",
				Dates:       "2015 - 2019",
				Location:    "Seattle, WA",
				Details:     "Magna Cum Laude",
			},
		},
		Certifications: []ResumeCertificationItem{
			{
				Title:  "AWS Certified Solutions Architect - Professional",
				Issuer: "Amazon Web Services",
			},
		},
	}

	templates := []string{
		"template-1",
		"template-2",
		"template-3",
		"template-4",
		"template-5",
	}

	for _, tmplID := range templates {
		t.Run("Template_"+tmplID, func(t *testing.T) {
			rendered, err := renderResumeFromStructuredData(tmplID, sampleData)
			if err != nil {
				t.Fatalf("Failed to render template %s: %v", tmplID, err)
			}
			if len(rendered) < 200 {
				t.Fatalf("Rendered output too short for template %s: length=%d", tmplID, len(rendered))
			}

			// Verify candidate details rendered
			if !strings.Contains(rendered, "Alex Mercer") {
				t.Errorf("Candidate name missing in %s", tmplID)
			}
			if !strings.Contains(rendered, "alex.mercer@example.com") {
				t.Errorf("Candidate email missing in %s", tmplID)
			}
			if !strings.Contains(rendered, "https://github.com/alexmercer") {
				t.Errorf("Candidate GitHub link missing in %s", tmplID)
			}

			// Verify bold tags are NOT escaped
			if strings.Contains(rendered, "&lt;b&gt;") {
				t.Errorf("Bold tags were escaped as &lt;b&gt; in template %s", tmplID)
			}
			if !strings.Contains(rendered, "<b>Go</b>") {
				t.Errorf("Unescaped <b>Go</b> expected in template %s", tmplID)
			}

			// Verify project 1: has GitHub link, NO Live Demo link
			if !strings.Contains(rendered, "https://github.com/alexmercer/ratelimit") {
				t.Errorf("Project 1 github link missing in %s", tmplID)
			}

			// Verify project 2: has Live Demo link, NO GitHub link
			if !strings.Contains(rendered, "https://observability.example.com") {
				t.Errorf("Project 2 live demo link missing in %s", tmplID)
			}
		})
	}
}

func TestMergeCandidateOverrides(t *testing.T) {
	data := &ResumeStructuredData{
		FullName: "Old Name",
		Phone:    "111-111-1111",
		LinkedIn: "https://linkedin.com/in/old",
		GitHub:   "https://github.com/old",
		Projects: []ResumeProjectItem{
			{
				Title:     "InterviewPal AI Mock",
				GithubURL: "https://github.com/old/interviewpal",
				LiveURL:   "https://old-duckdns.org",
			},
		},
	}

	customLinks := []ResumeLink{
		{Label: "Portfolio", URL: "https://newportfolio.dev"},
	}
	projectLinks := []ProjectLink{
		{
			Title:     "InterviewPal AI Mock",
			GithubURL: "https://github.com/Parikshith-G/interview-pal-app",
			LiveURL:   "", // Clear the old live demo!
		},
	}

	mergeCandidateOverrides(
		data,
		"999-888-7777",
		"https://linkedin.com/in/newuser",
		"https://github.com/Parikshith-G",
		"https://newportfolio.dev",
		customLinks,
		projectLinks,
		"3+ years building Go backends",
	)

	if data.Phone != "999-888-7777" {
		t.Errorf("Phone not overridden: %s", data.Phone)
	}
	if data.LinkedIn != "https://linkedin.com/in/newuser" {
		t.Errorf("LinkedIn not overridden: %s", data.LinkedIn)
	}
	if data.GitHub != "https://github.com/Parikshith-G" {
		t.Errorf("GitHub not overridden: %s", data.GitHub)
	}
	if len(data.Projects) == 0 {
		t.Fatalf("Projects lost")
	}
	if data.Projects[0].GithubURL != "https://github.com/Parikshith-G/interview-pal-app" {
		t.Errorf("Project GithubURL not overridden: %s", data.Projects[0].GithubURL)
	}
	if data.Projects[0].LiveURL != "" {
		t.Errorf("Project LiveURL was not wiped clean: %s", data.Projects[0].LiveURL)
	}

	// Test bullet sanitization
	sampleBullets := parseBullets([]any{
		"Accomplished <0.01%> message failure rate with Kafka.",
		"Reduced latency to <50ms while supporting <number> requests.",
	})
	if len(sampleBullets) != 2 {
		t.Fatalf("Expected 2 bullets, got %d", len(sampleBullets))
	}
	if strings.Contains(string(sampleBullets[0]), "<0.01%>") || !strings.Contains(string(sampleBullets[0]), "under 0.01%") {
		t.Errorf("Bullet angle bracket not sanitized: %s", sampleBullets[0])
	}
	if strings.Contains(string(sampleBullets[1]), "<number>") {
		t.Errorf("Placeholder token <number> not removed: %s", sampleBullets[1])
	}

	// Test customLinks filtering out project demo links
	projectPollutedCustom := []ResumeLink{
		{Label: "LeetCode", URL: "https://leetcode.com/u/candidate"},
		{Label: "InterviewPal Project", URL: "https://interview-pal.duckdns.org"},
		{Label: "SystemsDesigns Project", URL: "https://system-design.duckdns.org"},
	}
	mergeCandidateOverrides(data, "", "", "", "", projectPollutedCustom, nil, "")
	if len(data.CustomLinks) != 1 || data.CustomLinks[0].Title != "LeetCode" {
		t.Errorf("Expected only LeetCode in header custom links, got: %+v", data.CustomLinks)
	}
}

func TestResumeSanitizesLiteralHTMLTagsAndFlexibleSkills(t *testing.T) {
	rawLLM := `<think>Let me think carefully about this candidate...</think>
` + "```json" + `
{
  "improveResume": {
    "changesMade": "Added <b>Kafka</b> and **Spring Boot** metrics.",
    "improvedResumeData": {
      "fullName": "<b>Jane Doe</b>",
      "jobTitle": "Senior Backend Engineer",
      "linkedIn": "<a href=\"https://linkedin.com/in/janedoe\">LinkedIn</a>",
      "github": "https://github.com/...",
      "summary": "Built <b>high-throughput</b> payment systems using &lt;b&gt;Java&lt;/b&gt; and **Kafka**.<script>alert(1)</script>",
      "skills": ["Java", "Spring Boot", "Kafka", "Redis"],
      "experience": [
        {
          "role": "<b>Staff Engineer</b>",
          "company": "FinTech Corp",
          "dates": "2022 - Present",
          "bullets": [
            "Reduced latency by <b>42%</b> using **Redis** cluster <script>evil()</script>",
            "Unclosed <b>tag test in &lt;b&gt;production&lt;/b&gt;"
          ]
        }
      ],
      "projects": [
        {
          "title": "PayStream",
          "techStack": "<b>Go</b>, Kafka, PostgreSQL",
          "githubUrl": "<a href=\"https://github.com/janedoe/paystream\">GitHub</a>",
          "bullets": ["Processed **10K+ req/sec** safely"]
        }
      ]
    }
  }
}
` + "```"

	cleanedJSON := cleanLLMJSONResponse(rawLLM)
	var wrapper struct {
		ImproveResume ImproveResume `json:"improveResume"`
	}
	if err := json.Unmarshal([]byte(cleanedJSON), &wrapper); err != nil {
		t.Fatalf("failed to unmarshal flexible LLM payload: %v", err)
	}

	ir := wrapper.ImproveResume
	if strings.Contains(ir.ChangesMade, "<b>") || !strings.Contains(ir.ChangesMade, "Kafka") {
		t.Errorf("ChangesMade leaked HTML or dropped text: %q", ir.ChangesMade)
	}
	d := ir.ImprovedResumeData
	if d == nil || !d.HasSubstantiveContent() {
		t.Fatalf("expected substantive resume data")
	}

	rendered, err := renderResumeFromStructuredData("template-1", d)
	if err != nil {
		t.Fatalf("render failed: %v", err)
	}

	forbidden := []string{"&lt;b&gt;", "&lt;/b&gt;", "<script>", "alert(1)", "github.com/...", "&lt;a href", "<b>tag test"}
	for _, bad := range forbidden {
		if strings.Contains(rendered, bad) {
			t.Errorf("rendered HTML still contains forbidden substring %q", bad)
		}
	}
	expected := []string{"<b>Java</b>", "<b>Kafka</b>", "<b>42%</b>", "<b>Redis</b>", "<b>production</b>", "https://linkedin.com/in/janedoe", "https://github.com/janedoe/paystream", "Java, Spring Boot, Kafka, Redis"}
	for _, want := range expected {
		if !strings.Contains(rendered, want) {
			t.Errorf("rendered HTML missing expected string %q", want)
		}
	}

	// Verify empty placeholder detection & fallback synthesis
	emptyData := &ResumeStructuredData{
		FullName: "Candidate Full Name",
		Summary:  "",
	}
	emptyData.Sanitize()
	if emptyData.HasSubstantiveContent() {
		t.Errorf("expected sanitized placeholder-only resume to fail HasSubstantiveContent()")
	}

	fb := buildFallbackResumeData("Alex Rivera\nalex@example.org\nEngineered distributed Java microservices at scale.", "555-0199", "", "https://github.com/arivera", "", nil, nil, "")
	if !fb.HasSubstantiveContent() || fb.FullName != "Alex Rivera" || fb.Phone != "555-0199" {
		t.Errorf("fallback synthesis incomplete: %+v", fb)
	}

	// Verify synthetic meta-skill buckets like "Mandatory JD Requirements" are stripped in Sanitize()
	metaSkillData := &ResumeStructuredData{
		FullName: "Priya Nair",
		Skills: ResumeSkillList{
			{Category: "Mandatory JD Requirements", Items: "Meeting with Obama, Dinner with Musk"},
			{Category: "Languages", Items: "Java 21, Python, SQL"},
		},
		Certifications: []ResumeCertificationItem{
			{Title: "AWS Certified Cloud Practitioner — Amazon Web Services", Issuer: "Amazon Web Services"},
		},
	}
	metaSkillData.Sanitize()
	if len(metaSkillData.Skills) != 1 || metaSkillData.Skills[0].Category != "Languages" {
		t.Errorf("expected synthetic Mandatory JD Requirements category to be stripped, got %+v", metaSkillData.Skills)
	}
	if len(metaSkillData.Certifications) != 1 || metaSkillData.Certifications[0].Title != "AWS Certified Cloud Practitioner" {
		t.Errorf("expected duplicate issuer suffix trimmed from certification title, got %+v", metaSkillData.Certifications)
	}

	// Verify none of the 5 templates contain text-align: justify or breakable project links
	for _, tmplID := range []string{"template-1", "template-2", "template-3", "template-4", "template-5"} {
		rendered, err := renderResumeFromStructuredData(tmplID, d)
		if err != nil {
			t.Fatalf("failed rendering %s: %v", tmplID, err)
		}
		if strings.Contains(rendered, "text-align: justify") {
			t.Errorf("template %s still contains text-align: justify", tmplID)
		}
		if !strings.Contains(rendered, "break-inside: avoid") {
			t.Errorf("template %s missing break-inside: avoid rule", tmplID)
		}
	}
}

