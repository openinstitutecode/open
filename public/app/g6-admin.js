// MEASUR Proctoring frontend, Batch G6: entry for the administrator and operations screens that replace the last generated pages.
// g1-admin.js and g5-admin.js are imported first, so every G6 route that says { replaces: true } finds the page it replaces already
// registered, whatever order the browser fetched the files in (the boot loader fetches modules in parallel).
import './g1-admin.js';
import './g5-admin.js';
import './g6-services.js';
import './g6-api.js';
import './g6-messages.js';
import './g6-database.js';
import './g6-ai.js';
import './g6-diagnostics.js';
import './g6-oncall.js';
import './g6-slo.js';
import './g6-portal.js';
import './g6-media.js';
import './g6-quality.js';
import './g6-perf.js';
import './g6-identity.js';
import './g6-planning.js';
