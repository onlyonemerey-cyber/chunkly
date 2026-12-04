import { AlertTriangle, ArrowRight, CheckCircle2, Cpu, Lightbulb, Sparkles, Volume2, Wand2 } from 'lucide-react'
import type { Evaluation, Lang } from '../types'
import { speak, t } from '../lib'

const typeColor: Record<string, string> = {
  grammar: '#fb7185',
  vocabulary: '#fbbf24',
  chunk: '#c084fc',
  collocation: '#fbbf24',
  spelling: '#60a5fa',
  punctuation: '#60a5fa',
  coherence: '#2dd4bf',
  task: '#f97316',
  pronunciation: '#34d399',
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Learner's answer with every quoted error underlined. */
export function AnnotatedAnswer({ answer, ev }: { answer: string; ev: Evaluation }) {
  const quotes = ev.errors.map((e, i) => ({ ...e, i })).filter((e) => e.quote && e.quote.trim().length > 0)
  if (!quotes.length) return <p className="annotated">{answer}</p>
  const re = new RegExp(`(${quotes.map((q) => escapeRe(q.quote)).sort((a, b) => b.length - a.length).join('|')})`, 'gi')
  const parts = answer.split(re)
  return (
    <p className="annotated">
      {parts.map((p, k) => {
        const q = quotes.find((x) => x.quote.toLowerCase() === p.toLowerCase())
        if (!q) return <span key={k}>{p}</span>
        return (
          <mark key={k} className="err-mark" style={{ ['--c' as string]: typeColor[q.type] || '#fb7185' }} title={`${q.explanation} → ${q.correction}`}>
            {p}
            <sup>{q.i + 1}</sup>
          </mark>
        )
      })}
    </p>
  )
}

function ScoreRing({ score }: { score: number }) {
  const r = 42
  const c = 2 * Math.PI * r
  const color = score >= 75 ? '#34d399' : score >= 55 ? '#fbbf24' : '#fb7185'
  return (
    <svg width="110" height="110" viewBox="0 0 110 110" className="score-ring">
      <circle cx="55" cy="55" r={r} stroke="rgba(255,255,255,.08)" strokeWidth="10" fill="none" />
      <circle
        cx="55" cy="55" r={r} stroke={color} strokeWidth="10" fill="none" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c - (c * score) / 100} transform="rotate(-90 55 55)"
        style={{ transition: 'stroke-dashoffset 1s ease' }}
      />
      <text x="55" y="62" textAnchor="middle" fontSize="26" fontWeight="700" fill="#fff">{score}</text>
    </svg>
  )
}

export default function Feedback({ ev, answer, lang }: { ev: Evaluation; answer: string; lang: Lang }) {
  return (
    <div className="feedback fade-in">
      <div className="fb-head">
        <ScoreRing score={ev.score} />
        <div className="fb-head-text">
          <div className="fb-badges">
            <span className="pill level">CEFR ≈ {ev.level}</span>
            <span className={`pill engine ${ev.engine === 'offline' ? 'offline' : 'ai'}`}>
              {ev.engine !== 'offline' ? <Sparkles size={13} /> : <Cpu size={13} />}
              {ev.engine !== 'offline' ? t(lang, 'AI feedback', 'ИИ-оценка') : t(lang, 'Rule-based check', 'Проверка по правилам')}
            </span>
            {ev.wordCount > 0 && <span className="pill">{ev.wordCount} {t(lang, 'words', 'слов')}</span>}
          </div>
          <p className="fb-summary">{ev.summary}</p>
        </div>
      </div>

      <div className="criteria">
        {ev.criteria.map((c) => (
          <div key={c.name} className="criterion">
            <div className="crit-top">
              <span>{c.name}</span>
              <b>{c.score}/10</b>
            </div>
            <div className="bar"><div style={{ width: `${c.score * 10}%` }} /></div>
            {c.comment && <small>{c.comment}</small>}
          </div>
        ))}
      </div>

      {(ev.chunksUsed.length > 0 || ev.chunksMissing.length > 0) && (
        <div className="chunk-report">
          {ev.chunksUsed.map((c) => <span key={c} className="chip ok"><CheckCircle2 size={13} /> {c}</span>)}
          {ev.chunksMissing.map((c) => <span key={c} className="chip miss">+ {c}</span>)}
        </div>
      )}

      {ev.strengths?.length > 0 && (
        <div className="fb-block">
          <h4><CheckCircle2 size={16} /> {t(lang, 'What works', 'Что получилось')}</h4>
          <ul>{ev.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}

      <div className="fb-block">
        <h4><AlertTriangle size={16} /> {t(lang, 'Your answer — mistakes highlighted', 'Твой ответ — ошибки подсвечены')}</h4>
        <AnnotatedAnswer answer={answer} ev={ev} />
        {ev.errors.length === 0 ? (
          <p className="muted">{t(lang, 'No significant mistakes found. 🎉', 'Существенных ошибок не найдено. 🎉')}</p>
        ) : (
          <ol className="errors">
            {ev.errors.map((e, i) => (
              <li key={i} style={{ ['--c' as string]: typeColor[e.type] || '#fb7185' }}>
                <span className="err-num">{i + 1}</span>
                <div>
                  <span className="err-type">{e.type}</span>
                  {e.quote && <span className="err-quote">“{e.quote}”</span>}
                  {e.correction && (
                    <span className="err-fix"><ArrowRight size={13} /> {e.correction}</span>
                  )}
                  <p>{e.explanation}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {ev.improved && (
        <div className="fb-block improved">
          <h4>
            <Wand2 size={16} /> {t(lang, 'Upgraded version', 'Улучшенная версия')}
            <button className="icon-btn" onClick={() => speak(ev.improved)} title="Listen"><Volume2 size={15} /></button>
          </h4>
          <p>{ev.improved}</p>
        </div>
      )}

      {ev.tips?.length > 0 && (
        <div className="fb-block">
          <h4><Lightbulb size={16} /> {t(lang, 'Next steps', 'Что улучшить дальше')}</h4>
          <ul>{ev.tips.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </div>
      )}
    </div>
  )
}
