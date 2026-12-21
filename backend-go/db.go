package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"os"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

var (
	mongoClient   *mongo.Client
	mongoDatabase *mongo.Database
	mongoEnabled  = false
	mongoMu       sync.RWMutex

	usersByID    = make(map[string]*User)
	usersByEmail = make(map[string]*User)
	usersMu      sync.RWMutex
)

func initMongoDB() {
	uri := os.Getenv("MONGODB_URI")
	if uri == "" {
		logInfo("[MongoDB] MONGODB_URI is not set. Running with in-memory storage.")
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	// Explicitly load system cert pool so Go's pure-Go TLS can verify MongoDB Atlas certs
	rootCAs, err := x509.SystemCertPool()
	if err != nil || rootCAs == nil {
		logWarn("[MongoDB] Could not load system cert pool (%v), using empty pool.", err)
		rootCAs = x509.NewCertPool()
	}

	tlsCfg := &tls.Config{
		RootCAs:    rootCAs,
		MinVersion: tls.VersionTLS12,
	}

	serverSelectTimeout := 20 * time.Second
	clientOptions := options.Client().
		ApplyURI(uri).
		SetServerSelectionTimeout(serverSelectTimeout).
		SetTLSConfig(tlsCfg)

	client, err := mongo.Connect(ctx, clientOptions)
	if err != nil {
		logWarn("[MongoDB] Failed to create MongoDB client: %v. Running with in-memory storage.", err)
		return
	}

	if err := client.Ping(ctx, nil); err != nil {
		logWarn("[MongoDB] Ping failed to MongoDB (%v). Running with in-memory storage.", err)
		return
	}

	dbName := os.Getenv("MONGODB_DB_NAME")
	if dbName == "" {
		dbName = "interviewpal"
	}

	mongoMu.Lock()
	mongoClient = client
	mongoDatabase = client.Database(dbName)
	mongoEnabled = true
	mongoMu.Unlock()

	logInfo("[MongoDB] Successfully connected to database: %s", dbName)
	ensureQuestionMemoryIndex()

	// Pre-load existing strict sessions and candidate submissions into cache
	go syncFromMongoOnStartup()
}

func syncFromMongoOnStartup() {
	if !isMongoEnabled() {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	sessColl := mongoDatabase.Collection("strict_sessions")
	cur, err := sessColl.Find(ctx, bson.M{})
	if err == nil {
		var sessions []StrictSession
		if err := cur.All(ctx, &sessions); err == nil {
			strictSessionsMu.Lock()
			for _, s := range sessions {
				strictSessions[s.ID] = s
			}
			strictSessionsMu.Unlock()
			logInfo("[MongoDB] Pre-loaded %d strict sessions into cache.", len(sessions))
		}
	}

	subColl := mongoDatabase.Collection("candidate_submissions")
	subCur, err := subColl.Find(ctx, bson.M{})
	if err == nil {
		var subs []CandidateSubmission
		if err := subCur.All(ctx, &subs); err == nil {
			submissionsMu.Lock()
			for _, sub := range subs {
				candidateSubmissions[sub.SessionID] = append(candidateSubmissions[sub.SessionID], sub)
			}
			submissionsMu.Unlock()
			logInfo("[MongoDB] Pre-loaded %d candidate submissions into cache.", len(subs))
		}
	}

	userColl := mongoDatabase.Collection("users")
	_, _ = userColl.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys:    bson.M{"email": 1},
		Options: options.Index().SetUnique(true),
	})
	userCur, err := userColl.Find(ctx, bson.M{})
	if err == nil {
		var users []User
		if err := userCur.All(ctx, &users); err == nil {
			usersMu.Lock()
			for i := range users {
				u := &users[i]
				if isGodEmail(u.Email) {
					u.Role = "god"
				} else if u.Role == "" {
					u.Role = "user"
				}
				usersByID[u.ID] = u
				usersByEmail[strings.ToLower(strings.TrimSpace(u.Email))] = u
			}
			usersMu.Unlock()
			logInfo("[MongoDB] Pre-loaded %d users into cache.", len(users))
		}
	}
}

func isMongoEnabled() bool {
	mongoMu.RLock()
	defer mongoMu.RUnlock()
	return mongoEnabled && mongoDatabase != nil
}

// saveStrictSession persists session to memory and MongoDB
func saveStrictSession(sess StrictSession) error {
	strictSessionsMu.Lock()
	strictSessions[sess.ID] = sess
	strictSessionsMu.Unlock()

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("strict_sessions")
		opts := options.Replace().SetUpsert(true)
		_, err := coll.ReplaceOne(ctx, bson.M{"id": sess.ID}, sess, opts)
		if err != nil {
			logWarn("[MongoDB] Failed to persist session %s: %v", sess.ID, err)
			return err
		}
	}
	return nil
}

// getStrictSessionByID retrieves session from memory or MongoDB
func getStrictSessionByID(id string) (StrictSession, bool) {
	strictSessionsMu.RLock()
	sess, exists := strictSessions[id]
	strictSessionsMu.RUnlock()
	if exists {
		return sess, true
	}

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("strict_sessions")
		var s StrictSession
		err := coll.FindOne(ctx, bson.M{"id": id}).Decode(&s)
		if err == nil {
			strictSessionsMu.Lock()
			strictSessions[s.ID] = s
			strictSessionsMu.Unlock()
			return s, true
		}
	}

	return StrictSession{}, false
}

// getAllStrictSessions retrieves all sessions from MongoDB or in-memory map
func getAllStrictSessions() []StrictSession {
	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("strict_sessions")
		findOpts := options.Find().SetSort(bson.D{{Key: "createdAt", Value: -1}})
		cur, err := coll.Find(ctx, bson.M{}, findOpts)
		if err == nil {
			var sessions []StrictSession
			if err := cur.All(ctx, &sessions); err == nil && len(sessions) > 0 {
				return sessions
			}
		}
	}

	strictSessionsMu.RLock()
	defer strictSessionsMu.RUnlock()
	res := make([]StrictSession, 0, len(strictSessions))
	for _, s := range strictSessions {
		res = append(res, s)
	}
	sort.Slice(res, func(i, j int) bool {
		return res[i].CreatedAt > res[j].CreatedAt
	})
	return res
}

// saveCandidateSubmission persists submission to memory and MongoDB
func saveCandidateSubmission(sub CandidateSubmission) error {
	submissionsMu.Lock()
	candidateSubmissions[sub.SessionID] = append(candidateSubmissions[sub.SessionID], sub)
	submissionsMu.Unlock()

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("candidate_submissions")
		opts := options.Replace().SetUpsert(true)
		_, err := coll.ReplaceOne(ctx, bson.M{"id": sub.ID}, sub, opts)
		if err != nil {
			logWarn("[MongoDB] Failed to persist candidate submission %s: %v", sub.ID, err)
			return err
		}
	}
	return nil
}

// getCandidateSubmissionsBySession retrieves submissions from memory or MongoDB
func getCandidateSubmissionsBySession(sessionID string) []CandidateSubmission {
	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("candidate_submissions")
		cur, err := coll.Find(ctx, bson.M{"sessionId": sessionID})
		if err == nil {
			var subs []CandidateSubmission
			if err := cur.All(ctx, &subs); err == nil && len(subs) > 0 {
				return subs
			}
		}
	}

	submissionsMu.RLock()
	subs := candidateSubmissions[sessionID]
	submissionsMu.RUnlock()

	if subs == nil {
		return []CandidateSubmission{}
	}
	return subs
}

// hasCandidateSubmitted checks if an email already has a completed or recorded attempt in this session
func hasCandidateSubmitted(sessionID, email string) bool {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if cleanEmail == "" || sessionID == "" {
		return false
	}

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("candidate_submissions")
		count, err := coll.CountDocuments(ctx, bson.M{
			"sessionId":      sessionID,
			"candidateEmail": bson.M{"$regex": "^" + regexp.QuoteMeta(cleanEmail) + "$", "$options": "i"},
		})
		if err == nil && count > 0 {
			return true
		}
	}

	submissionsMu.RLock()
	subs := candidateSubmissions[sessionID]
	submissionsMu.RUnlock()

	for _, s := range subs {
		if strings.ToLower(strings.TrimSpace(s.CandidateEmail)) == cleanEmail {
			return true
		}
	}
	return false
}

// -------------------------------------------------------------
// User Management & Cloud Done Questions CRUD
// -------------------------------------------------------------

// saveUser persists user to memory and MongoDB
func saveUser(user *User) error {
	if user == nil {
		return errors.New("cannot save nil user")
	}
	cleanEmail := strings.ToLower(strings.TrimSpace(user.Email))
	user.Email = cleanEmail
	if isGodEmail(cleanEmail) {
		user.Role = "god"
	} else if user.Role == "" {
		user.Role = "user"
	}
	if user.UpdatedAt == 0 {
		user.UpdatedAt = time.Now().UnixMilli()
	}

	usersMu.Lock()
	usersByID[user.ID] = user
	usersByEmail[cleanEmail] = user
	usersMu.Unlock()

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("users")
		opts := options.Replace().SetUpsert(true)
		_, err := coll.ReplaceOne(ctx, bson.M{"id": user.ID}, user, opts)
		if err != nil {
			logWarn("[MongoDB] Failed to persist user %s (%s): %v", user.ID, user.Email, err)
			return err
		}
	}
	return nil
}

// getUserByEmail retrieves user by email from memory or MongoDB
func getUserByEmail(email string) (*User, bool) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if cleanEmail == "" {
		return nil, false
	}

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("users")
		var u User
		err := coll.FindOne(ctx, bson.M{
			"email": bson.M{"$regex": "^" + regexp.QuoteMeta(cleanEmail) + "$", "$options": "i"},
		}).Decode(&u)
		if err == nil {
			usersMu.Lock()
			usersByID[u.ID] = &u
			usersByEmail[cleanEmail] = &u
			usersMu.Unlock()
			return &u, true
		}
	}

	usersMu.RLock()
	user, exists := usersByEmail[cleanEmail]
	usersMu.RUnlock()
	if exists {
		return user, true
	}
	return nil, false
}

// getUserByEmailOrUsername retrieves user by email or by username/name from memory or MongoDB
func getUserByEmailOrUsername(identifier string) (*User, bool) {
	clean := strings.TrimSpace(identifier)
	if clean == "" {
		return nil, false
	}

	// 1. Try email lookup first
	if user, exists := getUserByEmail(clean); exists {
		return user, true
	}

	// 2. Try in-memory username/name lookup (case-insensitive)
	cleanLower := strings.ToLower(clean)
	usersMu.RLock()
	for _, u := range usersByID {
		if strings.ToLower(strings.TrimSpace(u.Name)) == cleanLower {
			usersMu.RUnlock()
			return u, true
		}
	}
	usersMu.RUnlock()

	// 3. Try MongoDB username/name lookup
	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("users")
		var u User
		err := coll.FindOne(ctx, bson.M{
			"name": bson.M{"$regex": "^" + regexp.QuoteMeta(clean) + "$", "$options": "i"},
		}).Decode(&u)
		if err == nil {
			usersMu.Lock()
			usersByID[u.ID] = &u
			usersByEmail[strings.ToLower(strings.TrimSpace(u.Email))] = &u
			usersMu.Unlock()
			return &u, true
		}
	}

	return nil, false
}

// getUserByID retrieves user by unique ID from memory or MongoDB
func getUserByID(id string) (*User, bool) {
	cleanID := strings.TrimSpace(id)
	if cleanID == "" {
		return nil, false
	}

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		coll := mongoDatabase.Collection("users")
		var u User
		err := coll.FindOne(ctx, bson.M{"id": cleanID}).Decode(&u)
		if err == nil {
			usersMu.Lock()
			usersByID[u.ID] = &u
			usersByEmail[strings.ToLower(strings.TrimSpace(u.Email))] = &u
			usersMu.Unlock()
			return &u, true
		}
	}

	usersMu.RLock()
	user, exists := usersByID[cleanID]
	usersMu.RUnlock()
	if exists {
		return user, true
	}
	return nil, false
}

// addUserDoneQuestions appends unique completed questions to the user's profile and database
func addUserDoneQuestions(userID string, newQuestions []string) ([]string, error) {
	if len(newQuestions) == 0 {
		if u, ok := getUserByID(userID); ok {
			return u.DoneQuestions, nil
		}
		return nil, errors.New("user not found")
	}

	// Clean and filter new questions
	cleaned := make([]string, 0, len(newQuestions))
	seenIncoming := make(map[string]bool)
	for _, q := range newQuestions {
		trimmed := strings.TrimSpace(q)
		if len(trimmed) < 10 {
			continue
		}
		lower := strings.ToLower(trimmed)
		if !seenIncoming[lower] {
			seenIncoming[lower] = true
			cleaned = append(cleaned, trimmed)
		}
	}

	if len(cleaned) == 0 {
		if u, ok := getUserByID(userID); ok {
			return u.DoneQuestions, nil
		}
		return nil, errors.New("user not found")
	}

	usersMu.Lock()
	user, exists := usersByID[userID]
	if !exists {
		usersMu.Unlock()
		return nil, errors.New("user not found")
	}

	existingMap := make(map[string]bool, len(user.DoneQuestions))
	for _, q := range user.DoneQuestions {
		existingMap[strings.ToLower(strings.TrimSpace(q))] = true
	}

	addedCount := 0
	for _, q := range cleaned {
		lower := strings.ToLower(q)
		if !existingMap[lower] {
			existingMap[lower] = true
			user.DoneQuestions = append(user.DoneQuestions, q)
			addedCount++
		}
	}
	user.UpdatedAt = time.Now().UnixMilli()
	currentDone := user.DoneQuestions
	usersMu.Unlock()

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		coll := mongoDatabase.Collection("users")
		_, err := coll.UpdateOne(ctx,
			bson.M{"id": userID},
			bson.M{
				"$addToSet": bson.M{
					"doneQuestions": bson.M{"$each": cleaned},
				},
				"$set": bson.M{
					"updatedAt": time.Now().UnixMilli(),
				},
			},
		)
		if err != nil {
			logWarn("[MongoDB] Failed to update doneQuestions for user %s: %v", userID, err)
			return currentDone, err
		}
		logInfo("[MongoDB] Saved %d new done questions for user %s", len(cleaned), userID)
	}

	logInfo("[DoneQuestions] Added %d new questions for user %s (total: %d)", addedCount, userID, len(currentDone))
	return currentDone, nil
}

// updateUserImportedQuestions maintains the separate archive populated from uploaded files.
func updateUserImportedQuestions(userID string, add, remove []string, clear bool) ([]string, error) {
	usersMu.Lock()
	user, exists := usersByID[userID]
	if !exists {
		usersMu.Unlock()
		return nil, errors.New("user not found")
	}

	if clear {
		user.ImportedQuestions = []string{}
	} else {
		questions := make([]string, 0, len(user.ImportedQuestions)+len(add))
		seen := make(map[string]bool)
		for _, question := range user.ImportedQuestions {
			clean := strings.TrimSpace(question)
			key := strings.ToLower(clean)
			if clean != "" && !seen[key] {
				seen[key] = true
				questions = append(questions, clean)
			}
		}

		removeSet := make(map[string]bool, len(remove))
		for _, question := range remove {
			removeSet[strings.ToLower(strings.TrimSpace(question))] = true
		}
		if len(removeSet) > 0 {
			filtered := questions[:0]
			for _, question := range questions {
				if !removeSet[strings.ToLower(question)] {
					filtered = append(filtered, question)
				}
			}
			questions = filtered
			seen = make(map[string]bool, len(questions))
			for _, question := range questions {
				seen[strings.ToLower(question)] = true
			}
		}

		for _, question := range add {
			clean := strings.TrimSpace(question)
			key := strings.ToLower(clean)
			if len([]rune(clean)) >= 10 && !seen[key] {
				seen[key] = true
				questions = append(questions, clean)
			}
		}
		user.ImportedQuestions = questions
	}
	user.UpdatedAt = time.Now().UnixMilli()
	result := append([]string(nil), user.ImportedQuestions...)
	usersMu.Unlock()

	if err := saveUser(user); err != nil {
		return nil, err
	}
	return result, nil
}

// clearUserDoneQuestions resets the user's question history in memory and MongoDB
func clearUserDoneQuestions(userID string) error {
	usersMu.Lock()
	user, exists := usersByID[userID]
	if !exists {
		usersMu.Unlock()
		return errors.New("user not found")
	}
	user.DoneQuestions = []string{}
	user.UpdatedAt = time.Now().UnixMilli()
	usersMu.Unlock()

	if isMongoEnabled() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		coll := mongoDatabase.Collection("users")
		_, err := coll.UpdateOne(ctx,
			bson.M{"id": userID},
			bson.M{
				"$set": bson.M{
					"doneQuestions": []string{},
					"updatedAt":     time.Now().UnixMilli(),
				},
			},
		)
		if err != nil {
			return err
		}
		_, err = mongoDatabase.Collection(questionMemoryCollection).DeleteMany(ctx, bson.M{"userId": userID})
		if err != nil {
			logWarn("[QuestionMemory] Failed to clear vector memory for user %s: %v", userID, err)
		}
		return err
	}
	return nil
}

func isGodEmail(email string) bool {
	e := strings.ToLower(strings.TrimSpace(email))
	return e == "parikshithkugve@gmail.com" || e == "parikshithkugve@gmail"
}

func isUserGod(user *User) bool {
	if user == nil {
		return false
	}
	return isGodEmail(user.Email) || user.Role == "god"
}

func isUserAdminOrGod(user *User) bool {
	if user == nil {
		return false
	}
	return isUserGod(user) || user.Role == "admin"
}

// checkAndUpdateUserInterviewRateLimit checks if user started an AI interview in the last 5 minutes (300 seconds).
// If rate-limited, returns (false, remainingSeconds).
// If allowed, updates LastInterviewStartedAt in memory and MongoDB, returning (true, 0).
// Cooldown is completely waived for Admins and God!
func checkAndUpdateUserInterviewRateLimit(userID string) (bool, int64) {
	usersMu.Lock()
	user, exists := usersByID[userID]
	if !exists {
		usersMu.Unlock()
		return true, 0
	}

	// 5-minute cooldown is waived for Admins and God!
	if isUserAdminOrGod(user) {
		usersMu.Unlock()
		return true, 0
	}

	now := time.Now().Unix()
	const cooldown = 300 // 5 minutes (300 seconds)

	if user.LastInterviewStartedAt > 0 {
		elapsed := now - user.LastInterviewStartedAt
		if elapsed < cooldown {
			remaining := cooldown - elapsed
			usersMu.Unlock()
			return false, remaining
		}
	}

	user.LastInterviewStartedAt = now
	user.UpdatedAt = time.Now().UnixMilli()
	usersMu.Unlock()

	if isMongoEnabled() {
		go func(uid string, ts int64) {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			coll := mongoDatabase.Collection("users")
			_, err := coll.UpdateOne(ctx,
				bson.M{"id": uid},
				bson.M{
					"$set": bson.M{
						"lastInterviewStartedAt": ts,
						"updatedAt":              time.Now().UnixMilli(),
					},
				},
			)
			if err != nil {
				logWarn("[MongoDB] Failed to update lastInterviewStartedAt for user %s: %v", uid, err)
			}
		}(userID, now)
	}

	return true, 0
}

// listAllAdmins returns God details and list of active Admin users
func listAllAdmins() (AdminUserItem, []AdminUserItem) {
	usersMu.RLock()
	defer usersMu.RUnlock()

	godItem := AdminUserItem{
		ID:        "usr_god_parikshith",
		Email:     "parikshithkugve@gmail.com",
		Name:      "Parikshith (God)",
		Role:      "god",
		CreatedAt: 1700000000000,
	}

	var adminList []AdminUserItem
	seen := make(map[string]bool)

	for _, u := range usersByID {
		clean := strings.ToLower(strings.TrimSpace(u.Email))
		if isGodEmail(clean) {
			godItem = AdminUserItem{
				ID:        u.ID,
				Email:     u.Email,
				Name:      u.Name,
				Role:      "god",
				Avatar:    u.Avatar,
				CreatedAt: u.CreatedAt,
			}
			continue
		}
		if u.Role == "admin" && !seen[clean] {
			seen[clean] = true
			adminList = append(adminList, AdminUserItem{
				ID:        u.ID,
				Email:     u.Email,
				Name:      u.Name,
				Role:      "admin",
				Avatar:    u.Avatar,
				CreatedAt: u.CreatedAt,
			})
		}
	}

	sort.Slice(adminList, func(i, j int) bool {
		return adminList[i].Email < adminList[j].Email
	})

	return godItem, adminList
}

// grantAdminRole promotes a user to Admin (or creates an authorized admin account if new)
func grantAdminRole(email string) (*User, error) {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if cleanEmail == "" || !strings.Contains(cleanEmail, "@") {
		return nil, errors.New("a valid email address is required")
	}

	if isGodEmail(cleanEmail) {
		return nil, errors.New("target user is already God")
	}

	user, exists := getUserByEmail(cleanEmail)
	if !exists {
		user = &User{
			ID:           "usr_admin_" + sanitizeSlug(cleanEmail),
			Email:        cleanEmail,
			Name:         strings.Split(cleanEmail, "@")[0],
			AuthProvider: "google",
			IsVerified:   true,
			Role:         "admin",
			CreatedAt:    time.Now().UnixMilli(),
			UpdatedAt:    time.Now().UnixMilli(),
		}
	} else {
		user.Role = "admin"
		user.UpdatedAt = time.Now().UnixMilli()
	}

	if err := saveUser(user); err != nil {
		return nil, err
	}
	logInfo("[Roles] Successfully granted Admin role to: %s", cleanEmail)
	return user, nil
}

// revokeAdminRole demotes an Admin back to regular user. God cannot be removed.
func revokeAdminRole(email string) error {
	cleanEmail := strings.ToLower(strings.TrimSpace(email))
	if cleanEmail == "" {
		return errors.New("email is required")
	}

	if isGodEmail(cleanEmail) {
		return errors.New("cannot remove or demote God")
	}

	user, exists := getUserByEmail(cleanEmail)
	if !exists {
		return errors.New("user not found")
	}

	user.Role = "user"
	user.UpdatedAt = time.Now().UnixMilli()
	if err := saveUser(user); err != nil {
		return err
	}
	logInfo("[Roles] Successfully revoked Admin role from %s (demoted to user)", cleanEmail)
	return nil
}
