// Renders every kiosk screen with sample data and saves a PNG of each. No server, no native addon, no exam needed.
//   npx electron scripts/preview-screens.cjs [outDir] [--lang sw] [--only blocked-display,check]
// Works on Windows, macOS and Linux (add --no-sandbox only when running as root on Linux). Used to review wording and layout.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const argv = process.argv.slice(process.argv.findIndex((a) => /preview-screens\.cjs$/.test(a)) + 1);
const positional = argv.filter((a, i) => !a.startsWith('--') && !['--lang', '--only'].includes(argv[i - 1]));
const outDir = path.resolve(positional[0] || path.join(__dirname, '..', 'preview-out'));
const lang = argv.includes('--lang') ? argv[argv.indexOf('--lang') + 1] : 'en';
const onlyArg = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
fs.mkdirSync(outDir, { recursive: true });
app.disableHardwareAcceleration();

const RULES = {
  mode: 'enforce',
  notAllowed: ['leave_window', 'switch_desktop', 'shortcuts', 'clipboard', 'second_screen', 'screen_capture', 'other_programs', 'virtual_machine', 'vpn', 'usb_storage', 'right_click'].map((id) => ({ id })),
  allowed: [{ id: 'assistive_tech' }, { id: 'keyboard_mouse' }],
  watched: ['webcam', 'microphone', 'screen_view', 'programs', 'usb', 'network', 'clock', 'focus'].map((id) => ({ id })),
  limits: [{ id: 'exit_needs_code' }, { id: 'exit_pin_attempts', n: 3 }, { id: 'offline_minutes', n: 15 }],
};
const CHECKS_MIXED = [
  { id: 'integrity', status: 'pass', blocking: true, detail: 'Program files are unchanged' }, { id: 'privileges', status: 'pass', detail: 'Standard account' },
  { id: 'displays', status: 'fail', blocking: true, detail: '2 screens connected, 1 allowed', fix: '' }, { id: 'vm', status: 'pass', blocking: true, detail: 'Running on a physical computer' },
  { id: 'processes', status: 'fail', blocking: true, detail: 'Close: Discord, OBS' }, { id: 'clock', status: 'warn', detail: 'Clock is 41 s from network time' },
  { id: 'network', status: 'pass', blocking: false, detail: 'Direct connection' }, { id: 'bandwidth', status: 'pass', blocking: true, detail: '8200 kbps, 38 ms' },
  { id: 'media', status: 'running', blocking: true }, { id: 'usb', status: 'pending', blocking: false },
];
const CHECKS_OK = CHECKS_MIXED.map((c) => ({ ...c, status: 'pass', fix: undefined, detail: c.detail && c.status !== 'pass' ? 'OK' : c.detail }));
const base = { exam: { title: 'Computer Applications: Practical (Unit 3)' }, rules: RULES, version: '1.0.0', sessionRef: '9f3c21ab', maxOfflineMinutes: 15, remainingMs: 5_400_000 };

const SCENES = [
  ['connecting', { phase: 'connecting', connectStartedAt: Date.now() - 4000 }],
  ['connecting-slow', { phase: 'connecting', connectStartedAt: Date.now() - 20000 }],
  ['relaunch', { phase: 'connecting', relaunch: true, connectStartedAt: Date.now() }],
  ['update', { phase: 'preflight', update: { version: '1.2.0', percent: 45 } }],
  ['rules', { phase: 'preflight', rulesAccepted: false, checks: CHECKS_MIXED }],
  ['check-problems', { phase: 'preflight', rulesAccepted: true, checks: CHECKS_MIXED, canStart: false }],
  ['check-ready', { phase: 'preflight', rulesAccepted: true, checks: CHECKS_OK, canStart: true }],
  ['ready', { phase: 'preflight', rulesAccepted: true, checks: CHECKS_OK, canStart: true, checkPassed: true }],
  ['starting', { phase: 'starting' }],
  ['strip', { phase: 'running', banners: [{ id: 'a', level: 'warn', text: 'Switching desktops is not allowed during the exam.' }] }],
  ['blocked-display', { phase: 'running', blocks: [{ id: 'display', title: 'Too many screens', message: '2 screens are connected. Disconnect extra monitors, projectors or mirroring until only 1 remains.' }], blockedAt: Date.now() - 12000 }],
  ['blocked-proc', { phase: 'running', blocks: [{ id: 'proc:obs64.exe', title: 'A prohibited program is open', message: 'Close obs64.exe. Check the system tray as well.' }] }],
  ['blocked-usb', { phase: 'running', blocks: [{ id: 'usb', title: 'A USB device was connected', message: 'Remove SanDisk Ultra to continue.' }] }],
  ['blocked-network', { phase: 'running', blocks: [{ id: 'network', title: 'VPN or proxy detected', message: 'Turn off: VPN adapter present' }] }],
  ['blocked-integrity', { phase: 'running', blocks: [{ id: 'integrity', title: 'The exam app was modified', message: 'src/main/main.js changed' }] }],
  ['blocked-clock', { phase: 'running', blocks: [{ id: 'clock', title: 'Your clock changed', message: '' }] }],
  ['blocked-media', { phase: 'running', blocks: [{ id: 'media', title: 'Camera or microphone problem', message: 'The camera stopped sending video' }] }],
  ['blocked-focus', { phase: 'running', blocks: [{ id: 'focus', title: 'Too many focus losses', message: '' }] }],
  ['blocked-offline', { phase: 'running', blocks: [{ id: 'offline', title: 'No connection', message: '' }], sync: { online: false, offlineSince: Date.now() - 7 * 60000, pending: 14 } }],
  ['blocked-capture', { phase: 'running', blocks: [{ id: 'capture', title: 'Screen recording detected', message: '' }] }],
  ['blocked-many', { phase: 'running', blocks: [{ id: 'display', title: 'x', message: '3 screens are connected until only 1 remains.' }, { id: 'usb', title: 'x', message: 'Remove a drive to continue.' }, { id: 'network', title: 'x', message: 'Turn off: proxy' }] }],
  ['paused', { phase: 'running', paused: true }],
  ['locked', { phase: 'running', locked: true }],
  ['ended-submitted', { phase: 'ended', endedReason: 'submitted' }],
  ['ended-time', { phase: 'ended', endedReason: 'session_over' }],
  ['ended-staff', { phase: 'ended', endedReason: 'terminate' }],
  ['error', { phase: 'error', error: 'The exam server did not answer (timeout)' }],
  ['error-link', { phase: 'error', error: 'Launch link is not valid' }],
];
const DIALOGS = [['dialog-exit', 'KS.openExit()'], ['dialog-help', 'KS.openHelp()']];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 800, show: false, webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) errors.push(msg); });
  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'shell.html'));
  const run = (code) => win.webContents.executeJavaScript(code);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await run(`KS.lang = ${JSON.stringify(lang)}; document.documentElement.lang = KS.lang;`);
  const reset = `Object.assign(KS.state, { phase:'connecting', checks:[], canStart:false, paused:false, locked:false, error:null, errorKind:null, blocks:[], banners:[], update:null, relaunch:false, endedReason:null, busy:false, rulesAccepted:false, readyAccepted:false, checkPassed:false, blockedAt:null, sync:{online:true,pending:0,offlineMs:0} });`;
  const names = [];
  for (const [name, patch] of SCENES) {
    if (onlyArg && !onlyArg.includes(name)) continue;
    await run(`KS.closeDialog(); ${reset} KS.set(${JSON.stringify({ ...base, ...patch })});`);
    await wait(250);
    const shot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}.png`), shot.toPNG());
    names.push(name);
  }
  for (const [name, call] of DIALOGS) {
    if (onlyArg && !onlyArg.includes(name)) continue;
    await run(`${reset} KS.set(${JSON.stringify({ ...base, phase: 'running' })}); ${call}`);
    await wait(250);
    fs.writeFileSync(path.join(outDir, `${name}.png`), (await win.webContents.capturePage()).toPNG());
    names.push(name);
  }
  const missing = await run(`(() => { const out = []; for (const l of Object.keys(KS.i18n)) for (const k of Object.keys(KS.i18n.en)) if (!(k in KS.i18n[l])) out.push(l + ':' + k); return out; })()`);
  console.log(JSON.stringify({ outDir, screens: names.length, consoleErrors: errors, missingWording: missing }, null, 2));
  app.quit();
});
