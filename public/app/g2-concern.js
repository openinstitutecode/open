// Batch G2: concerns, explanations, appeals and privacy. FE-CAN-149 to 157.
// Tone throughout: direction, never a verdict. Nothing here is a finding, and the candidate can always respond before one is made.
import {
  h,
  route,
  api,
  navigate,
  fmt,
  mount,
  poll,
  explainError,
  drafts,
  debounce,
  download,
} from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  card,
  chip,
  toast,
  toastError,
  confirmDialog,
  announce,
  countdown,
} from './g1-ui.js';
import { submitToken } from './g1-schema.js';
import { withLoading, sectionCard, minutesWords } from './g2-kit.js';

const G2 = '/v1/g2/me';
const B8 = '/v1/b8/me';
const page = (title, lede, body, { eyebrow = 'A concern about your exam', back } = {}) =>
  h(
    'div',
    { class: 'stack stack-5 max-form' },
    back
      ? h(
          'a',
          { class: 'back-link', href: `#${back.href}` },
          icon('chevron-left', { size: 16 }),
          h('span', {}, back.label),
        )
      : null,
    h(
      'header',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('p', { class: 'eyebrow' }, eyebrow),
        h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, title),
        lede ? h('p', { class: 'lede' }, lede) : null,
      ),
    ),
    body,
  );

const REASSURE =
  'Nothing has been decided. A person reads what you write before any decision is made.';

/** Shows one released item in a viewer: a picture, a recording, a sound clip or a document. The bytes are fetched with the candidate's own sign-in and never leave the page. */
async function viewEvidence(iid, item) {
  let url = null;
  try {
    const blob = await api.blob(`${G2}/incidents/${iid}/evidence/${item.id}`);
    url = URL.createObjectURL(blob);
    const mime = item.mime || blob.type || '';
    const view = mime.startsWith('image/')
      ? h('img', {
          class: 'evidence-view',
          src: url,
          alt: `${fmt.words(item.kind)} captured ${fmt.dateTime(item.capturedAt)}`,
        })
      : mime.startsWith('video/')
        ? h('video', {
            class: 'evidence-view',
            src: url,
            controls: true,
            'aria-label': 'Recording released to you',
          })
        : mime.startsWith('audio/')
          ? h('audio', { src: url, controls: true, 'aria-label': 'Sound clip released to you' })
          : h(
              'a',
              {
                class: 'btn btn-secondary',
                href: url,
                download: `evidence-${item.id.slice(0, 8)}`,
              },
              'Download this item',
            );
    const m = modal({
      title: `${fmt.words(item.kind)} · ${fmt.dateTime(item.capturedAt)}`,
      size: 'lg',
      body: h(
        'div',
        { class: 'stack stack-3' },
        view,
        h(
          'p',
          { class: 'small muted' },
          'This view was recorded. It is only for you to understand and respond to the concern.',
        ),
      ),
      actions: [
        button({
          label: 'Close',
          onClick: () => {
            m.close();
            URL.revokeObjectURL(url);
          },
        }),
      ],
    });
  } catch (e) {
    if (url) URL.revokeObjectURL(url);
    toastError(e);
  }
}

/* ───────────── FE-CAN-153: what the concern is based on ───────────── */
route('/candidate/incident/:iid', {
  title: 'A concern about your exam',
  roles: ['candidate'],
  code: 'FE-CAN-153',
  replaces: true,
  sample: { path: '/candidate/incident/$INCIDENT_ID' },
  render(ctx) {
    const iid = ctx.params.iid;
    const host = h('div', { class: 'stack stack-5' });
    const draw = (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        banner({
          kind: 'info',
          title: d.decidesNothing,
          body: `Reference: ${d.classification ? fmt.words(d.classification) : 'concern'}.`,
        }),
        sectionCard(
          'What it is about',
          h(
            'p',
            {},
            d.summary || 'A reviewer has asked you to explain something about your attempt.',
          ),
        ),
        sectionCard(
          'What was noticed',
          d.moments.length
            ? h(
                'ol',
                { class: 'moments' },
                d.moments.map((m) =>
                  h(
                    'li',
                    {},
                    h('span', { class: 'mono small' }, fmt.dateTime(m.at)),
                    h('span', {}, m.what),
                  ),
                ),
              )
            : h('p', { class: 'muted' }, 'No moments are shown yet.'),
          d.automatedFlags ? h('p', { class: 'small muted' }, d.automatedFlags) : null,
        ),
        sectionCard(
          'Recordings and pictures',
          h('p', {}, d.howToSee),
          d.evidence.released.length
            ? h(
                'ul',
                { class: 'plain-list' },
                d.evidence.released.map((e) =>
                  h(
                    'li',
                    { class: 'cluster between' },
                    h('span', {}, `${fmt.words(e.kind)} · captured ${fmt.dateTime(e.capturedAt)}`),
                    chip('covered', 'Released to you'),
                    e.note ? h('span', { class: 'small muted' }, e.note) : null,
                    button({
                      label: 'View',
                      size: 'sm',
                      icon: 'eye',
                      onClick: () => viewEvidence(iid, e),
                    }),
                  ),
                ),
              )
            : h(
                'p',
                { class: 'muted' },
                `${d.evidence.heldCount} item${d.evidence.heldCount === 1 ? ' is' : 's are'} held by the reviewer. None has been released yet.`,
              ),
          d.evidence.released.length
            ? h(
                'p',
                { class: 'small muted' },
                'Each time you view an item it is recorded in the list of who looked at your recordings.',
              )
            : null,
        ),
        h(
          'div',
          { class: 'cluster' },
          h(
            'a',
            { class: 'btn btn-primary', href: `#/candidate/incident/${iid}/explain` },
            'Explain in my own words',
          ),
          h(
            'a',
            { class: 'btn btn-secondary', href: `#/candidate/incident/${iid}/appeal` },
            'Appeal a finding',
          ),
        ),
      );
    withLoading(
      host,
      () => api.get(`${G2}/incidents/${iid}/concern`, { signal: ctx.signal }),
      draw,
      { signal: ctx.signal },
    );
    return page('A concern about your exam', REASSURE, host);
  },
});

/* ───────────── FE-CAN-149, 150: explain ───────────── */
const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'];
const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(file);
  });

route('/candidate/incident/:iid/explain', {
  title: 'Explain in your own words',
  roles: ['candidate'],
  code: 'FE-CAN-149',
  sample: { path: '/candidate/incident/$INCIDENT_ID/explain' },
  render(ctx) {
    const iid = ctx.params.iid;
    const host = h('div', { class: 'stack stack-5' });
    const deadlineHost = h('div', {});
    const filesHost = h('div', {});
    let timer = null;

    /* FE-CAN-150 the countdown, and a request for more time */
    async function drawDeadline() {
      const d = await api
        .get(`${G2}/incidents/${iid}/deadline`, { quiet: true, signal: ctx.signal })
        .catch(() => null);
      if (!d) return;
      const latest = d.extensions[d.extensions.length - 1];
      const ask = button({
        label: 'Ask for more time',
        icon: 'clock',
        disabled: !d.canRequest,
        onClick: () => askMore(d),
      });
      mount(
        deadlineHost,
        banner({
          kind: d.open ? (d.remainingMs < 86400000 ? 'warn' : 'info') : 'info',
          title: d.open ? 'You have time to explain' : 'Explaining is not open right now',
          body: h(
            'div',
            { class: 'stack stack-2' },
            d.open
              ? null
              : h(
                  'p',
                  {},
                  'It opens only while a reviewer is waiting to hear from you. If you think it should be open, ask for more time or contact the examinations office.',
                ),
            d.open
              ? h(
                  'p',
                  {},
                  'Time left: ',
                  h('strong', { class: 'num', role: 'timer' }, fmt.duration(d.remainingMs)),
                  d.dueAt ? ` (until ${fmt.dateTime(d.dueAt)})` : '',
                )
              : null,
            latest
              ? h(
                  'p',
                  { class: 'small' },
                  `Your request for ${latest.days} more ${latest.days === 1 ? 'day' : 'days'}: `,
                  h('strong', {}, fmt.words(latest.status)),
                  latest.note ? ` — ${latest.note}` : '',
                )
              : null,
          ),
          actions: d.open || d.canRequest ? [ask] : [],
        }),
      );
      clearInterval(timer);
      if (d.open) {
        let left = d.remainingMs;
        timer = setInterval(() => {
          left -= 60000;
          if (left < 0) clearInterval(timer);
        }, 60000);
      }
    }
    function askMore(d) {
      void d;
      const days = h('input', {
        class: 'input',
        type: 'number',
        min: 1,
        max: 7,
        value: 2,
        'aria-label': 'Days',
      });
      const why = h('textarea', {
        class: 'textarea',
        rows: 4,
        maxlength: 500,
        'aria-label': 'Why you need more time',
      });
      import('./g1-ui.js').then(({ modal }) => {
        const m = modal({
          title: 'Ask for more time',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('p', {}, 'A person decides. Say why you need more time.'),
            h('label', { class: 'field-label' }, 'Days (1 to 7)', days),
            h('label', { class: 'field-label' }, 'Why', why),
          ),
          actions: [
            button({ label: 'Cancel', onClick: () => m.close() }),
            button({
              label: 'Send',
              variant: 'primary',
              onClick: async () => {
                try {
                  await api.post(`${G2}/incidents/${iid}/extension`, {
                    days: Number(days.value),
                    reason: why.value,
                  });
                  m.close();
                  toast('Sent. You will be told here.');
                  drawDeadline();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ],
        });
      });
    }

    /* attachments */
    async function drawFiles() {
      const f = await api
        .get(`${G2}/incidents/${iid}/files`, { quiet: true, signal: ctx.signal })
        .catch(() => null);
      if (!f) return;
      const input = h('input', {
        type: 'file',
        id: 'attach',
        accept: FILE_TYPES.join(','),
        class: 'visually-hidden',
        onChange: async () => {
          const file = input.files[0];
          if (!file) return;
          if (!FILE_TYPES.includes(file.type)) {
            toast('Use a PDF, PNG, JPEG or text file.', { kind: 'bad' });
            return;
          }
          if (file.size > f.limits.maxBytes) {
            toast('That file is larger than 2 MB.', { kind: 'bad' });
            return;
          }
          try {
            await api.post(`${G2}/incidents/${iid}/files`, {
              name: file.name,
              mime: file.type,
              contentBase64: await toBase64(file),
            });
            announce('File attached');
            drawFiles();
          } catch (e) {
            toastError(e);
          } finally {
            input.value = '';
          }
        },
      });
      mount(
        filesHost,
        sectionCard(
          'Files you want the reviewer to see (optional)',
          f.items.length
            ? h(
                'ul',
                { class: 'plain-list' },
                f.items.map((x) =>
                  h(
                    'li',
                    { class: 'cluster between' },
                    h(
                      'span',
                      {},
                      icon('paperclip', { size: 16 }),
                      ` ${x.name} · ${Math.round(x.sizeBytes / 1024)} KB`,
                    ),
                    button({
                      label: 'Remove',
                      size: 'sm',
                      onClick: async () => {
                        try {
                          await api.del(`${G2}/incidents/${iid}/files/${x.id}`);
                          drawFiles();
                        } catch (e) {
                          toastError(e);
                        }
                      },
                    }),
                  ),
                ),
              )
            : h('p', { class: 'muted' }, 'No files attached.'),
          h(
            'p',
            { class: 'small muted' },
            `Up to ${f.limits.maxFiles} files, 2 MB each. For example a medical note or a screenshot of an outage.`,
          ),
          h(
            'label',
            { class: 'btn btn-secondary', for: 'attach' },
            icon('paperclip', { size: 16 }),
            ' Add a file',
          ),
          input,
        ),
      );
    }

    /* the form: a draft saves as you type */
    withLoading(
      host,
      () => api.get(`${B8}/incidents/${iid}/explanation`, { signal: ctx.signal }),
      (d) => {
        const field = (d.schema?.fields || [])[0] || {
          min: 20,
          max: 2000,
          label: 'Your explanation',
        };
        const key = `explain.${iid}`;
        let version = d.draft?.version ?? null;
        const area = h('textarea', {
          class: 'textarea',
          id: 'explain-text',
          rows: 12,
          maxlength: field.max,
          'aria-describedby': 'explain-hint',
          disabled: !d.open,
          value: d.draft?.text ?? drafts.load(key, ''),
        });
        const status = h(
          'span',
          { class: 'small muted', role: 'status', 'aria-live': 'polite' },
          d.draft ? `Draft saved ${fmt.time(d.draft.updatedAt || Date.now())}` : '',
        );
        const count = h('span', { class: 'small muted' }, '');
        const updateCount = () => {
          count.textContent = `${area.value.length} of ${field.max}`;
        };
        const saveDraft = debounce(async () => {
          drafts.save(key, area.value);
          try {
            const r = await api.put(
              `${B8}/incidents/${iid}/explanation/draft`,
              { text: area.value, expectedVersion: version },
              { quiet: true },
            );
            version = r.version ?? version;
            status.textContent = `Draft saved ${fmt.time(Date.now())}`;
          } catch {
            status.textContent =
              'Saved on this computer. It will save to the server when you are back online.';
          }
        }, 1500);
        area.addEventListener('input', () => {
          updateCount();
          saveDraft(area.value);
        });
        updateCount();
        const send = button({
          label: 'Send my explanation',
          variant: 'primary',
          icon: 'send',
          disabled: !d.open,
          onClick: async () => {
            if (area.value.length < field.min) {
              toast(`Write at least ${field.min} characters.`, { kind: 'bad' });
              return;
            }
            const ok = await confirmDialog({
              title: 'Send your explanation?',
              consequence: 'The reviewer will read it as it is. You cannot edit it after sending.',
              confirmLabel: 'Send it',
            });
            if (!ok) return;
            try {
              await api.post(`${B8}/incidents/${iid}/explanation`, {
                text: area.value,
                submitToken: await submitToken(),
              });
              drafts.clear?.(key);
              toast('Your explanation was sent.');
              announce('Explanation sent');
              navigate(`/candidate/incident/${iid}`);
            } catch (e) {
              toastError(e);
            }
          },
        });
        return h(
          'div',
          { class: 'stack stack-5' },
          banner({ kind: 'info', title: 'Your rights', body: d.rights }),
          card({
            title: d.question || 'Please tell us what happened',
            body: h(
              'div',
              { class: 'stack stack-3' },
              h(
                'label',
                { class: 'field-label', for: 'explain-text' },
                field.label || 'Your explanation',
              ),
              area,
              h(
                'p',
                { class: 'field-hint', id: 'explain-hint' },
                `Between ${field.min} and ${field.max} characters. Describe what happened in your own words. It saves as you write.`,
              ),
              h('div', { class: 'cluster between' }, status, count),
            ),
          }),
          filesHost,
          h(
            'div',
            { class: 'cluster' },
            send,
            h(
              'a',
              { class: 'btn btn-secondary', href: `#/candidate/incident/${iid}` },
              'Back to the concern',
            ),
          ),
        );
      },
      { signal: ctx.signal },
    );
    mount(deadlineHost, h('span', {}));
    drawDeadline();
    drawFiles();
    ctx.onCleanup?.(() => clearInterval(timer));
    return page(
      'Explain in your own words',
      REASSURE,
      h('div', { class: 'stack stack-5' }, deadlineHost, host),
      { back: { href: `/candidate/incident/${iid}`, label: 'The concern' } },
    );
  },
});

/* ───────────── FE-CAN-151, 152: appeal ───────────── */
const PROMPTS = [
  'What do you think was wrong with how the concern was found or decided?',
  'Is there something the reviewer did not know or could not see?',
  'Was anything in the process unfair, such as too little time to respond?',
  'What outcome would you like instead?',
];
const APPEAL_STEPS = [
  ['sent', 'Appeal received'],
  ['assigned', 'Given to a different reviewer'],
  ['in_review', 'Being reviewed'],
  ['decided', 'Decision made'],
];

route('/candidate/incident/:iid/appeal', {
  title: 'Appeal a finding',
  roles: ['candidate'],
  code: 'FE-CAN-151',
  sample: { path: '/candidate/incident/$INCIDENT_ID/appeal' },
  render(ctx) {
    const iid = ctx.params.iid;
    const host = h('div', { class: 'stack stack-5' });
    withLoading(
      host,
      async () => {
        const [info, status] = await Promise.all([
          api
            .get(`${B8}/incidents/${iid}/appeal`, { signal: ctx.signal, quiet: true })
            .catch((e) => ({ error: e })),
          api
            .get(`${B8}/incidents/${iid}/appeal-status`, { signal: ctx.signal, quiet: true })
            .catch((e) => ({ error: e })),
        ]);
        return { info, status };
      },
      ({ info, status }) => {
        const sent = status && !status.error && status.status && status.status !== 'none';
        const at = sent
          ? Math.max(
              0,
              APPEAL_STEPS.findIndex(([k]) => k === status.status),
            )
          : -1;
        /* FE-CAN-152 where the appeal has got to */
        const timeline = sent
          ? sectionCard(
              'Where your appeal is',
              h(
                'ol',
                { class: 'stages' },
                APPEAL_STEPS.map(([k, label], i) =>
                  h(
                    'li',
                    { class: `stage ${i < at ? 'is-done' : ''} ${i === at ? 'is-current' : ''}` },
                    icon(i <= at ? 'check-circle' : 'clock', { size: 18 }),
                    h('span', {}, label),
                  ),
                ),
              ),
              status.outcome ? h('p', {}, h('strong', {}, 'Outcome: '), status.outcome) : null,
              status.updatedAt
                ? h('p', { class: 'small muted' }, `Last update ${fmt.dateTime(status.updatedAt)}`)
                : null,
            )
          : null;
        if (info.error && info.error.status === 409)
          return h(
            'div',
            { class: 'stack stack-5' },
            banner({
              kind: 'info',
              title: 'You cannot appeal yet',
              body: explainError(info.error).message,
            }),
            timeline,
          );
        if (sent)
          return h(
            'div',
            { class: 'stack stack-5' },
            banner({
              kind: 'info',
              title: `Appeal status: ${fmt.words(status.status)}`,
              body: 'A different reviewer from the one who made the finding will look at it.',
            }),
            timeline,
          );
        if (info.error)
          return banner({
            kind: 'info',
            title: 'There is nothing to appeal yet',
            body: 'You can appeal once a finding has been recorded.',
          });
        const grounds = h('textarea', {
          class: 'textarea',
          id: 'grounds',
          rows: 10,
          maxlength: 2000,
          'aria-describedby': 'grounds-help',
        });
        const send = button({
          label: 'Send my appeal',
          variant: 'primary',
          icon: 'send',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Send your appeal?',
              consequence: 'A different reviewer will read it. You cannot change it after sending.',
              confirmLabel: 'Send it',
            });
            if (!ok) return;
            try {
              await api.post(`${B8}/incidents/${iid}/appeal`, {
                grounds: grounds.value,
                submitToken: await submitToken(),
              });
              toast('Your appeal was sent.');
              announce('Appeal sent');
              ctx.refresh();
            } catch (e) {
              toastError(e);
            }
          },
        });
        return h(
          'div',
          { class: 'stack stack-5' },
          banner({
            kind: 'info',
            title: 'Appealing',
            body:
              info.rights ||
              info.message ||
              'You can ask for the finding to be looked at again by someone else.',
          }),
          sectionCard(
            'Things you may want to say',
            h(
              'ul',
              { class: 'bullets' },
              PROMPTS.map((p) => h('li', {}, p)),
            ),
          ),
          card({
            title: 'Your reasons',
            body: h(
              'div',
              { class: 'stack stack-2' },
              h(
                'label',
                { class: 'field-label', for: 'grounds' },
                'Why do you think the finding should change?',
              ),
              grounds,
              h(
                'p',
                { class: 'field-hint', id: 'grounds-help' },
                'Write in your own words. You do not have to use the prompts.',
              ),
            ),
          }),
          send,
        );
      },
      { signal: ctx.signal },
    );
    return page('Appeal a finding', 'Only after a finding has been recorded.', host, {
      back: { href: `/candidate/incident/${iid}`, label: 'The concern' },
    });
  },
});

/* ───────────── FE-CAN-154 to 157: privacy ───────────── */
const privacyNav = (active) =>
  h(
    'nav',
    { class: 'subnav', 'aria-label': 'Privacy' },
    [
      ['/candidate/privacy', 'What is recorded'],
      ['/candidate/privacy/access-log', 'Who looked'],
      ['/candidate/privacy/request', 'See my data'],
      ['/candidate/privacy/correction', 'Correct my data'],
      ['/candidate/privacy/download', 'Download my data'],
    ].map(([href, label]) =>
      h(
        'a',
        {
          class: `subnav-link ${active === href ? 'is-active' : ''}`,
          href: `#${href}`,
          'aria-current': active === href ? 'page' : null,
        },
        label,
      ),
    ),
  );
const privacyPage = (title, lede, active, body) =>
  h(
    'div',
    { class: 'stack stack-5' },
    h(
      'header',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('p', { class: 'eyebrow' }, 'My privacy'),
        h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, title),
        lede ? h('p', { class: 'lede' }, lede) : null,
      ),
    ),
    privacyNav(active),
    body,
  );

route('/candidate/privacy/access-log', {
  title: 'Who looked at my recordings',
  roles: ['candidate'],
  code: 'FE-CAN-154',
  sample: { path: '/candidate/privacy/access-log' },
  render(ctx) {
    const host = h('div', { class: 'stack stack-4' });
    withLoading(
      host,
      () => api.get(`${G2}/access-log`, { signal: ctx.signal }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-4' },
          banner({ kind: d.items.length ? 'info' : 'ok', title: d.summary, body: d.nameNote }),
          d.items.length
            ? h(
                'div',
                { class: 'table-wrap' },
                h(
                  'table',
                  { class: 'table' },
                  h(
                    'thead',
                    {},
                    h(
                      'tr',
                      {},
                      ['When', 'Who', 'What they did', 'Why', 'Exam'].map((c) =>
                        h('th', { scope: 'col' }, c),
                      ),
                    ),
                  ),
                  h(
                    'tbody',
                    {},
                    d.items.map((i) =>
                      h(
                        'tr',
                        { class: i.outcome === 'refused' ? 'row-refused' : '' },
                        h('td', {}, fmt.dateTime(i.at)),
                        h('td', {}, i.role),
                        h(
                          'td',
                          {},
                          `${i.action} a ${fmt.words(i.kind)}`,
                          i.outcome === 'refused' ? chip('missing', 'Refused') : null,
                        ),
                        h('td', {}, i.purpose),
                        h('td', {}, i.exam),
                      ),
                    ),
                  ),
                ),
              )
            : null,
          d.truncated
            ? h(
                'p',
                { class: 'small muted' },
                'Showing the latest 200. Ask the data protection officer for the full list.',
              )
            : null,
        ),
      { signal: ctx.signal },
    );
    return privacyPage(
      'Who looked at my recordings',
      'Every time a staff member looked at something recorded about you, with the reason they gave.',
      '/candidate/privacy/access-log',
      host,
    );
  },
});

const requestPage = (kind, title, lede, label, placeholder, route2, code) =>
  route(route2, {
    title,
    roles: ['candidate'],
    code,
    sample: { path: route2 },
    render(ctx) {
      const host = h('div', { class: 'stack stack-5' });
      const listHost = h('div', {});
      const area = h('textarea', {
        class: 'textarea',
        id: `req-${kind}`,
        rows: 6,
        maxlength: 1000,
        placeholder,
      });
      const send = button({
        label: 'Send request',
        variant: 'primary',
        icon: 'send',
        onClick: async () => {
          try {
            const r = await api.post(`${G2}/privacy-requests`, { kind, detail: area.value });
            toast('Your request was received.');
            announce('Request received');
            area.value = '';
            drawList();
            void r;
          } catch (e) {
            toastError(e);
          }
        },
      });
      async function drawList() {
        withLoading(
          listHost,
          () => api.get(`${G2}/privacy-requests`, { signal: ctx.signal }),
          (d) => {
            const mine = d.items.filter((i) => i.kind === kind);
            return mine.length
              ? sectionCard(
                  'Your requests',
                  h(
                    'ul',
                    { class: 'plain-list' },
                    mine.map((i) =>
                      h(
                        'li',
                        { class: 'stack stack-1' },
                        h(
                          'div',
                          { class: 'cluster between' },
                          h('strong', {}, i.kindLabel),
                          chip(
                            ['fulfilled'].includes(i.status)
                              ? 'covered'
                              : i.status === 'refused'
                                ? 'missing'
                                : 'waiting',
                            fmt.words(i.status),
                          ),
                        ),
                        h(
                          'span',
                          { class: 'small muted' },
                          `Sent ${fmt.dateTime(i.createdAt)}${i.daysLeft !== null ? ` · we answer within ${Math.max(0, i.daysLeft)} days` : ''}`,
                        ),
                        h('span', { class: 'small' }, i.detail),
                      ),
                    ),
                  ),
                )
              : h('span', {});
          },
          { signal: ctx.signal },
        );
      }
      mount(
        host,
        banner({
          kind: 'info',
          title: 'What happens',
          body: 'The data protection officer answers within the time the law allows. You will get a reply by email.',
          live: false,
        }),
        card({
          title: label,
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('label', { class: 'field-label', for: `req-${kind}` }, 'What would you like?'),
            area,
            send,
          ),
        }),
        listHost,
      );
      drawList();
      return privacyPage(title, lede, route2, host);
    },
  });
requestPage(
  'access',
  'See what you hold about me',
  'Ask for the information kept about you. You can also download a copy straight away.',
  'Ask to see my information',
  'For example: everything recorded during my exam on 12 November.',
  '/candidate/privacy/request',
  'FE-CAN-155',
);
requestPage(
  'correction',
  'Correct my information',
  'If something recorded about you is wrong, say what and what it should be.',
  'Ask for a correction',
  'For example: my name is spelled wrongly on the identity record.',
  '/candidate/privacy/correction',
  'FE-CAN-156',
);

route('/candidate/privacy/download', {
  title: 'Download my data',
  roles: ['candidate'],
  code: 'FE-CAN-157',
  sample: { path: '/candidate/privacy/download' },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    const history = h('div', {});
    const btn = button({
      label: 'Download my data',
      variant: 'primary',
      icon: 'download',
      onClick: async () => {
        btn.setLoading?.(true, 'Preparing…');
        try {
          const r = await api.post(`${G2}/data-package`, {});
          const url = URL.createObjectURL(new Blob([r.content], { type: r.mime }));
          const a = h('a', { href: url, download: r.fileName });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          toast(`Downloaded ${r.fileName}`);
          announce('Download ready');
          drawHistory();
        } catch (e) {
          toastError(e);
        } finally {
          btn.setLoading?.(false);
        }
      },
    });
    function drawHistory() {
      withLoading(
        history,
        () => api.get(`${G2}/data-package/history`, { signal: ctx.signal }),
        (d) =>
          d.items.length
            ? sectionCard(
                'Earlier downloads',
                h(
                  'ul',
                  { class: 'plain-list' },
                  d.items.map((i) =>
                    h(
                      'li',
                      { class: 'cluster between' },
                      h('span', {}, fmt.dateTime(i.at)),
                      h(
                        'span',
                        { class: 'small muted mono' },
                        `${Math.round(i.bytes / 1024)} KB · ${i.sha256}`,
                      ),
                    ),
                  ),
                ),
              )
            : h('span', {}),
        { signal: ctx.signal },
      );
    }
    mount(
      host,
      card({
        title: 'Your data package',
        body: h(
          'div',
          { class: 'stack stack-3' },
          h(
            'p',
            {},
            'A single file with the records kept about you: your preferences, what you agreed to, your messages, breaks, feedback and your exam records.',
          ),
          h(
            'p',
            { class: 'small muted' },
            'Recordings and pictures are listed but not included, because they are large. Ask for them with an access request.',
          ),
          btn,
        ),
      }),
      history,
    );
    drawHistory();
    return privacyPage(
      'Download my data',
      'A copy of what is kept about you, in one file you can keep.',
      '/candidate/privacy/download',
      host,
    );
  },
});

void minutesWords;
void countdown;
void poll;
void download;
void sectionCard;
