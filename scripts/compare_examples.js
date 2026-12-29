// Reviews filled-in 사전검토 요청서 files with the real AI and compares its opinions with the ones people wrote:
//   node scripts/compare_examples.js [output folder] [file.hwpx ...]      (default: ./output, every .hwpx in this folder)
// Needs BIZROUTER_API_KEY or OPENAI_API_KEY. The written opinions are used only for the comparison, never sent to the AI.
// --saved compares again from the results already in the output folder (no AI calls).
// --fake checks the reading, writing and comparing with made-up answers (no key, no network); its verdicts mean nothing.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const args = process.argv.slice(2), fake = args.includes('--fake'), saved = args.includes('--saved');
const files = args.filter(a => /\.hwpx$/i.test(a)), outDir = args.find(a => !a.startsWith('--') && !/\.hwpx$/i.test(a)) || 'output';
const provider = process.env.BIZROUTER_API_KEY ? 'bizrouter' : 'openai';
if (!fake && !saved && !process.env.BIZROUTER_API_KEY && !process.env.OPENAI_API_KEY) {
  console.error('BIZROUTER_API_KEY 또는 OPENAI_API_KEY 환경 변수가 필요합니다. (--fake: 키 없이 파일 처리만 점검)');
  process.exit(1);
}
if (fake) {
  process.env.OPENAI_API_KEY = 'fake-key-for-test'; delete process.env.BIZROUTER_API_KEY;
  globalThis.fetch = async (_url, init) => {
    const request = JSON.parse(init.body), name = request.response_format.json_schema.name, { article } = JSON.parse(request.messages[1].content);
    const answer = name === 'ChangeReport' ? { changes: [], not_comparable: [], uncertain: ['개정안 전체 확인: ' + article.proposed_text_as_written] }
      : { direction: 'unclear', change_type: 'unclear', is_regulation: 'uncertain', change_reason: '시험', regulation_reason: '시험', missing_context: ['시험'], missing_information: [],
        context_findings: [], citation_checks: [], criteria_citations: [], law_citations: [], elements: {}, non_target_type: 0, report_title: '시험 & <문구>', report_reason: article.article_id + ' 시험용 응답임', report_exclusion: 'none' };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  };
}
await import('../public/hwpx.js');
await import('../public/hwpx-report.js');
const { default: handler } = await import('../api/review.js');
console.log = () => {}; // the server's per-call timing lines
const say = t => process.stdout.write(t + '\n');

async function call(body) {
  let status = 200, data;
  const res = { setHeader() {}, status(c) { status = c; return res; }, json(v) { data = v; return res; } };
  await handler({ method: 'POST', headers: {}, body: { provider, ...body } }, res);
  if (status !== 200) throw new Error(data.error);
  return data;
}
async function review(item, all) {
  try {
    const rows = all.map(({ article_id, article_title, old_text, new_text }) => ({ article_id, article_title, old_text, new_text }));
    const { diff } = await call({ stage: 'diff', item, rows });
    return (await call({ stage: 'review', item, rows, diff })).result;
  } catch (error) {
    return { error: error.message, report: { kind: 'hold', label: '<판단 보류 : 담당자 확인 필요>', lines: [' - AI 검토 미완료: ' + error.message] } };
  }
}
async function pool(list, size, fn) {
  const out = new Array(list.length); let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i]); } }));
  return out;
}
// Text of one review column: Map(row → text), read from the raw file.
async function column(buffer, slot) {
  const { parseXml, unzip } = HwpxReader._internals;
  const walk = function* (n, name) { for (const c of n.children) if (typeof c === 'object') { if (c.name === name) yield c; yield* walk(c, name); } };
  const text = n => typeof n === 'string' ? n : n.name === 'lineBreak' ? '\n' : n.name === 'fwSpace' || n.name === 'nbSpace' ? ' ' : n.children.map(text).join('') + (n.name === 'p' ? '\n' : '');
  const table = [...walk(parseXml((await unzip(buffer, n => n === slot.part)).get(slot.part)), 'tbl')][slot.table - 1], cells = new Map();
  for (const tc of walk(table, 'tc')) {
    const { rowAddr, colAddr } = tc.children.find(c => c.name === 'cellAddr').attrs;
    if (+colAddr === slot.col) cells.set(+rowAddr, text(tc.children.find(c => c.name === 'subList')).trim());
  }
  return cells;
}
const verdictOf = label => /자구 수정 추정/.test(label) ? '자구 수정(추정)' : /자구 수정/.test(label) ? '자구 수정' : /비대상/.test(label) ? '비대상' : /대상/.test(label) ? '대상' : /보류/.test(label) ? '보류' : '없음';

mkdirSync(outDir, { recursive: true });
const md = ['# 예시와 모델 결과 비교', '', fake ? '**--fake 실행: 시험용 응답이므로 판단 비교는 의미가 없습니다.**' : saved ? '저장된 모델 결과로 다시 비교' : `모델 연결: ${provider}`, ''];
for (const file of files.length ? files : readdirSync('.').filter(f => /\.hwpx$/i.test(f))) {
  const raw = readFileSync(file), buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length);
  const { items } = await HwpxReader.read(buffer, basename(file)), targets = items.filter(i => i.review);
  say(`${basename(file)}: ${targets.length}건 검토 중`);
  const results = saved ? JSON.parse(readFileSync(join(outDir, basename(file).replace(/\.hwpx$/i, '_검토결과.json')))).map(r => r.result)
    : await pool(targets, 8, i => review(i, items));
  const entries = targets.map((i, k) => ({ slot: i.slot, article_id: i.article_id, report: results[k].report }));
  writeFileSync(join(outDir, basename(file).replace(/\.hwpx$/i, '_검토결과.hwpx')), await HwpxReport.fill(buffer, entries));
  writeFileSync(join(outDir, basename(file).replace(/\.hwpx$/i, '_검토결과.json')), JSON.stringify(targets.map((i, k) => ({ article_id: i.article_id, slot: i.slot, result: results[k] })), null, 2));
  const plan = HwpxReport.plan(entries), human = await column(buffer, targets[0].slot);
  const count = { 일치: 0, 확인: 0, 다름: 0 };
  md.push('## ' + basename(file), '', '| 행 | 조문 | 사람 | 모델 | 비교 | 사람 의견 | 모델 의견 |', '|---|---|---|---|---|---|---|');
  const cell = t => t.replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/\n+/g, '<br>');
  // An article written in one cell here but in several rows by hand is one comparison.
  const rowsOf = p => [p.row, ...new Set(entries.filter(e => p.articles.includes(e.article_id)).flatMap(e => e.slot.clear))];
  for (const p of plan.filter(p => p.articles.length).sort((a, b) => a.row - b.row)) {
    const theirs = rowsOf(p).map(r => human.get(r)).filter(Boolean).join('\n'), ours = p.lines.join('\n');
    if (!theirs && !ours) continue;
    const a = verdictOf(theirs.split('\n')[0]), b = verdictOf(p.lines[0] || '');
    const same = a === b ? '일치' : ['보류', '자구 수정(추정)'].includes(b) ? '확인' : '다름';
    count[same]++;
    md.push(`| ${p.row} | ${p.articles.length > 3 ? p.articles.length + '개 조문' : p.articles.join(', ')} | ${a} | ${b} | ${same} | ${cell(theirs)} | ${cell(ours)} |`);
  }
  md.push('', `일치 ${count.일치} · 담당자 확인으로 넘김 ${count.확인} · 다름 ${count.다름}`, '');
  say(`  일치 ${count.일치} · 담당자 확인으로 넘김 ${count.확인} · 다름 ${count.다름}`);
}
writeFileSync(join(outDir, '비교.md'), md.join('\n'));
say('저장: ' + join(outDir, '비교.md'));
