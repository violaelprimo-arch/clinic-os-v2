/**
 * Tidies dictated clinical text (diagnosis, history, notes) after speech
 * recognition, for both Arabic and English:
 *  - drops filler sounds ("يعني", "اممم", "uh", "um"),
 *  - turns spoken punctuation into marks ("فاصلة" → "،", "نقطة نهاية" → ".",
 *    "سطر جديد" / "new line" → line break),
 *  - writes common spoken abbreviations the way doctors write them
 *    ("جي اي ار دي" → "GERD", "يو تي اي" → "UTI", "سي بي سي" → "CBC"),
 *  - fixes spacing around punctuation and capitalises English sentences.
 * Pure and local: no text leaves the browser.
 */

function wordRe(pattern: string, flags = 'giu'): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, flags)
}

const FILLERS_AR = ['يعني', 'اممم?', 'امم', 'ااه+', 'آه+', 'ايوه يعني', 'إيه ده', 'بص']
const FILLERS_EN = ['uh+', 'um+', 'erm+', 'hmm+', 'you know', 'like,']

const PUNCTUATION: Array<[RegExp, string]> = [
  [wordRe('سطر جديد|سطر تاني|new line|next line'), '\n'],
  [wordRe('فاصلة|فاصله'), '،'],
  [wordRe('comma'), ','],
  // Not plain "نقطة"/"نقطتين" (eye/ear drops), "period" ("for a period of") or "colon" (the organ).
  [wordRe('نقطة نهاية|نقطه نهايه|نقطة آخر الجملة|full stop'), '.'],
  [wordRe('علامة استفهام|question mark'), '؟'],
]

/** Spoken letter-by-letter abbreviations (Arabic speech engines spell them out). */
const ABBREVIATIONS: Array<[RegExp, string]> = [
  [wordRe('جي\\s*اي\\s*ار\\s*دي|جيرد'), 'GERD'],
  [wordRe('يو\\s*تي\\s*اي'), 'UTI'],
  [wordRe('يو\\s*ار\\s*تي\\s*اي'), 'URTI'],
  [wordRe('سي\\s*بي\\s*سي'), 'CBC'],
  [wordRe('اتش\\s*بايلوري|اتش\\s*بيلوري|إتش\\s*بايلوري'), 'H. pylori'],
  [wordRe('اتش\\s*بي\\s*ايه\\s*وان\\s*سي|سكر تراكمي'), 'HbA1c'],
  [wordRe('اي\\s*سي\\s*جي|رسم قلب'), 'ECG'],
  [wordRe('سي\\s*ار\\s*بي'), 'CRP'],
  [wordRe('تي\\s*اس\\s*اتش'), 'TSH'],
  [wordRe('بي\\s*بي'), 'BP'],
  [wordRe('اي\\s*بي\\s*اس|القولون العصبي'), 'IBS'],
  [wordRe('اتش\\s*تي\\s*ان'), 'HTN'],
]

const UPPER_EN = ['gerd', 'uti', 'urti', 'cbc', 'crp', 'esr', 'tsh', 'ecg', 'ekg', 'ibs', 'bp', 'hba1c', 'dm', 'htn', 'copd', 'ct', 'mri', 'inr', 'alt', 'ast']

export function tidyClinicalDictation(text: string, lang: string): string {
  if (!text) return ''
  const isArabic = lang.startsWith('ar')
  let out = text

  for (const f of isArabic ? FILLERS_AR : FILLERS_EN) out = out.replace(wordRe(f), ' ')
  // English fillers also appear inside Arabic dictation and vice versa.
  if (isArabic) for (const f of ['uh+', 'um+']) out = out.replace(wordRe(f), ' ')

  for (const [re, rep] of PUNCTUATION) out = out.replace(re, rep)
  for (const [re, rep] of ABBREVIATIONS) out = out.replace(re, rep)
  for (const w of UPPER_EN) out = out.replace(wordRe(w), w === 'hba1c' ? 'HbA1c' : w.toUpperCase())

  // Spacing: none before punctuation, one after; keep line breaks.
  out = out
    .replace(/[ \t]+([،,.:؟?!])/g, '$1')
    .replace(/([،,:؟?!])(?=[^\s\d])/g, '$1 ')
    .replace(/\.(?=[^\s\d.])/g, '. ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[\s،,.:]+/, '')

  if (!isArabic) {
    // Capitalise the first letter of each sentence / line.
    out = out.replace(/(^|[.?!]\s+|\n)([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase())
  } else {
    // Arabic comma in Arabic text.
    out = out.replace(/(\p{Script=Arabic})\s*,\s*/gu, '$1، ')
  }

  return out.replace(/[ \t]+$/g, '')
}
