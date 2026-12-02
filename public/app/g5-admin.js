// MEASUR Proctoring frontend, Batch G5: entry for the administrator screens that replace generated pages.
// g1-admin.js is imported first, so every G5 route that says { replaces: true } finds the generated page it replaces already
// registered, whatever order the browser fetched the files in (the boot loader fetches modules in parallel).
import './g1-admin.js';
import './g5-access.js';
import './g5-release.js';
import './g5-secrets.js';
import './g5-ops.js';
import './g5-recovery.js';
import './g5-evidence.js';
import './g5-datasets.js';
import './g5-background.js';
import './g5-ai.js';
