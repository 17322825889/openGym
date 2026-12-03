import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useCoachGate } from '../lib/use-coach-gate.js'
import { getCoachMemory } from '../lib/coach-api.js'
import { t } from '../lib/i18n.js'
import { validDate } from '../../../api/coach/core/memory-fields.js'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import '../coach.css'

const categories = [
  ['injury', () => t('Injuries and discomfort')],
  ['preference', () => t('Exercise preferences')],
  ['progression', () => t('Progression patterns')],
  ['plateau', () => t('Plateaus')],
  ['lifestyle', () => t('Lifestyle')],
  ['other', () => t('Other')]
]

function readableItem(item) {
  return typeof item?.id === 'string' && typeof item.text === 'string'
    && categories.some(([id]) => id === item.category)
    && (item.status === 'pending' || item.status === 'confirmed')
    && (item.evidence === undefined || (Array.isArray(item.evidence) && item.evidence.every(validDate)))
}

export default function CoachMemory() {
  const nav = useNavigate()
  const gate = useCoachGate()
  const ready = useStore(s => s.ready)
  const uid = useStore(s => s.user?.id)
  const server = useStore(s => s.sync?.server)
  if (ready && gate.known && (!gate.memoryAvailable || !uid)) {
    return <Navigate to={gate.ok ? '/coach' : '/home'} replace />
  }

  return <div className="narrow coach-memory">
    <div className="hdr">
      <button type="button" className="iconbtn" data-back="/coach" aria-label={t('Back')} onClick={() => nav('/coach')}>
        <Icon name="chevronLeft" />
      </button>
      <h1>{t('Training memory')}</h1>
    </div>
    {ready && gate.known
      ? <MemoryList key={JSON.stringify([server, uid])} />
      : <p className="empty" role="status">{t('Loading…')}</p>}
  </div>
}

function MemoryList() {
  const [items, setItems] = useState(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [category, setCategory] = useState('all')
  useEffect(() => {
    let active = true
    getCoachMemory().then(response => {
      if (!active) return
      if (Array.isArray(response?.items) && response.items.every(readableItem)) setItems(response.items)
      else setFailed(true)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt])

  if (failed) return <div className="empty empty-state">
    <p role="alert">{t('Could not load training memory.')}</p>
    <div className="empty-acts">
      <Button variant="tinted" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>{t('Retry')}</Button>
    </div>
  </div>
  if (!items) return <p className="empty" role="status">{t('Loading…')}</p>
  if (!items.length) return <p className="empty empty-state">{t('No training memories yet.')}</p>
  const visible = category === 'all' ? items : items.filter(item => item.category === category)
  return <>
    <label className="memory-filter">
      {t('Category')}
      <select className="field" value={category} onChange={e => setCategory(e.target.value)}>
        <option value="all">{t('All')}</option>
        {categories.map(([id, label]) => <option key={id} value={id}>{label()}</option>)}
      </select>
    </label>
    {!visible.length && <p className="empty empty-state" role="status">{t('No memories in this category.')}</p>}
    {['pending', 'confirmed'].map(status => {
      const group = visible.filter(item => item.status === status)
      if (!group.length) return null
      const pending = status === 'pending'
      return <section className={'memory-status' + (pending ? ' memory-pending' : '')} key={status}>
        <h2><Icon name={pending ? 'clock' : 'checkCircle'} />{pending ? t('Pending confirmation') : t('Confirmed')}</h2>
        {categories.map(([id, label]) => {
          const entries = group.filter(item => item.category === id)
          if (!entries.length) return null
          return <div key={id} className="memory-category">
            <h3>{label()}</h3>
            <ul>
              {entries.map(item => <li key={item.id}>
                <p dir="auto">{item.text}</p>
                {!!item.evidence?.length && <div className="memory-dates">
                  <span>{t('Training dates')}</span>
                  {item.evidence.map(date => <time dateTime={date} dir="ltr" key={date}>{date}</time>)}
                </div>}
              </li>)}
            </ul>
          </div>
        })}
      </section>
    })}
  </>
}
