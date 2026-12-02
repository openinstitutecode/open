/**
 * Every feature service is declared with defineService(meta, factory).
 * "ui_untested" (Batch 8, shown BLUE) = the back end behind a browser page is built and tested through the API, but the page itself has never been opened in a browser; `limitations` says what that leaves untested.
 * meta.status is a CLAIM ("built" | "partial" | "blackbox"). "blackbox" = the code is written and wired end to end, but the part that needs a real
 * browser, camera, SEB client, media server or detection model has NOT been run; `limitations` must say exactly what was not run. the register generator downgrades a "built" claim
 * when no automated test references the feature code (see scripts/gen-register.js).
 */
export function defineService(meta, factory) {
  if (!/^PRO-((?:B[56789]|G[1-8])-)?[A-Z0-9]+-\d{3}$/.test(meta.code)) throw new Error(`bad feature code ${meta.code}`);
  if (!['built', 'partial', 'blackbox', 'ui_untested'].includes(meta.status)) throw new Error(`${meta.code}: bad status`);
  if (meta.status !== 'built' && !meta.limitations) throw new Error(`${meta.code}: ${meta.status} services must state limitations (for blackbox: exactly what was NOT run)`);
  return { meta, factory };
}
