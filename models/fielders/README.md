# 포수·수비수 모델 및 게임 연결

[원본 계획](https://app.notion.com/p/429bcc84e50e81ea99abff629934ed7c)의 로드맵 1~4단계를 구현했다.

| 단계 | 구현 |
| --- | --- |
| 1 | `parts.js`: 공통 인체·모자·글러브, -Z 정면 래퍼, 좌표 변환과 팔 IK, 접지·포즈 저장, 팀 유니폼. 기존 `PITCHER_BATTER.tintTexture` 캐시 공유 |
| 2 | `catcher.js`: 스쿼트 포수, 풀커버 헬멧·병합 철망·목 보호대, 가슴 보호대와 등 X 스트랩, 양쪽 레그가드·종아리 끈·발등 가드, 왼손 미트. `textures/catcher_*.png` 3종(512×512) |
| 3 | `fielders.js`: 기존 위치의 내야수 4명·외야수 3명, 낮은 내야/높은 외야 자세, 1루수 전용 미트와 크기가 다른 글러브 |
| 4 | 포수 팔·상체·시선 연동 포구, 4cm 반동·0.12초 프레이밍·0.4초 복귀. 야수 개별 호흡·교차 질주·감속·포구/실패 자세 유지·초기화 |

`index.js`가 새 포수와 야수 7명, 심판 4명을 `fielders_root`에 등록하고 기존 `FIELDERS` 게임 API와 업데이트 체인을 연결한다. 메인 `index.html`은 새 모듈 4개를 로드하며, 이전 `models/fielders.js`는 삭제했다. 일반 게임과 디버그 투구 모두 새 모델과 모션을 사용한다. 덕아웃·감독·우승 단상 인물은 경량 프로필과 기존 호출 규약을 유지한다.

로드 순서는 공통 수학·도형 → 투수 모델·유니폼·모션 → `parts.js` → `catcher.js` → `fielders.js` → `index.js` → 게임 스크립트다. 투구 비행 시간에 포구 반동을 맞추고, 스트라이크·볼 판정 후 공을 미트에 연결한다. 새 경기·공수 교대·디버그 초기화에서 수비 자세를 복귀시킨다.

수동 요청 시 실행할 수 있는 테스트:

```text
node --test tests/fielders.test.js
```

개별 확인 장면:

```text
node tests/serve-fielders.cjs
```

출력된 로컬 주소의 `tests/fielders-preview.html`은 게임 컨트롤러와 분리된 개발용 장면이다. 일반 실행은 저장소 루트의 `index.html`을 사용한다. 사용자의 요청에 따라 이후 테스트·검증은 자동 실행하지 않는다.

텍스처는 내장 ImageGen으로 제작했다. 정확한 최종 프롬프트와 출처는 `textures/catcher-texture-prompts.txt`에 기록했다.
