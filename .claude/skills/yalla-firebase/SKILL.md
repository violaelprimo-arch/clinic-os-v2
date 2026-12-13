---
name: yalla-firebase
description: Use for any Yalla Clinic change that touches Firebase Auth, Firestore data, security rules, indexes, the service account or the emulators (Firebase project clinic-os-d2d1b), including tenant/branch/role isolation reviews and Firestore rules deploy problems.
---

# Yalla Clinic + Firebase

Production project: `clinic-os-d2d1b`. Never use real patient data in tests;
emulator projects use the `demo-*` prefix.

If Firebase Agent Skills or a Firebase MCP server is available in the
session, use it for read-only inspection and docs. Otherwise rely on this
skill, the official docs (firebase.google.com/docs) and the commands below.

## 1. Two ways the app talks to Firebase

**Browser (client SDK)** — `src/lib/firebase.ts`
- `initializeApp` with public web config (`NEXT_PUBLIC_FIREBASE_*`, defaults
  to clinic-os-d2d1b). Exports `auth`, `db`, `storage`.
- Staff log in through `POST /api/auth/login`; the server sets the
  `clinic_session` cookie and returns a Firebase custom token
  (`src/lib/server/firebase-clinic-custom-token.ts`, claims `clinicRole`,
  `clinic_id`, `credentialsVersion`, branch). The admin shell
  (`src/app/clinic/[slug]/admin/layout.tsx`) calls `signInWithCustomToken`.
  Every client read/write is therefore filtered by `firestore.rules`.
- There is no emulator hook in the client. For local audits add a temporary
  `connectFirestoreEmulator/connectAuthEmulator` guarded by
  `NEXT_PUBLIC_AUDIT_EMULATOR=1` and **never commit it**.

**Server (route handlers, Worker, cron)** — `src/lib/server/firebase-rest.ts`
- Firestore REST with a service-account JWT (`FIREBASE_SERVICE_ACCOUNT_JSON`
  or `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`). Bypasses rules, so
  the route itself must enforce tenancy.
- Honors `FIRESTORE_EMULATOR_HOST` (`getFirestoreEmulatorOrigin`).
- Staff authorization: `getCurrentClinicStaff(req, slug)` in
  `src/lib/server/clinic-staff-access.ts` verifies the `clinic_session`
  token, clinic slug, `credentialsVersion`, and for assistants the active
  account + `branchId`. Owner routes use `src/lib/server/owner-access.ts`.
- Queue state is cached in the Durable Object (`queue-room-do.ts`,
  `queue-room-client.ts`); Firestore stays the source of truth.

## 2. Tenancy model to preserve

- Top-level collections keyed by `clinic_id` / `clinicId` (both spellings
  exist in data; read both), branch by `branch_id` / `branchId`.
- Roles: platform owner (custom claims `platformOwner`, verified owner
  email), clinic `doctor` (full clinic), `assistant` (one branch), lab staff
  (lab portal credentials managed by the doctor), patient
  (`patient_accounts`).
- Every server query must filter by the session's `clinicId` and, for
  assistants, by their `branchId`. Never accept `clinicId` from the request
  body without comparing it to the session.
- Rules helpers in `firestore.rules`: `isPlatformOwner`, `isClinicTenant`,
  `isClinicDoctor`, `isClinicWritable`; money/status fields on appointments
  are server-only (see `appointmentStaffFields`/`appointmentDoctorFields`).
- New query shapes need a composite index in `firestore.indexes.json`.
  Missing index = HTTP 400 `FAILED_PRECONDITION` from REST.

## 3. Test commands

| Purpose | Command |
| --- | --- |
| Rules vs emulator (clinic access) | `npm run test:rules` |
| Landing rules | `npm run test:landing:rules` |
| Permission-path + credential unit tests | `node --import ./scripts/register-test-loader.mjs --test tests/firebase-permission-paths.test.mjs tests/firebase-credentials.test.mjs tests/clinic-access-policy.test.mjs` |
| Emulator for manual runs | `npx --yes firebase-tools@13.35.1 emulators:start --only firestore,auth --project demo-clinic-os` |

Emulators need Java 21. Seed with the REST API using
`Authorization: Bearer owner`; staff passwords must be pbkdf2 hashes from
`src/lib/auth-crypto.ts` `hashPassword`.

Always write down which flows you could not run against the emulator
(e.g. queue-room Durable Object RPC fails under `next dev`).

## 4. Deploying rules / indexes (needs explicit approval)

- Rules are **not** deployed by Workers Builds. Use the manual workflow
  `.github/workflows/deploy-firestore-rules.yml`: run with `apply=false`
  (diff via `scripts/diff-live-firestore-rules.mjs`), then `apply=true`.
- Indexes: `scripts/ensure-patient-history-index.mjs` (adds only, never
  deletes).
- Known 403: runs 48947013645 / 48947215474 (12 Dec 2026) failed with
  `Firebase Rules API returned HTTP 403 PERMISSION_DENIED IAM_PERMISSION_DENIED
  for releases/cloud.firestore`, logged `Using service account:
  yalla-clinic-index-deployer@clinic-os-d2d1b.iam.gserviceaccount.com`. That
  SA only had Cloud Datastore Index Admin; it needs **Firebase Rules Admin**
  (`roles/firebaserules.admin`). Granted 2026-12-12, runs 48948061023 and
  48948302201 then succeeded (ruleset 15c265ca; previous 95ca3f08).
- Rules deploys, IAM changes, index deletions and any production data write
  happen only after the user approves in words. Never print the service
  account JSON or private keys; never paste patient data into logs, commits,
  PRs or reports.

## 5. Review checklist for a Firebase change

- [ ] Client path covered by a rule + rules test, or the data goes through a
      server route that calls `getCurrentClinicStaff`.
- [ ] Clinic, branch and role checked on both read and write.
- [ ] Index added for every new `where` + `orderBy` combination.
- [ ] Old field names still read (legacy data).
- [ ] `npm run test:rules` green when rules changed.
