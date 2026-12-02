// Older providers can answer with a written attribution instead of a reference.
// Look for a source used to support a claim. Simply discussing the memory feature
// (including how to edit a record) doesn't cite it. The verified source itself is
// always rendered from the current entry by memory-citations.js.
const memoryEn = String.raw`(?:\b(?:confirmed|saved|long[- ]term)\s+(?:(?:training|personal|fitness)\s+)?(?:memor(?:y|ies)|records?|notes?|observations?|preferences?|patterns?)\b|\byour\s+(?:training\s+)?memor(?:y|ies)\b|\blongTermMemory\b)`;
const memoryZh = /(?:[长長]期|(?:已)?[确確][认認](?:[过過]的|的)?)(?:[训訓][练練])?(?:[记記][忆憶]|[记記][录錄]|[观觀]察|偏好)|(?:你的|您的)[记記][忆憶]/;

// A limited gap allows a possessive, modifiers and an ISO date in ordinary
// word order, without reaching across a sentence or comma into a different claim.
const gap = '[^,.;!?，。；！？\\n]{0,48}';
function attributed(source, before, after) {
  const s = '(?:' + source + ')';
  return new RegExp('(?:' + before + ')' + gap + s + '|' + s + gap + '(?:' + after + ')', 'iu');
}

const patterns = [
  attributed(memoryEn, String.raw`\b(?:according to|based on|as (?:recorded|noted|stated) in|your advice follows)\b`,
    String.raw`\b(?:says?|states?|shows?(?!\s+up\b)|indicates?|confirms?|mentions?|suggests?|tells?|reads?|supports?)\b|:\s*\S`),
  attributed(memoryZh.source, '根据|根據|依据|依據|基于|基於|参照|參照|[记記]在',
    '中提到|提到|[显顯]示|表明|[说說]明|[记記]着|[记記][载載]|提及|[证證][实實]|里[说說]|[写寫]道|[记記]得|[:：]'),
  attributed('(?:memoria|recuerdo|registro|nota)s? (?:de entrenamiento )?(?:confirmad[oa]s?|guardad[oa]s?|a largo plazo)', 'según|con base en|basándome en',
    'dice|indica|muestra|señala|consta|confirma|recoge'),
  attributed("(?:mémoire|note|observation)s? (?:d'entraînement )?(?:confirmée?s?|enregistrée?s?|à long terme)", "selon|d'après|en me basant sur",
    'indique|montre|précise|confirme|mentionne|dit'),
  attributed('(?:bestätigt|gespeichert)\\w* (?:Trainingserinnerung|Erinnerung|Notiz|Eintrag)|Langzeitgedächtnis', 'laut|gemäß|zufolge|basierend auf',
    'zeigt|besagt|bestätigt|steht|sagt|zufolge'),
  attributed('(?:memoria|nota|osservazione) (?:confermata|salvata|a lungo termine)', 'secondo|in base a|sulla base',
    'dice|indica|mostra|segnala|conferma'),
  attributed('(?:memória|nota|observação|registro) (?:confirmad[ao]|salv[ao]|guardad[ao]|de longo prazo)', 'segundo|de acordo com|com base',
    'diz|indica|mostra|aponta|confirma'),
  attributed('(?:подтвержд[её]нн|сохран[её]нн|долговременн)[а-яё]* (?:памят|запис|заметк)[а-яё]*', 'согласно|судя по|на основании',
    'показыва|указыва|говор|отмеч|сказано|указывает'),
  attributed('(?:підтверджен|збережен|довготривал)[а-яіїєґ]* (?:запис|пам\\S?ят|нотат)[а-яіїєґ]*', 'згідно|відповідно|судячи з',
    'показує|вказує|говорить|сказано|підтверджує'),
  attributed('(?:potwierdzon|zapisan|długoterminow)\\p{L}* (?:pamię|wspomni|notatk|zapis)\\p{L}*', 'według|zgodnie z|na podstawie',
    'mówi|wskazuje|pokazuje|wynika|potwierdza'),
  attributed('(?:potvrzen|uložen|dlouhodob)\\p{L}* (?:vzpomín|záznam|pamě|poznám)\\p{L}*', 'podle|na základě',
    'říká|ukazuje|uvádí|potvrzuje'),
  attributed('(?:patvirtint|išsaugot|ilgalaik)\\p{L}* (?:įraš|atmint|pastab)\\p{L}*', 'pagal|remiantis',
    'rodo|teigia|nurodo|patvirtina'),
  attributed('(?:onaylanmış|kayıtlı|uzun vadeli) (?:anı|hafıza|kayıt|not|bellek)', 'göre|dayanarak',
    'göre|gösteriyor|belirtiyor|yazıyor'),
  attributed('(?:확인된|저장된|장기)\\s*(?:훈련\\s*)?(?:기억|메모|기록)', '근거로|참고한',
    '따르면|보면|나와|나타|기재|적혀'),
  attributed('(?:पुष्ट|पुष्टि की गई|सहेजी गई|दीर्घकालिक) (?:प्रशिक्षण )?(?:स्मृति|याद|रिकॉर्ड)', 'के आधार पर',
    'के अनुसार|बताता|बताती|दिखाता|दर्ज है'),
  attributed('(?:নিশ্চিত|সংরক্ষিত|দীর্ঘমেয়াদি) (?:প্রশিক্ষণ )?(?:স্মৃতি|নথি|রেকর্ড)', 'অনুসারে|অনুযায়ী',
    'অনুযায়ী|অনুসারে|বলে|দেখায়'),
  attributed('(?:ความจำ|ความทรงจำ|บันทึก)(?:การฝึก)?(?:ที่ยืนยันแล้ว|ที่บันทึกไว้|ระยะยาว)', 'ตาม|จาก',
    'ระบุ|แสดง|บอกว่า'),
  attributed('(?:megerősített|mentett|hosszú távú) (?:emlék|memóri|feljegyzés)\\p{L}*', 'alapján',
    'szerint|alapján|mutat|jelzi'),
  attributed('(?:bekräftade?|sparade?|långsiktiga?) (?:tränings)?(?:minne|anteckning)\\p{L}*', 'enligt|baserat på',
    'säger|visar|anger|bekräftar'),
  attributed('(?:ذاكرتك|الذاكرة|سجلك|السجل|ملاحظتك) (?:التدريبية )?(?:المؤكدة?|المحفوظة?|طويلة الأمد)', 'وفق|بحسب|استناد',
    'تقول|تشير|تظهر|يوضح|يقول|يبين'),
  attributed('(?:memori|ingatan|catatan)(?: latihan)?(?: Anda)? (?:yang )?(?:terkonfirmasi|dikonfirmasi|tersimpan|jangka panjang)', 'menurut|berdasarkan',
    'menunjukkan|menyatakan|mengatakan|mencatat'),
  attributed('(?:ghi nhớ|ký ức|bộ nhớ|ghi chú) (?:đã (?:được )?xác nhận|đã lưu|dài hạn)', 'theo|dựa (?:vào|trên)',
    'cho thấy|chỉ ra|ghi rằng|nói rằng'),
  attributed('(?:حافظه|یادداشت|خاطره)(?:[‌ ی]|ٔ)*(?:تأییدشده|تاییدشده|تأیید شده|ذخیره‌شده|بلندمدت)', 'طبق|بر اساس|براساس',
    'نشان می‌دهد|می‌گوید|ذکر شده'),
  attributed('(?:bekræftede?|gemte?|langsigtede?) (?:trænings)?(?:minde|notat|hukommelse)\\p{L}*', 'ifølge|ud fra|baseret på',
    'siger|viser|angiver|bekræfter')
];

// Strip only the absent source phrase. A later, affirmative attribution in
// the same answer is still checked, including when connected with "but".
const absentEn = /\b(?:no|without|lack(?:s)?(?:\s+of)?|(?:not|don't|doesn't|can't)\s+(?:have|see|find)(?:\s+any)?)\s+(?:(?:saved|confirmed|recorded|long[- ]term|personal|training)\s+)*(?:memor(?:y|ies)|records?|notes?|observations?)\b/gi;
const absentZh = /(?:没有|沒有|暂无|暫無|未有)(?:(?:任何|可(?:以|供)?[参參]考的?|可用的?|[关關]于[这這]一?[点點]的?|已[确確][认認]的?|[长長]期|[训訓][练練]))*(?:[记記][忆憶]|[记記][录錄])/g;

export function hasUnverifiedMemoryClaim(text) {
  // Normalize locale punctuation before matching curly apostrophes and hyphens.
  const prose = text.normalize('NFKC').replace(/[’‘]/g, "'").replace(/[‐‑]/g, '-')
    .replace(absentEn, '').replace(absentZh, '');
  return patterns.some(pattern => pattern.test(prose));
}
