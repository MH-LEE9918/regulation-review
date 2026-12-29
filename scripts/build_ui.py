"""Copies the LawJudge desktop app's screen (index.html, app.js, style.css, simple.css, favicon.svg) into public/
unchanged except for the few web-specific edits below. Each edit must match exactly once, so a changed original
fails loudly instead of silently producing a different screen.
Run from the web folder:  python scripts/build_ui.py [path to LawJudge/_internal/local_app/web]"""
import shutil
import sys
from pathlib import Path

web = Path(__file__).resolve().parent.parent
source = Path(sys.argv[1]) if len(sys.argv) > 1 else web.parent / 'LawJudge_0.1' / 'LawJudge' / '_internal' / 'local_app' / 'web'
public = web / 'public'

HTML_EDITS = [
    # The review written back into the uploaded HWPX (public/hwpx-report.js).
    ('<div class="button-row"><button type="button" class="primary" data-download="xlsx">엑셀로 받기</button><button type="button" data-download="csv">CSV로 받기</button></div>',
     '<div class="sample-forms"><button type="button" class="sample-item" data-download="hwpx"><span class="sample-icon sample-hwpx" aria-hidden="true">HWPX</span>검토서로 받기</button><button type="button" class="sample-item" data-download="xlsx"><span class="sample-icon sample-xlsx" aria-hidden="true">XLSX</span>엑셀로 받기</button><button type="button" class="sample-item" data-download="csv"><span class="sample-icon sample-csv" aria-hidden="true">CSV</span>CSV로 받기</button></div>'),
    # Web-only looks and the live progress box (public/web.css, public/progress.js).
    ('<link rel="stylesheet" href="/style.css">', '<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/web.css">'),
    # The web stand-in for the local server and the HWPX reader load before the screen's own script.
    ('<script src="/app.js" defer></script>',
     '<script src="/hwpx.js" defer></script><script src="/hwpx-report.js" defer></script><script src="/web-backend.js" defer></script><script src="/app.js" defer></script><script src="/progress.js" defer></script><script src="/reset.js" defer></script>'),
    ('<span class="badge">로컬 앱</span>', '<span class="badge">웹</span>'),
    # Nothing to shut down on the web.
    ('<button id="exit" class="quiet">종료</button>', ''),
    # 국가법령정보센터 OC only works from the IP registered for it; Vercel's IPs are not fixed.
    ('<div class="law-oc" role="group"', '<div class="law-oc" hidden style="display:none" role="group"'),
    ('내 PC에서 실행 중', '웹 버전'),
    ('판단 이유와 판단 과정은 펼쳐서 확인하세요.', '판단 이유는 펼쳐서 확인하세요.'),
    ('<p class="muted small">종료 버튼을 누르면 프로그램이 종료됩니다. 브라우저 창만 닫으면 약 5분 뒤 자동으로 종료됩니다. 완료된 결과는 다음 실행에서도 남아 있습니다.</p>',
     '<p class="muted small">검토 결과는 이번 접속에서만 볼 수 있습니다. 다시 접속하거나 새로고침하면 지워지니 엑셀로 받아 두세요.</p>'),
    ('새로고침하면 현재 파일과 대기 작업이 중단되고, 중단 전 완료된 조문의 결과는 보관됩니다.',
     '새로고침하면 검토가 중단되고 이번 접속의 결과도 지워집니다.'),
    ('진행률은 조문 수 기준이며 처리시간과 비례하지 않습니다.',
     '진행률과 남은 시간은 지금까지의 처리 속도로 계산한 어림값입니다.'),
    ('<p class="small muted">진행률과 남은 시간은 지금까지의 처리 속도로 계산한 어림값입니다. 새로고침하면 검토가 중단되고 이번 접속의 결과도 지워집니다.</p>', ''),
    # 초기화 button (public/reset.js).
    ('<p id="queue-summary" class="small muted">파일을 추가해 주세요.</p>',
     '<p id="queue-summary" class="small muted">파일을 추가해 주세요.</p><button id="reset-input" type="button" title="추가한 파일과 직접 입력한 내용을 모두 비웁니다" disabled>초기화</button>'),
]
JS_EDITS = [
    ('$("exit").onclick=', 'if($("exit"))$("exit").onclick='),
    ('로컬 앱을 준비하고 있습니다…', '앱을 준비하고 있습니다…'),
    ('프로그램과 연결이 끊어졌어요. 실행 파일을 다시 열어 주세요.', '연결하지 못했습니다. 페이지를 새로고침해 주세요.'),
    # No BERT classifier: the screen's "classifier not used" wording becomes plain AI-reviewer wording.
    ('분류모델을 쓰지 않아 AI 심사관의 판단으로 정했습니다.', 'AI 심사관이 판단기준서를 적용해 정했습니다.'),
    ("return html+'<p class=\"dp-none\">'+esc(c&&c.note?c.note:'이 조문에는 분류모델을 쓰지 않았습니다.')+'</p>';", 'return html;'),
    ('분류모델·AI 심사관 판단, 근거 문장', 'AI 심사관 판단, 근거 문장'),
    ("add('분류모델',scored?'규제확률 '+prob:'사용 안 함',", "if(scored)add('분류모델','규제확률 '+prob,"),
    ("['분류모델','적용하지 않음 (AI 심사관만으로 판단)']", "['판단기준서 적용','AI 심사관이 규제 여부 판단']"),
    ("['분류모델','적용하지 않음']", "['판단기준서 적용','규제 여부 확인']"),
    ("['분류모델 미적용','AI 심사관의 답 사용']", "['규제 여부는','AI 심사관의 판단 사용']"),
    # The 판단 과정 fold (steps + decision tree) explains how the classifier and the reviewer were combined.
    # Without the classifier there is nothing to explain there, so the fold and the in-line copy are dropped.
    ("(failed||!path?'':fold('path','판단 과정','단계별 설명과 나무 그림',path))+", ''),
    ('const provision=n.input_mode===\'regulation_only\', path=failed?\'\':pipelineHtml(r,n);', "const provision=n.input_mode==='regulation_only';"),
    ('if(!opts.noPath)html+=pipelineHtml(r,n);', ''),
    ('분류모델과 AI 심사관 검토 없이', 'AI 심사관 검토 없이'),
    # A key stored on the server (Vercel env) is not changed from the screen: no 토큰 변경 button for it.
    ("$('bizrouter-change').hidden=!value.key_configured;", "$('bizrouter-change').hidden=!value.key_configured||!!value.server_key;"),
    # Hand the whole file list to web-backend.js at the start of a batch so the next file's articles are queued
    # while the current file finishes (the screen itself still shows one file at a time).
    ('renderQueue();let completed=0,failed=0,partialSaved=0,stopError="";',
     'renderQueue();let completed=0,failed=0,partialSaved=0,stopError="";if(window.WebBackend)WebBackend.prefetch(entries.map(e=>e.file));'),
    # Percent by expected time (web-backend.js), no blue-mark note, and why an unchanged article skipped the AI.
    ('const percent=Math.min(100,Math.floor(done*100/total));',
     'const percent=progress.percent??Math.min(100,Math.floor(done*100/total));'),
    ('\'<p class="highlight-key"><span>파랑: 원본 한글 파일에서 파란색으로 표시된 구간</span>\'+(source.restored?\' · 줄표',
     '(source.restored||source.inherited?\'<p class="highlight-key">\':\'\')+(source.restored?\'줄표'),
    ("(source.inherited?' · 줄표는 원문 그대로 표시':''))+'</p>'+",
     "(source.inherited?'줄표는 원문 그대로 표시':''))+(source.restored||source.inherited?'</p>':'')+"),
    ('if(n.identical_text)return \'<div class="judgment-prose judgment-compact"><p>현행과',
     'if(n.identical_text)return \'<div class="judgment-prose judgment-compact"><p>\'+(n.identical_note?esc(n.identical_note)+\'</p>\':\'현행과'),
    ("AI 심사관 검토 없이 규제심사 비대상으로 정했습니다.</p>'+",
     "AI 심사관 검토 없이 규제심사 비대상으로 정했습니다.</p>')+"),
    ("if(n.identical_text)return {key:'non-target',title:'규제심사 비대상',detail:'현행과 개정안 동일 → 검토 생략'};",
     "if(n.identical_text)return {key:'non-target',title:'규제심사 비대상',detail:n.identical_note&&r.change_type==='editorial'?'실질 변경 없음 → 검토 생략':'현행과 개정안 동일 → 검토 생략'};"),
]

def edit(text, edits, name):
    for old, new in edits:
        count = text.count(old)
        if count != 1:
            sys.exit('%s: expected 1 match, found %d: %s' % (name, count, old[:60]))
        text = text.replace(old, new)
    return text

for name, edits in (('index.html', HTML_EDITS), ('app.js', JS_EDITS)):
    text = (source / name).read_text(encoding='utf-8')
    (public / name).write_text(edit(text, edits, name), encoding='utf-8', newline='')
for name in ('style.css', 'simple.css', 'favicon.svg'):
    shutil.copyfile(source / name, public / name)
print('copied the desktop screen from', source)
