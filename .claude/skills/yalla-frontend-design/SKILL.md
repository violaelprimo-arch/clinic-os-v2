---
name: yalla-frontend-design
description: Use when designing, restyling or animating any Yalla Clinic screen (reception, doctor workspace, prescription, lab portal, waiting-room TV, booking, patient portal, owner panel) so it matches the PR #42 identity, works in Arabic RTL and English LTR, on mobile and desktop, and keeps data entry fast.
---

# Yalla Clinic frontend design

Production UI for a multi-tenant clinic SaaS. Every clinic shares the same
product identity; per-clinic branding only changes logo, clinic colors on the
TV screen and printed documents.

If the official Frontend Design skill (`frontend-design:frontend-design`) is
available in the session, load it for aesthetic direction, then apply the
rules below, which always win for this repo.

## 1. Read the current identity before drawing anything

| What | Where |
| --- | --- |
| Brand colors (`--brand-navy #061A38`, `--brand-deep-navy #07162D`, `--brand-primary #087CF4`, `--brand-cyan #02CFF3`, `--brand-sky #77E7FF`, `--brand-ice #F4FAFF`, `--brand-muted #7387A3`) | `src/app/globals.css` (`:root`) |
| Motion tokens `--motion-fast 150ms`, `--motion-base 220ms`, `--motion-slow 350ms`, `--ease-out-soft`, classes `motion-page/enter/fade/pop/stagger/press/lift` and the `prefers-reduced-motion` block | `src/app/globals.css` |
| Framer Motion presets (`fadeUp`, `popIn`, `staggerChildren`, `motionTransition`) | `src/lib/motion.ts` |
| Route transition for staff screens | `src/app/clinic/[slug]/admin/template.tsx` |
| Fonts: Cairo, self-hosted and preloaded | `src/app/layout.tsx`, `public/fonts/fonts.css` (never add a Google Fonts `@import`) |
| Dark navy sidebar, KPI cards, compact queue table, Ctrl+K palette (PR #42) | `src/app/clinic/[slug]/admin/layout.tsx`, `src/components/clinic/AdminDashboard.tsx` |
| Doctor workspace header + clinical summary | `src/components/clinic/doctor/*` |
| Lab portal motion (sample states, barcode) | `src/components/clinic/lab/YallaLabMotion.tsx`, `BarcodeSvg.tsx` |
| Waiting-room TV (clinic + lab queues) | `src/components/tv/SmartHospitalTvDisplay.tsx`, `src/app/clinic/[slug]/tv/` |
| Approved mockups | project files `redesign/mockups/*.png`, `redesign/screens/*.png` |

Reuse these tokens and components. Do not invent a new palette, font or
easing curve per screen.

## 2. Layout rules

- Staff screens: dark navy sidebar + light content (`--brand-ice`), white
  cards, rounded-2xl, soft borders (`border-slate-200`), numbers in
  `tabular-nums`.
- Data entry beats decoration: primary actions stay visible without
  scrolling on a 1366x768 reception PC; keyboard paths (Enter to save, Ctrl+K
  quick search) must keep working; no animation delays focus or typing.
- Mobile (patient booking, live turn, lab results): single column, sticky
  bottom primary button, tap targets >= 44px, test at 390x844.
- Printing (A4 / 80mm prescription, A4 lab report) uses its own
  print CSS; motion and sidebars must be hidden in `@media print`.

## 3. RTL / LTR and translation

- Language comes from `useLanguage()` in `src/context/LanguageContext.tsx`
  (`isRtl`, `dir`, `t(key, fallback)`, `tDynamic`). Use `dir={dir}`, never a
  hard-coded `dir="rtl"` on a screen.
- Use logical utilities (`ms-/me-/ps-/pe-/start-/end-`, `text-start`) and
  `ltr:rotate-180` / `rtl:` variants for arrows.
- Every visible string needs a professional English version (no Franco /
  transliteration). Data stored in Firestore (service names, branch names,
  Rx dosage text) is shown through `tDynamic`, never translated before saving.
- Check English mode: set `localStorage.clinic_os_lang = 'en'`, load the
  page and scan `document.body.innerText` for Arabic letters.

## 4. Motion system (what moves and why)

Motion must explain a state change, never decorate idle screens.

| Moment | Motion |
| --- | --- |
| Turn called (reception, TV, patient live turn) | number card `motion-pop` + one soft pulse ring (<= 1.2s), TV announcement banner slides in; sound is separate and must not wait on the animation |
| Booking confirmed | check icon scale-in + ticket card `fadeUp`; confirm button shows a pressed state (`motion-press`) |
| Lab sample state change (requested -> collected -> processing -> ready) | status chip cross-fades color, progress step fills left-to-right (right-to-left in RTL) |
| Lists (queue, lab orders) | `motion-stagger` only on first load, not on every realtime refresh |
| Route change | `template.tsx` `motion-page` (opacity + small translate only) |

Rules:
- Animate only `opacity` and `transform`. No layout-shifting height animations
  on tables.
- Every keyframe must be disabled or reduced inside
  `@media (prefers-reduced-motion: reduce)` (see the existing block in
  `globals.css`); Framer components should respect `useReducedMotion()`.
- Overlays, toasts, confetti and pulse rings use `pointer-events: none` and
  must never cover the sidebar toggle, the Ctrl+K button or primary actions.
  After adding an overlay, click the sidebar and the main button in
  Playwright to prove they still receive clicks.
- Realtime updates (queue WebSocket / polling) must not replay entrance
  animations; key list items by stable id.

## 5. States every important screen must define

For reception queue, doctor workspace, prescription editor, lab orders /
samples, TV screen, booking modal and patient portal, design and implement:

- Loading: skeleton matching the final layout (no spinner-only pages).
- Empty: short explanation + the next action (e.g. "No lab orders today" +
  "New order").
- Error: human message via `serverMessage` (hides raw Arabic API errors in EN)
  + retry; never show stack traces or Firestore paths.
- Success: inline confirmation near the action (toast at most 3s), and the
  updated item highlighted once.

## 6. Done checklist

- [ ] AR and EN screenshots, desktop 1440x900 and mobile 390x844.
- [ ] Sidebar opens/closes and navigates while the doctor panel / any overlay
      is open.
- [ ] Reduced-motion run: no keyframe animations remain.
- [ ] Buttons still clickable during and after every animation.
- [ ] `npx tsc --noEmit` and `npm run build` pass.
