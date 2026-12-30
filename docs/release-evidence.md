# OpenPatch 1.0.1 — release verification

The existing OpenPatch source was recovered and independently hardened; this is a revised source release, not a claim that the earlier package is identical.

| Check | Observed result |
| --- | --- |
| Dependency installation and lock | Installed, valid dependency tree; Next.js 16.5.3, React 19.2.0, Puppeteer 26.3.0 |
| Strict TypeScript + production static build | Passed; generated versioned PWA shell containing 29 same-origin assets |
| Unit regression suite | 80/80 passed, including adjacent/repeated/overlapping recognized values, hostile metadata, and occurrence counts |
| Real Chromium browser suite | 30/30 passed; 5 automated axe scans with zero reported violations |
| Actual file import and Markdown download | Hostile synthetic patch remains inert; recognized test values absent from prompts and downloaded note, unsafe Markdown/HTML escaped; downloaded bytes equal preview |
| Offline export | Cold offline sample parsed and actual uniquely named Markdown download byte-identical to preview; fresh first installation with complete shell works at 320px |
| Large input | 120,000-line, 2,000-file synthetic diff processed; 44 visible diff rows, bounded to 58 on scroll. Timing depends on hardware |
| Privacy | 30 same-origin requests in primary browser session; no external request, page/console error, or diff/checklist storage. Only theme preference in localStorage |
| Audit | npm audit found 0 known advisories at check (including development dependencies) |
| Visual evidence | 13 actual browser screenshots plus the purpose-built architecture SVG |

Reproduce locally with Node.js 24: `npm ci`, `npm run build`, `npm run typecheck`, `npm test`, then `CHROMIUM_PATH=/path/to/chromium npm run test:e2e`. The browser suite writes current evidence and screenshots.

This is a local build verification, not a hosted or physical-device test. No real credentials, source repositories, or private documents were used. Automated accessibility checks are not WCAG certification. Safari, Firefox and physical phone installation remain unverified. Pattern-based masking is incomplete, and unknown private content can remain; manually review any note before sharing.

The first browser run exposed a test artifact: a repeated download reused the same filename, so file-count verification failed even though bytes changed. The final suite uses a unique filename and checks the actual downloaded content byte-for-byte.
