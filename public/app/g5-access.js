// MEASUR Proctoring frontend, Batch G5: access that is borrowed, held back or watched.
// Replaces the generated pages for emergency access (FE-SEC-001) and quarantined evidence (FE-SEC-002) with screens that act on
// the row in front of the administrator, and adds backup access (FE-SEC-010). Every request body here matches the service that
// reads it: the generated pages sent `reason` where the service reads `justification`, and `decision` where it reads `release`.
import { route, auth } from './g1-core.js';
import { pageHead, card, tabs, table, stat, empty, kv, timeline } from './g1-ui.js';
import {
  h,
  api,
  fmt,
  B6,
  B7,
  ADMIN,
  button,
  banner,
  toast,
  when,
  whenBoth,
  refCell,
  personCell,
  yesNo,
  minutesLeft,
  perform,
  dialogForm,
  confirmThen,
  withLoading,
  announce,
  poll,
  statusPill,
  permissionWords,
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


/* ═════════════════════════ emergency access ═════════════════════════ */

/** What each borrowable permission lets a person do. Only these four can ever be borrowed; nothing destructive is on the list. */
const BORROWABLE = [
  { value: 'evidence.view', label: 'See recorded evidence', hint: 'Open evidence files that belong to sessions you are not assigned to.' },
  { value: 'session.view', label: 'See live and past sessions', hint: 'Look at session detail and the live board.' },
  { value: 'incident.manage', label: 'Open and change incidents', hint: 'Create incidents and move them along.' },
  { value: 'policy.view', label: 'Read exam policies', hint: 'Read the rules a session ran under.' },
];

const STATUS_WORDS = {
  requested: 'Waiting for approval',
  active: 'In use',
  denied: 'Refused',
  ended: 'Ended early',
  expired: 'Ran out',
};

const MIN_JUSTIFICATION = 30;
const MAX_GRANT_MINUTES = 120;

function askForAccess(reload) {
  return dialogForm({
    title: 'Ask for emergency access',
    description: 'You borrow one permission for a short time. A different administrator must approve it, and every use is recorded.',
    submitLabel: 'Send the request',
    fields: [
      {
        name: 'scope',
        label: 'What do you need to be able to do',
        type: 'radio',
        required: true,
        options: BORROWABLE.map((b) => ({ value: b.value, label: b.label, hint: b.hint })),
      },
      {
        name: 'justification',
        label: 'Why it cannot wait',
        type: 'textarea',
        rows: 4,
        required: true,
        minLength: MIN_JUSTIFICATION,
        maxLength: 500,
        hint: `At least ${MIN_JUSTIFICATION} characters. The approver reads this before deciding, and it stays in the audit log.`,
      },
    ],
    onSubmit: async (v) => {
      await api.post(`${B6}/break-glass`, { scope: v.scope, justification: v.justification });
      toast('Request sent. Someone else must approve it before it works.');
      await reload();
    },
  });
}

function decideRequest(row, reload) {
  const mine = row.requester === auth.userRef();
  return dialogForm({
    title: 'Decide on this request',
    description: `${permissionWords(row.scope)}. Asked ${fmt.relative(row.requested_at)}.`,
    submitLabel: 'Record the decision',
    intro: h(
      'div',
      { class: 'stack' },
      h('blockquote', { class: 'g5-quote' }, row.justification),
      mine ? banner({ kind: 'warn', title: 'This is your own request', body: 'You cannot approve it. A different administrator has to.', live: false }) : null,
    ),
    fields: [
      {
        name: 'approve',
        label: 'Your decision',
        type: 'radio',
        required: true,
        options: [
          { value: 'yes', label: 'Approve', hint: 'The person gets this one permission, for the time you choose.', disabled: mine },
          { value: 'no', label: 'Refuse', hint: 'Nothing is granted. The request is closed.' },
        ],
      },
      {
        name: 'minutes',
        label: 'How many minutes it lasts',
        type: 'number',
        min: 5,
        max: MAX_GRANT_MINUTES,
        value: 30,
        required: false,
        hint: `Between 5 and ${MAX_GRANT_MINUTES}. Only used when you approve.`,
      },
    ],
    onSubmit: async (v) => {
      const approve = v.approve === 'yes';
      const out = await perform(
        'approve_break_glass',
        () => api.post(`${B6}/break-glass/${row.id}/decision`, { approve, minutes: Number(v.minutes) || 30 }, { quiet: true }),
        { success: approve ? 'Approved. The permission works until it runs out.' : 'Refused.' },
      );
      if (out === undefined) throw new Error('The decision was not recorded.');
      await reload();
    },
  });
}

function endAccess(row, reload) {
  return confirmThen(
    {
      title: row.status === 'requested' ? 'Withdraw this request?' : 'End this access now?',
      consequence:
        row.status === 'requested'
          ? 'The request is closed and nothing is granted.'
          : `${permissionWords(row.scope)} stops working for this person straight away.`,
      confirmLabel: row.status === 'requested' ? 'Withdraw' : 'End access',
      danger: row.status !== 'requested',
    },
    () => perform('end_break_glass', () => api.post(`${B6}/break-glass/${row.id}/end`, {}), { success: 'Ended.', reload }),
  );
}

function grantRows(rows, reload, { empty: emptyCopy }) {
  const me = auth.userRef();
  return table({
    caption: 'Emergency access requests',
    filter: rows.length > 8 ? { placeholder: 'Filter by person or permission', keys: ['requester', 'scope', 'justification'] } : null,
    exportName: 'emergency-access',
    pageSize: 15,
    initialSort: { key: 'requested_at', dir: 'desc' },
    empty: emptyCopy,
    rows,
    columns: [
      { key: 'scope', label: 'Permission', sort: true, render: (r) => h('div', {}, h('strong', {}, permissionWords(r.scope)), h('p', { class: 'small muted g5-clamp' }, r.justification)) },
      { key: 'requester', label: 'Asked by', sort: true, render: (r) => h('div', {}, personCell(r.requester), r.requester === me ? h('p', { class: 'small faint' }, 'You') : null) },
      { key: 'status', label: 'State', sort: true, render: (r) => statusPill(r.status, STATUS_WORDS[r.status]) },
      { key: 'requested_at', label: 'Asked', sort: true, render: (r) => whenBoth(r.requested_at) },
      {
        key: 'expires_at',
        label: 'Time left',
        render: (r) => {
          if (r.status !== 'active') return h('span', { class: 'faint' }, '—');
          const left = minutesLeft(r.expires_at);
          return left ? `${left} min` : 'Running out';
        },
      },
      { key: 'uses', label: 'Times used', num: true, render: (r) => String(r.uses ?? 0) },
      {
        key: 'id',
        label: 'Actions',
        render: (r) => {
          if (r.status === 'requested') {
            return rowActions(
              button({ label: 'Decide', size: 'sm', variant: 'primary', onClick: () => decideRequest(r, reload) }),
              r.requester === me ? button({ label: 'Withdraw', size: 'sm', onClick: () => endAccess(r, reload) }) : null,
            );
          }
          if (r.status === 'active') return rowActions(button({ label: 'End now', size: 'sm', variant: 'danger', onClick: () => endAccess(r, reload) }));
          return null;
        },
      },
    ],
  });
}

route('/admin/security/break-glass', {
  replaces: true,
  title: 'Emergency access',
  roles: ADMIN,
  code: 'FE-SEC-001',
  nav: { group: 'Security', label: 'Emergency access', icon: 'alert-circle', order: 1, groupOrder: 7 },
  render(ctx) {
    const hosts = {};
    const reloadAll = async () => Promise.all(Object.values(hosts).map((p) => p.reload?.()));
    const list = (status, emptyCopy) => {
      const host = panelHost(ctx, {
        every: status === 'requested' || status === 'active' ? 20000 : 0,
        load: () => api.get(`${B6}/break-glass${status ? `?status=${status}` : ''}`, { signal: ctx.signal, quiet: true }),
        render: (d) => grantRows(d.grants || [], reloadAll, { empty: emptyCopy }),
      });
      hosts[status || 'all'] = host;
      return host;
    };
    const summary = panelHost(ctx, {
      every: 20000,
      load: () => api.get(`${B6}/break-glass`, { signal: ctx.signal, quiet: true }),
      render: (d) => {
        const rows = d.grants || [];
        const count = (s) => rows.filter((r) => r.status === s).length;
        const mineOpen = rows.filter((r) => r.requester === auth.userRef() && ['requested', 'active'].includes(r.status)).length;
        return figures([
          { label: 'Waiting for a decision', value: count('requested'), tone: count('requested') ? 'warn' : '' },
          { label: 'In use right now', value: count('active'), tone: count('active') ? 'warn' : '' },
          { label: 'Yours, still open', value: mineOpen },
          { label: 'Shown in history', value: rows.length, hint: 'The most recent 200' },
        ]);
      },
    });
    hosts.summary = summary;
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Emergency access',
        lede: 'Borrow one permission for a short time when you cannot do your job without it. Always with a reason, always approved by someone else, always on record.',
        actions: [button({ label: 'Ask for emergency access', variant: 'primary', icon: 'unlock', onClick: () => askForAccess(reloadAll) })],
      }),
      whatThisIs(`Only four permissions can be borrowed, for at most ${MAX_GRANT_MINUTES} minutes. Nothing that deletes or changes configuration can be borrowed.`),
      summary,
      tabs({
        label: 'Requests',
        tabs: [
          { id: 'waiting', label: 'Waiting for a decision', render: () => list('requested', { title: 'No requests are waiting', message: 'When someone asks for emergency access it appears here for a different administrator to decide.' }) },
          { id: 'inuse', label: 'In use', render: () => list('active', { title: 'No emergency access is in use', message: 'Approved access that has not run out or been ended shows here with the time left.' }) },
          { id: 'history', label: 'Everything', render: () => list('', { title: 'No requests yet', message: 'Nobody has asked for emergency access.' }) },
        ],
      }),
    );
  },
});

/* ═════════════════════════ quarantine, misuse of evidence, who watched ═════════════════════════ */

const REASON_WORDS = {
  antivirus_test_signature: 'It carries the antivirus test signature.',
  executable_content_in_media: 'A program file is hidden inside a media file.',
  content_does_not_match_declared_type: 'The contents do not match the file type it claims to be.',
  scanner_unavailable: 'The virus scanner could not be reached, so it could not be cleared.',
};
const reasonWords = (code) => (code.startsWith('scanner:') ? `The virus scanner flagged it (${code.slice(8) || 'positive'}).` : REASON_WORDS[code] || fmt.words(code));

const QUARANTINE_STATES = [
  { id: 'held', state: 'quarantined', label: 'Held back', none: { title: 'Nothing is being held', message: 'Files that fail a check are held here until you decide.' } },
  { id: 'released', state: 'released', label: 'Released', none: { title: 'Nothing has been released', message: 'Files you release return to normal use and appear here.' } },
  { id: 'rejected', state: 'rejected', label: 'Rejected', none: { title: 'Nothing has been rejected', message: 'Files you reject stay unusable and appear here.' } },
];

function decideOnFile(row, reload) {
  return dialogForm({
    title: 'Decide on this file',
    size: 'md',
    submitLabel: 'Record the decision',
    intro: h(
      'div',
      { class: 'stack' },
      h('p', {}, 'It was held back because:'),
      h('ul', { class: 'g5-plain-list' }, (row.reasons || []).map((c) => h('li', {}, reasonWords(c)))),
      h('p', { class: 'small muted' }, `Evidence reference ${row.evidence_id}`),
    ),
    fields: [
      {
        name: 'release',
        label: 'What should happen to it',
        type: 'radio',
        required: true,
        options: [
          { value: 'release', label: 'Release it', hint: 'It returns to normal use. Reviewers and officers can open it, and the checks do not run again.' },
          { value: 'reject', label: 'Reject it', hint: 'It stays unusable. Nobody can open, export or run it through AI.' },
        ],
      },
      { name: 'note', label: 'Why you decided this', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 200, hint: 'Kept with the decision in the audit log.' },
    ],
    onSubmit: async (v) => {
      const release = v.release === 'release';
      await api.post(`${B6}/quarantine/${encodeURIComponent(row.evidence_id)}/decision`, { release, note: v.note });
      toast(release ? 'Released. It can be used again.' : 'Rejected. It stays unusable.');
      await reload();
    },
  });
}

function quarantineTable(rows, state, reload) {
  return table({
    caption: 'Evidence files held for checking',
    pageSize: 15,
    exportName: `quarantine-${state}`,
    filter: rows.length > 8 ? { placeholder: 'Filter by reference or reason', keys: ['evidence_id'] } : null,
    initialSort: { key: 'entered_at', dir: 'desc' },
    empty: QUARANTINE_STATES.find((s) => s.state === state).none,
    rows,
    columns: [
      { key: 'evidence_id', label: 'File', render: (r) => refCell(r.evidence_id, { label: 'Copy evidence reference' }) },
      {
        key: 'reasons',
        label: 'Why it was held',
        render: (r) => h('ul', { class: 'g5-plain-list' }, (r.reasons || []).map((c) => h('li', {}, reasonWords(c)))),
      },
      { key: 'entered_at', label: 'Held since', sort: true, render: (r) => whenBoth(r.entered_at) },
      state === 'quarantined'
        ? { key: 'state', label: 'Action', render: (r) => rowActions(button({ label: 'Decide', size: 'sm', variant: 'primary', onClick: () => decideOnFile(r, reload) }), button({ label: 'Where it came from', size: 'sm', onClick: () => { location.hash = `#/admin/evidence/${encodeURIComponent(r.evidence_id)}`; } })) }
        : { key: 'decided_by', label: 'Decided', render: (r) => h('div', {}, personCell(r.decided_by), h('p', { class: 'small faint' }, r.decided_at ? fmt.relative(r.decided_at) : '')) },
    ],
  });
}

const ABUSE_WORDS = {
  repeated_denials: { title: 'Kept trying after being refused', detail: (r) => `${r.denied} refused attempts in ten minutes.` },
  bulk_access: { title: 'Opened a very large number of files', detail: (r) => `${r.distinct_targets} different files in one hour.` },
  export_after_denial: { title: 'Exported soon after being refused', detail: (r) => `${r.denied} export${Number(r.denied) === 1 ? '' : 's'} within fifteen minutes of a refusal.` },
};

function reviewSignal(row, dismiss, reload) {
  return confirmThen(
    {
      title: dismiss ? 'Dismiss this signal?' : 'Mark it as reviewed?',
      consequence: dismiss ? 'You are saying this was normal use. The signal closes as dismissed.' : 'You have looked into it and acted where needed. The signal closes as reviewed.',
      confirmLabel: dismiss ? 'Dismiss' : 'Mark reviewed',
    },
    () => perform('review_evidence_abuse', () => api.post(`${B6}/evidence-abuse/${row.id}/review`, { dismiss }), { success: dismiss ? 'Dismissed.' : 'Marked as reviewed.', reload }),
  );
}

function abuseTable(rows, reload) {
  return table({
    caption: 'Signals of possible misuse of evidence',
    pageSize: 15,
    initialSort: { key: 'at', dir: 'desc' },
    empty: { title: 'No open signals', message: 'The checks look for repeated refusals, bulk opening and exporting after a refusal. None has fired.' },
    rows,
    columns: [
      { key: 'kind', label: 'What was seen', render: (r) => h('div', {}, h('strong', {}, (ABUSE_WORDS[r.kind] || { title: fmt.words(r.kind) }).title), ABUSE_WORDS[r.kind] ? h('p', { class: 'small muted' }, ABUSE_WORDS[r.kind].detail(r)) : null) },
      { key: 'actor', label: 'Who', sort: true, render: (r) => personCell(r.actor) },
      { key: 'at', label: 'Noticed', sort: true, render: (r) => whenBoth(r.at) },
      {
        key: 'id',
        label: 'Action',
        render: (r) => rowActions(button({ label: 'Reviewed', size: 'sm', variant: 'primary', onClick: () => reviewSignal(r, false, reload) }), button({ label: 'Dismiss', size: 'sm', onClick: () => reviewSignal(r, true, reload) })),
      },
    ],
  });
}

function streamAccessPanel(ctx) {
  const state = { since: '24h', viewer: '', sessionId: '' };
  const windows = { '1h': 3600000, '24h': 86400000, '7d': 604800000 };
  const host = h('div', { class: 'stack' });
  const results = h('div', {});
  const query = () => {
    const p = new URLSearchParams();
    if (windows[state.since]) p.set('since', new Date(Date.now() - windows[state.since]).toISOString());
    if (state.viewer) p.set('viewer', state.viewer);
    if (state.sessionId) p.set('sessionId', state.sessionId);
    return p.toString();
  };
  const body = panelHost(ctx, {
    load: async () => {
      const q = query();
      const [views, odd] = await Promise.all([
        api.get(`${B7}/media/stream-access?${q}`, { signal: ctx.signal, quiet: true }),
        api.get(`${B7}/media/stream-access/anomalies?${q.split('&').filter((s) => s.startsWith('since')).join('&')}`, { signal: ctx.signal, quiet: true }),
      ]);
      return { views: views.views || [], anomalies: odd.anomalies || [] };
    },
    render: (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        d.anomalies.length
          ? card({
              title: 'Worth a second look',
              subtitle: 'Patterns the audit flags on its own.',
              tone: 'warn',
              body: h(
                'ul',
                { class: 'g5-plain-list' },
                d.anomalies.map((a) =>
                  h(
                    'li',
                    {},
                    a.kind === 'many_sessions_in_an_hour'
                      ? [personCell(a.viewer), ` watched ${a.sessions} different sessions in the hour starting ${fmt.dateTime(a.hour)}.`]
                      : a.kind === 'viewed_without_assignment'
                        ? [personCell(a.viewer), ' watched a session they were not assigned to, ', refCell(a.sessionId), '.']
                        : [personCell(a.viewer), ` ${fmt.words(a.kind).toLowerCase()}.`],
                  ),
                ),
              ),
            })
          : banner({ kind: 'ok', title: 'Nothing unusual in this period', live: false }),
        table({
          caption: 'Who watched which live feed',
          pageSize: 20,
          exportName: 'stream-access',
          filter: d.views.length > 10 ? { placeholder: 'Filter this list', keys: ['viewer', 'role', 'purpose', 'sessionId', 'kind'] } : null,
          initialSort: { key: 'joinedAt', dir: 'desc' },
          empty: { title: 'Nobody watched a feed in this period', message: 'Watching live video is logged for every role.' },
          rows: d.views,
          columns: [
            { key: 'viewer', label: 'Viewer', sort: true, render: (r) => personCell(r.viewer) },
            { key: 'role', label: 'Role', sort: true, render: (r) => fmt.words(r.role) },
            { key: 'sessionId', label: 'Session', render: (r) => refCell(r.sessionId) },
            { key: 'kind', label: 'Feed', render: (r) => fmt.words(r.kind) },
            { key: 'purpose', label: 'Reason given', render: (r) => r.purpose || h('span', { class: 'faint' }, 'None recorded') },
            { key: 'joinedAt', label: 'Started', sort: true, render: (r) => whenBoth(r.joinedAt) },
            { key: 'seconds', label: 'Watched for', num: true, render: (r) => (r.seconds === null ? 'Still watching' : fmt.duration(r.seconds * 1000)) },
          ],
        }),
      ),
  });
  const apply = (patch) => {
    Object.assign(state, patch);
    body.reload();
  };
  const filters = h(
    'div',
    { class: 'g5-filter-row' },
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Period'), h('select', { class: 'select', 'aria-label': 'Period', onChange: (e) => apply({ since: e.target.value }) }, [['1h', 'Last hour'], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['all', 'Everything kept']].map(([v, l]) => h('option', { value: v, selected: v === state.since }, l)))),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Viewer reference'), h('input', { class: 'input', type: 'search', 'aria-label': 'Viewer reference', placeholder: 'Anyone', onChange: (e) => apply({ viewer: e.target.value.trim() }) })),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Session reference'), h('input', { class: 'input', type: 'search', 'aria-label': 'Session reference', placeholder: 'Any session', onChange: (e) => apply({ sessionId: e.target.value.trim() }) })),
  );
  host.append(filters, results, body);
  return host;
}

route('/admin/security/quarantine', {
  replaces: true,
  title: 'Quarantined evidence',
  roles: ADMIN,
  code: 'FE-SEC-002',
  nav: { group: 'Security', label: 'Quarantined evidence', icon: 'archive', order: 2, groupOrder: 7 },
  render(ctx) {
    const lists = {};
    const reload = async () => {
      await Promise.all(Object.values(lists).map((l) => l.reload?.()));
    };
    const heldHost = panelHost(ctx, {
      every: 30000,
      load: () => api.get(`${B6}/quarantine?state=quarantined`, { signal: ctx.signal, quiet: true }),
      render: (d) => {
        const rows = d.items || [];
        return h('div', { class: 'stack' }, rows.length ? banner({ kind: 'warn', title: `${rows.length} file${rows.length === 1 ? ' is' : 's are'} waiting for you`, body: 'Held files cannot be opened, exported or sent to AI until you release them.', live: false }) : null, quarantineTable(rows, 'quarantined', reload));
      },
    });
    lists.held = heldHost;
    const stateTab = (s) => () => {
      const host = panelHost(ctx, { load: () => api.get(`${B6}/quarantine?state=${s.state}`, { signal: ctx.signal, quiet: true }), render: (d) => quarantineTable(d.items || [], s.state, reload) });
      lists[s.id] = host;
      return host;
    };
    const abuseHost = panelHost(ctx, {
      every: 60000,
      load: () => api.get(`${B6}/evidence-abuse?status=open`, { signal: ctx.signal, quiet: true }),
      render: (d) => abuseTable(d.signals || [], async () => abuseHost.reload()),
    });
    const closedAbuse = (status) => () =>
      panelHost(ctx, {
        load: () => api.get(`${B6}/evidence-abuse?status=${status}`, { signal: ctx.signal, quiet: true }),
        render: (d) =>
          table({
            caption: `Signals marked ${status}`,
            pageSize: 15,
            initialSort: { key: 'at', dir: 'desc' },
            empty: { title: `Nothing marked ${status}` },
            rows: d.signals || [],
            columns: [
              { key: 'kind', label: 'What was seen', render: (r) => (ABUSE_WORDS[r.kind] || { title: fmt.words(r.kind) }).title },
              { key: 'actor', label: 'Who', render: (r) => personCell(r.actor) },
              { key: 'at', label: 'Noticed', sort: true, render: (r) => whenBoth(r.at) },
            ],
          }),
      });
    const scan = () =>
      perform('evidence_abuse_scan', () => api.post(`${B6}/evidence-abuse/scan`, {}), {
        success: (out) => ((out?.flagged || []).length ? `${out.flagged.length} new signal${out.flagged.length === 1 ? '' : 's'} found.` : 'No new signals.'),
        reload: () => abuseHost.reload(),
      });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Quarantined evidence',
        lede: 'Files held back because something looked wrong, signs that evidence is being misused, and a record of who watched live video.',
      }),
      tabs({
        label: 'Evidence protection',
        tabs: [
          { id: 'held', label: 'Held back', render: () => heldHost },
          { id: 'released', label: 'Released', render: stateTab(QUARANTINE_STATES[1]) },
          { id: 'rejected', label: 'Rejected', render: stateTab(QUARANTINE_STATES[2]) },
          {
            id: 'misuse',
            label: 'Possible misuse',
            render: () =>
              h(
                'div',
                { class: 'stack' },
                h('div', { class: 'cluster between' }, h('p', { class: 'muted max-read' }, 'The checks run on their own. Run them now if you want to look right away.'), button({ label: 'Check now', icon: 'refresh', onClick: scan })),
                abuseHost,
                h('details', { class: 'g5-details' }, h('summary', {}, 'Already reviewed'), closedAbuse('reviewed')()),
                h('details', { class: 'g5-details' }, h('summary', {}, 'Dismissed'), closedAbuse('dismissed')()),
              ),
          },
          { id: 'watching', label: 'Who watched live video', render: () => streamAccessPanel(ctx) },
        ],
      }),
    );
  },
});

/* ═════════════════════════ backup access ═════════════════════════ */

const BACKUP_ACTIONS = [
  { value: 'list', label: 'See what backups exist', max: 240 },
  { value: 'download', label: 'Copy a backup out', max: 60 },
  { value: 'restore', label: 'Restore from a backup', max: 120, hint: 'Single use. The grant is used up the first time it works.' },
];

function grantBackupAccess(reload) {
  return dialogForm({
    title: 'Give someone backup access',
    description: 'A time-boxed grant for one kind of backup action. You approve it, they use it.',
    submitLabel: 'Grant access',
    fields: [
      { name: 'grantee', label: 'Who gets it (their staff reference)', type: 'text', required: true, hint: 'It cannot be you. Copy the reference from the audit log or from an emergency access request.', pattern: '^\\S+$', patternMessage: 'A reference has no spaces.' },
      { name: 'action', label: 'What they may do', type: 'radio', required: true, options: BACKUP_ACTIONS.map((a) => ({ value: a.value, label: a.label, hint: `Up to ${a.max} minutes.${a.hint ? ` ${a.hint}` : ''}` })) },
      { name: 'minutes', label: 'Minutes it stays open', type: 'number', min: 5, max: 240, value: 30, required: true, hint: 'The limit depends on the action. A longer time than allowed is cut to the limit.' },
      { name: 'reason', label: 'Why they need it', type: 'textarea', rows: 3, required: true, minLength: 15, maxLength: 300 },
    ],
    onSubmit: async (v) => {
      if (v.grantee === auth.userRef()) throw new Error('A different person must approve backup access, so you cannot grant it to yourself.');
      const out = await perform('backup_grant', () => api.post(`${B6}/backup-grants`, { grantee: v.grantee, action: v.action, minutes: Number(v.minutes), reason: v.reason }, { quiet: true }), { success: 'Granted.' });
      if (out === undefined) throw new Error('The grant was not recorded.');
      await reload();
    },
  });
}

route('/admin/security/backup-access', {
  title: 'Backup access',
  roles: ADMIN,
  code: 'FE-SEC-010',
  nav: { group: 'Security', label: 'Backup access', icon: 'database', order: 10, groupOrder: 7 },
  render(ctx) {
    const logHost = panelHost(ctx, {
      every: 45000,
      load: () => api.get(`${B6}/backup-access/log`, { signal: ctx.signal, quiet: true }),
      render: (d) => {
        const rows = (d.log || []).map((r) => ({ ...r, allowed: Boolean(Number(r.allowed)) }));
        const refused = rows.filter((r) => !r.allowed).length;
        return h(
          'div',
          { class: 'stack stack-5' },
          figures([
            { label: 'Attempts on record', value: rows.length, hint: 'The most recent 200' },
            { label: 'Allowed', value: rows.length - refused },
            { label: 'Refused', value: refused, tone: refused ? 'warn' : '' },
          ]),
          table({
            caption: 'Every attempt to list, copy or restore backups',
            pageSize: 20,
            exportName: 'backup-access-log',
            filter: rows.length > 10 ? { placeholder: 'Filter by person or action', keys: ['actor', 'action', 'reason'] } : null,
            initialSort: { key: 'at', dir: 'desc' },
            empty: { title: 'No attempts yet', message: 'Every try, allowed or refused, is written here.' },
            rows,
            columns: [
              { key: 'at', label: 'When', sort: true, render: (r) => whenBoth(r.at) },
              { key: 'actor', label: 'Who', sort: true, render: (r) => personCell(r.actor) },
              { key: 'action', label: 'Tried to', sort: true, render: (r) => (BACKUP_ACTIONS.find((a) => a.value === r.action) || { label: fmt.words(r.action) }).label },
              { key: 'allowed', label: 'Result', sort: true, render: (r) => statusPill(r.allowed ? 'approved' : 'denied', r.allowed ? 'Allowed' : 'Refused') },
              { key: 'reason', label: 'Because', render: (r) => (r.reason?.startsWith('grant:') ? 'A grant was in force' : r.reason === 'no_active_grant' ? 'Nobody had granted it' : r.reason === 'grant_already_used' ? 'The one-time grant was already used' : fmt.words(r.reason)) },
            ],
          }),
        );
      },
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Backup access',
        lede: 'Backups hold every candidate recording. Nobody lists, copies or restores them without a grant from someone else, and every attempt is written down.',
        actions: [button({ label: 'Give someone access', variant: 'primary', icon: 'key', onClick: () => grantBackupAccess(() => logHost.reload()) })],
      }),
      whatThisIs('Grants cannot be listed or withdrawn from here because the service does not offer that. They run out on their own, and a restore grant is used up the first time it works.'),
      logHost,
    );
  },
});

export { empty, kv, stat, timeline, when, yesNo };
