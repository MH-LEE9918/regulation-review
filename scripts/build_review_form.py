"""Makes public/review-form.hwpx, the empty 조문별 검토 form used when the input was not a review form itself
(직접 입력, 엑셀, 검토 칸이 없는 HWPX). Layout and styles come from a filled-in example; none of its text is kept.

    python scripts/build_review_form.py "<사전검토 요청서>.hwpx"
"""
import re
import sys
import zipfile
from pathlib import Path

source = zipfile.ZipFile(sys.argv[1])
target = Path(__file__).resolve().parent.parent / 'public' / 'review-form.hwpx'
section = source.read('Contents/section1.xml').decode('utf-8')
section = re.sub(r'<hp:linesegarray>.*?</hp:linesegarray>', '', section, flags=re.S)  # 한글 lays the lines out again

first = section.index('</hp:p>', section.index('</hp:tbl>')) + len('</hp:p>')  # secPr + the 붙임 title box
table = section.index('<hp:tbl ', first)
rows = re.findall(r'<hp:tr>.*?</hp:tr>', section[table:], flags=re.S)
header, body = rows[0], next(r for r in rows if '<hp:t>제2조(정의)' in r)
para = re.search(r'<hp:p [^>]*>(?=<hp:run charPrIDRef="(\d+)"><hp:tbl )', section[first:])
opening = re.match(r'<hp:tbl .*?(?=<hp:tr>)', section[table:], flags=re.S).group(0)

n = -1
def empty(match):
    global n
    n += 1
    return match.group(1) + '{{%d}}' % n + '</hp:subList>'
body = re.sub(r'(<hp:subList [^>]*>).*?</hp:subList>', empty, body, flags=re.S)
body = re.sub(r'rowAddr="\d+"', 'rowAddr="{{row}}"', body)
body = re.sub(r'(<hp:tc [^>]*borderFillIDRef=)"\d+"', r'\1' + re.search(r'<hp:tc [^>]*borderFillIDRef=("\d+")', header).group(1), body)  # lines on all four sides
opening = re.sub(r'rowCnt="\d+"', 'rowCnt="{{rows}}"', opening)
char = para.group(1)
law = para.group(0) + '<hp:run charPrIDRef="43"><hp:t>{{law}}</hp:t></hp:run></hp:p>'
section = (section[:first] + law + para.group(0) + '<hp:run charPrIDRef="%s">' % char
           + opening + header + body + '</hp:tbl></hp:run></hp:p></hs:sec>')

hpf = source.read('Contents/content.hpf').decode('utf-8')
hpf = re.sub(r'<opf:meta [^>]*?(?:/>|>[^<]*</opf:meta>)', '', hpf)  # author, dates
hpf = hpf.replace('<opf:item id="section1" href="Contents/section1.xml" media-type="application/xml"/>', '')
hpf = hpf.replace('<opf:itemref idref="section1" linear="yes"/>', '')
head = re.sub(r'secCnt="\d+"', 'secCnt="1"', source.read('Contents/header.xml').decode('utf-8'))
rdf = re.sub(r'<rdf:Description rdf:about="Contents/section1\.xml">.*?</rdf:Description>', '', source.read('META-INF/container.rdf').decode('utf-8'), flags=re.S)
rdf = re.sub(r'<rdf:Description rdf:about=""><[^>]*rdf:resource="Contents/section1\.xml"/></rdf:Description>', '', rdf)

with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as out:
    def add(name, data, method=zipfile.ZIP_DEFLATED):
        info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        info.compress_type = method
        out.writestr(info, data)
    add('mimetype', source.read('mimetype'), zipfile.ZIP_STORED)
    add('version.xml', source.read('version.xml'))
    add('Contents/header.xml', head)
    add('Contents/section0.xml', section)
    add('Preview/PrvText.txt', '조문별 규제심사 대상여부 검토')
    add('settings.xml', re.sub(r'<ha:CaretPosition [^>]*/>', '<ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/>', source.read('settings.xml').decode('utf-8')))
    for name in ('META-INF/container.xml', 'META-INF/manifest.xml'):
        add(name, source.read(name))
    add('META-INF/container.rdf', rdf)
    add('Contents/content.hpf', hpf)
print(target, target.stat().st_size, 'bytes')
