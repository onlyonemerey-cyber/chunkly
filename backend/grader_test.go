package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDetectChunks(t *testing.T) {
	used, _ := detectChunks("I like to take stock of my surroundings. The answers had been there all along! It's a concrete-jungle.",
		[]string{"take stock of the surroundings", "the answers have been there all along", "a concrete jungle", "social glue"})
	if len(used) != 3 {
		t.Fatalf("expected 3 chunks, got %v", used)
	}
}

func TestGeminiRequestAndParse(t *testing.T) {
	var body map[string]any
	var path, key, rawQuery string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, key, rawQuery = r.URL.Path, r.Header.Get("x-goog-api-key"), r.URL.RawQuery
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &body)
		ev := `{"score":71,"level":"B1+","summary":"ok","strengths":["a"],"criteria":[{"name":"Task","score":7,"comment":"c"}],"errors":[{"quote":"she say","type":"grammar","explanation":"3rd person","correction":"she says"}],"chunksUsed":[],"chunksMissing":[],"improved":"x","tips":["t"]}`
		out, _ := json.Marshal(map[string]any{
			"candidates": []map[string]any{{
				"content":      map[string]any{"role": "model", "parts": []map[string]any{{"text": "thinking...", "thought": true}, {"text": ev}}},
				"finishReason": "STOP",
			}},
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(out)
	}))
	defer srv.Close()

	tasks, err := loadTasks()
	if err != nil {
		t.Fatal(err)
	}
	g := &GeminiGrader{apiKey: "test-key", model: "gemini-test", baseURL: srv.URL, http: srv.Client()}
	ev, err := g.Evaluate(context.Background(), tasks["v-q1"], EvalRequest{TaskID: "v-q1", Answer: "she say Bangkok is busy", Lang: "ru"})
	if err != nil {
		t.Fatal(err)
	}
	if ev.Score != 71 || ev.Engine != "gemini" || len(ev.Errors) != 1 {
		t.Fatalf("bad parse: %+v", ev)
	}
	if path != "/models/gemini-test:generateContent" || key != "test-key" || rawQuery != "" {
		t.Errorf("path=%q key=%q query=%q", path, key, rawQuery)
	}
	gc, _ := body["generationConfig"].(map[string]any)
	if gc["responseMimeType"] != "application/json" || gc["responseSchema"] == nil {
		t.Errorf("generationConfig = %v", gc)
	}
	if !strings.Contains(string(mustJSON(body["contents"])), "Bangkok") {
		t.Errorf("answer not sent")
	}
}

func TestGeminiAPIError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(429)
		_, _ = w.Write([]byte(`{"error":{"code":429,"message":"quota","status":"RESOURCE_EXHAUSTED"}}`))
	}))
	defer srv.Close()
	tasks, _ := loadTasks()
	g := &GeminiGrader{apiKey: "k", model: "m", baseURL: srv.URL, http: srv.Client()}
	if _, err := g.Evaluate(context.Background(), tasks["u1-writing"], EvalRequest{Answer: "hello world"}); err == nil || !strings.Contains(err.Error(), "RESOURCE_EXHAUSTED") {
		t.Fatalf("expected quota error, got %v", err)
	}
}

func mustJSON(v any) []byte { b, _ := json.Marshal(v); return b }

func TestGeminiRetriesWithoutThinking(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		b, _ := io.ReadAll(r.Body)
		if strings.Contains(string(b), "thinkingConfig") {
			w.WriteHeader(400)
			_, _ = w.Write([]byte(`{"error":{"code":400,"message":"Thinking budget is not supported for this model.","status":"INVALID_ARGUMENT"}}`))
			return
		}
		ev := `{"score":60,"level":"B1","summary":"s","strengths":[],"criteria":[],"errors":[],"chunksUsed":[],"chunksMissing":[],"improved":"","tips":[]}`
		out, _ := json.Marshal(map[string]any{"candidates": []map[string]any{{"content": map[string]any{"parts": []map[string]any{{"text": ev}}}}}})
		_, _ = w.Write(out)
	}))
	defer srv.Close()
	tasks, _ := loadTasks()
	g := &GeminiGrader{apiKey: "k", model: "m", baseURL: srv.URL, http: srv.Client(), thinkingBudget: 512}
	ev, err := g.Evaluate(context.Background(), tasks["u1-writing"], EvalRequest{Answer: "hello world"})
	if err != nil || ev.Score != 60 || calls != 2 {
		t.Fatalf("err=%v score=%d calls=%d", err, ev.Score, calls)
	}
}

func TestGeminiFallsBackToNextModel(t *testing.T) {
	var seen []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = append(seen, r.URL.Path)
		if strings.Contains(r.URL.Path, "main-model") {
			w.WriteHeader(503)
			_, _ = w.Write([]byte(`{"error":{"code":503,"message":"The model is overloaded.","status":"UNAVAILABLE"}}`))
			return
		}
		ev := `{"score":77,"level":"B2","summary":"s","strengths":[],"criteria":[],"errors":[],"chunksUsed":[],"chunksMissing":[],"improved":"","tips":[]}`
		out, _ := json.Marshal(map[string]any{"candidates": []map[string]any{{"content": map[string]any{"parts": []map[string]any{{"text": ev}}}}}})
		_, _ = w.Write(out)
	}))
	defer srv.Close()
	tasks, _ := loadTasks()
	g := &GeminiGrader{apiKey: "k", model: "main-model", fallbacks: []string{"backup-model"}, baseURL: srv.URL, http: srv.Client(), attemptTimeout: 5e9}
	ev, err := g.Evaluate(context.Background(), tasks["u1-writing"], EvalRequest{Answer: "hello world"})
	if err != nil || ev.Score != 77 || len(seen) != 2 || !strings.Contains(seen[1], "backup-model") {
		t.Fatalf("err=%v score=%d seen=%v", err, ev.Score, seen)
	}
}
