// Catalogue of every event the kiosk can record. `serverType` is the event type the MEASUR server accepts (see src/kernel/events.js).
// Severity here is the kiosk's own view; the server re-derives severity from its catalogue and never trusts the client's value.
// Wording rule (master prompt rule 7): kiosk events are signals for human review, never findings of misconduct.
const K = (requirement, severity, desc, extra = {}) => ({ requirement, severity, desc, ...extra });

export const KIOSK_EVENTS = {
  kiosk_started: K('PR001', 'info', 'Kiosk client started and took control of the screen'),
  kiosk_stopped: K('PR006', 'info', 'Kiosk client released its locks and closed'),
  kiosk_exit_refused: K('PR006', 'medium', 'An exit attempt was refused because the exam is still in progress'),
  kiosk_exit_released: K('PR006', 'info', 'Exit was released by a valid exit token or supervisor PIN'),
  kiosk_exit_pin_failed: K('PR006', 'medium', 'A supervisor PIN was entered incorrectly'),
  kiosk_native_mode: K('PR002', 'info', 'Operating-system exam mode state changed'),
  kiosk_native_mode_failed: K('PR002', 'high', 'The operating-system exam mode could not be started or ended unexpectedly'),
  kiosk_display_changed: K('PR003', 'medium', 'The set of connected displays changed'),
  kiosk_extra_display: K('PR003', 'high', 'More than one display is connected'),
  kiosk_workspace_switch: K('PR004', 'medium', 'An attempt to switch desktop or Space was blocked'),
  kiosk_focus_lost: K('PR005', 'high', 'The exam window lost focus and its content was hidden'),
  kiosk_focus_restored: K('PR005', 'info', 'The exam window regained focus'),
  kiosk_shortcut_blocked: K('PR007', 'low', 'A system shortcut was blocked'),
  kiosk_capture_blocked: K('PR008', 'medium', 'A screen-capture attempt was blocked'),
  kiosk_capture_detected: K('PR008', 'high', 'Screen-capture software was detected while the exam was open'),
  kiosk_clipboard_cleared: K('PR009', 'low', 'The clipboard was cleared'),
  kiosk_clipboard_blocked: K('PR009', 'low', 'A copy, cut or paste was blocked'),
  kiosk_input_blocked: K('PR010', 'info', 'A context menu, drag or drop was blocked'),
  kiosk_usb_attached: K('PR011', 'high', 'A USB device was attached during the exam'),
  kiosk_usb_removed: K('PR011', 'info', 'A USB device was removed'),
  kiosk_hid_suspicious: K('PR011', 'critical', 'A keyboard-like USB device attached that types faster than a person'),
  kiosk_accessibility_active: K('PR012', 'info', 'An approved assistive technology is in use'),
  kiosk_vm_detected: K('PR013', 'critical', 'The kiosk is running inside a virtual machine'),
  kiosk_process_blocked: K('PR014', 'high', 'A prohibited application was running and was closed or flagged'),
  kiosk_process_tolerated: K('PR014', 'info', 'A flagged application was allowed by policy'),
  kiosk_watchdog_alert: K('PR015', 'critical', 'The kiosk was stopped without a valid exit'),
  kiosk_watchdog_started: K('PR015', 'info', 'The companion watchdog is running'),
  kiosk_watchdog_lost: K('PR015', 'critical', 'The companion watchdog stopped responding'),
  kiosk_debugger_detected: K('PR016', 'critical', 'A debugger or code injection was detected'),
  kiosk_integrity_failed: K('PR016', 'critical', 'The kiosk program files failed their integrity check'),
  kiosk_webview_blocked: K('PR017', 'low', 'A browser feature was blocked inside the exam view'),
  kiosk_clock_skew: K('PR018', 'high', 'The computer clock disagrees with network time'),
  kiosk_network_blocked: K('PR019', 'low', 'A network request to a host outside the allowlist was blocked'),
  kiosk_vpn_detected: K('PR020', 'high', 'A VPN, tunnel or intercepting proxy was detected'),
  kiosk_virtual_camera: K('PR021', 'critical', 'A virtual camera or microphone was selected'),
  kiosk_media_changed: K('PR021', 'medium', 'The locked camera or microphone changed'),
  kiosk_preflight_result: K('PR022', 'info', 'Kiosk system check finished'),
  kiosk_media_stream_state: K('PR023', 'info', 'Media stream state changed'),
  kiosk_log_gap: K('PR024', 'medium', 'Some kiosk events were dropped locally because the buffer was full'),
  kiosk_sync_resumed: K('PR025', 'info', 'Buffered events were delivered after a connection drop'),
  kiosk_crash_recovered: K('PR026', 'medium', 'The kiosk recovered after an unexpected stop and restored system settings'),
  kiosk_update_checked: K('PR027', 'info', 'Update check finished'),
  kiosk_remote_command: K('PR028', 'info', 'A proctor sent a remote command'),
  kiosk_power_event: K('PR005', 'medium', 'The computer slept, woke or locked the screen'),
};

export const eventInfo = (type) => KIOSK_EVENTS[type] || null;
export const isKnownEvent = (type) => Object.prototype.hasOwnProperty.call(KIOSK_EVENTS, type);
export const SEVERITY_ORDER = ['info', 'low', 'medium', 'high', 'critical'];
export const severityRank = (s) => SEVERITY_ORDER.indexOf(s);
export const REQUIREMENT_CODES = Array.from({ length: 28 }, (_, i) => `PR${String(i + 1).padStart(3, '0')}`);
