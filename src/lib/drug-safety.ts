/**
 * Allergy and interaction check for a drug *before* it is added: used on each
 * drug-search result so the doctor sees the conflict while typing, with safer
 * options from another class. It is a decision aid with a short, conservative
 * list; the UI says so and never blocks the doctor.
 */
import { findDrugInteractions, normalizeDrugText, type DrugInteraction } from './drug-interactions'

export interface AllergyClass {
  id: string
  ar: string
  en: string
  /** Words in the patient's allergy note that mean this allergy. */
  allergyKeywords: string[]
  /** Generic, ingredient and Egyptian brand names of drugs in this class. */
  drugKeywords: string[]
  /** Classes that cross-react: flagged as a caution, not a hard conflict. */
  crossReacts?: string[]
  /** Safer options from another class (generic + common brands). */
  alternatives: Array<{ ar: string; en: string; search: string }>
}

export const ALLERGY_CLASSES: AllergyClass[] = [
  {
    id: 'penicillin',
    ar: 'البنسلين',
    en: 'penicillin',
    allergyKeywords: ['بنسلين', 'بنيسلين', 'penicillin', 'اموكسي', 'أموكسي', 'amox', 'augmentin', 'اوجمنتين', 'أوجمنتين'],
    drugKeywords: [
      'penicil', 'amoxicillin', 'amoxycillin', 'amoxi', 'ampicillin', 'clavulan', 'flucloxacillin', 'cloxacillin',
      'piperacillin', 'benzathine', 'augmentin', 'hibiotic', 'curam', 'amoclan', 'megamox', 'clamoxyl', 'emox',
      'flumox', 'unasyn', 'sulbin', 'ampiclox', 'tazocin', 'retarpen', 'penadur',
      'بنسلين', 'اموكسيسيلين', 'اموكسي', 'امبيسيلين', 'اوجمنتين', 'هاي بيوتك', 'هايبيوتك', 'كيورام', 'اموكلان',
      'ميجاموكس', 'فلوموكس', 'يوناسين', 'سولبين', 'امبيكلوكس', 'تازوسين', 'ريتاربين',
    ],
    crossReacts: ['cephalosporin'],
    alternatives: [
      { ar: 'أزيثرومايسين (Zithromax, Xithrone)', en: 'Azithromycin (Zithromax, Xithrone)', search: 'azithromycin' },
      { ar: 'كلاريثرومايسين (Klacid)', en: 'Clarithromycin (Klacid)', search: 'clarithromycin' },
      { ar: 'دوكسيسيكلين (Vibramycin) للكبار', en: 'Doxycycline (Vibramycin), adults', search: 'doxycycline' },
    ],
  },
  {
    id: 'cephalosporin',
    ar: 'السيفالوسبورين',
    en: 'cephalosporin',
    allergyKeywords: ['سيفالوسبورين', 'cephalosporin', 'سيفترياكسون', 'ceftriaxone', 'سيفوتاكس', 'cefotax', 'كيفلكس', 'keflex'],
    drugKeywords: [
      'cef', 'ceph', 'keflex', 'zinnat', 'ceporex', 'suprax', 'xorimax', 'cefobid', 'rocephin', 'ceftriaxone', 'claforan',
      'سيف', 'كيفلكس', 'زينات', 'سوبراكس', 'زوريماكس', 'روسيفين', 'سيفترياكسون', 'كلافوران',
    ],
    alternatives: [
      { ar: 'أزيثرومايسين (Zithromax, Xithrone)', en: 'Azithromycin (Zithromax, Xithrone)', search: 'azithromycin' },
      { ar: 'كلاريثرومايسين (Klacid)', en: 'Clarithromycin (Klacid)', search: 'clarithromycin' },
    ],
  },
  {
    id: 'sulfa',
    ar: 'السلفا',
    en: 'sulfa',
    allergyKeywords: ['سلفا', 'sulfa', 'sulpha', 'سلفوناميد', 'sulfonamide', 'باكتريم', 'septrin', 'سبترين'],
    drugKeywords: ['sulfa', 'sulpha', 'sulfamethoxazole', 'co-trimoxazole', 'cotrimoxazole', 'bactrim', 'septrin', 'sutrim', 'sulfasalazine', 'salazopyrin', 'سلفا', 'باكتريم', 'سبترين', 'سلفاسالازين'],
    alternatives: [
      { ar: 'نيتروفورانتوين (Macrofuran, Uvamin) للمسالك', en: 'Nitrofurantoin (Macrofuran, Uvamin) for UTI', search: 'nitrofurantoin' },
      { ar: 'فوسفومايسين (Monuril) للمسالك', en: 'Fosfomycin (Monuril) for UTI', search: 'fosfomycin' },
    ],
  },
  {
    id: 'nsaid',
    ar: 'الأسبرين ومضادات الالتهاب (NSAIDs)',
    en: 'aspirin / NSAIDs',
    allergyKeywords: ['اسبرين', 'أسبرين', 'aspirin', 'nsaid', 'مضادات الالتهاب', 'مسكن', 'بروفين', 'brufen', 'ibuprofen', 'فولتارين', 'voltaren', 'كتافلام', 'cataflam', 'diclofenac'],
    drugKeywords: [
      'aspirin', 'acetylsalicylic', 'aspocid', 'jusprin', 'ibuprofen', 'brufen', 'diclofenac', 'cataflam', 'voltaren',
      'olfen', 'declophen', 'ketoprofen', 'ketofan', 'ketorolac', 'ketolac', 'naproxen', 'naprosyn', 'meloxicam', 'mobic',
      'anticox', 'piroxicam', 'feldene', 'lornoxicam', 'xefo', 'mefenamic', 'ponstan', 'etoricoxib', 'arcoxia', 'celecoxib', 'celebrex',
      'اسبرين', 'اسبوسيد', 'جوسبرين', 'بروفين', 'ايبوبروفين', 'كتافلام', 'فولتارين', 'اولفين', 'كيتوفان', 'كيتولاك',
      'موبيك', 'فيلدين', 'زيفو', 'بونستان', 'اركوكسيا', 'سيليبركس',
    ],
    alternatives: [
      { ar: 'باراسيتامول (Panadol, Cetal, Abimol)', en: 'Paracetamol (Panadol, Cetal, Abimol)', search: 'paracetamol' },
    ],
  },
  {
    id: 'quinolone',
    ar: 'الكينولونات',
    en: 'quinolones',
    allergyKeywords: ['كينولون', 'quinolone', 'سيبرو', 'cipro', 'ليفو', 'levo', 'تافانيك', 'tavanic'],
    drugKeywords: ['floxacin', 'ciprofloxacin', 'ciprobay', 'ciprocin', 'levofloxacin', 'tavanic', 'levoxin', 'moxifloxacin', 'avalox', 'ofloxacin', 'tarivid', 'norfloxacin', 'سيبروباي', 'سيبروسين', 'سيبروفلوكساسين', 'تافانيك', 'ليفوكسين', 'افالوكس', 'تاريفيد'],
    alternatives: [
      { ar: 'أزيثرومايسين (Zithromax, Xithrone)', en: 'Azithromycin (Zithromax, Xithrone)', search: 'azithromycin' },
      { ar: 'نيتروفورانتوين (Macrofuran) للمسالك', en: 'Nitrofurantoin (Macrofuran) for UTI', search: 'nitrofurantoin' },
    ],
  },
  {
    id: 'macrolide',
    ar: 'الماكروليدات',
    en: 'macrolides',
    allergyKeywords: ['ماكرولايد', 'macrolide', 'ازيثرو', 'azithro', 'كلاريثرو', 'clarithro', 'زيثروماكس', 'zithromax', 'كلاسيد', 'klacid'],
    drugKeywords: ['thromycin', 'azithromycin', 'zithromax', 'xithrone', 'azrolid', 'clarithromycin', 'klacid', 'erythromycin', 'erythrocin', 'ازيثرومايسين', 'زيثروماكس', 'زيثرون', 'كلاسيد', 'كلاريثرومايسين', 'اريثرومايسين'],
    alternatives: [
      { ar: 'دوكسيسيكلين (Vibramycin) للكبار', en: 'Doxycycline (Vibramycin), adults', search: 'doxycycline' },
    ],
  },
]

function compile(keywords: string[]) {
  return keywords.map(normalizeDrugText)
}
const COMPILED = ALLERGY_CLASSES.map((c) => ({ ...c, allergyNorm: compile(c.allergyKeywords), drugNorm: compile(c.drugKeywords) }))

function hasKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => {
    if (kw.length <= 4) {
      // "cef", "سيف", "amox" are prefixes of many names: match them at a word start only.
      return new RegExp(`(^|[^a-z\\u0600-\\u06ff])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text)
    }
    return text.includes(kw)
  })
}

/** Allergy classes named in the patient's allergy note. */
export function patientAllergyClasses(allergyNote: string): string[] {
  const n = normalizeDrugText(allergyNote)
  if (!n.trim()) return []
  return COMPILED.filter((c) => hasKeyword(n, c.allergyNorm)).map((c) => c.id)
}

/** Allergy classes a drug belongs to, from its trade names and active ingredient. */
export function drugAllergyClasses(drugText: string): string[] {
  const n = normalizeDrugText(drugText)
  if (!n.trim()) return []
  return COMPILED.filter((c) => hasKeyword(n, c.drugNorm)).map((c) => c.id)
}

export interface DrugSafetyAlert {
  /** major = the patient is allergic to this class; moderate = known cross-reaction. */
  severity: 'major' | 'moderate'
  classId: string
  message: string
  alternatives: Array<{ label: string; search: string }>
}

export interface DrugSafetyResult {
  allergy: DrugSafetyAlert | null
  interactions: DrugInteraction[]
}

export interface DrugCandidate {
  name?: string
  nameAr?: string
  ingredient?: string
}

export function candidateText(c: DrugCandidate): string {
  return [c.name, c.nameAr, c.ingredient].filter(Boolean).join(' | ')
}

export function checkDrugSafety(
  candidate: DrugCandidate,
  ctx: { allergies: string; currentDrugs: string[]; isRtl: boolean },
): DrugSafetyResult {
  const text = candidateText(candidate)
  const allergyIds = patientAllergyClasses(ctx.allergies)
  const drugIds = drugAllergyClasses(text)
  let allergy: DrugSafetyAlert | null = null

  const direct = drugIds.find((id) => allergyIds.includes(id))
  const cross = direct ? null : allergyIds.find((aid) => COMPILED.find((c) => c.id === aid)?.crossReacts?.some((x) => drugIds.includes(x)))
  const classId = direct || cross
  if (classId) {
    const cls = COMPILED.find((c) => c.id === classId)!
    const drugCls = direct ? cls : COMPILED.find((c) => drugIds.includes(c.id) && cls.crossReacts?.includes(c.id))!
    allergy = {
      severity: direct ? 'major' : 'moderate',
      classId,
      message: direct
        ? ctx.isRtl
          ? `حساسية: المريض عنده حساسية من ${cls.ar}، والدوا ده منها`
          : `Allergy: the patient is allergic to ${cls.en}, and this drug is one`
        : ctx.isRtl
          ? `احتياط: حساسية ${cls.ar} ممكن تتشارك مع ${drugCls.ar} في نسبة قليلة`
          : `Caution: ${cls.en} allergy can cross-react with ${drugCls.en} in a few patients`,
      alternatives: cls.alternatives
        // Never suggest an option from a class the patient is allergic to.
        .filter((a) => !drugAllergyClasses(a.search + ' ' + a.en).some((id) => allergyIds.includes(id)))
        .map((a) => ({ label: ctx.isRtl ? a.ar : a.en, search: a.search })),
    }
  }

  const current = ctx.currentDrugs.map((d) => String(d || '').trim()).filter(Boolean)
  const interactions = text
    ? findDrugInteractions([text, ...current], ctx.isRtl).filter((i) => i.drugA === text || i.drugB === text)
    : []
  return { allergy, interactions }
}
