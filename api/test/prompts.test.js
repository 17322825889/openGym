/* The generated prompt module is what both runtimes read; the .md files are what people edit.
 * If they disagree, a prompt change silently never reaches the model. The generator's --check
 * makes the same assertion in CI; this one fails faster, inside the unit suite. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../coach/core/payload.js';
import { sampleState } from './helpers.mjs';

const { PROMPTS } = await import('../coach/core/prompts.js');
const { buildPrompt, buildPromptParts } = await import('../coach/core/prompt.js');

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'coach', 'prompts');

test('core/prompts.js matches api/coach/prompts/*.md byte for byte', () => {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort();
  assert.deepEqual(Object.keys(PROMPTS).sort(), files.map(f => f.replace(/\.md$/, '')));
  for (const f of files) {
    assert.equal(PROMPTS[f.replace(/\.md$/, '')], fs.readFileSync(path.join(dir, f), 'utf8'), `${f} is stale — run node scripts/build-coach-assets.mjs`);
  }
});

test('buildPrompt picks the task by kind and refine, and only adds the repair block when asked', () => {
  const payload = { coach_contract: 1, plan: { routines: [], week: {} } };
  const review = buildPrompt('review', payload, null);
  assert.ok(review.startsWith(PROMPTS.common));
  assert.ok(review.includes(PROMPTS.review));
  assert.ok(!review.includes(PROMPTS.repair.slice(0, 40)));

  const debrief = buildPrompt('debrief', payload, null);
  assert.ok(debrief.includes(PROMPTS.debrief) && !debrief.includes(PROMPTS.review) && !debrief.includes(PROMPTS.create));

  const create = buildPrompt('create', payload, null);
  assert.ok(create.includes(PROMPTS.create) && !create.includes(PROMPTS.refine));
  const refine = buildPrompt('create', { ...payload, refine: { text: 'x' } }, null);
  // A revision answers in the plan's format, so it carries create.md's rules and Output section
  // ahead of its own (#471); a create never sees the refine task.
  assert.ok(refine.includes(PROMPTS.refine) && refine.includes(PROMPTS.create));
  assert.ok(refine.indexOf(PROMPTS.create) < refine.indexOf(PROMPTS.refine));

  const repaired = buildPrompt('review', payload, { previous: '{"bad": true}', errors: ['first', 'second'] });
  assert.ok(repaired.includes('{"bad": true}'));
  assert.ok(repaired.includes('- first\n- second'));
  assert.ok(!repaired.includes('{{PREVIOUS}}') && !repaired.includes('{{ERRORS}}'));
});

// The card for each task displays different JSON fields. Check the citation guidance
// itself: the same field names also appear in the example output lower in each prompt.
const citationFields = {
  create: ['summary', 'why'],
  review: ['why', 'nochange', 'reading'],
  debrief: ['summary', 'nextTime'],
  ask: ['answer'],
  adapt: ['why', 'nochange', 'reading']
};

for (const [kind, fields] of Object.entries(citationFields)) {
  test(kind + ' routes memory citations into fields shown to the lifter', () => {
    const state = sampleState();
    const payload = build(state, { handle: 'test', kind, workoutId: 'w1',
      today: state.workouts[0], focus: { entry: 0, reason: 'tired' } });
    const { system, task } = buildPromptParts(kind, payload);
    assert.equal(task, kind);
    assert.ok(system.includes(PROMPTS[kind]));
    const guidance = PROMPTS[kind].split(/\r?\n/).filter(line => line.includes('longTermMemory')).join('\n');
    for (const field of fields) assert.match(guidance, new RegExp('\\b' + field + '\\b'), kind + ': ' + field);
  });
}

test('the shared rules cover attribution, missing evidence and injury memories', () => {
  const reading = PROMPTS.common.split('## Reading their data')[1] || '';
  // Scope each check to the memory guidance. General rules elsewhere already talk about
  // dates, pain and evidence even when the long-term memory instructions are removed.
  const guidance = reading.split(/\n(?=- )/).filter(bullet => bullet.includes('longTermMemory')).join('\n');
  assert.match(guidance, /confirm/i);
  assert.match(guidance, /\bevidence\b/i);
  assert.match(guidance, /own dates|that entry|same entry/i);
  assert.match(guidance, /training records|workout records/i);
  assert.match(guidance, /undated|without (?:a )?date|no date/i);
  assert.match(guidance, /absent|missing|omit/i);
  assert.match(guidance, /rule 3|instruction/i);
  assert.match(guidance, /\binjury\b/i);
  assert.match(guidance, /pain/i);
});

test('dated, undated and absent memories reach the same citation rules with different evidence', () => {
  const state = sampleState();
  const opts = { handle: 'test', kind: 'ask', note: 'How should I pick my sessions?' };
  const preference = { category: 'preference', text: 'Prefers a short session before work.' };
  const date = '2024-02-29';
  const dated = { ...preference, evidence: [date], status: 'confirmed', source: 'review' };
  const undated = { ...preference, evidence: [], status: 'confirmed', source: 'manual' };
  const baseline = buildPromptParts(opts.kind, build(state, opts));
  for (const [memories, expected] of [
    [[dated], [{ ...preference, evidence: [date] }]],
    [[undated], [{ ...preference, evidence: [] }]],
    [[{ ...dated, status: 'pending' }], undefined]
  ]) {
    const payload = build(state, { ...opts, memories });
    const parts = buildPromptParts(opts.kind, payload);
    assert.equal(parts.system, baseline.system);
    assert.ok(!parts.system.includes(preference.text) && !parts.system.includes(date));
    const transmitted = JSON.parse(parts.user.match(/```json\n([^\n]+)/)[1]);
    assert.deepEqual(transmitted.longTermMemory, expected);
  }
});

test('a plan revision and its repair both receive current memory alongside the earlier proposal', () => {
  const state = sampleState();
  const memory = { category: 'preference', text: 'Prefers to start with rows.', evidence: ['2024-02-29'] };
  const previous = { name: 'A', summary: 'Previously preferred to start with curls.',
    routines: state.routines, week: state.week };
  const payload = build(state, { handle: 'test', kind: 'create', previous, refine: 'Move rows earlier.',
    memories: [{ ...memory, source: 'review', status: 'confirmed' }] });
  const original = buildPromptParts('create', payload);
  const retry = buildPromptParts('create', payload, { previous: '{"summary":"old rationale"}', errors: ['week is missing'] });
  assert.equal(original.task, 'refine');
  assert.ok(original.system.includes(PROMPTS.create) && original.system.includes(PROMPTS.refine));
  assert.match(PROMPTS.refine, /longTermMemory/);
  assert.equal(retry.system, original.system);
  assert.ok(retry.user.startsWith(original.user));
  const transmitted = JSON.parse(original.user.match(/```json\n([^\n]+)/)[1]);
  assert.deepEqual(transmitted.longTermMemory, [memory]);
  assert.equal(transmitted.refine.previous.summary, previous.summary);
});
