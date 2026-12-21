package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

const (
	questionMemoryCollection = "user_question_memory"
	questionVectorIndex      = "user_question_memory_vector"
	questionEmbeddingDims    = 768
	maxQuestionContextChars  = 12000
)

type questionMemoryDocument struct {
	ID        string    `bson:"_id"`
	UserID    string    `bson:"userId"`
	Question  string    `bson:"question"`
	Embedding []float32 `bson:"embedding"`
	CreatedAt time.Time `bson:"createdAt"`
}

func ensureQuestionMemoryIndex() {
	if !isMongoEnabled() {
		return
	}
	coll := mongoDatabase.Collection(questionMemoryCollection)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, err := coll.Indexes().CreateOne(ctx, mongo.IndexModel{Keys: bson.D{{Key: "userId", Value: 1}, {Key: "question", Value: 1}}, Options: options.Index().SetName("user_question_memory_user_question").SetUnique(true)})
	if err != nil {
		logWarn("[QuestionMemory] Could not ensure regular index: %v", err)
	}
	_, err = coll.SearchIndexes().CreateOne(ctx, mongo.SearchIndexModel{
		Definition: bson.D{{Key: "fields", Value: bson.A{
			bson.D{{Key: "type", Value: "vector"}, {Key: "path", Value: "embedding"}, {Key: "numDimensions", Value: questionEmbeddingDims}, {Key: "similarity", Value: "cosine"}},
			bson.D{{Key: "type", Value: "filter"}, {Key: "path", Value: "userId"}},
		}}},
		Options: options.SearchIndexes().SetName(questionVectorIndex).SetType("vectorSearch"),
	})
	if err != nil && !strings.Contains(strings.ToLower(err.Error()), "already exists") {
		logWarn("[QuestionMemory] Vector index creation unavailable (vector retrieval will use fallback): %v", err)
	}
}

func embedQuestionText(ctx context.Context, text string, taskType string) ([]float32, error) {
	if strings.TrimSpace(geminiKey) == "" || geminiKey == "YOUR_GEMINI_KEY_HERE" {
		return nil, fmt.Errorf("Gemini API key is required for vector embeddings")
	}
	text = boundEmbeddingInput(text)
	body, _ := json.Marshal(map[string]any{
		"model":                "models/gemini-embedding-001",
		"content":              map[string]any{"parts": []any{map[string]string{"text": text}}},
		"taskType":             taskType,
		"outputDimensionality": questionEmbeddingDims,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent", strings.NewReader(string(body)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", geminiKey)
	client := &http.Client{Timeout: 12 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("embedding API returned HTTP %d", resp.StatusCode)
	}
	var result struct {
		Embedding struct {
			Values []float32 `json:"values"`
		} `json:"embedding"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if len(result.Embedding.Values) != questionEmbeddingDims {
		return nil, fmt.Errorf("unexpected embedding dimensions: %d", len(result.Embedding.Values))
	}
	return result.Embedding.Values, nil
}

func embedQuestionBatch(ctx context.Context, texts []string, taskType string) ([][]float32, error) {
	if strings.TrimSpace(geminiKey) == "" || geminiKey == "YOUR_GEMINI_KEY_HERE" {
		return nil, fmt.Errorf("Gemini API key is required for vector embeddings")
	}
	requests := make([]map[string]any, 0, len(texts))
	for _, text := range texts {
		text = boundEmbeddingInput(text)
		requests = append(requests, map[string]any{
			"model":                "models/gemini-embedding-001",
			"content":              map[string]any{"parts": []any{map[string]string{"text": text}}},
			"taskType":             taskType,
			"outputDimensionality": questionEmbeddingDims,
		})
	}
	body, _ := json.Marshal(map[string]any{"requests": requests})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents", strings.NewReader(string(body)))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-goog-api-key", geminiKey)
	resp, err := (&http.Client{Timeout: 20 * time.Second}).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("embedding API returned HTTP %d", resp.StatusCode)
	}
	var result struct {
		Embeddings []struct {
			Values []float32 `json:"values"`
		} `json:"embeddings"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}
	if len(result.Embeddings) != len(texts) {
		return nil, fmt.Errorf("embedding response count mismatch")
	}
	vectors := make([][]float32, len(result.Embeddings))
	for i, embedding := range result.Embeddings {
		if len(embedding.Values) != questionEmbeddingDims {
			return nil, fmt.Errorf("unexpected embedding dimensions: %d", len(embedding.Values))
		}
		vectors[i] = embedding.Values
	}
	return vectors, nil
}

func boundEmbeddingInput(text string) string {
	runes := []rune(text)
	if len(runes) > 6000 {
		return string(runes[:6000])
	}
	return text
}

func questionMemoryID(userID, question string) string {
	sum := sha256.Sum256([]byte(userID + "\x00" + strings.ToLower(strings.Join(strings.Fields(question), " "))))
	return hex.EncodeToString(sum[:])
}

var (
	guestQuestionsMu   sync.RWMutex
	guestQuestionsByID = make(map[string][]string)
)

func recordGuestDoneQuestions(guestID string, questions []string) {
	if strings.TrimSpace(guestID) == "" || len(questions) == 0 {
		return
	}
	guestQuestionsMu.Lock()
	defer guestQuestionsMu.Unlock()
	existing := guestQuestionsByID[guestID]
	seen := make(map[string]bool)
	for _, q := range existing {
		seen[strings.ToLower(strings.TrimSpace(q))] = true
	}
	for _, q := range questions {
		clean := strings.TrimSpace(q)
		key := strings.ToLower(clean)
		if len(clean) >= 10 && !seen[key] {
			seen[key] = true
			existing = append(existing, clean)
		}
	}
	guestQuestionsByID[guestID] = existing
}

func getGuestDoneQuestions(guestID string) []string {
	if strings.TrimSpace(guestID) == "" {
		return nil
	}
	guestQuestionsMu.RLock()
	defer guestQuestionsMu.RUnlock()
	list := guestQuestionsByID[guestID]
	if len(list) == 0 {
		return nil
	}
	return append([]string(nil), list...)
}

func clearGuestDoneQuestions(guestID string) {
	if strings.TrimSpace(guestID) == "" {
		return
	}
	guestQuestionsMu.Lock()
	defer guestQuestionsMu.Unlock()
	delete(guestQuestionsByID, guestID)
}

func removeGuestDoneQuestion(guestID, question string) {
	if strings.TrimSpace(guestID) == "" || strings.TrimSpace(question) == "" {
		return
	}
	guestQuestionsMu.Lock()
	defer guestQuestionsMu.Unlock()
	target := strings.ToLower(strings.TrimSpace(question))
	existing := guestQuestionsByID[guestID]
	filtered := make([]string, 0, len(existing))
	for _, q := range existing {
		if strings.ToLower(strings.TrimSpace(q)) != target {
			filtered = append(filtered, q)
		}
	}
	guestQuestionsByID[guestID] = filtered
}

func deleteQuestionMemory(targetID, question string, clearAll bool) {
	if !isMongoEnabled() || strings.TrimSpace(targetID) == "" {
		return
	}
	coll := mongoDatabase.Collection(questionMemoryCollection)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if clearAll {
		_, _ = coll.DeleteMany(ctx, bson.M{"userId": targetID})
	} else if strings.TrimSpace(question) != "" {
		docID := questionMemoryID(targetID, question)
		_, _ = coll.DeleteOne(ctx, bson.M{"_id": docID})
	}
}

// rememberQuestions records every generated or answered question without a per-user count limit.
func rememberQuestions(userID string, questions []string) {
	if strings.TrimSpace(userID) == "" || len(questions) == 0 {
		return
	}
	clean := make([]string, 0, len(questions))
	seen := make(map[string]bool)
	for _, q := range questions {
		q = strings.TrimSpace(strings.Join(strings.Fields(q), " "))
		key := strings.ToLower(q)
		if len([]rune(q)) >= 10 && !seen[key] {
			seen[key] = true
			clean = append(clean, q)
		}
	}
	if len(clean) == 0 {
		return
	}
	if strings.HasPrefix(userID, "guest:") {
		recordGuestDoneQuestions(userID, clean)
	} else {
		if _, err := addUserDoneQuestions(userID, clean); err != nil {
			logWarn("[QuestionMemory] Could not save questions for user %s: %v", userID, err)
			return
		}
	}
	if !isMongoEnabled() || strings.TrimSpace(geminiKey) == "" || geminiKey == "YOUR_GEMINI_KEY_HERE" {
		return
	}
	go func(uid string, qs []string) {
		coll := mongoDatabase.Collection(questionMemoryCollection)
		for start := 0; start < len(qs); start += 100 {
			end := minInt(start+100, len(qs))
			batch := qs[start:end]
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			vectors, err := embedQuestionBatch(ctx, batch, "RETRIEVAL_DOCUMENT")
			if err == nil {
				docs := make([]mongo.WriteModel, 0, len(batch))
				for i, q := range batch {
					doc := questionMemoryDocument{ID: questionMemoryID(uid, q), UserID: uid, Question: q, Embedding: vectors[i], CreatedAt: time.Now().UTC()}
					docs = append(docs, mongo.NewReplaceOneModel().SetFilter(bson.M{"_id": doc.ID}).SetReplacement(doc).SetUpsert(true))
				}
				_, err = coll.BulkWrite(ctx, docs, options.BulkWrite().SetOrdered(false))
			}
			cancel()
			if err != nil {
				logWarn("[QuestionMemory] Vector indexing failed for user %s: %v", uid, err)
				return
			}
		}
	}(userID, clean)
}

var questionTerms = regexp.MustCompile(`[a-z0-9+#.]+`)

func lexicalQuestionFallback(query string, questions []string) []string {
	terms := make(map[string]bool)
	for _, term := range questionTerms.FindAllString(strings.ToLower(query), -1) {
		if len(term) > 2 {
			terms[term] = true
		}
	}
	type scoredQuestion struct {
		text  string
		score int
		order int
	}
	scored := make([]scoredQuestion, 0, len(questions))
	for i, q := range questions {
		text := strings.ToLower(q)
		score := 0
		for term := range terms {
			if strings.Contains(text, term) {
				score++
			}
		}
		if score > 0 {
			scored = append(scored, scoredQuestion{q, score, i})
		}
	}
	sort.SliceStable(scored, func(i, j int) bool { return scored[i].score > scored[j].score })
	result := make([]string, 0, len(scored))
	for _, item := range scored {
		result = append(result, item.text)
	}
	return result
}

func prioritizeQuestionMemory(query string, questions []string) []string {
	if relevant := lexicalQuestionFallback(query, questions); len(relevant) > 0 {
		return relevant
	}
	recent := make([]string, 0, len(questions))
	for i := len(questions) - 1; i >= 0; i-- {
		recent = append(recent, questions[i])
	}
	return recent
}

func retrieveQuestionMemoryForID(targetID string, memoryQuestions []string, query string) []string {
	if strings.TrimSpace(targetID) == "" && len(memoryQuestions) == 0 {
		return nil
	}
	ordered := prioritizeQuestionMemory(query, memoryQuestions)
	if isMongoEnabled() && strings.TrimSpace(targetID) != "" && strings.TrimSpace(query) != "" && strings.TrimSpace(geminiKey) != "" && geminiKey != "YOUR_GEMINI_KEY_HERE" {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		vector, err := embedQuestionText(ctx, query, "RETRIEVAL_QUERY")
		if err == nil {
			coll := mongoDatabase.Collection(questionMemoryCollection)
			candidateCount := minInt(10000, maxInt(200, len(memoryQuestions)*5))
			resultLimit := minInt(1000, maxInt(40, len(memoryQuestions)))
			pipeline := mongo.Pipeline{
				{{Key: "$vectorSearch", Value: bson.D{{Key: "index", Value: questionVectorIndex}, {Key: "path", Value: "embedding"}, {Key: "queryVector", Value: vector}, {Key: "numCandidates", Value: candidateCount}, {Key: "limit", Value: resultLimit}, {Key: "filter", Value: bson.D{{Key: "userId", Value: targetID}}}}}},
				{{Key: "$project", Value: bson.D{{Key: "question", Value: 1}, {Key: "_id", Value: 0}}}},
			}
			cur, aggErr := coll.Aggregate(ctx, pipeline)
			if aggErr == nil {
				var docs []struct {
					Question string `bson:"question"`
				}
				if cur.All(ctx, &docs) == nil && len(docs) > 0 {
					vectorRanked := make([]string, 0, len(docs)+len(ordered))
					for _, doc := range docs {
						vectorRanked = append(vectorRanked, doc.Question)
					}
					vectorRanked = append(vectorRanked, ordered...)
					ordered = vectorRanked
				}
				_ = cur.Close(ctx)
			}
		}
	}
	return fitQuestionMemoryContext(ordered)
}

func retrieveQuestionMemory(user *User, query string) []string {
	if user == nil {
		return nil
	}
	questions := append([]string(nil), user.DoneQuestions...)
	questions = append(questions, user.ImportedQuestions...)
	return retrieveQuestionMemoryForID(user.ID, questions, query)
}

func retrieveGuestQuestionMemory(guestID string, explicitExcluded []string, query string) []string {
	questions := append(getGuestDoneQuestions(guestID), explicitExcluded...)
	return retrieveQuestionMemoryForID(guestID, questions, query)
}

func fitQuestionMemoryContext(questions []string) []string {
	seen := make(map[string]bool)
	selected := make([]string, 0, len(questions))
	used := 0
	for _, q := range questions {
		q = strings.TrimSpace(q)
		key := strings.ToLower(q)
		if q == "" || seen[key] {
			continue
		}
		cost := len(q) + 1
		if used+cost > maxQuestionContextChars {
			break
		}
		seen[key] = true
		selected = append(selected, q)
		used += cost
	}
	return selected
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
