package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

func TestDetectChunks(t *testing.T) {
	used, _ := detectChunks("I like to take stock of my surroundings. The answers had been there all along! It's a concrete-jungle.",
		[]string{"take stock of the surroundings", "the answers have been there all along", "a concrete jungle", "social glue"})
	if len(used) != 3 {
		t.Fatalf("expected 3 chunks, got %v", used)
	}
}

func TestClaudeRequestAndParse(t *testing.T) {
	var body map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &body)
		if !strings.Contains(r.Header.Get("anthropic-beta"), "server-side-fallback") {
			t.Errorf("missing fallback beta header: %q", r.Header.Get("anthropic-beta"))
		}
		ev := `{"score":71,"level":"B1+","summary":"ok","strengths":["a"],"criteria":[{"name":"Task","score":7,"comment":"c"}],"errors":[{"quote":"she say","type":"grammar","explanation":"3rd person","correction":"she says"}],"chunksUsed":[],"chunksMissing":[],"improved":"x","tips":["t"]}`
		out, _ := json.Marshal(map[string]any{
			"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-5",
			"stop_reason": "end_turn", "content": []map[string]any{{"type": "text", "text": ev}},
			"usage": map[string]any{"input_tokens": 1, "output_tokens": 1},
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(out)
	}))
	defer srv.Close()

	tasks, err := loadTasks()
	if err != nil {
		t.Fatal(err)
	}
	g := &ClaudeGrader{client: anthropic.NewClient(option.WithBaseURL(srv.URL), option.WithAPIKey("test")), model: "claude-opus-5-5", effort: anthropic.BetaOutputConfigEffortMedium}
	ev, err := g.Evaluate(context.Background(), tasks["v-q1"], EvalRequest{TaskID: "v-q1", Answer: "she say Bangkok is busy", Lang: "ru"})
	if err != nil {
		t.Fatal(err)
	}
	if ev.Score != 71 || ev.Engine != "claude" || len(ev.Errors) != 1 {
		t.Fatalf("bad parse: %+v", ev)
	}
	if body["fallbacks"] != "default" {
		t.Errorf("fallbacks = %v", body["fallbacks"])
	}
	oc, _ := body["output_config"].(map[string]any)
	if oc["effort"] != "medium" || oc["format"] == nil {
		t.Errorf("output_config = %v", oc)
	}
}
