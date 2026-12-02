import { defineService } from '../../kernel/define.js';

const VIEWS = {
  review_queue: { none: 'No cases are waiting for you.', hint: 'New cases appear here when an integrity concern is opened.', filtered: 'No cases match these filters.', action: 'clear_filters' },
  alert_queue: { none: 'No alerts need attention right now.', hint: 'Alerts appear as candidates are monitored. This page refreshes on its own.', filtered: 'No alerts match these filters.', action: 'clear_filters' },
  sessions: { none: 'No sessions are assigned to you.', hint: 'Ask a supervisor to assign sessions, or check the exam schedule.', filtered: 'No sessions match these filters.', action: 'clear_filters' },
  evidence: { none: 'No evidence has been recorded for this session.', hint: 'Evidence appears after a snapshot, recording or screen capture is sealed.', filtered: 'No evidence matches.', action: 'clear_filters' },
  warnings: { none: 'You have no warnings.', hint: 'If an invigilator needs to tell you something, it will appear here.', filtered: 'No warnings match.', action: null },
  notifications: { none: 'There are no notifications.', hint: 'Delivery problems will show up here.', filtered: 'No notifications match.', action: 'clear_filters' },
  jobs: { none: 'No background jobs have run yet.', hint: 'Scheduled jobs appear after the first scheduler tick.', filtered: 'No jobs match.', action: 'clear_filters' },
  reports: { none: 'No reports have been generated.', hint: 'Choose a report type and a period, then generate.', filtered: 'No reports match.', action: 'clear_filters' },
  generic: { none: 'Nothing to show yet.', hint: '', filtered: 'Nothing matches these filters.', action: 'clear_filters' },
};
export default defineService(
  { code: 'PRO-B8-UX-007', key: 'b8UxEmpty', name: 'Empty-State Handling', status: 'ui_untested', limitations: 'The classification (never had data / filtered out / not permitted / failed to load) and its wording are tested through the API; how an empty panel looks was not seen in a browser.' },
  () => ({
    views() { return Object.keys(VIEWS); },
    /** An empty list can mean four different things; telling them apart stops a person concluding "all clear" from a failed or filtered view. */
    describe(view, { filters = {}, permitted = true, loadFailed = false } = {}) {
      const v = VIEWS[view] || VIEWS.generic; const active = Object.entries(filters).filter(([, x]) => x !== undefined && x !== null && x !== '' && x !== false);
      if (loadFailed) return { kind: 'error', title: 'We could not load this list', message: 'An empty result here would be misleading, so nothing is shown as "all clear".', action: 'retry' };
      if (!permitted) return { kind: 'denied', title: 'You do not have access to this list', message: 'Ask your administrator if you think you should.', action: 'request_access' };
      if (active.length) return { kind: 'filtered', title: v.filtered, message: `Filters applied: ${active.map(([k, x]) => `${k} = ${x}`).join(', ')}`, action: v.action || 'clear_filters', activeFilters: active.length };
      return { kind: 'empty', title: v.none, message: v.hint, action: null };
    },
    wrap(items, opts) { return { items, empty: items.length ? null : this.describe(opts.view, opts) }; },
  }),
);
