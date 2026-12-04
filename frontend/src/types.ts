export type Skill = 'reading' | 'listening' | 'pronunciation' | 'grammar' | 'vocabulary' | 'speaking' | 'writing'

export interface Vocab {
  chunk: string
  color: 'teal' | 'amber' | 'plum' | 'emerald' | 'coral'
  meaning: string
  upgrade: string
  example: string
  stress: string
}

export interface DialogueLine { speaker: string; text: string }
export interface QuizQuestion { prompt: string; options: string[]; answer: number }
export interface GapItem { before: string; after: string; options?: string[]; accepted: string[] }
export interface PronItem { text: string; stress: string; tip: string }
export interface RewriteItem { from: string; hint: string }

export interface Task {
  id: string
  skill: Skill
  title: string
  type: 'quiz' | 'gapfill' | 'pronunciation' | 'open' | 'rewrite'
  mode?: 'write' | 'speak'
  instructions: string
  dialogue?: DialogueLine[]
  questions?: QuizQuestion[]
  items?: (GapItem | PronItem | RewriteItem)[]
  minWords?: number
  maxWords?: number
  seconds?: number
  prepSeconds?: number
  targetChunks?: string[]
  minChunks?: number
  bannedWords?: string[]
  requirements?: string[]
}

export interface Unit {
  id: string
  number: number
  title: string
  focus: string
  emoji: string
  accent: string
  passage: string
  vocab: Vocab[]
  model: { question: string; answer: string }
  tasks: Task[]
}

export interface VideoQuestion {
  id: string
  label: string
  question: string
  timestamps: number[]
  focus: string[]
}

export interface Course {
  title: string
  subtitle: string
  level: string
  audience: string
  profile: { strengths: string; gaps: string[]; approach: string }
  units: Unit[]
  video: {
    id: string
    youtubeId: string
    title: string
    subtitle: string
    groups: { title: string; questions: VideoQuestion[] }[]
  }
}

export interface Evaluation {
  score: number
  level: string
  summary: string
  strengths: string[]
  criteria: { name: string; score: number; comment: string }[]
  errors: { quote: string; type: string; explanation: string; correction: string }[]
  chunksUsed: string[]
  chunksMissing: string[]
  improved: string
  tips: string[]
  engine: 'claude' | 'offline'
  wordCount: number
}

export type Lang = 'en' | 'ru'
