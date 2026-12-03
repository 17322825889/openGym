// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MEMORY_CONSENT_VERSION } from '../../../api/coach/core/categories.js'
import { api } from '../lib/api.js'
import { setLang } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import CoachMemory from './CoachMemory.jsx'
import { signInAgain } from '../components/ServerSync.jsx'
import { useUI } from '../store/useUI.js'

// Keep the route, Coach capability gate, translations and GET wrapper real. A small
// subscribed store lets account/paired-server changes reach the already-open page.
vi.mock('../store/useStore.js', async () => {
  const { create } = await import('zustand')
  return { useStore: create(() => ({})) }
})
vi.mock('../lib/api.js', async importOriginal => ({ ...await importOriginal(), api: vi.fn() }))
vi.mock('../components/ServerSync.jsx', () => ({ signInAgain: vi.fn(), pairAgain: vi.fn() }))

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const config = { coach: { enabled: true, memoryConsentVersion: MEMORY_CONSENT_VERSION } }
const categories = ['injury', 'preference', 'progression', 'plateau', 'lifestyle', 'other']

function observation(category, status = 'confirmed', evidence = []) {
  return {
    id: category + '-' + status, category, status, evidence,
    text: category + ' / ' + status + ' observation',
    source: evidence.length ? 'review' : 'manual', createdAt: 1, updatedAt: 1,
  }
}

function archive(items = []) {
  const pending = items.filter(item => item.status === 'pending').length
  return { items, counts: { total: items.length, pending, confirmed: items.length - pending } }
}

let host, root
beforeEach(() => {
  api.mockReset()
  useUI.getState().closeAll()
  useStore.setState({
    user: { id: 'first' }, sync: { server: 'https://one.example' }, ready: true, config,
    S: { lang: 'en', coach: { consent: { agreedAt: '2026-09-01', version: MEMORY_CONSENT_VERSION } } },
    coachLocal: null,
  }, true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  await setLang('en')
})

function Conversation() {
  const nav = useNavigate()
  return <button onClick={() => nav(-1)}>Coach conversation</button>
}
function Sheets() {
  const sheets = useUI(s => s.sheets)
  return sheets.map(s => <aside key={s.id}>{s.render(() => useUI.getState().closeSheet(s.id))}</aside>)
}
async function open(entries = ['/coach/memory']) {
  await act(async () => root.render(
    <MemoryRouter initialEntries={entries}>
      <Routes>
        <Route path="/coach/memory" element={<CoachMemory />} />
        <Route path="/coach" element={<Conversation />} />
        <Route path="/home" element={<p>Home screen</p>} />
      </Routes>
      <Sheets />
    </MemoryRouter>,
  ))
}

async function foreground() {
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise(resolve => setTimeout(resolve, 120))
  })
}

it.each([
  ['Coach menu', ['/home', '/coach', { pathname: '/coach/memory', state: { from: '/coach' } }]],
  ['direct link', ['/home', '/coach/memory']],
])('Back from the %s leads to Coach and another Back reaches Home', async (_source, entries) => {
  api.mockResolvedValue(archive())
  await open(entries)
  await act(async () => host.querySelector('[aria-label="Back"]').click())
  expect(host.textContent).toBe('Coach conversation')
  await act(async () => host.querySelector('button').click())
  expect(host.textContent).toBe('Home screen')
})

it('refreshes once on foreground, removes deleted rows and preserves the category', async () => {
  const old = observation('injury')
  const next = { ...old, id: 'new', text: 'New observation' }
  api.mockResolvedValueOnce(archive([old])).mockResolvedValueOnce(archive([next]))
  await open()
  await choose('injury')
  await foreground()
  expect(api).toHaveBeenCalledTimes(2)
  expect(host.textContent).not.toContain(old.text)
  expect(host.textContent).toContain(next.text)
  expect(host.querySelector('select').value).toBe('injury')
})

it('skips hidden visibility changes and picks up a foreground change during a slow read', async () => {
  const initial = Promise.withResolvers()
  api.mockReturnValueOnce(initial.promise).mockResolvedValueOnce(archive([observation('other')]))
  await open()
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  try {
    visibility.mockReturnValue('hidden')
    await foreground()
    expect(api).toHaveBeenCalledTimes(1)
    visibility.mockReturnValue('visible')
    await foreground()
    expect(api).toHaveBeenCalledTimes(1)
    await act(async () => {
      initial.resolve(archive())
      await new Promise(resolve => setTimeout(resolve, 120))
    })
    expect(api).toHaveBeenCalledTimes(2)
    expect(host.textContent).toContain(observation('other').text)
  } finally { visibility.mockRestore() }
})

it('drops private rows on 401, offers sign-in, and reads again after the same account signs in', async () => {
  const old = observation('injury')
  api.mockResolvedValueOnce(archive([old])).mockRejectedValueOnce({ status: 401 }).mockResolvedValueOnce(archive())
  await open()
  await foreground()
  expect(host.textContent).not.toContain(old.text)
  expect(host.textContent).not.toContain('Retry')
  await act(async () => host.querySelector('.empty-acts button').click())
  expect(signInAgain).toHaveBeenCalledTimes(1)
  await act(async () => useStore.setState({ user: { id: 'first' } }))
  expect(host.textContent).toContain('No training memories yet.')
})

it('hides rows immediately when sync refuses the session and ignores an outstanding response', async () => {
  const old = observation('injury')
  const slow = Promise.withResolvers()
  api.mockResolvedValueOnce(archive([old])).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(archive())
  await open()
  await foreground()
  const sync = useStore.getState().sync
  await act(async () => useStore.setState({ sync: { ...sync, auth: true } }))
  expect(host.textContent).not.toContain(old.text)
  await act(async () => slow.resolve(archive([old])))
  expect(host.textContent).not.toContain(old.text)
  expect(host.textContent).toContain('Sign in')
  await act(async () => useStore.setState({ sync: { ...sync, auth: false } }))
  expect(host.textContent).toContain('No training memories yet.')
})
async function choose(value) {
  await act(async () => {
    const select = host.querySelector('select')
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function button(label, scope = host) {
  return [...scope.querySelectorAll('button')].find(b => b.textContent === label)
}
const click = async (label, scope) => act(async () => button(label, scope).click())
async function input(el, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
const post = (suffix, body) => ['/api/coach/memory' + suffix, { method: 'POST', body: JSON.stringify(body) }]

it('adds a manual observation from an empty archive and moves it when its category is edited', async () => {
  const item = { ...observation('other'), text: 'I prefer cycling.' }
  api.mockResolvedValueOnce(archive()).mockResolvedValueOnce({ item }).mockResolvedValueOnce(archive([item]))
  await open()
  await click('Add')
  await input(host.querySelector('textarea'), '  I prefer cycling.  ')
  await click('Save')
  expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({ category: 'other', text: item.text, requestId: expect.stringMatching(/^[a-f0-9]{32}$/) })
  expect(host.querySelector('section h2').textContent).toBe('Confirmed')
  await choose('other')
  await click('Edit')
  const updated = { ...item, category: 'preference' }
  api.mockResolvedValueOnce({ item: updated }).mockResolvedValueOnce(archive([updated]))
  await input(host.querySelector('form select'), 'preference')
  await click('Save')
  expect(api.mock.calls[3]).toEqual(post('/update', { category: 'preference', id: item.id, expectedUpdatedAt: item.updatedAt }))
  expect(host.querySelector('.memory-filter select').value).toBe('preference')
  expect(host.querySelector('section h3').textContent).toBe('Exercise preferences')
})

it('validates edits and keeps a rejected draft; saving text does not confirm the observation', async () => {
  const item = observation('injury', 'pending', ['2026-11-01'])
  api.mockResolvedValue(archive([item]))
  await open()
  await click('Edit')
  const field = host.querySelector('textarea')
  await input(field, ' ')
  expect(button('Save').disabled).toBe(true)
  await input(field, 'email@example.com')
  expect(host.querySelector('[role=alert]').textContent).toContain('Omit identifying')
  await input(field, '🏋'.repeat(201))
  expect(button('Save').disabled).toBe(true)
  await input(field, 'Prefer a neutral grip')
  await click('Remove', host.querySelector('form'))
  expect(button('Save').disabled).toBe(true)
  await click('Add', host.querySelector('.memory-evidence'))
  await input(host.querySelector('input[type=date]'), '2026-11-04')
  api.mockRejectedValueOnce({ status: 503 })
  await click('Save')
  expect(host.querySelector('textarea').value).toBe('Prefer a neutral grip')
  expect(host.querySelector('form [role=alert]').textContent).toContain('Try again')
  const updated = { ...item, text: 'Prefer a neutral grip', evidence: ['2026-11-04'] }
  api.mockResolvedValueOnce({ item: updated }).mockResolvedValueOnce(archive([updated]))
  await click('Save')
  expect(api.mock.calls.filter(([, o]) => o?.method === 'POST')).toEqual(Array(2).fill(post('/update', { text: updated.text, evidence: updated.evidence, id: item.id, expectedUpdatedAt: item.updatedAt })))
  expect(host.querySelector('section h2').textContent).toBe('Pending confirmation')
  expect(host.querySelector('time').dateTime).toBe('2026-11-04')
})

it('confirms once, ignores an older read, and immediately groups the server reply as confirmed', async () => {
  const item = observation('injury', 'pending', ['2026-11-01'])
  const confirmed = { ...item, status: 'confirmed' }
  const old = Promise.withResolvers(), write = Promise.withResolvers(), fresh = Promise.withResolvers()
  api.mockResolvedValueOnce(archive([item])).mockReturnValueOnce(old.promise).mockReturnValueOnce(write.promise).mockReturnValueOnce(fresh.promise)
  await open()
  await foreground()
  const confirm = button('Confirm')
  await act(async () => { confirm.click(); confirm.click() })
  expect(api.mock.calls[2]).toEqual(post('/confirm', { id: item.id, expectedUpdatedAt: item.updatedAt }))
  expect(api).toHaveBeenCalledTimes(3)
  await act(async () => write.resolve({ items: [confirmed] }))
  await act(async () => old.resolve(archive([item])))
  expect(host.querySelector('section h2').textContent).toBe('Confirmed')
  await act(async () => fresh.resolve(archive([confirmed])))
  expect(button('Confirm')).toBeUndefined()
})

it('cancels edits and deletion without writing; a confirmed deletion removes the last entry', async () => {
  const item = observation('other')
  api.mockResolvedValueOnce(archive([item]))
  await open()
  await click('Edit')
  await input(host.querySelector('textarea'), 'Discard this edit')
  await click('Cancel')
  await click('Delete')
  expect(host.querySelector('aside').textContent).toContain(item.text)
  await click('Cancel', host.querySelector('aside'))
  expect(api).toHaveBeenCalledTimes(1)
  expect(host.querySelector('li p').textContent).toBe(item.text)
  await click('Delete')
  api.mockResolvedValueOnce({ deletedId: item.id }).mockResolvedValueOnce(archive())
  await click('Delete', host.querySelector('aside'))
  expect(api.mock.calls[1]).toEqual(post('/delete', { id: item.id, expectedUpdatedAt: item.updatedAt }))
  expect(host.textContent).toContain('No training memories yet.')
})

it('closes a private delete prompt on account switch', async () => {
  const item = observation('injury')
  api.mockResolvedValueOnce(archive([item])).mockResolvedValueOnce(archive())
  await open()
  await click('Delete')
  await act(async () => useStore.setState({ user: { id: 'second' } }))
  expect(host.querySelector('aside')).toBeNull()
  expect(host.textContent).not.toContain(item.text)
  expect(api.mock.calls.every(([, opts]) => !opts.method)).toBe(true)
})

it('ignores a confirmation response that arrives after switching accounts', async () => {
  const first = observation('injury', 'pending', ['2026-11-01'])
  const other = observation('lifestyle')
  const slow = Promise.withResolvers()
  api.mockResolvedValueOnce(archive([first])).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(archive([other]))
  await open()
  await click('Confirm')
  await act(async () => useStore.setState({ user: { id: 'second' } }))
  await act(async () => slow.resolve({ items: [{ ...first, status: 'confirmed' }] }))
  expect(host.querySelector('li p').textContent).toBe(other.text)
  expect(api).toHaveBeenCalledTimes(3)
})

it('removes an item that was deleted by another client while editing', async () => {
  const item = observation('other')
  api.mockResolvedValueOnce(archive([item])).mockRejectedValueOnce({ status: 404, data: { code: 'not_found' } }).mockResolvedValueOnce(archive())
  await open()
  await click('Edit')
  await input(host.querySelector('textarea'), 'New text')
  await click('Save')
  expect(host.querySelector('li')).toBeNull()
  expect(host.querySelector('textarea').value).toBe('New text')
  expect(button('Save').disabled).toBe(true)
  expect(host.textContent).toContain('You can still copy your draft.')
  expect(host.textContent).toContain('No training memories yet.')
})

it.each([true, false])('recognizes only its own create key while leaving the draft accessible (saved: %s)', async saved => {
  const check = Promise.withResolvers()
  const old = observation('other')
  api.mockResolvedValueOnce(archive([old])).mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(check.promise)
  await open()
  await click('Add')
  await input(host.querySelector('textarea'), old.text)
  await click('Save')
  expect(host.querySelector('form fieldset').disabled).toBe(false)
  const { requestId } = JSON.parse(api.mock.calls[1][1].body)
  const other = { ...old, id: 'unrelated-new-id', requestId: 'c'.repeat(32) }
  await act(async () => check.resolve(archive(saved ? [old, { ...old, requestId, id: 'new-server-id' }] : [old, other])))
  if (saved) {
    expect(host.querySelector('textarea')).toBeNull()
    expect(host.querySelectorAll('li')).toHaveLength(2)
  } else {
    expect(host.querySelector('textarea').value).toBe(old.text)
    expect(host.querySelector('form fieldset').disabled).toBe(false)
    expect(host.querySelector('form [role=alert]')).toBeTruthy()
  }
  expect(api.mock.calls.filter(([, opts]) => opts.method === 'POST')).toHaveLength(1)
})

it('keeps the draft after a foreground deletion or update and lets the user copy it and exit', async () => {
  const item = observation('other')
  api.mockResolvedValueOnce(archive([item])).mockResolvedValueOnce(archive([{ ...item, text: 'Remote edit', updatedAt: 2 }])).mockResolvedValueOnce(archive())
  await open()
  await click('Edit')
  await input(host.querySelector('textarea'), 'Keep this draft')
  await foreground()
  expect(button('Save').disabled).toBe(true)
  expect(host.textContent).toContain('Remote edit')
  expect(host.querySelector('textarea').value).toBe('Keep this draft')
  await foreground()
  expect(host.textContent).toContain('You can still copy your draft.')
  expect(host.querySelector('textarea').value).toBe('Keep this draft')
  await click('Cancel')
  expect(host.querySelector('textarea')).toBeNull()
})

it('reuses the same create key and allows cancelling after both write and reconciliation fail', async () => {
  api.mockResolvedValueOnce(archive()).mockRejectedValue(new Error('offline'))
  await open()
  await click('Add')
  await input(host.querySelector('textarea'), 'Keep this draft')
  await click('Save')
  expect(host.querySelector('textarea').matches(':disabled')).toBe(false)
  expect(button('Cancel').matches(':disabled')).toBe(false)
  await click('Save')
  const writes = api.mock.calls.filter(([, opts]) => opts.method === 'POST')
  expect(writes).toHaveLength(2)
  expect(JSON.parse(writes[0][1].body).requestId).toMatch(/^[a-f0-9]{32}$/)
  expect(writes[0]).toEqual(writes[1])
  await click('Cancel')
  expect(host.querySelector('textarea')).toBeNull()
})

it('drops the archive and the draft when a write discovers an expired session', async () => {
  api.mockResolvedValueOnce(archive([observation('other')])).mockRejectedValueOnce({ status: 401 })
  await open()
  await click('Edit')
  await input(host.querySelector('textarea'), 'Private draft')
  await click('Save')
  expect(host.textContent).toContain('Sign in')
  expect(host.querySelector('textarea, li')).toBeNull()
  expect(api).toHaveBeenCalledTimes(2)
})

it('shows all six categories in Chinese and places pending observations before confirmed ones', async () => {
  await setLang('zh')
  const items = categories.map(category => observation(category))
  const pending = observation('other', 'pending', ['2026-10-12', '2026-10-19'])
  api.mockResolvedValue(archive([...items, pending]))
  await open()

  expect(api.mock.calls.map(([path]) => path)).toEqual(['/api/coach/memory'])
  const select = host.querySelector('select')
  expect([...select.options].map(option => option.value)).toEqual(['all', ...categories])
  const labels = ['伤病与不适', '动作偏好', '进步方式', '平台期', '生活节奏', '其他']
  expect([...select.options].slice(1).map(option => option.textContent)).toEqual(labels)
  const text = host.textContent
  expect([...host.querySelectorAll('h2')].map(heading => heading.textContent)).toEqual(['待确认', '已确认'])
  const confirmed = host.querySelectorAll('section')[1]
  expect([...confirmed.querySelectorAll('h3')].map(heading => heading.textContent)).toEqual(labels)
  expect(select.closest('label')?.textContent).toContain('类别')
  const pendingIndex = text.indexOf(pending.text)
  expect(pendingIndex).toBeGreaterThan(-1)
  for (const item of items) expect(text.indexOf(item.text)).toBeGreaterThan(pendingIndex)
  expect([...host.querySelectorAll('time')].map(time => time.dateTime)).toEqual(pending.evidence)

  for (const category of categories) {
    await choose(category)
    for (const item of [...items, pending]) {
      expect(host.textContent.includes(item.text)).toBe(item.category === category)
    }
  }
  expect(api).toHaveBeenCalledTimes(1)
})

it('distinguishes an empty category from an empty archive and can return to the Coach', async () => {
  api.mockResolvedValue(archive([observation('plateau')]))
  await open()
  await choose('preference')
  expect(host.textContent).toContain('No memories in this category.')
  expect(host.textContent).not.toContain('No training memories yet.')
  await choose('all')
  expect(host.textContent).toContain(observation('plateau').text)
  await act(async () => host.querySelector('[aria-label="Back"]').click())
  expect(host.textContent).toBe('Coach conversation')
})

it('exposes loading, failure and retry before showing a genuinely empty archive', async () => {
  const first = Promise.withResolvers()
  api.mockReturnValueOnce(first.promise).mockResolvedValueOnce(archive())
  await open()
  expect(host.querySelector('[role=status]')).toBeTruthy()
  expect(host.textContent).not.toContain('No training memories yet.')
  await act(async () => first.reject(new Error('network unavailable')))
  expect(host.textContent).toContain('Could not load training memory.')
  const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')
  await act(async () => retry.click())
  expect(api).toHaveBeenCalledTimes(2)
  expect(host.textContent).toContain('No training memories yet.')
  expect(host.textContent).not.toContain('Could not load training memory.')
})

it.each([
  ['missing list', {}],
  ['malformed dates', archive([{ ...observation('injury'), evidence: '2026-11-18' }])],
])('an unreadable response (%s) shows an error and can be retried', async (_name, broken) => {
  api.mockResolvedValueOnce(broken).mockResolvedValueOnce(archive([observation('other')]))
  await open()
  expect(host.querySelector('[role=alert]')?.textContent).toBe('Could not load training memory.')
  const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')
  await act(async () => retry.click())
  expect(host.textContent).toContain(observation('other').text)
})

it.each([
  ['account', { user: { id: 'second' } }],
  ['paired server with the same account ID', { sync: { server: 'https://two.example' } }],
])('ignores a late response from the previous %s', async (_name, change) => {
  const first = Promise.withResolvers()
  const mine = observation('lifestyle')
  const old = observation('injury')
  api.mockReturnValueOnce(first.promise).mockResolvedValueOnce(archive([mine]))
  await open()
  await act(async () => useStore.setState(change))
  expect(host.textContent).toContain(mine.text)
  await act(async () => first.resolve(archive([old])))
  expect(host.textContent).not.toContain(old.text)
  expect(host.textContent).toContain(mine.text)
})

it('removes the displayed archive immediately when the account changes', async () => {
  const next = Promise.withResolvers()
  const old = observation('injury')
  api.mockResolvedValueOnce(archive([old])).mockReturnValueOnce(next.promise)
  await open()
  expect(host.textContent).toContain(old.text)
  await act(async () => useStore.setState({ user: { id: 'second' } }))
  expect(host.textContent).not.toContain(old.text)
  await act(async () => next.resolve(archive()))
  expect(host.textContent).toContain('No training memories yet.')
})

it('waits for the session, then reads the owner’s archive without sending data to an AI provider', async () => {
  useStore.setState({ ready: false, S: { coach: {} } })
  api.mockResolvedValue(archive())
  await open()
  expect(api).not.toHaveBeenCalled()
  await act(async () => useStore.setState({ ready: true }))
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/api/coach/memory'])
  expect(host.textContent).toContain('No training memories yet.')
})

it.each([
  ['guest', { user: null }, 'Home screen'],
  ['server without the memory feature', { config: { coach: { enabled: true } } }, 'Coach conversation'],
])('a direct link from a %s does not request an archive', async (_name, session, destination) => {
  useStore.setState(session)
  await open()
  expect(api).not.toHaveBeenCalled()
  expect(host.textContent).toBe(destination)
})
