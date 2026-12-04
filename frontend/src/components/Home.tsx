import { ArrowRight, Clapperboard, Flame, Puzzle, Sparkles, Target, Zap } from 'lucide-react'
import type { Course, Lang } from '../types'
import { t, useStore, xpFor } from '../lib'
import { skillMeta } from './Tasks'

export function unitProgress(taskIds: string[], results: Record<string, { score: number }>) {
  const done = taskIds.filter((id) => results[id]).length
  return Math.round((done / taskIds.length) * 100)
}

export function Ring({ pct, color, size = 44 }: { pct: number; color: string; size?: number }) {
  const r = size / 2 - 4
  const c = 2 * Math.PI * r
  return (
    <svg width={size} height={size} className="ring">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.1)" strokeWidth="4" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="4" fill="none" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c - (c * pct) / 100} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dashoffset .8s' }} />
    </svg>
  )
}

export default function Home({ course, lang, go }: { course: Course; lang: Lang; go: (path: string) => void }) {
  const store = useStore()
  const results = Object.values(store.results)
  const xp = results.reduce((a, r) => a + xpFor(r.score), 0)
  const chunksTotal = course.units.reduce((a, u) => a + u.vocab.length, 0)
  const learned = new Set(results.flatMap((r) => r.evaluation?.chunksUsed ?? [])).size
  const nextUnit = course.units.find((u) => unitProgress(u.tasks.map((x) => x.id), store.results) < 100)

  return (
    <div className="home fade-in">
      <section className="hero">
        <div className="hero-text">
          <span className="eyebrow"><Sparkles size={14} /> {course.level} · {course.audience} · AI speaking coach</span>
          <h1>
            Stop saying <s>“nice”</s>.<br />
            Start speaking in <span className="grad">chunks</span>.
          </h1>
          <p>{course.subtitle}. {t(lang,
            '5 modules, 7 connected skills, speech-to-text practice and instant AI feedback that shows exactly where to improve.',
            '5 модулей, 7 связанных навыков, тренировка речи с распознаванием и мгновенная ИИ-обратная связь, которая показывает, что улучшить.')}</p>
          <div className="hero-cta">
            <button className="btn primary big" onClick={() => go(nextUnit ? `/unit/${nextUnit.id}` : '/video')}>
              {results.length ? t(lang, 'Continue', 'Продолжить') : t(lang, 'Start Unit 1', 'Начать')} <ArrowRight size={18} />
            </button>
            <button className="btn ghost big" onClick={() => go('/video')}><Clapperboard size={18} /> {t(lang, 'Final video lab', 'Финальное видео')}</button>
          </div>
        </div>
        <div className="hero-art" aria-hidden>
          {course.units.flatMap((u) => u.vocab.slice(0, 2)).map((v, i) => (
            <span key={v.chunk} className={`float-chip c-${v.color}`} style={{ animationDelay: `${i * 0.6}s`, top: `${i * 9}%`, left: `${(i * 37) % 50}%` }}>{v.chunk}</span>
          ))}
        </div>
      </section>

      <section className="stats">
        <div className="stat glass"><Zap /><div><b>{xp}</b><small>XP</small></div></div>
        <div className="stat glass"><Flame /><div><b>{store.streak.count}</b><small>{t(lang, 'day streak', 'дней подряд')}</small></div></div>
        <div className="stat glass"><Puzzle /><div><b>{learned}/{chunksTotal}</b><small>{t(lang, 'chunks used in answers', 'чанков в ответах')}</small></div></div>
        <div className="stat glass"><Target /><div><b>{results.length}</b><small>{t(lang, 'tasks completed', 'заданий выполнено')}</small></div></div>
      </section>

      <h2 className="h2">{t(lang, 'Modules', 'Модули')}</h2>
      <section className="modules">
        {course.units.map((u) => {
          const pct = unitProgress(u.tasks.map((x) => x.id), store.results)
          return (
            <button key={u.id} className="module glass" style={{ ['--accent' as string]: u.accent }} onClick={() => go(`/unit/${u.id}`)}>
              <div className="module-top">
                <span className="module-emoji">{u.emoji}</span>
                <div className="ring-wrap"><Ring pct={pct} color={u.accent} /><span>{pct}%</span></div>
              </div>
              <small className="eyebrow">Module {u.number}</small>
              <h3>{u.title}</h3>
              <p>{u.focus}</p>
              <div className="module-chunks">{u.vocab.map((v) => <span key={v.chunk}>{v.chunk}</span>)}</div>
            </button>
          )
        })}
        <button className="module glass final" onClick={() => go('/video')}>
          <div className="module-top"><span className="module-emoji">🎬</span></div>
          <small className="eyebrow">{t(lang, 'Final', 'Финал')}</small>
          <h3>{course.video.title}</h3>
          <p>{t(lang, 'Watch a real speaking answer and analyse contrast, chunks, nuance and exam structure. 6 AI-graded questions.', 'Смотри реальный ответ и анализируй контраст, чанки, нюансы и структуру экзамена. 6 вопросов с ИИ-оценкой.')}</p>
        </button>
      </section>

      <h2 className="h2">{t(lang, 'Learner profile', 'Профиль ученика')}</h2>
      <section className="profile">
        <div className="glass">
          <h4>💪 {t(lang, 'Core strengths', 'Сильные стороны')}</h4>
          <p>{course.profile.strengths}</p>
        </div>
        <div className="glass">
          <h4>🎯 {t(lang, 'Key gaps we fix', 'Что исправляем')}</h4>
          <ul>{course.profile.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
        <div className="glass skills7">
          <h4>🧩 {t(lang, '7 connected areas', '7 связанных навыков')}</h4>
          <div className="skill-chips">
            {Object.entries(skillMeta).map(([k, m]) => {
              const I = m.icon
              return <span key={k} style={{ color: m.color }}><I size={15} /> {m.label}</span>
            })}
          </div>
          <p className="muted">{course.profile.approach}</p>
        </div>
      </section>
    </div>
  )
}
