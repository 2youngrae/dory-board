# 도리 보드 코드 지도 (CODEMAP)

> 이 파일은 `python3 scripts/codemap.py`로 자동 생성됩니다. 코드를 고친 뒤 다시 실행해 줄 번호를 맞춰 주세요.
> **AI에게 일을 시킬 때**: 먼저 이 파일을 읽고, 필요한 구역만 줄 번호로 읽게 하세요. `app.js`(약 1만 줄)를 통째로 읽지 않아도 됩니다.

## 자주 하는 작업 → 먼저 볼 곳

| 작업 | 파일 | 구역 | 주요 함수 |
|---|---|---|---|
| 사진 고르기·줄이기·HEIC 변환 | `app.js` | 사진 1장 첨부 / HEIC 내장 … 썸네일 | `preparePhoto`, `drawPhoto`, `encodeBestPhoto`, `prepareHeic`, `convertHeicFast` |
| 사진 업로드·썸네일·업로드 경고 | `app.js` | 고화질 사진 → Supabase Storage | `uploadPhoto`, `makeThumbData`, `thumbUrlOf`, `thumbImg`, `notePhotoUpload`, `renderSyncHealth` |
| 채팅 화면 그리기 | `app.js` | 쪽지 (카톡 대화창) / 채팅 말풍선 한 개 | `renderNotes`, `noteItemNode`, `appendNoteNode`, `paintNoteNode` |
| 채팅 보내기·사진 쪽지·미리보기 | `app.js` | 사진이 준비되기 전에 보낸 쪽지 / 사진 쪽지 미리보기 먼저 보내기 | `submitNote`, `startPendingSend`, `sendNotePreview`, `finishPendingSend`, `rtOnPeerNotePreview` |
| 오래된 쪽지 보관함·이전 대화 불러오기 | `app.js` | 오래된 쪽지 보관함 | `maybeArchiveNotes`, `loadOlderNotes`, `onChatScrollArchive` |
| 서버와 동기화(저장·병합·충돌) | `app.js` | Supabase 동기화 | `syncNow`, `runSync`, `fullSync`, `pushRemote`, `upsertBoard`, `retryAfterConflict` |
| 실시간(즉시 전달·접속 중·입력 중) | `app.js` | Supabase Realtime / 상대방 접속 중 표시 | `rtStart`, `rtBroadcast`, `rtOnBroadcast`, `rtOnPeerNote`, `rtQueuePush`, `rtOnVisible` |
| 푸시 알림(구독·보내기) | `app.js` | 푸시 알림(Web Push) / 탭별 알림 분기 | `enablePush`, `postNotifyRoom`, `notifyReaction` |
| 새 버전 자동 적용 | `app.js` | 새 버전 감지 · 안전한 새로 고침 | `checkForSwUpdate`, `maybeFollowPeerVersion`, `onSwControllerChange` |
| 설정 화면 | `app.js` | 설정 화면 / 상태 배지 | `showSettings`, `renderSyncStatus`, `renderSettingsVersions` |
| 보드 데이터 형식·병합 규칙 | `core.js` | (DOM 없음) | `normalizeBoard`, `normItem`, `mergeBoards`, `archiveBefore`, `safePhoto` |
| 서버 함수(사진 업로드·알림·예약 알림·정리) | `supabase/functions/*/index.ts` | 함수별 파일 하나 | `upload-photo`, `notify-room`, `send-due-reminders`, `cleanup-photos`, `push-photo` |
| DB 표·RPC 함수·예약 | `schema.sql` | 번호 붙은 절 | `dory_upsert_board_if`, `dory_archive_notes`, `dory_due_reminders` |
| 테스트 실행 | `tests/` | (1) core 로직 / (2) 앱 동작 / (3) 정적 점검 / (4) 스모크 | `test_core.py`, `test_app.py`, `check_static.py`, `smoke.py` |

## 파일 한눈에

| 파일 | 줄 수 | 하는 일 |
|---|---|---|
| `index.html` | 754 | 화면 뼈대(탭·설정·시트) |
| `styles.css` | 3139 | 디자인(모바일 우선·다크 모드) |
| `core.js` | 2794 | DOM 없는 순수 로직: 데이터 정규화·병합·D-DAY·공유 링크 |
| `app.js` | 14830 | 화면·이벤트·저장·동기화·실시간·푸시·사진 (아래 구역표) |
| `sw.js` | 308 | 서비스 워커: 오프라인 캐시·푸시 표시·알림 클릭 |
| `schema.sql` | 1810 | Supabase 표·RPC 함수·예약 예시 (아래 절 목록) |
| `supabase/functions/cleanup-photos/index.ts` | 263 | Edge Function · v1.8.79 |
| `supabase/functions/link-preview/index.ts` | 227 | Edge Function · v1.8.73 |
| `supabase/functions/notify-room/index.ts` | 403 | Edge Function · v1.8.58 |
| `supabase/functions/push-photo/index.ts` | 98 | Edge Function |
| `supabase/functions/send-due-reminders/index.ts` | 622 | Edge Function · v1.9.0 |
| `supabase/functions/upload-photo/index.ts` | 285 | Edge Function · v1.8.82 |
| `README.md` | 213 | 설치·설정 안내 |
| `CLAUDE.md` | 25 | AI 작업 규칙(Claude Code가 자동으로 읽음) |
| `CHANGELOG.md` | 1869 | 버전별 변경 이력(필요할 때만 검색) |

## 테스트 (tests/)

준비: `pip install quickjs pillow` (quickjs는 JS를, pillow는 아이콘 검사에 씁니다). 저장소 루트에서 한 줄씩 실행하고, **넷 다 exit code가 0이면 통과**입니다.

| 파일 | 무엇을 보나 |
|---|---|
| `tests/test_core.py` | core.js 순수 로직(D-Day·병합·사진 정책·반복·음력) |
| `tests/test_app.py` | app.js 동작(DOM 스텁 위에서 기능별로 눌러 봄) |
| `tests/check_static.py` | HTML·id·manifest·버전 표기·캐시·schema·서버 함수 일치 |
| `tests/smoke.py` | 앱을 한 번 띄워 핵심 흐름이 살아 있는지 |
| `tests/common.py`·`dom_shim.js`·`app_tests.js`·`heic_tests.js` | 위 스크립트가 함께 쓰는 도우미(저장소 루트 기준 상대 경로) |

## app.js 구역표

구역은 `/* ===== 제목 ===== */` 주석으로 나뉩니다. 제목으로 검색하거나 줄 범위로 읽으세요.
1~104줄은 상수·상태 변수(버전 `APP_VERSION`, 저장 키 `LS_*`, 사진 설정 `PHOTO_*` 등)입니다.

| 줄 | 구역 | 함수 |
|---|---|---|
| 105–201 | 저장 | `readLS`, `writeLS`, `loadAll`, `deviceUser`, `saveData`, `saveDataSoon`, `flushSaveData`, `warnOnceStorage`, `saveCfg` |
| 202–276 | 화면 테마 (v1.8.12) | `normTheme`, `themeMode`, `themeRoot`, `applyTheme`, `themeIsDark`, `paintThemeChrome`, `setTheme`, `renderThemeButtons` |
| 277–330 | 작은 도우미 | `$id`, `h`, `clear`, `pad`, `timeHM`, `relTime`, `visible`, `toast` |
| 331–353 | 화면 높이 맞추기 (v1.8.18) | `syncViewportHeight` |
| 354–469 | 확인 모달 (v1.8.8) | `hasFinalConsonant`, `josa`, `confirmParts`, `fillConfirm`, `openConfirm`, `closeConfirm`, `nextConfirm`, `showConfirm` |
| 470–544 | 예약 알림 표시 (v1.8) | `remindMs`, `fmtRemind`, `remindInputValue`, `remindFromInput`, `bindRemindDefault` |
| 545–600 | 반복 할 일 (v1.8.22) | `repeatDayValue`, `fillRepeatDaySelect`, `shopRepeatValue`, `renderShopRepeatDraft`, `resetShopRepeatDraft` |
| 601–937 | 사진 1장 첨부 | `readAsDataURL`, `webpEncodable`, `canvasLooksBlank`, `releaseCanvas`, `photoDecoded`, `drawPhoto`, `encodeBestPhoto`, `shrinkPhoto`, `isHeicFile`, `loadVendorScript`, `loadHeicLib`, `loadHeicFastLib`, `likelyNativeHeic`, `warmHeicFastLib` 외 7개 |
| 938–1036 | HEIC 내장 JPEG 썸네일 (v1.8.44 · v1.8.45) | `readSliceBuffer`, `readHeadBuffer`, `readTailBuffer`, `jpegRangeIn`, `jpegBlobUrl`, `extractEmbeddedJpeg` |
| 1037–1398 | HEIC 내장 HEVC 썸네일 (v1.8.47) | `heifU32`, `heifU16`, `heifUN`, `heifType`, `heifBoxes`, `heifFind`, `readHeifMeta`, `heifThumbInfo`, `heifBox`, `heifBytes`, `heifU32Bytes`, `buildThumbHeif`, `extractHeifThumb`, `bitmapToUrl` 외 4개 |
| 1399–1632 | 고화질 사진 → Supabase Storage (v1.8.24) | `photoUploadable`, `uploadPhoto`, `thumbMissingSet`, `markThumbMissing`, `thumbUrlOf`, `thumbImg`, `makeThumbData`, `photoHealth`, `notePhotoUpload`, `renderSyncHealth`, `utf8Bytes`, `photoUsageSaved`, `fmtBytes`, `photoUsageLine` 외 1개 |
| 1633–1772 | 보드 안 사진 → Storage로 옮기기 (v1.8.50) | `migrateKey`, `inlinePhotoJobs`, `replaceInlinePhoto`, `migrateInlinePhotos`, `refreshAnnDates`, `scheduleMigrate` |
| 1773–2061 | 오래된 쪽지 보관함 (v1.8.51) | `archiveViewNow`, `maybeArchiveNotes`, `loadOlderNotes`, `renderNotesKeepTop`, `resetArchiveView`, `archiveCanAutoLoad`, `onChatScrollArchive`, `archiveFillIfShort`, `rememberLocalView`, `localViewOf`, `viewSrc`, `remotePhoto`, `uploadPhotos`, `upgradePhotoInList` 외 3개 |
| 2062–2434 | 쪽지 사진 여러 장 (v1.8.13 · v1.8.33) | `isBlobUrl`, `noteSlotSources`, `noteSafeSources`, `noteSlotBusy`, `releaseSlotBlob`, `slotSettle`, `addNoteSlot`, `startSlotThumb`, `readyNoteSlot`, `stripShowSrc`, `stripPreload`, `stripImg`, `renderNotePhotoStrip`, `removeNoteSlot` 외 4개 |
| 2435–2495 | 사진 붙이기 메뉴 (v1.8.42) | `notePhotoMenuEl`, `nodeWithin`, `notePhotoMenuOpen`, `setNotePhotoMenu`, `closeNotePhotoMenu`, `notePhotosFull`, `notePhotosFullToast`, `toggleNotePhotoMenu`, `startNoteCamera`, `openCameraApp` |
| 2496–2774 | 화면 속 카메라 (v1.8.66) | `camSupported`, `noteCamOpen`, `camStopStream`, `camMessage`, `camStart`, `openNoteCam`, `camLiftChat`, `closeNoteCam`, `flipNoteCam`, `camGrabFrame`, `captureNoteCam`, `startNoteAlbum`, `takeNotePhotos`, `detachNoteSlots` 외 4개 |
| 2775–3054 | 사진 크게 보기 (라이트박스) | `backOpen`, `backClosed`, `onBackPop`, `openLightbox`, `showLightboxPhoto`, `applyLightboxZoom`, `lbPhotoSize`, `lbPanLimit`, `clampLightboxPan`, `setLightboxZoom`, `resetLightboxZoom`, `lightboxZoomed`, `lightboxTap`, `lbTouchPoint` 외 7개 |
| 3055–3318 | 카카오맵: 장소 검색 · 지도 보기 | `isOffline`, `loadKakaoSDK`, `placeFromSearch`, `setPlaceNote`, `placeUI`, `placeSlot`, `renderPlaceResults`, `renderPlaceChip`, `clearPlaceResults`, `clearSelectedPlace`, `selectPlace`, `searchPlaces`, `planPlaceItems` |
| 3319–4039 | 데이트 지도 — 전체 화면 시트 (v1.8.90) | `setMapStatus`, `clearMapStatus`, `planMapItems`, `renderMapHead`, `placeRouteLink`, `mapCardFor`, `renderMapCards`, `mapPinEl`, `drawPlanMarkers`, `selectMapMarker`, `onMapCardsScroll`, `locateOnMap`, `locSheetOpen`, `locViewOpen` 외 23개 |
| 4040–4241 | 렌더링 | `renderAll`, `motionOK`, `markToggled`, `wasJustToggled`, `listSnapshot`, `listAnimate`, `pulseClass`, `popBurst`, `itemCheckEl`, `boing`, `setPressed` |
| 4242–5023 | 상단 요약 배지 순환·흐르는 글자 (v1.8.36) | `sumChipId`, `sumTextEl`, `sumWidth`, `sumPlanOf`, `sumPrefersReducedMotion`, `sumSyncOn`, `sumClearTimer`, `sumAfter`, `sumSetPhase`, `sumCycleNeeded`, `sumCycleStop`, `sumStartCycle`, `sumAdvance`, `sumCycleSync` 외 33개 |
| 5024–5143 | 기념일 음력 → 양력 (v1.8.43) | `lunarPreviewText`, `setAnnPreview`, `paintAnnCalendar`, `setEditCalendar`, `annRow`, `renderAnn` |
| 5144–5188 | 쪽지 (카톡 대화창, v1.8.11) | `chatDayLabel`, `chatTime`, `chatDayKey`, `scrollChatToEnd`, `scrollChatToEndNextFrame` |
| 5189–5265 | 쪽지 반응·답장 (v1.8.19) | `notePreviewText`, `quotePreview`, `noteNode`, `scrollToNote`, `noteAnchorId`, `noteUrl` |
| 5266–5330 | 입력 중 키보드 공간 (v1.8.16) | `chatTypingOn`, `chatAtEnd`, `keyboardClosedWhileTyping`, `setChatTyping` |
| 5331–5451 | v1.8.96: 스크롤하면 탭바 숨기기 | `navHidden`, `setNavHidden`, `navShow`, `navRecheck`, `navFrozen`, `navScroll`, `navOnScrollEl`, `navWatchUnread`, `bindNavAutoHide`, `growNoteText`, `resetNoteText` |
| 5452–5461 | 채팅 말풍선 한 개 (v1.8.32) | `chatDayNode` |
| 5462–5568 | 쪽지 전송·읽음 상태 아이콘 (v1.8.40) | `svgNode`, `iconSvg`, `setIconLabel`, `statusTick`, `msgStatusNode`, `noteStatusState`, `noteStatusLabel`, `noteMetaNode` |
| 5569–5736 | 링크 열기·미리보기 카드 (v1.8.73) | `trimLink`, `linksOf`, `firstLinkOf`, `linkifyText`, `linkCache`, `linkCacheSave`, `linkEntry`, `safeHttpsUrl`, `linkCardFor`, `linkPreviewOn`, `queueLinkPreview`, `runLinkQueue`, `paintLinkNotes` |
| 5737–5899 | 새 메시지 ↓ (v1.8.73) | `showNewBelow`, `hideNewBelow`, `latestPeerNote`, `noteItemNode`, `renderNotes` |
| 5900–6046 | 말풍선 1개만 붙이기·고치기 (v1.8.32) | `replaceNode`, `paintNoteCount`, `lastDayKeyOf`, `isNewestNote`, `putBeforeTyping`, `appendNoteNode`, `popReactChip`, `msgEnter`, `paintNoteNode`, `paintNoteMeta`, `paintNoteReactions` |
| 6047–6269 | 사진이 준비되기 전에 보낸 쪽지 (v1.8.33) | `pendingSendOf`, `holdPhotoPlaceholders`, `photoPlaceholderOf`, `applyPhotoPlaceholder`, `peerPreviewOf`, `takePeerPreview`, `dropPeerPreview`, `prunePeerPreviews`, `clearPeerPreviews`, `rtOnPeerNotePreview`, `rtOnPeerPreviewDrop`, `transientNoteItems`, `transientNoteOf`, `pendingSendItem` 외 4개 |
| 6270–6480 | 사진 쪽지 미리보기 먼저 보내기 (v1.8.46) | `withTimeoutOr`, `makePreviewData`, `slotPreviewData`, `sendNotePreview`, `appendPendingSend`, `paintPendingSend`, `paintPendingSendOf`, `cancelPendingSends`, `finishPendingSend` |
| 6481–6515 | 쪽지 검색 (v1.8.24) | `noteSearchOpen`, `openNoteSearch`, `closeNoteSearch`, `setNoteQuery` |
| 6516–6655 | 사진 모아보기 (v1.8.24) | `galleryOpen`, `photoDateLabel`, `renderGallery`, `openGallery`, `closeGallery`, `renderNoteReactions` |
| 6656–6843 | 채팅 미니 수정창 (v1.8.31) | `noteEditOpen`, `noteEditTextEl`, `noteEditPreview`, `growNoteEditText`, `isMyNote`, `editNoteFromMenu`, `startNoteEdit`, `closeNoteEdit`, `saveNoteEdit`, `copyNoteFromMenu`, `noticeIsNote`, `noticeFromMenu`, `setNotice`, `clearNotice` 외 6개 |
| 6844–6910 | 고르개가 입력줄에 가리지 않게 (v1.8.21) | `reactPickerNode`, `ensureReactPickerVisible`, `afterPickerRender`, `toggleReactPicker` |
| 6911–7134 | 말풍선 꾹 누르기 (v1.8.20) · 좌우 스와이프 답장 (v1.8.30) | `blockContextMenu`, `swipeHintOf`, `paintSwipe`, `liveBubble`, `resetSwipe`, `bindBubbleLongPress`, `reactOwnerOf`, `insideLink`, `outsideReactPicker`, `setNoteReaction` |
| 7135–7173 | 쪽지 답장(인용) (v1.8.19) | `startReply`, `cancelReply`, `renderReplyBar` |
| 7174–7258 | 데이터 조작 | `findItem`, `commit`, `addNoteOptimistic`, `addItem`, `deleteItem` |
| 7259–7951 | 항목 수정 시트 (v1.7) | `val`, `editInput`, `oneLineText`, `isOneLine`, `onOneLineKeydown`, `onOneLineInput`, `bindOneLineFields`, `editPhotoField`, `bothAllowed`, `renderEditSeg`, `renderEditRemind`, `renderEditRepeat`, `editRepeatValue`, `editCard` 외 22개 |
| 7952–8224 | 상단 날짜·날씨 (v1.8.11) | `loadWeather`, `saveWeather`, `weatherFresh`, `renderDateWeather`, `renderWeatherPanel`, `toggleWeatherPanel`, `geoAvailable`, `queryValue`, `previewCoords`, `currentCoords`, `forecastUrl`, `fetchWeather`, `applyWeather`, `refreshWeather` 외 1개 |
| 8225–8259 | 상태 배지 | `setSyncState`, `renderSyncStatus` |
| 8260–8401 | v1.8.93: 설정 '상태 한눈에' | `loadPeerPush`, `peerPushHelp`, `statusRows`, `renderStatusCard`, `renderBackupAge` |
| 8402–8517 | 설정 화면 | `syncSettingsInputs`, `showSettings`, `closeSettings`, `adoptPeerVersions`, `peerVersionNow`, `renderSettingsVersions`, `stampMyVersion`, `setAccordion` |
| 8518–8855 | 관리자: 방 목록·보기·삭제 (v1.8.81) | `adminLoad`, `adminSave`, `adminMsg`, `renderAdmin`, `adminTap`, `adminFail`, `adminLogin`, `adminLock`, `adminLoadRooms`, `adminTakeAllowed`, `adminLoadAllowed`, `adminGuardOn`, `adminIsAllowed`, `renderAdminGuard` 외 8개 |
| 8856–9459 | Supabase 동기화 | `syncConfigured`, `sbBase`, `sbEndpoint`, `rpcURL`, `rpcCall`, `sbHeaders`, `roomCode`, `friendlyError`, `fetchJSON`, `pullRemote`, `pullRemoteStamp`, `stampKey`, `pushedStamp`, `rememberSynced` 외 30개 |
| 9460–9810 | 채팅 따로 주고받기 (v1.8.79) | `chatLoad`, `chatSave`, `chatReset`, `chatRoomCheck`, `chatWanted`, `chatOn`, `chatSplitActive`, `stripChat`, `boardForServer`, `localBoardChanged`, `chatStamps`, `runSyncChat`, `chatPullIfNeeded`, `chatPull` 외 7개 |
| 9811–9891 | 성능 측정 (v1.8.32) | `perfNow`, `perfLog`, `perfSendStart`, `perfFind`, `perfMark`, `perfRecvStart`, `perfRecvShown` |
| 9892–10245 | Supabase Realtime (브로드캐스트) — v1.8.23 | `rtQueuePush`, `rtFlushQueue`, `rtRestart`, `rtOnVisible`, `rotr32`, `sha256Hex`, `rtChannelName`, `rtTopic`, `rtUrl`, `rtAvailable`, `rtConnected`, `currentPollMs`, `rtSetState`, `rtSendMsg` 외 12개 |
| 10246–10887 | 상대방 접속 중 표시 — Phoenix Presence (v1.8.24) | `rtPresenceMetas`, `rtOnPresenceState`, `presenceRefOf`, `rtOnPresenceDiff`, `rtPeerOnline`, `rtPresenceVersion`, `rtPresenceChanged`, `renderPresence`, `rtPresenceClear`, `rtTrackPresence`, `rtUntrackPresence`, `rtBroadcast`, `rtSendSync`, `rtSendRead` 외 24개 |
| 10888–11275 | 푸시 알림(Web Push) | `urlBase64ToUint8Array`, `withTimeout`, `pushSupported`, `isIos`, `isSamsung`, `readPermission`, `askPermission`, `markPushBlocked`, `isStandalone`, `setPushUI`, `permissionWarn`, `ensureSW`, `loadPushState`, `pushError` 외 5개 |
| 11276–11483 | 탭별 알림 분기·알림 정리 (v1.8.20) | `documentIsVisible`, `replyActiveTab`, `onPushReceived`, `clearBoardNotifications`, `pushBrief`, `pushJoin`, `pushDateKey`, `pushMessageFor`, `pushMessageForReaction`, `postNotifyRoom`, `notifyOthers`, `notifyReaction` |
| 11484–11830 | 오늘의 질문 (v1.9.1) | `qaPartner`, `qaLoad`, `qaStore`, `qaCheckRoom`, `qaApply`, `qaSinceArg`, `qaServerMissing`, `qaFetch`, `qaQuestionFor`, `qaDayLabel`, `qaState`, `renderQaBar`, `qaOpen`, `qaClose` 외 7개 |
| 11831–12166 | 미니게임 (v1.9.4) | `gmLoad`, `gmStore`, `gmCheckRoom`, `gmPartner`, `gmScore`, `gmSet`, `gmApply`, `gmSinceArg`, `gmFetch`, `gmRecord`, `gmFlush`, `gmNotify`, `rtOnPeerGame`, `renderGameBtn` 외 9개 |
| 12167–12204 | 우리 둘 도트 캐릭터 (v1.9.6) | `coupleMountTop`, `coupleChatNode`, `coupleMountChat`, `coupleReact`, `coupleAnnCheck` |
| 12205–12370 | 오프라인 전송 대기열 (v1.8.24) | `outboxSave`, `outboxLoad`, `outboxHas`, `outboxCount`, `outboxAdd`, `outboxEntry`, `outboxMarkNotified`, `outboxDrop`, `outboxSchedule`, `outboxQueue`, `pushNoteNow`, `flushOutbox` |
| 12371–12460 | 가져오기 / 내보내기 | `download`, `exportJSON`, `importFromText`, `shareLink`, `copyText`, `handleShareLink` |
| 12461–12581 | 탭 전환 | `cleanSearch`, `setUrlTab`, `rememberTab`, `switchTab`, `bindAccordion`, `bindOptionToggle` |
| 12582–13576 | 이벤트 연결 | `bind` |
| 13577–13913 | 새 버전 감지 · 안전한 새로 고침 (v1.8.17 → v1.8.38) | `isPanelOpen`, `settingsFormDirty`, `isBusyForReload`, `reloadPage`, `hasPendingSwUpdate`, `clearUpdateTimer`, `clearUpdateTick`, `onUpdateModalTimer`, `scheduleUpdateModal`, `scheduleUpdateTick`, `applyPendingUpdate`, `maybeApplyPendingUpdate`, `showUpdateBanner`, `hideUpdateBanner` 외 11개 |
| 13914–14830 | 시작 | `init` |

## core.js 함수 (줄)

`pad2` 18, `num` 19, `str` 20, `clone` 27, `isLeap` 28, `newId` 30, `todayKey` 34, `parseDateKey` 39, `keyOf` 50, `addDaysKey` 52, `occurrenceKey` 60, `lunarInfoOf` 101, `lunarLeapMonth` 108, `lunarMonthDays` 113, `lunarYearDays` 122, `lunarToSolar` 136, `anniversaryOccurrence` 161, `nextAnniversaryOccurrence` 176, `annRemindDefault` 206, `normAnnRemind` 207, `annRemindOf` 219, `normAnnDates` 222, `annDates` 235, `annDatesStale` 252, `sameAnnDate` 261, `betterAnnDates` 264, `lunarLabel` 274, `lunarPreview` 283, `computeDday` 307, `ddaySortKey` 337, `sortAnniversaries` 344, `emptyBoard` 353, `normVersion` 364, `normVersions` 369, `versionScore` 379, `mergeVersions` 388, `normOwner` 399, `normRemindTo` 403, `parseLocalDateTime` 412, `normRemindAt` 426, `normUser` 442, `safeLink` 443, `isDataPhoto` 464, `isPhotoUrl` 469, `safePhoto` 475, `normPhoto` 485, `safePhotos` 496, `notePhotos` 507, `safeNote` 521, `normReactions` 546, `hasReactions` 566, `mergeReactions` 574, `normDoneBy` 591, `hasDoneBy` 603, `mergeDoneBy` 608, `bothDone` 621, `doneFor` 627, `bothProgress` 635, `toggleDoneBy` 646, `searchNotes` 662, `photoEntries` 681, `reactionOf` 707, `reactionSummary` 715, `nextReactions` 733, `normReplyTo` 749, `replySnapshot` 762, `coord` 777, `normPlace` 783, `placeLink` 802, `normNoteLoc` 813, `locMapLink` 823, `locRouteLink` 828, `locNoteText` 834, `locNameFromAddress` 843, `distanceM` 855, `fmtDistance` 864, `normItem` 873, `normRepeatDays` 978, `weekdayOfKey` 993, `normRepeat` 1002, `formatRepeatLabel` 1021, `daysInMonth` 1031, `monthlyKey` 1034, `nextRepeatDate` 1041, `nextRepeatRemindAt` 1062, `repeatRemindDefault` 1084, `hash36` 1102, `repeatChildId` 1109, `sameRepeatSeries` 1116, `spawnNextRepeatTodo` 1127, `normChatRead` 1162, `mergeChatRead` 1172, `normNotice` 1187, `mergeNotice` 1203, `activeNotice` 1214, `chatReadAt` 1220, `nextChatRead` 1226, `latestNoteTs` 1235, `unreadBy` 1246, `normalizeBoard` 1252, `archiveBefore` 1297, `dropArchivedNotes` 1306, `canonical` 1312, `mergeBoards` 1317, `boardFingerprint` 1393, `utf8Encode` 1409, `utf8Decode` 1428, `b64UrlEncode` 1445, `b64UrlDecode` 1459, `encodeShare` 1475, `decodeShare` 1480, `exportObject` 1489, `importObject` 1498, `sampleBoard` 1506, `normTab` 1550, `parseTabHash` 1556, `parseTabQuery` 1566, `tabHash` 1573, `resolveInitialTab` 1579, `remainingCount` 1586, `doneCount` 1589, `updateItem` 1600, `itemName` 1626, `filterShopping` 1631, `filterPlans` 1643, `upcomingPlans` 1654, `nearestPlan` 1674, `nearestAnniversary` 1684, `anniversariesWithin` 1698, `unreadNotes` 1709, `tabCounts` 1720, `summary` 1733, `summaryLists` 1753, `sumMarqueePlan` 1804, `formatDateKo` 1830, `todoDue` 1847, `todoGroup` 1859, `groupTodos` 1869, `todoDueText` 1882, `annLine` 1901, `qaOrder` 2309, `qaDayNumber` 2323, `qaDiffDays` 2328, `qaSpecial` 2335, `dailyQuestion` 2365, `qaQuestionText` 2377, `qaStreak` 2385, `normQaAnswer` 2393, `gameInfo` 2403, `normGameScore` 2408, `gameScoreOf` 2413, `gameDayResult` 2419, `gameTally` 2440, `gameBest` 2454, `friendlySyncError` 2466, `daysAgo` 2479, `daysAgoText` 2485, `headerDateKo` 2497, `weatherCodeValue` 2535, `weatherEmoji` 2542, `weatherText` 2558, `fmtTemp` 2569, `wxNum` 2580, `weatherDetail` 2585, `weatherHeadline` 2612, `detectDeviceUser` 2625

## schema.sql 절

- 15줄: 1) 보드 표
- 27줄: 2) 수정 시각 자동 갱신
- 43줄: 3) RLS (행 수준 보안)
- 56줄: 4) 권한
- 64줄: 5) 실시간(Realtime) 발행 — 선택 사항
- 76줄: 7) 푸시 알림 구독 표
- 128줄: 7-b) 예약 알림 발송 기록 표 (v1.8)
- 154줄: 7-b-2) 푸시 알림 사진 미리보기 표 (v1.8.9)
- 181줄: 7-c) 예약 알림을 정시에 보내기 (pg_cron + pg_net)
- 202줄: 7-d) 안 쓰는 사진 정리 (v1.8.49)
- 227줄: 9) 앱이 쓰는 함수(RPC) — v1.8.14 보안 잠금
- 338줄: 9-b) 충돌 감지 저장 (v1.8.48)
- 414줄: 8) 확인
- 425줄: 10) 고화질 사진 저장소 (v1.8.24)
- 448줄: 11) 오래된 쪽지 보관함 (v1.8.51)
- 615줄: 12) 예약 알림 대상만 골라 주는 함수 (v1.8.54)
- 776줄: 13) 채팅 따로 주고받기 (채팅 분리 1단계 — 서버)
- 1219줄: 14) 사진 저장 공간 사용량 (v1.8.80)
- 1242줄: 15) 관리자: 방 목록·보기·삭제 (v1.8.81)
- 1424줄: 16) 허용한 방만 쓰기 (v1.8.82)
- 1539줄: 17) 두 사람의 알림 등록 상태 (v1.8.93)
- 1567줄: 18) 오늘의 질문 답 (v1.9.1)
- 1705줄: 19) 미니게임 점수 (v1.9.4)
