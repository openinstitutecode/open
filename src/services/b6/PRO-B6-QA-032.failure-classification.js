import { defineService } from '../../kernel/define.js';

const RULES = [
  { cls: 'environment_limitation', re: /Cannot find (package|module) '(pg|playwright|@playwright|puppeteer)'|playwright.*not installed|browserType\.launch|Executable doesn't exist|nvidia-smi|ENOSPC|EMFILE|EACCES|operation not permitted|no such file or directory, open '\/(run|proc|sys)/i, why: 'a tool, browser, device or permission this machine lacks' },
  { cls: 'external_dependency', re: /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|getaddrinfo|socket hang up|HTTP 5\d\d from|certificate has expired|UNABLE_TO_VERIFY_LEAF/i, why: 'a network service outside this code did not answer' },
  { cls: 'timing_flake', re: /timed? ?out|test timed out|Promise resolution is still pending|deadline exceeded/i, why: 'a timeout; rerun to separate load from a hang' },
  { cls: 'code_defect', re: /AssertionError|expected\b[^\n]*\b(got|but|actual)\b|assert\.|expected .* to|Expected values to be|deepStrictEqual|TypeError|ReferenceError|SyntaxError|RangeError|is not a function|Cannot read propert|undefined is not|SQLITE_ERROR|syntax error at or near|violates (not-null|foreign key|unique)/i, why: 'the code or a test assertion is wrong' },
];

export default defineService(
  { code: 'PRO-B6-QA-032', key: 'b6QaFailureClassification', name: 'Test Failure Classification', status: 'built' },
  () => ({
    classifyMessage(text) { const s = String(text || ''); for (const r of RULES) if (r.re.test(s)) return { cls: r.cls, why: r.why }; return { cls: 'unclassified', why: 'no known signature; read the output' }; },
    /** Accepts TAP (node --test --test-reporter=tap) or the default spec output; returns each failing test with a class so "tests failed" separates into what to fix and what to ignore on this machine. */
    classifyRun(output) {
      const lines = String(output).split('\n'); const failures = []; let cur = null;
      for (const l of lines) { const m = /^\s*(?:not ok \d+ - |✖ )(.+?)(?: #.*)?$/.exec(l); if (m && !/^\s*#/.test(l)) { cur = { test: m[1].trim(), detail: '' }; failures.push(cur); continue; } if (cur && l.trim()) cur.detail += `${l.trim()}\n`; if (/^\s*(ok \d+|✔)/.test(l)) cur = null; }
      const items = failures.map((f) => ({ test: f.test, ...this.classifyMessage(`${f.test}\n${f.detail}`), excerpt: f.detail.split('\n').find((x) => /Error|expected|ECONN|Cannot find/i.test(x))?.slice(0, 160) || null }));
      const by = items.reduce((o, i) => ({ ...o, [i.cls]: (o[i.cls] || 0) + 1 }), {}); const pass = Number(/#? ?pass (\d+)/i.exec(output)?.[1] ?? /ℹ pass (\d+)/.exec(output)?.[1] ?? 0); const fail = Number(/#? ?fail (\d+)/i.exec(output)?.[1] ?? /ℹ fail (\d+)/.exec(output)?.[1] ?? items.length);
      return { passed: pass, failed: fail, byClass: by, mustFix: items.filter((i) => ['code_defect', 'unclassified'].includes(i.cls)), ignorableHere: items.filter((i) => ['environment_limitation', 'external_dependency'].includes(i.cls)), recheck: items.filter((i) => i.cls === 'timing_flake') };
    },
  }),
);
