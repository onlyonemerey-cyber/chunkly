import { useState } from 'react'
import { ArrowRight, Quote, Volume2 } from 'lucide-react'
import type { Lang, Unit, Vocab } from '../types'
import { speak, t } from '../lib'
import { TaskCard } from './Tasks'

export const colorHex: Record<Vocab['color'], string> = {
  teal: '#2dd4bf',
  amber: '#fbbf24',
  plum: '#c084fc',
  emerald: '#34d399',
  coral: '#fb7185',
}

export function VocabCard({ v }: { v: Vocab }) {
  const [flip, setFlip] = useState(false)
  return (
    <div className={`vcard ${flip ? 'flipped' : ''}`} style={{ ['--vc' as string]: colorHex[v.color] }} onClick={() => setFlip((f) => !f)}>
      <div className="vcard-inner">
        <div className="vcard-face front">
          <span className="vcard-color">{v.color} card</span>
          <h4>{v.chunk}</h4>
          <p className="upgrade"><s>{v.upgrade}</s> <ArrowRight size={13} /> <b>upgrade</b></p>
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); speak(v.chunk, { rate: 0.85 }) }}><Volume2 size={16} /></button>
          <small className="flip-hint">tap to flip</small>
        </div>
        <div className="vcard-face back">
          <p className="meaning">{v.meaning}</p>
          <p className="example">“{v.example}”</p>
          <button className="icon-btn" onClick={(e) => { e.stopPropagation(); speak(v.example) }}><Volume2 size={16} /></button>
        </div>
      </div>
    </div>
  )
}

function Passage({ unit }: { unit: Unit }) {
  // Highlight every chunk in the passage with its card color.
  const forms = unit.vocab.flatMap((v) => {
    const base = v.chunk.replace(/^(a|an) /, '')
    const variants = [base, base.replace('the surroundings', 'your surroundings'), base.replace('our minds', 'their minds'), base.replace(/^to /, '')]
    if (v.chunk.startsWith('catch')) variants.push("catch the customer's eye")
    return variants.map((f) => ({ f, v }))
  })
  const re = new RegExp(`(${forms.map((x) => x.f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})`, 'gi')
  const parts = unit.passage.split(re)
  return (
    <p className="passage">
      {parts.map((p, i) => {
        const hit = forms.find((x) => x.f.toLowerCase() === p.toLowerCase())
        return hit ? (
          <mark key={i} className="chunk-mark" style={{ ['--vc' as string]: colorHex[hit.v.color] }} title={hit.v.meaning}>{p}</mark>
        ) : (
          <span key={i}>{p}</span>
        )
      })}
    </p>
  )
}

export default function UnitView({ unit, lang, onNext, nextLabel }: { unit: Unit; lang: Lang; onNext: () => void; nextLabel: string }) {
  const [tab, setTab] = useState<'learn' | 'practice'>('learn')

  return (
    <div className="unit fade-in" style={{ ['--accent' as string]: unit.accent }}>
      <div className="unit-hero">
        <div className="unit-emoji">{unit.emoji}</div>
        <div>
          <small className="eyebrow">Unit {unit.number} · B1+ · Ages 17+</small>
          <h1>{unit.title}</h1>
          <p className="muted">{unit.focus}</p>
        </div>
      </div>

      <div className="tabs">
        <button className={tab === 'learn' ? 'on' : ''} onClick={() => setTab('learn')}>📖 {t(lang, 'Learn', 'Теория')}</button>
        <button className={tab === 'practice' ? 'on' : ''} onClick={() => setTab('practice')}>⚡ {t(lang, 'Practice · 7 skills', 'Практика · 7 навыков')}</button>
      </div>

      {tab === 'learn' ? (
        <div className="learn fade-in">
          <section className="glass">
            <div className="section-head">
              <h2>{t(lang, 'Reading passage', 'Текст для чтения')}</h2>
              <button className="btn ghost small" onClick={() => speak(unit.passage)}><Volume2 size={15} /> {t(lang, 'Listen', 'Слушать')}</button>
            </div>
            <Passage unit={unit} />
          </section>

          <h2 className="h2">{t(lang, 'Vocabulary cards', 'Карточки лексики')}</h2>
          <div className="vgrid">{unit.vocab.map((v) => <VocabCard key={v.chunk} v={v} />)}</div>

          <section className="glass model">
            <Quote className="quote-icon" size={40} />
            <small className="eyebrow">{t(lang, 'Speaking model', 'Образец ответа')}</small>
            <h3>“{unit.model.question}”</h3>
            <p>{unit.model.answer}</p>
            <button className="btn ghost small" onClick={() => speak(unit.model.answer)}><Volume2 size={15} /> {t(lang, 'Listen to the model', 'Прослушать')}</button>
          </section>

          <button className="btn primary big" onClick={() => setTab('practice')}>{t(lang, 'Start practice', 'Перейти к практике')} <ArrowRight size={18} /></button>
        </div>
      ) : (
        <div className="practice fade-in">
          {unit.tasks.map((task, i) => <TaskCard key={task.id} task={task} index={i + 1} lang={lang} defaultOpen={i === 0} />)}
          <button className="btn primary big" onClick={onNext}>{nextLabel} <ArrowRight size={18} /></button>
        </div>
      )}
    </div>
  )
}
