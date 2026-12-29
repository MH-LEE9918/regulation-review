// 검토 진행 tab: a moving sign that work is going on, the time spent, an estimate of the time left and what the AI is
// doing now. Kept apart from app.js, which scripts/build_ui.py copies from the desktop app.
(() => {
  'use strict';
  const $ = id => document.getElementById(id), busy = $('busy');
  const box = document.createElement('div');
  box.className = 'live-progress';
  box.innerHTML = '<span class="live-spinner" aria-hidden="true"></span><div><div class="live-times"><span>경과 시간 <strong data-elapsed></strong></span><span data-left-row>예상 남은 시간 <strong data-left></strong></span></div><p class="live-steps"></p></div>';
  $('pipeline-stages').after(box);
  const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const spell = s => s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
  // Rounded: to 10 seconds under a minute, 30 seconds under five, then whole minutes.
  const round = s => { const step = s <= 60 ? 10 : s <= 300 ? 30 : 60; return Math.max(10, Math.ceil(s / step) * step); };
  const span = s => s < 60 ? `${s}초` : `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}`;
  const about = (s, late) => { const a = round(s), b = round(late); return `약 ${span(a)}` + (b > a ? ` (늦으면 ${span(b)})` : ''); };
  let started = 0, seen = 0;

  function tick() {
    const now = Date.now();
    if (busy.hidden) {
      if (started && now - seen > 2500) {
        const summary = $('last-progress-summary');
        summary.textContent += ` (걸린 시간 ${spell(Math.round((seen - started) / 1000))})`;
        started = 0;
      }
      return;
    }
    if (!started) started = now; // files of one batch follow each other within a moment and count as one job
    seen = now;
    const elapsed = spell(Math.floor((now - started) / 1000)), s = window.WebBackend.status(), stopping = $('stop-job').disabled;
    set(box.querySelector('[data-elapsed]'), elapsed);
    set($('progress-state'), '진행 중 · ' + elapsed);
    const active = s.diff + s.review;
    box.querySelector('[data-left-row]').hidden = stopping || !(active + s.waiting);
    set(box.querySelector('[data-left]'), about(s.seconds, s.late));
    const parts = [s.diff && `바뀐 부분 찾는 중 ${s.diff}개`, s.review && `규제 여부 심사 중 ${s.review}개`, s.waiting && `순서 대기 ${s.waiting}개`].filter(Boolean);
    set(box.querySelector('.live-steps'), stopping ? '작업을 중단하고 있습니다.' : parts.length ? '지금 AI가 하는 일: ' + parts.join(' · ') : '문서를 준비하고 있습니다.');
  }
  setInterval(tick, 500);
  new MutationObserver(tick).observe(busy, { attributes: true, attributeFilter: ['hidden'] });
  tick();
})();
