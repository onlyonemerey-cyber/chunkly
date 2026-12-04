import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Course, Evaluation, Lang } from './types'

/* ---------------- API ---------------- */

export async function fetchCourse(): Promise<Course> {
  const r = await fetch('/api/course')
  if (!r.ok) throw new Error('Cannot load course')
  return r.json()
}

export async function fetchEngine(): Promise<string> {
  try {
    const r = await fetch('/api/health')
    return (await r.json()).engine
  } catch {
    return 'offline'
  }
}

export async function evaluate(taskId: string, answer: string, lang: Lang, durationSec = 0): Promise<Evaluation> {
  const r = await fetch('/api/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ taskId, answer, lang, durationSec }),
  })
  const data = await r.json()
  if (!r.ok) throw new Error(data.error || 'Evaluation failed')
  return data
}

/* ---------------- Progress store (localStorage) ---------------- */

export interface TaskResult { score: number; at: number; answer?: string; evaluation?: Evaluation }
interface State { results: Record<string, TaskResult>; lang: Lang; streak: { last: string; count: number } }

const KEY = 'chunkly-progress-v1'
const load = (): State => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '')
    return { results: {}, lang: 'en', streak: { last: '', count: 0 }, ...s }
  } catch {
    return { results: {}, lang: 'en', streak: { last: '', count: 0 } }
  }
}
let state = load()
const listeners = new Set<() => void>()
const emit = () => {
  localStorage.setItem(KEY, JSON.stringify(state))
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useStore() {
  return useSyncExternalStore(subscribe, () => state)
}

export function saveResult(taskId: string, r: TaskResult) {
  const prev = state.results[taskId]
  const today = new Date().toISOString().slice(0, 10)
  const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10)
  let streak = state.streak
  if (streak.last !== today) streak = { last: today, count: streak.last === yesterday ? streak.count + 1 : 1 }
  state = {
    ...state,
    streak,
    results: { ...state.results, [taskId]: prev && prev.score > r.score ? { ...prev, at: r.at } : r },
  }
  emit()
}

export function setLang(lang: Lang) {
  state = { ...state, lang }
  emit()
}

export function resetProgress() {
  state = { results: {}, lang: state.lang, streak: { last: '', count: 0 } }
  emit()
}

export const xpFor = (score: number) => Math.round(score / 10) * 10

/* ---------------- Speech: text-to-speech ---------------- */

let voicesCache: SpeechSynthesisVoice[] = []
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  const fill = () => (voicesCache = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')))
  fill()
  speechSynthesis.onvoiceschanged = fill
}

export function speak(text: string, opts: { voiceIndex?: number; rate?: number; onEnd?: () => void } = {}) {
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-GB'
  u.rate = opts.rate ?? 0.95
  if (voicesCache.length) {
    const preferred = voicesCache.filter((v) => /en-(GB|US)/.test(v.lang))
    const pool = preferred.length ? preferred : voicesCache
    u.voice = pool[(opts.voiceIndex ?? 0) % pool.length]
  }
  if (opts.onEnd) u.onend = opts.onEnd
  speechSynthesis.speak(u)
}

export const stopSpeaking = () => { if ('speechSynthesis' in window) speechSynthesis.cancel() }

/* ---------------- Speech: speech-to-text ---------------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SR: any = typeof window !== 'undefined' && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
export const speechSupported = !!SR

export function useRecognizer() {
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const rec = useRef<any>(null)
  const finalRef = useRef('')

  const start = useCallback((initial = '') => {
    if (!SR) return
    finalRef.current = initial ? initial.trim() + ' ' : ''
    setTranscript(finalRef.current)
    const r = new SR()
    r.lang = 'en-US'
    r.continuous = true
    r.interimResults = true
    r.onresult = (e: any) => {
      let tmp = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) finalRef.current += res[0].transcript.trim() + ' '
        else tmp += res[0].transcript
      }
      setTranscript(finalRef.current)
      setInterim(tmp)
    }
    r.onend = () => {
      setListening(false)
      setInterim('')
    }
    r.onerror = () => setListening(false)
    rec.current = r
    r.start()
    setListening(true)
  }, [])

  const stop = useCallback(() => {
    rec.current?.stop()
    setListening(false)
  }, [])

  useEffect(() => () => rec.current?.abort?.(), [])

  return { listening, transcript, interim, start, stop, setTranscript }
}

/* ---------------- Text helpers ---------------- */

export const countWords = (s: string) => (s.match(/[A-Za-z']+/g) || []).length

export function similarity(a: string, b: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean)
  const A = norm(a)
  const B = norm(b)
  if (!A.length) return 0
  const hit = A.filter((w) => B.includes(w)).length
  return Math.round((hit / Math.max(A.length, B.length)) * 100)
}

export const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

export const t = (lang: Lang, en: string, ru: string) => (lang === 'ru' ? ru : en)
