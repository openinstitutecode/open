// Two dialogs: leaving the exam (three routes, one tab each) and help. A dialog traps keyboard focus, closes on Escape and gives focus back.
(() => {
  const KS = window.KS;
  const { h, t, ui, $ } = KS;

  let current = null;

  KS.closeDialog = function closeDialog() {
    if (!current) return;
    const { restore, onClose } = current;
    current = null;
    $('dialog-backdrop').hidden = true;
    KS.clear($('dialog'));
    if (restore && restore.isConnected) restore.focus();
    if (onClose) onClose();
  };

  function open(node, { onClose, labelledBy = 'dlg-title' } = {}) {
    const dlg = $('dialog');
    KS.clear(dlg);
    dlg.setAttribute('aria-labelledby', labelledBy);
    dlg.append(node);
    current = { restore: document.activeElement, onClose };
    $('dialog-backdrop').hidden = false;
    KS.layout('full');
    const first = dlg.querySelector('[data-autofocus]') || dlg.querySelector('input,button');
    (first || dlg).focus();
  }

  // Focus trap + Escape (attached once to the dialog element)
  document.addEventListener('keydown', (e) => {
    if (!current) return;
    if (e.key === 'Escape') { e.preventDefault(); KS.closeDialog(); return; }
    if (e.key !== 'Tab') return;
    const f = [...$('dialog').querySelectorAll('button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])')];
    if (!f.length) return;
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // ───── exit ─────
  const EXIT_MESSAGES = (r) => ({
    empty: t('exitEmpty'),
    pin_wrong: t('exitPinWrong', { n: r.attemptsLeft ?? '' }),
    pin_locked: t('exitPinLocked', { s: Math.ceil((r.retryInMs || 0) / 1000) }),
    offline: t('exitOffline'),
    not_submitted: t('exitNotYet'),
  })[r.reason] || r.guidance || t('exitFailed');

  KS.openExit = function openExit() {
    let tab = 'submitted';
    const body = h('div', { class: 'dlg-body' });
    const err = h('div', { class: 'err', role: 'alert' });
    const fail = (r) => { err.textContent = EXIT_MESSAGES(r || {}); };
    const tabs = [['submitted', 'exitTabSubmitted'], ['pin', 'exitTabPin'], ['code', 'exitTabCode']];

    const panelFor = {
      submitted: () => [h('p', { class: 'lead' }, t('exitSubmittedLead')),
        h('div', { class: 'row' }, ui.button(t('exitSubmittedAction'), { kind: 'primary', autofocus: true, onClick: async () => { const r = await KS.invoke('ui:exit:request'); if (!r || !r.ok) fail(r); } }))],
      pin: () => [h('label', { for: 'x-pin' }, t('exitPin')), h('input', { id: 'x-pin', inputmode: 'numeric', autocomplete: 'off', maxlength: 10, 'data-autofocus': '1', class: 'field' }),
        h('div', { class: 'row' }, ui.button(t('confirm'), { kind: 'danger', onClick: async () => { const pin = $('x-pin').value.trim(); if (!pin) return fail({ reason: 'empty' }); const r = await KS.invoke('ui:exit:pin', { pin }); if (!r || !r.ok) fail(r); } }))],
      code: () => [h('label', { for: 'x-code' }, t('exitCode')), h('input', { id: 'x-code', autocomplete: 'off', spellcheck: 'false', 'data-autofocus': '1', class: 'field' }),
        h('div', { class: 'row' }, ui.button(t('confirm'), { kind: 'danger', onClick: async () => { const code = $('x-code').value.trim(); if (!code) return fail({ reason: 'empty' }); const r = await KS.invoke('ui:exit:code', { code }); if (!r || !r.ok) fail(r); } }))],
    };

    const tabBar = h('div', { class: 'tabs', role: 'tablist' });
    const paint = () => {
      KS.clear(tabBar); KS.clear(body); err.textContent = '';
      for (const [id, key] of tabs) tabBar.append(h('button', { type: 'button', role: 'tab', class: ['tab', id === tab && 'on'], 'aria-selected': id === tab ? 'true' : 'false', onclick: () => { tab = id; paint(); } }, t(key)));
      body.append(...panelFor[tab]());
      const f = body.querySelector('[data-autofocus]'); if (f && current) f.focus();
    };
    const node = h('div', {}, h('h2', { id: 'dlg-title' }, t('exitTitle')), h('p', { class: 'lead' }, t('exitLead')), tabBar, body, err,
      h('div', { class: 'row row-end' }, ui.button(t('exitStay'), { onClick: KS.closeDialog })));
    open(node);
    paint();
  };

  // ───── help ─────
  KS.openHelp = async function openHelp() {
    const s = KS.state;
    const topics = [['helpStuck', 'helpStuckA'], ['helpLeft', 'helpLeftA'], ['helpCrash', 'helpCrashA'], ['helpKeys', 'helpKeysA'], ['helpAccess', 'helpAccessA'], ['helpSupport', 'helpSupportA']];
    const ref = h('code', { class: 'mono', hidden: true }, s.sessionRef || '');
    const node = h('div', {}, h('h2', { id: 'dlg-title' }, t('helpTitle')), h('p', { class: 'lead' }, t('helpLead')),
      h('div', { class: 'help-list' }, topics.map(([q, a]) => h('details', {}, h('summary', {}, t(q)), h('p', {}, t(a))))),
      h('p', { class: 'small' }, s.version ? t('helpVersion', { v: s.version }) : ''),
      s.sessionRef ? h('div', { class: 'row' }, ui.button(t('helpCopy'), { kind: 'small', onClick: () => { ref.hidden = false; } }), ref) : null,
      h('div', { class: 'row row-end' }, ui.button(t('close'), { kind: 'primary', autofocus: true, onClick: KS.closeDialog })));
    open(node);
  };
})();
