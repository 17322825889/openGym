import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { setImmediate as turn } from 'node:timers/promises';
import { boundPort, tempData, writeState, sampleState } from './helpers.mjs';

const dir = tempData();
const cfg = await import('../coach/config.js');
const jobs = await import('../coach/jobs.js');
const store = await import('../coach/memory-store.js');
const { coachRoutes } = await import('../coach/routes.js');
const { adapterFor } = await import('../coach/adapters/index.js');
const routes = coachRoutes({
  readSession: req => req.user ? { id: req.user } : null,
  readBody: async req => req.body,
  json: (res, status, body) => Object.assign(res, { status, body })
});
const base = '/api/coach/memory';
const entry = { category: 'preference', text: 'Likes cable rows.', evidence: ['2026-11-06'] };
const docPath = uid => path.join(dir, 'coach', uid + '-memory.json');
cfg.save({ enabled: true, provider: 'compatible', providerOptions: { compatible: { baseUrl: 'http://localhost:1234' } } });
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

async function api(user, method, path, body) {
  const res = {};
  await routes[method + ' ' + path.split('?')[0]]({ user, url: path, body }, res);
  return res;
}

test('authenticated CRUD, filters and counts round trip to a separate file', async () => {
  const uid = 'alice';
  for (const [method, suffix] of [['GET',''], ['POST',''], ['POST','/update'], ['POST','/confirm'], ['POST','/delete']]) {
    assert.equal((await api(null, method, base + suffix)).status, 401);
  }
  assert.deepEqual((await api(uid, 'GET', base)).body, { items: [], counts: { total: 0, pending: 0, confirmed: 0 } });
  const made = await api(uid, 'POST', base, { ...entry, uid: 'bob', status: 'pending', createdAt: 1, id: 'fake' });
  assert.equal(made.status, 201);
  const { id, source, status, createdAt } = made.body.item;
  assert.match(id, /^mem_[a-f0-9]{12}$/);
  assert.equal(source, 'manual');
  assert.equal(status, 'confirmed');
  assert.ok(createdAt > 1);
  assert.equal((await api('bob', 'POST', base + '/delete', { id })).status, 404);
  assert.deepEqual((await api('bob', 'GET', base)).body.items, []);
  assert.equal((await api(uid, 'GET', base + '?status=pending')).body.counts.total, 1);
  assert.equal((await api(uid, 'GET', base + '?status=nope')).status, 400);
  const updated = await api(uid, 'POST', base + '/update', { id, text: 'Likes rows and pull-ups.', evidence: [], status: 'pending' });
  assert.equal(updated.body.item.status, 'confirmed');
  assert.equal(updated.body.item.createdAt, createdAt);
  assert.deepEqual(JSON.parse(fs.readFileSync(docPath(uid))).items, [updated.body.item]);
  assert.equal(fs.existsSync(path.join(dir, 'state-' + uid + '.json')), false);
  assert.deepEqual((await api(uid, 'POST', base + '/delete', { id })).body,
    { ok: true, deletedId: id, counts: { total: 0, pending: 0, confirmed: 0 } });
  assert.equal((await api(uid, 'POST', base + '/delete', { id })).body.code, 'not_found');
  cfg.save({ enabled: false });
  try { assert.equal((await api(uid, 'GET', base)).status, 503); }
  finally { cfg.save({ enabled: true }); }
});

test('invalid inputs and private details are rejected before writing', async () => {
  const user = 'bad-input';
  for (const body of [null, [], {}, { ...entry, category: 'unknown' }, { ...entry, text: ' ' },
    { ...entry, text: 'x'.repeat(201) }, { ...entry, evidence: ['2026-02-30'] },
    { ...entry, evidence: null }, { ...entry, evidence: Array(11).fill('2026-01-01') },
    { ...entry, text: '训练者的学号为 SAMPLE-95' }, { ...entry, text: 'I was diagnosed with a condition.' },
    { ...entry, text: 'Reach me at user@example.invalid' }]) {
    const result = await api(user, 'POST', base, body);
    assert.equal(result.status, 400);
    assert.equal(result.body.code, 'invalid');
  }
  assert.equal(fs.existsSync(docPath(user)), false);
  for (const body of [{}, { ids: [] }, { id: 'bad' }, { id: 'x', ids: ['y'] }]) {
    assert.equal((await api(user, 'POST', base + '/confirm', body)).status, 400);
  }
  assert.equal((await api(user, 'POST', base + '/update', { id: 'x', status: 'confirmed' })).status, 400);
});

test('registered memory routes work over HTTP with a real session and survive client sync', async t => {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', ORIGIN: 'http://localhost:8080', RP_ID: 'localhost', PASSWORD_LOGIN: '1', INVITE_ONLY: '' }
  });
  const ended = once(child, 'exit');
  t.after(async () => { child.kill(); await ended; });
  const port = await boundPort(child);
  let cookie = '';
  async function request(method, route, body) {
    return fetch('http://127.0.0.1:' + port + route, {
      method, headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  }
  assert.equal((await request('GET', base)).status, 401);
  const registered = await request('POST', '/api/register/password', { name: 'Memory Tester', password: randomBytes(20).toString('hex') });
  assert.equal(registered.status, 200);
  cookie = registered.headers.getSetCookie()[0].split(';')[0];
  const added = await request('POST', base, entry);
  assert.equal(added.status, 201);
  const { item } = await added.json();
  assert.equal((await request('PUT', '/api/data', { state: sampleState() })).status, 200);
  assert.deepEqual((await (await request('GET', base + '?status=confirmed')).json()).items, [item]);
  assert.equal((await request('POST', base + '/update', { id: item.id, text: 'Prefers ring rows.' })).status, 200);
  assert.equal((await request('POST', base + '/confirm', { id: item.id })).status, 200);
  assert.equal((await request('POST', base + '/delete', { id: item.id })).status, 200);
  assert.deepEqual((await (await request('GET', base)).json()).items, []);
});

test('confirmation is atomic and repeatable; edits do not confirm AI candidates', async () => {
  const uid = 'batch';
  store.storeCandidates(uid, 'debrief', [entry, { ...entry, text: 'Prefers neutral grips.' }], []);
  const { items } = (await api(uid, 'GET', base + '?status=pending')).body;
  const ids = items.map(i => i.id);
  assert.equal(ids.length, 2);
  const bad = await api(uid, 'POST', base + '/confirm', { ids: [ids[0], 'mem_00000000abcd'] });
  assert.equal(bad.status, 404);
  assert.equal(store.listMemory(uid).counts.confirmed, 0);
  const edit = await api(uid, 'POST', base + '/update', { id: ids[0], text: 'Likes light rows.', status: 'confirmed' });
  assert.equal(edit.body.item.status, 'pending');
  const first = await api(uid, 'POST', base + '/confirm', { ids: [...ids, ids[0]] });
  assert.deepEqual(first.body.counts, { total: 2, pending: 0, confirmed: 2 });
  assert.equal(first.body.confirmed, 2);
  assert.equal((await api(uid, 'POST', base + '/confirm', { id: ids[0] })).body.confirmed, 0);
  assert.equal((await api(uid, 'GET', base + '?status=confirmed')).body.items.length, 2);
});

test('merge evidence without overwriting decisions, edited text or deleted records', () => {
  const uid = 'merge';
  const { item } = store.addMemory(uid, entry);
  const before = store.listMemory(uid).items;
  const equivalent = { ...entry, text: 'The lifter reports that likes cable rows.', evidence: ['2026-11-13'] };
  store.storeCandidates(uid, 'review', [equivalent, equivalent], before);
  const merged = store.listMemory(uid).items;
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].evidence, ['2026-11-06', '2026-11-13']);
  assert.equal(merged[0].id, item.id);
  assert.equal(merged[0].status, 'confirmed');
  store.updateMemory(uid, { id: item.id, evidence: [] });
  store.storeCandidates(uid, 'review', [entry], merged);
  assert.deepEqual(store.listMemory(uid).items[0].evidence, []);
  store.updateMemory(uid, { id: item.id, text: 'No longer likes cable rows.' });
  store.storeCandidates(uid, 'review', [equivalent], before);
  assert.equal(store.listMemory(uid).items.length, 1);
  store.deleteMemory(uid, { id: item.id });
  store.storeCandidates(uid, 'debrief', [entry], before);
  assert.equal(store.listMemory(uid).items.length, 0);
});

test('overlapping wording merges, while new conditions remain pending', () => {
  const uid = 'conditions';
  store.addMemory(uid, { ...entry, text: '用户偏好哑铃划船。' });
  store.storeCandidates(uid, 'review', [
    { ...entry, text: '更喜欢哑铃划船', evidence: ['2026-11-13'] },
    { ...entry, text: '大重量时不喜欢哑铃划船。' }
  ], store.listMemory(uid).items);
  const { items, counts } = store.listMemory(uid);
  assert.deepEqual(counts, { total: 2, pending: 1, confirmed: 1 });
  assert.deepEqual(items[0].evidence, ['2026-11-06', '2026-11-13']);
  assert.equal(items[1].status, 'pending');
});

test('empty AI output does not create an archive and a damaged archive is never overwritten', () => {
  const uid = 'empty';
  store.storeCandidates(uid, 'review', [], []);
  assert.equal(fs.existsSync(docPath(uid)), false);
  fs.writeFileSync(docPath(uid), '{truncated');
  assert.throws(() => store.addMemory(uid, entry), SyntaxError);
  assert.equal(fs.readFileSync(docPath(uid), 'utf8'), '{truncated');
});

test('eviction prefers the oldest pending item and preserves monthly summaries', () => {
  const uid = 'limits';
  const kept = store.addMemory(uid, entry).item;
  const doc = JSON.parse(fs.readFileSync(docPath(uid)));
  doc.monthlySummaries = [{ month: '2025-12', sessions: 4 }];
  doc.items.push(...Array.from({ length: 99 }, (_, i) => ({ ...kept, id: 'mem_' + (i + 1).toString(16).padStart(12, '0'), status: 'pending', createdAt: i + 1 })));
  fs.writeFileSync(docPath(uid), JSON.stringify(doc));
  store.addMemory(uid, { ...entry, text: 'One more.' });
  const after = JSON.parse(fs.readFileSync(docPath(uid)));
  assert.equal(after.items.length, 100);
  assert.ok(after.items.some(i => i.id === kept.id));
  assert.ok(!after.items.some(i => i.id === doc.items[1].id));
  assert.deepEqual(after.monthlySummaries, doc.monthlySummaries);
  jobs.removeUser(uid);
  assert.equal(fs.existsSync(docPath(uid)), false);
});

function provider(t, respond) {
  const seen = [];
  t.mock.method(adapterFor('compatible'), 'invoke', async ({ prompt, signal }) => {
    const input = JSON.parse(/## Payload\n\n```json\n([^\n]+)\n```/.exec(prompt)[1]);
    seen.push(input);
    const answer = await respond(input, signal);
    return { code: 0, text: JSON.stringify(answer), stderr: '' };
  });
  return seen;
}
function setup(uid) {
  const state = sampleState();
  writeState(dir, uid, state);
  return state.workouts[0].d;
}
async function until(condition) {
  const limit = Date.now() + 5000;
  while (!condition() && Date.now() < limit) await turn();
  assert.ok(condition(), 'expected state reached');
}

for (const [kind, outcome] of [['review','nochange'], ['review','ready'], ['debrief','ready']]) {
  test(kind + ' ' + outcome + ' delivers first, then distills once without charging twice', async t => {
    const uid = kind + '-' + outcome;
    const date = setup(uid);
    store.addMemory(uid, { category: 'other', text: 'Logs per-hand load.' });
    const gate = Promise.withResolvers();
    const seen = provider(t, async input => {
      if (input.task === 'distill') return gate.promise;
      if (kind === 'debrief') return { coach_contract: 1, summary: 'Good session.', score: 8, highlights: ['Solid rows.'] };
      if (outcome === 'nochange') return { coach_contract: 1, nochange: true, reading: 'Steady.' };
      return { coach_contract: 1, summary: 'Ease off.', evidence: { from: date, to: date, sessions: 1 },
        changes: [{ id: 'c1', type: 'sets', target: { routineId: 'r1', exId: '0001' }, before: 3, after: 2, why: 'Stalled.' }] };
    });
    const result = await api(uid, 'POST', '/api/coach/' + kind, { workoutId: 'w1' });
    assert.equal(result.status, 202);
    await until(() => seen.length === 2);
    assert.equal(jobs.status(uid).job, null);
    assert.equal(jobs.status(uid).last.outcome, outcome);
    assert.equal(jobs.capState(uid).used, 1);
    const input = seen[1];
    assert.equal(input.source, kind);
    assert.deepEqual(Object.keys(input.meta).sort(), ['lang','today','unit']);
    assert.deepEqual(input.existingMemories, [{ category: 'other', text: 'Logs per-hand load.', status: 'confirmed' }]);
    if (kind === 'review') assert.equal(input.trainingData.window.workouts[0].d, date);
    else assert.equal(input.trainingData.session.d, date);
    assert.ok(!('plan' in input) && !('library' in input));
    assert.equal(store.listMemory(uid).counts.pending, 0);
    gate.resolve({ coach_contract: 1, memories: [{ ...entry, evidence: [date], status: 'confirmed' }] });
    await until(() => store.listMemory(uid).counts.pending === 1);
    const [saved] = store.listMemory(uid, 'pending').items;
    assert.equal(saved.source, kind);
    assert.equal(saved.status, 'pending');
    assert.equal(jobs.readUser(uid).history.length, 1);
    assert.equal(seen.length, 2);
    assert.equal((await api(uid, 'POST', base + '/confirm', { id: saved.id })).body.confirmed, 1);
  });
}

test('distill failure leaves the original review available', async t => {
  const uid = 'failed-distill';
  setup(uid);
  const warning = t.mock.method(console, 'warn', () => {});
  const seen = provider(t, async input => {
    if (input.task === 'distill') throw new Error('provider unavailable');
    return { coach_contract: 1, nochange: true, reading: 'Steady.' };
  });
  jobs.enqueue(uid, { kind: 'review' });
  await until(() => warning.mock.callCount() > 0);
  assert.equal(seen.length, 2);
  assert.equal(jobs.status(uid).last.outcome, 'nochange');
  assert.equal(jobs.capState(uid).used, 1);
  assert.deepEqual(store.listMemory(uid).items, []);
});

test('failed reviews and successful chat answers never trigger distillation', async t => {
  const uid = 'no-trigger';
  setup(uid);
  const seen = provider(t, async input => input.task === 'ask'
    ? { coach_contract: 1, answer: 'It means one more rep.' } : { coach_contract: 1, invalid: true });
  jobs.enqueue(uid, { kind: 'review' });
  await until(() => jobs.status(uid).last?.outcome === 'failed');
  jobs.enqueue(uid, { kind: 'ask', note: 'What is one rep?' });
  await until(() => jobs.status(uid).last?.kind === 'ask');
  assert.equal(jobs.status(uid).last.outcome, 'ready');
  assert.ok(seen.every(input => input.task !== 'distill'));
  assert.deepEqual(store.listMemory(uid).items, []);
});

test('forget cancels in-flight distillation, even if the adapter returns after deletion', async t => {
  const uid = 'forgotten';
  const date = setup(uid);
  const gate = Promise.withResolvers();
  let signal;
  provider(t, async (input, s) => {
    if (input.task === 'distill') { signal = s; return gate.promise; }
    return { coach_contract: 1, nochange: true, reading: 'Stable.' };
  });
  jobs.enqueue(uid, { kind: 'review' });
  await until(() => signal);
  jobs.clearUser(uid);
  assert.ok(signal.aborted);
  gate.resolve({ coach_contract: 1, memories: [{ ...entry, evidence: [date] }] });
  await turn();
  assert.equal(fs.existsSync(docPath(uid)), false);
  assert.deepEqual(jobs.readUser(uid).history, []);
});
