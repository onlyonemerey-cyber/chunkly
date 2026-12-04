package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
)

const systemPrompt = `You are an expert, encouraging English speaking & writing examiner for the B1+ course "Chunks in Motion" (learners aged 17+). The course trains learners to replace basic words and clichés (nice, big, crowded, look around, mostly) with natural idiomatic chunks, and to move from flat lists to layered answers with contrast, cause-and-effect, speculation and nuance (IELTS-style Parts 1, 2, 3).

Evaluate the learner's answer to the given task and return ONLY the JSON object described by the schema.

Scoring:
- "criteria": exactly four items, each scored 0-10: Task achievement; Lexical resource (chunks & collocations); Grammar accuracy & range; Coherence & linking (for spoken answers call it "Fluency & coherence").
- "score": overall 0-100 consistent with the criteria. "level": estimated CEFR level of this answer (A2, B1, B1+, B2, C1, C2).
- Be honest but supportive: a B1+ learner who follows the task well should land around 60-75.

Errors ("errors"): list every real mistake that matters, most important first (max 10). For each:
- "quote": the exact fragment copied verbatim from the learner's answer (empty string only for whole-answer issues such as a missing requirement),
- "type": one of grammar | vocabulary | chunk | collocation | spelling | punctuation | coherence | task | pronunciation,
- "explanation": why it is wrong / weak,
- "correction": the corrected or upgraded English version of that fragment.
Also flag weak clichés that a target chunk could upgrade (type "chunk"), and target chunks used incorrectly or unnaturally.

Other fields:
- "strengths": 1-3 specific things done well.
- "chunksUsed": target chunks the learner used correctly (copy the canonical chunk text from the task). "chunksMissing": target chunks not used.
- "improved": a model upgraded version of the learner's own answer, keeping their ideas, at a strong B2 level, using target chunks naturally and respecting the word limits.
- "tips": 2-4 short, concrete next-step tips.

If the answer is a speech-to-text transcript, ignore missing punctuation/capitalisation and obvious recognition glitches; focus on grammar, vocabulary, structure and fluency markers (fillers, repetition, length vs. time).
If the answer is empty, off-topic or not in English, give a low score and say so.`

var evalSchema = json.RawMessage(`{
  "type": "object",
  "additionalProperties": false,
  "required": ["score","level","summary","strengths","criteria","errors","chunksUsed","chunksMissing","improved","tips"],
  "properties": {
    "score": {"type": "integer"},
    "level": {"type": "string"},
    "summary": {"type": "string"},
    "strengths": {"type": "array", "items": {"type": "string"}},
    "criteria": {"type": "array", "items": {
      "type": "object", "additionalProperties": false, "required": ["name","score","comment"],
      "properties": {"name": {"type": "string"}, "score": {"type": "integer"}, "comment": {"type": "string"}}
    }},
    "errors": {"type": "array", "items": {
      "type": "object", "additionalProperties": false, "required": ["quote","type","explanation","correction"],
      "properties": {"quote": {"type": "string"}, "type": {"type": "string"}, "explanation": {"type": "string"}, "correction": {"type": "string"}}
    }},
    "chunksUsed": {"type": "array", "items": {"type": "string"}},
    "chunksMissing": {"type": "array", "items": {"type": "string"}},
    "improved": {"type": "string"},
    "tips": {"type": "array", "items": {"type": "string"}}
  }
}`)

type ClaudeGrader struct {
	client anthropic.Client
	model  string
	effort anthropic.BetaOutputConfigEffort
}

func newClaudeGrader() *ClaudeGrader {
	model := os.Getenv("CLAUDE_MODEL")
	if model == "" {
		model = "claude-opus-5-5"
	}
	effort := anthropic.BetaOutputConfigEffort(os.Getenv("CLAUDE_EFFORT"))
	if effort == "" {
		effort = anthropic.BetaOutputConfigEffortMedium
	}
	return &ClaudeGrader{client: anthropic.NewClient(), model: model, effort: effort}
}

func buildTaskBrief(t *GradableTask, req EvalRequest, wc int, used []string) string {
	var b strings.Builder
	fmt.Fprintf(&b, "UNIT / CONTEXT: %s\nTASK: %s\nINSTRUCTIONS: %s\n", t.Context, t.Title, t.Instructions)
	switch t.Kind {
	case "speak":
		b.WriteString("ANSWER FORMAT: spoken answer (speech-to-text transcript or typed notes of speech)\n")
		if req.Duration > 0 {
			fmt.Fprintf(&b, "SPEAKING TIME: %d seconds\n", req.Duration)
		}
	case "rewrite":
		b.WriteString("ANSWER FORMAT: numbered sentence rewrites. Items:\n")
		for i, it := range t.Items {
			fmt.Fprintf(&b, "  %c) %s  (hint: %s)\n", 'a'+i, it.From, it.Hint)
		}
	case "video":
		b.WriteString("ANSWER FORMAT: learner's written analysis of a YouTube speaking-test video (https://youtu.be/YWqU_QwCYCQ).\n")
		b.WriteString("NOTE: you have not watched the video. Judge whether the answer addresses the expected focus points plausibly and specifically (quoting or paraphrasing her phrases, explaining their function), plus language quality. Do not invent what she said; only flag content as wrong if it clearly contradicts the question or the focus points.\n")
		b.WriteString("EXPECTED FOCUS POINTS:\n")
		for _, f := range t.Focus {
			b.WriteString("  - " + f + "\n")
		}
	default:
		b.WriteString("ANSWER FORMAT: written answer\n")
	}
	if t.MinWords > 0 {
		fmt.Fprintf(&b, "WORD TARGET: %d-%d (learner wrote %d)\n", t.MinWords, t.MaxWords, wc)
	}
	if len(t.TargetChunks) > 0 {
		fmt.Fprintf(&b, "TARGET CHUNKS (need at least %d): %s\n", t.MinChunks, strings.Join(t.TargetChunks, " | "))
		fmt.Fprintf(&b, "AUTOMATIC DETECTOR FOUND: %s (verify they are used correctly)\n", strings.Join(used, " | "))
	}
	if len(t.BannedWords) > 0 {
		fmt.Fprintf(&b, "BANNED WORDS: %s\n", strings.Join(t.BannedWords, ", "))
	}
	for _, ra := range t.RequiredAny {
		fmt.Fprintf(&b, "MUST INCLUDE a %s: %s\n", ra.Label, strings.Join(ra.Words, " / "))
	}
	if len(t.Requirements) > 0 {
		b.WriteString("CHECKLIST:\n")
		for _, r := range t.Requirements {
			b.WriteString("  - " + r + "\n")
		}
	}
	if t.Reference != "" {
		b.WriteString("REFERENCE ANSWER KEY: " + t.Reference + "\n")
	}
	if req.Lang == "ru" {
		b.WriteString("\nFEEDBACK LANGUAGE: write summary, strengths, criteria comments, error explanations and tips in Russian. Keep quote, correction and improved in English.\n")
	} else {
		b.WriteString("\nFEEDBACK LANGUAGE: English (simple, B1+ friendly).\n")
	}
	b.WriteString("\n<learner_answer>\n" + req.Answer + "\n</learner_answer>")
	return b.String()
}

func (g *ClaudeGrader) Evaluate(ctx context.Context, t *GradableTask, req EvalRequest) (Evaluation, error) {
	wc := len(words(req.Answer))
	used, _ := detectChunks(req.Answer, t.TargetChunks)

	ctx, cancel := context.WithTimeout(ctx, 120*time.Second)
	defer cancel()

	resp, err := g.client.Beta.Messages.New(ctx, anthropic.BetaMessageNewParams{
		Model:     g.model,
		MaxTokens: 16000,
		Betas:     []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
		Fallbacks: anthropic.BetaFallbacksParamOfDefault(),
		System:    []anthropic.BetaTextBlockParam{{Text: systemPrompt, CacheControl: anthropic.NewBetaCacheControlEphemeralParam()}},
		OutputConfig: anthropic.BetaOutputConfigParam{
			Effort: g.effort,
			Format: anthropic.BetaJSONOutputFormatParam{Schema: evalSchema},
		},
		Messages: []anthropic.BetaMessageParam{
			anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(buildTaskBrief(t, req, wc, used))),
		},
	})
	if err != nil {
		return Evaluation{}, err
	}
	if resp.StopReason == anthropic.BetaStopReasonRefusal {
		return Evaluation{}, errors.New("the model declined to grade this answer")
	}
	var text strings.Builder
	for _, block := range resp.Content {
		if tb, ok := block.AsAny().(anthropic.BetaTextBlock); ok {
			text.WriteString(tb.Text)
		}
	}
	raw := text.String()
	if i, j := strings.Index(raw, "{"), strings.LastIndex(raw, "}"); i >= 0 && j > i {
		raw = raw[i : j+1]
	}
	var ev Evaluation
	if err := json.Unmarshal([]byte(raw), &ev); err != nil {
		return Evaluation{}, fmt.Errorf("could not parse grader output: %w", err)
	}
	ev.Engine = "claude"
	ev.WordCount = wc
	ev.Score = clamp(ev.Score, 0, 100)
	return ev, nil
}
