/** Minimal dependency-free PDF 1.4 writer: Courier text, A4 pages, automatic wrapping and pagination. Text is Latin-1 only; other characters become "?". */
const esc = (s) => s.replace(/[\\()]/g, (c) => '\\' + c).replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

export function buildPdf({ title = 'Report', lines = [], footer = '' }) {
  const W = 92, PER_PAGE = 54;
  const wrapped = lines.flatMap((l) => { const t = String(l); if (t.length <= W) return [t]; const out = []; for (let i = 0; i < t.length; i += W) out.push(t.slice(i, i + W)); return out; });
  const pages = []; for (let i = 0; i < wrapped.length; i += PER_PAGE) pages.push(wrapped.slice(i, i + PER_PAGE)); if (!pages.length) pages.push(['(no data)']);
  const objs = []; const add = (body) => { objs.push(body); return objs.length; };
  const catalog = add(''), pagesObj = add(''); const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'); const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>');
  const kids = pages.map((pl, pi) => {
    const content = ['BT', '/F2 12 Tf', '50 800 Td', `(${esc(title)}) Tj`, '/F1 8 Tf', '0 -14 Td', '11 TL', ...pl.map((l) => `(${esc(l)}) '`), 'ET', 'BT', '/F1 7 Tf', '50 28 Td', `(${esc(footer)}   Page ${pi + 1} of ${pages.length}) Tj`, 'ET'].join('\n');
    const c = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Contents ${c} 0 R >>`);
  });
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
  objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((b, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
