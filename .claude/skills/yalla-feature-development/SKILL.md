---
name: yalla-feature-development
description: Use before adding a feature or fixing a bug in Yalla Clinic (clinic-os-v2) to trace it from screen to API to permissions to storage, tell UI bugs from clinic/branch configuration or wrong-deploy problems, and keep restoration commits separate from redesign commits.
---

# Yalla Clinic feature development

## 1. Before touching files

1. `git status`, `git branch --show-current`, `git fetch origin master`.
   Work on a branch from the latest `origin/master`, never on master.
2. Read `AGENTS.md`: this Next.js version differs from training data; check
   `node_modules/next/dist/docs/` for the API you use.
3. History of the files you will touch:
   `git log --oneline -15 origin/master -- <path>` and
   `gh api 'repos/violaelprimo-arch/clinic-os-v2/pulls?state=all&per_page=30' --jq '.[]|"\(.number) \(.state) \(.head.ref) \(.title)"'`.
   Check unmerged branches too:
   `git branch -r --no-merged origin/master` and
   `git log --oneline origin/master..origin/<branch> -- <path>`.
   (The lab portal, smart TV and several Rx fixes were lost once because
   `sync/latest-production-20261211` was never merged into master.)

## 2. Trace the feature end to end

| Layer | Where to look |
| --- | --- |
| Screen | `src/app/clinic/[slug]/admin/**` (staff), `src/app/clinic/[slug]/lab/**` (lab portal), `src/app/clinic/[slug]/tv/` (waiting room), `src/app/clinic/[slug]/patient/**`, `src/app/owner/**` |
| Navigation + feature flags | `src/app/clinic/[slug]/admin/layout.tsx` (sidebar items, `isClinicFeatureEnabled`), `src/lib/clinic-features*` |
| Shared components | `src/components/clinic/**` (PrescriptionEditor, A4Prescription, BookingModal, AdminDashboard, doctor/, lab/), `src/components/tv/**` |
| API | `src/app/api/clinic/[slug]/**` (queue, lab, lab/book, prescriptions, settings, whatsapp...), `src/app/api/owner/**` |
| Auth / permissions | `getCurrentClinicStaff` (`src/lib/server/clinic-staff-access.ts`), `src/lib/clinic-access-policy.ts`, `firestore.rules` |
| Storage | `src/lib/server/firebase-rest.ts` (server), `src/lib/firebase.ts` (client), queue Durable Object `src/lib/server/queue-room-*.ts` |
| Messages | `src/lib/server/wp-sender.ts`, `whatsapp-scheduler.ts`, `queue-transition.ts` |

Write the chain down (screen -> fetch URL -> route -> collection/fields ->
rule) before editing. Reuse existing services and components; keep old
routes, field names (`clinic_id` and `clinicId`) and query params working
because saved links, printed QR codes and old data depend on them.

## 3. Classify the problem first

| Symptom | Likely class | How to confirm |
| --- | --- | --- |
| Feature missing for every clinic | code not on master / wrong deploy | `git log origin/master -- <file>`; compare deployed CF version with commits (Workers Builds check run on each master commit has the version id: `gh api repos/violaelprimo-arch/clinic-os-v2/commits/<sha>/check-runs`) |
| Missing for one clinic or branch only | configuration | clinic doc `features`/package, `assistantBranchId`, branch doc, `tvSettings`, WhatsApp toggles |
| Visible but action fails | API / permission | network tab status: 401/403 session/role, 400 missing index, 500 server |
| Works locally, not in prod | deploy / env | `wrangler.toml` vars, Cloudflare secrets, rules not deployed (rules are manual) |

A CF version that maps to no git commit was a manual `wrangler deploy`;
look for an unmerged branch with the same features.

## 4. Commits

- One concern per commit. Restoring lost functionality (merge / cherry-pick
  from another branch) is committed separately from redesign / motion work,
  and both separately from tests and docs.
- When combining two branches, merge rather than copy files over, resolve
  conflicts hunk by hunk, and never replace a whole file from one side
  unless the other side has no changes in it.
- Message: imperative summary + why. Do not commit `.env*`, emulator patches
  to `src/lib/firebase.ts`, screenshots with patient data or secrets.

## 5. Finish

Follow `yalla-regression-release` for validation and the Draft PR. Merging
to master auto-deploys via Workers Builds, so never merge without the
user's approval.
