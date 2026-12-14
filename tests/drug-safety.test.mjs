import test from 'node:test'
import assert from 'node:assert/strict'
import { checkDrugSafety, patientAllergyClasses, drugAllergyClasses } from '../src/lib/drug-safety.ts'

const ctx = (allergies, currentDrugs = []) => ({ allergies, currentDrugs, isRtl: true })

test('penicillin allergy flags Hibiotic by trade name and by active ingredient', () => {
  const byIngredient = checkDrugSafety({ name: 'hibiotic 1 gm 16 tab', nameAr: 'هاي بيوتك 1جم', ingredient: 'Amoxicillin + Clavulanic Acid' }, ctx('بنسلين'))
  assert.equal(byIngredient.allergy?.severity, 'major')
  assert.equal(byIngredient.allergy?.classId, 'penicillin')
  assert.ok(byIngredient.allergy.alternatives.some((a) => a.search === 'azithromycin'))
  const byIngredientOnly = checkDrugSafety({ name: 'Some new brand', ingredient: 'Amoxicillin' }, ctx('Penicillin allergy'))
  assert.equal(byIngredientOnly.allergy?.classId, 'penicillin')
})

test('safe drugs and patients without allergies are not flagged', () => {
  assert.equal(checkDrugSafety({ name: 'Zithromax 500mg', ingredient: 'Azithromycin' }, ctx('بنسلين')).allergy, null)
  assert.equal(checkDrugSafety({ name: 'Augmentin 1g', ingredient: 'Amoxicillin' }, ctx('')).allergy, null)
  assert.equal(checkDrugSafety({ name: 'Panadol 500mg', ingredient: 'Paracetamol' }, ctx('اسبرين')).allergy, null)
})

test('cephalosporins get a cross-reaction caution for penicillin allergy', () => {
  const r = checkDrugSafety({ name: 'Zinnat 500mg', ingredient: 'Cefuroxime' }, ctx('بنسلين'))
  assert.equal(r.allergy?.severity, 'moderate')
})

test('alternatives never come from a class the patient is allergic to', () => {
  const r = checkDrugSafety({ name: 'Augmentin', ingredient: 'Amoxicillin' }, ctx('بنسلين و ماكرولايد'))
  assert.ok(r.allergy)
  assert.ok(!r.allergy.alternatives.some((a) => /azithro|clarithro/.test(a.search)))
  assert.ok(r.allergy.alternatives.some((a) => a.search === 'doxycycline'))
})

test('NSAID allergy flags diclofenac and suggests paracetamol; sulfa flags Septrin', () => {
  const r = checkDrugSafety({ name: 'Cataflam 50mg', ingredient: 'Diclofenac Potassium' }, ctx('حساسية من الأسبرين'))
  assert.equal(r.allergy?.classId, 'nsaid')
  assert.equal(r.allergy.alternatives[0].search, 'paracetamol')
  assert.equal(checkDrugSafety({ name: 'Septrin', ingredient: 'Sulfamethoxazole + Trimethoprim' }, ctx('sulfa')).allergy?.classId, 'sulfa')
})

test('interactions with drugs already in the prescription are reported for the candidate', () => {
  const r = checkDrugSafety({ name: 'Brufen 400mg', ingredient: 'Ibuprofen' }, ctx('', ['Marevan 3mg']))
  assert.ok(r.interactions.length >= 1)
  assert.equal(r.interactions[0].severity, 'major')
  assert.equal(checkDrugSafety({ name: 'Panadol', ingredient: 'Paracetamol' }, ctx('', ['Marevan 3mg'])).interactions.length, 0)
})

test('class detection helpers', () => {
  assert.deepEqual(patientAllergyClasses(''), [])
  assert.ok(patientAllergyClasses('بنسلين (Penicillin)').includes('penicillin'))
  assert.ok(drugAllergyClasses('Ciprobay 500 | Ciprofloxacin').includes('quinolone'))
  assert.ok(!drugAllergyClasses('Concor 5mg | Bisoprolol').length)
})
