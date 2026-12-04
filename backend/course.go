package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
)

//go:embed data/course.json
var courseJSON []byte

type RequiredAny struct {
	Label string   `json:"label"`
	Words []string `json:"words"`
}

type RewriteItem struct {
	From string `json:"from"`
	Hint string `json:"hint"`
}

type Task struct {
	ID           string          `json:"id"`
	Skill        string          `json:"skill"`
	Title        string          `json:"title"`
	Type         string          `json:"type"`
	Mode         string          `json:"mode"`
	Instructions string          `json:"instructions"`
	MinWords     int             `json:"minWords"`
	MaxWords     int             `json:"maxWords"`
	TargetChunks []string        `json:"targetChunks"`
	MinChunks    int             `json:"minChunks"`
	BannedWords  []string        `json:"bannedWords"`
	RequiredAny  []RequiredAny   `json:"requiredAny"`
	Requirements []string        `json:"requirements"`
	Reference    string          `json:"reference"`
	Items        []RewriteItem   `json:"-"`
	RawItems     json.RawMessage `json:"items"`
}

type Unit struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Focus string `json:"focus"`
	Tasks []Task `json:"tasks"`
}

type VideoQuestion struct {
	ID         string   `json:"id"`
	Label      string   `json:"label"`
	Question   string   `json:"question"`
	Timestamps []int    `json:"timestamps"`
	Focus      []string `json:"focus"`
}

type Course struct {
	Units []Unit `json:"units"`
	Video struct {
		YoutubeID string `json:"youtubeId"`
		Groups    []struct {
			Title     string          `json:"title"`
			Questions []VideoQuestion `json:"questions"`
		} `json:"groups"`
	} `json:"video"`
}

// GradableTask is everything the grader needs to know about one open task.
type GradableTask struct {
	ID           string
	Kind         string // write | speak | rewrite | video
	Context      string // unit title / focus
	Title        string
	Instructions string
	MinWords     int
	MaxWords     int
	TargetChunks []string
	MinChunks    int
	BannedWords  []string
	RequiredAny  []RequiredAny
	Requirements []string
	Reference    string
	Items        []RewriteItem
	Focus        []string
	Timestamps   []int
}

func loadTasks() (map[string]*GradableTask, error) {
	var c Course
	if err := json.Unmarshal(courseJSON, &c); err != nil {
		return nil, fmt.Errorf("parse course.json: %w", err)
	}
	out := map[string]*GradableTask{}
	for _, u := range c.Units {
		for _, t := range u.Tasks {
			if t.Type != "open" && t.Type != "rewrite" {
				continue
			}
			g := &GradableTask{
				ID: t.ID, Kind: t.Mode, Context: u.Title + " — " + u.Focus, Title: t.Title,
				Instructions: t.Instructions, MinWords: t.MinWords, MaxWords: t.MaxWords,
				TargetChunks: t.TargetChunks, MinChunks: t.MinChunks, BannedWords: t.BannedWords,
				RequiredAny: t.RequiredAny, Requirements: t.Requirements, Reference: t.Reference,
			}
			if t.Type == "rewrite" {
				g.Kind = "rewrite"
				_ = json.Unmarshal(t.RawItems, &g.Items)
			}
			out[t.ID] = g
		}
	}
	for _, grp := range c.Video.Groups {
		for _, q := range grp.Questions {
			out[q.ID] = &GradableTask{
				ID: q.ID, Kind: "video", Context: "Final video lab — " + grp.Title, Title: q.Label,
				Instructions: q.Question, MinWords: 40, MaxWords: 250, Focus: q.Focus, Timestamps: q.Timestamps,
				TargetChunks: nil, MinChunks: 0,
			}
		}
	}
	return out, nil
}
