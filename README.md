# OpenPatch

**Live demo:** [OpenPatch](https://openpatch-theta.vercel.app/)

A local-first workbench for reading a Git unified diff.

Paste the output of `git diff`, drop a `.patch` file, or paste a pull request download. OpenPatch groups the
changed files and hunks with their line counts, marks lines and files that a human should look at, gives you a
reviewer checklist, and exports a PR note with recognized sensitive values masked. The note still needs human review.

Everything happens in the browser tab. There is no backend, no database, no account, no API key and no outbound app requests. The pasted diff is never uploaded and never applied.

![OpenPatch with the synthetic sample loaded](screenshots/02-desktop-prompts.png)

---

## The one thing to understand first

**The sensitive-line marking is a set of review prompts, not secret detection.**

Every prompt is a regular expression or an entropy heuristic applied to the added lines of your diff. It will miss
real secrets, and it will point at harmless strings. It does not know what a value is used for, whether a key is
live, or whether the file it lives in is a test fixture.

This is said in four places, on purpose:

- a persistent banner at the top of the prompts panel, with an expandable list of what the rules do not cover
- a dashed notice in the status bar on every reviewed diff
- the empty-state card headed "What it does not do"
- a "What this note is not" section at the end of every exported PR note

If you need actual secret detection, run a real scanner in CI. OpenPatch is the thing you read *before* that.

---

## What it does

- **Parses real diffs.** `git diff`, `git format-patch` (the mail preamble is kept), `diff -u`, quoted paths,
  renames, copies, mode changes, binary markers, submodules, `/dev/null` on either side, CRLF input, missing
  trailing newlines, BOMs.
- **Groups and counts.** Files with `+`/`−` totals, hunks with their `@@` headers, line numbers on both sides.
- **Flags for a human.** 13 line rules (token shapes, key blocks, credential URLs, secret-looking assignments, one
  entropy heuristic) and 8 file rules (env files, lockfiles, manifests, CI, infrastructure, auth code, migrations,
  weakened tests) plus binary files, mode changes and submodules. Each prompt carries a confidence label:
  `pattern` or `heuristic`.
- **Gives a checklist.** Items derived from what is actually in this diff, plus three standing items. Ticks are
  the reviewer's own record.
- **Exports a PR note.** Markdown with a file table, the prompts, the checklist state, and the honest caveat.
  Recognized values are masked in optional snippets and metadata, including nearby repeated matches. Snippets are off by default. Unrecognized private content may remain; review before sharing. Download or copy; both happen in the tab.

## What it never does

- It never runs, applies, checks out, builds or tests a patch. The parser only reads text.
- It never uploads, transmits or stores your source anywhere but this browser tab.
- It has no analytics, no fonts, no CDN, no third-party script. `package.json` has three runtime dependencies:
  `next`, `react`, `react-dom`.

---

## Run it

```bash
npm ci
npm run build          # static export into out/
node scripts/serve.mjs out 4321
# open http://127.0.0.1:4321
```

Use Node.js 24 with npm.

Tests:

```bash
npm run typecheck      # tsc --noEmit, strict
npm test               # 80 unit tests (vitest)
npm run test:e2e       # 30 browser tests against out/, writes tests/e2e/report.md
```

`npm run test:e2e` needs a production build first, Chrome at `/usr/bin/google-chrome` or an explicitly supplied `CHROMIUM_PATH` (puppeteer-core uses the
system browser rather than downloading one), and writes fresh screenshots into `screenshots/`.

---

## Where this sits next to what already exists

The original comparison recorded in the project is a product-positioning reference, not a benchmark or paid-tier trial.

| Tool | What it is | Overlap with OpenPatch | Where OpenPatch differs |
| --- | --- | --- | --- |
| [textdiff.io diff viewer](https://textdiff.io/diff-viewer) | Browser patch viewer, parsed locally, colour-coded with line numbers and per-file totals | Local parsing, per-file statistics, hunk reading, no upload | OpenPatch adds review prompts, a checklist and an exportable note |
| [Diffhero git diff viewer](https://diffhero.app/diff/git-diff-viewer) | Browser viewer with split/unified layout and word-level highlighting | Local, no account, unified diff input | OpenPatch has no word-level diff; Diffhero has no review workflow |
| [PasteKit diff viewer](https://pastekit.dev/diff-viewer) | Side-by-side viewer built on diff2html, per-file stats, hunk completeness check | Local processing, file stats, malformed-hunk awareness | OpenPatch is a review pass, not a rendering pass; PasteKit renders better |
| [SharePatch](https://sharepatch.com/) | Turns a pasted or uploaded patch into a shareable unlisted link | Unified diff input, file navigation, side-by-side and inline modes | SharePatch stores the patch server-side to make a link. OpenPatch has no server and no link, by design |
| GitHub "Files changed", Gerrit, Review Board | Hosted review inside a code host, with comments, approvals and CI | Reading a diff file by file with line numbers | They need the code on the host. OpenPatch works on a diff you cannot or will not push, and never stores it |
| [difftastic](https://difftastic.wilfred.me.uk/), [delta](https://github.com/dandavison/delta), `diff-so-fancy` | Terminal diff readers with syntax-aware or prettier output | Making a diff readable | They run where the repository is; OpenPatch is a browser workbench for a diff someone sent you |
| [gitleaks](https://github.com/gitleaks/gitleaks), [TruffleHog](https://trufflesecurity.com/blog/introducing-trufflehog-v3) | Real secret scanners over repositories and history, with validation | Flagging credential-shaped strings | OpenPatch is deliberately weaker: no history, no validation, no rule maintenance. Use these for detection; use this to prompt a reader |
| AI review bots | Automated review comments on a pull request | Reviewing a change | They require uploading the change. OpenPatch makes no judgement about correctness |

The honest summary: **the viewer part overlaps with several free browser tools, and the "flag the secrets" part
overlaps with scanners that are much better at it.** What is not covered by the tools above is the middle: a
diff that arrives as text, a pass that points a human at the lines worth reading, a checklist that records what
that human checked, and a note that can be pasted into a pull request without leaking the very values it is
warning about. Review the output manually before sharing; masking is limited to recognized patterns. That is the whole product.

Related work in this same sprint, deliberately not duplicated: ReleaseGate (release readiness), ProofPack
(portfolio evidence) and SourceGuard (claim-by-claim citation review). They share a design language and nothing
else.

---

## Architecture

![Local-only review pipeline](docs/architecture.svg)

```
input (paste / file / sample)
   │
   ├─ splitLines            normalise CRLF, BOM, trailing newline
   ├─ scanSections          find file boundaries, hunk-count aware
   ├─ parseSection (×N)     headers, hunks, line numbers, status, warnings
   ├─ scanPrompts           line rules + file rules → ReviewPrompt[]
   ├─ buildChecklist        diff facts + standing items → ChecklistItem[]
   └─ buildPrNote           file table + prompts + ticks + caveat → Markdown
```

**`lib/parse.ts`** is the only place that reads the diff. It is a tolerant state machine: it never throws, it
records a warning and keeps going, and every recovery is visible in the UI. Two entry points share one code
path: `parseDiff` (synchronous, used by the tests) and `parseDiffAsync` (yields between file sections so a large
diff can show real progress). A test asserts both produce identical results.

**Large input.** Parsing is linear and allocation-light. A 120,000-line, 2,000-file diff is exercised in the browser suite; exact timings depend on hardware. Input is capped at 8 MB;
past that the app parses the prefix and says so rather than freezing the tab.

**Rendering.** The diff is a virtualised list: only the rows in the viewport plus a small overscan exist in the
DOM. The browser test scrolls a 114,000-row diff and asserts the DOM holds fewer than 200 rows. Line wrapping is
available and switches the view to a plain list; it is disabled automatically above 4,000 rows, where wrapping
stops being readable anyway.

**No network.** `tests/unit/static-scan.test.ts` reads `app/`, `components/` and `lib/` and fails the build if
`fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `EventSource`, `eval`, `new Function` or an absolute URL
appears anywhere. `app/layout.tsx` ships a Content-Security-Policy with `connect-src 'none'`. The browser test
records every request of a full session and asserts they are all same-origin.

**PWA.** The build emits a versioned allowlist of static assets in `out/sw.js`. Only the known same-origin application shell is cached, never arbitrary routes or input. The browser test goes offline, reloads, parses a sample and downloads a note.

**Design.** One accent, hairline rules, tabular numbers, a diff that reads like a diff. Graphite is the default
theme; Paper is a separate palette, not an inversion. Both were checked with axe at 1440×900 and 390×844; 320px cold-offline review was checked separately.

```
app/            layout, page, design tokens (globals.css), favicon
components/     Workbench (state), FileRail, DiffView, ReviewPane, ExportPane, EmptyState, ErrorPanel, TopBar, Logo
lib/            parse.ts, sensitivity.ts, checklist.ts, exportNote.ts, sample.ts, types.ts
public/         manifest, service worker, icons
scripts/        serve.mjs (static server), build-shell.mjs (versioned cache), make-large-diff.mjs (synthetic load fixtures)
tests/unit/     parser, rules, checklist, export, static source scan
tests/e2e/      browser suite + report.md + harness
screenshots/    taken by the browser suite from the running build
```

---

## Test evidence

The recovered 1.0.1 release passed 80/80 unit tests, 30/30 real-browser checks, strict TypeScript, a production build, and npm audit with zero known advisories at the check. See [release evidence](docs/release-evidence.md).

- `tests/unit/report.txt` — 80 Vitest tests, verbose output. Includes: sample parsing, CRLF, BOM, quoted paths,
  `diff -u`, format-patch preamble, truncated hunks, undercounted hunks, unreadable hunk headers, git binary
  patches, the 8 MB cap, 300 seeded random mutations that must never throw, 120,000 lines under a time budget,
  a single 60,000-line hunk, sync/async equivalence, every rule and its masking, checklist derivation, note
  generation, and the static source scan.
- `tests/e2e/report.md` — 30 browser checks against `out/` with timings, plus the screenshot list.

Highlights from the last run: 9 files and 12 prompts parsed from the sample; a prompt click scrolls the diff;
the checklist tick reaches the exported note; the downloaded `.md` is read back from disk and checked for known test values; a non-diff paste produces an error panel with recovery actions; a truncated hunk is flagged but still
shown; 2,000 files render with 44 rows in the DOM; 390 px has no horizontal overflow; the service worker serves
the app offline; axe reports no serious or critical violations in five scans; every request stayed on
`127.0.0.1`.

## Screenshots

All taken by `tests/e2e/run-e2e.mjs` from the running build.

| File | Shows |
| --- | --- |
| `01-desktop-empty.png` | Empty state: paste area, what it does / does not do |
| `02-desktop-prompts.png` | Sample loaded: file rail, diff, prompts with the honesty banner |
| `03-desktop-prompt-jump.png` | A prompt clicked, the diff scrolled to that line |
| `04-desktop-checklist.png` | Checklist with a ticked item and progress |
| `05-desktop-export.png` | Export pane with the generated markdown |
| `06-desktop-error.png` | Error state for text that is not a diff |
| `07-desktop-large-diff.png` | 2,000-file diff, virtualised |
| `08-desktop-paper-theme.png` | Paper theme |
| `09-mobile-diff.png` | 390 px diff view with the tab bar |
| `10-mobile-files.png` | 390 px file rail |
| `11-mobile-review.png` | 390 px prompts panel |
| `12-mobile-offline.png` | Offline reload served by the service worker |
| `13-desktop-safe-export.png` | Hostile sample metadata safely rendered in the note preview |

---

## Data, privacy and safety

- The diff lives in memory for the length of the session. The only thing written to `localStorage` is your theme
  choice (`openpatch.theme`).
- The service worker caches the app shell (HTML, CSS, JS, icons). It never caches or stores diff content; only known same-origin build paths are served from its versioned cache.
- Nothing is executed. The parser has no `eval`, no `new Function`, and no path from input to the DOM except as
  text nodes.
- The exported note masks recognized spans, including repetitions and nearby matches, and escapes user-supplied Markdown/HTML metadata. Optional snippets are off by default. This is not anonymization: unmatched secrets, filenames and other context may remain. Inspect downloads before sharing.
- The demo diff is synthetic: the organisation, people and paths are invented, the AWS key pair is the example
  pair from AWS's own public documentation, and the JWT is a hand-written string no service accepts.

## Limitations

Honest list, ordered by how likely it is to matter.

1. **The prompts are not detection.** Rules cover a short list of shapes. A secret in an unfamiliar format, a
   deleted secret, a secret split across lines, or a secret in a binary file will not be flagged. High-entropy
   prompts are noisy by nature. Treat every prompt as "look here", never as "this is clean".
2. **Added lines only.** Deleted and context lines are not scanned. A credential being removed is not reported.
3. **Line-level, not syntax-aware.** No AST diff, no word-level highlighting inside a changed line, no language
   detection. A one-character change in a long line has to be found by eye.
4. **Binary files are opaque.** The diff says a binary changed; OpenPatch repeats that and stops.
5. **Combined (merge) diffs** are recognised and shown as raw text with a warning; their `@@@` hunks are not
   parsed into line numbers.
6. **8 MB cap.** Larger input is parsed up to the limit and reported as truncated. There is no streaming path.
7. **Wrapping is off for very large diffs.** Above 4,000 rows, wrapping is disabled because virtualisation and
   variable row heights do not mix here. Long lines then scroll horizontally inside the pane.
8. **One browser engine was tested.** All browser tests ran in one headless Chromium build. Safari, Firefox and
   iOS were not tested. Install was verified by manifest and service-worker behaviour, not by a real
   "Add to Home Screen" on a device.
9. **Accessibility is checked by axe only.** Five axe scans (empty, diff, checklist, paper theme, mobile review)
   report no serious or critical violations. No screen reader was run, and axe is not a screen reader.
10. **The comparison table is a reading of public pages**, not a trial. Competitors change; the dates are in the
    table.
11. **Not a review.** OpenPatch records that a human looked. It cannot tell whether the change is correct, and
    the checklist can be ticked without reading anything.

## Licence and provenance

Written for this sprint as a self-contained deliverable. Synthetic fixtures only. No deployment, no accounts, no
spending, and no repository outside this ZIP was touched.

## Deployment

The application is a static export. On Vercel, use the Other preset (static export), Node.js 24, `npm ci`, `npm run build`, and output directory `out`. No environment variables, database, API key, or server functions are required. Deploy to a dedicated HTTPS origin. Update clients by reopening after their current review has been exported; diff text is intentionally not persisted.
