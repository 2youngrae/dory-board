# 도리 보드 — AI 작업 규칙

이 저장소에서 작업하는 AI(Claude 포함)는 아래 규칙을 따릅니다. 사용자와 대화는 한국어로 합니다.

## 꼭 지킬 것
1. **먼저 `CODEMAP.md`를 읽고**, 필요한 구역만 줄 번호로 읽어서 작업합니다. `app.js`(약 1만 줄)를 통째로 읽지 않습니다.
2. **변경 이력은 `CHANGELOG.md` 끝에** `## 10-NN) 제목 (vX.Y.Z)` 절로 덧붙입니다. README에는 이력을 쓰지 않습니다.
3. **작업이 끝나면 `python3 scripts/codemap.py`를 실행**해 `CODEMAP.md`의 줄 번호를 맞춥니다.
4. **CSS 크기는 rem으로 적습니다**(글자 크기 조절, v1.9.41). 3px 이상은 `N/16rem`. px로 썼다면 `python3 scripts/css_rem.py`를 한 번 돌리면 바뀝니다(`--check`로 확인).

## 작업 전에
- **GitHub `main`의 최신 상태부터 확인**합니다(`git fetch origin main` 후 비교). 이 저장소는 여러 AI가 번갈아 고치므로, 오래된 버전 위에서 작업하면 다른 사람의 수정을 되돌리게 됩니다.

## 버전을 올릴 때 (앱 코드를 바꾼 경우)
- `app.js`의 `APP_VERSION`, `sw.js`의 `VERSION`과 캐시 번호(`?v=`), `index.html`의 `?v=`와 버전 표시(`appVersionNote`·`myVersionValue`)를 함께 올립니다.
- 서버 함수만 바꾼 경우에는 그 함수의 `FN_VERSION`만 올립니다.

## 서버(Supabase) 쪽
- 프로젝트 ref: `ddzjafiynieshpqrztbc`. SQL은 `schema.sql`의 번호 붙은 절 단위로 실행합니다.
- Edge Function은 `supabase/functions/<이름>/index.ts` 한 파일씩 배포합니다. `upload-photo`·`push-photo`는 `verify_jwt = false`, 나머지(`notify-room`·`send-due-reminders`·`cleanup-photos`·`link-preview`)는 `true`.
- 운영 서버를 바꾸는 작업(SQL 실행·함수 배포·예약 변경·데이터 삭제)은 사용자 확인을 받은 뒤에 합니다.
- Supabase 무료 플랜 전송량(월 5GB)을 아낍니다. 보드 JSON에 사진(data URL)이 들어가지 않게 하고, 매분 도는 작업이 큰 데이터를 읽지 않게 합니다.

## 확인
- 전체 점검은 `bash scripts/run_tests.sh`(이름 일부를 주면 그 묶음만, 예: `bash scripts/run_tests.sh word`). 서버 SQL 점검은 `DORY_PG`가 있을 때만 돕니다.
- 바꾼 동작은 가능한 한 직접 돌려 봅니다(헤드리스 크로미움·로컬 PostgreSQL·가짜 서버 응답 등). 실제 폰·실제 서버에서 확인하지 못한 것은 그렇다고 말합니다.
