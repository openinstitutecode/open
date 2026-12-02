import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

const DEFAULTS = {
  en: 'Place the second camera to the side or behind you so that your desk surface, hands and screen edge are visible. Do not point it at other people or private areas.',
  sw: 'Weka kamera ya pili kando au nyuma yako ili meza yako, mikono na ukingo wa skrini vionekane. Usiielekeze kwa watu wengine au sehemu za faragha.',
};

export default defineService(
  { code: 'PRO-2CAM-008', key: 'placementGuide', name: 'Secondary Camera Placement Guide', status: 'built',
    limitations: 'The Swahili text of the guide and diagram labels has not been reviewed by a Swahili-speaking examiner.', },
  (ctx) => ({
    /** Top-down diagram of the approved placement as accessible SVG (title, description, text labels: nothing is conveyed by colour or shape alone). */
    diagram(session, locale = 'en') {
      const area = pj(session.policy_snapshot).secondaryCamera?.approvedArea || 'your desk surface, hands and keyboard';
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const L = locale === 'sw' ? { you: 'Wewe', screen: 'Skrini', desk: 'Meza', cam: 'Kamera ya pili', view: 'Eneo linaloonekana', title: 'Mahali pa kamera ya pili' } : { you: 'You', screen: 'Screen', desk: 'Desk', cam: 'Second camera', view: 'What it sees', title: 'Where to put the second camera' };
      const desc = `Top-down view. You sit at the bottom of the desk facing your screen at the top. The second camera stands behind you on your left, higher than the desk, pointing forward so it sees: ${area}.`;
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300" role="img" aria-labelledby="pg-t pg-d"><title id="pg-t">${esc(L.title)}</title><desc id="pg-d">${esc(desc)}</desc>
<rect x="60" y="30" width="280" height="170" fill="#fff" stroke="#000" stroke-width="2"/><text x="70" y="50" font-size="14" fill="#000">${esc(L.desk)}</text>
<rect x="150" y="38" width="100" height="14" fill="#000"/><text x="200" y="72" font-size="13" text-anchor="middle" fill="#000">${esc(L.screen)}</text>
<rect x="160" y="120" width="80" height="24" fill="#fff" stroke="#000" stroke-width="2" stroke-dasharray="4 3"/>
<circle cx="200" cy="240" r="22" fill="#fff" stroke="#000" stroke-width="3"/><text x="200" y="245" font-size="13" text-anchor="middle" fill="#000">${esc(L.you)}</text>
<polygon points="72,262 118,240 100,150 150,95 250,95 330,140 290,200 118,250" fill="none" stroke="#000" stroke-width="2" stroke-dasharray="6 4"/>
<rect x="40" y="250" width="34" height="34" fill="#000"/><text x="57" y="296" font-size="13" text-anchor="middle" fill="#000">${esc(L.cam)}</text>
<text x="205" y="170" font-size="12" text-anchor="middle" fill="#000">${esc(L.view)}</text></svg>`;
    },
    forSession(session, locale = 'en') {
      const s = pj(session.policy_snapshot).secondaryCamera;
      if (s.mode === 'off') return null;
      return { diagramSvg: this.diagram(session, locale), locale, required: s.mode === 'required', guide: s.placementGuide || DEFAULTS[locale] || DEFAULTS.en, approvedArea: s.approvedArea || null, custom: !!s.placementGuide };
    },
  }),
);
