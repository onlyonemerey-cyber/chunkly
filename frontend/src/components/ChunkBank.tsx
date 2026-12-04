import { useMemo, useState } from 'react'
import { Search, Shuffle } from 'lucide-react'
import type { Course, Lang } from '../types'
import { t } from '../lib'
import { VocabCard } from './UnitView'

export default function ChunkBank({ course, lang }: { course: Course; lang: Lang }) {
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState('all')
  const [seed, setSeed] = useState(0)

  const cards = useMemo(() => {
    let list = course.units.flatMap((u) => u.vocab.map((v) => ({ ...v, unit: u.id })))
    if (unit !== 'all') list = list.filter((v) => v.unit === unit)
    if (q) list = list.filter((v) => (v.chunk + v.meaning + v.upgrade).toLowerCase().includes(q.toLowerCase()))
    if (seed) list = [...list].sort(() => Math.random() - 0.5)
    return list
  }, [course, q, unit, seed])

  return (
    <div className="bank fade-in">
      <div className="unit-hero">
        <div className="unit-emoji">🧩</div>
        <div>
          <small className="eyebrow">{t(lang, 'All modules', 'Все модули')}</small>
          <h1>Chunk Bank</h1>
          <p className="muted">{t(lang, 'Every B1+ upgrade in one place. Tap a card to flip it, listen to the stress pattern, and shuffle to self-test.', 'Все B1+ чанки в одном месте. Нажми на карточку, послушай произношение, перемешай для самопроверки.')}</p>
        </div>
      </div>
      <div className="bank-tools">
        <label className="search"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(lang, 'Search chunks or clichés…', 'Поиск…')} /></label>
        <div className="seg">
          <button className={unit === 'all' ? 'on' : ''} onClick={() => setUnit('all')}>All</button>
          {course.units.map((u) => <button key={u.id} className={unit === u.id ? 'on' : ''} onClick={() => setUnit(u.id)}>{u.emoji} {u.number}</button>)}
        </div>
        <button className="btn ghost small" onClick={() => setSeed((s) => s + 1)}><Shuffle size={14} /> Shuffle</button>
      </div>
      <div className="vgrid">{cards.map((v) => <VocabCard key={v.chunk + seed} v={v} />)}</div>
    </div>
  )
}
