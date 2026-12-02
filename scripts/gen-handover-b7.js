// Generates the data-driven parts of BATCH7_HANDOVER.md and docs/BATCH8_PLAN.md from BATCH7_FEATURE_REGISTER.json.
import fs from 'node:fs';
const { summary, rows } = JSON.parse(fs.readFileSync(new URL('../BATCH7_FEATURE_REGISTER.json', import.meta.url), 'utf8'));
const built = rows.filter((r) => r.built_in_batch7); const area = (c) => c.replace(/^PRO-B5-(UI-)?/, '').replace(/-\d{3}$/, '');
const byArea = {}; for (const r of built) (byArea[area(r.feature_code)] ||= []).push(r);
const out = [];
out.push('| Area | Built | Green | Black | Codes |', '|---|---|---|---|---|'); for (const [a, l] of Object.entries(byArea)) out.push(`| ${a} | ${l.length} | ${l.filter((r) => r.colour === 'GREEN').length} | ${l.filter((r) => r.colour === 'BLACK').length} | ${l.map((r) => r.feature_code.slice(-3)).join(', ')} |`);
fs.writeFileSync('/tmp/handover-areas.md', out.join('\n'));
const black = built.filter((r) => r.colour === 'BLACK'); fs.writeFileSync('/tmp/handover-black.md', black.map((r) => `- **${r.feature_code}** ${r.feature_name} (\`${r.service_key}\`): ${r.limitations}`).join('\n'));
const left = rows.filter((r) => !r.built_in_batch7 && ['YELLOW', 'BLANK'].includes(r.colour)); const g = {}; for (const r of left) (g[`${r.colour === 'BLANK' ? 'Not built' : 'Partial'} / ${area(r.feature_code)}`] ||= []).push(r);
const plan = ['# Batch 8 plan (generated from the Batch 7 register)', '', 'Read this instead of exploring the repository. Conventions are unchanged: one service per feature in `src/services/b8/` named `PRO-B8-<AREA>-<NNN>.<slug>.js` using `defineService` (copy any file in `src/services/b7`); add `B8-<AREA>` to the unit that owns it in `src/lib/service-manifest.js`; routes go in `src/api/routes-b8.js`; tables in `migrations/009_batch8.sql` (+ `.down.sql`); tests named `tests/batch8-*.test.js` with the feature code in each test title; extend `src/kernel/define.js` so the code pattern accepts `B8`; copy `scripts/gen-register-b7.js` to produce the Batch 8 register. Mark a feature BLACK (`status: \'blackbox\'` plus a `limitations` text) when it is fully built but part of it could not be exercised here.', '', `Before writing code run \`npm test\` (must be 343/343) and read \`BATCH7_HANDOVER.md\`. Remaining after Batch 7: ${left.length} catalogue rows.`, ''];
for (const [k, l] of Object.entries(g).sort()) { plan.push(`## ${k} (${l.length})`); for (const r of l) plan.push(`- ${r.feature_code.replace('PRO-B5-', '')} ${r.feature_name}`); plan.push(''); }
fs.writeFileSync(new URL('../docs/BATCH8_PLAN.md', import.meta.url), plan.join('\n'));
console.log(JSON.stringify({ areas: Object.keys(byArea).length, black: black.length, left: left.length }));
