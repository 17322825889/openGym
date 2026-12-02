import { MEMORY_CATEGORIES } from './schemas.js';

export function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

export function memoryEvidenceError(evidence, source) {
  if (!Array.isArray(evidence) || evidence.length > 10 || !evidence.every(validDate)) return 'invalid evidence dates';
  if (!evidence.length && source !== 'manual') return 'training evidence required';
  return null;
}

// Reject common identifying details and diagnostic/prescriptive claims, while
// allowing the lifter's own observations about a movement or discomfort.
const sensitive = [
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i,
  /(?:^|\D)(?:1[3-9]\d{9}|\d{17}[\dXx]|\+?\d{10,15}|\(?\d{3}\)?[ -]\d{3}[ -]\d{4})(?!\d)/,
  /身份证|学号|手[机機]号|住址|家庭地址|居住地址|姓名\s*[是为為:=]|我叫/i,
  // A room identifier can include a letter prefix. Durations and set counts describe training.
  /(?:宿舍|[寝寢]室)\s*(?:[号號]|(?:[:=#]\s*)?(?!\d+\s*(?:分[钟鐘]|小[时時]|[秒次组組]))(?:[A-Z]+[ -]?)?\d)/i,
  // A personal field at the start of a clause, distinct from e.g. “动作名字：哑铃划船”.
  /(?:^|[\s,.;:!?()、。])(?:我的|本人(?:的)?|用[户戶](?:的)?)?名字\s*[:=]/,
  /\b(?:student (?:id|number)|phone number|home address|dorm (?:room )?(?:number|\d)|my name is)\b/i,
  // Numbered streets and buildings. Keep ordinary training distances such
  // as "3 miles on the road" distinct from a house number and street name.
  /(?:路|街|道|巷|弄|胡同|小[区區])\s*[0-9一二三四五六七八九十百零〇两兩]+\s*(?:号|號|栋|棟|幢|弄)/,
  /\d+\s*(?:栋|棟|幢|座|号楼|號樓)\s*(?:\d+\s*[单單]元\s*)?\d+\s*室/,
  /\b\d{1,6}[a-z]?\s+(?!(?:reps?|sets?|laps?|miles?|km|kilomet(?:er|re)s?|minutes?|hours?|days?)\b)(?:[a-z][a-z.'-]*\s+){1,3}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|ct)\b/i,
  /[确確][诊診]|[诊診][断斷]\s*(?:[结結]果|[结結][论論])?\s*(?:是|[为為]|[显顯]示|出|[:(])|患有|[处處]方|遵医嘱服用/,
  /\b(?:diagnosed\s+(?:(?:me|him|her|them|the (?:lifter|user))\s+)?(?:with|as)|diagnosis\s+(?:of|is|was)|prescribed)\b|\bdiagnosis\s*:/i
];

export function memoryTextError(category, text) {
  if (!MEMORY_CATEGORIES.includes(category)) return 'invalid memory category';
  if (!text || typeof text !== 'string' || [...text].length > 200) return 'memory text must have 1 to 200 characters';
  const normalized = text.normalize('NFKC');
  if (sensitive.some(pattern => pattern.test(normalized))) return 'omit identifying details, diagnoses and prescriptions';
  return null;
}
