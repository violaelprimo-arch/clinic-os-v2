import type { LabResultRow } from '@/lib/clinic-erp'

export interface LabTemplateDefinition {
  id: string
  name: string
  nameEn: string
  code: string
  sampleType: string
  rows: Array<{
    parameter: string
    unit: string
    referenceRange: string
    min?: number
    max?: number
    criticalMin?: number
    criticalMax?: number
  }>
}

export interface RadiologyTemplateDefinition {
  id: string
  name: string
  nameEn: string
  modality: 'X-Ray' | 'Ultrasound' | 'Doppler' | 'CT' | 'MRI' | 'Echo' | 'Panorama'
  defaultFindings: string
  defaultImpression: string
  defaultRecommendations: string
}

export const LAB_REPORT_TEMPLATES: LabTemplateDefinition[] = [
  {
    id: 'cbc',
    name: 'صورة دم كاملة (CBC)',
    nameEn: 'Complete Blood Count (CBC)',
    code: 'CBC',
    sampleType: 'دم (EDTA)',
    rows: [
      { parameter: 'Hemoglobin (Hb)', unit: 'g/dL', referenceRange: '12.0 - 16.5', min: 12.0, max: 16.5, criticalMin: 7.0, criticalMax: 20.0 },
      { parameter: 'RBCs Count', unit: 'million/cmm', referenceRange: '4.2 - 5.9', min: 4.2, max: 5.9 },
      { parameter: 'Hematocrit (PCV)', unit: '%', referenceRange: '36 - 48', min: 36, max: 48 },
      { parameter: 'MCV', unit: 'fL', referenceRange: '80 - 96', min: 80, max: 96 },
      { parameter: 'MCH', unit: 'pg', referenceRange: '27 - 32', min: 27, max: 32 },
      { parameter: 'MCHC', unit: 'g/dL', referenceRange: '32 - 36', min: 32, max: 36 },
      { parameter: 'WBCs (Total)', unit: 'x10^3/uL', referenceRange: '4.0 - 11.0', min: 4.0, max: 11.0, criticalMin: 2.0, criticalMax: 30.0 },
      { parameter: 'Neutrophils', unit: '%', referenceRange: '40 - 70', min: 40, max: 70 },
      { parameter: 'Lymphocytes', unit: '%', referenceRange: '20 - 45', min: 20, max: 45 },
      { parameter: 'Platelets', unit: 'x10^3/uL', referenceRange: '150 - 450', min: 150, max: 450, criticalMin: 50, criticalMax: 1000 },
    ],
  },
  {
    id: 'lft',
    name: 'وظائف كبد كاملة (LFT)',
    nameEn: 'Liver Function Tests',
    code: 'LFT',
    sampleType: 'دم (Serum)',
    rows: [
      { parameter: 'ALT (SGPT)', unit: 'U/L', referenceRange: '7 - 45', min: 7, max: 45, criticalMax: 500 },
      { parameter: 'AST (SGOT)', unit: 'U/L', referenceRange: '8 - 40', min: 8, max: 40, criticalMax: 500 },
      { parameter: 'Total Bilirubin', unit: 'mg/dL', referenceRange: '0.2 - 1.2', min: 0.2, max: 1.2, criticalMax: 12.0 },
      { parameter: 'Direct Bilirubin', unit: 'mg/dL', referenceRange: '0.0 - 0.3', min: 0.0, max: 0.3 },
      { parameter: 'Albumin', unit: 'g/dL', referenceRange: '3.5 - 5.2', min: 3.5, max: 5.2 },
      { parameter: 'Alkaline Phosphatase (ALP)', unit: 'U/L', referenceRange: '40 - 130', min: 40, max: 130 },
    ],
  },
  {
    id: 'kft',
    name: 'وظائف كلى (KFT)',
    nameEn: 'Kidney Function Tests',
    code: 'KFT',
    sampleType: 'دم (Serum)',
    rows: [
      { parameter: 'Serum Creatinine', unit: 'mg/dL', referenceRange: '0.6 - 1.3', min: 0.6, max: 1.3, criticalMax: 5.0 },
      { parameter: 'Blood Urea', unit: 'mg/dL', referenceRange: '15 - 45', min: 15, max: 45, criticalMax: 120 },
      { parameter: 'Uric Acid', unit: 'mg/dL', referenceRange: '3.0 - 7.0', min: 3.0, max: 7.0 },
      { parameter: 'Sodium (Na)', unit: 'mmol/L', referenceRange: '135 - 145', min: 135, max: 145, criticalMin: 120, criticalMax: 160 },
      { parameter: 'Potassium (K)', unit: 'mmol/L', referenceRange: '3.5 - 5.1', min: 3.5, max: 5.1, criticalMin: 2.5, criticalMax: 6.2 },
    ],
  },
  {
    id: 'lipid',
    name: 'دهون كاملة (Lipid Profile)',
    nameEn: 'Lipid Profile',
    code: 'LIPID',
    sampleType: 'دم (صائم 12 ساعة)',
    rows: [
      { parameter: 'Total Cholesterol', unit: 'mg/dL', referenceRange: '0 - 200', min: 0, max: 200 },
      { parameter: 'Triglycerides', unit: 'mg/dL', referenceRange: '0 - 150', min: 0, max: 150 },
      { parameter: 'HDL Cholesterol', unit: 'mg/dL', referenceRange: '40 - 80', min: 40, max: 80 },
      { parameter: 'LDL Cholesterol', unit: 'mg/dL', referenceRange: '0 - 130', min: 0, max: 130 },
    ],
  },
  {
    id: 'diabetes',
    name: 'سكر صائم وفاطر وتراكمي (HbA1c)',
    nameEn: 'Diabetes Panel',
    code: 'DM',
    sampleType: 'دم',
    rows: [
      { parameter: 'Fasting Blood Glucose', unit: 'mg/dL', referenceRange: '70 - 99', min: 70, max: 99, criticalMin: 45, criticalMax: 400 },
      { parameter: '2h Post-Prandial Glucose', unit: 'mg/dL', referenceRange: '70 - 140', min: 70, max: 140, criticalMax: 450 },
      { parameter: 'HbA1c', unit: '%', referenceRange: '4.0 - 5.6', min: 4.0, max: 5.6 },
    ],
  },
  {
    id: 'thyroid',
    name: 'وظائف الغدة الدرقية (TSH / FT3 / FT4)',
    nameEn: 'Thyroid Profile',
    code: 'THY',
    sampleType: 'دم (Serum)',
    rows: [
      { parameter: 'TSH', unit: 'uIU/mL', referenceRange: '0.4 - 4.2', min: 0.4, max: 4.2 },
      { parameter: 'Free T3 (FT3)', unit: 'pg/mL', referenceRange: '2.0 - 4.4', min: 2.0, max: 4.4 },
      { parameter: 'Free T4 (FT4)', unit: 'ng/dL', referenceRange: '0.8 - 1.8', min: 0.8, max: 1.8 },
    ],
  },
  {
    id: 'urine',
    name: 'تحليل بول كامل (Urine Analysis)',
    nameEn: 'Complete Urine Analysis',
    code: 'URINE',
    sampleType: 'بول',
    rows: [
      { parameter: 'Color', unit: '-', referenceRange: 'Amber Yellow' },
      { parameter: 'Appearance', unit: '-', referenceRange: 'Clear' },
      { parameter: 'Specific Gravity', unit: '-', referenceRange: '1.005 - 1.030', min: 1.005, max: 1.03 },
      { parameter: 'pH', unit: '-', referenceRange: '4.5 - 8.0', min: 4.5, max: 8.0 },
      { parameter: 'Protein / Albumin', unit: '-', referenceRange: 'Nil' },
      { parameter: 'Glucose', unit: '-', referenceRange: 'Nil' },
      { parameter: 'Pus Cells', unit: '/HPF', referenceRange: '0 - 5', min: 0, max: 5 },
      { parameter: 'RBCs', unit: '/HPF', referenceRange: '0 - 2', min: 0, max: 2 },
    ],
  },
  {
    id: 'inflammation',
    name: 'دلالات التهاب (CRP / ESR)',
    nameEn: 'Inflammatory Markers',
    code: 'CRP-ESR',
    sampleType: 'دم',
    rows: [
      { parameter: 'CRP (Quantitative)', unit: 'mg/L', referenceRange: '0 - 5', min: 0, max: 5 },
      { parameter: 'ESR (1st Hour)', unit: 'mm/hr', referenceRange: '0 - 20', min: 0, max: 20 },
    ],
  },
]

export const RADIOLOGY_REPORT_TEMPLATES: RadiologyTemplateDefinition[] = [
  {
    id: 'xray_chest',
    name: 'أشعة سينية على الصدر (Chest X-Ray PA)',
    nameEn: 'Chest X-Ray (PA View)',
    modality: 'X-Ray',
    defaultFindings:
      '- Both lung fields are clear with no active consolidation, collapse, or pleural effusion.\n- Cardiothoracic ratio is within normal limits.\n- Both costophrenic angles are clear and sharp.\n- Bony thoracic cage and soft tissues appear unremarkable.',
    defaultImpression: 'Normal Chest X-Ray study.',
    defaultRecommendations: 'Clinical correlation advised.',
  },
  {
    id: 'us_abdomen_pelvis',
    name: 'سونار على البطن والحوض (Abdominal & Pelvic US)',
    nameEn: 'Abdominal & Pelvic Ultrasound',
    modality: 'Ultrasound',
    defaultFindings:
      '- Liver: Normal size and homogeneous echotexture, no focal lesions.\n- Gallbladder: Normal wall thickness, no calculi or pericholecystic fluid.\n- Spleen & Pancreas: Normal size and echogenicity.\n- Both Kidneys: Normal size, cortical thickness, and pelvicalyceal system; no stones or hydronephrosis.\n- Urinary Bladder: Well-distended with smooth walls.',
    defaultImpression: 'Unremarkable Abdominal & Pelvic Ultrasound.',
    defaultRecommendations: 'Follow-up as clinically indicated.',
  },
  {
    id: 'us_obstetric',
    name: 'سونار متابعة حمل (Obstetric Ultrasound)',
    nameEn: 'Obstetric Ultrasound',
    modality: 'Ultrasound',
    defaultFindings:
      '- Single viable intrauterine fetus with positive cardiac activity.\n- Placenta: Normal position and grade.\n- Amniotic Fluid Index (AFI): Adequate.\n- Fetal Biometry (BPD, FL, AC): Appropriate for gestational age.',
    defaultImpression: 'Single viable intrauterine pregnancy.',
    defaultRecommendations: 'Routine antenatal follow-up.',
  },
  {
    id: 'doppler_color',
    name: 'دوبلر ملون على الأوعية الدموية (Color Doppler)',
    nameEn: 'Color Doppler Study',
    modality: 'Doppler',
    defaultFindings:
      '- Normal patency and compressibility of examined venous/arterial segments.\n- Normal triphasic/phasic spectral waveform and peak systolic velocity.\n- No evidence of deep venous thrombosis (DVT) or significant stenosis.',
    defaultImpression: 'Normal Color Doppler study.',
    defaultRecommendations: 'Clinical correlation advised.',
  },
  {
    id: 'ct_brain',
    name: 'أشعة مقطعية على المخ (CT Brain)',
    nameEn: 'CT Brain (Non-Contrast)',
    modality: 'CT',
    defaultFindings:
      '- Cerebral parenchyma shows normal grey-white matter differentiation.\n- No acute intracranial hemorrhage, mass effect, or midline shift.\n- Ventricular system and basal cisterns are normal in size and configuration.\n- Calvarium and paranasal sinuses appear intact.',
    defaultImpression: 'No acute intracranial abnormality.',
    defaultRecommendations: 'Correlate with clinical presentation.',
  },
  {
    id: 'mri_spine',
    name: 'رنين مغناطيسي على الفقرات (MRI Spine)',
    nameEn: 'MRI Spine',
    modality: 'MRI',
    defaultFindings:
      '- Normal vertebral alignment and marrow signal intensity.\n- Intervertebral discs show preserved height and hydration.\n- No significant disc herniation, spinal canal stenosis, or nerve root compression.',
    defaultImpression: 'Unremarkable MRI Spine study.',
    defaultRecommendations: 'Orthopedic / Neurosurgery correlation if symptoms persist.',
  },
]

export function evaluateLabFlag(
  rawValue: string,
  referenceRange?: string,
): { flag: LabResultRow['flag']; critical: boolean } {
  const num = Number.parseFloat(String(rawValue || '').replace(/,/g, '').trim())
  if (!Number.isFinite(num) || !referenceRange) return { flag: 'normal', critical: false }
  const rangeMatch = referenceRange.match(/(-?\d+(?:\.\d+)?)\s*[-–to]+\s*(-?\d+(?:\.\d+)?)/i)
  if (!rangeMatch) return { flag: 'normal', critical: false }
  const min = Number.parseFloat(rangeMatch[1])
  const max = Number.parseFloat(rangeMatch[2])
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { flag: 'normal', critical: false }
  if (num < min) {
    const critical = min > 0 && num <= min * 0.6
    return { flag: critical ? 'critical' : 'low', critical }
  }
  if (num > max) {
    const critical = max > 0 && num >= max * 1.6
    return { flag: critical ? 'critical' : 'high', critical }
  }
  return { flag: 'normal', critical: false }
}

export interface MasterCatalogItem {
  code: string
  name: string
  nameEn: string
  category: 'lab' | 'radiology'
  modality?: 'X-Ray' | 'Ultrasound' | 'Doppler' | 'CT' | 'MRI' | 'Echo' | 'Panorama'
  sampleType: string
  price: number
  expectedDuration: string
  requiresFasting?: boolean
  prepInstructions?: string
  specialties: string[]
}

export interface SpecialtyCatalogPreset {
  id: string
  name: string
  description: string
  icon: string
}

export const SPECIALTY_CATALOG_PRESETS: SpecialtyCatalogPreset[] = [
  { id: 'general', name: 'التحاليل والأشعة الأساسية الشاملة', description: 'صورة دم، وظائف كبد وكلى، سكر، دهون، بول، أشعة صدر وسونار بطن', icon: '🩺' },
  { id: 'internal', name: 'الباطنة والجهاز الهضمي والغدد', description: 'جرثومة معدة، أنزيمات بنكرياس، غدة درقية، فيروسات كبدية، سونار', icon: '🫀' },
  { id: 'obgyn', name: 'النساء والتوليد والحمل', description: 'هرمونات خصوبة، حمل رقمي، تورش، سونار حمل ومتابعة تبويض', icon: '🤰' },
  { id: 'pediatrics', name: 'طب الأطفال وحديثي الولادة', description: 'صفراء، التهاب، كالسيوم، فيتامين د، أشعة صدر، سونار مخ', icon: '👶' },
  { id: 'cardiology', name: 'القلب والأوعية الدموية', description: 'تروبونين، سيولة، دهون، إيكو على القلب، رسم قلب، دوبلر أوعية', icon: '❤️' },
  { id: 'orthopedics', name: 'العظام والمفاصل والعمود الفقري', description: 'أملاح، روماتويد، فيتامين د، أشعة عادية، رنين مفاصل وفقرات، هشاشة', icon: '🦴' },
  { id: 'urology', name: 'المسالك البولية والكلى', description: 'مزرعة بول، سائل منوي، دلالات أورام بروستاتا، سونار كلى ومثانة', icon: '💧' },
  { id: 'radiology_all', name: 'باقة الأشعة التشخيصية الشاملة', description: 'أشعة عادية، سونار، دوبلر، إيكو، مقطعية، رنين مغناطيسي، بانوراما', icon: '📡' },
]

export const MASTER_LAB_AND_RADIOLOGY_CATALOG: MasterCatalogItem[] = [
  // General & Core Lab
  { code: 'CBC', name: 'صورة دم كاملة (CBC)', nameEn: 'Complete Blood Count', category: 'lab', sampleType: 'دم (EDTA)', price: 150, expectedDuration: '2 ساعة', specialties: ['general', 'internal', 'pediatrics', 'obgyn', 'cardiology'] },
  { code: 'LFT', name: 'وظائف كبد كاملة (ALT, AST, Bilirubin, Albumin)', nameEn: 'Liver Function Tests', category: 'lab', sampleType: 'دم (Serum)', price: 280, expectedDuration: '4 ساعات', specialties: ['general', 'internal'] },
  { code: 'KFT', name: 'وظائف كلى كاملة (Creatinine, Urea, Uric Acid)', nameEn: 'Kidney Function Tests', category: 'lab', sampleType: 'دم (Serum)', price: 220, expectedDuration: '4 ساعات', specialties: ['general', 'internal', 'urology', 'cardiology'] },
  { code: 'LIPID', name: 'دهون كاملة وكوليسترول (Lipid Profile)', nameEn: 'Lipid Profile', category: 'lab', sampleType: 'دم (صائم 12 ساعة)', price: 260, expectedDuration: '4 ساعات', requiresFasting: true, prepInstructions: 'صيام 12 ساعة عن الطعام مع شرب الماء فقط', specialties: ['general', 'internal', 'cardiology'] },
  { code: 'FBS', name: 'سكر صائم (Fasting Blood Glucose)', nameEn: 'Fasting Blood Sugar', category: 'lab', sampleType: 'دم (صائم 8 ساعات)', price: 80, expectedDuration: '1 ساعة', requiresFasting: true, prepInstructions: 'صيام 8 ساعات', specialties: ['general', 'internal'] },
  { code: 'PPBS', name: 'سكر فاطر بعد الأكل بساعتين', nameEn: '2h Post-Prandial Glucose', category: 'lab', sampleType: 'دم', price: 80, expectedDuration: '1 ساعة', specialties: ['general', 'internal'] },
  { code: 'HBA1C', name: 'سكر تراكمي (HbA1c)', nameEn: 'Glycated Hemoglobin', category: 'lab', sampleType: 'دم (EDTA)', price: 200, expectedDuration: '4 ساعات', specialties: ['general', 'internal', 'cardiology'] },
  { code: 'TSH', name: 'هرمون الغدة الدرقية (TSH)', nameEn: 'Thyroid Stimulating Hormone', category: 'lab', sampleType: 'دم (Serum)', price: 180, expectedDuration: '6 ساعات', specialties: ['general', 'internal', 'obgyn'] },
  { code: 'THYROID', name: 'وظائف الغدة الدرقية كاملة (TSH, FT3, FT4)', nameEn: 'Full Thyroid Panel', category: 'lab', sampleType: 'دم (Serum)', price: 420, expectedDuration: '6 ساعات', specialties: ['internal', 'obgyn'] },
  { code: 'URINE', name: 'تحليل بول كامل (Urine Analysis)', nameEn: 'Complete Urine Analysis', category: 'lab', sampleType: 'بول', price: 90, expectedDuration: '2 ساعة', specialties: ['general', 'urology', 'pediatrics', 'obgyn'] },
  { code: 'STOOL', name: 'تحليل براز كامل (Stool Analysis)', nameEn: 'Stool Analysis', category: 'lab', sampleType: 'براز', price: 90, expectedDuration: '2 ساعة', specialties: ['general', 'internal', 'pediatrics'] },
  { code: 'CRP', name: 'بروتين سي التفاعلي (CRP Quantitative)', nameEn: 'Quantitative CRP', category: 'lab', sampleType: 'دم (Serum)', price: 160, expectedDuration: '3 ساعات', specialties: ['general', 'pediatrics', 'orthopedics', 'internal'] },
  { code: 'ESR', name: 'سرعة ترسيب الدم (ESR)', nameEn: 'Erythrocyte Sedimentation Rate', category: 'lab', sampleType: 'دم (Citrate)', price: 90, expectedDuration: '2 ساعة', specialties: ['general', 'orthopedics', 'internal'] },
  { code: 'VITD', name: 'فيتامين د (Vitamin D 25-OH)', nameEn: 'Vitamin D Total', category: 'lab', sampleType: 'دم (Serum)', price: 480, expectedDuration: '24 ساعة', specialties: ['general', 'orthopedics', 'pediatrics', 'obgyn'] },
  { code: 'VITB12', name: 'فيتامين ب12 (Vitamin B12)', nameEn: 'Vitamin B12', category: 'lab', sampleType: 'دم (Serum)', price: 380, expectedDuration: '24 ساعة', specialties: ['general', 'internal'] },
  { code: 'FERRITIN', name: 'مخزون الحديد (Serum Ferritin)', nameEn: 'Serum Ferritin', category: 'lab', sampleType: 'دم (Serum)', price: 290, expectedDuration: '6 ساعات', specialties: ['general', 'obgyn', 'pediatrics'] },
  { code: 'IRON', name: 'حديد بالدم + TIBC', nameEn: 'Serum Iron & TIBC', category: 'lab', sampleType: 'دم (Serum)', price: 240, expectedDuration: '6 ساعات', specialties: ['internal', 'pediatrics'] },

  // Internal Medicine & GI
  { code: 'HPYLORI_AG', name: 'جرثومة المعدة بالبراز (H. Pylori Stool Ag)', nameEn: 'H. Pylori Stool Antigen', category: 'lab', sampleType: 'براز', price: 250, expectedDuration: '4 ساعات', specialties: ['internal'] },
  { code: 'AMYLASE', name: 'أنزيم الأميليز (Serum Amylase)', nameEn: 'Serum Amylase', category: 'lab', sampleType: 'دم (Serum)', price: 180, expectedDuration: '4 ساعات', specialties: ['internal'] },
  { code: 'LIPASE', name: 'أنزيم الليبيز (Serum Lipase)', nameEn: 'Serum Lipase', category: 'lab', sampleType: 'دم (Serum)', price: 220, expectedDuration: '4 ساعات', specialties: ['internal'] },
  { code: 'HCV_AB', name: 'أجسام مضادة لفيروس سي (HCV Ab)', nameEn: 'Hepatitis C Antibody', category: 'lab', sampleType: 'دم (Serum)', price: 180, expectedDuration: '4 ساعات', specialties: ['internal'] },
  { code: 'HBS_AG', name: 'مستضد فيروس بي (HBsAg)', nameEn: 'Hepatitis B Surface Antigen', category: 'lab', sampleType: 'دم (Serum)', price: 180, expectedDuration: '4 ساعات', specialties: ['internal', 'obgyn'] },
  { code: 'ELEC', name: 'أملاح الدم (Na, K, Cl)', nameEn: 'Serum Electrolytes', category: 'lab', sampleType: 'دم (Serum)', price: 200, expectedDuration: '3 ساعات', specialties: ['internal', 'cardiology', 'urology'] },

  // OBGYN
  { code: 'BHCG', name: 'اختبار حمل رقمي بالدم (Beta-hCG Quantitative)', nameEn: 'Quantitative Beta-hCG', category: 'lab', sampleType: 'دم (Serum)', price: 220, expectedDuration: '3 ساعات', specialties: ['obgyn'] },
  { code: 'PROLACTIN', name: 'هرمون اللبن (Prolactin)', nameEn: 'Serum Prolactin', category: 'lab', sampleType: 'دم (Serum)', price: 220, expectedDuration: '6 ساعات', specialties: ['obgyn'] },
  { code: 'FSH_LH', name: 'هرمونات التبويض (FSH & LH)', nameEn: 'FSH & LH', category: 'lab', sampleType: 'دم (Serum)', price: 360, expectedDuration: '6 ساعات', specialties: ['obgyn'] },
  { code: 'AMH', name: 'مخزون المبيض (AMH)', nameEn: 'Anti-Mullerian Hormone', category: 'lab', sampleType: 'دم (Serum)', price: 750, expectedDuration: '24 ساعة', specialties: ['obgyn'] },
  { code: 'TORCH', name: 'تحليل التورش للحمل (TORCH IgG/IgM)', nameEn: 'TORCH Panel', category: 'lab', sampleType: 'دم (Serum)', price: 950, expectedDuration: '24 ساعة', specialties: ['obgyn'] },
  { code: 'RH_GROUP', name: 'فصيلة الدم وعامل ريساس (ABO & Rh)', nameEn: 'Blood Grouping & Rh', category: 'lab', sampleType: 'دم (EDTA)', price: 90, expectedDuration: '1 ساعة', specialties: ['obgyn', 'general'] },

  // Pediatrics
  { code: 'BILIRUBIN_NB', name: 'صفراء حديثي الولادة (Total & Direct Bilirubin)', nameEn: 'Neonatal Bilirubin', category: 'lab', sampleType: 'دم', price: 130, expectedDuration: '2 ساعة', specialties: ['pediatrics'] },
  { code: 'CA_TOTAL', name: 'كالسيوم كلي ومتأين (Calcium Total & Ionized)', nameEn: 'Total & Ionized Calcium', category: 'lab', sampleType: 'دم (Serum)', price: 190, expectedDuration: '3 ساعات', specialties: ['pediatrics', 'orthopedics'] },
  { code: 'ASOT', name: 'ميكروب سبحي (ASOT)', nameEn: 'Anti-Streptolysin O Titer', category: 'lab', sampleType: 'دم (Serum)', price: 140, expectedDuration: '3 ساعات', specialties: ['pediatrics'] },

  // Cardiology
  { code: 'TROPONIN', name: 'تروبونين للقلب (Troponin I)', nameEn: 'Cardiac Troponin I', category: 'lab', sampleType: 'دم (Serum)', price: 380, expectedDuration: '1 ساعة', specialties: ['cardiology'] },
  { code: 'DDIMER', name: 'تحليل الجلطات (D-Dimer)', nameEn: 'D-Dimer Quantitative', category: 'lab', sampleType: 'دم (Citrate)', price: 420, expectedDuration: '2 ساعة', specialties: ['cardiology', 'internal'] },
  { code: 'COAG', name: 'سيولة الدم كاملة (PT, INR, PTT)', nameEn: 'Coagulation Profile', category: 'lab', sampleType: 'دم (Citrate)', price: 210, expectedDuration: '2 ساعة', specialties: ['cardiology', 'general'] },

  // Orthopedics
  { code: 'RF', name: 'معامل الروماتويد (Rheumatoid Factor)', nameEn: 'Rheumatoid Factor', category: 'lab', sampleType: 'دم (Serum)', price: 160, expectedDuration: '4 ساعات', specialties: ['orthopedics'] },
  { code: 'URIC', name: 'حمض البوليك / النقرس (Uric Acid)', nameEn: 'Serum Uric Acid', category: 'lab', sampleType: 'دم (Serum)', price: 95, expectedDuration: '2 ساعة', specialties: ['orthopedics', 'urology'] },
  { code: 'ALK_PHOS', name: 'الفوسفاتاز القلوي للعظام (ALP)', nameEn: 'Alkaline Phosphatase', category: 'lab', sampleType: 'دم (Serum)', price: 120, expectedDuration: '3 ساعات', specialties: ['orthopedics', 'internal'] },

  // Urology
  { code: 'URINE_CULTURE', name: 'مزرعة بول وحساسية مضادات حيوية', nameEn: 'Urine Culture & Sensitivity', category: 'lab', sampleType: 'بول (عبوة معقمة)', price: 240, expectedDuration: '48 ساعة', specialties: ['urology', 'obgyn'] },
  { code: 'SEMEN', name: 'تحليل السائل المنوي (Semen Analysis)', nameEn: 'Semen Analysis', category: 'lab', sampleType: 'عينة خاصة', price: 260, expectedDuration: '4 ساعات', prepInstructions: 'امتناع 3-5 أيام قبل العينة', specialties: ['urology'] },
  { code: 'PSA', name: 'دلالات أورام البروستاتا (Total & Free PSA)', nameEn: 'PSA Total & Free', category: 'lab', sampleType: 'دم (Serum)', price: 450, expectedDuration: '6 ساعات', specialties: ['urology'] },

  // Radiology Scans
  { code: 'XR_CHEST', name: 'أشعة عادية على الصدر (Chest X-Ray PA)', nameEn: 'Chest X-Ray', category: 'radiology', modality: 'X-Ray', sampleType: 'أشعة عادية', price: 220, expectedDuration: '30 دقيقة', specialties: ['general', 'pediatrics', 'cardiology', 'radiology_all'] },
  { code: 'XR_SPINE', name: 'أشعة عادية على الفقرات (Spine X-Ray)', nameEn: 'Spine X-Ray AP/Lat', category: 'radiology', modality: 'X-Ray', sampleType: 'أشعة عادية', price: 280, expectedDuration: '30 دقيقة', specialties: ['orthopedics', 'radiology_all'] },
  { code: 'XR_KNEE', name: 'أشعة عادية على الركبة والمفاصل (Joint X-Ray)', nameEn: 'Knee/Joint X-Ray', category: 'radiology', modality: 'X-Ray', sampleType: 'أشعة عادية', price: 250, expectedDuration: '30 دقيقة', specialties: ['orthopedics', 'radiology_all'] },
  { code: 'XR_KUB', name: 'أشعة عادية على المسالك البولية (KUB X-Ray)', nameEn: 'KUB X-Ray', category: 'radiology', modality: 'X-Ray', sampleType: 'أشعة عادية', price: 240, expectedDuration: '30 دقيقة', specialties: ['urology', 'radiology_all'] },
  { code: 'US_ABDPELV', name: 'سونار على البطن والحوض (Abdominal & Pelvic US)', nameEn: 'Abdominal & Pelvic US', category: 'radiology', modality: 'Ultrasound', sampleType: 'موجات فوق صوتية', price: 320, expectedDuration: '30 دقيقة', requiresFasting: true, prepInstructions: 'صيام 6 ساعات وشرب ماء لملء المثانة', specialties: ['general', 'internal', 'urology', 'radiology_all'] },
  { code: 'US_OB', name: 'سونار متابعة الحمل والجنين (Obstetric US)', nameEn: 'Obstetric Ultrasound', category: 'radiology', modality: 'Ultrasound', sampleType: 'موجات فوق صوتية', price: 300, expectedDuration: '30 دقيقة', specialties: ['obgyn', 'radiology_all'] },
  { code: 'US_PELVIC', name: 'سونار على الحوض والرحم والمبايض (Pelvic US)', nameEn: 'Pelvic Ultrasound', category: 'radiology', modality: 'Ultrasound', sampleType: 'موجات فوق صوتية', price: 300, expectedDuration: '30 دقيقة', specialties: ['obgyn', 'radiology_all'] },
  { code: 'DOP_CAROTID', name: 'دوبلر ملون على الشرايين أو الأوردة (Color Doppler)', nameEn: 'Color Doppler Study', category: 'radiology', modality: 'Doppler', sampleType: 'دوبلر ملون', price: 480, expectedDuration: '45 دقيقة', specialties: ['cardiology', 'internal', 'urology', 'radiology_all'] },
  { code: 'ECHO_HEART', name: 'إيكو على القلب بالموجات الصوتية (Echocardiogram)', nameEn: 'Transthoracic Echo', category: 'radiology', modality: 'Echo', sampleType: 'إيكو القلب', price: 650, expectedDuration: '45 دقيقة', specialties: ['cardiology', 'radiology_all'] },
  { code: 'CT_BRAIN', name: 'أشعة مقطعية على المخ (CT Brain)', nameEn: 'CT Brain', category: 'radiology', modality: 'CT', sampleType: 'أشعة مقطعية', price: 850, expectedDuration: '2 ساعة', specialties: ['internal', 'pediatrics', 'radiology_all'] },
  { code: 'CT_CHEST', name: 'أشعة مقطعية على الصدر (CT Chest)', nameEn: 'CT Chest', category: 'radiology', modality: 'CT', sampleType: 'أشعة مقطعية', price: 950, expectedDuration: '2 ساعة', specialties: ['internal', 'cardiology', 'radiology_all'] },
  { code: 'MRI_SPINE', name: 'رنين مغناطيسي على الفقرات (MRI Spine)', nameEn: 'MRI Spine', category: 'radiology', modality: 'MRI', sampleType: 'رنين مغناطيسي', price: 1650, expectedDuration: '3 ساعات', specialties: ['orthopedics', 'radiology_all'] },
  { code: 'MRI_KNEE', name: 'رنين مغناطيسي على الركبة (MRI Knee)', nameEn: 'MRI Knee', category: 'radiology', modality: 'MRI', sampleType: 'رنين مغناطيسي', price: 1550, expectedDuration: '3 ساعات', specialties: ['orthopedics', 'radiology_all'] },
  { code: 'PANORAMA', name: 'أشعة بانوراما على الفك والأسنان (Dental Panorama)', nameEn: 'Dental Panoramic X-Ray', category: 'radiology', modality: 'Panorama', sampleType: 'بانوراما', price: 280, expectedDuration: '20 دقيقة', specialties: ['radiology_all'] },
]

export function searchMasterCatalog(
  query: string,
  category?: 'lab' | 'radiology',
): MasterCatalogItem[] {
  const q = String(query || '').trim().toLowerCase()
  return MASTER_LAB_AND_RADIOLOGY_CATALOG.filter((item) => {
    if (category && item.category !== category) return false
    if (!q) return true
    return (
      item.name.toLowerCase().includes(q) ||
      item.nameEn.toLowerCase().includes(q) ||
      item.code.toLowerCase().includes(q) ||
      (item.modality && item.modality.toLowerCase().includes(q))
    )
  })
}
