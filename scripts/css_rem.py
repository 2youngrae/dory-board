#!/usr/bin/env python3
"""styles.css의 px 크기를 rem으로 바꾼다(v1.9.41 글자 크기 조절).

html의 글자 크기가 16px × --fs(설정 '글자 크기')이므로, rem으로 적은 글자·여백·버튼·카드 크기가
모두 같은 비율로 커지고 작아진다. 보통(100%)에서는 1rem = 16px이라 화면이 예전과 똑같다.

규칙
  · 선언 안의 값만 바꾼다(선택자·@media 조건은 그대로 px).
  · 절댓값 3px 이상만 바꾼다. 1~2px(테두리·얇은 그림자·작은 어긋남)은 머리카락 선이 흐려지지 않게 그대로 둔다.
  · N px → (N/16)rem. 16의 약수라 소수가 끝나는 값이라 정확하다(예: 13.5px → 0.84375rem).
  · 주석·따옴표 안은 그대로. html 글자 크기 기준(var(--fs)가 든 선언)도 그대로.

  python3 scripts/css_rem.py            # styles.css를 바꾼다(이미 rem이면 그대로)
  python3 scripts/css_rem.py --check    # 바꿀 px가 남아 있으면 줄 번호를 보여 주고 1로 끝난다
새 CSS를 쓸 때도 3px 이상 크기는 rem으로 적는다(이 스크립트를 한 번 돌리면 된다).
"""
import re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PX_RE = re.compile(r'(?<![\w.#-])(-?)(\d+(?:\.\d+)?|\.\d+)px\b')
MIN_PX = 3


def fmt(n):
    s = ('%.6f' % n).rstrip('0').rstrip('.')
    if s.startswith('0.'):
        s = s[1:]
    elif s.startswith('-0.'):
        s = '-' + s[2:]
    return s or '0'


def conv_decl(text):
    if 'var(--fs' in text:  # html 글자 크기 기준(16px × --fs)은 px 그대로
        return text
    def rep(m):
        v = float(m.group(2))
        if v < MIN_PX:
            return m.group(0)
        return m.group(1) + fmt(v / 16) + 'rem'
    return PX_RE.sub(rep, text)


def split_chunks(css):
    """(글, 종류) 조각들. 종류: 'keep'(주석·따옴표·선택자) | 'decl'(선언)"""
    out, buf, i, n = [], [], 0, len(css)

    def flush(kind):
        if buf:
            out.append((''.join(buf), kind))
            buf.clear()
    while i < n:
        c = css[i]
        if css.startswith('/*', i):
            j = css.find('*/', i + 2)
            j = n if j < 0 else j + 2
            # 주석 앞까지는 아직 끝을 모른다 — 일단 선언 후보로 두고 주석은 따로
            out.append((''.join(buf), 'pending')); buf.clear()
            out.append((css[i:j], 'keep'))
            i = j
            continue
        if c in '"\'':
            j = i + 1
            while j < n and css[j] != c:
                j += 2 if css[j] == '\\' else 1
            out.append((''.join(buf), 'pending')); buf.clear()
            out.append((css[i:j + 1], 'keep'))
            i = j + 1
            continue
        buf.append(c)
        if c == '{':
            out.append((''.join(buf), 'pending-sel')); buf.clear()
        elif c in ';}':
            out.append((''.join(buf), 'pending-decl')); buf.clear()
        i += 1
    out.append((''.join(buf), 'pending-sel'))
    # 'pending' 조각은 뒤에서 처음 만나는 끝맺음(선택자 { 또는 선언 ; })을 따른다
    res, kind_after = [], 'pending-sel'
    for text, kind in reversed(out):
        if kind in ('pending-sel', 'pending-decl'):
            kind_after = kind
            res.append((text, 'keep' if kind == 'pending-sel' else 'decl'))
        elif kind == 'pending':
            res.append((text, 'keep' if kind_after == 'pending-sel' else 'decl'))
        else:
            res.append((text, kind))
    res.reverse()
    return res


def convert(css):
    return ''.join(conv_decl(t) if k == 'decl' else t for t, k in split_chunks(css))


def leftovers(css):
    bad, line = [], 1
    for t, k in split_chunks(css):
        if k == 'decl' and 'var(--fs' not in t:
            for m in PX_RE.finditer(t):
                if float(m.group(2)) >= MIN_PX:
                    bad.append(line + t[:m.start()].count('\n'))
        line += t.count('\n')
    return bad


if __name__ == '__main__':
    p = ROOT / 'styles.css'
    css = p.read_text()
    if '--check' in sys.argv:
        bad = leftovers(css)
        print('rem 아닌 px 크기: ' + (', '.join(map(str, bad[:40])) if bad else '없음'))
        sys.exit(1 if bad else 0)
    new = convert(css)
    if new != css:
        p.write_text(new)
    print('styles.css: px → rem %d곳' % (len(PX_RE.findall(css)) - len(PX_RE.findall(new))))
