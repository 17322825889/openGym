// Resolve a reference against the exact payload of this call. Archive order can change
// between requests, so neither a numeric reference nor a model-authored date is persisted.
import { hasUnverifiedMemoryClaim } from './memory-attribution.js';

const marker = /\{\{memory:([1-9]\d*)\}\}/g;
const markerStart = /\{\{\s*memory\b|\{\s*memory\s*:/i;
const isoDate = /\d{4}-\d{2}-\d{2}/g;
const report = /\b(?:you (?:previously |once )?(?:told me|reported|mentioned|wrote|noted|recorded|logged)|your (?:personal |manual )?(?:note|record|log) (?:from|dated|says|shows)|supporting (?:workout |training )?date)\b|(?:你|您)(?:曾|之前|在)?[^，。！？\n]{0,18}(?:提到|反[馈饋]|[记記][录錄]了|[写寫]下|[说說][过過])|(?:手[动動][记記][录錄]|[证證][据據]日期)/iu;
const proseFields = new Set(['answer', 'summary', 'basedOn', 'why', 'reading', 'nextTime', 'watch', 'highlights', 'notes']);

const labels = {
  en: 'Your record', zh: '你的记录', 'zh-TW': '你的紀錄', de: 'Dein Eintrag', es: 'Tu registro',
  fr: 'Votre note', it: 'La tua nota', pt: 'O teu registo', 'pt-BR': 'Seu registro', pl: 'Twój zapis',
  cs: 'Tvůj záznam', lt: 'Tavo įrašas', tr: 'Kaydın', ru: 'Ваша запись', uk: 'Ваш запис',
  ko: '내 기록', hi: 'आपका रिकॉर्ड', bn: 'আপনার রেকর্ড', th: 'บันทึกของคุณ', hu: 'Feljegyzésed',
  sv: 'Din anteckning', ar: 'سجلك', id: 'Catatan Anda', vi: 'Ghi chép của bạn', fa: 'یادداشت شما', da: 'Din note'
};

const renderedLabels = Object.values(labels).map(label => '〔' + label.toLowerCase() + ':');

// A provider may spell an ISO evidence date in the lifter's local notation.
function normalizeDates(text) {
  return text.normalize('NFKC').replace(/(\d{4})\s*[-./年년]\s*(\d{1,2})\s*[-./月월]\s*(\d{1,2})(?:\s*[日일])?(?!\d)/gu,
    (_, y, m, d) => y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'));
}

// Match the visible field limits in validate.js and the ask -> routine/review projections.
// A too-long citation goes to repair instead of silently clipping its evidence dates.
function fieldLimit(field, kind, data, object) {
  if (field === 'answer') {
    const usedAsWhy = Array.isArray(data.actions) && data.actions.some(a =>
      ['target', 'swap', 'schedule'].includes(a?.type) && !(typeof a.why === 'string' && a.why.trim()));
    return usedAsWhy ? 1500 : 2000;
  }
  if (field === 'summary' || field === 'reading') return kind === 'adapt' ? 600 : kind === 'debrief' ? 2000 : 4000;
  if (field === 'why') return kind === 'adapt' ? 400 : kind === 'ask' && object.type === 'routine' ? 600 : 1500;
  return ['nextTime', 'watch', 'highlights'].includes(field) ? 1000 : 1500;
}

// Only ordinary evidence in the current input can independently support a date next to
// a memory-based recommendation. Earlier Coach prose can itself contain a stale citation.
function independentDates(payload) {
  const { longTermMemory, conversation, refine, ...current } = payload;
  return new Set(normalizeDates(JSON.stringify({ ...current, request: refine?.text })).match(isoDate) || []);
}

// Edits only the parsed provider response (or the copied revised plan), never the payload.
// Return the first fault, as the pipeline already supplies a single corrective round.
export function resolveMemoryCitations(data, payload, kind) {
  if (!data || typeof data !== 'object') return null;
  const entries = payload.longTermMemory || [];
  const lang = payload.meta?.lang || 'en';
  const baseLang = lang.split('-')[0];
  const label = Object.hasOwn(labels, lang) ? labels[lang] : Object.hasOwn(labels, baseLang) ? labels[baseLang] : labels.en;
  const pending = [{ object: data, field: '' }];
  let independent;
  while (pending.length) {
    const { object, field } = pending.pop();
    for (const [key, value] of Object.entries(object)) {
      const name = Array.isArray(object) ? field : key;
      if (value && typeof value === 'object') {
        pending.push({ object: value, field: name });
        continue;
      }
      if (typeof value !== 'string') continue;
      if (!proseFields.has(name)) {
        if (markerStart.test(value)) return 'Use a memory reference only in a displayed rationale or answer.';
        continue;
      }
      const plain = value.replace(marker, '');
      if (markerStart.test(plain)) return 'Use an exact {{memory:N}} marker with a positive, 1-based entry number.';
      const normalized = normalizeDates(plain);
      if (hasUnverifiedMemoryClaim(normalized) ||
          (normalized.includes('〔') && renderedLabels.some(prefix => normalized.toLowerCase().includes(prefix)))) {
        return 'Replace the hand-written memory attribution with {{memory:N}} for a current entry, or remove the claim if none applies.';
      }
      const marked = plain !== value;
      const dates = normalized.match(isoDate);
      if (dates && (marked || entries.length || report.test(normalized))) {
        independent ??= independentDates(payload);
        const sentences = normalizeDates(value).split(/[.!?。！？\n]/u);
        const citedDate = sentences.some(s => report.test(s) && s.match(isoDate)?.some(date => !independent.has(date)));
        // A separately proposed future session need not already be in the workout log.
        const ungrounded = dates.some(date => !independent.has(date) &&
          ((marked && (!payload.meta?.today || date <= payload.meta.today)) ||
            entries.some(e => e.evidence.includes(date) || normalized.includes(e.text))));
        const mixed = marked && sentences.some(sentence =>
          markerStart.test(sentence) && /\d{4}-\d{2}-\d{2}/.test(sentence));
        if (ungrounded || mixed || citedDate) return 'Use {{memory:N}} without writing a memory date. Cite separate workout dates only from current workout data, in a separate sentence.';
      }
      if (!marked) continue;
      let invalid = false;
      const resolved = value.replace(marker, (_, index) => {
        const entry = entries[Number(index) - 1];
        if (!entry) { invalid = true; return ''; }
        const evidence = entry.evidence.length ? ' · ' + entry.evidence.join(', ') : '';
        return '〔' + label + ': ' + entry.text + evidence + '〕';
      });
      if (invalid) return 'A {{memory:N}} reference does not exist in the current longTermMemory. Use its 1-based position or remove the attribution.';
      if (resolved.length > fieldLimit(name, kind, data, object)) return 'Shorten the ' + name + ' field so its complete memory citation and evidence fit.';
      object[key] = resolved;
    }
  }
  return null;
}
