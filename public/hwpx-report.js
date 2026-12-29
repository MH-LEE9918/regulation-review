// Writes the review into the "규제심사 대상여부 검토" cells of the uploaded HWPX. Only those cells change: the section's
// XML is edited in place and every other part of the file is copied byte for byte.
// Self-contained so the same file runs in Node for tests: it sets globalThis.HwpxReport.
(() => {
  'use strict';
  // ---------- ZIP ----------
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = bytes => { let c = 0xFFFFFFFF; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  function readZip(buffer) {
    const bytes = new Uint8Array(buffer), view = new DataView(buffer), decoder = new TextDecoder('utf-8');
    let eocd = bytes.length - 22;
    while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
    if (eocd < 0) throw new Error('HWPX 파일을 열지 못했습니다.');
    const entries = [];
    let p = view.getUint32(eocd + 16, true);
    for (let i = view.getUint16(eocd + 10, true); i > 0; i--) {
      const nameLen = view.getUint16(p + 28, true), local = view.getUint32(p + 42, true), size = view.getUint32(p + 20, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      entries.push({ central: bytes.slice(p, p + 46), nameBytes: bytes.slice(p + 46, p + 46 + nameLen), name: decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)),
        method: view.getUint16(p + 10, true), data: bytes.slice(start, start + size) });
      p += 46 + nameLen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    }
    return entries;
  }
  function writeZip(entries) {
    const parts = [], directory = [];
    let offset = 0;
    for (const e of entries) {
      const c = e.central.slice(), cv = new DataView(c.buffer);
      cv.setUint16(8, cv.getUint16(8, true) & ~8, true); // sizes are written in the header, not after the data
      cv.setUint16(30, 0, true); cv.setUint16(32, 0, true); cv.setUint32(42, offset, true);
      const h = new Uint8Array(30), hv = new DataView(h.buffer);
      hv.setUint32(0, 0x04034b50, true);
      h.set(c.subarray(6, 30), 4); // version … name length, laid out the same in both headers
      parts.push(h, e.nameBytes, e.data);
      directory.push(c, e.nameBytes);
      offset += 30 + e.nameBytes.length + e.data.length;
    }
    const size = directory.reduce((n, d) => n + d.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
    ev.setUint32(12, size, true); ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + size + 22);
    let at = 0;
    for (const part of [...parts, ...directory, end]) { out.set(part, at); at += part.length; }
    return out;
  }

  // ---------- cells ----------
  // The cells of the n-th table (nested tables counted, as hwpx.js counts them) → [{ row, col, start, end }] in the XML.
  function tableCells(xml, index) {
    const stack = [], cells = [];
    let count = 0;
    for (const m of xml.matchAll(/<(\/?)hp:(tbl|tc)(?=[\s>/])[^>]*>/g)) {
      if (!m[1]) stack.push({ tag: m[2], start: m.index, table: m[2] === 'tbl' ? ++count : stack[stack.length - 1]?.table });
      else {
        const open = stack.pop();
        if (open.tag !== 'tc' || open.table !== index) continue;
        const end = m.index + m[0].length;
        const addr = [...xml.slice(open.start, end).matchAll(/<hp:cellAddr\b[^>]*>/g)].pop()[0]; // a cell's own address follows its content
        cells.push({ row: +/rowAddr="(\d+)"/.exec(addr)[1], col: +/colAddr="(\d+)"/.exec(addr)[1], start: open.start, end });
      }
    }
    return cells;
  }
  const escape = t => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // [paragraph, style, letter] ids of a cell's paragraphs, with whether the paragraph has text.
  const stylesOf = cell => [...cell.matchAll(/<hp:p\b[^>]*?paraPrIDRef="(\d+)"[^>]*?styleIDRef="(\d+)"[^>]*>([\s\S]*?)<\/hp:p>/g)]
    .map(m => ({ ids: [m[1], m[2], /charPrIDRef="(\d+)"/.exec(m[3])?.[1]], text: /<hp:t>/.test(m[3]) })).filter(p => p.ids[2]);
  // One look for the whole column, whatever each cell had: the label takes the column's usual bold (blue when used)
  // label, the rest its usual plain dark text. A blank form has neither, so its cells keep their own style.
  function columnStyle(cells, header) {
    const look = new Map([...header.matchAll(/<hh:charPr id="(\d+)"[^>]*?textColor="([^"]*)"[^>]*>([\s\S]*?)<\/hh:charPr>/g)]
      .map(m => [m[1], { blue: /^#0000FF$/i.test(m[2]), bold: /<hh:bold\b/.test(m[3]) }]));
    const usual = list => {
      const count = new Map();
      for (const p of list) { const k = p.ids.join(); count.set(k, (count.get(k) || 0) + 1); }
      return [...count].sort((a, b) => b[1] - a[1])[0]?.[0].split(',');
    };
    const heads = [], rest = [];
    for (const cell of cells) stylesOf(cell).filter(p => p.text).forEach((p, i) => (i ? rest : heads).push(p));
    const is = (p, key) => !!look.get(p.ids[2])?.[key];
    const label = usual(heads.filter(p => is(p, 'bold') && is(p, 'blue'))) || usual(heads.filter(p => is(p, 'bold')));
    const body = usual(rest.filter(p => !is(p, 'bold') && !is(p, 'blue')));
    return label && body ? [label, body] : null;
  }
  // Line layout is left out so 한글 computes it when the file opens.
  function rewrite(cell, lines, column) {
    const from = cell.indexOf('>', cell.indexOf('<hp:subList')) + 1, to = cell.lastIndexOf('</hp:subList>');
    const own = stylesOf(cell.slice(from, to)).map(p => p.ids), styles = column || own;
    if (!styles.length) throw new Error('검토 칸의 글자 모양을 읽지 못했습니다.');
    const paragraphs = (lines.length ? lines : ['']).map((line, i) => {
      const [para, style, char] = styles[i ? Math.min(1, styles.length - 1) : 0];
      return `<hp:p id="0" paraPrIDRef="${para}" styleIDRef="${style}" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${char}">${line ? `<hp:t>${escape(line)}</hp:t>` : ''}</hp:run></hp:p>`;
    });
    return cell.slice(0, from) + paragraphs.join('') + cell.slice(to);
  }

  // ---------- opinions ----------
  // One cell may hold many articles (제정안: the whole bill). All 비대상 → one overall opinion; otherwise the
  // articles that are 대상 or need checking are listed under it.
  function combine(entries) {
    if (entries.length === 1) return [entries[0].report.label, ...entries[0].report.lines];
    const of = kind => entries.filter(e => e.report.kind === kind);
    const targets = of('target'), checks = [...of('hold'), ...of('wording_check')], rest = entries.length - targets.length - checks.length;
    const label = targets.length ? '<규제심사 대상 : 신설․강화>' : checks.length ? '<판단 보류 : 담당자 확인 필요>' : '<규제심사 비대상 : 폐지․완화 규제 미해당>';
    const lines = [label];
    for (const [head, list] of [['규제심사 대상 조문', targets], ['담당자 확인이 필요한 조문', checks]]) {
      if (!list.length) continue;
      lines.push(`○ ${head} (${list.length}개)`);
      for (const e of list) lines.push(` - ${e.article_id}: ${(e.report.lines.find(l => l.startsWith(' - ')) || e.report.lines[0] || '').replace(/^\s*[-○]\s*/, '')}`);
    }
    if (rest === entries.length) lines.push(`○ 전체 ${rest}개 조문이 국민에게 새로운 의무를 부과하거나 권리를 제한하는 내용이 없어 규제심사 비대상임`);
    else if (rest) lines.push(`○ 그 외 ${rest}개 조문은 규제심사 비대상임`);
    return lines;
  }
  // entries: [{ slot, article_id, report }] → [{ part, table, col, row, lines }] (lines [] = empty the cell)
  function plan(entries) {
    const cells = new Map(), key = (s, row) => [s.part, s.table, s.col, row].join('|');
    for (const e of entries) if (e.slot) {
      const k = key(e.slot, e.slot.row);
      if (!cells.has(k)) cells.set(k, { ...e.slot, entries: [] });
      cells.get(k).entries.push(e);
    }
    const out = [...cells.values()].map(({ part, table, col, row, entries: list }) => ({ part, table, col, row, lines: combine(list), articles: list.map(e => e.article_id) }));
    // Earlier opinions in an article's other rows would contradict the new one: empty them.
    const cleared = new Set();
    for (const e of entries) for (const row of e.slot?.clear || []) {
      const k = key(e.slot, row);
      if (cells.has(k) || cleared.has(k)) continue;
      cleared.add(k);
      out.push({ part: e.slot.part, table: e.slot.table, col: e.slot.col, row, lines: [], articles: [] });
    }
    return out;
  }
  async function store(entry, xml) {
    const raw = new TextEncoder().encode(xml), view = new DataView(entry.central.buffer);
    entry.data = await pipe(raw, new CompressionStream('deflate-raw'));
    view.setUint16(10, 8, true); view.setUint32(16, crc32(raw), true); view.setUint32(20, entry.data.length, true); view.setUint32(24, raw.length, true);
  }
  async function fill(buffer, entries) {
    const changes = plan(entries);
    if (!changes.length) throw new Error('이 문서에는 "규제심사 대상여부 검토" 칸이 없습니다. 엑셀로 받아 주세요.');
    const zip = readZip(buffer), text = async e => new TextDecoder('utf-8', { ignoreBOM: true }).decode(e.method === 8 ? await pipe(e.data, new DecompressionStream('deflate-raw')) : e.data);
    const header = await text(zip.find(e => e.name === 'Contents/header.xml'));
    for (const name of new Set(changes.map(c => c.part))) {
      const entry = zip.find(e => e.name === name);
      let xml = await text(entry);
      const columns = new Map();
      const edits = changes.filter(c => c.part === name).map(c => {
        const cells = tableCells(xml, c.table).filter(x => x.col === c.col), cell = cells.find(x => x.row === c.row), key = c.table + '|' + c.col;
        if (!columns.has(key)) columns.set(key, columnStyle(cells.filter(x => x.row > 0).map(x => xml.slice(x.start, x.end)), header));
        if (!cell) throw new Error('검토 칸을 찾지 못했습니다.');
        return { ...cell, lines: c.lines, column: columns.get(key) };
      }).filter(e => e.lines.length || /<hp:t>/.test(xml.slice(e.start, e.end))) // already empty: leave it alone
        .sort((a, b) => b.start - a.start);
      for (const e of edits) xml = xml.slice(0, e.start) + rewrite(xml.slice(e.start, e.end), e.lines, e.column) + xml.slice(e.end);
      await store(entry, xml);
    }
    return writeZip(zip);
  }

  // A new review document for input that had no review column (직접 입력, 엑셀, 신·구조문대비표). `form` is review-form.hwpx
  // (scripts/build_review_form.py); rows: [{ old, now, report }]. single: one text column under that heading.
  async function create(form, { law, single, rows }) {
    const zip = readZip(form), entry = zip.find(e => e.name === 'Contents/section0.xml');
    let xml = new TextDecoder().decode(entry.method === 8 ? await pipe(entry.data, new DecompressionStream('deflate-raw')) : entry.data);
    const paragraphs = (lines, first, rest = first) => lines.map((line, i) => {
      const [para, style, char] = i ? rest : first;
      return `<hp:p id="0" paraPrIDRef="${para}" styleIDRef="${style}" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${char}">${line ? `<hp:t>${escape(line)}</hp:t>` : ''}</hp:run></hp:p>`;
    }).join('');
    const PROVISION = [21, 35, 15], LABEL = [45, 35, 73], OPINION = [59, 0, 74]; // style ids of review-form.hwpx
    const lines = text => String(text || '').split(/\r?\n/);
    const at = xml.lastIndexOf('<hp:tr>'), end = xml.indexOf('</hp:tr>', at) + '</hp:tr>'.length;
    let head = xml.slice(0, at), row = xml.slice(at, end);
    if (single) { // drop the 현행 column and give its width to the other one
      const drop = part => { const from = part.lastIndexOf('<hp:tr>') + '<hp:tr>'.length, to = part.indexOf('</hp:tc>', from) + '</hp:tc>'.length; return part.slice(0, from) + part.slice(to).replace('colAddr="1"', 'colAddr="0"').replace('colAddr="2"', 'colAddr="1"').replace(/<hp:cellSz width="\d+"/, '<hp:cellSz width="44789"'); };
      head = drop(head).replace('개   정   안', () => single).replace(/(rowCnt="\{\{rows\}\}" colCnt=)"3"/, '$1"2"');
      row = drop(row);
    }
    const values = { law: escape(law), rows: rows.length + 1 };
    xml = head.replace(/\{\{(law|rows)\}\}/g, (_, k) => values[k])
      + rows.map((r, i) => row.replace(/\{\{(\w+)\}\}/g, (_, k) => k === 'row' ? i + 1
        : k === '2' ? paragraphs([r.report.label, ...r.report.lines], LABEL, OPINION) : paragraphs(lines(k === '0' ? r.old : r.now), PROVISION))).join('')
      + xml.slice(end);
    await store(entry, xml);
    return writeZip(zip);
  }

  globalThis.HwpxReport = { fill, plan, create };
})();
