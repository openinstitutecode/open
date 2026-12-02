// Generates BATCH8_HANDOVER.md and docs/BATCH9_PLAN.md from BATCH8_FEATURE_REGISTER.json (so the numbers cannot disagree with the register).
import fs from 'node:fs';
const { summary, rows } = JSON.parse(fs.readFileSync(new URL('../BATCH8_FEATURE_REGISTER.json', import.meta.url), 'utf8'));
const built = rows.filter((r) => r.built_in_batch8); const area = (c) => c.replace(/^PRO-B5-(UI-)?/, '').replace(/^PRO-B8-/, '').replace(/-\d{3}$/, '');
const byArea = {}; for (const r of built) (byArea[area(r.feature_code)] ||= []).push(r);
const n = (l, c) => l.filter((r) => r.colour === c).length;
const table = ['| Area | Built | Green | Blue | Black | Yellow |', '|---|---|---|---|---|---|', ...Object.entries(byArea).map(([a, l]) => `| ${a} | ${l.length} | ${n(l, 'GREEN')} | ${n(l, 'BLUE')} | ${n(l, 'BLACK')} | ${n(l, 'YELLOW')} |`), `| **Total** | **${built.length}** | **${n(built, 'GREEN')}** | **${n(built, 'BLUE')}** | **${n(built, 'BLACK')}** | **${n(built, 'YELLOW')}** |`].join('\n');
const list = (c) => built.filter((r) => r.colour === c).map((r) => `- **${r.feature_code.replace('PRO-B5-UI-', 'UI-').replace('PRO-B5-', '')}** ${r.feature_name} (\`${r.service_key}\`): ${r.limitations}`).join('\n');
const out = `# Batch 8 handover

Batch 8 continues the MEASUR proctoring subsystem from \`measur-proctoring-batch7.zip\`. **${built.length} features were built, each with its own service** in \`src/services/b8/\` (\`PRO-B8-<AREA>-<NNN>.<slug>.js\`), routes in \`src/api/routes-b8.js\`, tables in \`migrations/009_batch8.sql\`, and a passing test that names it (\`tests/batch8-*.test.js\`). The full suite is **${process.env.B8_TOTAL || '—'}** passing (it was 343 at the start of the batch).

## The new colour: BLUE

| Colour | Meaning |
|---|---|
| 🟩 GREEN | built and verified by a passing test, nothing left unexercised |
| 🟦 **BLUE (new)** | the back end behind a browser page is built and **tested through the API**, but **the page has never been opened in a browser** |
| ⬛ BLACK | fully built, but part of what it claims could not be exercised here (no PostgreSQL, no real provider, no real device) |
| 🟨 YELLOW | partial |
| ⬜ BLANK | not built |

BLUE is not "untested": every BLUE feature has API tests that pass. It means the one thing not done is looking at the page in a real browser, which could not be done here (no browser, no network). Each service's \`limitations\` says what that leaves open. If you want BLUE rows turned GREEN, open the four pages below once in Chrome, Edge and Firefox and check each section.

## What was built

${table}

Pages (all four use the shared \`public/app/ui8.js\`; they are data-driven, one section per feature endpoint, and a test proves every section calls a route that exists with the same method):

- \`/app/review.html\` reviewer workspace (REV)
- \`/app/desk.html\` invigilator desk (INV)
- \`/app/console.html\` administrator console (ADM)
- \`/app/me.html\` candidate hub (CAN, including the public privacy and browser pages)

## Things this batch found and fixed in earlier work

The new UX audits (UX-001 to UX-006) read the real pages. They found problems that earlier batches had missed, and they were fixed: eight form controls in \`admin.js\` and \`support.js\` had no accessible name, and none of the four older pages showed a loading state. \`common.js\` now has \`withLoading\`, and the pages use it. The authorization matrix (AUT-022) compared every route's declared permission with the permissions table across the whole server and found no disagreement.

The appeal model is worth knowing: the existing appeals service takes an appeal on a **closed** case while the appeal window is open. Case closure (REV-012) therefore does not wait for the window to pass; it requires that an appeal deadline has been set. Four older tests changed because the route count grew (the security sweep now re-issues its token as it goes) and because migration 009 now exists.

## BLUE rows (back end tested, page not opened in a browser)

${list('BLUE')}

## BLACK rows (could not be exercised here)

${list('BLACK')}

## Partial

${list('YELLOW')}

## Still to do from earlier batches (unchanged by this batch)

The five Batch 7 services that are complete but not yet called from any request path are still not wired: \`b7FieldEncryption\`, \`b7ServiceAuth\`, \`b7InferenceValidation\`, \`b7ProviderFallback\`, \`b7SessionFixation\`. The model pin gate (AIM-002) must also be called by whatever runs a model: it is a gate, and nothing calls it yet.

## New configuration

\`PROCTOR_BACKUP_DIR\` (already documented) is now also read by the backup dashboard and the backup and restore checks, which refuse paths outside it. \`PROCTOR_REGISTER_DIR\` (optional) points the feature register page at a folder of \`BATCH*_FEATURE_REGISTER.json\` files. \`PROCTOR_TZ\` (optional, default \`Africa/Nairobi\`) sets the clock used to flag out-of-hours evidence access.

## Assumptions to confirm

Evidence access purposes must look like \`integrity_review: <reason>\` (the existing access service enforces this); the desk page's evidence form says so. The privacy information page reads the processor register (\`vendors\`); retention days are shown only if a \`retention_classes\` table exists, otherwise the page says the period is in the institution's policy. The browser-help page lists only what an administrator has set in the device rules.

## How to continue

\`docs/BATCH9_PLAN.md\` lists what is left. Start with \`npm test\`, then open the four pages in a browser. The remaining unbuilt rows are secondary-camera pairing and preview pages, SEB verification and the candidate's explanation upload.
`;
fs.writeFileSync(new URL('../BATCH8_HANDOVER.md', import.meta.url), out);
const left = rows.filter((r) => !r.built_in_batch8 && ['YELLOW', 'BLANK'].includes(r.colour)); const g = {}; for (const r of left) (g[`${r.colour === 'BLANK' ? 'Not built' : 'Partial'} / ${area(r.feature_code)}`] ||= []).push(r);
const plan = ['# Batch 9 plan (generated from the Batch 8 register)', '', 'Read this instead of exploring the repository. Conventions are unchanged: one service per feature in `src/services/b9/` named `PRO-B9-<AREA>-<NNN>.<slug>.js` using `defineService` (copy any file in `src/services/b8`); add `B9-<AREA>` to the unit list in `src/lib/service-manifest.js`, allow `B9-` in `src/kernel/define.js`, add migration `010_batch9.sql` with its `.down.sql`, add routes in `src/api/routes-b9.js`, and a test per feature named `(PRO-B9-…)`. Status `ui_untested` (BLUE) is for a back end with a page that was not opened in a browser.', '', `Before writing code run \`npm test\` and read \`BATCH8_HANDOVER.md\`. Remaining after Batch 8: ${left.length} catalogue rows.`, ''];
for (const [k, l] of Object.entries(g).sort()) { plan.push(`## ${k} (${l.length})`); for (const r of l) plan.push(`- ${r.feature_code.replace('PRO-B5-', '')} ${r.feature_name}`); plan.push(''); }
fs.writeFileSync(new URL('../docs/BATCH9_PLAN.md', import.meta.url), plan.join('\n'));
console.log(JSON.stringify({ areas: Object.keys(byArea).length, built: built.length, left: left.length }));
