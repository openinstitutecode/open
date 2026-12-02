// MEASUR Proctoring frontend, Batch G5: secrets and credentials (FE-SEC-003 replaced).
// Three jobs on one page: rotate the signing and webhook secrets in the three steps the service enforces (stage, activate, retire),
// hand out short-lived service credentials and revoke them, and sign a person out everywhere. The generated page asked for the
// secret name and the fingerprint as typed text and could not mint a credential at all.
import { route } from './g1-core.js';
import { pageHead, card, tabs, table, kv, stepper } from './g1-ui.js';
import {
  h,
  api,
  fmt,
  B6,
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
  askReason,
  withLoading,
  announce,
  poll,
  statusPill,
  figures,
  rowActions,
  whatThisIs,
  minutesLeft,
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


/* ───────────── secret rotation ───────────── */
const SECRETS = [
  { name: 'jwt', label: 'Sign-in tokens', detail: 'The secret that signs every sign-in token. Changing it without an overlap signs everyone out.' },
  { name: 'webhook', label: 'Webhooks', detail: 'The secret that proves a message really came from the portal.' },
];

const ROTATION_WORDS = { staged: 'Staged, not yet in use', active: 'In use', retired: 'Retired' };

/** A secret made in the browser from the system random source. It is shown once and never sent anywhere until the person stages it. */
function randomSecret(bytes = 48) {
  const raw = new Uint8Array(bytes);
  crypto.getRandomValues(raw);
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Where a secret is in the rotation: which of the three steps is next. */
function stageOf(rows) {
  const staged = rows.find((r) => r.state === 'staged');
  const active = rows.find((r) => r.state === 'active');
  if (staged) return { step: 1, staged, active, text: 'A new secret is staged and accepted alongside the old one. Switch your issuer to it, restart, then activate it here.' };
  if (active && active.retire_after && Date.parse(active.retire_after) > Date.now()) {
    return { step: 2, active, text: `The new secret is in use. The old one is still accepted for ${minutesLeft(active.retire_after)} more minutes.` };
  }
  if (active) return { step: 3, active, text: 'The rotation is finished. The old secret is no longer accepted.' };
  return { step: -1, text: 'No rotation is in progress. Stage a new secret to begin.' };
}

function stageSecret(name, reload) {
  const label = SECRETS.find((s) => s.name === name)?.label || name;
  return dialogForm({
    title: `Stage a new secret for ${label.toLowerCase()}`,
    description: 'The new secret is accepted alongside the current one. Nothing switches over yet.',
    submitLabel: 'Stage it',
    intro: banner({
      kind: 'warn',
      title: 'Keep a copy before you stage it',
      body: 'The service keeps only a fingerprint in the database. The secret itself is held in memory, so a restart forgets it unless you also set it in the environment (PROCTOR_JWT_SECRET_NEXT or PROCTOR_WEBHOOK_SECRET_NEXT).',
      live: false,
    }),
    fields: [
      {
        name: 'secret',
        label: 'The new secret',
        type: 'password',
        required: true,
        minLength: 32,
        autocomplete: 'off',
        hint: 'At least 32 characters. Close this and use “Make a random secret” if you need a strong one.',
      },
    ],
    onSubmit: async (v) => {
      const out = await perform('rotate_secret', () => api.post(`${B6}/secret-rotations/${name}/stage`, { secret: v.secret }, { quiet: true }), {
        success: 'Staged. It is accepted next to the old one, but not in use yet.',
      });
      if (out === undefined) throw new Error('The secret was not staged.');
      await reload();
    },
  });
}

/** Opens a small dialog that makes a secret, shows it once, and lets the person copy it. */
function generateSecretDialog() {
  const value = randomSecret();
  const box = h('code', { class: 'g5-secret-box g5-wrap', 'data-testid': 'generated-secret' }, value);
  return dialogForm({
    title: 'A new random secret',
    description: 'Made in this browser. It has not been sent anywhere.',
    submitLabel: 'Done',
    size: 'md',
    intro: h('div', { class: 'stack' }, box, h('div', { class: 'cluster' }, button({ label: 'Copy it', icon: 'copy', onClick: async () => { await navigator.clipboard.writeText(value); toast('Copied.'); } })), banner({ kind: 'info', title: 'Shown once', body: 'Once you close this you cannot get it back. Paste it into the staging form and into your environment settings before you close.', live: false })),
    fields: [],
    onSubmit: async () => true,
  });
}

function activateSecret(row, reload) {
  const label = SECRETS.find((s) => s.name === row.name)?.label || row.name;
  return dialogForm({
    title: `Make the staged secret the main one for ${label.toLowerCase()}`,
    description: `Fingerprint ${row.fingerprint}`,
    submitLabel: 'Activate it',
    danger: true,
    intro: banner({ kind: 'warn', title: 'Do this only after your issuer has switched', body: 'Activating says the new secret is now the one signing. The old secret keeps working for the overlap below, then stops.', live: false }),
    fields: [{ name: 'overlapMinutes', label: 'Minutes the old secret keeps working', type: 'number', min: 1, max: 1440, value: 60, required: true, hint: 'Between 1 minute and 24 hours. Long enough for everything already signed to finish.' }],
    onSubmit: async (v) => {
      const out = await perform('rotate_secret', () => api.post(`${B6}/secret-rotations/${row.name}/activate`, { fingerprint: row.fingerprint, overlapMinutes: Number(v.overlapMinutes) }, { quiet: true }), {
        success: (o) => `Active. The old secret works until ${fmt.dateTime(o.oldAcceptedUntil)}.`,
      });
      if (out === undefined) throw new Error('The secret was not activated.');
      await reload();
    },
  });
}

function retireSecret(row, reload) {
  return confirmThen(
    {
      title: row.state === 'staged' ? 'Discard this staged secret?' : 'Retire this secret now?',
      consequence: row.state === 'staged' ? 'It is no longer accepted. Use this if you staged the wrong one.' : 'Anything still using it stops working straight away, even if the overlap has not ended.',
      confirmLabel: row.state === 'staged' ? 'Discard' : 'Retire it',
      danger: true,
    },
    () => perform('retire_secret', () => api.post(`${B6}/secret-rotations/${row.name}/retire`, { fingerprint: row.fingerprint }), { success: 'Done.', reload }),
  );
}

function rotationsTab(ctx) {
  const host = panelHost(ctx, {
    every: 30000,
    load: () => api.get(`${B6}/secret-rotations`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const rows = d.rotations || [];
      const reload = () => host.reload();
      return h(
        'div',
        { class: 'stack stack-5' },
        ...SECRETS.map((s) => {
          const mine = rows.filter((r) => r.name === s.name);
          const st = stageOf(mine);
          return card({
            title: s.label,
            subtitle: s.detail,
            tone: st.step === 1 ? 'warn' : '',
            body: h(
              'div',
              { class: 'stack' },
              stepper(['Stage the new secret', 'Activate it', 'Old secret stops'], st.step === -1 ? -1 : st.step),
              h('p', {}, st.text),
              rowActions(
                st.step === -1 || st.step === 3 ? button({ label: 'Stage a new secret', variant: 'primary', onClick: () => stageSecret(s.name, reload) }) : null,
                st.staged ? button({ label: 'Activate the staged secret', variant: 'primary', onClick: () => activateSecret(st.staged, reload) }) : null,
              ),
            ),
          });
        }),
        table({
          caption: 'Rotation history',
          pageSize: 10,
          initialSort: { key: 'staged_at', dir: 'desc' },
          empty: { title: 'No secret has been rotated', message: 'Each rotation you start is written here. Only fingerprints are kept, never the secrets.' },
          rows,
          columns: [
            { key: 'name', label: 'Secret', render: (r) => SECRETS.find((s) => s.name === r.name)?.label || r.name },
            { key: 'fingerprint', label: 'Fingerprint', render: (r) => refCell(r.fingerprint, { label: 'Copy fingerprint' }) },
            { key: 'state', label: 'State', sort: true, render: (r) => statusPill(r.state, ROTATION_WORDS[r.state]) },
            { key: 'staged_at', label: 'Staged', sort: true, render: (r) => whenBoth(r.staged_at) },
            { key: 'activated_at', label: 'Activated', render: (r) => when(r.activated_at) },
            { key: 'retire_after', label: 'Old one stops', render: (r) => (r.state === 'active' ? when(r.retire_after, { future: true }) : h('span', { class: 'faint' }, '—')) },
            { key: 'id', label: 'Action', render: (r) => (r.state === 'staged' ? rowActions(button({ label: 'Discard', size: 'sm', onClick: () => retireSecret(r, reload) })) : null) },
          ],
        }),
      );
    },
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Make a random secret', icon: 'key', onClick: generateSecretDialog })),
    whatThisIs('A rotation never has a moment where nothing works: the new secret is accepted first, then made the main one, and the old one stops by itself after the overlap you choose.'),
    host,
  );
}

/* ───────────── service credentials ───────────── */
const CREDENTIAL_SCOPES = [
  { value: 'portal.sync', label: 'Portal sync', hint: 'Read and write the data the portal exchanges with this service.' },
  { value: 'webhook.receive', label: 'Receive webhooks', hint: 'Deliver webhook messages into this service.' },
];

function showToken(out) {
  const token = h('code', { class: 'g5-secret-box g5-wrap' }, out.token);
  return dialogForm({
    title: 'Your service credential',
    description: `It stops working at ${fmt.dateTime(out.expiresAt)}.`,
    submitLabel: 'I have copied it',
    intro: h(
      'div',
      { class: 'stack' },
      banner({ kind: 'warn', title: 'Shown once', body: 'The token is not stored here. If you lose it, revoke this credential and make another.', live: false }),
      token,
      h('div', { class: 'cluster' }, button({ label: 'Copy the token', icon: 'copy', onClick: async () => { await navigator.clipboard.writeText(out.token); toast('Copied.'); } })),
      kv([['Credential id', refCell(out.jti, { label: 'Copy credential id' })], ['Can do', out.scopes.map((s) => (CREDENTIAL_SCOPES.find((c) => c.value === s) || { label: s }).label).join(', ')]]),
    ),
    fields: [],
    onSubmit: async () => true,
  });
}

function mintCredential(reload) {
  return dialogForm({
    title: 'Make a service credential',
    description: 'A token for another system. It lives for at most fifteen minutes and can only do what you tick.',
    submitLabel: 'Make the credential',
    fields: [
      { name: 'subject', label: 'Who it is for', type: 'text', required: true, pattern: '^[a-z0-9._-]{3,60}$', patternMessage: 'Use 3 to 60 characters: a to z, 0 to 9, dot, dash, underscore.', hint: 'A name for the system that will use it, for example portal-sync.' },
      { name: 'scopes', label: 'What it may do', type: 'radio', required: true, options: [...CREDENTIAL_SCOPES, { value: 'both', label: 'Both of the above', hint: 'Only if the same system needs both.' }] },
      { name: 'ttlSec', label: 'Seconds it lives', type: 'number', min: 30, max: 900, value: 600, required: true, hint: 'Between 30 and 900 (fifteen minutes).' },
    ],
    onSubmit: async (v) => {
      const scopes = v.scopes === 'both' ? CREDENTIAL_SCOPES.map((s) => s.value) : [v.scopes];
      const out = await perform('mint_service_credential', () => api.post(`${B6}/service-credentials`, { subject: v.subject, scopes, ttlSec: Number(v.ttlSec) }, { quiet: true }));
      if (out === undefined) throw new Error('No credential was made.');
      await reload();
      setTimeout(() => showToken(out), 0);
    },
  });
}

function revokeCredential(row, reload) {
  return askReason({
    title: `Revoke the credential for ${row.subject}`,
    consequence: 'It stops working immediately. This cannot be undone, but you can make another.',
    confirmLabel: 'Revoke it',
    danger: true,
    minLength: 5,
  }).then((reason) => (reason ? perform('revoke_service_credential', () => api.post(`${B6}/service-credentials/${encodeURIComponent(row.jti)}/revoke`, { reason }), { success: 'Revoked.', reload }) : undefined));
}

function credentialsTab(ctx) {
  const host = panelHost(ctx, {
    every: 30000,
    load: () => api.get(`${B6}/service-credentials`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const now = Date.now();
      const rows = (d.credentials || []).map((r) => ({ ...r, live: !r.revoked_at && Date.parse(r.expires_at) > now }));
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Working right now', value: rows.filter((r) => r.live).length, tone: rows.some((r) => r.live) ? 'warn' : '' },
          { label: 'Revoked', value: rows.filter((r) => r.revoked_at).length },
          { label: 'Made, most recent 200', value: rows.length },
        ]),
        table({
          caption: 'Service credentials',
          pageSize: 15,
          exportName: 'service-credentials',
          filter: rows.length > 8 ? { placeholder: 'Filter by system', keys: ['subject'] } : null,
          initialSort: { key: 'issued_at', dir: 'desc' },
          empty: { title: 'No credentials yet', message: 'Make one when another system needs a few minutes of access.' },
          rows,
          columns: [
            { key: 'subject', label: 'For', sort: true, render: (r) => h('strong', {}, r.subject) },
            { key: 'scopes', label: 'May do', render: (r) => (r.scopes || []).map((s) => (CREDENTIAL_SCOPES.find((c) => c.value === s) || { label: s }).label).join(', ') },
            { key: 'live', label: 'State', sort: true, render: (r) => (r.revoked_at ? statusPill('revoked', 'Revoked') : r.live ? statusPill('active', 'Working') : statusPill('expired', 'Ran out')) },
            { key: 'issued_at', label: 'Made', sort: true, render: (r) => whenBoth(r.issued_at) },
            { key: 'expires_at', label: 'Stops', render: (r) => when(r.expires_at, { future: true }) },
            { key: 'jti', label: 'Action', render: (r) => (r.live ? rowActions(button({ label: 'Revoke', size: 'sm', variant: 'danger', onClick: () => revokeCredential(r, () => host.reload()) })) : refCell(r.jti, { label: 'Copy credential id' })) },
          ],
        }),
      );
    },
  });
  return h('div', { class: 'stack stack-5' }, h('div', { class: 'cluster' }, button({ label: 'Make a credential', variant: 'primary', icon: 'plus', onClick: () => mintCredential(() => host.reload()) })), host);
}

/* ───────────── sign someone out ───────────── */
function signOutTab() {
  const form = () =>
    dialogForm({
      title: 'Sign someone out everywhere',
      description: 'Every sign-in token they hold stops working. They can sign in again afterwards.',
      submitLabel: 'Sign them out',
      danger: true,
      fields: [
        { name: 'userRef', label: 'Who (their staff reference)', type: 'text', required: true, pattern: '^\\S+$', patternMessage: 'A reference has no spaces.', hint: 'Copy it from the audit log or an emergency access request.' },
        { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 200 },
      ],
      onSubmit: async (v) => {
        const out = await perform('force_logout', () => api.post(`${B6}/force-logout`, { userRef: v.userRef.trim(), reason: v.reason }, { quiet: true }), { success: 'Done. Their tokens stop working now.' });
        if (out === undefined) throw new Error('Nobody was signed out.');
      },
    });
  return h(
    'div',
    { class: 'stack stack-5' },
    whatThisIs('Use this when an account may be in the wrong hands, or when someone has left. The block lasts 24 hours, which is longer than any sign-in token lives.'),
    h('div', { class: 'cluster' }, button({ label: 'Sign someone out everywhere', variant: 'danger', icon: 'log-out', onClick: form })),
  );
}

route('/admin/security/secrets', {
  replaces: true,
  title: 'Secrets and credentials',
  roles: ADMIN,
  code: 'FE-SEC-003',
  nav: { group: 'Security', label: 'Secrets and credentials', icon: 'key', order: 3, groupOrder: 7 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Secrets and credentials', lede: 'Change the secrets that sign tokens and webhooks without downtime, hand out credentials that expire in minutes, and cut off an account that should not be signed in.' }),
      tabs({
        label: 'Secrets',
        tabs: [
          { id: 'rotation', label: 'Rotate secrets', render: () => rotationsTab(ctx) },
          { id: 'credentials', label: 'Service credentials', render: () => credentialsTab(ctx) },
          { id: 'signout', label: 'Sign someone out', render: () => signOutTab() },
        ],
      }),
    );
  },
});

export { toastError };
