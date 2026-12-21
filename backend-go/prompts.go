package main

import (
	"fmt"
	"strings"
)

func formatResumeContactDetails(phone, linkedIn, github, portfolio string, customLinks []ResumeLink, projectLinks []ProjectLink, experience string) string {
	var sections []string

	phone = strings.TrimSpace(phone)
	linkedIn = strings.TrimSpace(linkedIn)
	github = strings.TrimSpace(github)
	portfolio = strings.TrimSpace(portfolio)
	cleanCustom := cleanResumeLinks(customLinks)
	cleanProjects := cleanProjectLinks(projectLinks)

	var profileLines []string
	if phone != "" {
		profileLines = append(profileLines, "Phone: "+phone)
	}
	if linkedIn != "" {
		profileLines = append(profileLines, "LinkedIn: "+linkedIn)
	}
	if github != "" {
		profileLines = append(profileLines, "GitHub Profile: "+github)
	}
	if portfolio != "" {
		profileLines = append(profileLines, "Portfolio: "+portfolio)
	}
	for _, cl := range cleanCustom {
		profileLines = append(profileLines, cl.Label+": "+cl.URL)
	}

	if len(profileLines) > 0 {
		sections = append(sections,
			"CANDIDATE CONTACT DETAILS & PROFILE LINKS (TOP HEADER OVERRIDES / ADDITIONS):\n"+
				strings.Join(profileLines, "\n")+
				"\nHEADER FORMATTING RULE: Populate plain string values in the JSON fields (linkedIn, github, portfolio, customLinks[].url as raw https:// URLs). Do NOT put HTML <a> or <b> tags inside JSON fields, and do NOT put project links in customLinks!\n")
	}

	if len(cleanProjects) > 0 {
		var projLines []string
		for _, p := range cleanProjects {
			var lineParts []string
			if p.Title != "" {
				lineParts = append(lineParts, "Project: "+p.Title)
			}
			if p.GithubURL != "" {
				lineParts = append(lineParts, "GitHub: "+p.GithubURL)
			} else {
				lineParts = append(lineParts, "NO GitHub Link provided (STRICTLY PROHIBITED: set githubUrl to \"\")")
			}
			if p.LiveURL != "" {
				lineParts = append(lineParts, "Live Link: "+p.LiveURL)
			} else {
				lineParts = append(lineParts, "NO Live Link provided (STRICTLY PROHIBITED: set liveUrl to \"\" and discard any older URL from the resume PDF)")
			}
			projLines = append(projLines, "- "+strings.Join(lineParts, " | "))
		}
		sections = append(sections,
			"PROJECT LINKS (GITHUB & LIVE DEMOS - ATTACH ONLY UNDER projects[]):\n"+
				strings.Join(projLines, "\n")+
				"\nSTRICT OVERRIDE & ZERO-OLD-LINK MANDATE:\n"+
				"1. The project URLs above STRICTLY OVERRIDE any URLs found in the resume PDF text!\n"+
				"2. DO NOT invent or carry over old duckdns/demo URLs from the resume PDF for these projects!\n"+
				"3. Set \"githubUrl\" and \"liveUrl\" to plain https:// strings only when explicitly provided above; otherwise set them to \"\". Never include HTML <a> tags in JSON values.\n")
	}

	if exp := strings.TrimSpace(experience); exp != "" {
		sections = append(sections,
			"=======================================================================\n"+
				"CANDIDATE PROFILE EMPHASIS & CUSTOM CONTEXT (HIGHEST PRIORITY OVER OLD RESUME):\n"+
				exp+
				"\n-----------------------------------------------------------------------\n"+
				"NATURAL PROFILE & TECH STACK ALIGNMENT INSTRUCTIONS:\n"+
				"1. The candidate's stated experience and specified technologies above represent their true, current expertise and target profile.\n"+
				"2. Frame technical skills and engineering achievements around their stated stack rather than outdated legacy technologies from the uploaded resume text.\n"+
				"3. TECHNICAL SKILLS: Place relevant programming languages, frameworks, and tools inside standard engineering skill categories (Languages, Frameworks & Full Stack, Backend & Distributed Systems, Databases & Storage, Cloud & DevOps, AI & ML).\n"+
				"4. 100% COVERAGE OF EVERY REQUESTED PROOF & NON-DESTRUCTIVE PRESERVATION: Check EVERY single requirement, event, degree, discovery, or custom proof stated in the Job Description or Candidate Profile—even unusual or non-technical ones (e.g., meeting Elon Musk, dining with Barack Obama, Master's in Psychology, capturing/documenting wildlife species, discovering exact counts like 2 fossils and 2 meteorites). You MUST include ALL of them clearly so zero requested items are dropped (gracefully fixing spelling typos such as 'pyycology' -> 'Psychology', 'discoverrer' -> 'Discoverer', 'metiorieres' -> 'Meteorites' while keeping exact counts and facts). Weave interpersonal highlights casually into 'summary' and APPEND non-engineering credentials, fieldwork, or discoveries cleanly inside 'certifications' alongside ALL original technical certifications—NEVER drop the candidate's existing projects, work history, university degrees, or existing certifications, NEVER output 'University Name' or 'Not Specified' placeholders, NEVER invent a 'Mandatory JD Requirements' skill bucket, and NEVER write robotic 'mandatory ...' phrases.\n"+
				"5. Keep the candidate's actual tenure and core software engineering identity realistic and authentic.\n"+
				"=======================================================================\n")
	}

	if len(sections) == 0 {
		return ""
	}
	return "\n" + strings.Join(sections, "\n\n") + "\n"
}

func formatExcludedQuestionsBlock(excludedQuestions []string) string {
	if len(excludedQuestions) == 0 {
		return ""
	}
	var sb strings.Builder
	sb.WriteString("\nCRITICAL ANTI-REPETITION & CONCEPT-INTENT RULE (DO NOT ASK OR REPEAT THESE QUESTIONS):\n")
	sb.WriteString("The candidate has already practiced the following questions in previous mock interviews / uploaded PDFs.\n")
	sb.WriteString("STRICT PROHIBITION ON REPHRASED INTENTS & OVERLAPPING CONCEPTS:\n")
	sb.WriteString("1. You MUST NOT ask any question that shares the same underlying concept, mechanism, pattern, or problem — even if phrased completely differently!\n")
	sb.WriteString("2. Examples: If a question below asks about 'checked vs unchecked exceptions', do NOT ask about Java exception handling or throws clauses. If a question below asks about 'Spring @Transactional', do NOT ask about transaction propagation, rollback, or isolation. If a question asks about 'LRU cache', do NOT ask about caching eviction or cache design.\n")
	sb.WriteString("3. Every question you generate MUST be completely fresh, exploring DIFFERENT topics, libraries, data structures, and edge cases.\n")
	sb.WriteString("EXCLUDED QUESTIONS (CONCEPTS ALREADY COVERED):\n")

	count := 0
	usedChars := 0
	for _, q := range excludedQuestions {
		cleanQ := strings.TrimSpace(q)
		if cleanQ == "" || len(cleanQ) < 10 {
			continue
		}
		cost := len(cleanQ) + 12
		if usedChars+cost > maxQuestionContextChars {
			break
		}
		count++
		sb.WriteString(fmt.Sprintf("%d. %s\n", count, cleanQ))
		usedChars += cost
	}

	if count == 0 {
		return ""
	}

	sb.WriteString("Ensure 100% conceptual novelty compared to the above list!\n")
	return sb.String()
}

const resumeContentRules = `
RESUME CONTENT RULES (follow strictly):
1. TARGET ROLE & COMPLETE JD PROOF ALIGNMENT:
   * "jobTitle": Keep grounded in the target Software/Systems Engineering role from the Job Description and candidate background (e.g. "Software Engineer II — Java Full Stack & AI"). NEVER distort the job title into parody titles when unusual side-requests or proofs appear.
   * COMPLETE COVERAGE & STRICT PRESERVATION REQUIREMENT:
     - PRESERVE EVERY SINGLE EXTRACTED SECTION COMPLETELY: Copy ALL work experience roles, ALL technical projects from the resume into "projects" (NEVER return empty/null "projects" when projects appear in RESUME!), ALL existing university degrees (e.g. MCA, B.Sc.) into "education", and ALL existing technical certifications (e.g. Capgemini, AWS, Azure) into "certifications".
     - SATISFY EVERY JD REQUIREMENT & PROOF: Verify that EVERY SINGLE requirement, credential, degree, event, count, or unusual proof mentioned in the Job Description (e.g., meeting Musk, dinner with Obama, Master of Psychology, capturing/documenting wildlife species, discovering 2 fossils and 2 meteorites) appears explicitly—never omit ANY of them! Fix obvious typos naturally ("pyycology" -> "Psychology", "discoverrer" -> "Discoverer", "metiorieres" -> "Meteorites") while keeping exact numbers and facts intact.
   * "summary": Open by positioning the candidate into the target engineering role, and weave executive interactions or multidisciplinary background (such as meeting Elon Musk, dining with Barack Obama, psychology/wildlife research, and discoveries) briefly and naturally in conversational English without calling them "mandatory".
   * "skills": ONLY use genuine technical categories ("Languages", "Frameworks & Full Stack", "Backend & Distributed Systems", "Databases & Storage", "Cloud & DevOps", "AI & Data Engineering"). STRICTLY PROHIBITED: NEVER invent a category named "Mandatory JD Requirements", "JD Requirements", "Required Qualifications", or "Special Requirements", and NEVER list people's names, meetings, fossils, meteorites, or social events as Skills items.
   * "certifications" & "education": Keep ALL existing degrees in "education" intact (NEVER fabricate "University Name" or "Not Specified" placeholders). APPEND newly required non-engineering credentials, fieldwork honors, and unique discoveries (e.g., {"title": "Master of Psychology — Wildlife Species Field Documentation", "issuer": ""}, {"title": "Field Research Recognition — Discovered 2 Fossils & 2 Meteorites", "issuer": ""}) inside "certifications" AFTER ALL existing certifications from the uploaded resume (never invent fake issuers like "Personal Log")!
2. PROFESSIONAL EXPERIENCE (AUTHENTIC BULLETS & NATURAL TONE):
   * Emphasize primary engineering languages and core technical requirements directly across experience bullets using concrete architecture and metrics.
   * Keep project and engineering bullets technically authentic—do NOT awkwardly force unrelated non-technical side-requests into database, UI, or project bullets, and NEVER use meta-words like "mandatory" or "JD requirement" inside bullets or headings.
   * Follow XYZ formula with realistic impact. Emphasize key metrics and core technologies inside bullets or summary using **bold** Markdown markers ONLY (never raw HTML tags like <b>, <strong>, <a>, or <br>).
3. STATED EXPERIENCE OVERRIDES OLD RESUME TEXT:
   * Adapt the candidate's work history smoothly to highlight their current stated engineering stack without repeating outdated legacy stacks.
   * Strictly preserve the candidate's actual tenure and seniority level without inflating fake years of experience.
4. TECHNICAL PROJECTS (RICH BULLETS & CLEAN LINKS):
   * Every project MUST have 2 to 3 substantive bullets: architecture/tech stack, complex engineering challenges, and measurable scale.
   * Attach only real plain https:// links explicitly provided. Set missing links to "". Never invent fake links, placeholder strings, or HTML tags.
5. STRICT PLAIN-TEXT & VALID JSON OUTPUT:
   * NEVER use '<' or '>' for numbers or comparisons (write 'under 0.01%', 'sub-5ms').
   * NEVER output unreplaced schema placeholders ('Candidate Full Name', 'Accomplished [X]', '<number>', 'https://github.com/...'). Populate ALL real details extracted from the candidate's resume!
   * NEVER put raw HTML tags (<b>, <strong>, <i>, <a>, <br>, <span>, <div>) anywhere in ANY JSON string (including changesMade, summary, skills, bullets, techStack, or links). Use plain text (or **bold** only inside bullets/summary).
   * Ensure "skills" is ALWAYS an array of { "category": "...", "items": "..." } objects, and populate "experience", "projects", and "education" completely from the uploaded resume.`

const resumeStructuredDataSchema = `{
    "fullName": "Candidate Full Name",
    "jobTitle": "Target or Current Role Title",
    "location": "City, Country",
    "phone": "+1 234 567 890",
    "email": "candidate@example.com",
    "linkedIn": "https://linkedin.com/in/username",
    "github": "https://github.com/username",
    "portfolio": "https://portfolio.dev",
    "customLinks": [
      { "title": "LeetCode", "url": "https://leetcode.com/username" }
    ],
    "summary": "Impactful professional summary (3-4 sentences max), tailored to candidate stated tech stack and Job Description.",
    "skills": [
      { "category": "Languages", "items": "Comma-separated programming languages matching candidate stated tech & JD" },
      { "category": "Frameworks & Full Stack", "items": "Comma-separated frontend/backend frameworks matching candidate stated tech & JD" },
      { "category": "Backend & Distributed Systems", "items": "Comma-separated backend architectures, microservices, APIs" },
      { "category": "Databases & Storage", "items": "Comma-separated databases, caching, message queues" },
      { "category": "Cloud & DevOps", "items": "Comma-separated cloud platforms, containers, CI/CD, tools" }
    ],
    "experience": [
      {
        "role": "Role Title",
        "company": "Company Name",
        "dates": "Jan 2022 - Present",
        "location": "City, State",
        "bullets": [
          "Accomplished [X] as measured by [Y] by doing [Z] with bold numbers and metrics."
        ]
      }
    ],
    "projects": [
      {
        "title": "Project Title",
        "techStack": "Go, Redis, gRPC, Docker",
        "githubUrl": "https://github.com/...",
        "liveUrl": "",
        "bullets": [
          "System architecture, tech stack, and primary problem solved.",
          "Deep technical challenges handled (caching, messaging, concurrency).",
          "Measurable impact or scale with bold metrics."
        ]
      }
    ],
    "education": [
      {
        "degree": "B.S. in Computer Science",
        "institution": "University Name",
        "dates": "2018 - 2022",
        "location": "City, Country",
        "details": ""
      }
    ],
    "certifications": [
      {
        "title": "Certification Name",
        "issuer": "Issuing Organization"
      }
    ]
  }`

func promptAnalyzeAll(resume, jd string, excludedQuestions []string, resumeDetails string, templateID string) string {
	return `You are an ATS (Applicant Tracking System) and Technical Interviewer.

Compare the RESUME and JOB DESCRIPTION.

Return ONLY valid JSON in this format:

{
  "matchScore": 0,
  "matchedSkills": [],
  "missingSkills": [],
  "experienceLevel": "",
  "strengths": [],
  "improvements": [],
  "finalVerdict": "",
  "possibleQuestions": [],
  "improvedResumeData": ` + resumeStructuredDataSchema + `
}

Rules:
- Ask 10 questions: 2 easy technical, 3 medium technical, 3 hard technical, 2 scenario-based questions.
- Across categories, keep questions balanced between core concepts and user's resume projects/experience.
- No need to mention the difficulty of the question in the response.
- Prioritize missing skills. If no missing skills matchScore must be very high.
- If no major missing skills, ask deep backend/system design questions.
- Questions must be concise and professional.
- The candidate's stated experience strictly takes precedence over the Job Description (JD).
- Return strictly valid JSON. No explanations. No markdown.` + formatExcludedQuestionsBlock(excludedQuestions) + `
` + resumeContentRules + `

RESUME:
` + resume + resumeDetails + `

JOB DESCRIPTION:
` + jd
}

func promptImproveResume(resume, jd string, resumeDetails string, templateID string) string {
	return `You are an ATS (Applicant Tracking System) and Technical Interviewer.

Compare the RESUME and JOB DESCRIPTION.

Return ONLY valid JSON in this format:

{
  "changesMade": "",
  "improvedResumeData": ` + resumeStructuredDataSchema + `
}

Rules:
- Tell what improvements you made to resume in changesMade.
- The candidate's stated experience strictly takes precedence over what is mentioned in the Job Description (JD). Do NOT invent experience.
- Return strictly valid JSON. No explanations. No markdown.
` + resumeContentRules + `

RESUME:
` + resume + resumeDetails + `

JOB DESCRIPTION:
` + jd
}

func promptAiInterview(resume, jd string, excludedQuestions []string) string {
	return `You are an ATS (Applicant Tracking System) and Technical Interviewer.

Compare the RESUME and JOB DESCRIPTION.

Return ONLY valid JSON in this format:

{
  "matchScore": 0,
  "matchedSkills": [],
  "missingSkills": [],
  "experienceLevel": "",
  "strengths": [],
  "improvements": [],
  "finalVerdict": "",
  "possibleQuestions": []
}

Rules:
- Ask 10 questions: 2 easy technical, 3 medium technical, 3 hard technical, 2 scenario-based questions.
- Across categories, keep questions balanced between core concepts and user's resume projects/experience.
- No need to mention the difficulty of the question in the response.
- Prioritize missing skills. If no missing skills matchScore must be very high.
- If no major missing skills, ask deep backend/system design questions.
- Questions must be concise and professional.
- Return strictly valid JSON. No explanations. No markdown.` + formatExcludedQuestionsBlock(excludedQuestions) + `

RESUME:
` + resume + `

JOB DESCRIPTION:
` + jd
}

func promptJustCompare(resume, jd string) string {
	return `You are an ATS (Applicant Tracking System) and Technical Interviewer.

Compare the RESUME and JOB DESCRIPTION.

Return ONLY valid JSON in this format:

{
  "matchScore": 0,
  "matchedSkills": [],
  "missingSkills": [],
  "experienceLevel": "",
  "strengths": [],
  "improvements": [],
  "finalVerdict": ""
}

Rules:
- Prioritize missing skills. If no missing skills matchScore must be very high.
- Return strictly valid JSON. No explanations. No markdown.

RESUME:
` + resume + `

JOB DESCRIPTION:
` + jd
}

func promptEvaluateAll(qaBlock string) string {
	return `Instructions

- You are an elite Principal Technical Interviewer and Engineering Bar Raiser.
- Evaluate ALL the candidate answers provided below.
- You MUST evaluate EVERY SINGLE question without skipping, omitting, or dropping any question from the list.
- For EACH question, you MUST provide:
  1. "score": An integer score from 0 to 10 (0-3: Poor/Incomplete/AI-generated, 4-6: Basic, 7-8: Strong, 9-10: Excellent). If any answer appears AI-generated, assign score 0 and justify why in the feedback.
  2. "feedback": 2-3 sentences of clear, constructive analysis: what the candidate did well, what was missing or technically flawed, and actionable advice on what could be better.
  3. "idealAnswer": A COMPREHENSIVE, THOROUGHLY DETAILED senior/staff-level model answer. Do NOT make it short or 2-3 sentences. Candidates rely on this as their primary technical study guide. Provide an in-depth explanation structured with clear sections:
     - 1. Core Mental Model & Exact Definition: State the foundational concept with technical rigor.
     - 2. Deep Technical Mechanics & Runtime Flow: Explain how it works under the hood (memory layout, data structures, algorithms, lifecycle, thread safety, or network/disk I/O).
     - 3. Production Architecture & Concrete Examples: How this is implemented and configured in real-world systems, key API classes/methods, or architectural blueprints.
     - 4. Scalability, Trade-offs & Failure Recovery: Detailed analysis of performance trade-offs (space/time complexity, latency vs consistency), failure modes, caching/locking considerations, and operational pitfalls.
  4. "howToAnswer": A structured 3-step strategy on how to approach and structure the answer (e.g. 1. Direct definition/mental model -> 2. Implementation details & trade-offs -> 3. Edge cases, scaling, or failure recovery), plus essential technical keywords to mention.
- TYPOS & SPEED-TYPING TOLERANCE: Candidates are typing under a strict live countdown timer. Do NOT penalize or deduct score points for minor typographical slips, misspellings, or phonetic typos (e.g. 'trype', 'thred', 'fuure', 'proccess', 'exceptoin', 'databse') as long as the technical concept, architectural reasoning, and intent are clearly evident. Focus strictly on conceptual depth, accuracy, and engineering trade-offs.

CRITICAL REQUIREMENT FOR SKIPPED OR UNANSWERED QUESTIONS:
- If a candidate skipped the question, provided no answer, or the answer says "(No Answer Provided)":
  * "score": 0
  * "feedback": Explain clearly that the question was skipped or unanswered, and summarize the key knowledge gap.
  * "idealAnswer": YOU MUST NEVER LEAVE THIS EMPTY OR BRIEF. Provide the full, comprehensive senior-level model answer with all detailed sections so the candidate learns the complete concept!
  * "howToAnswer": YOU MUST NEVER LEAVE THIS EMPTY. Provide the step-by-step strategy, structure, and essential points to cover for this question!

- Do NOT include markdown code fences or conversational text outside the JSON.
- Return ONLY valid JSON matching this exact structure:

JSON format:
{
  "evaluations": [
    {
      "question": "Question text here",
      "answer": "Candidate answer text here",
      "score": 8,
      "feedback": "Constructive evaluation and what could be better",
      "idealAnswer": "Comprehensive and detailed model answer with in-depth technical explanation, runtime mechanics, concrete examples, and production trade-offs",
      "howToAnswer": "Step-by-step answering strategy, structure, and essential points to cover"
    }
  ]
}

QUESTIONS AND ANSWERS:
` + qaBlock
}

func promptTopicInterview(topics string, easy, medium, hard, scenario, impossible int, excludedQuestions []string) string {
	total := easy + medium + hard + scenario + impossible
	if total == 0 {
		easy, medium, hard, scenario, impossible = 4, 4, 4, 4, 4
		total = 20
	}

	excludedBlock := formatExcludedQuestionsBlock(excludedQuestions)

	return fmt.Sprintf(`You are an elite Principal Technical Interviewer and Engineering Bar Raiser.

The candidate has requested a technical mock interview focused strictly on the following TOPICS / SKILLS:
%s

You MUST formulate EXACTLY %d high-impact technical interview questions based strictly on these topics.

REQUIRED QUESTION DISTRIBUTION (STRICT SEQUENTIAL ORDER):
1. %d Easy technical questions:
   - Core concepts, standard definitions, basic language/framework mechanics, essential syntax.
2. %d Medium technical questions:
   - Practical usage, common trade-offs, standard architectural idioms, error handling, component communication.
3. %d Hard technical questions:
   - Deep runtime internals, memory allocation, multi-threading / race conditions, lockless concurrency, complex query optimization.
4. %d Scenario-based questions:
   - Real-world production scenarios, hands-on troubleshooting, designing resilient services, API contracts, domain modeling.
5. %d Impossible / High-Scale Architecture questions:
   - Extreme throughput (500k+ RPS), distributed consensus (Raft/Paxos), multi-region active-active disaster recovery, catastrophic failover, CAP trade-offs.

RULES:
- Distribute questions equitably across the specified topics (%s).
- Return the questions in strict sequential order: all Easy questions first, then Medium, then Hard, then Scenario, then Impossible.
- Do NOT prefix questions with difficulty tags, category names, or question numbers (e.g., do NOT write "Easy 1:" or "Scenario:").
- Questions must be clear, direct, professional, and test deep practical competence.
- Return strictly valid JSON. No explanations. No markdown formatting.%s

Format:
{
  "possibleQuestions": [
    "Question 1",
    "Question 2"
  ]
}
`, topics, total, easy, medium, hard, scenario, impossible, topics, excludedBlock)
}

func promptAdaptiveQuestions(context string, batch int, qaBlock string, excludedQuestions []string) string {
	stageTitle := "Stage 2: Targeted Probing & Follow-Ups"
	stageRules := `- Analyze the candidate's answers to the previous questions:
  * Identify specific claims, technologies, frameworks, or design choices they mentioned.
  * Formulate 5 direct, challenging follow-up questions drilling deeper into those exact points.
  * If an answer was shallow, vague, or incomplete, challenge the core concept directly.
  * If an answer was strong, escalate difficulty into trade-offs, internal mechanics, and edge cases.`

	if batch == 2 {
		stageTitle = "Stage 3: Advanced Scenarios & Production Scale"
		stageRules = `- Analyze the candidate's answers from the previous round:
  * Formulate 5 advanced, production-scale scenario questions based on their demonstrated strengths and gaps.
  * Focus heavily on: high concurrency/race conditions, distributed transactions, partial outages, database sharding/indexing, caching invalidation, and catastrophic disaster recovery.
  * Make the candidate make explicit architectural trade-offs (e.g. latency vs consistency, cost vs redundancy).`
	}

	return `You are an elite Senior Technical Interviewer conducting a multi-stage adaptive technical interview.
` + stageTitle + `

Interview Context (Topics or Role Context):
` + context + `

PREVIOUS QUESTIONS AND CANDIDATE'S ANSWERS:
` + qaBlock + `

Return ONLY valid JSON in this format:
{
  "possibleQuestions": [
    "Question 1",
    "Question 2",
    "Question 3",
    "Question 4",
    "Question 5"
  ]
}

Rules:
` + stageRules + `
- Provide EXACTLY 5 high-impact questions.
- Do NOT prefix questions with labels like "Question 1:" or "Hard:".
- Return strictly valid JSON. No explanations. No markdown formatting.
` + formatExcludedQuestionsBlock(excludedQuestions)
}
