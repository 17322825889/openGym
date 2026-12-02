import { CONTRACT } from './payload.js';
import { memoryTextError, validDate } from './memory-fields.js';

// A review has a window. A debrief has one session and its previous sessions.
// Only their workout dates may be cited, even if a note mentions another day.
export function validateDistill(answer, payload) {
  if (answer?.coach_contract !== CONTRACT || !Array.isArray(answer.memories) || answer.memories.length > 3) {
    return { errors: ['expected coach_contract 1 and an array of at most three memories'] };
  }
  const data = payload.trainingData || {};
  let workouts;
  if (payload.source === 'review') workouts = data.window?.workouts;
  else if (payload.source === 'debrief') workouts = [data.session, ...(Array.isArray(data.previous) ? data.previous : [])];
  else return { errors: ['distill requires a review or debrief source'] };
  const dates = new Set();
  for (const workout of Array.isArray(workouts) ? workouts : []) {
    const date = workout?.d;
    if (validDate(date)) dates.add(date);
  }
  const memories = [];
  for (const item of answer.memories) {
    const text = typeof item?.text === 'string' ? item.text.trim() : '';
    const error = memoryTextError(item?.category, text);
    if (error) return { errors: [error] };
    const evidence = item.evidence;
    if (!Array.isArray(evidence) || !evidence.length || evidence.length > 10 ||
        evidence.some(d => !dates.has(d))) {
      return { errors: ['evidence must contain 1 to 10 dates from the supplied workouts'] };
    }
    // IDs, timestamps, source and confirmation state are owned by the server.
    memories.push({ category: item.category, text, evidence: [...new Set(evidence)].sort() });
  }
  return { memories };
}
