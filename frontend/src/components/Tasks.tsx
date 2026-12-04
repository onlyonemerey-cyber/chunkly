import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen, Check, ChevronDown, Ear, Headphones, Loader2, Mic, MicOff, PenLine, Play, RotateCcw, Send, Shapes,
  Square, Timer, Volume2, Waves, X, Languages, MessageCircle,
} from 'lucide-react'
import type { DialogueLine, Evaluation, GapItem, Lang, PronItem, RewriteItem, Skill, Task } from '../types'
import { countWords, evaluate, fmtTime, saveResult, similarity, speak, speechSupported, stopSpeaking, t, useRecognizer, useStore } from '../lib'
import Feedback from './Feedback'

export const skillMeta: Record<Skill, { icon: typeof BookOpen; color: string; label: string }> = {
  reading: { icon: BookOpen, color: '#60a5fa', label: 'Reading' },
  listening: { icon: Headphones, color: '#2dd4bf', label: 'Listening' },
  pronunciation: { icon: Waves, color: '#34d399', label: 'Pronunciation' },
  grammar: { icon: Shapes, color: '#fb7185', label: 'Grammar' },
  vocabulary: { icon: Languages, color: '#fbbf24', label: 'Vocabulary' },
  speaking: { icon: MessageCircle, color: '#c084fc', label: 'Speaking' },
  writing: { icon: PenLine, color: '#f472b6', label: 'Writing' },
}

/* ---------------- shared ---------------- */

export function DialoguePlayer({ lines }: { lines: DialogueLine[] }) {
  const [playing, setPlaying] = useState(-1)
  const [showScript, setShowScript] = useState(false)
  const speakers = useMemo(() => Array.from(new Set(lines.map((l) => l.speaker))), [lines])

  const play = () => {
    stopSpeaking()
    const next = (i: number) => {
      if (i >= lines.length) return setPlaying(-1)
      setPlaying(i)
      speak(lines[i].text, { voiceIndex: speakers.indexOf(lines[i].speaker) * 3, onEnd: () => next(i + 1) })
    }
    next(0)
  }
  useEffect(() => () => stopSpeaking(), [])

  return (
    <div className="dialogue">
      <div className="dialogue-bar">
        {playing >= 0 ? (
          <button className="btn ghost" onClick={() => { stopSpeaking(); setPlaying(-1) }}><Square size={15} /> Stop</button>
        ) : (
          <button className="btn" onClick={play}><Play size={15} /> Play audio</button>
        )}
        <div className={`eq ${playing >= 0 ? 'on' : ''}`}>{Array.from({ length: 18 }).map((_, i) => <i key={i} style={{ animationDelay: `${i * 0.07}s` }} />)}</div>
        <button className="btn ghost small" onClick={() => setShowScript((s) => !s)}>{showScript ? 'Hide' : 'Show'} script</button>
      </div>
      {showScript && (
        <div className="script">
          {lines.map((l, i) => (
            <p key={i} className={i === playing ? 'active' : ''}><b>Speaker {l.speaker}:</b> {l.text}</p>
          ))}
        </div>
      )}
    </div>
  )
}

function ResultBar({ score, onRetry, lang }: { score: number; onRetry: () => void; lang: Lang }) {
  return (
    <div className={`result-bar ${score >= 70 ? 'good' : 'meh'}`}>
      <span>{score >= 70 ? '🎉' : '💪'} {t(lang, 'Score', 'Результат')}: <b>{score}%</b> · +{Math.round(score / 10) * 10} XP</span>
      <button className="btn ghost small" onClick={onRetry}><RotateCcw size={14} /> {t(lang, 'Try again', 'Ещё раз')}</button>
    </div>
  )
}

/* ---------------- Quiz ---------------- */

function QuizTask({ task, lang }: { task: Task; lang: Lang }) {
  const qs = task.questions!
  const [picked, setPicked] = useState<Record<number, number>>({})
  const [checked, setChecked] = useState(false)
  const correct = qs.filter((q, i) => picked[i] === q.answer).length
  const score = Math.round((correct / qs.length) * 100)

  const check = () => {
    setChecked(true)
    saveResult(task.id, { score, at: Date.now() })
  }

  return (
    <>
      {task.dialogue && <DialoguePlayer lines={task.dialogue} />}
      <div className="quiz">
        {qs.map((q, i) => (
          <div key={i} className="quiz-q">
            <p>{i + 1}. {q.prompt}</p>
            <div className="opts">
              {q.options.map((o, j) => {
                const state = checked ? (j === q.answer ? 'right' : picked[i] === j ? 'wrong' : '') : picked[i] === j ? 'sel' : ''
                return (
                  <button key={j} className={`opt ${state}`} disabled={checked} onClick={() => setPicked({ ...picked, [i]: j })}>
                    {checked && j === q.answer && <Check size={14} />}
                    {checked && picked[i] === j && j !== q.answer && <X size={14} />}
                    {o}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      {checked ? (
        <ResultBar score={score} lang={lang} onRetry={() => { setPicked({}); setChecked(false) }} />
      ) : (
        <button className="btn primary" disabled={Object.keys(picked).length < qs.length} onClick={check}><Check size={16} /> {t(lang, 'Check answers', 'Проверить')}</button>
      )}
    </>
  )
}

/* ---------------- Gap fill ---------------- */

function GapFillTask({ task, lang }: { task: Task; lang: Lang }) {
  const items = task.items as GapItem[]
  const [vals, setVals] = useState<string[]>(items.map(() => ''))
  const [checked, setChecked] = useState(false)
  const norm = (s: string) => s.trim().toLowerCase().replace(/[.,;]/g, '').replace(/\s+/g, ' ')
  const ok = (i: number) => items[i].accepted.includes(norm(vals[i]))
  const score = Math.round((items.filter((_, i) => ok(i)).length / items.length) * 100)

  return (
    <>
      {task.dialogue && <DialoguePlayer lines={task.dialogue} />}
      <div className="gaps">
        {items.map((it, i) => (
          <div key={i} className={`gap-row ${checked ? (ok(i) ? 'right' : 'wrong') : ''}`}>
            <span className="gap-n">{String.fromCharCode(97 + i)}</span>
            <p>
              {it.before}{' '}
              <input
                value={vals[i]}
                disabled={checked}
                placeholder="________"
                onChange={(e) => setVals(vals.map((v, k) => (k === i ? e.target.value : v)))}
                style={{ width: Math.max(9, vals[i].length + 2) + 'ch' }}
              />{' '}
              {it.after}
              {checked && !ok(i) && <span className="gap-fix"> ✓ {it.accepted.slice(0, 3).join(' / ')}</span>}
            </p>
            {it.options && !checked && (
              <div className="gap-opts">
                {it.options.map((o) => (
                  <button key={o} className={`chip-btn ${vals[i] === o ? 'sel' : ''}`} onClick={() => setVals(vals.map((v, k) => (k === i ? o : v)))}>{o}</button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {checked ? (
        <ResultBar score={score} lang={lang} onRetry={() => { setVals(items.map(() => '')); setChecked(false) }} />
      ) : (
        <button className="btn primary" disabled={vals.some((v) => !v.trim())} onClick={() => { setChecked(true); saveResult(task.id, { score, at: Date.now() }) }}>
          <Check size={16} /> {t(lang, 'Check answers', 'Проверить')}
        </button>
      )}
    </>
  )
}

/* ---------------- Pronunciation ---------------- */

function stressHtml(s: string) {
  return s.split(/(\s+|-)/).map((p, i) =>
    /^[A-Z'’]{2,}$/.test(p.replace(/[^A-Za-z'’]/g, '')) && p === p.toUpperCase() && /[A-Z]/.test(p)
      ? <b key={i} className="stressed">{p}</b>
      : <span key={i}>{p}</span>,
  )
}

function PronRow({ item, taskId, idx, onScore }: { item: PronItem; taskId: string; idx: number; onScore: (i: number, s: number) => void }) {
  const rec = useRecognizer()
  const [score, setScore] = useState<number | null>(null)
  const heard = rec.transcript.trim()

  useEffect(() => {
    if (!rec.listening && heard) {
      const s = similarity(item.text, heard)
      setScore(s)
      onScore(idx, s)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.listening])

  return (
    <div className="pron-row" data-task={taskId}>
      <div className="pron-main">
        <div className="pron-stress">{stressHtml(item.stress)}</div>
        <small>{item.tip}</small>
      </div>
      <div className="pron-actions">
        <button className="icon-btn" title="Listen" onClick={() => speak(item.text, { rate: 0.8 })}><Volume2 size={17} /></button>
        {speechSupported && (
          <button className={`icon-btn mic ${rec.listening ? 'rec' : ''}`} title="Speak" onClick={() => (rec.listening ? rec.stop() : (setScore(null), rec.start()))}>
            {rec.listening ? <MicOff size={17} /> : <Mic size={17} />}
          </button>
        )}
      </div>
      {(heard || rec.interim) && (
        <div className="pron-heard">
          <Ear size={14} /> <i>{heard || rec.interim}</i>
          {score !== null && <span className={`pill ${score >= 80 ? 'ok' : score >= 50 ? 'mid' : 'bad'}`}>{score}% match</span>}
        </div>
      )}
    </div>
  )
}

function PronunciationTask({ task, lang }: { task: Task; lang: Lang }) {
  const items = task.items as PronItem[]
  const scores = useRef<Record<number, number>>({})
  const onScore = (i: number, s: number) => {
    scores.current[i] = Math.max(scores.current[i] || 0, s)
    const vals = items.map((_, k) => scores.current[k] || 0)
    saveResult(task.id, { score: Math.round(vals.reduce((a, b) => a + b, 0) / items.length), at: Date.now() })
  }
  return (
    <>
      {!speechSupported && <p className="note">{t(lang, 'Speech recognition works in Chrome / Edge. You can still listen to the models.', 'Распознавание речи работает в Chrome / Edge. Прослушивание доступно везде.')}</p>}
      <div className="pron-list">
        {items.map((it, i) => <PronRow key={i} item={it} idx={i} taskId={task.id} onScore={onScore} />)}
      </div>
      <button className="btn ghost small" onClick={() => saveResult(task.id, { score: Math.max(60, ...Object.values(scores.current)), at: Date.now() })}>
        <Check size={14} /> {t(lang, 'Mark as practised', 'Отметить как пройдено')}
      </button>
    </>
  )
}

/* ---------------- AI graded: open (write / speak) ---------------- */

export function useGrader(taskId: string, lang: Lang) {
  const store = useStore()
  const saved = store.results[taskId]
  const [ev, setEv] = useState<Evaluation | null>(saved?.evaluation ?? null)
  const [graded, setGraded] = useState(saved?.answer ?? '')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')

  const submit = async (answer: string, duration = 0) => {
    setLoading(true)
    setErr('')
    try {
      const e = await evaluate(taskId, answer, lang, duration)
      setEv(e)
      setGraded(answer)
      saveResult(taskId, { score: e.score, at: Date.now(), answer, evaluation: e })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  return { ev, graded, loading, err, submit, reset: () => setEv(null) }
}

function SubmitButton({ loading, disabled, onClick, lang }: { loading: boolean; disabled: boolean; onClick: () => void; lang: Lang }) {
  return (
    <button className="btn primary" disabled={disabled || loading} onClick={onClick}>
      {loading ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
      {loading ? t(lang, 'AI is checking…', 'ИИ проверяет…') : t(lang, 'Check with AI', 'Проверить с ИИ')}
    </button>
  )
}

function ChunkTray({ chunks, text, onInsert }: { chunks: string[]; text: string; onInsert?: (c: string) => void }) {
  const low = text.toLowerCase()
  return (
    <div className="chunk-tray">
      {chunks.map((c) => {
        const core = c.toLowerCase().replace(/^(a|an|the) /, '').split(' ').slice(0, 2).join(' ')
        const used = low.includes(core)
        return (
          <button key={c} className={`chip-btn ${used ? 'used' : ''}`} onClick={() => onInsert?.(c)} title="Insert">
            {used && <Check size={12} />} {c}
          </button>
        )
      })}
    </div>
  )
}

function WordMeter({ text, min, max, lang }: { text: string; min?: number; max?: number; lang: Lang }) {
  const n = countWords(text)
  const pct = max ? Math.min(100, (n / max) * 100) : 0
  const ok = (!min || n >= min) && (!max || n <= max)
  return (
    <div className="word-meter">
      <div className="bar"><div style={{ width: pct + '%', background: ok ? '#34d399' : n > (max || 1e9) ? '#fb7185' : '#fbbf24' }} /></div>
      <span>{n}{min ? ` / ${min}–${max}` : ''} {t(lang, 'words', 'слов')}</span>
    </div>
  )
}

export function SpeakBox({ value, onChange, seconds, prepSeconds, lang, onDuration }: {
  value: string; onChange: (s: string) => void; seconds?: number; prepSeconds?: number; lang: Lang; onDuration: (s: number) => void
}) {
  const rec = useRecognizer()
  const [phase, setPhase] = useState<'idle' | 'prep' | 'rec'>('idle')
  const [left, setLeft] = useState(0)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (rec.listening || phase === 'rec') onChange(rec.transcript)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.transcript])

  useEffect(() => {
    if (phase === 'idle') return
    const id = setInterval(() => {
      if (phase === 'prep') {
        setLeft((l) => {
          if (l <= 1) { setPhase('rec'); rec.start(value); return 0 }
          return l - 1
        })
      } else setElapsed((e) => e + 1)
    }, 1000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  useEffect(() => {
    if (phase === 'rec' && !rec.listening && elapsed > 0) { setPhase('idle'); onDuration(elapsed) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.listening])

  useEffect(() => {
    if (phase === 'rec' && seconds && elapsed >= seconds + 15) rec.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed])

  const startFlow = () => {
    setElapsed(0)
    if (prepSeconds) { setLeft(prepSeconds); setPhase('prep') } else { setPhase('rec'); rec.start('') }
  }

  return (
    <div className="speak-box">
      <div className="speak-controls">
        {speechSupported ? (
          phase === 'idle' ? (
            <button className="rec-btn" onClick={startFlow}><Mic size={22} /></button>
          ) : phase === 'prep' ? (
            <button className="rec-btn prep" onClick={() => { setPhase('rec'); rec.start(value) }}>{left}</button>
          ) : (
            <button className="rec-btn live" onClick={() => rec.stop()}><Square size={20} /></button>
          )
        ) : null}
        <div className="speak-status">
          {phase === 'prep' && <b>{t(lang, 'Preparation time — make notes in your head', 'Время на подготовку')}</b>}
          {phase === 'rec' && (
            <b className={seconds && elapsed > seconds ? 'over' : ''}><span className="dot" /> REC {fmtTime(elapsed)}{seconds ? ` / ${fmtTime(seconds)}` : ''}</b>
          )}
          {phase === 'idle' && (
            <span className="muted">
              {speechSupported
                ? t(lang, 'Press the mic and speak. Your speech becomes text you can check.', 'Нажми на микрофон и говори — речь превратится в текст для проверки.')
                : t(lang, 'Speech recognition is available in Chrome/Edge — or type what you would say.', 'Распознавание речи — в Chrome/Edge. Или напечатай свой ответ.')}
            </span>
          )}
          {seconds && <span className="muted"><Timer size={13} /> {t(lang, 'Target', 'Цель')}: {fmtTime(seconds)}</span>}
        </div>
      </div>
      <textarea
        className="answer"
        rows={6}
        value={value + (rec.interim ? ' ' + rec.interim : '')}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t(lang, 'Your transcript appears here (you can also type or edit)…', 'Здесь появится транскрипт (можно печатать и редактировать)…')}
      />
    </div>
  )
}

function OpenTask({ task, lang }: { task: Task; lang: Lang }) {
  const g = useGrader(task.id, lang)
  const [text, setText] = useState(g.graded)
  const [dur, setDur] = useState(0)
  const insert = (c: string) => setText((s) => (s ? s.replace(/\s*$/, ' ') : '') + c)

  return (
    <>
      {task.requirements && (
        <ul className="checklist">{task.requirements.map((r) => <li key={r}>{r}</li>)}</ul>
      )}
      {task.targetChunks && <ChunkTray chunks={task.targetChunks} text={text} onInsert={task.mode === 'write' ? insert : undefined} />}
      {task.mode === 'speak' ? (
        <SpeakBox value={text} onChange={setText} seconds={task.seconds} prepSeconds={task.prepSeconds} lang={lang} onDuration={setDur} />
      ) : (
        <textarea className="answer" rows={task.maxWords && task.maxWords > 60 ? 9 : 4} value={text} onChange={(e) => setText(e.target.value)} placeholder={t(lang, 'Write your answer…', 'Напиши ответ…')} />
      )}
      <div className="task-foot">
        <WordMeter text={text} min={task.minWords} max={task.maxWords} lang={lang} />
        <SubmitButton loading={g.loading} disabled={countWords(text) < 3} onClick={() => g.submit(text, dur)} lang={lang} />
      </div>
      {g.err && <p className="error-msg">{g.err}</p>}
      {g.ev && <Feedback ev={g.ev} answer={g.graded} lang={lang} />}
    </>
  )
}

/* ---------------- AI graded: rewrite ---------------- */

function RewriteTask({ task, lang }: { task: Task; lang: Lang }) {
  const items = task.items as RewriteItem[]
  const g = useGrader(task.id, lang)
  const initial = useMemo(() => {
    const parts = g.graded.split('\n').map((l) => l.replace(/^[a-z]\)\s*/, ''))
    return items.map((_, i) => parts[i] || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [vals, setVals] = useState<string[]>(initial)
  const joined = vals.map((v, i) => `${String.fromCharCode(97 + i)}) ${v.trim()}`).join('\n')

  return (
    <>
      {task.targetChunks && <ChunkTray chunks={task.targetChunks} text={vals.join(' ')} />}
      <div className="rewrites">
        {items.map((it, i) => (
          <div key={i} className="rewrite">
            <div className="rw-from"><span className="gap-n">{String.fromCharCode(97 + i)}</span> {it.from}</div>
            <input value={vals[i]} placeholder={it.hint} onChange={(e) => setVals(vals.map((v, k) => (k === i ? e.target.value : v)))} />
          </div>
        ))}
      </div>
      <div className="task-foot">
        <span className="muted">{vals.filter((v) => v.trim()).length}/{items.length}</span>
        <SubmitButton loading={g.loading} disabled={vals.some((v) => countWords(v) < 2)} onClick={() => g.submit(joined)} lang={lang} />
      </div>
      {g.err && <p className="error-msg">{g.err}</p>}
      {g.ev && <Feedback ev={g.ev} answer={g.graded} lang={lang} />}
    </>
  )
}

/* ---------------- card ---------------- */

export function TaskCard({ task, index, lang, defaultOpen }: { task: Task; index: number; lang: Lang; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen)
  const store = useStore()
  const res = store.results[task.id]
  const meta = skillMeta[task.skill]
  const Icon = meta.icon
  const aiGraded = task.type === 'open' || task.type === 'rewrite'

  return (
    <section className={`task-card ${open ? 'open' : ''}`} style={{ ['--skill' as string]: meta.color }}>
      <header onClick={() => setOpen((o) => !o)}>
        <div className="skill-icon"><Icon size={19} /></div>
        <div className="task-title">
          <small>{index}. {meta.label}{aiGraded && <span className="ai-tag">AI</span>}</small>
          <h3>{task.title}</h3>
        </div>
        {res && <span className={`done-pill ${res.score >= 70 ? 'good' : ''}`}>{res.score}%</span>}
        <ChevronDown className="chev" size={20} />
      </header>
      {open && (
        <div className="task-body fade-in">
          <p className="instructions">{task.instructions}</p>
          {task.type === 'quiz' && <QuizTask task={task} lang={lang} />}
          {task.type === 'gapfill' && <GapFillTask task={task} lang={lang} />}
          {task.type === 'pronunciation' && <PronunciationTask task={task} lang={lang} />}
          {task.type === 'open' && <OpenTask task={task} lang={lang} />}
          {task.type === 'rewrite' && <RewriteTask task={task} lang={lang} />}
        </div>
      )}
    </section>
  )
}
