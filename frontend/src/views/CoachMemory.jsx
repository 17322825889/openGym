import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useCoachGate } from '../lib/use-coach-gate.js'
import { getCoachMemory, addCoachMemory, updateCoachMemory, confirmCoachMemory, deleteCoachMemory } from '../lib/coach-api.js'
import { t } from '../lib/i18n.js'
import { MOBILE } from '../lib/mobile.js'
import { oidcOn, oidcOnly, oidcLabel, startWebSignIn } from '../lib/oidc.js'
import { signInAgain, pairAgain } from '../components/ServerSync.jsx'
import { validDate, memoryTextError, memoryEvidenceError } from '../../../api/coach/core/memory-fields.js'
import { useUI } from '../store/useUI.js'
import { confirmSheet } from '../sheets.jsx'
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
    && Number.isSafeInteger(item.updatedAt)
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
  const [editor, setEditor] = useState(null)
  const [busy, setBusy] = useState(false)
  const [writeError, setWriteError] = useState(null)
  const [notice, setNotice] = useState(null)
  const live = useRef(false)
  const writing = useRef(false)
  const revision = useRef(0)
  const unansweredAdd = useRef(null)
  useLayoutEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])

  async function change(action, entry, fields) {
    if (!live.current || writing.current) return
    const id = action === 'add' ? null : entry.id
    writing.current = true
    revision.current++
    setBusy(true)
    setWriteError(null)
    setNotice(null)
    let refresh = true
    try {
      let item
      if (action === 'delete') {
        const reply = await deleteCoachMemory(id, entry.updatedAt)
        if (reply?.deletedId !== id) throw new Error('Invalid deletion reply')
      } else {
        if (action === 'confirm') item = (await confirmCoachMemory(id, entry.updatedAt)).items?.[0]
        else if (action === 'edit') item = (await updateCoachMemory({ ...fields, id, expectedUpdatedAt: entry.updatedAt })).item
        else item = (await addCoachMemory({ ...fields, requestId: entry.requestId })).item
        if (!readableItem(item) || (id && item.id !== id)) throw new Error('Invalid memory reply')
      }
      if (!live.current) return
      setItems(prev => {
        if (action === 'delete') return prev.filter(i => i.id !== id)
        if (action === 'add' && !prev.some(i => i.id === item.id)) return [...prev, item]
        return prev.map(i => i.id === id ? item : i)
      })
      setEditor(null)
      unansweredAdd.current = null
      if (item && category !== 'all' && category !== item.category) setCategory(item.category)
      useUI.getState().toast(action === 'confirm' ? t('Confirmed') : action === 'delete' ? t('Removed') : t('Saved'))
    } catch (e) {
      if (!live.current) return
      if (e?.status === 401) {
        refresh = false
        unansweredAdd.current = null
        setItems(null)
        setEditor(null)
        setError('auth')
      } else if (e?.status === 404 && e.data?.code === 'not_found') {
        setItems(prev => prev.filter(i => i.id !== id))
        if (action === 'add' || action === 'edit') setNotice('removed')
        else useUI.getState().toast(t('Removed'))
      } else if (e?.status === 409 && e.data?.code === 'conflict') {
        setNotice('changed')
      } else {
        if (action === 'add' && (!e?.status || e.status < 400 || e.status >= 500)) {
          unansweredAdd.current = { key: entry.requestId, fields }
        }
        setWriteError(id || 'new')
      }
    } finally {
      writing.current = false
      if (live.current) {
        setBusy(false)
        if (refresh) setAttempt(n => n + 1)
      }
    }
  }
  useEffect(() => {
    let active = true
    let loading = false
    let refreshAgain = false
    let timer
    async function load() {
      if (writing.current) return // The write schedules a fresh read after it settles.
      if (loading) { refreshAgain = true; return }
      loading = true
      const beforeWrite = revision.current
      try {
        const response = await getCoachMemory()
        if (!active || beforeWrite !== revision.current) return
        if (!Array.isArray(response?.items) || !response.items.every(readableItem)) throw new Error('Invalid memory list')
        const pendingAdd = unansweredAdd.current
        if (pendingAdd) {
          const { fields, key } = pendingAdd
          const dates = [...new Set(fields.evidence || [])].sort().join(',')
          const saved = response.items.find(i => i.requestId === key &&
            i.category === fields.category && i.text === fields.text && (i.evidence || []).join(',') === dates)
          if (saved) {
            unansweredAdd.current = null
            setEditor(null)
            setWriteError(null)
            setCategory(current => current === 'all' ? current : saved.category)
            useUI.getState().toast(t('Saved'))
          }
        }
        setItems(response.items)
        setError(null)
      } catch (e) {
        if (active && beforeWrite === revision.current) {
          if (e?.status === 401) { setItems(null); setEditor(null); setWriteError(null); setNotice(null); unansweredAdd.current = null }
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
  const loadError = error && <div className="empty empty-state">
    <p role="alert">{t('Could not load training memory.')}</p>
    <div className="empty-acts">
      <Button variant="tinted" onClick={() => { setError(null); setAttempt(n => n + 1) }}>{t('Retry')}</Button>
    </div>
  </div>
  if (!items) return loadError || <p className="empty" role="status">{t('Loading…')}</p>
  const visible = category === 'all' ? items : items.filter(item => item.category === category)
  const edit = entry => { unansweredAdd.current = null; setNotice(null); setWriteError(null); setEditor(entry) }
  const add = () => {
    const requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
    edit({ id: 'new', requestId, source: 'manual', category: category === 'all' ? 'other' : category, text: '', evidence: [] })
  }
  let issue = notice
  if (editor && editor.id !== 'new') {
    const current = items.find(i => i.id === editor.id)
    if (!current) issue = 'removed'
    else if (current.updatedAt !== editor.updatedAt) issue = 'changed'
  } else if (editor && items.some(i => i.requestId === editor.requestId)) issue = 'changed'
  return <>
    {loadError}
    {issue && <p role="alert">{issue === 'removed'
      ? t('This memory was deleted. You can still copy your draft.')
      : t('This memory changed. Review the latest entry before trying again.')}</p>}
    {!!items.length && <label className="memory-filter">
      {t('Category')}
      <select className="field" value={category} disabled={!!editor || busy} onChange={e => setCategory(e.target.value)}>
        <option value="all">{t('All')}</option>
        {categories.map(([id, label]) => <option key={id} value={id}>{label()}</option>)}
      </select>
    </label>}
    {editor
      ? <MemoryEditor key={editor.id} item={editor} busy={busy} blocked={!!issue} failed={writeError === editor.id} onCancel={() => edit(null)}
          onDraftChange={() => { unansweredAdd.current = null }} onSave={fields => change(editor.id === 'new' ? 'add' : 'edit', editor, fields)} />
      : <div className="memory-actions"><Button onClick={add} disabled={busy}>{t('Add')}</Button></div>}
    {!items.length && <p className="empty empty-state">{t('No training memories yet.')}</p>}
    {!!items.length && !visible.length && <p className="empty empty-state" role="status">{t('No memories in this category.')}</p>}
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
                {!editor && writeError === item.id && <p role="alert">{t('Something went wrong. Try again.')}</p>}
                <MemoryActions item={item} disabled={busy || !!editor} onEdit={() => edit(item)} change={change} />
              </li>)}
            </ul>
          </div>
        })}
      </section>
    })}
  </>
}

function MemoryActions({ item, disabled, onEdit, change }) {
  const dialog = useRef(null)
  // A delete prompt belongs to this exact observation and session.
  useLayoutEffect(() => () => dialog.current?.close(), [item.id, item.text, item.updatedAt])
  function askDelete() {
    dialog.current = confirmSheet({
      title: t('Remove {0}?', t('Training memory')), message: item.text,
      confirmText: t('Delete'), danger: true, onConfirm: () => change('delete', item),
    })
  }
  return <div className="memory-actions">
    {item.status === 'pending' && <Button variant="tinted" disabled={disabled} onClick={() => change('confirm', item)}>{t('Confirm')}</Button>}
    <Button disabled={disabled} onClick={onEdit}>{t('Edit')}</Button>
    <Button variant="ghost" className="memory-delete" disabled={disabled} onClick={askDelete}>{t('Delete')}</Button>
  </div>
}

function MemoryEditor({ item, busy, blocked, failed, onCancel, onSave, onDraftChange }) {
  const [text, setText] = useState(item.text)
  const [category, setCategory] = useState(item.category)
  const [dates, setDates] = useState(item.evidence || [])
  const clean = text.trim()
  const length = [...clean].length
  const textError = memoryTextError(category, clean)
  const datesInvalid = !!memoryEvidenceError(dates, item.source)
  const changes = {}
  if (category !== item.category || item.id === 'new') changes.category = category
  if (clean !== item.text || item.id === 'new') changes.text = clean
  if (JSON.stringify(dates) !== JSON.stringify(item.evidence || [])) changes.evidence = dates
  const canSave = !busy && !blocked && !textError && !datesInvalid && Object.keys(changes).length > 0
  return <form className="memory-editor" aria-busy={busy} onChange={onDraftChange} onSubmit={e => {
    e.preventDefault()
    if (canSave) onSave(changes)
  }}>
    <fieldset disabled={busy}>
      <legend>{item.id === 'new' ? t('Add') : t('Edit')}</legend>
      <label>{t('Text')}
        <textarea className="field" autoFocus rows={3} required value={text} dir="auto" onChange={e => setText(e.target.value)} />
      </label>
      <small>{length} / 200</small>
      {length > 0 && length <= 200 && textError && <p role="alert">{t('Omit identifying details, diagnoses and prescriptions.')}</p>}
      <label>{t('Category')}
        <select className="field" value={category} onChange={e => setCategory(e.target.value)}>
          {categories.map(([id, label]) => <option key={id} value={id}>{label()}</option>)}
        </select>
      </label>
      <fieldset className="memory-evidence">
        <legend>{t('Training dates')}{item.source !== 'manual' && ' *'}</legend>
        {dates.map((date, index) => <div className="memory-actions" key={index}>
          <input className="field" type="date" aria-label={t('Date') + ' ' + (index + 1)} value={date} required
            onChange={e => setDates(dates.map((value, i) => i === index ? e.target.value : value))} />
          <Button type="button" aria-label={t('Remove') + ' ' + (index + 1)} onClick={() => { onDraftChange(); setDates(dates.filter((_, i) => i !== index)) }}>{t('Remove')}</Button>
        </div>)}
        {dates.length < 10 && <Button type="button" onClick={() => { onDraftChange(); setDates([...dates, '']) }}>{t('Add')}</Button>}
      </fieldset>
      {failed && <p role="alert">{t('Something went wrong. Try again.')}</p>}
      <div className="memory-actions">
        <Button type="submit" variant="primary" disabled={!canSave}>{t('Save')}</Button>
        <Button type="button" onClick={onCancel}>{t('Cancel')}</Button>
      </div>
    </fieldset>
  </form>
}
