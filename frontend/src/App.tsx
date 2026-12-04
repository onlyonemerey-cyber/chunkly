import { useEffect, useState } from 'react'
import { BookOpen, Clapperboard, Cpu, Flame, LayoutDashboard, Menu, Puzzle, RotateCcw, Sparkles, X, Zap } from 'lucide-react'
import type { Course } from './types'
import { fetchCourse, fetchEngine, resetProgress, setLang, t, useStore, xpFor } from './lib'
import Home, { Ring, unitProgress } from './components/Home'
import UnitView from './components/UnitView'
import VideoLab from './components/VideoLab'
import ChunkBank from './components/ChunkBank'

function useHashRoute() {
  const get = () => window.location.hash.replace(/^#/, '') || '/'
  const [path, setPath] = useState(get)
  useEffect(() => {
    const on = () => setPath(get())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = (p: string) => {
    window.location.hash = p
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  return { path, go }
}

export default function App() {
  const [course, setCourse] = useState<Course | null>(null)
  const [error, setError] = useState('')
  const [engine, setEngine] = useState('')
  const [menu, setMenu] = useState(false)
  const { path, go } = useHashRoute()
  const store = useStore()
  const lang = store.lang

  useEffect(() => {
    fetchCourse().then(setCourse).catch((e) => setError(e.message))
    fetchEngine().then(setEngine)
  }, [])
  useEffect(() => setMenu(false), [path])
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : ''
  }, [menu])

  if (error) return <div className="center"><h2>⚠️ {error}</h2><p className="muted">Is the Go server running on :8080?</p></div>
  if (!course) return <div className="center"><div className="loader" /></div>

  const xp = Object.values(store.results).reduce((a, r) => a + xpFor(r.score), 0)
  const unitMatch = path.match(/^\/unit\/(\w+)/)
  const unitIdx = unitMatch ? course.units.findIndex((u) => u.id === unitMatch[1]) : -1
  const unit = unitIdx >= 0 ? course.units[unitIdx] : null

  let page
  if (unit) {
    const next = course.units[unitIdx + 1]
    page = (
      <UnitView
        key={unit.id}
        unit={unit}
        lang={lang}
        onNext={() => go(next ? `/unit/${next.id}` : '/video')}
        nextLabel={next ? t(lang, `Next: Unit ${next.number}`, `Далее: модуль ${next.number}`) : t(lang, 'Go to the final video lab', 'К финальному видео')}
      />
    )
  } else if (path === '/video') page = <VideoLab course={course} lang={lang} />
  else if (path === '/bank') page = <ChunkBank course={course} lang={lang} />
  else page = <Home course={course} lang={lang} go={go} />

  return (
    <div className="app">
      <div className="aurora" aria-hidden><i /><i /><i /></div>

      <header className="topbar">
        <button className="icon-btn burger" onClick={() => setMenu((m) => !m)}>{menu ? <X /> : <Menu />}</button>
        <a className="logo" href="#/"><span>🧩</span> Chunkly</a>
        <div className="top-right">
          <span className="pill"><Zap size={14} /> {xp} XP</span>
          <span className="pill"><Flame size={14} /> {store.streak.count}</span>
          <div className="seg small" title={t(lang, 'Feedback language', 'Язык обратной связи')}>
            <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
            <button className={lang === 'ru' ? 'on' : ''} onClick={() => setLang('ru')}>RU</button>
          </div>
        </div>
      </header>

      <aside className={`sidebar ${menu ? 'open' : ''}`}>
        <nav>
          <a className={path === '/' ? 'on' : ''} href="#/"><LayoutDashboard size={18} /> {t(lang, 'Dashboard', 'Главная')}</a>
          <small className="nav-label">{t(lang, 'Modules', 'Модули')}</small>
          {course.units.map((u) => {
            const pct = unitProgress(u.tasks.map((x) => x.id), store.results)
            return (
              <a key={u.id} className={unit?.id === u.id ? 'on' : ''} href={`#/unit/${u.id}`} style={{ ['--accent' as string]: u.accent }}>
                <span className="nav-ring"><Ring pct={pct} color={u.accent} size={28} /><em>{u.number}</em></span>
                <span className="nav-text">{u.title}</span>
              </a>
            )
          })}
          <small className="nav-label">{t(lang, 'Tools', 'Инструменты')}</small>
          <a className={path === '/bank' ? 'on' : ''} href="#/bank"><Puzzle size={18} /> Chunk Bank</a>
          <a className={`final-link ${path === '/video' ? 'on' : ''}`} href="#/video"><Clapperboard size={18} /> {t(lang, 'Final Video Lab', 'Финальное видео')}</a>
        </nav>
        <div className="side-foot">
          <span className={`engine-badge ${engine === 'gemini' ? 'ai' : engine}`}>
            {engine === 'gemini' ? <Sparkles size={14} /> : <Cpu size={14} />}
            {engine === 'gemini' ? 'AI grader: Gemini' : t(lang, 'AI grader: offline mode', 'ИИ-оценщик: офлайн')}
          </span>
          <button className="link-btn" onClick={() => confirm(t(lang, 'Reset all progress?', 'Сбросить весь прогресс?')) && resetProgress()}>
            <RotateCcw size={13} /> {t(lang, 'Reset progress', 'Сбросить прогресс')}
          </button>
        </div>
      </aside>

      {menu && <div className="backdrop" onClick={() => setMenu(false)} />}

      <main className="main">{page}</main>

      <nav className="bottom-nav">
        <a className={path === '/' ? 'on' : ''} href="#/"><LayoutDashboard size={21} /><span>{t(lang, 'Home', 'Главная')}</span></a>
        <button className={unit || menu ? 'on' : ''} onClick={() => setMenu((m) => !m)}><BookOpen size={21} /><span>{t(lang, 'Modules', 'Модули')}</span></button>
        <a className={path === '/bank' ? 'on' : ''} href="#/bank"><Puzzle size={21} /><span>Chunks</span></a>
        <a className={path === '/video' ? 'on' : ''} href="#/video"><Clapperboard size={21} /><span>{t(lang, 'Video', 'Видео')}</span></a>
      </nav>
    </div>
  )
}
