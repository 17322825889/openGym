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
async function open(entries = ['/coach/memory']) {
  await act(async () => root.render(
    <MemoryRouter initialEntries={entries}>
      <Routes>
        <Route path="/coach/memory" element={<CoachMemory />} />
        <Route path="/coach" element={<Conversation />} />
        <Route path="/home" element={<p>Home screen</p>} />
      </Routes>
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
