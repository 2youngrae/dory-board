"""테스트 공용 도우미 — 저장소 루트 경로와 index.html의 DOM 트리.

`python3 tests/<스크립트>.py`로 어떤 위치에서 실행해도 저장소 루트를 찾도록
`Path(__file__).resolve().parent.parent`를 씁니다(환경 경로를 박아 두지 않음).
"""
import pathlib
from html.parser import HTMLParser

ROOT = pathlib.Path(__file__).resolve().parent.parent
TESTS = ROOT / 'tests'

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
        'param', 'source', 'track', 'wbr'}


class _Builder(HTMLParser):
    """index.html을 quickjs DOM 스텁(dom_shim.js)이 먹는 JSON 트리로 바꾼다."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {'tag': 'html', 'attrs': {}, 'children': []}
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = {'tag': tag, 'attrs': {k: (v if v is not None else '') for k, v in attrs}, 'children': []}
        self.stack[-1]['children'].append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        node = {'tag': tag, 'attrs': {k: (v if v is not None else '') for k, v in attrs}, 'children': []}
        self.stack[-1]['children'].append(node)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i]['tag'] == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        if data.strip():
            self.stack[-1]['children'].append({'text': data.strip()})


def dom_tree(html=None):
    """index.html(또는 넘긴 html)을 JSON 트리로. dom_shim.js가 __DOC__로 받는다."""
    b = _Builder()
    b.feed(html if html is not None else (ROOT / 'index.html').read_text())
    b.close()
    return b.root
