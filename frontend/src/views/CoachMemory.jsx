import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useCoachGate } from '../lib/use-coach-gate.js'
import { getCoachMemory } from '../lib/coach-api.js'
import { t } from '../lib/i18n.js'
import { MOBILE } from '../lib/mobile.js'
import { oidcOn, oidcOnly, oidcLabel, startWebSignIn } from '../lib/oidc.js'
import { signInAgain, pairAgain } from '../components/ServerSync.jsx'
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
  const fromCoach = useLocation().state?.from === '/coach'
  const gate = useCoachGate()
  const ready = useStore(s => s.ready)
  const uid = useStore(s => s.user?.id)
  const server = useStore(s => s.sync?.server)
  const refused = useStore(s => s.sync?.auth)
  if (ready && gate.known && (!gate.memoryAvailable || !uid)) {
    return <Navigate to={gate.ok ? '/coach' : '/home'} replace />
  }

  return <div className="narrow coach-memory">
    <div className="hdr">
      <button type="button" className="iconbtn" data-back="/coach" aria-label={t('Back')} onClick={() => fromCoach ? nav(-1) : nav('/coach', { replace: true })}>
        <Icon name="chevronLeft" />
      </button>
      <h1>{t('Training memory')}</h1>
    </div>
    {ready && gate.known
      ? (refused ? <SessionExpired /> : <MemoryList key={JSON.stringify([server, uid])} />)
      : <p className="empty" role="status">{t('Loading…')}</p>}
  </div>
}

function SessionExpired() {
  const config = useStore(s => s.config)
  return <div className="empty empty-state">
    <p role="alert">{MOBILE ? t('Your server no longer accepts this phone. Your changes are kept here.') : t('Your server no longer accepts this browser. Your changes are kept here.')}</p>
    <div className="empty-acts">
      {MOBILE ? <Button variant="tinted" onClick={pairAgain}>{t('Pair again')}</Button> : <>
        {oidcOn(config) && <Button variant="tinted" onClick={() => startWebSignIn()}>{t('Sign in with {0}', oidcLabel(config))}</Button>}
        {!oidcOnly(config) && <Button variant="tinted" onClick={signInAgain}>{t('Sign in')}</Button>}
      </>}
    </div>
  </div>
}

function MemoryList() {
  const user = useStore(s => s.user)
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [category, setCategory] = useState('all')
  useEffect(() => {
    let active = true
    let loading = false
    let refreshAgain = false
    let timer
    async function load() {
      if (loading) { refreshAgain = true; return }
      loading = true
      try {
        const response = await getCoachMemory()
        if (!active) return
        if (!Array.isArray(response?.items) || !response.items.every(readableItem)) throw new Error('Invalid memory list')
        setItems(response.items)
        setError(null)
      } catch (e) {
        if (active) {
          setItems(null)
          setError(e?.status === 401 ? 'auth' : 'load')
        }
      } finally {
        loading = false
        if (active && refreshAgain) {
          refreshAgain = false
          foreground()
        }
      }
    }
    function foreground() {
      clearTimeout(timer)
      if (document.visibilityState !== 'hidden') timer = setTimeout(load, 80)
    }
    const restore = event => { if (event.persisted) foreground() }
    load()
    window.addEventListener('focus', foreground)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', foreground)
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener('focus', foreground)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', foreground)
    }
  }, [attempt, user])

  if (error === 'auth') return <SessionExpired />
  if (error) return <div className="empty empty-state">
    <p role="alert">{t('Could not load training memory.')}</p>
    <div className="empty-acts">
      <Button variant="tinted" onClick={() => { setError(null); setAttempt(n => n + 1) }}>{t('Retry')}</Button>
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
