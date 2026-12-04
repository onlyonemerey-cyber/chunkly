package main

import (
	"regexp"
	"strconv"
	"strings"
)

type Criterion struct {
	Name    string `json:"name"`
	Score   int    `json:"score"`
	Comment string `json:"comment"`
}

type Issue struct {
	Quote       string `json:"quote"`
	Type        string `json:"type"`
	Explanation string `json:"explanation"`
	Correction  string `json:"correction"`
}

type Evaluation struct {
	Score         int         `json:"score"`
	Level         string      `json:"level"`
	Summary       string      `json:"summary"`
	Strengths     []string    `json:"strengths"`
	Criteria      []Criterion `json:"criteria"`
	Errors        []Issue     `json:"errors"`
	ChunksUsed    []string    `json:"chunksUsed"`
	ChunksMissing []string    `json:"chunksMissing"`
	Improved      string      `json:"improved"`
	Tips          []string    `json:"tips"`
	Engine        string      `json:"engine"`
	WordCount     int         `json:"wordCount"`
}

type EvalRequest struct {
	TaskID   string `json:"taskId"`
	Answer   string `json:"answer"`
	Lang     string `json:"lang"`
	Duration int    `json:"durationSec"`
}

var wordRe = regexp.MustCompile(`[A-Za-z']+`)

func words(s string) []string {
	ws := wordRe.FindAllString(strings.ToLower(s), -1)
	for i, w := range ws {
		ws[i] = strings.Trim(w, "'")
	}
	return ws
}

// Function words that may vary inside a chunk ("take stock of MY surroundings").
var flexible = map[string]bool{
	"a": true, "an": true, "the": true, "my": true, "our": true, "your": true, "his": true, "her": true,
	"their": true, "its": true, "have": true, "has": true, "had": true, "s": true, "to": true, "of": true,
}

func sameWord(a, b string) bool {
	if a == b {
		return true
	}
	n := 5
	if len(a) < n || len(b) < n {
		// short words: allow plural / -ed
		return strings.TrimSuffix(a, "s") == strings.TrimSuffix(b, "s")
	}
	return a[:n] == b[:n]
}

// containsChunk checks whether the content words of chunk appear in order,
// close together, inside text. Tolerates article/pronoun/tense changes.
func containsChunk(text []string, chunk string) bool {
	var core []string
	for _, w := range words(strings.ReplaceAll(chunk, "-", " ")) {
		if !flexible[w] {
			core = append(core, w)
		}
	}
	if len(core) == 0 {
		return false
	}
	for start := range text {
		if !sameWord(text[start], core[0]) {
			continue
		}
		j, gap := 1, 0
		for k := start + 1; k < len(text) && j < len(core); k++ {
			if sameWord(text[k], core[j]) {
				j++
				gap = 0
			} else if gap++; gap > 3 {
				break
			}
		}
		if j == len(core) {
			return true
		}
	}
	return false
}

func detectChunks(answer string, chunks []string) (used, missing []string) {
	ws := words(strings.ReplaceAll(answer, "-", " "))
	used, missing = []string{}, []string{}
	for _, c := range chunks {
		if containsChunk(ws, c) {
			used = append(used, c)
		} else {
			missing = append(missing, c)
		}
	}
	return
}

func containsPhrase(answer, phrase string) bool {
	re := regexp.MustCompile(`(?i)\b` + regexp.QuoteMeta(phrase) + `\b`)
	return re.MatchString(answer)
}

// Common B1 clichés the portfolio wants learners to upgrade.
var cliches = map[string]string{
	"nice":        "Try a precise chunk: lively, welcoming, it really speaks to the human soul…",
	"big":         "Be specific: sprawling, a concrete jungle, densely populated…",
	"crowded":     "Upgrade: a concrete jungle / packed / bustling",
	"look around": "Upgrade: take stock of my surroundings",
	"mostly":      "Upgrade: by and large",
	"in general":  "Upgrade: by and large",
	"very good":   "Upgrade: outstanding / genuinely valuable",
	"famous":      "Be specific: well-known for…, a landmark…",
}

var commonErrors = []struct {
	re         *regexp.Regexp
	typ, expl  string
	correction string
}{
	{regexp.MustCompile(`(?i)\bmore (better|worse|easier|bigger|faster)\b`), "grammar", "Double comparative — use only one comparative form.", "better / worse / easier"},
	{regexp.MustCompile(`(?i)\b(he|she|it) (have|do|go|make|want|like|say|leave|think|live|use|need|feel|buy|prefer)\b`), "grammar", "Third person singular needs -s (she says, he leaves).", "+s: has / does / says / leaves …"},
	{regexp.MustCompile(`(?i)\bi am agree\b`), "grammar", "“agree” is a verb, not an adjective.", "I agree"},
	{regexp.MustCompile(`(?i)\bdepends of\b`), "grammar", "Wrong preposition.", "depends on"},
	{regexp.MustCompile(`(?i)\bmake a photo\b`), "vocabulary", "Wrong collocation.", "take a photo"},
	{regexp.MustCompile(`(?i)\bmany (money|information|advice|traffic)\b`), "grammar", "Uncountable noun — use “much” / “a lot of”.", "a lot of …"},
	{regexp.MustCompile(`(?i)\bpeople is\b`), "grammar", "“people” is plural.", "people are"},
	{regexp.MustCompile(`(?i)\bexplain me\b`), "grammar", "explain + something + to someone.", "explain to me"},
	{regexp.MustCompile(`\bi\b`), "spelling", "The pronoun I is always capitalised.", "I"},
}

func clamp(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// offlineEvaluate is a rule-based fallback used when no Claude credentials are configured.
func offlineEvaluate(t *GradableTask, req EvalRequest) Evaluation {
	ru := req.Lang == "ru"
	tr := func(en, rus string) string {
		if ru {
			return rus
		}
		return en
	}
	answer := req.Answer
	wc := len(words(answer))
	used, missing := detectChunks(answer, t.TargetChunks)
	ev := Evaluation{Engine: "offline", WordCount: wc, ChunksUsed: used, ChunksMissing: missing, Errors: []Issue{}, Tips: []string{}, Strengths: []string{}}

	// Task / length
	task := 10
	if t.MinWords > 0 && wc < t.MinWords {
		task -= clamp((t.MinWords-wc)*10/t.MinWords+2, 2, 7)
		ev.Errors = append(ev.Errors, Issue{Type: "task", Explanation: tr(
			"Too short: "+itoa(wc)+" words (target "+itoa(t.MinWords)+"–"+itoa(t.MaxWords)+"). Extend with a reason, contrast or example.",
			"Слишком коротко: "+itoa(wc)+" слов (нужно "+itoa(t.MinWords)+"–"+itoa(t.MaxWords)+"). Добавь причину, контраст или пример.")})
	} else if t.MaxWords > 0 && wc > t.MaxWords+15 && t.Kind == "write" {
		task -= 2
		ev.Errors = append(ev.Errors, Issue{Type: "task", Explanation: tr(
			"Over the word limit ("+itoa(wc)+"/"+itoa(t.MaxWords)+"). Cut repetition.",
			"Превышен лимит слов ("+itoa(wc)+"/"+itoa(t.MaxWords)+"). Убери повторы.")})
	}
	for _, ra := range t.RequiredAny {
		ok := false
		for _, w := range ra.Words {
			if containsPhrase(answer, w) {
				ok = true
				break
			}
		}
		if !ok {
			task -= 2
			ev.Errors = append(ev.Errors, Issue{Type: "grammar", Explanation: tr(
				"Missing a "+ra.Label+" ("+strings.Join(ra.Words, " / ")+").",
				"Не хватает конструкции: "+ra.Label+" ("+strings.Join(ra.Words, " / ")+")."), Correction: strings.Join(ra.Words, " / ")})
		}
	}

	// Lexis / chunks
	lex := 5
	if t.MinChunks > 0 {
		lex = clamp(3+len(used)*7/t.MinChunks, 0, 10)
		if len(used) < t.MinChunks {
			ev.Errors = append(ev.Errors, Issue{Type: "chunk", Explanation: tr(
				"Used "+itoa(len(used))+" of the required "+itoa(t.MinChunks)+" target chunks.",
				"Использовано "+itoa(len(used))+" из "+itoa(t.MinChunks)+" обязательных чанков."), Correction: strings.Join(missing, "; ")})
		} else {
			ev.Strengths = append(ev.Strengths, tr("Good chunk use: ", "Хорошо использованы чанки: ")+strings.Join(used, ", "))
		}
	}
	lower := strings.ToLower(answer)
	for _, b := range t.BannedWords {
		if containsPhrase(lower, b) {
			lex -= 2
			ev.Errors = append(ev.Errors, Issue{Quote: b, Type: "vocabulary", Explanation: tr("“"+b+"” is banned in this task.", "Слово «"+b+"» запрещено в этом задании."), Correction: cliches[b]})
		}
	}
	for c, fix := range cliches {
		if containsPhrase(lower, c) && !contains(t.BannedWords, c) {
			lex--
			ev.Errors = append(ev.Errors, Issue{Quote: c, Type: "vocabulary", Explanation: tr("Basic word / cliché.", "Базовое слово / клише."), Correction: fix})
		}
	}

	// Grammar heuristics
	gram := 8
	for _, ce := range commonErrors {
		if m := ce.re.FindString(answer); m != "" {
			gram--
			ev.Errors = append(ev.Errors, Issue{Quote: m, Type: ce.typ, Explanation: ce.expl, Correction: ce.correction})
		}
	}
	sentences := regexp.MustCompile(`[.!?]+`).Split(strings.TrimSpace(answer), -1)
	if t.Kind == "write" && len(sentences) > 0 && wc > 30 && len(sentences) < 3 {
		gram--
		ev.Errors = append(ev.Errors, Issue{Type: "coherence", Explanation: tr("Very long sentences — split ideas and use linkers.", "Очень длинные предложения — раздели мысли и используй связки.")})
	}

	// Coherence: linkers
	coh := 5
	linkers := []string{"although", "even though", "while", "whereas", "because", "as a result", "so", "however", "on the other hand", "unless", "if", "which", "for example", "for instance", "that said", "compared to"}
	for _, l := range linkers {
		if containsPhrase(lower, l) {
			coh++
		}
	}
	coh = clamp(coh, 0, 10)
	if coh <= 6 {
		ev.Tips = append(ev.Tips, tr("Add linkers (although, whereas, as a result, for instance) to layer your ideas.", "Добавь связки (although, whereas, as a result, for instance), чтобы выстроить мысль."))
	}

	task, lex, gram = clamp(task, 0, 10), clamp(lex, 0, 10), clamp(gram, 0, 10)
	ev.Criteria = []Criterion{
		{Name: tr("Task achievement", "Выполнение задания"), Score: task},
		{Name: tr("Lexical resource (chunks)", "Лексика (чанки)"), Score: lex},
		{Name: tr("Grammar accuracy", "Грамматика"), Score: gram},
		{Name: tr("Coherence & linking", "Связность"), Score: coh},
	}
	if t.Kind == "speak" {
		ev.Criteria[3].Name = tr("Fluency & coherence", "Беглость и связность")
	}
	ev.Score = (task + lex + gram + coh) * 10 / 4
	ev.Level = levelFor(ev.Score)
	ev.Summary = tr(
		"Quick rule-based check (AI grader is offline — set ANTHROPIC_API_KEY for full feedback).",
		"Быстрая проверка по правилам (ИИ-оценщик выключен — задайте ANTHROPIC_API_KEY для полного разбора).")
	if len(missing) > 0 && t.MinChunks > 0 {
		ev.Tips = append(ev.Tips, tr("Try to include: ", "Попробуй добавить: ")+strings.Join(missing, ", "))
	}
	if wc == 0 {
		ev.Score = 0
	}
	return ev
}

func levelFor(score int) string {
	switch {
	case score >= 90:
		return "C1"
	case score >= 75:
		return "B2"
	case score >= 60:
		return "B1+"
	case score >= 40:
		return "B1"
	default:
		return "A2"
	}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func itoa(i int) string { return strconv.Itoa(i) }
