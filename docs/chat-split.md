# 채팅 분리 — 보드 전체 대신 바뀐 채팅만 주고받기

## 왜
지금은 채팅 1개가 오갈 때마다 상대 폰이 채팅 최대 550개가 든 보드 JSON 전체를 받는다.
읽음 표시도 보드에 들어 있어 읽을 때마다 한 번 더 받는다. 채팅이 활발해질수록 Supabase
무료 전송량(월 5GB)을 빠르게 쓴다. 채팅만 한 행씩 따로 두면 새 채팅 1개 = 수백 바이트.

할 일·데이트·기념일·공지는 드물게 바뀌고 작아서 보드 JSON에 그대로 둔다.

## 서버 (schema.sql 13절)
| 이름 | 하는 일 |
|---|---|
| `couple_chat` | 방마다 한 행: `head`(마지막 변경 번호), `chat_read`(읽음 시각) |
| `couple_notes` | 채팅 1건 = 1행, `seq` = 그 행이 마지막으로 바뀐 번호 |
| `dory_get_stamps(room)` | 5초 확인용: 보드 시각 + 채팅 head (약 100바이트) |
| `dory_get_notes(room, after, limit)` | after=0: 최근 limit건 + head / after>0: 그 뒤 바뀐 행만 |
| `dory_put_notes(room, notes)` | 채팅 올리기(100건까지). 합친 결과와 번호를 돌려줌 |
| `dory_mark_read(room, user, at)` | 읽음 시각(앞으로만). 바뀌면 head +1 |
| `dory_get_notes_before(room, before, limit)` | 위로 올려 예전 채팅(채팅 표 + 예전 보관함) |
| `dory_import_board_notes(room)` | 보드 JSON의 채팅·읽음을 채팅 표로(여러 번 불러도 안전) |

- 번호는 `couple_chat` 행을 잠근 채 매겨서 커밋 순서와 같다 → "after 이후" 받기에서 빠지는 행이 없다.
- 합치기 규칙은 `core.js mergeBoards`와 같다(늦은 updatedAt → 같으면 삭제 우선 → 반응은 사용자별 t).
  시각·삭제 여부까지 같으면 서버가 정하고, 앱은 서버가 돌려준 판을 그대로 쓴다(되풀이 저장 방지).
- 사진 data URL이 든 채팅, 16KB가 넘는 채팅은 받지 않는다.
- `cleanup-photos`(v1.8.79)는 `couple_notes`의 사진도 "쓰는 사진"으로 센다.
  **채팅을 보드에서 빼기(5단계) 전에 반드시 배포되어 있어야 한다.**

## 단계 (v1.8.79에서 2~5단계를 한 번에)
1. **서버 SQL + 사진 정리 함수** — schema.sql 13절, cleanup-photos v1.8.79.
2. **앱 받기/올리기** — 5초 확인은 `dory_get_stamps` 하나. 채팅 번호가 바뀌면 `dory_get_notes(after)`만.
   바뀐 채팅은 `dory_put_notes`(chat.known[id] = 서버에 있는 판의 updatedAt과 다르면 올림).
   처음 켜질 때 방에 채팅 표가 없으면 `dory_import_board_notes`. 올린 뒤 실시간 `chat` 신호로 상대가 바로 받는다.
3. **읽음 표시** — `dory_mark_read`. 받은 쪽은 `chat_read`를 합친다.
4. **예전 채팅** — 위로 올리면 `dory_get_notes_before`(채팅 표 + 예전 보관함).
5. **보드에서 채팅 빼기** — 두 사람의 `board.versions`가 모두 v1.8.79 이상이고 채팅 표가 켜져 있으면 자동.
   그 전까지는 보드에도 채팅을 쓴다(예전 앱 호환). 갈라진 뒤:
   - 보드 JSON에는 `notes: []`, `chatRead: {}`로 올리고, 보드 비교에서도 채팅을 뺀다.
   - 예전 앱이 보드에 채팅을 다시 넣으면 받아서 채팅 표로 옮기고 보드에서 다시 뺀다.
   - 폰에는 최근 500개만 두고(채팅 탭을 안 볼 때) 나머지는 위로 올려 불러온다.
   - 서버 보관(dory_archive_notes)은 부르지 않는다.

서버에 13절이 없으면 앱은 예전 방식 그대로 돌고 10분마다 다시 확인한다.

## 되돌리기
앱을 v1.8.78로 되돌렸는데 이미 갈라진 뒤라면, SQL Editor에서
`select * from public.dory_restore_board_notes('방코드');` 로 최근 채팅 500개와 읽음 시각을 보드에 다시 넣는다(관리자 전용).

## 점검
- `tests/test_sql_notes.py` — 로컬 PostgreSQL에서 서버 함수 39개 점검.
- `tests/e2e/chat_e2e.js` — 진짜 PostgreSQL + 브라우저 두 개: 섞인 상태(새 앱 + v1.8.78) → 둘 다 새 앱 → 갈라짐,
  채팅·반응·삭제·읽음이 보드 없이 오가는지, 예전 앱이 다시 넣은 채팅 처리, 되돌리기(30개).
- `tests/e2e/chat_e2e_trim.js` — 채팅 560개: 폰에서 500개로 덜기, 위로 올려 불러오기(8개).
- `tests/e2e/chat_e2e_nosql.js` — 13절 없이: 예전 방식 유지(4개).

## 전송량 (대략, 압축 전)
| | 지금 | 분리 후 |
|---|---|---|
| 채팅 1개 받기 | 보드 전체(최대 약 100KB+) | 약 0.3KB |
| 읽음 표시 1번 | 보드 전체 | 약 0.1KB |
| 새 폰 처음 켜기 | 보드 전체 | 최근 300건(약 50KB) 한 번 |
