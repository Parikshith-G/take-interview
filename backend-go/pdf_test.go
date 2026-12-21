package main

import (
	"strings"
	"testing"
)

func TestPdfQuestionExtraction(t *testing.T) {
	sampleText := `Distributed Systems & Go Interview
Topics: Go, Concurrency, Caching
Generated on: Oct 2, 2026 | Total Questions: 3
 Q1. [MEDIUM] Time: 90s Explain the differences between optimistic locking and pessimistic locking with practical code examples.
 Q2. [MEDIUM] Time: 90s How do Goroutines achieve cooperative multitasking under the Go runtime scheduler M:N model?
 Q3. [MEDIUM] Time: 90s Design a low-latency caching tier using Redis clusters with write-behind replication.
InterviewPal AI - Assessment Questions
Page 1 of 1`

	qs := extractQuestionsFromPdfText(sampleText)
	t.Logf("Extracted %d questions from sample text:", len(qs))
	for i, q := range qs {
		t.Logf("  Q%d: %s", i+1, q)
	}

	if len(qs) != 3 {
		t.Errorf("Expected 3 questions, got %d", len(qs))
	}
}

func TestSanitizeAndFormatResumeHTML(t *testing.T) {
	rawHTML := `<!DOCTYPE html><html><head><style>@page{size:A4;margin:15mm}body{font-family:Arial;}</style></head><body>
<h1>JANE DOE</h1>
<p>LinkedIn: https://www.linkedin.com/in/janedoe/ GitHub: https://github.com/janedoe/</p>
<p>Portfolio: <a href="https://janedoe.example.com/portfolio/">https://janedoe.example.com/portfolio/</a></p>
<p>InterviewPal: https://interview-pal.example.com/</p>
<h2>PROJECTS</h2>
<p><a href="https://demo.example.com">Live Demo</a></p>
</body></html>`

	cleaned := sanitizeAndFormatResumeHTML(rawHTML)
	t.Logf("Cleaned HTML:\n%s", cleaned)

	if !strings.Contains(cleaned, `style="color: #0b57d0`) {
		t.Errorf("Expected blue color style in cleaned HTML")
	}
	if strings.Contains(cleaned, `LinkedIn: https://`) {
		t.Errorf("Raw URL LinkedIn string was not transformed")
	}
	if !strings.Contains(cleaned, `>LinkedIn</a>`) {
		t.Errorf("Expected LinkedIn anchor text")
	}
	if !strings.Contains(cleaned, `margin: 8mm 10mm;`) {
		t.Errorf("Expected tightened page margins for 2-page fit")
	}
}

func TestParseResumeDetailsFromText(t *testing.T) {
	sampleText := `JANE DOE
San Francisco, CA +1 (555) 019-2834 jane.doe@example.com
LinkedIn: https://www.linkedin.com/in/janedoe/
GitHub: https://github.com/janedoe/
Portfolio: https://janedoe.github.io/portfolio/
LeetCode: https://leetcode.com/u/janedoe
YouTube: https://www.youtube.com/@janedoe
PROFESSIONAL SUMMARY
Senior Software Engineer with 5+ years of experience in distributed systems.
TECHNICAL SKILLS
Languages: Go, Python, SQL
PROJECTS
InterviewPal — AI Mock Interview Tool Live Demo
Developed full-stack platform.
Theater Management System GitHub
Designed inventory management.`

	details := parseResumeDetailsFromText(sampleText)
	if details.LinkedIn != "https://www.linkedin.com/in/janedoe" {
		t.Errorf("Unexpected LinkedIn: %s", details.LinkedIn)
	}
	if details.GitHub != "https://github.com/janedoe/" {
		t.Errorf("Unexpected GitHub: %s", details.GitHub)
	}
	if len(details.CustomLinks) == 0 {
		t.Errorf("Expected custom links to be extracted")
	}
}
