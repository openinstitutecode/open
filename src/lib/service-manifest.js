/**
 * Logical proctoring units (PRO-B5-SVC-001/012/015/016). These are deployable responsibilities inside the one modular
 * process (see BATCH5_ARCHITECTURE.md for why they are not separate processes). Every feature service must belong to one unit
 * through its code area; PRO-B5-SVC-018 fails when it does not.
 */
export const areaOf = (code) => String(code).replace(/^PRO-/, '').replace(/-\d{3}$/, '');

export const UNITS = [
  { id: 'database', kind: 'infrastructure', name: 'PostgreSQL database', version: '14+', responsibilities: ['authoritative state', 'migrations', 'tamper-evident audit chain'], areas: [], mandatory: [], optional: [], capabilities: ['transactions', 'row-level uniqueness'] },
  { id: 'evidence-store', kind: 'infrastructure', name: 'Encrypted evidence volume', version: '1', responsibilities: ['encrypted evidence files', 'backups'], areas: [], mandatory: [], optional: [], capabilities: ['aes-256-gcm envelope encryption'] },
  { id: 'proctor-api', kind: 'service', name: 'Proctoring API and session services', version: '5.0.0', responsibilities: ['HTTP API', 'session lifecycle', 'integrity', 'rules', 'identity', 'live invigilation', 'security', 'administration'], areas: ['CORE', 'SEB', 'INT', 'ID', 'SES', 'RUL', 'LIVE', 'ACC', 'SEC', 'ADM', 'QA', 'B5-SVC', 'B5-API', 'B5-DB', 'B5-SES', 'B5-INC', 'B6-INC', 'B6-DB', 'B6-AUT', 'B6-SEC', 'B6-OBS', 'B6-PERF', 'B6-DEP', 'B6-QA', 'B6-OPS', 'B6-UX'], mandatory: ['database', 'evidence-store'], optional: ['notification-service', 'media-signalling', 'ai-intake', 'integration-gateway', 'job-worker'], capabilities: ['sessions', 'invigilation', 'incidents', 'policies', 'readiness'] },
  { id: 'evidence-service', kind: 'service', name: 'Evidence service', version: '5.0.0', responsibilities: ['upload', 'sealing', 'retention', 'export', 'deletion'], areas: ['EVD', 'CAM', 'B6-EVD'], mandatory: ['database', 'evidence-store'], optional: [], capabilities: ['resumable-upload', 'legal-hold', 'integrity-verification'] },
  { id: 'media-signalling', kind: 'service', name: 'Media signalling', version: '5.0.0', responsibilities: ['webcam, screen, microphone and second-camera signalling', 'camera wall'], areas: ['2CAM', 'AUD', 'SCR', 'B6-MED'], mandatory: ['database'], optional: [], capabilities: ['p2p-signalling', 'external-provider-adapter'] },
  { id: 'ai-intake', kind: 'service', name: 'AI intake and model operations', version: '5.0.0', responsibilities: ['advisory indicators', 'model registry', 'thresholds', 'kill switch'], areas: ['AI', 'B5-AIM', 'B6-AIM'], mandatory: ['database'], optional: [], capabilities: ['advisory-only indicators', 'model-registry'] },
  { id: 'integration-gateway', kind: 'service', name: 'Integration gateway and event bus', version: '5.0.0', responsibilities: ['portal contract', 'webhooks', 'durable event bus'], areas: ['INTG', 'B5-EVT', 'B6-INT'], mandatory: ['database'], optional: [], capabilities: ['signed-webhooks', 'transactional-outbox', 'portal-pull'] },
  { id: 'job-worker', kind: 'service', name: 'Durable job worker', version: '5.0.0', responsibilities: ['durable jobs', 'schedules', 'retries', 'dead letters'], areas: ['B5-JOB'], mandatory: ['database'], optional: [], capabilities: ['leases', 'priorities', 'dependencies'] },
  { id: 'notification-service', kind: 'service', name: 'Notification service', version: '5.0.0', responsibilities: ['templates', 'channel selection', 'delivery', 'receipts'], areas: ['B5-NOT', 'B6-NOT'], mandatory: ['database'], optional: [], capabilities: ['email', 'sms', 'pager', 'localisation'] },
];

/** Optional providers whose failure must not stop unrelated work (PRO-B5-SVC-009). */
export const OPTIONAL_PROVIDERS = [
  { id: 'smtp', unit: 'notification-service', configured: (c) => !!(c.channels.smtpUrl && c.channels.mailFrom) },
  { id: 'sms', unit: 'notification-service', configured: (c) => !!c.channels.smsUrl },
  { id: 'pager', unit: 'notification-service', configured: (c) => !!c.channels.pagerUrl },
  { id: 'helpdesk', unit: 'integration-gateway', configured: (c) => !!(c.channels.helpdeskUrl || c.channels.supportEmail) },
  { id: 'portal-api', unit: 'integration-gateway', configured: (c) => !!c.channels.pullBaseUrl },
  { id: 'external-video', unit: 'media-signalling', configured: (c) => c.media.provider === 'external' },
  { id: 'jwks', unit: 'proctor-api', configured: (c) => !!c.oidc.jwksUrl },
];

/** Batch 7 areas join the unit that owns their responsibility (PRO-B5-SVC-018 fails for an area no unit claims). */
const B7_AREAS = { 'media-signalling': ['B7-MED'], 'integration-gateway': ['B7-INT'], 'evidence-service': ['B7-EVD'], 'ai-intake': ['B7-AIM'], 'notification-service': ['B7-NOT'], 'proctor-api': ['B7-DB', 'B7-AUT', 'B7-SEC', 'B7-OBS', 'B7-QA', 'B7-SES', 'B7-INC', 'B7-PERF', 'B7-DEP', 'B7-OPS', 'B7-API', 'B7-SUP'] };
for (const u of UNITS) if (B7_AREAS[u.id]) u.areas.push(...B7_AREAS[u.id]);

/** Batch 8 areas (user-interface back ends, UX verification and the remaining partial items) join the unit that owns their responsibility. */
const B8_AREAS = { 'proctor-api': ['B8-REV', 'B8-INV', 'B8-ADM', 'B8-CAN', 'B8-UX', 'B8-SES', 'B8-AUT', 'B8-DB'], 'evidence-service': ['B8-EVD'], 'ai-intake': ['B8-AIM'] };
for (const u of UNITS) if (B8_AREAS[u.id]) u.areas.push(...B8_AREAS[u.id]);

/** Batch 9 areas: the last candidate pages and the completion of the six partial items. */
const B9_AREAS = { 'proctor-api': ['B9-CAN', 'B9-AUT', 'B9-SEC', 'B9-DB', 'B9-QA', 'B9-REG'], 'evidence-service': ['B9-EVD'], 'ai-intake': ['B9-AIM'] };
for (const u of UNITS) if (B9_AREAS[u.id]) u.areas.push(...B9_AREAS[u.id]);

/** Batch G2 areas: candidate exam-time depth and self-service back ends. */
const G2_AREAS = { 'proctor-api': ['G2-CAN'] };
for (const u of UNITS) if (G2_AREAS[u.id]) u.areas.push(...G2_AREAS[u.id]);

/** Batch G3 areas: invigilator and supervisor desk depth back ends. */
const G3_AREAS = { 'proctor-api': ['G3-DSK'] };
for (const u of UNITS) if (G3_AREAS[u.id]) u.areas.push(...G3_AREAS[u.id]);

/** Batch K1 area: the enterprise exam kiosk back end. */
const K1_AREAS = { 'proctor-api': ['KSK'] };
for (const u of UNITS) if (K1_AREAS[u.id]) u.areas.push(...K1_AREAS[u.id]);

/** Batch G6 areas: review turnaround tiers and the invigilator staffing plan. */
const G6_AREAS = { 'proctor-api': ['G6-REV', 'G6-STF'] };
for (const u of UNITS) if (G6_AREAS[u.id]) u.areas.push(...G6_AREAS[u.id]);
