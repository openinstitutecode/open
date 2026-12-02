// Dev helper used while writing batch 4: node scripts/set-status.mjs <file> <built|blackbox|partial> ["limitations text"]
import fs from 'node:fs';
const [file, status, lim] = process.argv.slice(2); let s = fs.readFileSync(file, 'utf8');
const re = /status: '(?:partial|blackbox|built)',(\s*)(?:limitations: '(?:[^'\\]|\\.)*',?)?/s;
if (!re.test(s)) throw new Error('no status in ' + file);
s = s.replace(re, (m, ws) => (lim ? `status: '${status}',${ws}limitations: '${lim.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}',` : `status: '${status}',`));
fs.writeFileSync(file, s);
