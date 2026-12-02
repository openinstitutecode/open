// MEASUR Proctoring frontend, Batch G6: Sign-in provider (FE-INT-002), Media providers (FE-INT-020) and Portal lookups (FE-INT-021).
// They replace three generated pages. The generated sign-in tools sent the pasted text under the wrong name ("metadata", where the
// server reads "document" and also needs the provider's address), so the server answered "not an object" however good the provider's
// metadata was; its key check needed the provider's address and key list and asked for neither; and its claim check needed the audience
// and issuer the token must have been made for, and asked for neither. The media providers page printed the raw adapter list. The portal lookups
// page asked for an exam code and a candidate reference typed from memory. G6 asks for what the server reads, explains each problem in words,
// and lets a candidate be chosen from the sessions list.
import {
  route,
  h,
  api,
  fmt,
  button,
  chip,
  banner,
  toast,
  card,
  pageHead,
  tabs,
  table,
  kv,
  ADMIN,
  when,
  whenBoth,
  figures,
  dialogForm,
  region,
  findings,
  verdict,
  detailButton,
  words,
  plural,
  act,
  inDialog,
  empty,
  refCell,
  whatThisIs,
  jsonView,
  searchBox,
} from './g6-kit.js';

/* ───────────── plain words for what the checks say ───────────── */
const META_PROBLEM = {
  not_object: 'What you pasted is not a JSON object. It should start with { and end with }.',
  issuer_mismatch: 'The provider’s own address inside the document is not the address you gave. A token from a different issuer could be accepted.',
  missing_issuer: 'The document does not say who the provider is.',
  missing_authorization_endpoint: 'There is no sign-in address. Candidates could not be sent to sign in.',
  missing_token_endpoint: 'There is no address to exchange a sign-in for a token.',
  missing_jwks_uri: 'There is no address for the provider’s signing keys, so tokens cannot be checked.',
  insecure_endpoint: 'An address is not secure (it starts with http, not https). Sign-in details could be read on the way.',
  no_pkce_s256: 'The provider does not support the safer code exchange (PKCE). Without it a stolen sign-in code can be used by someone else.',
  weak_signing_alg: 'The provider signs tokens with a weak method. Tokens could be forged.',
  unsupported_response_type: 'The provider does not offer the “code” sign-in flow this service uses.',
};
const CLAIM_PROBLEM = {
  expired: 'The token has run out.',
  not_yet_valid: 'The token is not valid yet. The clocks of the provider and this service may be out of step.',
  wrong_audience: 'The token was made for a different service.',
  wrong_issuer: 'The token came from a different provider than the one you expect.',
  missing_subject: 'The token does not say who signed in.',
  missing_expiry: 'The token has no expiry, so it would never run out.',
  missing_issued_at: 'The token does not say when it was made.',
  too_long_lived: 'The token lasts far longer than a sign-in should.',
};
const problemWord = (map) => (p) => map[p.code] || p.message || words(p.code);

function parseJsonObject(text, what) {
  let v;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new Error(`${what} is not valid JSON (${e.message.replace(/^JSON\.parse: /, '')}). Paste it exactly as the provider shows it.`);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${what} must be a JSON object, starting with { and ending with }.`);
  return v;
}

const urlField = { type: 'text', required: true, pattern: '^https://[^\\s/]+[^\\s]*$', patternMessage: 'An address starting with https://', maxLength: 300 };

/* ═══════════════════════════ sign-in provider ═══════════════════════════ */

function signInPage() {
  const out = h('div', { 'aria-live': 'polite' });
  const metadata = async () => {
    await dialogForm({
      title: 'Check the provider’s metadata',
      description: 'Providers publish a small JSON document, usually at /.well-known/openid-configuration on their address. Paste it here to see whether this service can use it safely.',
      size: 'lg',
      submitLabel: 'Check it',
      fields: [
        { name: 'issuer', label: 'The provider’s address', ...urlField, hint: 'The address you were given for the provider, for example https://login.example.ac.ke' },
        { name: 'document', label: 'The metadata document', type: 'textarea', rows: 10, required: true, maxLength: 60000 },
      ],
      onSubmit: async (v) => {
        const document = parseJsonObject(v.document, 'The metadata');
        const r = await api.post('/v1/admin/b7/oidc/validate-metadata', { document, issuer: v.issuer.trim().replace(/\/$/, '') }, { quiet: true });
        const errors = (r.problems || []).filter((p) => p.level === 'error');
        const warns = (r.problems || []).filter((p) => p.level !== 'error');
        out.replaceChildren(
          card({
            title: r.ok ? 'The provider’s metadata is usable' : 'The provider’s metadata has problems',
            body: h(
              'div',
              { class: 'stack' },
              verdict(r.ok, { passed: 'Usable', failed: 'Not usable' }),
              errors.length ? findings(errors, { tone: 'bad', key: 'none', describe: problemWord(META_PROBLEM), title: 'Must fix' }) : null,
              warns.length ? findings(warns, { tone: 'warn', key: 'none', describe: problemWord(META_PROBLEM), title: 'Should fix' }) : null,
              r.usable ? kv([['Provider', r.usable.issuer], ['Sign-in address', r.usable.authorizationEndpoint], ['Token address', r.usable.tokenEndpoint], ['Signing keys', r.usable.jwksUri], ['Safer code exchange (PKCE)', r.usable.pkceS256 === null ? 'Not stated' : r.usable.pkceS256 ? 'Supported' : 'Not supported']]) : null,
            ),
          }),
        );
        return true;
      },
    });
  };
  const keys = async () => {
    await dialogForm({
      title: 'Look at the provider’s signing keys',
      description: 'The provider’s keys change from time to time. Paste the key list the provider publishes (the jwks_uri address) to see what changed since this was last looked at.',
      size: 'lg',
      submitLabel: 'Look at the keys',
      fields: [
        { name: 'issuer', label: 'The provider’s address', ...urlField },
        { name: 'jwks', label: 'The key list', type: 'textarea', rows: 8, required: true, maxLength: 60000, hint: 'It looks like { "keys": [ … ] }.' },
      ],
      onSubmit: async (v) => {
        const jwks = parseJsonObject(v.jwks, 'The key list');
        if (!Array.isArray(jwks.keys)) throw new Error('The key list must contain a “keys” list.');
        const r = await inDialog('security.manage', () => api.post('/v1/admin/b7/oidc/observe-keys', { issuer: v.issuer.trim().replace(/\/$/, ''), jwks }, { quiet: true }));
        out.replaceChildren(
          card({
            title: r.first ? 'First time these keys have been seen' : r.added.length || r.removed.length ? 'The provider’s keys have changed' : 'The keys are unchanged',
            body: h(
              'div',
              { class: 'stack' },
              figures([{ label: 'Keys now', value: String(r.keys) }, { label: 'New', value: String(r.added.length) }, { label: 'Removed', value: String(r.removed.length), tone: r.removed.length ? 'warn' : undefined }]),
              r.added.length ? h('p', {}, 'New key ids: ', ...r.added.map((k) => h('code', { class: 'g6-key' }, k))) : null,
              r.removed.length ? h('p', {}, 'Removed key ids: ', ...r.removed.map((k) => h('code', { class: 'g6-key' }, k))) : null,
              r.first ? whatThisIs('This is the starting point. Paste the list again later, and any new or removed key will be shown. A key that appears or disappears without the provider announcing it is worth asking about.', { kind: 'info' }) : null,
              (r.risks || []).length ? findings(r.risks, { key: 'none', describe: (x) => (typeof x === 'string' ? x : x.message || x.code) }) : null,
            ),
          }),
        );
        return true;
      },
    });
  };
  const claims = async () => {
    await dialogForm({
      title: 'Check what a token says',
      description: 'Paste the claims inside a sign-in token (the middle part, decoded). The check says whether this service would accept it. The token itself is never needed.',
      size: 'lg',
      submitLabel: 'Check it',
      initial: { claims: JSON.stringify({ iss: 'https://login.example.ac.ke', sub: 'user-1', aud: 'measur-proctoring', exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000) }, null, 2) },
      fields: [
        { name: 'issuer', label: 'Who must have made it', ...urlField, hint: 'The provider’s address.' },
        { name: 'audience', label: 'Which service it must be for', type: 'text', required: true, maxLength: 200, hint: 'The client identifier the provider gave this service.' },
        { name: 'claims', label: 'The claims', type: 'textarea', rows: 9, required: true, maxLength: 20000 },
      ],
      onSubmit: async (v) => {
        const claims = parseJsonObject(v.claims, 'The claims');
        const r = await api.post('/v1/admin/b7/auth/validate-claims', { claims, audience: v.audience.trim(), issuer: v.issuer.trim().replace(/\/$/, '') }, { quiet: true });
        out.replaceChildren(card({ title: r.ok ? 'This service would accept the token' : 'This service would refuse the token', body: h('div', { class: 'stack' }, verdict(r.ok, { passed: 'Accepted', failed: 'Refused' }), findings(r.problems, { tone: 'bad', key: 'none', describe: problemWord(CLAIM_PROBLEM), title: 'Why it is refused', clean: 'Nothing is wrong with the claims.' }))}));
        return true;
      },
    });
  };
  return h(
    'div',
    { class: 'stack stack-5' },
    pageHead({ title: 'Sign-in provider', lede: 'Staff and candidates can sign in through the school’s own sign-in system. These checks tell you whether it is set up safely, before anyone depends on it.' }),
    whatThisIs('Nothing here changes the settings. Each check reads what you paste and explains what it finds. Do them once when the provider is set up, and again whenever the provider changes anything.'),
    h('div', { class: 'g6-tools' }, card({ title: 'The provider’s metadata', subtitle: 'Does the provider describe itself safely and completely?', body: button({ label: 'Check metadata', variant: 'primary', onClick: metadata }) }), card({ title: 'The provider’s signing keys', subtitle: 'Have the keys changed since last time?', body: button({ label: 'Look at the keys', onClick: keys }) }), card({ title: 'What a token says', subtitle: 'Would this service accept a particular sign-in?', body: button({ label: 'Check a token’s claims', onClick: claims }) })),
    out,
  );
}

route('/admin/integration/sign-in', { replaces: true, title: 'Sign-in provider', roles: ADMIN, code: 'FE-INT-002', nav: { group: 'Integration', label: 'Sign-in provider', icon: 'key', order: 2, groupOrder: 8 }, render: () => signInPage() });

/* ═══════════════════════════ media providers ═══════════════════════════ */
const CAP = { 'signalling-mailbox': 'Passes connection messages', 'peer-to-peer': 'Candidates’ browsers connect straight to the service', relay: 'Video is relayed through a server', recording: 'Records video itself', 'simulcast': 'Sends several qualities at once' };
const PROVIDER = { p2p: ['Direct connection', 'The candidate’s browser sends video straight to the service. Simple and private, and it works for most home networks. It struggles behind strict firewalls unless a relay server is set up.'], sfu: ['Media server', 'Video goes through a media server that can handle many streams and keep going when a connection is poor.'] };

route('/admin/integration/media-providers', {
  replaces: true,
  title: 'Media providers',
  roles: ADMIN,
  code: 'FE-INT-020',
  nav: { group: 'Integration', label: 'Media providers', icon: 'video', order: 20, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Media providers', lede: 'How camera and screen video travels from the candidate to the service, and whether the way chosen is working.' }),
      region(ctx, {
        every: 30000,
        load: () => api.get('/v1/admin/b7/integration/media-providers', { signal: ctx.signal, quiet: true }),
        render: (d) => {
          const chosen = d.chosen || {};
          const open = (d.circuits || []).filter((c) => c.state && c.state !== 'closed');
          return h(
            'div',
            { class: 'stack stack-5' },
            open.length ? banner({ kind: 'bad', title: 'A provider has been switched off after failing', body: open.map((c) => `${words(c.provider || c.name)}: ${words(c.state)}`).join('; '), live: false }) : null,
            card({ title: 'In use now', subtitle: chosen.reason === 'configured' ? 'This is the way the service is set up to carry video.' : `Chosen because: ${words(chosen.reason || '')}.`, body: h('div', { class: 'stack' }, h('p', {}, h('strong', {}, PROVIDER[chosen.provider]?.[0] || words(chosen.provider))), h('p', {}, PROVIDER[chosen.provider]?.[1] || ''), chosen.reason && chosen.reason !== 'configured' ? whatThisIs('The service is not using the way it was set up to use. Check the other tab for why.', { kind: 'warn' }) : null) }),
            card({
              title: 'The ways video can travel',
              subtitle: 'Only one is used at a time. If it fails repeatedly the service switches to another when one is available.',
              body: table({
                caption: 'Ways video can travel',
                columns: [
                  { key: 'name', label: 'Way', render: (r) => h('strong', {}, PROVIDER[r.name]?.[0] || words(r.name)) },
                  { key: 'available', label: 'Ready?', render: (r) => (r.available ? chip('ok', 'Ready') : chip('neutral', 'Not set up')) },
                  { key: 'configuredDefault', label: 'Set up as the default', render: (r) => (r.configuredDefault ? chip('info', 'Default') : h('span', { class: 'faint' }, '—')) },
                  { key: 'capabilities', label: 'Can do', render: (r) => h('span', { class: 'g6-needs' }, (r.capabilities || []).map((c) => chip('neutral', CAP[c] || words(c)))) },
                ],
                rows: d.adapters || [],
              }),
            }),
          );
        },
      }),
    );
  },
});

/* ═══════════════════════════ portal lookups ═══════════════════════════ */
const ELIG = {
  portal_not_configured: 'The school portal is not connected, so eligibility cannot be confirmed.',
  not_enrolled: 'The portal does not list this candidate as enrolled for this exam.',
  fees_outstanding: 'The portal says fees are outstanding.',
  suspended: 'The portal says the candidate is suspended.',
  portal_unreachable: 'The portal did not answer.',
  unknown_candidate: 'The portal does not know this candidate.',
};
const eligWord = (r) => ELIG[r] || words(r);

function lookupsPage(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const eligibility = async (session) => {
    try {
      const r = await api.get(`/v1/integration/eligibility/${encodeURIComponent(session.exam_id)}/${encodeURIComponent(session.student_ref)}`, { quiet: true });
      out.replaceChildren(
        card({
          title: `${session.student_ref} for ${session.exam_id}`,
          body: h(
            'div',
            { class: 'stack' },
            verdict(r.eligible, { passed: 'Eligible', failed: 'Not eligible' }),
            kv([['Confirmed with the portal', r.verified ? 'Yes' : 'No'], ['Where the answer came from', r.source === 'none' ? 'Nowhere: the portal was not asked' : words(r.source)]]),
            (r.reasons || []).length ? findings(r.reasons, { key: 'none', tone: r.eligible ? 'warn' : 'bad', describe: eligWord, title: 'Why' }) : null,
          ),
        }),
      );
    } catch (e) {
      out.replaceChildren(banner({ kind: 'bad', title: 'The lookup failed', body: e.message, live: true }));
    }
  };
  const receipt = async () => {
    await dialogForm({
      title: 'Check a receipt code',
      description: 'A candidate is given a receipt code when their exam is submitted. Enter it to see whether it is real.',
      submitLabel: 'Check it',
      fields: [{ name: 'code', label: 'Receipt code', type: 'text', required: true, minLength: 4, maxLength: 80, pattern: '^[A-Za-z0-9-]+$', patternMessage: 'Letters, digits and dashes only.', hint: 'It looks like RCP-7Q2K-91.' }],
      onSubmit: async (v) => {
        const r = await api.get(`/v1/integration/receipts/${encodeURIComponent(v.code.trim())}`, { quiet: true });
        out.replaceChildren(
          card({
            title: r.valid ? 'This is a real receipt' : 'No such receipt',
            body: h('div', { class: 'stack' }, verdict(r.valid, { passed: 'Real', failed: 'Not found' }), r.valid ? kv(Object.entries(r).filter(([k]) => k !== 'valid').map(([k, val]) => [words(k), typeof val === 'object' ? h('code', {}, JSON.stringify(val)) : String(val)])) : whatThisIs('Check the code was copied exactly. A receipt is only issued when a submission is stored and sealed.', { kind: 'info' })),
          }),
        );
        return true;
      },
    });
  };
  const list = region(ctx, {
    load: () => api.get('/v1/admin/sessions?limit=100', { signal: ctx.signal, quiet: true }),
    isEmpty: (d) => !d.items?.length,
    emptyState: { icon: 'user', title: 'No candidates yet', message: 'Candidates appear here once they have entered an exam.' },
    render: (d) => table({ caption: 'Choose a candidate to ask the portal about', filter: { placeholder: 'Find a candidate or exam', keys: ['student_ref', 'exam_id'] }, pageSize: 15, onRowClick: (r) => eligibility(r), columns: [{ key: 'student_ref', label: 'Candidate', sort: true, render: (r) => h('strong', {}, r.student_ref) }, { key: 'exam_id', label: 'Exam', sort: true }, { key: 'state', label: 'State', render: (r) => words(r.state) }, { key: 'id', label: '', render: (r) => button({ label: 'Ask the portal', size: 'sm', onClick: () => eligibility(r) }) }], rows: d.items }),
  });
  return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Portal lookups', lede: 'What the school portal says about a candidate, and whether a receipt code is real. Use this when a candidate says they were wrongly turned away.' }), whatThisIs('These ask the portal the same question the service asks before it lets a candidate in. They change nothing.'), h('div', { class: 'g6-actions-row' }, button({ label: 'Check a receipt code', onClick: receipt })), out, list);
}

route('/admin/integration/portal-lookup', { replaces: true, title: 'Portal lookups', roles: ADMIN, code: 'FE-INT-021', nav: { group: 'Integration', label: 'Portal lookups', icon: 'search', order: 21, groupOrder: 8 }, render: (ctx) => lookupsPage(ctx) });
