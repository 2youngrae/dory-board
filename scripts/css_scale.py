#!/usr/bin/env python3
"""styles.css의 글자 크기·모서리·움직임을 정해 둔 몇 가지로 맞춘다(v1.9.53).

  글자  16px 이하는 11 · 12 · 13 · 14 · 15 · 16px 여섯 가지. 17px부터(제목·큰 숫자)는 보지 않는다.
  모서리 --r-s 작은 조각 · --r-m 버튼·입력칸 · --r-l 카드 · --r-xl 창 · --r-full 알약(동그라미는 50%)
  움직임 --mo-tap 누름·색 · --mo 보통(톡 튀는) · --mo-open 창 열기·넘기기

  python3 scripts/css_scale.py            # 글자·모서리를 가까운 값으로 바꾼다(움직임은 뜻을 봐야 해서 손으로)
  python3 scripts/css_scale.py --check    # 벗어난 곳이 있으면 줄 번호를 보여 주고 1로 끝난다
일부러 다르게 둔 곳은 그 줄에 주석 "예외:"를 단다(반짝임·하트·흐르는 글자처럼 그 자체가 효과인 것, 말풍선 꼬리).
"""
import re, sys
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / 'styles.css'
NUM = r'(\d*\.?\d+)rem'
RADII = [(9, '--r-s'), (12, '--r-m'), (18, '--r-l'), (24, '--r-xl')]  # px 이하 → 이름, 더 크면 알약
KEEP_RADIUS = {'0', '50%', 'inherit', '50% 50% 50% 0'}


def font(m):
    px = float(m.group(2)) * 16
    if px >= 16 or px == 0:
        return m.group(0)
    px = max(11, int(px + 0.5))  # 0.5px짜리는 큰 쪽으로(읽기 쉽게)
    return m.group(1) + ('%.4f' % (px / 16)).rstrip('0').rstrip('.').lstrip('0') + 'rem'


def radius(m):
    def one(n):
        px = float(n.group(1)) * 16
        return 'var(%s)' % next((name for top, name in RADII if px <= top), '--r-full')
    return m.group(1) + re.sub(NUM, one, m.group(2).replace('var(--radius)', 'var(--r-l)'))


FONT = re.compile(r'(font-size:\s*)' + NUM)
RADIUS = re.compile(r'((?:border-radius|border-(?:top|bottom)-(?:left|right)-radius):\s*)([^;}]+)')
MOTION = re.compile(r'(?:^|[\s;{])(transition|animation)(?:-duration|-timing-function)?:\s*([^;}]+)')
TIME = re.compile(r'(?<![\w.])\d*\.?\d+m?s\b|cubic-bezier|var\(--spring')


def convert(line):
    return line if '예외:' in line else RADIUS.sub(radius, FONT.sub(font, line))


def check(lines):
    bad, comment = [], False
    for i, raw in enumerate(lines, 1):
        code = re.sub(r'/\*.*?\*/', '', raw)
        if comment:
            if '*/' not in code:
                continue
            code, comment = code.split('*/', 1)[1], False
        if '/*' in code:
            code, comment = code.split('/*', 1)[0], True
        if '예외:' in raw:
            continue
        if any(font(m) != m.group(0) for m in FONT.finditer(code)):
            bad.append((i, '글자', raw))
        for m in RADIUS.finditer(code):
            v = m.group(2).strip()
            if v not in KEEP_RADIUS and re.sub(r'var\(--r-(s|m|l|xl|full)\)|\b0\b|\s', '', v):
                bad.append((i, '모서리', raw))
        if any(TIME.search(m.group(2)) for m in MOTION.finditer(code)):
            bad.append((i, '움직임', raw))
    return bad


def main():
    lines = CSS.read_text(encoding='utf-8').split('\n')
    if '--check' not in sys.argv:
        out = [convert(l) for l in lines]
        CSS.write_text('\n'.join(out), encoding='utf-8')
        print('바꾼 줄 %d' % sum(a != b for a, b in zip(lines, out)))
        lines = out
    bad = check(lines)
    for i, what, raw in bad:
        print('styles.css:%d %s  %s' % (i, what, raw.strip()[:150]))
    print('정한 값에서 벗어난 곳: %s' % (len(bad) or '없음'))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
