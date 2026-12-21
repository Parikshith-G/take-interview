package main

import (
	"fmt"
	"net/smtp"
	"time"
)

const alertEmail = "ai.interviewer.messenger@gmail.com"

// sendErrorEmail fires off a plain-text email asynchronously so it never
// blocks the request. Gmail SMTP with App Password is expected via env vars
// SMTP_USER and SMTP_PASS (set these on EC2 as environment variables).
func sendErrorEmail(context string, err error) {
	go func() {
		user := getEnv("SMTP_USER", "")
		pass := getEnv("SMTP_PASS", "")
		if user == "" || pass == "" {
			logWarn("SMTP credentials not set, skipping error email")
			return
		}

		subject := "InterviewPal - Unexpected Error"
		body := fmt.Sprintf(
			"Time: %s\nContext: %s\nError: %v\n",
			time.Now().UTC().Format(time.RFC3339),
			context,
			err,
		)
		msg := fmt.Sprintf(
			"From: %s\r\nTo: %s\r\nSubject: %s\r\n\r\n%s",
			user, alertEmail, subject, body,
		)

		auth := smtp.PlainAuth("", user, pass, "smtp.gmail.com")
		if smtpErr := smtp.SendMail("smtp.gmail.com:587", auth, user, []string{alertEmail}, []byte(msg)); smtpErr != nil {
			logWarn("Failed to send error email: %v", smtpErr)
		} else {
			logInfo("Error alert email sent")
		}
	}()
}
