package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
)

const (
	monthlyCodeRunLimit  = 100
	onlineCompilerAPIURL = "https://api.onlinecompiler.io/api/run-code-sync/"
	maxDSATestCases      = 6
)

var dsaCompilerMap = map[string]string{
	"python":     "python-3.14",
	"java":       "openjdk-25",
	"cpp":        "g++-15",
	"javascript": "nodejs-24",
}

type CodeQuotaInfo struct {
	Month     string `json:"month"`
	Limit     int    `json:"limit"`
	Used      int    `json:"used"`
	Remaining int    `json:"remaining"`
	Unlimited bool   `json:"unlimited"`
}

type DSATestCase struct {
	Input          string `json:"input"`
	ExpectedOutput string `json:"expectedOutput"`
}

type DSAProblem struct {
	ID          string            `json:"id"`
	Title       string            `json:"title"`
	Difficulty  string            `json:"difficulty"`
	Topic       string            `json:"topic"`
	Description string            `json:"description"`
	Constraints []string          `json:"constraints"`
	Examples    []DSATestCase     `json:"examples"`
	StarterCode map[string]string `json:"starterCode"`
	TestCases   []DSATestCase     `json:"testCases"`
}

type DSAMCQ struct {
	ID           string   `json:"id"`
	Question     string   `json:"question"`
	Topic        string   `json:"topic"`
	Difficulty   string   `json:"difficulty"`
	Options      []string `json:"options"`
	CorrectIndex int      `json:"correctIndex"`
	Explanation  string   `json:"explanation"`
}

type DSARunRequest struct {
	Language  string        `json:"language"`
	Code      string        `json:"code"`
	Input     string        `json:"input"`
	TestCases []DSATestCase `json:"testCases,omitempty"`
}

type DSATestCaseResult struct {
	Index          int    `json:"index"`
	Input          string `json:"input"`
	ExpectedOutput string `json:"expectedOutput"`
	ActualOutput   string `json:"actualOutput"`
	Error          string `json:"error,omitempty"`
	Passed         bool   `json:"passed"`
	Time           string `json:"time,omitempty"`
	Memory         string `json:"memory,omitempty"`
}

type DSAGenerateRequest struct {
	Topics       string   `json:"topics"`
	Difficulty   string   `json:"difficulty"`
	Difficulties []string `json:"difficulties,omitempty"`
	DSACount     int      `json:"dsaCount"`
	MCQCount     int      `json:"mcqCount"`
}

type onlineCompilerResponse struct {
	Output   string `json:"output"`
	Error    string `json:"error"`
	Status   string `json:"status"`
	ExitCode int    `json:"exit_code"`
	Time     string `json:"time"`
	Memory   string `json:"memory"`
	Total    string `json:"total"`
}

func currentQuotaMonth() string {
	return time.Now().UTC().Format("2006-01")
}

func getOnlineCompilerAPIKey() string {
	return strings.TrimSpace(os.Getenv("ONLINECOMPILER_API_KEY"))
}

func getUserCodeQuota(user *User) CodeQuotaInfo {
	month := currentQuotaMonth()
	if user == nil {
		return CodeQuotaInfo{Month: month, Limit: monthlyCodeRunLimit, Used: 0, Remaining: monthlyCodeRunLimit}
	}
	if isUserAdminOrGod(user) {
		return CodeQuotaInfo{Month: month, Limit: -1, Used: 0, Remaining: -1, Unlimited: true}
	}

	usersMu.RLock()
	used := user.CodeRunsCount
	if user.CodeRunsMonth != month {
		used = 0
	}
	usersMu.RUnlock()

	rem := monthlyCodeRunLimit - used
	if rem < 0 {
		rem = 0
	}
	return CodeQuotaInfo{
		Month:     month,
		Limit:     monthlyCodeRunLimit,
		Used:      used,
		Remaining: rem,
		Unlimited: false,
	}
}

func consumeUserCodeQuota(user *User) (CodeQuotaInfo, error) {
	month := currentQuotaMonth()
	if user == nil {
		return CodeQuotaInfo{}, fmt.Errorf("UNAUTHENTICATED")
	}
	if isUserAdminOrGod(user) {
		return CodeQuotaInfo{Month: month, Limit: -1, Used: 0, Remaining: -1, Unlimited: true}, nil
	}

	usersMu.Lock()
	if user.CodeRunsMonth != month {
		user.CodeRunsMonth = month
		user.CodeRunsCount = 0
	}
	if user.CodeRunsCount >= monthlyCodeRunLimit {
		usersMu.Unlock()
		return CodeQuotaInfo{
			Month:     month,
			Limit:     monthlyCodeRunLimit,
			Used:      user.CodeRunsCount,
			Remaining: 0,
			Unlimited: false,
		}, fmt.Errorf("QUOTA_EXCEEDED")
	}
	user.CodeRunsCount++
	used := user.CodeRunsCount
	user.UpdatedAt = time.Now().UnixMilli()
	userID := user.ID
	usersMu.Unlock()

	if isMongoEnabled() {
		go func(uid, m string, count int) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			coll := mongoDatabase.Collection("users")
			_, err := coll.UpdateOne(ctx,
				bson.M{"id": uid},
				bson.M{
					"$set": bson.M{
						"codeRunsMonth": m,
						"codeRunsCount": count,
						"updatedAt":     time.Now().UnixMilli(),
					},
				},
			)
			if err != nil {
				logWarn("[MongoDB] Failed to update codeRunsCount for user %s: %v", uid, err)
			}
		}(userID, month, used)
	}

	rem := monthlyCodeRunLimit - used
	if rem < 0 {
		rem = 0
	}
	return CodeQuotaInfo{
		Month:     month,
		Limit:     monthlyCodeRunLimit,
		Used:      used,
		Remaining: rem,
		Unlimited: false,
	}, nil
}

var dsaHTTPClient = &http.Client{
	Timeout: 35 * time.Second,
}

func executeOnOnlineCompiler(language, code, stdin string) (*onlineCompilerResponse, error) {
	apiKey := getOnlineCompilerAPIKey()
	if apiKey == "" {
		return nil, fmt.Errorf("COMPILER_KEY_MISSING")
	}

	compiler, ok := dsaCompilerMap[strings.ToLower(strings.TrimSpace(language))]
	if !ok {
		return nil, fmt.Errorf("UNSUPPORTED_LANGUAGE")
	}

	payload := map[string]string{
		"compiler": compiler,
		"code":     code,
		"input":    stdin,
	}
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequest(http.MethodPost, onlineCompilerAPIURL, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", apiKey)
	req.Header.Set("Content-Type", "application/json")

	resp, err := dsaHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("compiler service HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var parsed onlineCompilerResponse
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("invalid compiler response: %w", err)
	}
	return &parsed, nil
}

// handleDSAQuota handles GET /api/dsa/quota (requires login)
func handleDSAQuota(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHENTICATED", "Please sign in to view your code execution quota and run code.", http.StatusUnauthorized)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success": true,
		"quota":   getUserCodeQuota(user),
	})
}

// handleDSARun handles POST /api/dsa/run (requires login, 100 runs/month for regular users, unlimited for admin/god)
func handleDSARun(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	user, err := getUserFromRequest(r)
	if err != nil || user == nil {
		writeError(w, "UNAUTHENTICATED", "Please sign in to run or submit code.", http.StatusUnauthorized)
		return
	}

	var req DSARunRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "INVALID_REQUEST", "Invalid JSON payload.", http.StatusBadRequest)
		return
	}

	lang := strings.ToLower(strings.TrimSpace(req.Language))
	if _, ok := dsaCompilerMap[lang]; !ok {
		writeError(w, "UNSUPPORTED_LANGUAGE", "Supported languages: python, java, cpp, javascript.", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Code) == "" {
		writeError(w, "EMPTY_CODE", "Please write some code before running.", http.StatusBadRequest)
		return
	}
	if getOnlineCompilerAPIKey() == "" {
		writeError(w, "CONFIG_ERROR", "ONLINECOMPILER_API_KEY is not configured on the server.", http.StatusServiceUnavailable)
		return
	}

	quota, qErr := consumeUserCodeQuota(user)
	if qErr != nil {
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"success": false,
			"code":    "QUOTA_EXCEEDED",
			"message": fmt.Sprintf("Monthly limit reached (%d/%d runs used for %s). Upgrade or ask an admin for unlimited runs.", quota.Used, quota.Limit, quota.Month),
			"quota":   quota,
		})
		return
	}

	// Submit mode: batch test cases under 1 quota unit
	if len(req.TestCases) > 0 {
		cases := req.TestCases
		if len(cases) > maxDSATestCases {
			cases = cases[:maxDSATestCases]
		}
		results := make([]DSATestCaseResult, len(cases))
		passed := 0

		for i, tc := range cases {
			execRes, execErr := executeOnOnlineCompiler(lang, req.Code, tc.Input)
			if execErr != nil {
				results[i] = DSATestCaseResult{
					Index:          i + 1,
					Input:          tc.Input,
					ExpectedOutput: strings.TrimSpace(tc.ExpectedOutput),
					Error:          execErr.Error(),
					Passed:         false,
				}
				continue
			}

			actual := strings.TrimSpace(execRes.Output)
			expected := strings.TrimSpace(tc.ExpectedOutput)
			okPass := execRes.ExitCode == 0 && strings.TrimSpace(execRes.Error) == "" && actual == expected
			if okPass {
				passed++
			}
			results[i] = DSATestCaseResult{
				Index:          i + 1,
				Input:          tc.Input,
				ExpectedOutput: expected,
				ActualOutput:   actual,
				Error:          strings.TrimSpace(execRes.Error),
				Passed:         okPass,
				Time:           execRes.Time,
				Memory:         execRes.Memory,
			}
		}

		writeJSON(w, http.StatusOK, map[string]any{
			"success":     true,
			"mode":        "submit",
			"allPassed":   passed == len(results),
			"passedCount": passed,
			"totalCount":  len(results),
			"results":     results,
			"quota":       quota,
		})
		return
	}

	// Run mode: single execution with custom input
	execRes, execErr := executeOnOnlineCompiler(lang, req.Code, req.Input)
	if execErr != nil {
		writeError(w, "EXECUTION_ERROR", execErr.Error(), http.StatusBadGateway)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success":  true,
		"mode":     "run",
		"output":   execRes.Output,
		"error":    execRes.Error,
		"status":   execRes.Status,
		"exitCode": execRes.ExitCode,
		"time":     execRes.Time,
		"memory":   execRes.Memory,
		"quota":    quota,
	})
}

func getBuiltinDSAProblems() []DSAProblem {
	return []DSAProblem{
		{
			ID:          "builtin-two-sum",
			Title:       "Two Sum Indices",
			Difficulty:  "Easy",
			Topic:       "Arrays & Hash Maps",
			Description: "Given an array of integers and a target integer, print the 0-based indices of the two numbers that add up to the target, separated by a single space. Input format: line 1 is space-separated integers; line 2 is the target integer.",
			Constraints: []string{
				"2 <= n <= 10^4",
				"Exactly one valid answer exists",
				"Return indices in ascending order",
			},
			Examples: []DSATestCase{
				{Input: "2 7 11 15\n9", ExpectedOutput: "0 1"},
				{Input: "3 2 4\n6", ExpectedOutput: "1 2"},
			},
			TestCases: []DSATestCase{
				{Input: "2 7 11 15\n9", ExpectedOutput: "0 1"},
				{Input: "3 2 4\n6", ExpectedOutput: "1 2"},
				{Input: "3 3\n6", ExpectedOutput: "0 1"},
			},
			StarterCode: map[string]string{
				"python": "import sys\nlines = sys.stdin.read().strip().splitlines()\nnums = list(map(int, lines[0].split()))\ntarget = int(lines[1])\n\nseen = {}\nfor i, n in enumerate(nums):\n    diff = target - n\n    if diff in seen:\n        print(f\"{seen[diff]} {i}\")\n        break\n    seen[n] = i\n",
				"javascript": "const fs = require('fs');\nconst lines = fs.readFileSync(0, 'utf8').trim().split(/\\r?\\n/);\nconst nums = lines[0].split(/\\s+/).map(Number);\nconst target = Number(lines[1]);\n\nconst seen = new Map();\nfor (let i = 0; i < nums.length; i++) {\n  const diff = target - nums[i];\n  if (seen.has(diff)) {\n    console.log(`${seen.get(diff)} ${i}`);\n    break;\n  }\n  seen.set(nums[i], i);\n}\n",
				"java": "import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    String[] parts = sc.nextLine().trim().split(\"\\\\s+\");\n    int target = Integer.parseInt(sc.nextLine().trim());\n    Map<Integer, Integer> seen = new HashMap<>();\n    for (int i = 0; i < parts.length; i++) {\n      int n = Integer.parseInt(parts[i]);\n      int diff = target - n;\n      if (seen.containsKey(diff)) {\n        System.out.println(seen.get(diff) + \" \" + i);\n        return;\n      }\n      seen.put(n, i);\n    }\n  }\n}\n",
				"cpp": "#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  string line;\n  getline(cin, line);\n  istringstream iss(line);\n  vector<int> nums;\n  int x;\n  while (iss >> x) nums.push_back(x);\n  int target;\n  cin >> target;\n  unordered_map<int, int> seen;\n  for (int i = 0; i < (int)nums.size(); i++) {\n    int diff = target - nums[i];\n    if (seen.count(diff)) {\n      cout << seen[diff] << \" \" << i << \"\\n\";\n      return 0;\n    }\n    seen[nums[i]] = i;\n  }\n  return 0;\n}\n",
			},
		},
		{
			ID:          "builtin-valid-parens",
			Title:       "Valid Parentheses",
			Difficulty:  "Easy",
			Topic:       "Stacks",
			Description: "Given a single line string containing only '(', ')', '{', '}', '[', and ']', print 'true' if the brackets are properly matched and nested, otherwise print 'false'.",
			Constraints: []string{
				"1 <= len(s) <= 10^4",
				"String consists only of bracket characters",
			},
			Examples: []DSATestCase{
				{Input: "()[]{}", ExpectedOutput: "true"},
				{Input: "(]", ExpectedOutput: "false"},
			},
			TestCases: []DSATestCase{
				{Input: "()[]{}", ExpectedOutput: "true"},
				{Input: "(]", ExpectedOutput: "false"},
				{Input: "{[()]}", ExpectedOutput: "true"},
				{Input: "([)]", ExpectedOutput: "false"},
			},
			StarterCode: map[string]string{
				"python": "import sys\ns = sys.stdin.read().strip()\n# Print 'true' or 'false'\nstack = []\npairs = {')': '(', ']': '[', '}': '{'}\nfor ch in s:\n    if ch in pairs:\n        if not stack or stack[-1] != pairs[ch]:\n            print('false')\n            sys.exit(0)\n        stack.pop()\n    else:\n        stack.append(ch)\nprint('true' if not stack else 'false')\n",
				"javascript": "const fs = require('fs');\nconst s = fs.readFileSync(0, 'utf8').trim();\nconst pairs = { ')': '(', ']': '[', '}': '{' };\nconst stack = [];\nfor (const ch of s) {\n  if (pairs[ch]) {\n    if (stack.pop() !== pairs[ch]) {\n      console.log('false');\n      process.exit(0);\n    }\n  } else {\n    stack.push(ch);\n  }\n}\nconsole.log(stack.length === 0 ? 'true' : 'false');\n",
				"java": "import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    String s = sc.hasNextLine() ? sc.nextLine().trim() : \"\";\n    Deque<Character> st = new ArrayDeque<>();\n    for (char c : s.toCharArray()) {\n      if (c == '(' || c == '[' || c == '{') st.push(c);\n      else {\n        if (st.isEmpty()) { System.out.println(\"false\"); return; }\n        char top = st.pop();\n        if ((c == ')' && top != '(') || (c == ']' && top != '[') || (c == '}' && top != '{')) {\n          System.out.println(\"false\");\n          return;\n        }\n      }\n    }\n    System.out.println(st.isEmpty() ? \"true\" : \"false\");\n  }\n}\n",
				"cpp": "#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  string s;\n  cin >> s;\n  stack<char> st;\n  for (char c : s) {\n    if (c == '(' || c == '[' || c == '{') st.push(c);\n    else {\n      if (st.empty()) { cout << \"false\\n\"; return 0; }\n      char t = st.top(); st.pop();\n      if ((c == ')' && t != '(') || (c == ']' && t != '[') || (c == '}' && t != '{')) {\n        cout << \"false\\n\"; return 0;\n      }\n    }\n  }\n  cout << (st.empty() ? \"true\" : \"false\") << \"\\n\";\n  return 0;\n}\n",
			},
		},
		{
			ID:          "builtin-max-subarray",
			Title:       "Maximum Subarray Sum",
			Difficulty:  "Medium",
			Topic:       "Dynamic Programming / Kadane",
			Description: "Given a single line of space-separated integers, find the contiguous subarray with the largest sum and print that sum.",
			Constraints: []string{
				"1 <= n <= 10^5",
				"-10^4 <= nums[i] <= 10^4",
			},
			Examples: []DSATestCase{
				{Input: "-2 1 -3 4 -1 2 1 -5 4", ExpectedOutput: "6"},
				{Input: "5 4 -1 7 8", ExpectedOutput: "23"},
			},
			TestCases: []DSATestCase{
				{Input: "-2 1 -3 4 -1 2 1 -5 4", ExpectedOutput: "6"},
				{Input: "5 4 -1 7 8", ExpectedOutput: "23"},
				{Input: "-1", ExpectedOutput: "-1"},
			},
			StarterCode: map[string]string{
				"python": "import sys\nnums = list(map(int, sys.stdin.read().strip().split()))\ncur = best = nums[0]\nfor n in nums[1:]:\n    cur = max(n, cur + n)\n    best = max(best, cur)\nprint(best)\n",
				"javascript": "const fs = require('fs');\nconst nums = fs.readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);\nlet cur = nums[0], best = nums[0];\nfor (let i = 1; i < nums.length; i++) {\n  cur = Math.max(nums[i], cur + nums[i]);\n  best = Math.max(best, cur);\n}\nconsole.log(best);\n",
				"java": "import java.util.*;\npublic class Main {\n  public static void main(String[] args) {\n    Scanner sc = new Scanner(System.in);\n    String[] parts = sc.nextLine().trim().split(\"\\\\s+\");\n    long cur = Long.parseLong(parts[0]), best = cur;\n    for (int i = 1; i < parts.length; i++) {\n      long n = Long.parseLong(parts[i]);\n      cur = Math.max(n, cur + n);\n      best = Math.max(best, cur);\n    }\n    System.out.println(best);\n  }\n}\n",
				"cpp": "#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  long long x;\n  if (!(cin >> x)) return 0;\n  long long cur = x, best = x;\n  while (cin >> x) {\n    cur = max(x, cur + x);\n    best = max(best, cur);\n  }\n  cout << best << \"\\n\";\n  return 0;\n}\n",
			},
		},
	}
}

func getBuiltinDSAMCQs() []DSAMCQ {
	return []DSAMCQ{
		{
			ID:           "mcq-hashmap-lookup",
			Topic:        "Hash Tables",
			Difficulty:   "Easy",
			Question:     "What is the average-case time complexity of looking up a key in a well-sized Hash Table?",
			Options:      []string{"O(1)", "O(log n)", "O(n)", "O(n log n)"},
			CorrectIndex: 0,
			Explanation:  "With a good hash function and low load factor, hashing maps a key directly to its bucket in constant average time O(1).",
		},
		{
			ID:           "mcq-bfs-shortest",
			Topic:        "Graphs",
			Difficulty:   "Easy",
			Question:     "Which traversal algorithm guarantees the shortest path (minimum edges) in an unweighted graph?",
			Options:      []string{"Depth-First Search (DFS)", "Breadth-First Search (BFS)", "In-order Traversal", "Topological Sort"},
			CorrectIndex: 1,
			Explanation:  "BFS explores vertices level by level, so the first time it reaches a target node it has traveled the fewest possible edges.",
		},
		{
			ID:           "mcq-quicksort-worst",
			Topic:        "Sorting",
			Difficulty:   "Medium",
			Question:     "What is the worst-case time complexity of standard Quicksort with a consistently bad pivot choice?",
			Options:      []string{"O(n)", "O(n log n)", "O(n^2)", "O(log n)"},
			CorrectIndex: 2,
			Explanation:  "If the pivot always splits the array into sizes 0 and n-1, Quicksort degrades to O(n^2).",
		},
		{
			ID:           "mcq-binary-search-pre",
			Topic:        "Searching",
			Difficulty:   "Easy",
			Question:     "What precondition must an array satisfy for standard Binary Search to work correctly?",
			Options:      []string{"All elements must be unique", "The array must be sorted", "Length must be a power of 2", "No negative numbers allowed"},
			CorrectIndex: 1,
			Explanation:  "Binary Search discards half the search space each step by relying on monotonic (sorted) order.",
		},
	}
}

func normalizeEscapedNewlines(s string) string {
	if !strings.Contains(s, `\n`) && !strings.Contains(s, `\t`) && !strings.Contains(s, `\r`) {
		return s
	}
	var b strings.Builder
	b.Grow(len(s))
	for i := 0; i < len(s); i++ {
		if s[i] == '\\' && i+1 < len(s) {
			switch s[i+1] {
			case 'r':
				if i+3 < len(s) && s[i+2] == '\\' && s[i+3] == 'n' {
					b.WriteByte('\n')
					i += 3
					continue
				}
				b.WriteByte('\n')
				i++
				continue
			case 'n':
				if i > 0 && s[i-1] == '\\' {
					b.WriteByte(s[i])
					continue
				}
				b.WriteByte('\n')
				i++
				continue
			case 't':
				b.WriteString("  ")
				i++
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

func defaultStarterTemplates() map[string]string {
	return map[string]string{
		"python":     "import sys\n\ndef main():\n    data = sys.stdin.read().strip()\n    # Write your solution here\n\nif __name__ == \"__main__\":\n    main()\n",
		"java":       "import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // Write your solution here\n    }\n}\n",
		"cpp":        "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // Write your solution here\n    return 0;\n}\n",
		"javascript": "const fs = require('fs');\nconst input = fs.readFileSync(0, 'utf8').trim();\n// Write your solution here\n",
	}
}

func normalizeGeneratedDSAProblems(problems []DSAProblem) {
	for i := range problems {
		problems[i].Description = normalizeEscapedNewlines(problems[i].Description)
		// Always provide clean runnable boilerplate only (never leak full solution code)
		problems[i].StarterCode = defaultStarterTemplates()
		for j := range problems[i].Examples {
			problems[i].Examples[j].Input = normalizeEscapedNewlines(problems[i].Examples[j].Input)
			problems[i].Examples[j].ExpectedOutput = normalizeEscapedNewlines(problems[i].Examples[j].ExpectedOutput)
		}
		for j := range problems[i].TestCases {
			problems[i].TestCases[j].Input = normalizeEscapedNewlines(problems[i].TestCases[j].Input)
			problems[i].TestCases[j].ExpectedOutput = normalizeEscapedNewlines(problems[i].TestCases[j].ExpectedOutput)
		}
	}
}

// handleDSAGenerate handles POST /api/dsa/generate (AI-generated DSA problems + MCQs with built-in fallback)
func handleDSAGenerate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}

	var req DSAGenerateRequest
	_ = json.NewDecoder(r.Body).Decode(&req)

	topics := strings.TrimSpace(req.Topics)
	if topics == "" {
		topics = "Arrays, Hash Maps, Stacks, Sliding Window, Graphs"
	}
	difficulty := strings.TrimSpace(req.Difficulty)
	if difficulty == "" {
		difficulty = "Medium"
	}
	dsaCount := req.DSACount
	if dsaCount <= 0 || dsaCount > 4 {
		dsaCount = 2
	}
	mcqCount := req.MCQCount
	if mcqCount <= 0 || mcqCount > 8 {
		mcqCount = 4
	}

	difficultySpec := fmt.Sprintf("difficulty: %s", difficulty)
	if len(req.Difficulties) > 0 {
		parts := make([]string, 0, dsaCount)
		for i := 0; i < dsaCount; i++ {
			d := difficulty
			if i < len(req.Difficulties) && strings.TrimSpace(req.Difficulties[i]) != "" {
				d = strings.TrimSpace(req.Difficulties[i])
			}
			parts = append(parts, fmt.Sprintf("Problem %d: %s", i+1, d))
		}
		difficultySpec = "per-problem difficulties: " + strings.Join(parts, ", ")
	}

	prompt := fmt.Sprintf(`Generate a JSON object with exactly %d stdin/stdout DSA coding problems and %d technical MCQs focused on topics: %s (%s).
Each coding problem must read from standard input (stdin) and write the exact expected answer to stdout.
IMPORTANT:
- Carefully verify every single example and testCases expectedOutput by tracing your input step by step so all expected outputs are 100%% mathematically correct.
- Do NOT put the solution in starterCode — leave starterCode empty or only basic main/stdin boilerplate.
Return ONLY valid JSON matching this schema:
{
  "problems": [
    {
      "id": "slug",
      "title": "Short Title",
      "difficulty": "Easy|Medium|Hard",
      "topic": "Topic Name",
      "description": "Clear problem statement explaining exact stdin and stdout format.",
      "constraints": ["..."],
      "examples": [{"input": "...", "expectedOutput": "..."}],
      "testCases": [{"input": "...", "expectedOutput": "..."}],
      "starterCode": {
        "python": "...",
        "javascript": "...",
        "java": "...",
        "cpp": "..."
      }
    }
  ],
  "mcqs": [
    {
      "id": "mcq-slug",
      "topic": "Topic",
      "difficulty": "Easy|Medium|Hard",
      "question": "Question text?",
      "options": ["A", "B", "C", "D"],
      "correctIndex": 0,
      "explanation": "Concise explanation."
    }
  ]
}`, dsaCount, mcqCount, topics, difficultySpec)

	var aiRes struct {
		Problems []DSAProblem `json:"problems"`
		MCQs     []DSAMCQ     `json:"mcqs"`
	}

	source := "ai"
	if err := callGeminiInto(prompt, &aiRes); err != nil || (len(aiRes.Problems) == 0 && len(aiRes.MCQs) == 0) {
		logWarn("[DSA] AI generation fallback to built-in catalog: %v", err)
		source = "curated"
		aiRes.Problems = getBuiltinDSAProblems()
		aiRes.MCQs = getBuiltinDSAMCQs()
	}

	normalizeGeneratedDSAProblems(aiRes.Problems)

	// Ensure built-ins are always well-formed
	if len(aiRes.Problems) == 0 {
		aiRes.Problems = getBuiltinDSAProblems()
	}
	if len(aiRes.MCQs) == 0 {
		aiRes.MCQs = getBuiltinDSAMCQs()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"success":  true,
		"source":   source,
		"problems": aiRes.Problems,
		"mcqs":     aiRes.MCQs,
	})
}
