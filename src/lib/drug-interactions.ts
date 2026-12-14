/**
 * Small, conservative drug–drug interaction checker for the prescription
 * editor. It matches drug lines to ingredient groups by generic names and
 * common Egyptian brand names (Latin and Arabic spelling), then reports known
 * clinically important pairs and same-group duplicates.
 *
 * It is an assistant, not a reference: it only knows the pairs listed here and
 * the UI says so. Add pairs here, with a test, rather than in the component.
 */

export type InteractionSeverity = 'major' | 'moderate'

interface DrugGroup {
  id: string
  ar: string
  en: string
  keywords: string[]
  /** Warn when two different drugs of this group are prescribed together. */
  warnDuplicate?: boolean
}

export const DRUG_GROUPS: DrugGroup[] = [
  { id: 'warfarin', ar: 'وارفارين', en: 'Warfarin', keywords: ['warfarin', 'marevan', 'coumadin', 'ماريفان', 'وارفارين'] },
  { id: 'aspirin', ar: 'أسبرين', en: 'Aspirin', keywords: ['aspirin', 'aspocid', 'jusprin', 'rivo', 'acetylsalicylic', 'أسبرين', 'اسبرين', 'أسبوسيد', 'اسبوسيد', 'جوسبرين'] },
  {
    id: 'nsaid',
    ar: 'مسكن مضاد للالتهاب (NSAID)',
    en: 'NSAID',
    warnDuplicate: true,
    keywords: [
      'ibuprofen', 'brufen', 'diclofenac', 'cataflam', 'voltaren', 'olfen', 'declophen', 'ketoprofen', 'ketofan',
      'ketorolac', 'ketolac', 'naproxen', 'naprosyn', 'meloxicam', 'mobic', 'anticox', 'celecoxib', 'celebrex',
      'piroxicam', 'feldene', 'etoricoxib', 'arcoxia', 'lornoxicam', 'xefo',
      'بروفين', 'ايبوبروفين', 'كتافلام', 'فولتارين', 'اولفين', 'كيتوفان', 'كيتولاك', 'موبيك', 'سيليبركس', 'اركوكسيا', 'زيفو',
    ],
  },
  { id: 'clopidogrel', ar: 'كلوبيدوجريل', en: 'Clopidogrel', keywords: ['clopidogrel', 'plavix', 'clopex', 'plagerine', 'بلافيكس', 'بلافكس', 'كلوبيكس'] },
  { id: 'ppi_cyp2c19', ar: 'أوميبرازول/إيزوميبرازول', en: 'Omeprazole/esomeprazole', keywords: ['omeprazole', 'esomeprazole', 'nexium', 'gastrazole', 'risek', 'نيكسيوم', 'أوميبرازول', 'اوميبرازول'] },
  { id: 'acei', ar: 'مثبط ACE', en: 'ACE inhibitor', keywords: ['captopril', 'capoten', 'enalapril', 'ezapril', 'lisinopril', 'zestril', 'ramipril', 'tritace', 'perindopril', 'coversyl', 'كابوتين', 'تريتاس', 'كوفرسيل'] },
  { id: 'arb', ar: 'حاصر مستقبلات الأنجيوتنسين (ARB)', en: 'ARB', keywords: ['losartan', 'cozaar', 'valsartan', 'diovan', 'tareg', 'telmisartan', 'micardis', 'candesartan', 'atacand', 'irbesartan', 'aprovel', 'كوزار', 'ديوفان', 'تاريج', 'ميكارديس', 'أتاكاند', 'ابروفيل'] },
  { id: 'k_sparing', ar: 'مدر حافظ للبوتاسيوم', en: 'Potassium-sparing diuretic', keywords: ['spironolactone', 'aldactone', 'eplerenone', 'inspra', 'الداكتون', 'ألداكتون'] },
  { id: 'pde5', ar: 'سيلدينافيل/تادالافيل', en: 'Sildenafil/tadalafil', keywords: ['sildenafil', 'viagra', 'erec', 'tadalafil', 'cialis', 'فياجرا', 'سياليس'] },
  { id: 'nitrate', ar: 'نترات', en: 'Nitrate', keywords: ['nitroglycerin', 'glyceryl trinitrate', 'isosorbide', 'isordil', 'nitromak', 'effox', 'ايزورديل', 'نيتروماك'] },
  { id: 'macrolide_cyp3a4', ar: 'كلاريثرومايسين/إريثرومايسين', en: 'Clarithromycin/erythromycin', keywords: ['clarithromycin', 'klacid', 'erythromycin', 'erythrocin', 'كلاسيد', 'اريثرومايسين'] },
  { id: 'statin_cyp3a4', ar: 'سيمفاستاتين/أتورفاستاتين', en: 'Simvastatin/atorvastatin', keywords: ['simvastatin', 'zocor', 'atorvastatin', 'lipitor', 'ator', 'atorstat', 'ليبيتور', 'أتور'] },
  { id: 'ssri', ar: 'مضاد اكتئاب SSRI', en: 'SSRI', keywords: ['sertraline', 'lustral', 'fluoxetine', 'prozac', 'escitalopram', 'cipralex', 'paroxetine', 'seroxat', 'citalopram', 'لوسترال', 'بروزاك', 'سيبرالكس', 'سيروكسات'] },
  { id: 'tramadol', ar: 'ترامادول', en: 'Tramadol', keywords: ['tramadol', 'tramal', 'amadol', 'tramundin', 'ترامادول', 'ترامال'] },
  { id: 'quinolone', ar: 'كينولون', en: 'Quinolone', keywords: ['ciprofloxacin', 'ciprobay', 'cipro', 'levofloxacin', 'tavanic', 'levoxin', 'moxifloxacin', 'avalox', 'سيبروباي', 'تافانيك'] },
  { id: 'polyvalent_cation', ar: 'مضاد حموضة/حديد/كالسيوم', en: 'Antacid/iron/calcium', keywords: ['maalox', 'antacid', 'aluminium hydroxide', 'magnesium hydroxide', 'calcium carbonate', 'ferrous', 'iron', 'feroglobin', 'haemojet', 'مالوكس', 'كالسيوم', 'حديد'] },
  { id: 'methotrexate', ar: 'ميثوتريكسات', en: 'Methotrexate', keywords: ['methotrexate', 'ميثوتريكسات'] },
  { id: 'trimethoprim', ar: 'سبترين/باكتريم', en: 'Trimethoprim (co-trimoxazole)', keywords: ['trimethoprim', 'septrin', 'bactrim', 'co-trimoxazole', 'سبترين', 'باكتريم'] },
  { id: 'digoxin', ar: 'ديجوكسين', en: 'Digoxin', keywords: ['digoxin', 'lanoxin', 'ديجوكسين', 'لانوكسين'] },
  { id: 'amiodarone', ar: 'أميودارون', en: 'Amiodarone', keywords: ['amiodarone', 'cordarone', 'كوردارون'] },
  { id: 'benzo', ar: 'مهدئ (بنزوديازيبين)', en: 'Benzodiazepine', keywords: ['alprazolam', 'xanax', 'diazepam', 'valium', 'clonazepam', 'rivotril', 'lorazepam', 'bromazepam', 'lexotanil', 'زاناكس', 'فاليوم', 'ريفوتريل', 'ليكسوتانيل'] },
  { id: 'opioid', ar: 'مسكن أفيوني', en: 'Opioid', keywords: ['codeine', 'morphine', 'oxycodone', 'fentanyl', 'tramadol', 'tramal', 'كودايين', 'مورفين'] },
  { id: 'azole_metronidazole', ar: 'فلوكونازول/ميترونيدازول', en: 'Fluconazole/metronidazole', keywords: ['fluconazole', 'diflucan', 'metronidazole', 'flagyl', 'ديفلوكان', 'فلاجيل'] },
  { id: 'paracetamol', ar: 'باراسيتامول', en: 'Paracetamol', warnDuplicate: true, keywords: ['paracetamol', 'acetaminophen', 'panadol', 'abimol', 'cetal', 'adol', 'paramol', 'بنادول', 'أبيمول', 'ابيمول', 'سيتال', 'أدول'] },
]

interface PairRule {
  a: string
  b: string
  severity: InteractionSeverity
  ar: string
  en: string
}

export const INTERACTION_RULES: PairRule[] = [
  { a: 'warfarin', b: 'aspirin', severity: 'major', ar: 'خطر نزيف عالي', en: 'High bleeding risk' },
  { a: 'warfarin', b: 'nsaid', severity: 'major', ar: 'خطر نزيف عالي', en: 'High bleeding risk' },
  { a: 'warfarin', b: 'clopidogrel', severity: 'major', ar: 'خطر نزيف عالي', en: 'High bleeding risk' },
  { a: 'warfarin', b: 'azole_metronidazole', severity: 'major', ar: 'بيرفع السيولة (INR) — راجع الجرعة', en: 'Raises INR — review the dose' },
  { a: 'warfarin', b: 'quinolone', severity: 'moderate', ar: 'ممكن يرفع السيولة (INR)', en: 'May raise INR' },
  { a: 'aspirin', b: 'nsaid', severity: 'moderate', ar: 'زيادة خطر قرحة ونزيف المعدة', en: 'More GI ulcer and bleeding risk' },
  { a: 'clopidogrel', b: 'ppi_cyp2c19', severity: 'moderate', ar: 'بيقلل مفعول الكلوبيدوجريل — فكر في بانتوبرازول', en: 'Reduces clopidogrel effect — consider pantoprazole' },
  { a: 'acei', b: 'k_sparing', severity: 'major', ar: 'خطر ارتفاع البوتاسيوم', en: 'Risk of high potassium' },
  { a: 'arb', b: 'k_sparing', severity: 'major', ar: 'خطر ارتفاع البوتاسيوم', en: 'Risk of high potassium' },
  { a: 'acei', b: 'arb', severity: 'major', ar: 'حصار مزدوج — خطر على الكلى والبوتاسيوم', en: 'Dual blockade — kidney and potassium risk' },
  { a: 'acei', b: 'nsaid', severity: 'moderate', ar: 'بيقلل مفعول الضغط وممكن يأثر على الكلى', en: 'Blunts BP effect and may affect the kidneys' },
  { a: 'arb', b: 'nsaid', severity: 'moderate', ar: 'بيقلل مفعول الضغط وممكن يأثر على الكلى', en: 'Blunts BP effect and may affect the kidneys' },
  { a: 'pde5', b: 'nitrate', severity: 'major', ar: 'هبوط ضغط شديد — ممنوع مع بعض', en: 'Severe hypotension — contraindicated' },
  { a: 'macrolide_cyp3a4', b: 'statin_cyp3a4', severity: 'major', ar: 'خطر تكسير العضلات — أوقف الستاتين مؤقتًا', en: 'Myopathy risk — pause the statin' },
  { a: 'ssri', b: 'tramadol', severity: 'major', ar: 'خطر متلازمة السيروتونين والتشنجات', en: 'Serotonin syndrome and seizure risk' },
  { a: 'quinolone', b: 'polyvalent_cation', severity: 'moderate', ar: 'بيقلل امتصاص المضاد الحيوي — افصل بينهم ساعتين', en: 'Reduces antibiotic absorption — separate by 2 h' },
  { a: 'methotrexate', b: 'nsaid', severity: 'major', ar: 'بيزود سمية الميثوتريكسات', en: 'Increases methotrexate toxicity' },
  { a: 'methotrexate', b: 'trimethoprim', severity: 'major', ar: 'بيزود سمية الميثوتريكسات على النخاع', en: 'Increases methotrexate bone-marrow toxicity' },
  { a: 'digoxin', b: 'amiodarone', severity: 'major', ar: 'بيرفع مستوى الديجوكسين — قلل الجرعة', en: 'Raises digoxin level — reduce the dose' },
  { a: 'digoxin', b: 'macrolide_cyp3a4', severity: 'moderate', ar: 'ممكن يرفع مستوى الديجوكسين', en: 'May raise digoxin level' },
  { a: 'benzo', b: 'opioid', severity: 'major', ar: 'خطر تثبيط التنفس', en: 'Risk of respiratory depression' },
]

export interface DrugInteraction {
  key: string
  severity: InteractionSeverity
  drugA: string
  drugB: string
  groupA: string
  groupB: string
  message: string
  kind: 'pair' | 'duplicate'
}

export function normalizeDrugText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
}

const NORMALIZED_GROUPS = DRUG_GROUPS.map((g) => ({ ...g, norm: g.keywords.map(normalizeDrugText) }))

/** Group ids a single drug line belongs to (a combination product can match several). */
export function matchDrugGroups(drugName: string): string[] {
  const n = normalizeDrugText(drugName)
  if (!n.trim()) return []
  return NORMALIZED_GROUPS.filter((g) =>
    g.norm.some((kw) => {
      if (kw.length <= 4) {
        // Short brand names (e.g. "ator", "rivo", "adol", "cipro") must stand as a word.
        return new RegExp(`(^|[^a-z\\u0600-\\u06ff])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z\\u0600-\\u06ff]|$)`).test(n)
      }
      return n.includes(kw)
    }),
  ).map((g) => g.id)
}

export function findDrugInteractions(drugNames: string[], isRtl: boolean): DrugInteraction[] {
  const lines = drugNames
    .map((name, index) => ({ name: String(name || '').trim(), index, groups: matchDrugGroups(String(name || '')) }))
    .filter((l) => l.name && l.groups.length > 0)
  const groupLabel = (id: string) => {
    const g = DRUG_GROUPS.find((x) => x.id === id)
    return g ? (isRtl ? g.ar : g.en) : id
  }
  const out: DrugInteraction[] = []
  const seen = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const A = lines[i]
      const B = lines[j]
      for (const rule of INTERACTION_RULES) {
        const forward = A.groups.includes(rule.a) && B.groups.includes(rule.b)
        const backward = A.groups.includes(rule.b) && B.groups.includes(rule.a)
        if (!forward && !backward) continue
        const key = `${[A.index, B.index].join('-')}:${rule.a}+${rule.b}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({
          key,
          severity: rule.severity,
          drugA: A.name,
          drugB: B.name,
          groupA: groupLabel(forward ? rule.a : rule.b),
          groupB: groupLabel(forward ? rule.b : rule.a),
          message: isRtl ? rule.ar : rule.en,
          kind: 'pair',
        })
      }
      for (const g of DRUG_GROUPS) {
        if (!g.warnDuplicate || !A.groups.includes(g.id) || !B.groups.includes(g.id)) continue
        const key = `${A.index}-${B.index}:dup:${g.id}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push({
          key,
          severity: 'moderate',
          drugA: A.name,
          drugB: B.name,
          groupA: groupLabel(g.id),
          groupB: groupLabel(g.id),
          message: isRtl ? `دوائين من نفس النوع (${g.ar}) — غالبًا تكرار` : `Two drugs of the same kind (${g.en}) — likely a duplicate`,
          kind: 'duplicate',
        })
      }
    }
  }
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'major' ? -1 : 1))
}
