// Turns the enforcement policy into the short lists a candidate reads before the exam: what is allowed, what is not, what is watched.
// It returns stable keys (not sentences) so the interface can phrase them in English or Kiswahili; the renderer owns the wording.
// Pure function over a built policy (see policy.js). It never reads the clock, the disk or the network.

/** @returns {{ mode: string, allowed: Rule[], notAllowed: Rule[], watched: Rule[], limits: Limit[] }} where Rule = { id, n? } */
export function describeRules(policy = {}) {
  const p = policy;
  const allowed = [];
  const notAllowed = [];
  const watched = [];
  const limits = [];
  const yes = (id, n) => allowed.push(n === undefined ? { id } : { id, n });
  const no = (id, n) => notAllowed.push(n === undefined ? { id } : { id, n });
  const see = (id, n) => watched.push(n === undefined ? { id } : { id, n });

  // Windows and switching
  no('leave_window');
  if (p.workspace?.blockSwitching !== false) no('switch_desktop');
  if (p.shortcuts?.enabled !== false) no('shortcuts');

  // Clipboard
  const clip = p.clipboard?.mode || 'block';
  if (clip === 'allow') yes('clipboard_any');
  else if (clip === 'within_exam') yes('clipboard_inside');
  else no('clipboard');

  // Screens
  const maxDisplays = p.displays?.max ?? 1;
  if (maxDisplays <= 1) no('second_screen'); else yes('screens_up_to', maxDisplays);
  if (p.capture?.block !== false) no('screen_capture');

  // Other software and devices
  no('other_programs');
  if (p.vm?.action === 'block') no('virtual_machine');
  if (p.network?.vpn === 'block' || p.network?.proxy === 'block') no('vpn');
  const usbAction = p.usb?.action || 'flag';
  if (usbAction === 'lock' || usbAction === 'block_launch' || p.usb?.storage === 'lock' || p.usb?.storage === 'block_launch') no('usb_storage');
  if (p.input?.contextMenu === 'block') no('right_click');
  if (p.input?.dragDrop === 'block') no('drag_drop');
  if (p.webview?.reload === 'block') no('reload');
  if (p.webview?.newWindows === 'block') no('new_windows');
  if (p.webview?.devTools === 'block') no('dev_tools');

  // Always allowed
  if (p.accessibility?.allow !== false) yes('assistive_tech');
  yes('keyboard_mouse');

  // What the kiosk watches (never "what the exam is judged on": a person decides what any signal means)
  if (p.media?.requireWebcam) see('webcam');
  if (p.media?.requireMic) see('microphone');
  if (p.media?.screenStream) see('screen_view');
  see('programs');
  if (p.usb?.monitor !== false) see('usb');
  if (p.network?.vpn && p.network.vpn !== 'allow') see('network');
  if ((p.clock?.action || 'flag') && p.clock?.maxSkewMs) see('clock');
  see('focus');
  if (p.accessibility?.logUse !== false && p.accessibility?.allow !== false) see('assistive_logged');

  // Numbers a candidate may need
  if (p.exit?.requireToken !== false) limits.push({ id: 'exit_needs_code' });
  if (p.exit?.allowPin !== false) limits.push({ id: 'exit_pin_attempts', n: p.exit?.pinAttempts ?? 3 });
  if (p.telemetry?.maxOfflineMinutes) limits.push({ id: 'offline_minutes', n: p.telemetry.maxOfflineMinutes });
  if (p.focus?.maxLossesBeforeLock) limits.push({ id: 'focus_losses', n: p.focus.maxLossesBeforeLock });

  return { mode: p.mode || 'enforce', allowed, notAllowed, watched, limits };
}

/** Compact check used by tests and by the interface: every id returned by describeRules has wording in this list. */
export const RULE_IDS = Object.freeze([
  'leave_window', 'switch_desktop', 'shortcuts', 'clipboard_any', 'clipboard_inside', 'clipboard', 'second_screen', 'screens_up_to', 'screen_capture',
  'other_programs', 'virtual_machine', 'vpn', 'usb_storage', 'right_click', 'drag_drop', 'reload', 'new_windows', 'dev_tools', 'assistive_tech', 'keyboard_mouse',
  'webcam', 'microphone', 'screen_view', 'programs', 'usb', 'network', 'clock', 'focus', 'assistive_logged',
  'exit_needs_code', 'exit_pin_attempts', 'offline_minutes', 'focus_losses',
]);
