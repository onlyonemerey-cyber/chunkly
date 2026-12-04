package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// Response schema in the Gemini (OpenAPI subset) format.
var geminiSchema = map[string]any{
	"type":             "OBJECT",
	"required":         []string{"score", "level", "summary", "strengths", "criteria", "errors", "chunksUsed", "chunksMissing", "improved", "tips"},
	"propertyOrdering": []string{"score", "level", "summary", "strengths", "criteria", "errors", "chunksUsed", "chunksMissing", "improved", "tips"},
	"properties": map[string]any{
		"score":     map[string]any{"type": "INTEGER"},
		"level":     map[string]any{"type": "STRING"},
		"summary":   map[string]any{"type": "STRING"},
		"strengths": map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
		"criteria": map[string]any{"type": "ARRAY", "items": map[string]any{
			"type":     "OBJECT",
			"required": []string{"name", "score", "comment"},
			"properties": map[string]any{
				"name": map[string]any{"type": "STRING"}, "score": map[string]any{"type": "INTEGER"}, "comment": map[string]any{"type": "STRING"},
			},
		}},
		"errors": map[string]any{"type": "ARRAY", "items": map[string]any{
			"type":     "OBJECT",
			"required": []string{"quote", "type", "explanation", "correction"},
			"properties": map[string]any{
				"quote": map[string]any{"type": "STRING"}, "type": map[string]any{"type": "STRING"},
				"explanation": map[string]any{"type": "STRING"}, "correction": map[string]any{"type": "STRING"},
			},
		}},
		"chunksUsed":    map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
		"chunksMissing": map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
		"improved":      map[string]any{"type": "STRING"},
		"tips":          map[string]any{"type": "ARRAY", "items": map[string]any{"type": "STRING"}},
	},
}

type GeminiGrader struct {
	apiKey         string
	model          string
	fallbacks      []string // tried in order when the main model is overloaded or slow
	attemptTimeout time.Duration
	baseURL        string
	http           *http.Client
	thinkingBudget int
}

func newGeminiGrader() *GeminiGrader {
	model := os.Getenv("GEMINI_MODEL")
	if model == "" {
		model = "gemini-flash-lite-latest"
	}
	thinkingBudget := 512
	if v, err := strconv.Atoi(os.Getenv("GEMINI_THINKING_BUDGET")); err == nil && v >= 0 {
		thinkingBudget = v
	}
	fallbacks := []string{"gemini-flash-latest"}
	if v, ok := os.LookupEnv("GEMINI_FALLBACK_MODELS"); ok {
		fallbacks = nil
		for _, m := range strings.Split(v, ",") {
			if m = strings.TrimSpace(m); m != "" && m != model {
				fallbacks = append(fallbacks, m)
			}
		}
	}
	return &GeminiGrader{
		fallbacks:      fallbacks,
		attemptTimeout: 25 * time.Second,
		apiKey:         os.Getenv("GEMINI_API_KEY"),
		model:          model,
		baseURL:        "https://generativelanguage.googleapis.com/v1beta",
		http:           &http.Client{Timeout: 60 * time.Second},
		thinkingBudget: thinkingBudget,
	}
}

type geminiPart struct {
	Text    string `json:"text"`
	Thought bool   `json:"thought,omitempty"`
}

type geminiResponse struct {
	Candidates []struct {
		Content      struct{ Parts []geminiPart } `json:"content"`
		FinishReason string                       `json:"finishReason"`
	} `json:"candidates"`
	PromptFeedback struct {
		BlockReason string `json:"blockReason"`
	} `json:"promptFeedback"`
	Error *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Status  string `json:"status"`
	} `json:"error"`
}

func (g *GeminiGrader) Evaluate(ctx context.Context, t *GradableTask, req EvalRequest) (Evaluation, error) {
	wc := len(words(req.Answer))
	used, _ := detectChunks(req.Answer, t.TargetChunks)
	brief := buildTaskBrief(t, req, wc, used)

	gr, err := g.generateWithFallback(ctx, brief)
	if err != nil {
		return Evaluation{}, err
	}
	if gr.PromptFeedback.BlockReason != "" {
		return Evaluation{}, fmt.Errorf("gemini blocked the prompt: %s", gr.PromptFeedback.BlockReason)
	}
	if len(gr.Candidates) == 0 {
		return Evaluation{}, fmt.Errorf("gemini returned no candidates")
	}
	var text strings.Builder
	for _, p := range gr.Candidates[0].Content.Parts {
		if !p.Thought {
			text.WriteString(p.Text)
		}
	}
	out := text.String()
	if i, j := strings.Index(out, "{"), strings.LastIndex(out, "}"); i >= 0 && j > i {
		out = out[i : j+1]
	}
	var ev Evaluation
	if err := json.Unmarshal([]byte(out), &ev); err != nil {
		return Evaluation{}, fmt.Errorf("could not parse gemini output (finishReason=%s): %w", gr.Candidates[0].FinishReason, err)
	}
	ev.Engine = "gemini"
	ev.WordCount = wc
	ev.Score = clamp(ev.Score, 0, 100)
	return ev, nil
}

func (g *GeminiGrader) generate(ctx context.Context, model, brief string, withThinking bool) (geminiResponse, error) {
	cfg := map[string]any{
		"responseMimeType": "application/json",
		"responseSchema":   geminiSchema,
		"temperature":      0.3,
		"maxOutputTokens":  4096,
	}
	if withThinking {
		// Cap reasoning so grading stays fast; unbounded "thinking" caused 2-minute hangs.
		cfg["thinkingConfig"] = map[string]any{"thinkingBudget": g.thinkingBudget}
	}
	body, _ := json.Marshal(map[string]any{
		"systemInstruction": map[string]any{"parts": []map[string]string{{"text": systemPrompt}}},
		"contents":          []map[string]any{{"role": "user", "parts": []map[string]string{{"text": brief}}}},
		"generationConfig":  cfg,
	})

	var gr geminiResponse
	url := fmt.Sprintf("%s/models/%s:generateContent", g.baseURL, model)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return gr, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-api-key", g.apiKey) // header, not query string, so the key never lands in URL logs

	resp, err := g.http.Do(httpReq)
	if err != nil {
		return gr, fmt.Errorf("gemini request: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))

	if err := json.Unmarshal(raw, &gr); err != nil {
		return gr, fmt.Errorf("gemini: HTTP %d, unreadable body", resp.StatusCode)
	}
	if gr.Error != nil {
		return gr, &geminiAPIError{Code: gr.Error.Code, Status: gr.Error.Status, Message: gr.Error.Message}
	}
	if resp.StatusCode != http.StatusOK {
		return gr, &geminiAPIError{Code: resp.StatusCode}
	}
	return gr, nil
}

type geminiAPIError struct {
	Code    int
	Status  string
	Message string
}

func (e *geminiAPIError) Error() string {
	return fmt.Sprintf("gemini API error %d %s: %s", e.Code, e.Status, e.Message)
}

// publicReason turns a grader error into a short, safe explanation for learners.
func publicReason(err error) string {
	var ae *geminiAPIError
	var ne net.Error
	switch {
	case errors.As(err, &ae):
		msg := strings.ToLower(ae.Message)
		switch {
		case ae.Code == 429:
			return "Gemini quota exceeded (free tier limit)"
		case strings.Contains(msg, "api key") || ae.Code == 401 || ae.Code == 403:
			return "Gemini rejected the API key"
		case ae.Code == 404:
			return "Gemini model not found — check GEMINI_MODEL"
		case ae.Code == 400:
			return "Gemini rejected the request (400)"
		case ae.Code >= 500:
			return "Gemini is temporarily overloaded"
		default:
			return fmt.Sprintf("Gemini error %d", ae.Code)
		}
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout()):
		return "Gemini took too long to answer"
	default:
		return "Gemini response could not be read"
	}
}

// retryable reports whether another model might succeed where this one failed.
func retryable(err error) bool {
	var ae *geminiAPIError
	if errors.As(err, &ae) {
		return ae.Code == 429 || ae.Code == 404 || ae.Code >= 500
	}
	var ne net.Error
	return errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout())
}

// generateWithFallback tries the main model, then each fallback model, each with its own time limit.
func (g *GeminiGrader) generateWithFallback(ctx context.Context, brief string) (geminiResponse, error) {
	models := append([]string{g.model}, g.fallbacks...)
	var firstErr, lastErr error
	for _, model := range models {
		if ctx.Err() != nil {
			break
		}
		start := time.Now()
		attemptCtx, cancel := context.WithCancel(ctx)
		if g.attemptTimeout > 0 {
			attemptCtx, cancel = context.WithTimeout(ctx, g.attemptTimeout)
		}
		gr, err := g.generate(attemptCtx, model, brief, true)
		var ae *geminiAPIError
		if errors.As(err, &ae) && ae.Code == 400 && strings.Contains(strings.ToLower(ae.Message), "thinking") {
			// This model does not accept a thinking budget — retry without it.
			gr, err = g.generate(attemptCtx, model, brief, false)
		}
		cancel()
		log.Printf("gemini %s: %v (err=%v)", model, time.Since(start).Round(time.Millisecond), err)
		if err == nil {
			return gr, nil
		}
		lastErr = err
		if firstErr == nil {
			firstErr = err
		}
		if !retryable(err) {
			break
		}
	}
	// A missing fallback model (404) is less informative than why the main model failed.
	var ae *geminiAPIError
	if errors.As(lastErr, &ae) && ae.Code == 404 && firstErr != nil {
		return geminiResponse{}, firstErr
	}
	return geminiResponse{}, lastErr
}
