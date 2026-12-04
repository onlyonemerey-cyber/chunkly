package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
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
	apiKey  string
	model   string
	baseURL string
	http    *http.Client
}

func newGeminiGrader() *GeminiGrader {
	model := os.Getenv("GEMINI_MODEL")
	if model == "" {
		model = "gemini-flash-latest"
	}
	return &GeminiGrader{
		apiKey:  os.Getenv("GEMINI_API_KEY"),
		model:   model,
		baseURL: "https://generativelanguage.googleapis.com/v1beta",
		http:    &http.Client{Timeout: 120 * time.Second},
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

	body, _ := json.Marshal(map[string]any{
		"systemInstruction": map[string]any{"parts": []map[string]string{{"text": systemPrompt}}},
		"contents": []map[string]any{{
			"role":  "user",
			"parts": []map[string]string{{"text": buildTaskBrief(t, req, wc, used)}},
		}},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json",
			"responseSchema":   geminiSchema,
			"temperature":      0.3,
			"maxOutputTokens":  8192,
		},
	})

	url := fmt.Sprintf("%s/models/%s:generateContent", g.baseURL, g.model)
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return Evaluation{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-goog-api-key", g.apiKey) // header, not query string, so the key never lands in URL logs

	resp, err := g.http.Do(httpReq)
	if err != nil {
		return Evaluation{}, fmt.Errorf("gemini request: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))

	var gr geminiResponse
	if err := json.Unmarshal(raw, &gr); err != nil {
		return Evaluation{}, fmt.Errorf("gemini: HTTP %d, unreadable body", resp.StatusCode)
	}
	if gr.Error != nil {
		return Evaluation{}, &geminiAPIError{Code: gr.Error.Code, Status: gr.Error.Status, Message: gr.Error.Message}
	}
	if resp.StatusCode != http.StatusOK {
		return Evaluation{}, &geminiAPIError{Code: resp.StatusCode}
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
