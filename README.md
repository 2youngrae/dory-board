# 🦔 도리 보드 (couple-board)

모고도리 & 도리가 안드로이드·아이폰에서 함께 쓰는 **모바일 우선 PWA** 미니 보드입니다.
홈 화면 아이콘은 살구색 배경의 **3D 클레이 고슴도치**입니다.
장보기, 주말·데이트 계획, 기념일 D-DAY, 한줄 쪽지를 한 화면에서 주고받습니다.
장보기·주말·데이트·쪽지에는 **사진 1장**을 붙일 수 있고, 고른 사진은 브라우저가 알아서
최대 800px·JPEG(또는 WebP)로 줄여 담습니다(보통 40~90KB). 목록의 작은 사진을 누르면 크게 보입니다.
아이폰·갤럭시 기본 형식인 **HEIC/HEIF 사진**도 그대로 고를 수 있습니다(브라우저가 못 읽으면
필요할 때만 `vendor/heic2any.min.js`를 받아 JPEG로 바꾼 뒤 저장).

- 설치 없이 브라우저로 열고, **홈 화면에 추가**하면 일반 앱처럼 쓸 수 있어요.
- **보던 탭이 기억됩니다.** 새로고침하거나 홈 화면 앱을 다시 켜도 마지막으로 보던 탭(장보기·주말·기념일·쪽지)이 그대로 열립니다.
- 인터넷이 없어도 열리고 저장됩니다(로컬 저장 → 나중에 자동 재전송).
- 두 분 폰을 실시간으로 맞추고 싶으면 **Supabase 무료 프로젝트**를 5분 만에 연결하면 됩니다.

## 파일 구성

| 파일 | 설명 |
|---|---|
| `index.html` | 화면 전체(하단 탭바·설정 시트·한국어 UI) |
| `styles.css` | 모바일 우선 디자인, iOS/Android 안전 영역·다크 모드 |
| `core.js` | D-DAY 계산, 데이터 정규화, 항목 단위 병합, 공유 링크 인코딩 (DOM 없음) |
| `app.js` | 화면 렌더링, 이벤트, 저장(localStorage), Supabase REST 동기화(5초 폴링) |
| `manifest.json` | PWA 설치 정보(standalone, 테마색, 아이콘) |
| `sw.js` | 오프라인 캐시 Service Worker + 푸시 알림 표시/클릭 처리 |
| `icon-192.png` / `icon-512.png` / `icon-maskable-512.png` / `apple-touch-icon.png` / `favicon-32.png` / `logo-72.png` | 앱 아이콘(고슴도치) — 전체 화면용·마스커블·iOS·파비콘·헤더 로고 |
| `schema.sql` | Supabase에 그대로 붙여넣는 테이블·RLS 정책 |
| `supabase/functions/notify-room/index.ts` | 새 항목을 같은 방의 다른 기기로 Web Push 전송하는 Edge Function(참고용 원본) |
| `README.md` | 이 문서 |

빌드 과정은 없습니다. 파일을 그대로 웹에 올리면 끝입니다.

## 1) 폰에 설치하기 (3분)

PWA는 `https://` 주소에서 열어야 설치·오프라인이 완전히 동작합니다.
아래 2)처럼 GitHub Pages에 올린 뒤 주소를 열어 주세요.

- **아이폰(사파리)**: 공유 버튼 → **홈 화면에 추가**
- **안드로이드(크롬)**: 오른쪽 위 ⋮ → **앱 설치** 또는 **홈 화면에 추가**
  (앱 안 ⚙️ 설정 → 앱 설치에 버튼이 있으면 그걸 눌러도 됩니다)

두 분 폰 각각에서 한 번씩 추가해 주세요.

## 2) GitHub Pages에 올리기 (3분)

**방법 A — 웹에서 바로 (터미널 필요 없음)**

1. github.com 에서 새 저장소를 만든다 (예: `couple-board`, Public).
2. **Add file → Upload files** 로 이 폴더의 파일 전부를 올리고 Commit.
3. 저장소 → **Settings → Pages** → Source: `Deploy from a branch`, Branch: `main` / `/ (root)` → Save.
4. 1~2분 뒤 `https://아이디.github.io/couple-board/` 주소가 열립니다. 이 주소를 두 분 폰에 저장하세요.

**방법 B — 터미널**

```bash
cd couple-board
git init && git add . && git commit -m "도리 보드"
git branch -M main
git remote add origin https://github.com/<아이디>/couple-board.git
git push -u origin main
# GitHub → Settings → Pages 에서 main / root 선택
```

**다른 정적 호스팅도 됩니다**: Netlify Drop(netlify.com/drop)에 폴더를 끌어다 놓으면 30초 만에 https 주소가 생깁니다. Cloudflare Pages, Vercel도 동일.

> 참고: `file://`로 열면 화면과 저장은 되지만 Service Worker(오프라인 캐시)와 설치는 동작하지 않습니다.

## 3) Supabase 실시간 동기화 (5분)

로컬 모드만으로도 모든 기능이 100% 동작합니다. 두 분 폰이 서로 맞춰지게 하려면 아래 순서대로 하세요.

1. **프로젝트 만들기** — [supabase.com](https://supabase.com) 로그인 → **New project** → 이름·비밀번호·지역(Northeast Asia – Seoul) 선택 → 생성(1~2분).
2. **표 만들기** — 왼쪽 **SQL Editor → New query** → 이 폴더의 `schema.sql` 내용을 통째로 붙여넣고 **Run**.
   "Success. No rows returned" 또는 결과 표가 나오면 성공입니다.
3. **키 복사** — **Project Settings → API** 에서
   - `Project URL` (예: `https://abcdefgh.supabase.co`)
   - `anon` `public` 키 (긴 `eyJ...` 문자열)
4. **앱에 넣기** — 각 폰에서 도리 보드 → ⚙️ **설정 → 실시간 동기화** 에 URL·Anon Key·**방 코드**를 넣고 **저장하고 동기화**.
   - 방 코드는 두 분이 같은 값이면 됩니다. 기본값 `mogo-dori`.
   - 보안을 위해 뒤에 임의 문자를 붙이는 걸 권합니다: `mogo-dori-7f3k9q`
5. 상단 배지가 **로컬 모드 → 실시간 동기화** 로 바뀌면 완료. 한쪽에서 장보기를 추가하고 5초쯤 기다리면 다른 폰에 나타납니다.

### 어떻게 맞춰지나요?

- 앱이 **5초마다** Supabase의 `couple_board` 표에서 방 코드 행을 읽습니다(화면이 꺼져 있으면 쉼, 다시 켜면 즉시).
- 항목마다 `updatedAt`(수정 시각)이 있어서 **항목 단위로 최신 것을 남기고 합칩니다.** 두 사람이 동시에 다른 항목을 추가해도 서로 지우지 않습니다.
- 삭제는 즉시 지우지 않고 30일 동안 `deleted` 표시(무덤)로 남겨, 다른 폰에서 되살아나지 않게 합니다. 30일 뒤 자동 정리됩니다.
- 오프라인이었다가 연결되면 자동으로 한 번 맞춥니다. 실패해도 로컬 데이터는 그대로입니다.

## 4) 푸시 알림 켜기 (선택 · 10분)

상대가 장보기·계획·기념일·쪽지를 새로 추가하면 **폰 알림**으로 바로 오게 할 수 있습니다.
알림은 **이미 준비·배포되어 있고**, 아래처럼 각 기기에서 한 번만 켜면 됩니다.

1. 두 폰 모두 ⚙️ **설정 → 실시간 동기화**가 켜져 있고 **방 코드가 같은지** 확인합니다(알림은 같은 방 기준).
2. ⚙️ **설정 → 🔔 푸시 알림 → 이 기기에서 푸시 알림 받기** → 브라우저가 물으면 **허용**.
3. 상태가 **알림 켜짐**이 되면 끝. 쓰는 기기마다 한 번씩 해 주세요.

- **아이폰·아이패드**: iOS 16.4 이상에서 **홈 화면에 추가한 앱**으로 열었을 때만 알림을 켤 수 있습니다. 사파리 주소창으로 연 상태에서는 안내 문구만 나옵니다.
- **안드로이드(크롬)**: 주소창으로 열어도 됩니다.
- 알림은 **새로 추가된 항목만** 보냅니다. 기존 항목 병합·체크·동기화에는 울리지 않습니다.
- 끄고 싶으면 같은 화면의 **이 기기 알림 끄기**를 누르세요(구독 정보가 서버에서 지워집니다).

### 직접 운영할 때 (개발자용)

이미 Supabase 프로젝트와 Edge Function `notify-room`이 배포되어 있습니다(방 코드와 Anon 키는 각 폰 설정에만 있음). 다른 프로젝트에 다시 만들려면:

1. VAPID 키 쌍을 만든다(P-256). 공개 키(65바이트, base64url)는 `app.js`의 `VAPID_PUBLIC_KEY`에 넣는다.
2. Supabase → **Edge Functions → Secrets** 에 `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`(예: `mailto:me@example.com`)를 넣는다.
3. `supabase/functions/notify-room/index.ts` 를 **Edge Functions**에 `notify-room` 이름으로 배포한다.
4. `schema.sql` 을 다시 실행해 `push_subscriptions` 표를 만든다.

> ⚠️ **VAPID 개인 키는 절대 이 저장소(공개)에 올리지 마세요.** 개인 키는 Supabase 시크릿에만 둡니다.
> 저장소에는 공개 키만 들어 있습니다.

## 5) 데이터 백업·이전

⚙️ 설정 → 데이터

- **JSON 내보내기**: `도리보드-YYYY-MM-DD.json` 파일로 저장(카톡·드라이브 보관용).
- **JSON 가져오기**: 파일을 고르면 기존 항목을 지우지 않고 **합칩니다**.
- **공유 링크 복사 / 카톡으로 공유**: 보드 전체가 링크 하나에 담깁니다. 받은 사람이 링크를 열면 "합칠까요?"라고 물어봅니다.
- **샘플 넣기**: 사용법을 익힐 때만. 전부 지우고 쓰셔도 됩니다.
- **전체 비우기**: 두 번 확인 후 모두 삭제(동기화 중이면 상대 폰에서도 지워집니다).

## 6) 문제 해결

| 증상 | 원인 / 해결 |
|---|---|
| `Anon 키가 올바르지 않아요 (401)` | Project Settings → API의 **anon public** 키를 다시 복사(service_role 키 아님) |
| `couple_board 테이블이 없어요` | SQL Editor에서 `schema.sql`을 실행 |
| `RLS 정책이 막고 있어요` | `schema.sql`의 3) RLS 부분을 다시 실행 |
| 계속 `로컬 모드` | URL이 `https://….supabase.co` 형식인지, 방 코드가 두 폰에서 같은지 확인 |
| 아이폰에서 알림이 안 와요 | iOS 16.4 이상 + **홈 화면에 추가한 앱**에서만 푸시가 됩니다. 사파리 탭에서는 안 됩니다 |
| `push_subscriptions 표가 없어요` | SQL Editor에서 `schema.sql`을 다시 실행(7번 구독 표) |
| 알림 상태가 `차단됨` | 브라우저 주소창 옆 자물쇠 → 알림 → 허용으로 바꾸고 다시 켜기 |
| 홈 화면 추가 버튼이 없어요 | iOS는 사파리 공유 메뉴에서만 됩니다. 안드로이드는 Chrome 메뉴를 쓰세요 |
| 사진을 넣지 못했어요 | 사진 파일(jpg·png·webp·heic·heif)만 됩니다. 아주 큰 사진은 800px로 줄이며, 줄여도 400KB를 넘으면 저장되지 않습니다 |
| HEIC 사진을 바꾸지 못했어요 | 그 폰 브라우저가 HEIC를 못 읽고 변환 파일(`vendor/heic2any.min.js`)도 못 받은 경우입니다. 인터넷을 확인하거나, 폰 설정에서 사진을 JPG로 저장해 다시 시도하세요 |
| 예전 화면이 보여요 | 새로고침 한 번, 또는 앱을 완전히 닫았다 열기(Service Worker 갱신) |

## 7) 보안 참고

- `anon` 키는 **공개 키**입니다. 위 정책은 `couple_board` 표 하나만 열어 두지만, **URL + anon 키 + 방 코드**를 아는 사람은 그 보드를 읽고 쓸 수 있습니다. 방 코드를 추측하기 어렵게 만드세요.
- 카드번호·비밀번호·주민번호 같은 민감 정보는 적지 마세요.
- 더 엄격하게 하려면 Supabase Auth 로그인을 붙이고 RLS를 `auth.uid()` 기준으로 바꾸면 됩니다(현재 앱은 anon 키 방식).

## 8) 이름·아이콘 (v1.5)

- 앱 표시 이름은 **도리 보드**입니다: `index.html`(title·헤더·apple-mobile-web-app-title), `manifest.json`(name·short_name), `sw.js`(알림 기본 제목).
- 아이콘은 `downloads`의 3D 클레이 고슴도치 원본에서 만들었습니다. 원본의 검은 둥근 모서리를 안쪽 살구색 배경으로 채워 꽉 찬 정사각형으로 만든 뒤, 고슴도치가 프레임에 꽉 차도록 중앙을 크롭(1254px 중 900px)해 축소했습니다.
  `icon-maskable-512.png`만 안드로이드 원형 마스크에 잘리지 않도록 더 넓게(1150px) 크롭했습니다.
- 홈 화면에 이미 추가한 앱은 **이름·아이콘이 바로 바뀌지 않을 수 있습니다.** 그때는 홈 화면에서 앱을 지우고 주소를 다시 열어 **홈 화면에 추가**하면 새 아이콘으로 등록됩니다(안드로이드는 앱을 한 번 완전히 닫았다 열면 대부분 갱신).

## 9) 개발 메모

- 외부 라이브러리·CDN·빌드 도구를 쓰지 않습니다(오프라인·속도·수명). 예외는 HEIC 변환기 `vendor/heic2any.min.js`(MIT, 약 1.4MB) 하나이며, HEIC 사진을 고를 때만 동적으로 받아 씁니다.
- 날짜 계산은 UTC 자정 기준으로 일수를 세어 서머타임·시간대 영향을 받지 않습니다. 2월 29일 기념일은 평년에 3월 1일로 계산합니다.
- 주요 함수: `computeDday(date, yearly, today)`, `mergeBoards(local, remote)`, `encodeShare/decodeShare`, `normalizeBoard`, `resolveInitialTab({hash, search, saved})`.
- 보던 탭 기억: 탭을 바꿀 때 `localStorage`의 `couple-board:tab:v1`에 저장하고 주소를 `#tab=notes`처럼 `history.replaceState`로 맞춥니다(뒤로가기 기록은 늘지 않음). 시작할 때는 주소의 `#tab=`/`?tab=` → 저장된 탭 → 기본(장보기) 순서로 고릅니다. `#d=…` 공유 링크는 탭 지시로 보지 않습니다.
- 검증: quickjs(Python 바인딩)로 `core.js` 단위 테스트 + DOM 스텁으로 화면 조작 테스트를 돌렸습니다.

버전 1.5 · 만든 날 2026-11-27 · 푸시 알림 2026-11-28 · 사진 1장 첨부 2026-11-28 · HEIC/HEIF 사진 지원 2026-11-28 · 보던 탭 기억 2026-11-28 · 이름·고슴도치 아이콘 2026-11-28
