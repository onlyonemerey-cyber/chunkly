package main

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/anthropics/anthropic-sdk-go/v2"
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func aiConfigured() bool {
	if os.Getenv("CHUNKLY_OFFLINE") == "1" {
		return false
	}
	return os.Getenv("ANTHROPIC_API_KEY") != "" || os.Getenv("ANTHROPIC_AUTH_TOKEN") != ""
}

func main() {
	tasks, err := loadTasks()
	if err != nil {
		log.Fatal(err)
	}
	var grader *ClaudeGrader
	if aiConfigured() {
		grader = newClaudeGrader()
		log.Printf("AI grader: Claude (%s)", grader.model)
	} else {
		log.Printf("AI grader: offline rule-based mode (set ANTHROPIC_API_KEY to enable Claude)")
	}

	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/course", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_, _ = w.Write(courseJSON)
	})

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		engine := "offline"
		if grader != nil {
			engine = "claude"
		}
		writeJSON(w, 200, map[string]any{"ok": true, "engine": engine})
	})

	mux.HandleFunc("POST /api/evaluate", func(w http.ResponseWriter, r *http.Request) {
		var req EvalRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil {
			writeJSON(w, 400, map[string]string{"error": "invalid JSON"})
			return
		}
		t, ok := tasks[req.TaskID]
		if !ok {
			writeJSON(w, 404, map[string]string{"error": "unknown task"})
			return
		}
		req.Answer = strings.TrimSpace(req.Answer)
		if req.Answer == "" {
			writeJSON(w, 400, map[string]string{"error": "answer is empty"})
			return
		}
		if utf8.RuneCountInString(req.Answer) > 6000 {
			writeJSON(w, 400, map[string]string{"error": "answer is too long"})
			return
		}
		if grader == nil {
			writeJSON(w, 200, offlineEvaluate(t, req))
			return
		}
		if !limiter.allow(clientIP(r)) {
			ev := offlineEvaluate(t, req)
			ev.Summary = "AI check limit reached for this hour — showing quick rule-based feedback. " + ev.Summary
			writeJSON(w, 200, ev)
			return
		}
		ev, err := grader.Evaluate(r.Context(), t, req)
		if err != nil {
			var apiErr *anthropic.Error
			if errors.As(err, &apiErr) {
				log.Printf("claude API error %d: %v", apiErr.StatusCode, err)
			} else {
				log.Printf("grader error: %v", err)
			}
			// Graceful degradation: still give the learner feedback.
			ev = offlineEvaluate(t, req)
			ev.Summary = "AI grader unavailable right now — showing quick rule-based feedback. " + ev.Summary
		}
		writeJSON(w, 200, ev)
	})

	// Serve the built React app (frontend/dist) when present.
	dist := os.Getenv("CHUNKLY_STATIC")
	if dist == "" {
		dist = filepath.Join("..", "frontend", "dist")
	}
	if st, err := os.Stat(dist); err == nil && st.IsDir() {
		files := os.DirFS(dist)
		fileServer := http.FileServer(http.FS(files))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			p := strings.TrimPrefix(r.URL.Path, "/")
			if p != "" {
				if _, err := fs.Stat(files, p); err != nil {
					r.URL.Path = "/" // SPA fallback
				}
			}
			fileServer.ServeHTTP(w, r)
		})
		log.Printf("serving frontend from %s", dist)
	}

	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
		if p := os.Getenv("PORT"); p != "" { // Render / most PaaS
			addr = ":" + p
		}
	}
	log.Printf("Chunkly API listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}
