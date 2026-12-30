# OpenPatch browser test run

- Build under test: `out/` (Next.js static export), served by `scripts/serve.mjs` on the local test server.
- Browser: Chromium 158.0.8127.0 via puppeteer-core, headless, viewports 1440×900, 390×844, 320×740.
- Date: 2026-12-29T04:17:34.947Z
- Result: **30 passed, 0 failed** of 30 checks.

| Check | Result | Detail | ms |
| --- | --- | --- | --- |
| the empty state renders with its honesty cards | pass | empty state + three honesty cards | 479 |
| the page ships a content policy that blocks outbound connections | pass | default-src 'self'; script-src 'self' 'unsafe-inline'; style… | 38 |
| empty state has no serious accessibility violations | pass | 0 violation group(s), none serious or critical | 1601 |
| the synthetic sample parses into 9 files with real counts | pass | 9 files, 4 hunk headers visible | 1040 |
| the diff view virtualises: only a window of rows is in the DOM | pass | 36 rows in the DOM for "9 files · 103 rows" | 41 |
| review prompts are grouped and labelled as prompts, not detection | pass | 12 prompt cards with pattern/heuristic tags | 259 |
| no raw matched token appears in the rendered prompt panel | pass | prompt panel shows masked values only | 170 |
| clicking a prompt jumps the diff to that line | pass | scrolled from 0 to 1499 | 887 |
| the diff view has no serious accessibility violations | pass | 0 violation group(s), none serious or critical | 2130 |
| the checklist ticks, counts and carries into the export | pass | 0/12 0% → 1/12 8% | 770 |
| the checklist has no serious accessibility violations | pass | 0 violation group(s), none serious or critical | 1756 |
| the exported note carries counts, the caveat and no raw secret | pass | 66 lines of markdown, secrets masked | 594 |
| downloading the note writes a real markdown file | pass | add-invoice-totals-staging-credentials-and-deplo.md (3447 bytes) | 952 |
| a non-diff paste produces a clear error, not a crash | pass | error panel with recovery actions | 1069 |
| a truncated hunk is reviewed with a visible warning instead of failing | pass | truncated hunk flagged, lines still shown | 397 |
| a 120,000-line diff parses, renders a bounded window and stays interactive | pass | 2000 files, 44 rows in the DOM, 21779 ms end to end | 22294 |
| scrolling the large diff keeps the row count bounded | pass | 58 rows in the DOM at scrollTop 200000 | 327 |
| the paper theme applies and keeps its contrast | pass | 0 violation group(s), none serious or critical | 8911 |
| at 390px there is no horizontal page overflow | pass | 390px content in a 390px viewport | 771 |
| the mobile tabs switch between files, diff and review | pass | three tabs, each showing its pane | 1867 |
| the mobile review pane has no serious accessibility violations | pass | 0 violation group(s), none serious or critical | 1473 |
| the manifest is served and installable | pass | 3 icons, standalone | 1849 |
| a service worker registers and controls the page | pass | scope http://127.0.0.1:43793/ | 1744 |
| the app still renders after going offline | pass | offline reload served by the service worker | 1979 |
| cold offline sample parsing and actual download work after reload | pass | fresh offline workbench with real markdown export | 2066 |
| adjacent repeated secrets, hostile metadata and actual file import are safe | pass | actual patch file imported; known values masked in snippets and metadata; markdown escaped | 2784 |
| a fresh installation caches the complete shell before offline review | pass | 29 precached assets; 320px cold offline sample parsed | 3597 |
| the service worker caches only known shell assets without raw input | pass | 29 allowlisted assets; theme preference only | 107 |
| every request in the whole session stayed on this machine | pass | 30 requests, all same-origin | 0 |
| the browser console stayed clean | pass | no console errors or page errors | 0 |

Screenshots in this run:
- `screenshots/01-desktop-empty.png`
- `screenshots/02-desktop-prompts.png`
- `screenshots/03-desktop-prompt-jump.png`
- `screenshots/04-desktop-checklist.png`
- `screenshots/05-desktop-export.png`
- `screenshots/06-desktop-error.png`
- `screenshots/07-desktop-large-diff.png`
- `screenshots/08-desktop-paper-theme.png`
- `screenshots/09-mobile-diff.png`
- `screenshots/10-mobile-files.png`
- `screenshots/11-mobile-review.png`
- `screenshots/12-mobile-offline.png`
- `screenshots/13-desktop-safe-export.png`
