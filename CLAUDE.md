@AGENTS.md

## Project skills (`.claude/skills/`)

- `yalla-feature-development`: start here for any feature or bug fix. Trace screen -> API -> permissions -> storage, check unmerged branches, keep restore and redesign commits separate.
- `yalla-frontend-design`: any UI, layout, motion or translation work (PR #42 identity, RTL/LTR, mobile/desktop, reduced motion, loading/empty/error/success states).
- `yalla-firebase`: anything touching Firebase Auth, Firestore data, rules, indexes or emulators (project clinic-os-d2d1b). Rules/IAM/production data changes need explicit approval.
- `yalla-regression-release`: before opening or updating a PR and before any merge or deploy. Merging to master auto-deploys; open Draft PRs only.
