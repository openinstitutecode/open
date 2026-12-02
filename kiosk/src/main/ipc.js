// IPC handlers. Every handler checks WHO is calling: UI channels only from the UI view, exam channels only from the exam view and only
// while it shows the configured exam origin, media channels only from the media window. Payloads are validated before use.
export function registerIpc({ ipcMain, ctl }) {
  const fromUi = (e) => e.sender === ctl.views.ui?.webContents;
  const fromMedia = (e) => e.sender === ctl.mediaWindow?.webContents;
  const fromExam = (e) => {
    if (e.sender !== ctl.views.exam?.webContents) return false;
    try { return ctl.examOrigins.has(new URL(e.senderFrame?.url || e.sender.getURL()).origin); } catch { return false; }
  };
  const deny = () => { throw new Error('forbidden'); };
  const h = (ch, check, fn) => ipcMain.handle(ch, (e, p) => (check(e) ? fn(p ?? {}, e) : deny()));

  h('ui:state', fromUi, () => ctl.publicState());
  h('ui:layout', fromUi, ({ mode }) => { if (['full', 'strip', 'none'].includes(mode)) ctl.views.layout(mode); return true; });
  h('ui:preflight:run', fromUi, ({ only }) => ctl.runPreflight(Array.isArray(only) ? only.filter((x) => typeof x === 'string') : null));
  h('ui:preflight:fix', fromUi, ({ id }) => ctl.preflightFix(String(id)));
  h('ui:start', fromUi, () => ctl.startExam());
  h('ui:retry', fromUi, () => ctl.retryBoot());
  h('ui:exit:request', fromUi, () => ctl.requestExit());
  h('ui:exit:pin', fromUi, ({ pin }) => ctl.exitPin(String(pin ?? '')));
  h('ui:exit:code', fromUi, ({ code }) => ctl.exitCode(String(code ?? '')));
  h('ui:acknowledge', fromUi, ({ id }) => ctl.acknowledge(String(id)));
  h('ui:help', fromUi, () => ({ text: ctl.helpText() }));
  h('ui:language', fromUi, ({ lang }) => ctl.setLanguage(String(lang)));

  h('exam:getSession', fromExam, () => ctl.sessionForExam());
  h('exam:request', fromExam, ({ method, path, body }) => ctl.examRequest(String(method), String(path), body));
  h('exam:finished', fromExam, ({ submitted }) => ctl.examFinished(!!submitted));
  ipcMain.on('exam:announce', (e, text) => { if (fromExam(e)) ctl.views.sendUi('kiosk:banner', { id: 'announce', level: 'info', text: String(text).slice(0, 300), ttlMs: 6000 }); });
  ipcMain.on('exam:focus', (e, kind) => { if (fromExam(e) && typeof kind === 'string') ctl.fromExamFocus(kind); });
  ipcMain.on('exam:clipboard', (e, p) => { e.returnValue = fromExam(e) && p ? ctl.guards.clipboard.fromRenderer(p) : { allow: false }; });

  h('media:api', fromMedia, ({ method, path, body }) => ctl.mediaApi(String(method), String(path), body));
  h('media:config', fromMedia, () => ctl.mediaConfig());
  ipcMain.on('media:report', (e, p) => { if (fromMedia(e) && p) ctl.fromMedia(p.kind, p.payload); });
}
