import { before, after, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'

let env
before(async () => {
  const [hostname, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8789').split(':')
  env = await initializeTestEnvironment({
    projectId: 'demo-clinic-access-tests',
    firestore: {
      host: hostname,
      port: Number(port),
      rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8'),
    },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'clinics/clinicA'), {
      slug: 'clinic-a',
      clinicName: 'Clinic A',
      isActive: true,
      hiddenSections: ['settings.security'],
      expirationDate: '2027-12-31',
    })
    await setDoc(doc(db, 'clinics/clinicStopped'), {
      slug: 'stopped',
      clinicName: 'Stopped Clinic',
      isActive: false,
    })
    await setDoc(doc(db, 'branches/branchA'), {
      clinic_id: 'clinicA', clinicId: 'clinicA',
      name: 'Registered Branch', isMain: true, isOpen: true,
    })
    await setDoc(doc(db, 'appointments/apptA'), {
      clinic_id: 'clinicA', patientName: 'Test', status: 'waiting',
    })
    await setDoc(doc(db, 'appointments/apptStopped'), {
      clinic_id: 'clinicStopped', patientName: 'History', status: 'completed',
    })
    await setDoc(doc(db, 'prescriptions/rxA'), {
      clinic_id: 'clinicA', patientName: 'Test', date: '2026-11-09',
    })
    await setDoc(doc(db, 'appointments/apptMoney'), {
      clinic_id: 'clinicA', patientName: 'Test', status: 'waiting',
      price: 300, paymentStatus: 'pending', paidAmount: 0,
    })
    await setDoc(doc(db, 'invoices/invA'), {
      clinic_id: 'clinicA', amount: 300, paymentStatus: 'pending',
    })
    await setDoc(doc(db, 'services/svcA'), {
      clinic_id: 'clinicA', name: 'Consultation', price: 300,
    })
    // Never reactivated by any test (clinicStopped is reactivated by the owner test).
    await setDoc(doc(db, 'clinics/clinicSuspended'), {
      slug: 'suspended', clinicName: 'Suspended Clinic', isActive: false,
    })
    await setDoc(doc(db, 'services/svcSuspended'), {
      clinic_id: 'clinicSuspended', name: 'Consultation', price: 200,
    })
    await setDoc(doc(db, 'patient_accounts/stoppedPatient'), {
      clinic_id: 'clinicStopped', phone: '01000000000',
    })
  })
})
after(async () => { await env?.cleanup() })

const authDb = (clinicId, uid = 'doctor-1', clinicRole = 'doctor') =>
  env.authenticatedContext(uid, { clinicId, clinic_id: clinicId, clinicRole }).firestore()

const ownerDb = () =>
  env.authenticatedContext('real-owner', {
    platformOwner: true, ownerEmail: 'yallacodex@gmail.com',
    ownerUid: 'real-owner', email_verified: true,
  }).firestore()

test('public visitors cannot read, list or write appointments, prescriptions or patient accounts', async () => {
  const db = env.unauthenticatedContext().firestore()
  await assertFails(getDoc(doc(db, 'appointments/apptA')))
  await assertFails(getDocs(collection(db, 'appointments')))
  await assertFails(getDoc(doc(db, 'patient_accounts/stoppedPatient')))
  await assertFails(getDocs(collection(db, 'patient_accounts')))
  await assertFails(setDoc(doc(db, 'patient_accounts/anonymousFake'), {
    clinic_id: 'clinicA', phone: '01012345678', passwordHash: 'forged'
  }))
  await assertFails(getDoc(doc(db, 'prescriptions/rxA')))
  await assertFails(getDocs(collection(db, 'prescriptions')))
  await assertFails(setDoc(doc(db, 'appointments/forged'), {
    clinic_id: 'clinicA', patientName: 'Forged',
  }))
  await assertFails(setDoc(doc(db, 'clinic_daily_counters/forged'), {
    clinicId: 'clinicA', lastQueueNumber: 99999,
  }))
  await assertFails(setDoc(doc(db, 'branches/forged'), {
    clinic_id: 'clinicA', name: 'Fake Branch',
  }))
})

test('active doctor can only read and write own clinic appointments', async () => {
  const dbA = authDb('clinicA')
  await assertFails(getDoc(doc(dbA, 'clinics/clinicA'))) // hashes must never reach the browser
  await assertSucceeds(getDoc(doc(dbA, 'appointments/apptA')))
  await assertFails(getDoc(doc(dbA, 'appointments/apptStopped')))
})

test('active doctor can operate own branch, but cannot rewrite its identity or make another main', async () => {
  const db = authDb('clinicA')
  await assertSucceeds(updateDoc(doc(db, 'branches/branchA'), { isOpen: false }))
  await assertSucceeds(updateDoc(doc(db, 'branches/branchA'), { isOpen: true }))
  await assertFails(updateDoc(doc(db, 'branches/branchA'), { name: 'Hijacked Name' }))
  await assertFails(updateDoc(doc(db, 'branches/branchA'), { isMain: false }))
  await assertFails(deleteDoc(doc(db, 'branches/branchA')))
  await assertFails(setDoc(doc(db, 'branches/forgedDoctor'), {
    clinic_id: 'clinicA', name: 'Unauthorized New Branch',
  }))
})

test('assistant can access a tenant queue but cannot author or alter a prescription', async () => {
  const db = authDb('clinicA', 'assistant-1', 'assistant')
  await assertSucceeds(getDoc(doc(db, 'appointments/apptA')))
  await assertFails(updateDoc(doc(db, 'prescriptions/rxA'), { patientName: 'Forged Rx' }))
  await assertFails(setDoc(doc(db, 'prescriptions/forgedRx'), {
    clinic_id: 'clinicA', patientName: 'Forged',
  }))
})

test('tenant cannot grant themselves owner features or change subscription', async () => {
  const db = authDb('clinicA')
  await assertSucceeds(updateDoc(doc(db, 'clinics/clinicA'), {
    hiddenProtocolIds: ['rx-1'], aiKnowledge: [{ role: 'user', content: 'x' }],
  }))
  // Everything else on the clinic document goes through the server API.
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { clinicName: 'Updated Clinic Name' }))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { isActive: false }))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { expirationDate: '2099-01-01' }))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { hiddenSections: [] }))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { allowFinance: true }))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { doctorPasswordHash: 'fake' }))

  // Reset codes are sent to doctorPhone: an assistant must not be able to redirect them.
  const assistant = authDb('clinicA', 'assistant-1', 'assistant')
  await assertFails(updateDoc(doc(assistant, 'clinics/clinicA'), { doctorPhone: '01000000001' }))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { doctorPhone: '01000000001' }))
  // An assistant must not raise their own rights or redirect patient payments.
  for (const change of [
    { assistants: [] }, { labAccounts: [] }, { assistantPermissions: ['finance'] }, { patientPrivacy: {} },
    { walletNumber: '01000000001' }, { instapayHandle: 'x@instapay' }, { aiResponsesLimit: 99999 },
    { allowLab: true }, { featurePermissions: { lab: true } }, { primaryColor: '</style>' },
  ]) await assertFails(updateDoc(doc(assistant, 'clinics/clinicA'), change))
  await assertFails(updateDoc(doc(db, 'clinics/clinicA'), { resetPasswordOtpHashed: 'x' }))
})

test('clinic scope cannot be switched by claiming another clinic ID in the payload', async () => {
  const db = authDb('clinicA')
  await assertFails(updateDoc(doc(db, 'clinics/clinicStopped'), {
    clinicName: 'Wrong Tenant',
  }))
  await assertFails(updateDoc(doc(db, 'appointments/apptStopped'), {
    status: 'deleted',
  }))
})

test('stopped doctor can read existing records, but cannot perform any write', async () => {
  const db = authDb('clinicStopped', 'doctor-stopped')
  // Patient account identities must not be readable by clinic staff through
  // Firestore client rules. Appointment history stays readable in read-only mode.
  await assertFails(getDoc(doc(db, 'patient_accounts/stoppedPatient')))
  await assertSucceeds(getDoc(doc(db, 'appointments/apptStopped')))
  await assertFails(updateDoc(doc(db, 'clinics/clinicStopped'), {
    clinicName: 'After Stop',
  }))
  await assertFails(updateDoc(doc(db, 'appointments/apptStopped'), {
    status: 'waiting',
  }))
  await assertFails(setDoc(doc(db, 'clinic_daily_counters/blocked'), {
    clinicId: 'clinicStopped', lastQueueNumber: 1,
  }))
})

test('verified owner can manage and reactivate clinics and register branches', async () => {
  const db = ownerDb()
  await assertSucceeds(updateDoc(doc(db, 'clinics/clinicStopped'), { isActive: true }))
  await assertSucceeds(setDoc(doc(db, 'branches/ownerNew'), {
    clinic_id: 'clinicStopped', clinicId: 'clinicStopped',
    name: 'New Clinic Location', isOpen: false, isMain: true,
  }))
})


test('tenant cannot move existing appointments into another clinic', async () => {
  await assertFails(updateDoc(doc(authDb('clinicA'), 'appointments/apptA'), { clinic_id: 'clinicStopped' }))
})
test('credential version changes revoke old Firestore sessions', async () => {
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'clinics/clinicA'), { credentialsVersion: 7 }))
  await assertFails(getDoc(doc(authDb('clinicA'), 'appointments/apptA')))
  const current = env.authenticatedContext('new-session', { clinic_id: 'clinicA', clinicRole: 'doctor', credentialsVersion: 7 }).firestore()
  await assertSucceeds(getDoc(doc(current, 'appointments/apptA')))
  await assertFails(updateDoc(doc(current, 'clinics/clinicA'), { credentialsVersion: 0 }))
  await env.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), 'clinics/clinicA'), { credentialsVersion: 0 }))
})

const assistantDb = (clinicId) => authDb(clinicId, 'assistant-1', 'assistant')

test('invoices: doctor creates in own clinic; assistant, other tenants and stopped clinics cannot', async () => {
  await assertSucceeds(setDoc(doc(authDb('clinicA'), 'invoices/newDoctorInv'), {
    clinic_id: 'clinicA', amount: 150,
  }))
  await assertFails(setDoc(doc(assistantDb('clinicA'), 'invoices/newAssistantInv'), {
    clinic_id: 'clinicA', amount: 150,
  }))
  await assertFails(setDoc(doc(authDb('clinicA'), 'invoices/crossTenantInv'), {
    clinic_id: 'clinicStopped', amount: 150,
  }))
  await assertFails(setDoc(doc(authDb('clinicSuspended', 'doctor-suspended'), 'invoices/stoppedInv'), {
    clinic_id: 'clinicSuspended', amount: 150,
  }))
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'invoices/anonInv'), {
    clinic_id: 'clinicA', amount: 150,
  }))
})

test('invoices: doctor updates own clinic invoice but cannot move it; only owner deletes', async () => {
  await assertSucceeds(updateDoc(doc(authDb('clinicA'), 'invoices/invA'), { paymentStatus: 'paid' }))
  await assertFails(updateDoc(doc(authDb('clinicA'), 'invoices/invA'), { clinic_id: 'clinicStopped' }))
  await assertFails(updateDoc(doc(assistantDb('clinicA'), 'invoices/invA'), { amount: 1 }))
  await assertFails(deleteDoc(doc(authDb('clinicA'), 'invoices/invA')))
  await assertSucceeds(getDoc(doc(assistantDb('clinicA'), 'invoices/invA')))
  await assertFails(getDoc(doc(authDb('clinicSuspended', 'doctor-suspended'), 'invoices/invA')))
  await assertSucceeds(setDoc(doc(ownerDb(), 'invoices/ownerInv'), { clinic_id: 'clinicA', amount: 1 }))
  await assertSucceeds(deleteDoc(doc(ownerDb(), 'invoices/ownerInv')))
})

test('services: doctor manages own clinic prices; assistant, other tenants and stopped clinics cannot', async () => {
  await assertSucceeds(setDoc(doc(authDb('clinicA'), 'services/newSvc'), {
    clinic_id: 'clinicA', name: 'Follow-up', price: 100,
  }))
  await assertSucceeds(updateDoc(doc(authDb('clinicA'), 'services/svcA'), { price: 350 }))
  await assertFails(updateDoc(doc(authDb('clinicA'), 'services/svcA'), { clinic_id: 'clinicStopped' }))
  await assertFails(setDoc(doc(assistantDb('clinicA'), 'services/assistantSvc'), {
    clinic_id: 'clinicA', name: 'Fake', price: 1,
  }))
  await assertFails(updateDoc(doc(assistantDb('clinicA'), 'services/svcA'), { price: 1 }))
  await assertFails(setDoc(doc(authDb('clinicA'), 'services/crossTenantSvc'), {
    clinic_id: 'clinicStopped', name: 'Fake', price: 1,
  }))
  await assertFails(updateDoc(doc(authDb('clinicA'), 'services/svcSuspended'), { price: 1 }))
  await assertFails(updateDoc(doc(authDb('clinicSuspended', 'doctor-suspended'), 'services/svcSuspended'), { price: 1 }))
  await assertFails(deleteDoc(doc(assistantDb('clinicA'), 'services/svcA')))
  await assertSucceeds(deleteDoc(doc(authDb('clinicA'), 'services/newSvc')))
  await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), 'services/svcA')))
})

test('appointments: assistant may record vitals and residence but not financial, clinical or queue fields', async () => {
  const db = assistantDb('clinicA')
  await assertSucceeds(updateDoc(doc(db, 'appointments/apptMoney'), {
    vitalSigns: { heartRate: 80, recordedAt: '2026-12-11T10:00:00.000Z' },
  }))
  await assertSucceeds(updateDoc(doc(db, 'appointments/apptMoney'), {
    address: 'Area', city: 'City', patientResidenceSnapshot: null,
  }))
  await assertSucceeds(updateDoc(doc(db, 'appointments/apptMoney'), {
    fivePatientsAlertSent: true, fivePatientsAlertSentAt: '2026-12-11T10:00:00.000Z',
  }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { price: 0 }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { paymentStatus: 'paid' }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { paidAmount: 300 }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { discount: 300 }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { diagnosis: 'Forged' }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { status: 'completed' }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), {
    vitalSigns: { heartRate: 90 }, price: 0,
  }))
})

test('appointments: doctor may add diagnosis but financial fields stay server-only', async () => {
  const db = authDb('clinicA')
  await assertSucceeds(updateDoc(doc(db, 'appointments/apptMoney'), { diagnosis: 'Common cold' }))
  await assertSucceeds(updateDoc(doc(db, 'appointments/apptMoney'), {
    vitalSigns: { heartRate: 72 },
  }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { price: 0 }))
  await assertFails(updateDoc(doc(db, 'appointments/apptMoney'), { paymentStatus: 'paid' }))
  await assertFails(updateDoc(doc(authDb('clinicSuspended', 'doctor-suspended'), 'appointments/apptMoney'), {
    diagnosis: 'Other tenant',
  }))
  await assertSucceeds(updateDoc(doc(ownerDb(), 'appointments/apptMoney'), { paymentStatus: 'paid' }))
})
