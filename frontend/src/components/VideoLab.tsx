import { useEffect, useRef, useState } from 'react'
import { Clapperboard, Eye, EyeOff, Mic, MicOff, PlayCircle, Trophy } from 'lucide-react'
import type { Course, Lang, VideoQuestion } from '../types'
import { countWords, fmtTime, speechSupported, t, useRecognizer, useStore } from '../lib'
import { useGrader } from './Tasks'
import Feedback from './Feedback'

function VideoQuestionCard({ q, n, lang, seek }: { q: VideoQuestion; n: number; lang: Lang; seek: (s: number) => void }) {
  const g = useGrader(q.id, lang)
  const [text, setText] = useState(g.graded)
  const [hints, setHints] = useState(false)
  const rec = useRecognizer()
  const base = useRef('')

  const toggleMic = () => {
    if (rec.listening) return rec.stop()
    base.current = text
    rec.start('')
  }
  const shown = rec.listening ? (base.current ? base.current + ' ' : '') + rec.transcript + rec.interim : text
  useEffect(() => {
    // commit dictated text once recognition stops
    if (!rec.listening && rec.transcript.trim()) {
      setText((base.current ? base.current + ' ' : '') + rec.transcript.trim())
      rec.setTranscript('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.listening])

  return (
    <section className="vq glass">
      <div className="vq-head">
        <span className="vq-n">{n}</span>
        <div>
          <small className="eyebrow">{q.label}</small>
          <h3>{q.question}</h3>
        </div>
      </div>
      <div className="vq-stamps">
        {q.timestamps.map((s) => (
          <button key={s} className="stamp" onClick={() => seek(s)}><PlayCircle size={15} /> {fmtTime(s)}</button>
        ))}
        <button className="btn ghost small" onClick={() => setHints((h) => !h)}>
          {hints ? <EyeOff size={14} /> : <Eye size={14} />} {t(lang, 'What to listen for', 'На что обратить внимание')}
        </button>
      </div>
      {hints && <ul className="checklist fade-in">{q.focus.map((f) => <li key={f}>{f}</li>)}</ul>}
      <div className="vq-input">
        <textarea
          className="answer"
          rows={5}
          value={shown}
          readOnly={rec.listening}
          onChange={(e) => setText(e.target.value)}
          placeholder={t(lang, 'Quote or paraphrase her phrases and explain how they work…', 'Процитируй или перескажи её фразы и объясни, как они работают…')}
        />
        {speechSupported && (
          <button className={`icon-btn mic float ${rec.listening ? 'rec' : ''}`} onClick={toggleMic} title="Dictate">
            {rec.listening ? <MicOff size={17} /> : <Mic size={17} />}
          </button>
        )}
      </div>
      <div className="task-foot">
        <span className="muted">{countWords(text)} {t(lang, 'words · aim for 40–120', 'слов · ориентир 40–120')}</span>
        <button className="btn primary" disabled={g.loading || countWords(text) < 5} onClick={() => g.submit(text)}>
          {g.loading ? t(lang, 'AI is checking…', 'ИИ проверяет…') : t(lang, 'Check with AI', 'Проверить с ИИ')}
        </button>
      </div>
      {g.err && <p className="error-msg">{g.err}</p>}
      {g.ev && <Feedback ev={g.ev} answer={g.graded} lang={lang} />}
    </section>
  )
}

export default function VideoLab({ course, lang }: { course: Course; lang: Lang }) {
  const v = course.video
  const frame = useRef<HTMLIFrameElement>(null)
  const store = useStore()
  const all = v.groups.flatMap((g) => g.questions)
  const done = all.filter((q) => store.results[q.id])
  const avg = done.length ? Math.round(done.reduce((a, q) => a + store.results[q.id].score, 0) / done.length) : 0

  const seek = (s: number) => {
    const w = frame.current?.contentWindow
    if (!w) return
    w.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [s, true] }), '*')
    w.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*')
    frame.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  let n = 0
  return (
    <div className="video-lab fade-in">
      <div className="unit-hero">
        <div className="unit-emoji"><Clapperboard size={34} /></div>
        <div>
          <small className="eyebrow">{t(lang, 'Final module', 'Финальный модуль')}</small>
          <h1>{v.title}</h1>
          <p className="muted">{v.subtitle}</p>
        </div>
      </div>

      <div className="video-layout">
        <div className="video-sticky">
          <div className="video-frame">
            <iframe
              ref={frame}
              src={`https://www.youtube.com/embed/${v.youtubeId}?enablejsapi=1&rel=0&modestbranding=1&origin=${encodeURIComponent(window.location.origin)}`}
              title="Speaking video"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
          <div className="video-progress glass">
            <Trophy size={20} />
            <div>
              <b>{done.length}/{all.length}</b> {t(lang, 'answered', 'отвечено')}
              {done.length > 0 && <> · {t(lang, 'average', 'средний балл')} <b>{avg}</b></>}
            </div>
            <div className="bar"><div style={{ width: `${(done.length / all.length) * 100}%` }} /></div>
          </div>
        </div>

        <div className="vq-list">
          {v.groups.map((g) => (
            <div key={g.title}>
              <h2 className="h2">{g.title}</h2>
              {g.questions.map((q) => <VideoQuestionCard key={q.id} q={q} n={++n} lang={lang} seek={seek} />)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
