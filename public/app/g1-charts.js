// MEASUR Proctoring frontend, Batch G1: small SVG charts. Drawn with CSS classes so they follow the light and dark themes.
// Every chart has a text alternative (a visually hidden table or summary) because a picture is never the only way to read a number.
import { h, svg, clamp, fmt, sum } from './g1-core.js';

const BAR_KINDS = { ok: 'chart-bar', amber: 'chart-bar-amber', bad: 'chart-bar-bad', warn: 'chart-bar-warn', info: 'chart-bar-info' };

/** sparkline([3, 5, 2, 8], { width: 120, height: 32, label: 'Alerts per 10 minutes' }) */
export function sparkline(values, { width = 120, height = 32, label = 'Trend', area = true } = {}) {
  const data = (values || []).map(Number).filter((n) => !Number.isNaN(n));
  if (data.length < 2) return h('span', { class: 'faint small' }, 'Not enough data');
  const min = Math.min(...data); const max = Math.max(...data); const span = max - min || 1; const pad = 3;
  const x = (i) => pad + (i * (width - pad * 2)) / (data.length - 1);
  const y = (v) => height - pad - ((v - min) / span) * (height - pad * 2);
  const line = data.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  return svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': `${label}: from ${fmt.number(data[0], 1)} to ${fmt.number(data[data.length - 1], 1)}, lowest ${fmt.number(min, 1)}, highest ${fmt.number(max, 1)}` },
    area ? svg('path', { class: 'chart-area', d: `${line}L${x(data.length - 1).toFixed(1)} ${height}L${x(0).toFixed(1)} ${height}Z` }) : null,
    svg('path', { class: 'chart-line', d: line }));
}

/**
 * barChart({ data: [{ label, value, kind }], height, label, unit, horizontal })
 * Vertical bars with labels under them; values are printed above each bar. A hidden table repeats the numbers.
 */
export function barChart({ data, height = 180, label = 'Chart', unit = '', horizontal = false } = {}) {
  const rows = (data || []).map((d) => ({ ...d, value: Number(d.value) || 0 }));
  if (!rows.length) return h('p', { class: 'muted' }, 'No data to chart yet.');
  const max = Math.max(...rows.map((r) => r.value), 1);
  const table = h('table', { class: 'sr-only' }, h('caption', {}, label), h('tbody', {}, rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.label), h('td', {}, `${fmt.number(r.value, 1)}${unit}`)))));
  if (horizontal) {
    const rowH = 30; const w = 420; const labelW = 130; const H = rows.length * rowH + 8;
    return h('figure', { class: 'stack stack-2', style: { margin: '0' } },
      svg('svg', { class: 'chart', viewBox: `0 0 ${w} ${H}`, role: 'img', 'aria-label': label },
        ...rows.flatMap((r, i) => { const bw = ((w - labelW - 50) * r.value) / max; const yy = i * rowH + 4; return [svg('text', { class: 'chart-label', x: 0, y: yy + 17 }, r.label.length > 20 ? `${r.label.slice(0, 19)}…` : r.label), svg('rect', { class: BAR_KINDS[r.kind] || 'chart-bar', x: labelW, y: yy + 4, width: Math.max(2, bw), height: 16, rx: 4 }), svg('text', { class: 'chart-label', x: labelW + Math.max(2, bw) + 6, y: yy + 17 }, `${fmt.number(r.value, 1)}${unit}`)]; })),
      table);
  }
  const w = Math.max(280, rows.length * 56); const top = 18; const bottom = 28; const plotH = height - top - bottom; const bw = Math.min(36, (w / rows.length) * 0.6);
  return h('figure', { class: 'stack stack-2', style: { margin: '0' } },
    svg('svg', { class: 'chart', viewBox: `0 0 ${w} ${height}`, role: 'img', 'aria-label': label },
      svg('line', { class: 'chart-axis', x1: 0, y1: top + plotH, x2: w, y2: top + plotH }),
      ...rows.flatMap((r, i) => {
        const cx = (i + 0.5) * (w / rows.length); const bh = Math.max(r.value ? 2 : 0, (r.value / max) * plotH);
        return [svg('rect', { class: BAR_KINDS[r.kind] || 'chart-bar', x: cx - bw / 2, y: top + plotH - bh, width: bw, height: bh, rx: 4 }), svg('text', { class: 'chart-label', x: cx, y: top + plotH - bh - 5, 'text-anchor': 'middle' }, fmt.number(r.value, 1)), svg('text', { class: 'chart-label', x: cx, y: height - 8, 'text-anchor': 'middle' }, r.label.length > 9 ? `${r.label.slice(0, 8)}…` : r.label)];
      })),
    table);
}

/** lineChart({ points: [{ x: label, y: number }], height, label, unit }) */
export function lineChart({ points, height = 180, label = 'Trend', unit = '' } = {}) {
  const data = (points || []).map((p) => ({ x: p.x, y: Number(p.y) || 0 }));
  if (data.length < 2) return h('p', { class: 'muted' }, 'Not enough data to draw a trend yet.');
  const w = 480; const padL = 34; const padR = 10; const padT = 12; const padB = 26;
  const max = Math.max(...data.map((d) => d.y), 1); const min = Math.min(0, ...data.map((d) => d.y));
  const X = (i) => padL + (i * (w - padL - padR)) / (data.length - 1); const Y = (v) => padT + (1 - (v - min) / (max - min || 1)) * (height - padT - padB);
  const path = data.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(d.y).toFixed(1)}`).join('');
  const ticks = [0, 0.5, 1].map((t) => min + (max - min) * t);
  return h('figure', { class: 'stack stack-2', style: { margin: '0' } },
    svg('svg', { class: 'chart', viewBox: `0 0 ${w} ${height}`, role: 'img', 'aria-label': `${label}: ${data.length} points, from ${fmt.number(data[0].y, 1)}${unit} to ${fmt.number(data[data.length - 1].y, 1)}${unit}` },
      ...ticks.flatMap((t) => [svg('line', { class: 'chart-grid', x1: padL, x2: w - padR, y1: Y(t), y2: Y(t) }), svg('text', { class: 'chart-label', x: padL - 6, y: Y(t) + 4, 'text-anchor': 'end' }, fmt.number(t, 1))]),
      svg('path', { class: 'chart-area', d: `${path}L${X(data.length - 1)} ${Y(min)}L${X(0)} ${Y(min)}Z` }),
      svg('path', { class: 'chart-line', d: path }),
      ...data.filter((_, i) => i % Math.ceil(data.length / 6) === 0).map((d) => svg('text', { class: 'chart-label', x: X(data.indexOf(d)), y: height - 6, 'text-anchor': 'middle' }, String(d.x)))),
    h('table', { class: 'sr-only' }, h('caption', {}, label), h('tbody', {}, data.map((d) => h('tr', {}, h('th', { scope: 'row' }, String(d.x)), h('td', {}, `${fmt.number(d.y, 1)}${unit}`))))));
}

/** donut({ value, max, label, caption }) draws a ring such as "3 of 5 criteria covered". */
export function donut({ value, max = 100, label = 'Progress', caption, size = 132 } = {}) {
  const r = 50; const c = 2 * Math.PI * r; const frac = clamp(max ? value / max : 0, 0, 1);
  return h('div', { class: 'stack stack-2', style: { alignItems: 'center', width: `${size}px` } },
    svg('svg', { viewBox: '0 0 120 120', width: size, height: size, role: 'img', 'aria-label': `${label}: ${fmt.number(value)} of ${fmt.number(max)}` },
      svg('circle', { class: 'chart-track', cx: 60, cy: 60, r }),
      svg('circle', { class: 'chart-arc', cx: 60, cy: 60, r, 'stroke-dasharray': `${(c * frac).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 60 60)' }),
      svg('text', { x: 60, y: 66, 'text-anchor': 'middle', style: { fontSize: '22px', fontWeight: '600', fill: 'currentColor' } }, `${Math.round(frac * 100)}%`)),
    caption ? h('span', { class: 'small muted' }, caption) : null);
}

/** distribution({ items: [{ label, value, kind }] }) a stacked horizontal strip with a legend (counts by band, severity, state). */
export function distribution({ items, label = 'Breakdown' } = {}) {
  const total = sum((items || []).map((i) => i.value));
  if (!total) return h('p', { class: 'muted' }, 'Nothing to show yet.');
  const colours = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', info: 'var(--info)', amber: 'var(--tape-amber)', neutral: 'var(--line-strong)' };
  return h('figure', { class: 'stack stack-2', style: { margin: '0' } },
    h('div', { class: 'cluster', role: 'img', 'aria-label': `${label}: ${items.map((i) => `${i.label} ${i.value}`).join(', ')}`, style: { gap: '2px', flexWrap: 'nowrap' } },
      ...items.filter((i) => i.value > 0).map((i) => h('span', { style: { flex: `${i.value} 1 0`, height: '14px', background: colours[i.kind] || 'var(--primary)', borderRadius: '4px', minWidth: '6px' } }))),
    h('ul', { class: 'legend' }, items.map((i) => h('li', {}, h('i', { style: { background: colours[i.kind] || 'var(--primary)' } }), `${i.label}: ${fmt.number(i.value)}`))));
}

/** heatStrip: an hour-by-hour or minute-by-minute intensity strip, used for alert density on a session timeline. */
export function heatStrip({ values, label = 'Intensity over time' } = {}) {
  const data = (values || []).map(Number); if (!data.length) return h('p', { class: 'muted' }, 'No data yet.');
  const max = Math.max(...data, 1);
  return h('div', { role: 'img', 'aria-label': `${label}: ${data.length} intervals, busiest has ${max}`, class: 'cluster', style: { gap: '2px', flexWrap: 'nowrap' } },
    ...data.map((v) => h('span', { title: String(v), style: { flex: '1 1 0', minWidth: '4px', height: '24px', borderRadius: '3px', background: v ? 'var(--warn)' : 'var(--neutral-bg)', opacity: String(v ? 0.35 + 0.65 * (v / max) : 1) } })));
}
