// 문서 준비 tab: 초기화 empties everything entered there (file list and typed text). Results and the AI key stay.
(() => {
  'use strict';
  const $ = id => document.getElementById(id), button = $('reset-input'), fields = ['law-name', 'old-text', 'new-text'].map($);
  const running = () => working || !!batch?.active;
  function update() {
    if (!running()) button.disabled = !fileQueue.length && !fields.some(f => f.value) && !$('manual-details').open && $('notice').hidden;
  }
  button.onclick = () => {
    if (running()) return;
    fileQueue = [];
    renderQueue();
    $('manual-form').reset();
    manualFeedback('');
    $('manual-details').open = false;
    notice('');
    update();
    $('choose-file').focus();
  };
  $('manual-form').addEventListener('input', update);
  $('manual-details').addEventListener('toggle', update);
  const watch = new MutationObserver(() => setTimeout(update)); // after the screen has finished its own change
  watch.observe($('file-queue'), { childList: true });
  watch.observe($('busy'), { attributes: true, attributeFilter: ['hidden'] });
  watch.observe($('notice'), { attributes: true, attributeFilter: ['hidden'] });
  update();
})();
