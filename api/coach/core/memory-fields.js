import { MEMORY_CATEGORIES } from './schemas.js';

export function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

// Reject common identifying details and diagnostic/prescriptive claims, while
// allowing the lifter's own observations about a movement or discomfort.
const sensitive = [
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i,
  /(?:^|\D)(?:1[3-9]\d{9}|\d{17}[\dXx]|\+?\d{10,15}|\(?\d{3}\)?[ -]\d{3}[ -]\d{4})(?!\d)/,
  /身份证|学号|手[机機]号|家庭住址|宿舍号|寝室号|姓名[是为：:]|我叫|(?:宿舍|寝室)\s*[A-Z\d-]+|(?:确诊|诊断为|患有|处方|遵医嘱服用)/i,
  /\b(?:diagnosed with|diagnosis of|prescribed|student (?:id|number)|phone number|home address|dorm (?:room )?(?:number|\d)|my name is)\b/i
];

export function memoryTextError(category, text) {
  if (!MEMORY_CATEGORIES.includes(category)) return 'invalid memory category';
  if (!text || typeof text !== 'string' || [...text].length > 200) return 'memory text must have 1 to 200 characters';
  if (sensitive.some(pattern => pattern.test(text.normalize('NFKC')))) return 'omit identifying details, diagnoses and prescriptions';
  return null;
}
