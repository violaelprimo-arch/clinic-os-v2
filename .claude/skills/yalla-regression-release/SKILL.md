---
name: yalla-regression-release
description: Use before opening or updating a Yalla Clinic pull request, before asking to merge/deploy, or after any change to booking, reception, call screen, lab, prescription, patient portal or owner panel, to run the real checks and record what was and was not tested.
---

# Yalla Clinic regression + release

## 1. What runs automatically (know before you push)

| Event | What runs | Effect |
| --- | --- | --- |
| Push to any branch / open PR | `verify-owner-builder.yml` (on PRs to master): tsc, policy tests, rules emulator, `npm run build`, OpenNext build, `validate:worker` | checks only |
| Any PR | "Cloudflare Pages" check | always red, legacy integration, not a blocker |
| Merge / push to `master` | Cloudflare **Workers Builds** builds and deploys worker `clinic-os-v2` to yalla-clinic.com | **production deploy** |
| Push to master touching `deploy-clinic-production.yml`, or manual run | gated production publish | production deploy |
| Manual only | `deploy-firestore-rules.yml` (rules), `cloudflare-worker-version.yml` if present | production change |

So: open a **Draft PR**, never merge or run a deploy workflow without the
user's explicit approval.

## 2. Commands (from package.json)

```bash
npm ci
npx tsc --noEmit
npm test                     # main unit suite
node --import ./scripts/register-test-loader.mjs --test tests/<file>.test.mjs   # single file
npm run test:rules           # Firestore rules on emulator (needs Java 21)
npm run lint                 # optional, noisy on legacy files
npm run build                # Next production build
npm run build:cloudflare     # OpenNext bundle
npm run validate:worker      # wrangler deploy --dry-run
```

Delete `.next` before `npm run build` if a temporary dev page existed.
When a run fails, re-run only the failing files while fixing.

## 3. Scenario checklist (fake data only)

Run with the emulator recipe in `yalla-firebase`, Playwright (Chromium is
preinstalled; `require('playwright')`), AR and EN
(`localStorage.clinic_os_lang`), desktop 1440x900 and mobile 390x844.

**Booking**: public booking modal picks branch/service/date, confirmation
animation, ticket + tracking link; capacity full message.
**Reception**: queue loads, Ctrl+K quick search, drag reorder persists,
call next, mark done, in-clinic booking, payment; sidebar works while
the doctor panel is open.
**Call screen (TV)**: `/clinic/<slug>/tv` shows clinic queue and lab queue
separately, number changes on call, announcement sound/TTS fires once,
calling a lab ticket does not change the clinic queue (and vice versa).
**Lab**: sidebar link visible when the `lab` feature is on; lab portal
`/clinic/<slug>/lab` login, new order from patient, barcode, sample
states, results entry, A4 report, lab TV `/clinic/<slug>/lab/tv`, lab
WhatsApp; lab booking from the clinic.
**Prescription**: diagnosis, notes, drugs (search + dose), lab tests,
radiology, Arabic + English dictation, preview, save, repeat last Rx,
print A4 and 80mm, share link + WhatsApp, follow-up reminder.
**Patient portal**: login/OTP, live turn card, history, prescriptions.
**Owner panel**: clinics list, packages/features, WhatsApp governance,
medicine sync widget.

Mark each line: passed (how), failed (what), or not tested (why: e.g.
Durable Object RPC unavailable in `next dev`, real WhatsApp provider,
production domain unreachable from the container).

## 4. Release record (put in the PR body and the report)

- Branch, head commit SHA, base master SHA.
- Exact commands run and their result counts (e.g. `npm test 120/120`).
- Scenario table from section 3 with not-tested items and reasons.
- Screenshots (no real patient data) saved under the project files.
- Config changes needing approval: `wrangler.toml` vars, secrets, rules,
  indexes.
- After the user approves and merges: record the Workers Builds CF version
  id for the merge commit (check run "Workers Builds: clinic-os-v2" output)
  and the previous version as rollback target.
