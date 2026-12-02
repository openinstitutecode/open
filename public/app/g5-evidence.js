// MEASUR Proctoring frontend, Batch G5: evidence files for administrators (FE-INT-004 replaced, plus one page per file).
// The generated page asked for an evidence id in a box above a row of buttons. The restore button sent an empty body, so it
// always failed: the service needs the backup folder to restore from. Here each unfinished upload carries its own plan and its
// own repair button, and each file has a page showing its life, where it came from, and the actions that apply to its state.
import { route, navigate, href } from './g1-core.js';
import { pageHead, card, tabs, table, kv, timeline } from './g1-ui.js';
import {
  h,
  api,
  fmt,
  B7,
  ADMIN,
  button,
  banner,
  toast,
  toastError,
  when,
  whenBoth,
  refCell,
  personCell,
  perform,
  dialogForm,
  confirmThen,
  withLoading,
  announce,
  poll,
  statusPill,
  figures,
  rowActions,
  whatThisIs,
} from './g5-kit.js';

/** A host that loads with a skeleton and retry, refreshes quietly, and tells a screen reader once when it first has content. */
function panelHost(ctx, spec) {
  const host = h('div', { class: 'g5-panel' });
  let announced = false;
  const view = withLoading(host, () => spec.load(), (d, helpers) => spec.render(d, helpers), {
    signal: ctx.signal,
    isEmpty: spec.isEmpty,
    emptyState: spec.emptyState,
    skeletonLines: spec.lines || 3,
    onData: () => {
      if (announced) return;
      announced = true;
      announce(`${typeof ctx.def?.title === 'string' ? ctx.def.title : 'This list'} loaded`);
    },
  });
  if (spec.every) poll(() => view.reload(), spec.every, { signal: ctx.signal, immediate: false });
  host.reload = () => view.reload();
  return host;
}


/* ───────────── wording ───────────── */
const STATE_WORDS = {
  uploading: { label: 'Still uploading', tone: 'info', text: 'The candidate’s device is still sending it.' },
  scanning: { label: 'Being checked', tone: 'info', text: 'Checks for harmful content are running.' },
  quarantined: { label: 'Held back', tone: 'warn', text: 'A check failed. It cannot be opened until an administrator decides.' },
  sealed: { label: 'Sealed and safe', tone: 'ok', text: 'Stored, encrypted and fingerprinted. Nothing can change it.' },
  held: { label: 'On legal hold', tone: 'warn', text: 'It cannot be deleted while the hold lasts, even after its retention ends.' },
  expired: { label: 'Past its retention', tone: 'warn', text: 'It can now be deleted by the retention job.' },
  pending_deletion: { label: 'Waiting to be deleted', tone: 'warn', text: 'Deletion has been decided and is under way.' },
  delete_failed: { label: 'Deletion failed', tone: 'bad', text: 'It should be gone but could not be removed. It will be retried.' },
  deleted: { label: 'Deleted', tone: 'neutral', text: 'Gone for good. Its key was destroyed and a deletion certificate exists.' },
};
const stateWords = (s) => STATE_WORDS[s] || { label: fmt.words(s), tone: 'neutral', text: '' };
const statePill = (s) => statusPill(stateWords(s).tone === 'neutral' ? 'ended' : stateWords(s).tone === 'ok' ? 'active' : stateWords(s).tone === 'warn' ? 'warning' : stateWords(s).tone === 'bad' ? 'failed' : 'info', stateWords(s).label);

const STEP_WORDS = {
  captured: 'Recorded on the candidate’s device',
  uploaded: 'Finished uploading',
  sealed: 'Sealed and fingerprinted',
  scanned: 'Checked for harmful content',
  viewed: 'Opened by someone',
  exported: 'Exported',
  restored: 'Restored from a backup',
  held: 'Put on legal hold',
  released_hold: 'Legal hold lifted',
  deleted: 'Deleted',
};
const stepWords = (s) => STEP_WORDS[s] || fmt.words(s);

const UPLOAD_ACTIONS = {
  resume: { label: 'Can resume', text: (p) => `The device can carry on from byte ${fmt.number ? fmt.number(p.resumeFromOffset) : p.resumeFromOffset}.`, tone: 'info' },
  restart: { label: 'Must start over', text: () => 'The stored pieces overlap or leave gaps, so the upload cannot be saved. The device has to send it again.', tone: 'bad' },
  repair_counter: { label: 'Counter is wrong', text: (p) => `The database says ${p.databaseBytes} bytes arrived, the disk holds ${p.contiguousBytes}. Repair the counter so the upload can resume.`, tone: 'warn' },
  ready_to_seal: { label: 'Ready to seal', text: () => 'Every byte is there. It only needs sealing.', tone: 'ok' },
  none: { label: 'Nothing to do', text: () => 'It is not uploading.', tone: 'neutral' },
};

const bytesWords = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (v < 1024) return `${v} B`;
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1073741824) return `${(v / 1048576).toFixed(1)} MB`;
  return `${(v / 1073741824).toFixed(2)} GB`;
};

const evidenceHref = (id) => href(`/admin/evidence/${encodeURIComponent(id)}`);
const evidenceLink = (id) => h('a', { href: evidenceHref(id) }, h('code', { title: String(id) }, fmt.shortId(id)));

/** Shows the plain values of an object (numbers, text, yes or no) as labelled facts. Nested values are skipped, never dumped. */
function plainFacts(obj, labels = {}) {
  const pairs = Object.entries(obj || {})
    .filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => [labels[k] || fmt.words(k), typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v === null ? '—' : String(v)]);
  return pairs.length ? kv(pairs) : h('p', { class: 'muted' }, 'Nothing to show.');
}

/* ───────────── overview ───────────── */
function overviewTab(ctx) {
  const lookup = h('input', { class: 'input', type: 'text', 'aria-label': 'Evidence reference', placeholder: 'Paste an evidence reference', autocomplete: 'off' });
  const open = () => {
    const id = lookup.value.trim();
    if (id) navigate(`/admin/evidence/${encodeURIComponent(id)}`);
  };
  lookup.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') open();
  });
  const host = panelHost(ctx, {
    every: 60000,
    load: async () => {
      const [census, report] = await Promise.all([api.get(`${B7}/evidence/census`, { signal: ctx.signal, quiet: true }), api.get(`${B7}/uploads/report`, { signal: ctx.signal, quiet: true })]);
      return { census, report };
    },
    render: ({ census, report }) => {
      const by = census.byState || {};
      const order = ['uploading', 'scanning', 'quarantined', 'sealed', 'held', 'expired', 'pending_deletion', 'delete_failed', 'deleted'];
      return h(
        'div',
        { class: 'stack stack-5' },
        report.alertRaised ? banner({ kind: 'warn', title: 'Uploads are failing more than they should', body: `${report.stalled.length} uploads have stalled and ${report.completionPercent}% finished in the last ${report.windowHours} hours. An operations alert was raised.`, live: false }) : null,
        figures([
          { label: 'Files in total', value: census.total },
          { label: `Started in ${report.windowHours} hours`, value: report.started },
          { label: 'Finished sealing', value: `${report.completionPercent}%`, hint: `${report.sealed} of ${report.started}`, tone: report.completionPercent < 90 && report.started >= 20 ? 'warn' : '' },
          { label: 'Stalled', value: report.stalled.length, tone: report.stalled.length ? 'warn' : '' },
          { label: 'Held back', value: report.quarantined, tone: report.quarantined ? 'warn' : '' },
          { label: 'Deletion failed', value: report.deleteFailed, tone: report.deleteFailed ? 'bad' : '' },
        ]),
        card({
          title: 'Every file, by where it is in its life',
          body: table({
            caption: 'Files by state',
            pageSize: 20,
            rows: order.filter((s) => by[s]).map((s) => ({ state: s, count: by[s] })),
            empty: { title: 'No evidence files yet' },
            columns: [
              { key: 'state', label: 'State', render: (r) => statePill(r.state) },
              { key: 'count', label: 'Files', num: true, render: (r) => String(r.count) },
              { key: 'text', label: 'What it means', render: (r) => stateWords(r.state).text },
            ],
          }),
        }),
      );
    },
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    card({ title: 'Look up a file', subtitle: 'Paste the reference shown in a quarantine row, an incident or an audit entry.', body: h('div', { class: 'cluster' }, lookup, button({ label: 'Open the file', variant: 'primary', onClick: open })) }),
    host,
  );
}

/* ───────────── unfinished uploads ───────────── */
function repairUpload(id, reload) {
  return confirmThen(
    { title: 'Repair the upload counter?', consequence: 'The database is told that only the bytes actually on disk have arrived, never more. The device then resumes from there.', confirmLabel: 'Repair it' },
    () => perform('repair_upload', () => api.post(`${B7}/evidence/${encodeURIComponent(id)}/upload-repair`, {}), { success: (o) => `Repaired. ${bytesWords(o.receivedBytes)} are now counted.`, reload }),
  );
}

function stuckTab(ctx) {
  const host = panelHost(ctx, {
    every: 60000,
    load: () => api.get(`${B7}/evidence/uploads/stale`, { signal: ctx.signal, quiet: true }),
    render: (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        banner({ kind: d.count ? 'warn' : 'ok', title: d.count ? `${d.count} upload${d.count === 1 ? ' has' : 's have'} been going for over half an hour` : 'No upload is stuck', live: false }),
        table({
          caption: 'Uploads that have not finished',
          pageSize: 15,
          empty: { title: 'Nothing is stuck', message: 'Uploads that have run for more than 30 minutes appear here with a plan for each.' },
          rows: d.uploads || [],
          columns: [
            { key: 'evidenceId', label: 'File', render: (r) => evidenceLink(r.evidenceId) },
            { key: 'expectedBytes', label: 'Arrived', render: (r) => `${bytesWords(r.contiguousBytes)} of ${bytesWords(r.expectedBytes)}` },
            { key: 'chunks', label: 'Pieces', num: true, render: (r) => String(r.chunks) },
            { key: 'action', label: 'What to do', render: (r) => h('div', {}, statusPill(UPLOAD_ACTIONS[r.action]?.tone === 'ok' ? 'active' : UPLOAD_ACTIONS[r.action]?.tone === 'bad' ? 'failed' : UPLOAD_ACTIONS[r.action]?.tone === 'warn' ? 'warning' : 'info', UPLOAD_ACTIONS[r.action]?.label || fmt.words(r.action)), h('p', { class: 'small muted' }, (UPLOAD_ACTIONS[r.action] || UPLOAD_ACTIONS.none).text(r))) },
            { key: 'id', label: 'Actions', render: (r) => rowActions(r.action === 'repair_counter' ? button({ label: 'Repair the counter', size: 'sm', variant: 'primary', onClick: () => repairUpload(r.evidenceId, () => host.reload()) }) : null, button({ label: 'Open', size: 'sm', onClick: () => navigate(`/admin/evidence/${encodeURIComponent(r.evidenceId)}`) })) },
          ],
        }),
      ),
  });
  return host;
}

/* ───────────── copies made from deleted files ───────────── */
function leftoversTab(ctx) {
  return panelHost(ctx, {
    every: 120000,
    load: () => api.get(`${B7}/evidence/derivatives/outstanding`, { signal: ctx.signal, quiet: true }),
    render: (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('When an evidence file is deleted, everything made from it (a thumbnail, a transcript, a reviewer clip, an exported bundle) has to be deleted too. Anything listed here is still there after its source is gone.'),
        banner({ kind: (d.items || []).length ? 'bad' : 'ok', title: (d.items || []).length ? `${d.items.length} copies outlived the file they came from` : 'Every copy was removed with its file', live: false }),
        table({
          caption: 'Copies that outlived their source',
          pageSize: 15,
          exportName: 'leftover-copies',
          empty: { title: 'Nothing is left behind' },
          rows: d.items || [],
          columns: [
            { key: 'evidence_id', label: 'Deleted file', render: (r) => evidenceLink(r.evidence_id) },
            { key: 'kind', label: 'What the copy is', render: (r) => fmt.words(r.kind) },
            { key: 'ref', label: 'Where it is', render: (r) => h('code', { class: 'g5-wrap' }, r.ref) },
          ],
        }),
      ),
  });
}

/* ───────────── storage ───────────── */
function storageTab(ctx) {
  return panelHost(ctx, {
    load: () => api.get(`${B7}/evidence/storage-providers`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const fsr = d.filesystem || {};
      const checks = [
        ['Write a test file', fsr.put],
        ['Read it back unchanged', fsr.get],
        ['Find it in the listing', fsr.list],
        ['Delete it again', fsr.deleted],
      ];
      return h(
        'div',
        { class: 'stack stack-5' },
        card({ title: 'Where files can be kept', body: h('ul', { class: 'g5-plain-list' }, (d.providers || []).map((p) => h('li', {}, fmt.words(p)))) }),
        card({
          title: 'A test just now on the local disk',
          subtitle: 'The service wrote a small random file, read it back, listed it and deleted it.',
          tone: fsr.ok === false ? 'bad' : 'ok',
          body: h('div', { class: 'stack' }, banner({ kind: fsr.ok === false ? 'bad' : 'ok', title: fsr.ok === false ? 'The local disk failed the test' : 'The local disk passed', live: false }), kv(checks.map(([l, v]) => [l, v === undefined ? '—' : v ? 'Worked' : 'Failed'])), fsr.error ? h('p', { class: 'muted' }, fsr.error) : null),
        }),
      );
    },
  });
}

route('/admin/integration/evidence', {
  replaces: true,
  title: 'Evidence files',
  roles: ADMIN,
  code: 'FE-INT-004',
  nav: { group: 'Integration', label: 'Evidence files', icon: 'archive', order: 4, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Evidence files', lede: 'Files from exams: where each is in its life, whether it finished uploading, and where it came from.' }),
      tabs({
        label: 'Evidence',
        tabs: [
          { id: 'overview', label: 'Overview', render: () => overviewTab(ctx) },
          { id: 'uploads', label: 'Unfinished uploads', render: () => stuckTab(ctx) },
          { id: 'leftovers', label: 'Copies left behind', render: () => leftoversTab(ctx) },
          { id: 'storage', label: 'Storage', render: () => storageTab(ctx) },
        ],
      }),
    );
  },
});

/* ═════════════════════════ one file ═════════════════════════ */
const SCAN_WORDS = {
  clean: { text: 'Nothing wrong was found.', kind: 'ok' },
  suspicious: { text: 'Something looks odd, but it is not certainly harmful.', kind: 'warn' },
  infected: { text: 'Harmful content was found.', kind: 'bad' },
  error: { text: 'The scanner could not give an answer.', kind: 'warn' },
};
const FINDING_WORDS = {
  no_end_marker: 'The image does not end where an image should.',
  data_after_end_marker: 'There is extra data after the end of the image.',
  script_in_media: 'Script text is hidden inside a media file.',
  embedded_archive: 'A compressed archive is embedded in it.',
  archive_bomb: 'It is a compressed archive that would expand enormously.',
  executable_content_in_media: 'A program is hidden inside a media file.',
  antivirus_test_signature: 'It carries the antivirus test signature.',
  content_does_not_match_declared_type: 'Its contents do not match its stated type.',
};
const findingText = (f) => FINDING_WORDS[typeof f === 'string' ? f : f.code] || fmt.words(typeof f === 'string' ? f : f.code);

function scanFile(id, onDone) {
  return confirmThen(
    { title: 'Scan this file now?', consequence: 'The file is read, decrypted in memory and checked. Nothing is changed, and the result is kept.', confirmLabel: 'Scan it' },
    async () => {
      const out = await perform('scan_evidence', () => api.post(`${B7}/evidence/${encodeURIComponent(id)}/scan`, {}));
      if (out === undefined) return;
      onDone(out);
    },
  );
}

function scanResult(out) {
  const v = SCAN_WORDS[out.verdict] || { text: fmt.words(out.verdict), kind: 'info' };
  const d = out.detail || {};
  const own = d.builtin || {};
  return card({
    title: 'Result of the scan',
    subtitle: out.engine === 'builtin+clamd' ? 'Built-in checks and the ClamAV scanner.' : 'Built-in checks only. No ClamAV scanner is configured.',
    tone: v.kind,
    body: h(
      'div',
      { class: 'stack' },
      banner({ kind: v.kind, title: v.text, live: false }),
      [...(own.hold || []), ...(own.warn || [])].length ? h('div', {}, h('h4', {}, 'Built-in checks'), h('ul', { class: 'g5-plain-list' }, [...(own.hold || []), ...(own.warn || [])].map((c) => h('li', {}, findingText(c))))) : null,
      (d.findings || []).length ? h('div', {}, h('h4', {}, 'Content analysis'), h('ul', { class: 'g5-plain-list' }, d.findings.map((f) => h('li', {}, `${f.level === 'infected' ? 'Serious: ' : 'Suspicious: '}${findingText(f)}`)))) : null,
      d.clamd ? h('div', {}, h('h4', {}, 'ClamAV'), h('p', {}, d.clamd.available ? (d.clamd.infected ? `It found ${d.clamd.signature || 'a signature'}.` : 'It found nothing.') : `It could not be reached${d.clamd.error ? ` (${d.clamd.error})` : ''}.`)) : null,
    ),
  });
}

function restoreFile(id, reload) {
  return dialogForm({
    title: 'Restore this file from a backup',
    description: 'Copies the file out of a backup and checks the copy against its sealed fingerprint. If the check fails, nothing changes.',
    submitLabel: 'Restore it',
    danger: true,
    size: 'lg',
    intro: banner({ kind: 'warn', title: 'Only sealed files can be restored', body: 'Deleted evidence can never come back: its deletion was certified and its key destroyed. A file that is already intact is left alone unless you force it.', live: false }),
    fields: [
      { name: 'backupDir', label: 'Backup folder on the server', type: 'text', required: true, maxLength: 400, hint: 'The folder of a verified backup, as the server sees it. The service checks the whole backup before it copies anything.' },
      { name: 'force', label: 'Replace the file even if it is intact', type: 'checkbox', required: false, hint: 'The current copy is set aside and put back if the restored one fails the check.' },
    ],
    onSubmit: async (v) => {
      const out = await perform('evidence_restore', () => api.post(`${B7}/evidence/${encodeURIComponent(id)}/restore`, { backupDir: v.backupDir.trim(), force: !!v.force }, { quiet: true }));
      if (out === undefined) throw new Error('The file was not restored.');
      if (out.restored) toast(out.replacedExisting ? 'Restored. The damaged copy was replaced.' : 'Restored.');
      else toast(out.reason === 'already_intact' ? 'The file is already intact, so nothing was changed.' : 'Nothing was restored.', { kind: 'info' });
      await reload();
    },
  });
}

function lifecycleCard(d) {
  const s = stateWords(d.state);
  const next = (d.transitions || {})[d.state] || [];
  return card({
    title: 'Where it is in its life',
    tone: s.tone === 'ok' ? 'ok' : s.tone === 'bad' ? 'bad' : s.tone === 'warn' ? 'warn' : '',
    body: h(
      'div',
      { class: 'stack' },
      h('p', {}, statePill(d.state), ' ', s.text),
      next.length ? h('p', { class: 'muted' }, `From here it can go to: ${next.map((n) => stateWords(n).label.toLowerCase()).join(', ')}.`) : h('p', { class: 'muted' }, 'It has no further states.'),
      (d.history || []).length
        ? timeline(d.history.map((r) => ({ at: r.at, title: `${stateWords(r.from_state).label} to ${stateWords(r.to_state).label.toLowerCase()}`, body: h('span', {}, 'By ', personCell(r.actor), r.reason ? `. ${r.reason}` : '') })), { reverse: true })
        : h('p', { class: 'muted' }, 'No change of state has been logged. The state shown is worked out from the file’s other records.'),
    ),
  });
}

function provenanceCard(p) {
  return card({
    title: 'Where it came from',
    subtitle: 'Every step is linked to the one before it, so a step cannot be removed or altered without it showing.',
    tone: p.verified ? 'ok' : 'bad',
    body: h(
      'div',
      { class: 'stack' },
      banner({ kind: p.verified ? 'ok' : 'bad', title: p.verified ? 'The history is intact' : 'The history has been tampered with or damaged', body: p.verified ? null : `It breaks at step ${p.problem?.brokenAt}: ${p.problem?.reason || 'the chain does not line up'}.`, live: false }),
      (p.steps || []).length ? timeline(p.steps.map((s) => ({ at: s.at, title: stepWords(s.step), body: h('span', {}, 'By ', personCell(s.actor)) }))) : h('p', { class: 'muted' }, 'No history is recorded for this file.'),
    ),
  });
}

function uploadPlanCard(plan, reload, id) {
  if (plan.action === 'none') return null;
  const a = UPLOAD_ACTIONS[plan.action] || UPLOAD_ACTIONS.none;
  return card({
    title: 'Its upload',
    tone: a.tone === 'bad' ? 'bad' : a.tone === 'warn' ? 'warn' : '',
    body: h('div', { class: 'stack' }, banner({ kind: a.tone === 'bad' ? 'bad' : a.tone === 'ok' ? 'ok' : 'warn', title: a.label, body: a.text(plan), live: false }), kv([['Expected size', bytesWords(plan.expectedBytes)], ['Counted by the database', bytesWords(plan.databaseBytes)], ['Safely on disk', bytesWords(plan.contiguousBytes)], ['Pieces stored', String(plan.chunks)]]), plan.action === 'repair_counter' ? button({ label: 'Repair the counter', variant: 'primary', onClick: () => repairUpload(id, reload) }) : null),
  });
}

route('/admin/evidence/:id', {
  title: 'Evidence file',
  roles: ADMIN,
  code: 'FE-INT-004',
  sample: { path: '/admin/evidence/$EVIDENCE_ID' },
  render(ctx) {
    const id = ctx.params.id;
    const scanHost = h('div', {});
    const host = panelHost(ctx, {
      load: async () => {
        const [life, prov, plan] = await Promise.all([api.get(`${B7}/evidence/${encodeURIComponent(id)}/lifecycle`, { signal: ctx.signal, quiet: true }), api.get(`${B7}/evidence/${encodeURIComponent(id)}/provenance`, { signal: ctx.signal, quiet: true }), api.get(`${B7}/evidence/${encodeURIComponent(id)}/upload-plan`, { signal: ctx.signal, quiet: true })]);
        return { life, prov, plan };
      },
      render: ({ life, prov, plan }) => {
        const reload = () => host.reload();
        const sealed = life.state === 'sealed';
        return h(
          'div',
          { class: 'stack stack-5' },
          h('div', { class: 'g5-two-col' }, lifecycleCard(life), provenanceCard(prov)),
          uploadPlanCard(plan, reload, id),
          card({
            title: 'What you can do',
            body: h(
              'div',
              { class: 'stack' },
              rowActions(
                button({ label: 'Scan for harmful content', icon: 'search', disabled: !sealed, onClick: () => scanFile(id, (out) => scanHost.replaceChildren(scanResult(out))) }),
                button({ label: 'Restore from a backup', icon: 'rotate-ccw', disabled: !sealed, variant: 'danger', onClick: () => restoreFile(id, reload) }),
              ),
              !sealed ? h('p', { class: 'small muted' }, 'Scanning and restoring apply only to sealed files.') : null,
            ),
          }),
          scanHost,
        );
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Evidence file', lede: h('span', {}, 'Reference ', refCell(id, { label: 'Copy evidence reference' })), back: { label: 'All evidence files', href: href('/admin/integration/evidence') } }), host);
  },
});

export { when, whenBoth, toastError };
