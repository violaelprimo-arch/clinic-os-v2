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
