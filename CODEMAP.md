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
| 글자·모서리·움직임 정한 값 | `styles.css` | :root(--r-*, --mo*) | `scripts/css_scale.py --check` |
| 글 쓰는 중 다시 그리기(키보드가 내려가지 않게) | `app.js` | 쓰던 칸은 떼지 않고 둘레만 | `fillAround`, `typingIn` |
| 손가락을 따라오는 넘기기·끌어 내려 닫기 | `app.js` | 손가락을 따라오는 넘기기 / 시트를 손잡이로 끌어 내려 닫기 | `SWIPE`, `swipeMove`, `swipePasses`, `lbRelease`, `recapRelease`, `bindSheetDrag` |
| 올해 돌아보기 카드 | `app.js` | 올해 돌아보기 (세는 규칙은 core.js recapStats) | `openRecap`, `recapCount`, `recapRefresh`, `RECAP_CARDS` |
| DB 표·RPC 함수·예약 | `schema.sql` | 번호 붙은 절 | `dory_upsert_board_if`, `dory_archive_notes`, `dory_due_reminders` |
| 테스트 실행 | `tests/` | (1) core 로직 / (2) 앱 동작 / (3) 정적 점검 / (4) 스모크 | `test_core.py`, `test_app.py`, `check_static.py`, `smoke.py` |

## 파일 한눈에

| 파일 | 줄 수 | 하는 일 |
|---|---|---|
| `index.html` | 946 | 화면 뼈대(탭·설정·시트) |
| `styles.css` | 3903 | 디자인(모바일 우선·다크 모드) |
| `core.js` | 3628 | DOM 없는 순수 로직: 데이터 정규화·병합·D-DAY·공유 링크 |
| `app.js` | 18647 | 화면·이벤트·저장·동기화·실시간·푸시·사진 (아래 구역표) |
| `sw.js` | 509 | 서비스 워커: 오프라인 캐시·푸시 표시·알림 클릭 |
| `schema.sql` | 1907 | Supabase 표·RPC 함수·예약 예시 (아래 절 목록) |
| `supabase/functions/cleanup-photos/index.ts` | 270 | Edge Function · v1.9.46 |
| `supabase/functions/link-preview/index.ts` | 227 | Edge Function · v1.8.73 |
| `supabase/functions/notify-room/index.ts` | 403 | Edge Function · v1.8.58 |
| `supabase/functions/push-photo/index.ts` | 98 | Edge Function |
| `supabase/functions/send-due-reminders/index.ts` | 624 | Edge Function · v1.9.46 |
| `supabase/functions/upload-photo/index.ts` | 285 | Edge Function · v1.8.82 |
| `README.md` | 214 | 설치·설정 안내 |
| `CLAUDE.md` | 27 | AI 작업 규칙(Claude Code가 자동으로 읽음) |
| `CHANGELOG.md` | 2646 | 버전별 변경 이력(필요할 때만 검색) |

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
1~108줄은 상수·상태 변수(버전 `APP_VERSION`, 저장 키 `LS_*`, 사진 설정 `PHOTO_*` 등)입니다.

| 줄 | 구역 | 함수 |
|---|---|---|
| 109–205 | 저장 | `readLS`, `writeLS`, `loadAll`, `deviceUser`, `saveData`, `saveDataSoon`, `flushSaveData`, `warnOnceStorage`, `saveCfg` |
| 206–280 | 화면 테마 (v1.8.12) | `normTheme`, `themeMode`, `themeRoot`, `applyTheme`, `themeIsDark`, `paintThemeChrome`, `setTheme`, `renderThemeButtons` |
| 281–321 | 글자 크기 (v1.9.41) | `normFontScale`, `fontScale`, `applyFontScale`, `setFontScale`, `renderFontScale` |
| 322–385 | 작은 도우미 | `$id`, `h`, `clear`, `pad`, `timeHM`, `relTime`, `visible`, `toast` |
| 386–410 | 화면 높이 맞추기 (v1.8.18) | `syncViewportHeight` |
| 411–526 | 확인 모달 (v1.8.8) | `hasFinalConsonant`, `josa`, `confirmParts`, `fillConfirm`, `openConfirm`, `closeConfirm`, `nextConfirm`, `showConfirm` |
| 527–601 | 예약 알림 표시 (v1.8) | `remindMs`, `fmtRemind`, `remindInputValue`, `remindFromInput`, `bindRemindDefault` |
| 602–678 | 반복 할 일 (v1.8.22) | `repeatDayValue`, `fillRepeatDaySelect`, `shopRepeatValue`, `renderShopRepeatDraft`, `paintShopOptHint`, `setShopOwner`, `resetShopRepeatDraft` |
| 679–1015 | 사진 1장 첨부 | `readAsDataURL`, `webpEncodable`, `canvasLooksBlank`, `releaseCanvas`, `photoDecoded`, `drawPhoto`, `encodeBestPhoto`, `shrinkPhoto`, `isHeicFile`, `loadVendorScript`, `loadHeicLib`, `loadHeicFastLib`, `likelyNativeHeic`, `warmHeicFastLib` 외 7개 |
| 1016–1114 | HEIC 내장 JPEG 썸네일 (v1.8.44 · v1.8.45) | `readSliceBuffer`, `readHeadBuffer`, `readTailBuffer`, `jpegRangeIn`, `jpegBlobUrl`, `extractEmbeddedJpeg` |
| 1115–1476 | HEIC 내장 HEVC 썸네일 (v1.8.47) | `heifU32`, `heifU16`, `heifUN`, `heifType`, `heifBoxes`, `heifFind`, `readHeifMeta`, `heifThumbInfo`, `heifBox`, `heifBytes`, `heifU32Bytes`, `buildThumbHeif`, `extractHeifThumb`, `bitmapToUrl` 외 4개 |
| 1477–1710 | 고화질 사진 → Supabase Storage (v1.8.24) | `photoUploadable`, `uploadPhoto`, `thumbMissingSet`, `markThumbMissing`, `thumbUrlOf`, `thumbImg`, `makeThumbData`, `photoHealth`, `notePhotoUpload`, `renderSyncHealth`, `utf8Bytes`, `photoUsageSaved`, `fmtBytes`, `photoUsageLine` 외 1개 |
| 1711–1850 | 보드 안 사진 → Storage로 옮기기 (v1.8.50) | `migrateKey`, `inlinePhotoJobs`, `replaceInlinePhoto`, `migrateInlinePhotos`, `refreshAnnDates`, `scheduleMigrate` |
| 1851–2139 | 오래된 쪽지 보관함 (v1.8.51) | `archiveViewNow`, `maybeArchiveNotes`, `loadOlderNotes`, `renderNotesKeepTop`, `resetArchiveView`, `archiveCanAutoLoad`, `onChatScrollArchive`, `archiveFillIfShort`, `rememberLocalView`, `localViewOf`, `viewSrc`, `remotePhoto`, `uploadPhotos`, `upgradePhotoInList` 외 3개 |
| 2140–2519 | 쪽지 사진 여러 장 (v1.8.13 · v1.8.33) | `isBlobUrl`, `noteSlotSources`, `noteSafeSources`, `noteSlotBusy`, `releaseSlotBlob`, `slotSettle`, `addNoteSlot`, `startSlotThumb`, `readyNoteSlot`, `stripShowSrc`, `stripPreload`, `stripImg`, `renderNotePhotoStrip`, `removeNoteSlot` 외 4개 |
| 2520–2581 | 사진 붙이기 메뉴 (v1.8.42) | `notePhotoMenuEl`, `nodeWithin`, `notePhotoMenuOpen`, `setNotePhotoMenu`, `closeNotePhotoMenu`, `notePhotosFull`, `notePhotosFullToast`, `toggleNotePhotoMenu`, `startNoteCamera`, `openCameraApp` |
| 2582–2860 | 화면 속 카메라 (v1.8.66) | `camSupported`, `noteCamOpen`, `camStopStream`, `camMessage`, `camStart`, `openNoteCam`, `camLiftChat`, `closeNoteCam`, `flipNoteCam`, `camGrabFrame`, `captureNoteCam`, `startNoteAlbum`, `takeNotePhotos`, `detachNoteSlots` 외 4개 |
| 2861–3268 | 사진 크게 보기 (라이트박스) | `backOpen`, `backClosed`, `onBackPop`, `openLightbox`, `paintLightboxCount`, `showLightboxPhoto`, `applyLightboxZoom`, `lbPhotoSize`, `lbPanLimit`, `clampLightboxPan`, `setLightboxZoom`, `resetLightboxZoom`, `lightboxZoomed`, `lightboxTap` 외 22개 |
| 3269–3532 | 카카오맵: 장소 검색 · 지도 보기 | `isOffline`, `loadKakaoSDK`, `placeFromSearch`, `setPlaceNote`, `placeUI`, `placeSlot`, `renderPlaceResults`, `renderPlaceChip`, `clearPlaceResults`, `clearSelectedPlace`, `selectPlace`, `searchPlaces`, `planPlaceItems` |
| 3533–3992 | 데이트 지도 — 전체 화면 시트 (v1.8.90) | `setMapStatus`, `clearMapStatus`, `planMapItems`, `renderMapHead`, `placeRouteLink`, `mapCardFor`, `renderMapCards`, `mapPinEl`, `drawPlanMarkers`, `selectMapMarker`, `onMapCardsScroll`, `locateOnMap`, `locSheetOpen`, `locViewOpen` 외 11개 |
| 3993–4355 | 보내기 전 사진 편집 (v1.9.23) | `photoEditOpen`, `peCanvas`, `peScale`, `peFit`, `peCopy`, `peSnap`, `pePaintUndo`, `peUndo`, `peCropReset`, `peRatioVal`, `peCropToRatio`, `pePaintCrop`, `peCropIsFull`, `peApplyCrop` 외 18개 |
| 4356–4908 | 그림 퀴즈 (v1.9.22) | `drawSheetOpen`, `drawCtx`, `drawStroke`, `drawRedraw`, `drawPaintTools`, `drawPaintWord`, `drawReroll`, `drawToggleOwn`, `drawPoint`, `drawBind`, `openDrawSheet`, `closeDrawSheet`, `quizStart`, `drawImageData` 외 19개 |
| 4909–5067 | 이모티콘 (v1.9.25 · v1.9.29 고슴도치 42종) | `stickersReady`, `stkRecent`, `stkRemember`, `stkTabs`, `stkText`, `stkUnmount`, `stickerPanelOpen`, `paintStickerPanel`, `paintStickerPreview`, `stkMarkSel`, `pickSticker`, `openStickerPanel`, `closeStickerPanel`, `toggleStickerPanel` 외 3개 |
| 5068–5271 | 렌더링 | `renderAll`, `motionOK`, `markToggled`, `wasJustToggled`, `listSnapshot`, `listAnimate`, `pulseClass`, `popBurst`, `itemCheckEl`, `boing`, `setPressed` |
| 5272–6183 | 상단 요약 배지 순환·흐르는 글자 (v1.8.36) | `sumChipId`, `sumTextEl`, `sumWidth`, `sumPlanOf`, `sumPrefersReducedMotion`, `sumSyncOn`, `sumClearTimer`, `sumAfter`, `sumSetPhase`, `sumCycleNeeded`, `sumCycleStop`, `sumStartCycle`, `sumAdvance`, `sumCycleSync` 외 45개 |
| 6184–6348 | 날짜 선택기 (v1.9.16) | `pickerReady`, `pickerLunarState`, `annDayInYear`, `dayTitles`, `pickerMarks`, `pickerRefresh`, `pickerOpen`, `pickerEnhance`, `setupPickers` |
| 6349–6426 | 기념일 음력 → 양력 (v1.8.43) | `lunarPreviewText`, `setAnnPreview`, `paintAnnCalendar`, `setEditCalendar`, `annRow` |
| 6427–6531 | 우리 달력 · 하트 (v1.9.43) | `heartMonthCount`, `renderAnnCal`, `tapHeartDay`, `toggleHeart`, `renderAnn` |
| 6532–6576 | 쪽지 (카톡 대화창, v1.8.11) | `chatDayLabel`, `chatTime`, `chatDayKey`, `scrollChatToEnd`, `scrollChatToEndNextFrame` |
| 6577–6674 | 쪽지 반응·답장 (v1.8.19) | `notePreviewText`, `quotePreview`, `noteNode`, `scrollToNote`, `scrollToNoteSoon`, `noteAnchorId`, `noteUrl` |
| 6675–6758 | 입력 중 키보드 공간 (v1.8.16) | `chatTypingOn`, `chatAtEnd`, `keyboardClosedWhileTyping`, `enterIsNewline`, `setChatTyping` |
| 6759–6880 | v1.8.96: 스크롤하면 탭바 숨기기 | `navHidden`, `setNavHidden`, `navShow`, `navRecheck`, `navFrozen`, `navScroll`, `navOnScrollEl`, `navWatchUnread`, `bindNavAutoHide`, `growNoteText`, `resetNoteText` |
| 6881–6890 | 채팅 말풍선 한 개 (v1.8.32) | `chatDayNode` |
| 6891–6997 | 쪽지 전송·읽음 상태 아이콘 (v1.8.40) | `svgNode`, `iconSvg`, `setIconLabel`, `statusTick`, `msgStatusNode`, `noteStatusState`, `noteStatusLabel`, `noteMetaNode` |
| 6998–7213 | 링크 열기·미리보기 카드 (v1.8.73) | `youtubeId`, `youtubeEntry`, `trimLink`, `linksOf`, `firstLinkOf`, `linkifyText`, `linkCache`, `linkCacheSave`, `linkEntry`, `safeHttpsUrl`, `linkCardFor`, `linkPreviewOn`, `queueLinkPreview`, `linkYoutubeOn` 외 4개 |
| 7214–7433 | 새 메시지 ↓ (v1.8.73) | `showNewBelow`, `hideNewBelow`, `latestPeerNote`, `noteItemNode`, `chatGroupKey`, `setCls`, `regroupChat`, `renderNotes` |
| 7434–7583 | 말풍선 1개만 붙이기·고치기 (v1.8.32) | `replaceNode`, `paintNoteCount`, `lastDayKeyOf`, `isNewestNote`, `putBeforeTyping`, `appendNoteNode`, `popReactChip`, `msgEnter`, `paintNoteNode`, `paintNoteMeta`, `paintNoteReactions` |
| 7584–7806 | 사진이 준비되기 전에 보낸 쪽지 (v1.8.33) | `pendingSendOf`, `holdPhotoPlaceholders`, `photoPlaceholderOf`, `applyPhotoPlaceholder`, `peerPreviewOf`, `takePeerPreview`, `dropPeerPreview`, `prunePeerPreviews`, `clearPeerPreviews`, `rtOnPeerNotePreview`, `rtOnPeerPreviewDrop`, `transientNoteItems`, `transientNoteOf`, `pendingSendItem` 외 4개 |
| 7807–8020 | 사진 쪽지 미리보기 먼저 보내기 (v1.8.46) | `withTimeoutOr`, `makePreviewData`, `slotPreviewData`, `sendNotePreview`, `appendPendingSend`, `paintPendingSend`, `paintPendingSendOf`, `cancelPendingSends`, `finishPendingSend` |
| 8021–8055 | 쪽지 검색 (v1.8.24) | `noteSearchOpen`, `openNoteSearch`, `closeNoteSearch`, `setNoteQuery` |
| 8056–8206 | 사진 모아보기 (v1.8.24) | `galleryOpen`, `photoDateLabel`, `renderGallery`, `openGallery`, `closeGallery`, `renderNoteReactions` |
| 8207–8395 | 채팅 미니 수정창 (v1.8.31) | `noteEditOpen`, `noteEditTextEl`, `noteEditPreview`, `growNoteEditText`, `isMyNote`, `editNoteFromMenu`, `startNoteEdit`, `closeNoteEdit`, `saveNoteEdit`, `copyNoteFromMenu`, `noticeIsNote`, `noticeFromMenu`, `setNotice`, `clearNotice` 외 6개 |
| 8396–8462 | 고르개가 입력줄에 가리지 않게 (v1.8.21) | `reactPickerNode`, `ensureReactPickerVisible`, `afterPickerRender`, `toggleReactPicker` |
| 8463–8686 | 말풍선 꾹 누르기 (v1.8.20) · 좌우 스와이프 답장 (v1.8.30) | `blockContextMenu`, `swipeHintOf`, `paintSwipe`, `liveBubble`, `resetSwipe`, `bindBubbleLongPress`, `reactOwnerOf`, `insideLink`, `outsideReactPicker`, `setNoteReaction` |
| 8687–8725 | 쪽지 답장(인용) (v1.8.19) | `startReply`, `cancelReply`, `renderReplyBar` |
| 8726–8811 | 데이터 조작 | `findItem`, `commit`, `addNoteOptimistic`, `addItem`, `deleteItem` |
| 8812–9756 | 항목 수정 시트 (v1.7) | `val`, `editInput`, `oneLineText`, `isOneLine`, `onOneLineKeydown`, `onOneLineInput`, `bindOneLineFields`, `editPhotoField`, `peerKnowsBoth`, `bothAllowed`, `renderEditSeg`, `renderEditRemind`, `renderEditRepeat`, `editRepeatValue` 외 43개 |
| 9757–10030 | 상단 날짜·날씨 (v1.8.11) | `loadWeather`, `saveWeather`, `weatherFresh`, `renderDateWeather`, `renderWeatherPanel`, `toggleWeatherPanel`, `geoAvailable`, `queryValue`, `previewCoords`, `currentCoords`, `forecastUrl`, `fetchWeather`, `applyWeather`, `refreshWeather` 외 1개 |
| 10031–10065 | 상태 배지 | `setSyncState`, `renderSyncStatus` |
| 10066–10252 | v1.8.93: 설정 '상태 한눈에' | `loadPeerPush`, `peerPushHelp`, `statusRows`, `pushRecvList`, `pushLogTime`, `pushLogLines`, `renderPushLog`, `copyPushLog`, `renderStatusCard`, `renderBackupAge` |
| 10253–10369 | 설정 화면 | `syncSettingsInputs`, `showSettings`, `closeSettings`, `adoptPeerVersions`, `peerVersionNow`, `renderSettingsVersions`, `stampMyVersion`, `setAccordion` |
| 10370–10707 | 관리자: 방 목록·보기·삭제 (v1.8.81) | `adminLoad`, `adminSave`, `adminMsg`, `renderAdmin`, `adminTap`, `adminFail`, `adminLogin`, `adminLock`, `adminLoadRooms`, `adminTakeAllowed`, `adminLoadAllowed`, `adminGuardOn`, `adminIsAllowed`, `renderAdminGuard` 외 8개 |
| 10708–11321 | Supabase 동기화 | `syncConfigured`, `sbBase`, `sbEndpoint`, `rpcURL`, `rpcCall`, `sbHeaders`, `roomCode`, `friendlyError`, `fetchJSON`, `pullRemote`, `pullRemoteStamp`, `stampKey`, `pushedStamp`, `rememberSynced` 외 30개 |
| 11322–11679 | 채팅 따로 주고받기 (v1.8.79) | `chatLoad`, `chatSave`, `chatReset`, `chatRoomCheck`, `chatWanted`, `chatOn`, `chatSplitActive`, `stripChat`, `boardForServer`, `localBoardChanged`, `chatStamps`, `runSyncChat`, `chatPullIfNeeded`, `chatPull` 외 7개 |
| 11680–11760 | 성능 측정 (v1.8.32) | `perfNow`, `perfLog`, `perfSendStart`, `perfFind`, `perfMark`, `perfRecvStart`, `perfRecvShown` |
| 11761–12118 | Supabase Realtime (브로드캐스트) — v1.8.23 | `rtQueuePush`, `rtFlushQueue`, `rtRestart`, `rtOnVisible`, `rotr32`, `sha256Hex`, `rtChannelName`, `rtTopic`, `rtUrl`, `rtAvailable`, `rtConnected`, `currentPollMs`, `rtSetState`, `rtSendMsg` 외 12개 |
| 12119–12764 | 상대방 접속 중 표시 — Phoenix Presence (v1.8.24) | `rtPresenceMetas`, `rtOnPresenceState`, `presenceRefOf`, `rtOnPresenceDiff`, `rtPeerOnline`, `rtPresenceVersion`, `rtPresenceChanged`, `renderPresence`, `rtPresenceClear`, `rtTrackPresence`, `rtUntrackPresence`, `rtBroadcast`, `rtSendSync`, `rtSendRead` 외 24개 |
| 12765–13248 | 푸시 알림(Web Push) | `urlBase64ToUint8Array`, `withTimeout`, `pushSupported`, `isIos`, `isSamsung`, `readPermission`, `askPermission`, `markPushBlocked`, `isStandalone`, `setPushUI`, `permissionWarn`, `ensureSW`, `loadPushState`, `pushWanted` 외 13개 |
| 13249–13639 | 탭별 알림 분기·알림 정리 (v1.8.20) | `documentIsVisible`, `replyActiveTab`, `onPushReceived`, `clearBoardNotifications`, `pushBrief`, `pushJoin`, `pushDateKey`, `pushMessageFor`, `pushMessageForReaction`, `readJSONList`, `pushSentList`, `pushLogTitle`, `pushSentPut`, `pushSentNote` 외 15개 |
| 13640–14001 | 오늘의 질문 (v1.9.1) | `qaPartner`, `qaLoad`, `qaStore`, `qaCheckRoom`, `qaApply`, `qaSinceArg`, `qaServerMissing`, `qaFetch`, `qaQuestionFor`, `qaDayLabel`, `qaState`, `renderQaBar`, `qaOpen`, `qaClose` 외 8개 |
| 14002–14361 | 미니게임 (v1.9.4) | `gmLoad`, `gmStore`, `gmCheckRoom`, `gmPartner`, `gmScore`, `gmSet`, `gmApply`, `gmSinceArg`, `gmFetch`, `gmRecord`, `gmFlush`, `gmNotify`, `rtOnPeerGame`, `renderGameBtn` 외 9개 |
| 14362–14657 | 영어 한 문장 (v1.9.45) | `wordsReady`, `wordStore`, `wordSave`, `wordDay`, `wordNorm`, `wordOkCount`, `wordNow`, `josaRo`, `wordSpeak`, `ltCheck`, `wordCheck`, `wordCount`, `wordPaintTop`, `wordMarked` 외 7개 |
| 14658–14999 | 오늘 탭 (v1.9.17) | `startPref`, `partnerOf`, `todayDayWord`, `todaySecHead`, `fillBox`, `fillAround`, `typingIn`, `renderToday`, `renderTodayHero`, `renderTodayWx`, `renderTodayTwo`, `renderTodayQa`, `renderTodayTodos`, `todayVsGame` 외 9개 |
| 15000–15352 | 사용자 프로필 (v1.9.40) | `profileFor`, `faceSrc`, `avatarSrc`, `avatarImg`, `avatarBtn`, `renderProfiles`, `setMyProfile`, `avatarCrop`, `pickProfilePhoto`, `avcClamp`, `avcPaintImg`, `avcPaint`, `avcZoomAt`, `avcRect` 외 11개 |
| 15353–15867 | 올해 돌아보기 (v1.9.51) | `recapRoom`, `recapSaved`, `recapKeep`, `recapHasAny`, `renderTodayRecap`, `renderRecapEntry`, `recapRefresh`, `recapCount`, `recapRepaint`, `rcNum`, `rcBig`, `rcHead`, `rcText`, `rcTogether` 외 24개 |
| 15868–15905 | 우리 둘 도트 캐릭터 (v1.9.6) | `coupleMountTop`, `coupleChatNode`, `coupleMountChat`, `coupleReact`, `coupleAnnCheck` |
| 15906–16072 | 오프라인 전송 대기열 (v1.8.24) | `outboxSave`, `outboxLoad`, `outboxHas`, `outboxCount`, `outboxAdd`, `outboxEntry`, `outboxMarkNotified`, `outboxDrop`, `outboxSchedule`, `outboxQueue`, `pushNoteNow`, `flushOutbox` |
| 16073–16162 | 가져오기 / 내보내기 | `download`, `exportJSON`, `importFromText`, `shareLink`, `copyText`, `handleShareLink` |
| 16163–16291 | 탭 전환 | `cleanSearch`, `setUrlTab`, `rememberTab`, `switchTab`, `bindAccordion`, `bindOptionToggle` |
| 16292–17344 | 이벤트 연결 | `bind` |
| 17345–17683 | 새 버전 감지 · 안전한 새로 고침 (v1.8.17 → v1.8.38) | `isPanelOpen`, `settingsFormDirty`, `isBusyForReload`, `reloadPage`, `hasPendingSwUpdate`, `clearUpdateTimer`, `clearUpdateTick`, `onUpdateModalTimer`, `scheduleUpdateModal`, `scheduleUpdateTick`, `applyPendingUpdate`, `maybeApplyPendingUpdate`, `showUpdateBanner`, `hideUpdateBanner` 외 11개 |
| 17684–18647 | 시작 | `init` |

## core.js 함수 (줄)

`pad2` 18, `num` 19, `str` 20, `clone` 27, `isLeap` 28, `newId` 30, `todayKey` 34, `parseDateKey` 39, `keyOf` 50, `addDaysKey` 52, `occurrenceKey` 60, `lunarInfoOf` 101, `lunarLeapMonth` 108, `lunarMonthDays` 113, `lunarYearDays` 122, `lunarToSolar` 136, `anniversaryOccurrence` 161, `nextAnniversaryOccurrence` 176, `annRemindDefault` 206, `normAnnRemind` 207, `annRemindOf` 219, `normAnnDates` 222, `annDates` 235, `annDatesStale` 252, `sameAnnDate` 261, `betterAnnDates` 264, `lunarLabel` 274, `lunarPreview` 283, `computeDday` 307, `ddaySortKey` 337, `sortAnniversaries` 344, `emptyBoard` 357, `normVersion` 368, `normVersions` 373, `versionScore` 383, `mergeVersions` 392, `normOwner` 403, `normRemindTo` 407, `parseLocalDateTime` 416, `normRemindAt` 430, `normUser` 446, `safeLink` 447, `isDataPhoto` 468, `isPhotoUrl` 473, `safePhoto` 479, `normPhoto` 489, `safePhotos` 500, `notePhotos` 511, `safeNote` 527, `normReactions` 552, `hasReactions` 572, `mergeReactions` 580, `normDoneBy` 597, `hasDoneBy` 609, `mergeDoneBy` 614, `bothDone` 627, `doneFor` 633, `bothProgress` 641, `toggleDoneBy` 652, `searchNotes` 668, `photoEntries` 687, `reactionOf` 713, `reactionSummary` 721, `nextReactions` 739, `normReplyTo` 755, `replySnapshot` 768, `coord` 783, `normPlace` 789, `placeLink` 808, `normNoteLoc` 819, `locMapLink` 829, `locRouteLink` 834, `locNoteText` 840, `quizCats` 865, `quizPick` 867, `quizClean` 878, `quizAnswerText` 882, `quizLen` 885, `quizEncode` 886, `quizDecode` 894, `normNoteQuiz` 903, `newNoteQuiz` 928, `quizAnswer` 931, `quizHint` 933, `normNoteSticker` 939, `stickerNoteText` 943, `quizNoteText` 948, `quizGuess` 956, `quizGiveUp` 969, `quizDurText` 976, `quizWeekStart` 985, `quizWeekTally` 992, `locNameFromAddress` 1005, `distanceM` 1017, `fmtDistance` 1026, `normItem` 1035, `normRepeatDays` 1174, `weekdayOfKey` 1189, `normRepeat` 1198, `formatRepeatLabel` 1217, `daysInMonth` 1227, `monthlyKey` 1230, `nextRepeatDate` 1237, `nextRepeatRemindAt` 1258, `repeatRemindDefault` 1280, `hash36` 1298, `repeatChildId` 1305, `sameRepeatSeries` 1312, `spawnNextRepeatTodo` 1323, `normChatRead` 1358, `mergeChatRead` 1368, `normNotice` 1383, `mergeNotice` 1399, `activeNotice` 1410, `chatReadAt` 1416, `nextChatRead` 1422, `latestNoteTs` 1431, `unreadBy` 1442, `normalizeBoard` 1448, `archiveBefore` 1499, `dropArchivedNotes` 1508, `canonical` 1514, `deletedWins` 1527, `mergeBoards` 1538, `boardFingerprint` 1622, `utf8Encode` 1639, `utf8Decode` 1658, `b64UrlEncode` 1675, `b64UrlDecode` 1689, `encodeShare` 1705, `decodeShare` 1710, `exportObject` 1719, `importObject` 1728, `sampleBoard` 1736, `normTab` 1782, `parseTabHash` 1788, `parseTabQuery` 1798, `tabHash` 1805, `resolveInitialTab` 1811, `remainingCount` 1818, `doneCount` 1821, `updateItem` 1832, `itemName` 1858, `filterShopping` 1863, `normReview` 1879, `mergeReview` 1892, `planReviews` 1902, `wantAgain` 1908, `filterPlans` 1911, `pickOneLine` 1932, `pickEndsL` 1934, `pickSentences` 1939, `pickKind` 1950, `pickWhen` 1962, `pickMain` 2044, `pickStripHead` 2053, `chatToTodo` 2059, `pickLinkTitle` 2082, `pickPlanTitle` 2089, `chatToPlan` 2117, `upcomingPlans` 2139, `nearestPlan` 2159, `nearestAnniversary` 2169, `anniversariesWithin` 2183, `unreadNotes` 2194, `tabCounts` 2205, `summary` 2218, `summaryLists` 2238, `sumMarqueePlan` 2289, `formatDateKo` 2315, `todoDue` 2332, `todoGroup` 2344, `groupTodos` 2354, `todoDueText` 2367, `annLine` 2386, `qaOrder` 2794, `qaDayNumber` 2808, `qaDiffDays` 2813, `qaSpecial` 2820, `dailyQuestion` 2850, `qaQuestionText` 2862, `qaStreak` 2870, `normQaAnswer` 2878, `gameInfo` 2890, `normGameScore` 2895, `gameScoreOf` 2900, `gameDayResult` 2906, `gameTally` 2927, `gameBest` 2941, `wordOrder` 2955, `dailyWordIndex` 2966, `wordEntry` 2977, `wordForms` 2983, `findWordUse` 2999, `wordSentenceProblem` 3009, `ltSplit` 3022, `applyFix` 3043, `dailyBalance` 3071, `balanceText` 3078, `balancePicks` 3084, `balanceId` 3092, `profileId` 3095, `profileOf` 3096, `heartId` 3102, `heartDays` 3103, `togetherSince` 3113, `recapWhen` 3133, `recapRange` 3139, `recapTally` 3140, `recapAdd` 3147, `recapPick` 3169, `recapStats` 3178, `friendlySyncError` 3255, `daysAgo` 3268, `daysAgoText` 3274, `headerDateKo` 3286, `weatherCodeValue` 3324, `weatherEmoji` 3331, `weatherText` 3347, `fmtTemp` 3358, `wxNum` 3369, `weatherDetail` 3374, `weatherHeadline` 3401, `detectDeviceUser` 3414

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
- 228줄: 7-e) 예약 작업 실행 기록 정리
- 247줄: 9) 앱이 쓰는 함수(RPC) — v1.8.14 보안 잠금
- 358줄: 9-b) 충돌 감지 저장 (v1.8.48)
- 434줄: 8) 확인
- 445줄: 10) 고화질 사진 저장소 (v1.8.24)
- 468줄: 11) 오래된 쪽지 보관함 (v1.8.51)
- 635줄: 12) 예약 알림 대상만 골라 주는 함수 (v1.8.54)
- 800줄: 13) 채팅 따로 주고받기 (채팅 분리 1단계 — 서버)
- 1246줄: 14) 사진 저장 공간 사용량 (v1.8.80)
- 1269줄: 15) 관리자: 방 목록·보기·삭제 (v1.8.81)
- 1451줄: 16) 허용한 방만 쓰기 (v1.8.82)
- 1566줄: 17) 두 사람의 알림 등록 상태 (v1.8.93)
- 1594줄: 18) 오늘의 질문 답 (v1.9.1)
- 1732줄: 19) 미니게임 점수 (v1.9.4)
- 1840줄: 20) 보안·전송량 손보기 (v1.9.46)
