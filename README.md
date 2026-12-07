# ⚾ HIT AND RUN — 컴퓨터그래픽스 텀 프로젝트 (WebGL 3D 인터랙티브 야구 경기)

수업에서 학습한 **순수 WebGL(WebGL1)과 GLSL 셰이더**만을 사용해 구현한 3D 인터랙티브 야구 경기 시뮬레이션입니다. 게임 이름은 **HIT AND RUN**이며, 경기장 `덕진 중앙처리장`에서 `덕진 Computers`와 `완산 AIs`가 5이닝 경기를 치릅니다.

이 문서는 현재 코드베이스를 **① 프로젝트 필수 요구사항 대응 부분**, **② 요구사항 외 확장·자유 기능 및 고급 렌더링 부분**, **③ 개발·문서 전용 보조 파일**로 구분해 설명합니다.

---

## 1. 프로젝트 개요 및 실행 방법

### 1.1 개발 환경
- **구현 기반**: 순수 HTML5 Canvas + WebGL1 + 직접 작성한 GLSL 정점/프래그먼트 셰이더 (`Three.js` 등 고수준 3D 라이브러리 미사용)
- **외부 3D 모델**: **0개** (모든 3D 객체는 기본 도형 조합과 절차적 메쉬 생성으로 구현)
- **팀 구성 및 역할 분담 (3인)**
  - **역할 1**: 경기장·도시·산·관중 모델링, 시간대별 조명·그림자·안개·빛 번짐, 카메라 프리셋·자유 이동·공 추적 (`models/stadium_camera/`)
  - **역할 2**: 투수·타자·포수·야수·심판·주자 계층 인체 모델링, 팀 틴트 유니폼·장비 텍스처, 스플라인·FK/IK 모션 (`models/pitcher_batter/`, `models/fielders/`)
  - **역할 3**: 5이닝 야구 경기 규칙·CPU AI, 타이밍 타격·3D 스트라이크존·전광판·덕아웃·우승 세리머니, 경기 기록(스탯) 화면·경기장 이름 간판, Web Audio 효과음 및 UI (`models/game/`)

### 1.2 실행 방법
브라우저에서 팀 유니폼 텍스처를 Canvas로 합성해 WebGL에 업로드하므로, `file://` 직접 열기 대신 **프로젝트 루트 폴더에서 로컬 HTTP 서버**를 실행해 `index.html`을 엽니다.

```bash
# Python 3 사용 시
python -m http.server 8000
# 브라우저에서 http://localhost:8000/index.html 접속
```
*(VS Code `Live Server` 등 임의의 정적 웹 서버에서도 동일하게 실행됩니다.)*

---

## 2. 조작 방법 (키보드 · 마우스 · UI)

| 영역 | 입력 | 동작 | 구현 위치 |
| --- | --- | --- | --- |
| **경기 (수비)** | 화면 존 버튼 클릭 / `R` `T` `Y` | 선택한 스트라이크존에 투구 (`R` 높게 · `T` 가운데 · `Y` 낮게) | `models/game/ui.js`, `models/game/game.js` |
| **경기 (공격)** | `Enter` / `F` | `Enter`: 투구 요청 / `F`: 타이밍 바에 맞춰 스윙 | `models/game/game.js` |
| **경기 기록(스탯)** | 화면 오른쪽 위 `기록 (Tab)` 버튼 / `Tab` / `Esc` | 경기 중·경기 종료 후 언제든 팀별 기록 화면 열기·닫기 (`Esc`·`닫기` 버튼은 닫기만). 공이 움직이는 중에는 열리지 않고, 열려 있는 동안에는 `Tab`·`Esc` 외 모든 키(투구·스윙·카메라)를 막음 | `models/game/stats.js`, `models/game/ui.js` |
| **카메라 시점** | 숫자 키 `1`~`6` 또는 상단 버튼 | `1` 투수 뒤 · `2` 포수 뒤 · `3` 네트 위 · `4` 오른쪽 폴대 · `5` 왼쪽 폴대 · `6` 3루 관중석 | `models/stadium_camera/camera.js` |
| **카메라 모드** | 숫자 키 `7`, `8`, `9`, `0` | `7` 자동(게임 시점) · `8` 공 따라가기 · `9` 자유 카메라 · `0` 카메라 멈춤 | `models/stadium_camera/camera.js` |
| **자유 카메라 이동** | `W`/`A`/`S`/`D`, `E`/`C`, `Shift`, 방향키 | 전후좌우 이동, `E`/`C` 상하 이동, `Shift` 3배 가속, 방향키 시점 회전 (`9` 자유 모드) | `models/stadium_camera/camera.js` |
| **마우스 시점 조작** | 캔버스 드래그 / 휠 | 프리셋 모드: 오빗 회전·줌 / 자유 모드: 시선 회전·전후 이동 | `models/stadium_camera/camera.js` |
| **시간대 · 조명** | 상단 시간 슬라이더 / 낮·밤 버튼 | `05:00`~`23:00` 연속 시간 조절 및 낮(`14:00`)/밤(`21:00`) 전환 | `models/stadium_camera/lighting.js` |
| **디버깅 모드** | 타이틀 `디버깅` 버튼 → 우측 하단 패널 | 경기 없이 코스별 투구·스윙, 투구+스윙(가운데), 덕진/완산 우승 세리머니·무승부(빈 필드), 예시 기록으로 스탯 화면 즉시 재생 및 `← 처음으로` 복귀 (투구·포구·타격 효과음 포함) | `models/game/intro.js`, `models/game/debug.js` |

---

## 3. 프로젝트 필수 요구사항 대응 코드 (PDF 기준)

요구사항 문서(`261118_CG_TermProject_Requirements(KOR).pdf`)의 **7대 필수 조건 및 강의 개념(Ch.03~Ch.09)**에 직접 대응하는 구현 위치입니다.

| 필수 조건 (강의 개념) | 핵심 구현 내용 | 주요 코드 위치 |
| --- | --- | --- |
| **1. N개(3개) 이상 객체 구성**<br />(Ch.03 모델링) | 기본 도형(`box`, `plane`, `quad`, `cylinder`, `sphere`, `sphereMedium`, `sphereLow`)과 정점·법선·UV·인덱스 기반 커스텀 메쉬로 경기장, 주변 도시·산, 관중, 투수·타자·야구공, 포수·야수 7명·심판 4명·주자 3명, 덕아웃 인물, 전광판, 우승 단상·폭죽 구성 | `common/primitives.js`<br />`common/provided_sphere_data.js`<br />`models/stadium_camera/stadium_model.js`<br />`models/pitcher_batter/models.js`<br />`models/fielders/*.js` |
| **2. 계층적 변환 활용**<br />(Ch.04 좌표계와 변환) | `SCENE_MODELS` 트리 순회 시 부모의 `position`·`rotation(Y→X→Z)`·`scale`을 자식에 누적 곱셈하고, 로컬 도형 크기·중심 이동은 `meshOffset`·`meshScale`로 분리해 비균등 스케일 왜곡 방지.<br />- 인체 계층: `root` → `pelvis` → `torso` → `neck` → `head` → 모자/헬멧, `torso` → `shoulder` → `elbow` → `hand` → 글러브/배트/미트, `pelvis` → `hip` → `knee` → `shoe`<br />- 구장 계층: `stadium_root` → 조명탑·`stadium_crowd` → `stadium_crowd_0..7` | `common/matrix.js`<br />`common/app.js` (`computeJointWorldMatrix`, `computeMeshMatrix`, `collectMeshes`)<br />`models/pitcher_batter/models.js`<br />`models/fielders/parts.js` |
| **3. 키보드 입력 반응 동작** | - 경기 조작: `R`/`T`/`Y`(투구), `Enter`(투구 요청), `F`(스윙) 입력으로 투구·타격 애니메이션 및 경기 진행 제어, `Tab`/`Esc`로 경기 기록 화면 열기·닫기<br />- 카메라 조작: `1`~`0` 시점/모드 전환, `WASD`/`E`/`C`/`Shift`/방향키로 자유 이동 및 회전<br />- 한글 IME 대응(`e.code`), 입력 요소 포커스 시 무시, 두 리스너 간 키 충돌 없음(투구 키 `R`/`T`/`Y`는 자유 카메라의 `W`·`E`와 겹치지 않게 배정) | `models/game/game.js`<br />`models/stadium_camera/camera.js` |
| **4. 이미지 텍스처링**<br />(Ch.08 UV · Filtering) | - `textures/`의 **이미지 19종 전원 실사용**: 유니폼·바지·모자·헬멧·장갑·배트·피부·야구공·포수 장비 3종·팀 로고/엠블럼 4종·아파트·산<br />- 기본 도형 UV, 2×2 유니폼 아틀라스 UV(`atlasUV`), 포수 레그가드 크롭 UV(`cropUV`), 산 능선/아파트 층수 매핑 UV, 전광판 글자 아틀라스 UV 적용<br />- WebGL 텍스처 설정: `UNPACK_FLIP_Y_WEBGL = true`, `TEXTURE_MIN/MAG_FILTER = gl.LINEAR`, `TEXTURE_WRAP_S/T = gl.CLAMP_TO_EDGE` (NPOT 이미지·Canvas 아틀라스 경계 번짐 방지) | `common/app.js` (`createTexture`, `uploadTexture`, `getOrCreateTexture`)<br />`common/texture_utils.js`<br />`models/pitcher_batter/uniforms.js`<br />`models/stadium_camera/city.js`<br />`models/game/scoreboard.js` |
| **5. 라이팅 — Phong 모델**<br />(Ch.09 라이팅 · Ch.06 셰이더) | - 프래그먼트 셰이더에서 **Blinn-Phong**(`ambient + diffuse + specular`) 계산 수행 (`normal`, `lightDir`, `viewDir`, `halfDir`)<br />- 객체 재질별 `specular`/`shininess` 차등 적용: 헬멧(`0.9/64`, `0.85/56`), 포수·심판 철망 마스크(`0.70/48`), 외야 지붕·유리·조명탑 기둥(`1.2~1.5/28~48`), 포수 레그가드(`0.55/38`), 야구공(`0.25/24`), 가죽 글러브·미트(`0.18~0.20/14~16`), 잔디·흙·유니폼 천(`0`) | `common/app.js` (`vertexShaderSource`, `fragmentShaderSource`, `blinnPhong`)<br />`models/stadium_camera/mesh_builder.js` (`MATERIALS`)<br />`models/stadium_camera/lighting.js`<br />`models/pitcher_batter/models.js`<br />`models/fielders/parts.js` |
| **6. 시점 전환 / 카메라 이동**<br />(Ch.05 MVP 변환) | `perspective()`·`lookAt()`으로 View·Projection 행렬 계산. 8개 시점 프리셋(버튼 6종 + `batter`·`overview`), 마우스 오빗/줌, 자유 비행 카메라(`WASD`/`E`/`C`/방향키), 공 자동 추적 및 폴대 카메라 자동 망원 FOV 줌 제공 | `common/matrix.js` (`perspective`, `lookAt`)<br />`common/app.js` (`drawScene`)<br />`models/stadium_camera/camera.js` |
| **7. 개인별 자유 기능 (3인 3종+)** | 기본 필수 조건과 중복되지 않는 팀원별 고유 확장 기능:<br />- **역할 1**: 연속 시간대(05:00~23:00) 태양 궤적·조명 전환, 야간 조명탑·지붕 보조 점광원 8개 및 빌보드 빛 번짐, 실시간 그림자 맵·안개, 8그룹 관중 파도 응원, 구장 외곽 도시·산·아파트 야경<br />- **역할 2**: Catmull-Rom 스플라인 + 운동 사슬(Kinetic Chain) 투구·타격 애니메이션, 2-본 해석적 IK 및 발바닥 접지 보정, 포수 5단계 포구·프레이밍 FSM·야수 타구 추격·심판 스트라이크 콜, Canvas 곱셈 합성 팀 틴트 유니폼<br />- **역할 3**: 5이닝 야구 경기 규칙 엔진 및 플레이어 습관 분석 CPU AI, 타이밍 바 타격·3D 스트라이크존·실시간 3D 전광판, Web Audio API 절차적 관중 함성·폭죽·투구·타격 사운드 합성, 3D 투영 팀 선택 인트로 및 우승 단상·폭죽 세리머니, 외야 펜스 문 연출의 경기 기록(스탯) 화면, 밤에 빛나는 경기장 이름 간판 | 역할 1: `lighting.js`, `city.js`, `crowd.js`, `camera.js`<br />역할 2: `motion.js`, `uniforms.js`, `fielders/*.js`<br />역할 3: `models/game/*.js` |

---

## 4. 요구사항 외 추가·확장 구현 부분

기본 필수 요구사항(단일 광원 기본 조명, 기본 도형 배치, 단순 입력 반응 등)을 넘어 **시각적 완성도·현실감·게임성·렌더링 성능**을 높이기 위해 추가로 구현한 영역입니다.

### 4.1 고급 WebGL 렌더링 파이프라인 (`common/app.js`, `models/stadium_camera/lighting.js`)
- **2패스 그림자 매핑 (Shadow Mapping)**: WebGL1 환경에서 깊이 텍스처 확장 없이 `1024×1024` RGBA 텍스처에 깊이를 패킹(`packDepth`/`unpackDepth`)하고, 직교 투영 광원 시점 패스 + 경사 보정 바이어스 + `3×3` PCF 필터링으로 부드러운 실시간 그림자 구현
- **다중 보조 점광원 (Point Lights)**: 주 광원 외에 야간 조명탑·지붕 조명 등 최대 8개 점광원의 거리 제곱 감쇠(`1 / (1 + (d/range)²)`) diffuse/specular 합산
- **대기 원근 안개 (Exponential Squared Fog)**: 시간대별 안개 밀도 보간(`1 - exp(-(d·density)²)`) 및 태양·빛 번짐·전광판 등에 대한 선택적 `fog: false` 제외
- **반투명 · 가산 블렌딩 2단계 렌더 큐**: 불투명 메쉬 렌더링 후 깊이 쓰기(`depthMask(false)`)를 끄고 `blend: 'alpha'`(스트라이크존, 팀 엠블럼, 야간 창문)와 `blend: 'add'`(조명 글로우, 폭죽)를 분리 렌더링
- **동적 카메라 클리핑 (`near`/`far`)**: 실제 미터 단위 구장과 원거리 산(500m+)을 잘림 없이 표현하기 위해 `ACTIVE_CAMERA.near = 0.5`, `far = 1500` 지원

### 4.2 절차적 모델링 · 생체역학 애니메이션 (`models/pitcher_batter/`, `models/fielders/`, `models/stadium_camera/mesh_builder.js`)
- **절차적 커스텀 메쉬 생성기**:
  - `MeshBuilder`(`mesh_builder.js`): 경기장 내·외야, 2층 관중석, 6층 외벽·계단, 물결 지붕, 전광판, 도로·주차장·버스를 색상/재질별로 배칭
  - `createBatMesh`(테이퍼 회전체 배트), `createHelmetShell`(비대칭 귀보호 헬멧), `cageMesh`/`makeMaskMesh`(포수·심판 철망 마스크), `chestMesh`(곡면 가슴 보호대), `mittRimMesh`/`mittCupMesh`(타원 림·오목 포켓 포수 미트)
- **고급 캐릭터 키네마틱스**:
  - 비균일 단조 Catmull-Rom 스플라인과 신체 부위별 운동 사슬 위상차(골반 → 몸통 → 어깨 → 팔/배트)를 적용한 투구·스윙 궤적(`pitcher_batter/motion.js`)
  - 폴 벡터 기반 2-본 해석적 IK(`placeLimb`, `solveArm`, `poseLeg`) 및 착지 시 지면 관통 방지용 발바닥 접지 보정(`groundedFoot`, `groundFeet`)
  - 포수 5단계 포구 FSM(`ready` → `tracking` → `receiving` 반동 → `framing` → `holding` → `recovering`), 야수 최근접 추격 러닝 사이클, 심판 1.2초 스트라이크 콜, 덕아웃 벤치·감독 대기 모션, 우승 단상 9인 만세 점프 모션

### 4.3 게임 시스템 · Web Audio 사운드 · UI 연출 (`models/game/`)
- **5이닝 야구 경기 엔진 및 CPU AI (`rules.js`, `game.js`)**: 볼/스트라이크/아웃, 볼넷 밀어내기, 강제 진루, 안타·홈런, 5회말 선공/후공 끝내기 및 `'X'` 처리, 플레이어 투구 습관을 학습하는 CPU 타자 AI(`favoriteZone`)
- **절차적 Web Audio 사운드 합성 (`effects.js`, `celebration.js`)**: 외부 오디오 파일 없이 노이즈 + 포먼트 대역통과 필터·비브라토·스테레오 패닝·컨볼루션 리버브로 관중 함성을 실시간 합성하고, 폭죽 발사·폭발 효과음을 생성. 투구(바람 가르는 소리)·타격(배트 타격음)·포구(미트 소리)와 스탯 화면 문이 굴러와 닫히는 소리(`gateSlide`, `fence`)도 `sfx()`로 합성
- **자연스러운 타구 비행 (`effects.js`, `game.js`)**: 배트에 맞은 순간의 공 위치에서 출발해 감속하는 포물선으로 날아가고, 수비에 잡히지 않은 타구는 착지 후 튀며 굴러감
- **3D 인트로·전광판·세리머니 (`intro.js`, `scoreboard.js`, `celebration.js`, `effects.js`)**:
  - 타이틀 궤도 카메라 투어 및 `perspective × lookAt` 3D→2D 화면 투영을 이용한 전광판 위 팀 로고 클릭 UI
  - 14글자 UV 아틀라스 Canvas 기반 실시간 3D 이닝 전광판, 홈런 전광판 점멸 + 야간 조명 쇼, 3단 시상대 + 320개 가산 블렌딩 폭죽 파티클
  - 무승부로 끝나면 세리머니 없이 선수·심판·덕아웃 인물을 모두 숨겨 빈 필드로 연출 (`emptyField`)
- **경기 기록(스탯) 화면 (`stats.js`, `game.js`)**:
  - 팀별 득점·안타·1루타·2루타·홈런·볼넷·삼진·수비 아웃·파울·투구 수를 경기 중 실시간 집계(`state.stats`)
  - `backdrop-filter` 블러 위로 외야 펜스 문(초록 쿠션 패널 + 노란 띠) 두 짝이 양쪽에서 닫히는 CSS 연출: 왼쪽 문의 튀어나온 야구공이 오른쪽 문의 반원 홈(`mask`)에 맞물리고, 닫히는 순간 흔들림·섬광과 효과음이 문 애니메이션의 실제 시작·종료 시점(`transitionstart`/`transitionend`)과 오디오 출력 지연에 맞춰 재생
  - 문 위에 팀 엠블럼과 팀별 기록 카드를 표시하고, 항목마다 더 좋은 쪽 수치를 강조
- **경기장 이름 간판 (`sign.js`)**: 정문 꼭대기 간판에 Canvas 텍스처로 `덕진 중앙처리장`을 표시하고, 밤(`window.isNight`)에는 글자를 `emissive`로 켜고 가산 블렌딩 글로우 한 겹을 더해 빛나게 함 (정문 위치·높이는 `STADIUM_INFO.mainGate`)
- **디버깅(모션·세리머니 확인) 모드 (`debug.js`, `intro.js`)**: 타이틀 화면의 `디버깅` 버튼으로 진입하면 포수 뒤 시점(`catcher`)으로 자동 전환되며, 경기 진행 없이도 코스별 투구(포수 포구 연동)·스윙·투구+스윙 동시 동작(효과음 포함)과 양 팀 우승 세리머니·무승부 빈 필드·예시 기록 스탯 화면을 즉시 재생·시연 가능 (`common/style.css` 스타일 통합)

### 4.4 렌더링 성능 최적화 (`common/app.js`, `common/matrix.js`, `common/primitives.js`, `common/texture_utils.js`)
- **텍스처 캐싱 및 무인코딩 Canvas 업로드**: 이미지 경로(`Map`), 단색 RGB 정수 키(`Map`), Canvas 객체(`WeakMap`), 팀 틴트 결과(`TEXTURE_UTILS`) 캐싱
- **메쉬 정렬 및 WebGL 상태 캐싱**: 불투명·그림자 큐를 `mesh.sortId` 기준으로 정렬하고 VBO/IBO·텍스처 유닛·재질 uniform 변경 시에만 재바인딩
- **그림자 맵 갱신 스킵**: 광원 위치·범위나 그림자 투사 메쉬 행렬이 변하지 않은 프레임에서는 그림자 패스를 생략
- **지오메트리·메모리 최적화**: 경량 구(`sphereMedium`, `sphereLow`), 모자·글러브·심판 장식 고정 파츠 병합, 행렬 스크래치 버퍼(`multiplyInto`) 재사용, `ResizeObserver` 기반 오버레이 배치

---

## 5. 실행에 직접 필요하지 않은 개발·문서 파일

최종 실행(`index.html`)에는 로드되지 않으며, 개발 검증·이력 관리·보고서 작성을 위해 저장소에 함께 보관 중인 파일입니다. *(최종 제출 ZIP 패키징 시 필요에 따라 제외 가능)*

| 경로 | 성격 | 용도 |
| --- | --- | --- |
| `tests/fielders.test.js`, `tests/fielders-integration.test.js` | 개발용 테스트 | 포수·수비수·심판·주자 모델 구조 및 상태 전이 단위/통합 테스트 (`node --test`) |
| `tests/fielders-preview.html`, `tests/fielders-preview.js`, `tests/serve-fielders.cjs` | 개발용 프리뷰 | 경기장/게임 없이 포수·야수 모델과 모션만 단독 확인하는 로컬 확인 페이지 |
| `docs/texture-generation.txt` | 제작 기록 문서 | 포수 장비 텍스처 3종(`catcher_*.png`)의 이미지 생성 프롬프트 및 출처 기록 (보고서 AI 활용·외부 자료 작성용) |
| `common/ENGINE_CHANGES.md` | 개발 변경 이력 | 공통 엔진(`common/app.js` 등) 기능 확장 및 성능 최적화·리팩토링 상세 기술 문서 |
| `models/fielders/README.md` | 모듈 작업 이력 | `models/fielders/` 단계별 구현 및 외형 통일 작업 기록 |

---

## 6. 전체 디렉토리 구조 및 스크립트 로드 순서

각 파일은 `[공통 코어]`, `[필수 대응]`, `[자유/확장]`, `[개발/문서]` 성격으로 구분됩니다.

```text
CG_Project/
├── index.html                           # [공통 코어] 캔버스(#glCanvas), 컨트롤 영역, 상태바 및 스크립트 로드
├── README.md                            # [문서] 프로젝트 요구사항·구조·실행 가이드 (본 문서)
│
├── common/                              # [공통 코어] WebGL 엔진, 수학, 기본 도형, 텍스처 캐시, 통합 스타일
│   ├── style.css                        # 전체 UI(컨트롤, 게임 오버레이, 인트로, 캔버스, 상태창) 스타일
│   ├── matrix.js                        # 4×4 행렬(MVP, T/R/S, multiplyInto), 벡터(dot/cross/normalize/lerpVec3), 스칼라 유틸(clamp/smoothstep/DEG/nowSec)
│   ├── provided_sphere_data.js          # [필수] 기본 고밀도 구 정점·법선·UV·인덱스 데이터
│   ├── primitives.js                    # [필수+최적화] box, plane, quad, cylinder, sphere, sphereMedium, sphereLow
│   ├── texture_utils.js                 # [자유/공통] 팀 컬러 Canvas multiply 틴트 및 이미지 캐시 (window.TEXTURE_UTILS)
│   ├── app.js                           # [필수+확장] 씬 그래프 순회, Blinn-Phong 셰이더, 그림자·점광원·안개·블렌딩 렌더러
│   └── ENGINE_CHANGES.md                # [개발/문서] 공통 엔진 확장 및 최적화 변경 기록
│
├── models/
│   ├── stadium_camera/                  # [역할 1: 유기태] 경기장·환경·조명·카메라
│   │   ├── mesh_builder.js              # [필수+확장] 색상·재질(MATERIALS) 정의 및 정적 메쉬 배칭 빌더
│   │   ├── stadium_model.js             # [필수] 야구장 필드·마운드·베이스·담장·관중석·지붕·조명탑·덕아웃·전광판 틀
│   │   ├── city.js                      # [자유/확장] 구장 외곽 산(mountain.png)·아파트 주야간(apartment.png)·도로·주차장·가로등
│   │   ├── crowd.js                     # [자유/확장] 8개 그룹 관중 배칭 및 파도 응원 애니메이션
│   │   ├── lighting.js                  # [필수+확장] 05~23시 연속 조명·태양·점광원 8개·안개·조명 글로우·시간 UI
│   │   └── camera.js                    # [필수+확장] 8종 프리셋, 0~9 단축키, 오빗/자유 카메라, 공 추적·폴대 자동 줌
│   │
│   ├── pitcher_batter/                  # [역할 2: 백경환] 투수·타자 모델·유니폼·모션
│   │   ├── models.js                    # [필수] 투수·타자 계층 인체 모델, 배트·헬멧 절차적 메쉬, 야구공
│   │   ├── uniforms.js                  # [필수+확장] 기본 텍스처 지정 및 팀별 틴트 유니폼·엠블럼 적용
│   │   └── motion.js                    # [필수+확장] 스플라인·운동 사슬 투구/타격 모션, 2-본 IK, 투구 포물선 궤적
│   │
│   ├── fielders/                        # [역할 2: 백경환] 포수·야수·심판·주자 모듈
│   │   ├── parts.js                     # [필수+확장] 공통 인체·모자·헬멧·글러브 팩토리, 좌표 변환·IK·접지·러닝 사이클
│   │   ├── catcher.js                   # [자유/확장] 포수 장비(풀커버 헬멧·철망·가슴/다리 보호대·미트) 및 5단계 포구 FSM
│   │   ├── fielders.js                  # [자유/확장] 내야수 4명·외야수 3명 배치, 타구 추격·포구/실패 모션
│   │   ├── umpires.js                   # [자유/확장] 주심(철망 마스크·볼백·인디케이터)·루심 3명 및 스트라이크 콜 모션
│   │   ├── runners.js                   # [자유/확장] 양귀 헬멧 주자 3명 팩토리 및 루별 리드오프 대기 모션
│   │   ├── index.js                     # [공통 연결] fielders_root 등록, 팀 적용 및 게임 API(window.FIELDERS) 연결
│   │   └── README.md                    # [개발/문서] fielders 모듈 구현 기록
│   │
│   └── game/                            # [역할 3: 오승재] 경기 진행·연출·UI
│       ├── rules.js                     # [자유/확장] 경기 규칙 상수, 스트라이크존 좌표, 팀(덕진/완산) 정의
│       ├── effects.js                   # [자유/확장] 3D 스트라이크존, 타구 비행, 홈런 쇼, Web Audio 관중 함성·효과음 합성
│       ├── uniforms.js                  # [자유/확장] 덕아웃 지붕 엠블럼, 벤치 선수·감독 배치 및 팀 일괄 적용
│       ├── scoreboard.js                # [자유/확장] UV 아틀라스 기반 실시간 3D 외야 전광판
│       ├── sign.js                      # [자유/확장] 정문 경기장 이름 간판(덕진 중앙처리장), 밤에 발광
│       ├── ui.js                        # [필수+확장] 점수판 오버레이, 투구 존/타이밍 바 UI, 기록 버튼, 상단 버튼 3줄 정리
│       ├── game.js                      # [필수+확장] 5이닝 게임 상태 머신, CPU AI, 팀별 기록 집계, 키보드(R·T·Y/Enter/F) 입력 처리
│       ├── intro.js                     # [자유/확장] 타이틀 궤도 투어, 디버깅 모드 진입 및 3D 전광판 팀 선택 화면
│       ├── debug.js                     # [자유/확장] 경기 없이 코스별 투구·스윙·우승 세리머니·무승부·스탯 화면을 즉시 확인하는 디버깅 패널
│       ├── celebration.js               # [자유/확장] 우승 3단 시상대, 9인 만세 점프, 320개 폭죽 파티클·사운드, 무승부 시 빈 필드
│       └── stats.js                     # [자유/확장] 경기 기록(스탯) 화면: 블러 + 외야 펜스 문 연출, 팀별 기록 카드, Tab 토글
│
├── textures/                            # [필수] 런타임 사용 이미지 텍스처 19종
│   ├── baseball.png, player_skin.png, batter_bat.png
│   ├── pitcher_{uniform,pants,cap,glove}.png
│   ├── batter_{uniform,pants,helmet}.png
│   ├── catcher_{chest,legguard,mitt}.png
│   ├── team_deokjin.png, mark_deokjin.png, team_wansan.webp, mark_wansan.png
│   └── apartment.png, mountain.png
│
├── docs/                                # [개발/문서]
│   └── texture-generation.txt           # 포수 장비 텍스처 생성 프롬프트 기록
└── tests/                               # [개발/문서] 실행 제외 개발용 테스트 및 단독 프리뷰 5개 파일
```

### `index.html` 스크립트 로드 순서
`common/app.js`가 로드 즉시 렌더링 루프를 시작하므로, 아래 순서를 유지해야 합니다.
1. **공통 수학·도형·텍스처 유틸**: `common/matrix.js` → `provided_sphere_data.js` → `primitives.js` → `texture_utils.js`
2. **역할 1 (경기장·조명·카메라)**: `mesh_builder.js` → `stadium_model.js` → `city.js` → `crowd.js` → `lighting.js` → `camera.js`
3. **역할 2 (투수·타자 · 수비수·심판·주자)**: `pitcher_batter/{models,uniforms,motion}.js` → `fielders/{parts,catcher,fielders,umpires,runners,index}.js`
4. **역할 3 (게임·연출·UI)**: `game/{rules,effects,uniforms,scoreboard,sign,ui,game,intro,debug,celebration,stats}.js`
5. **메인 WebGL 렌더러**: `common/app.js`

---

## 7. `common/` 공통 엔진 레퍼런스 요약

각 모델 파일은 WebGL 버퍼나 셰이더를 직접 다루지 않고 아래 전역 인터페이스와 노드 규격만 정의하면 `common/app.js`가 자동으로 렌더링합니다. *(세부 변경 이력은 `common/ENGINE_CHANGES.md` 참고)*

### 7.1 핵심 전역 인터페이스
| 전역 항목 | 역할 |
| --- | --- |
| `window.SCENE_MODELS` | 렌더링할 최상위 루트 모델 노드 배열 |
| `window.ACTIVE_CAMERA` | `{ eye, target, up, fov, near, far }` |
| `window.ACTIVE_LIGHTING` | `{ skyColor, ambientLight, mainLightPos, mainLightColor, shadow, pointLights, pointLightRange, fog }` |
| `window.updateBaseballScene(timeSec, dt)` | 매 프레임 렌더링 직전 호출되는 애니메이션·로직 갱신 콜백 |

### 7.2 모델 노드 주요 속성
- **계층 상속 속성**: `position`, `rotation` (`Y → X → Z`, 라디안), `scale`, `visible`, `children`
- **로컬 도형 속성 (비상속)**: `primitive`, `meshOffset`, `meshScale`
- **재질 · 렌더링 속성 (비상속)**: `color` (`0~255`), `texture` (`경로 | HTMLCanvasElement`), `textureVersion`, `emissive`, `specular`, `shininess`, `fog`, `castShadow`, `blend` (`'alpha' | 'add'`), `opacity`

### 7.3 기본 제공 도형 (`window.getPrimitives()`)
| 이름 | 로컬 기준 크기 (`meshScale: 1`) | 주요 용도 |
| --- | --- | --- |
| `'box'` | `1 × 1 × 1` (`-0.5 ~ +0.5`) | 인체 몸통·벨트·신발, 베이스, 스트라이크존, 구조물 |
| `'plane'` | XZ 평면 `1 × 1` (`y = 0`, 법선 `+Y`) | 바닥, 지붕 엠블럼, 회전 데칼 |
| `'quad'` | XY 평면 `1 × 1` (`z = 0`, 법선 `+Z`) | 전광판, 홈런 배너, 팀 선택 로고, 조명 빛 번짐, 유니폼 엠블럼 |
| `'cylinder'` | 반지름 `0.5`, 높이 `1` (`y: -0.5 ~ +0.5`) | 팔·다리, 조명탑 기둥, 우승 시상대 |
| `'sphere'` | 반지름 `1.0` (고밀도, 제공 구 데이터) | 야구공, 선수 머리 |
| `'sphereMedium'` | 반지름 `1.0` (12×8 경량 구) | 관절, 손, 모자, 글러브, 원거리 태양 |
| `'sphereLow'` | 반지름 `1.0` (8×6 초경량 구) | 얼굴 소품, 폭죽 파티클, 원거리 인물 |

### 7.4 `common/` 주요 유틸리티
- **`common/matrix.js`**: `identity`, `multiply`, `multiplyInto`, `translation`, `scaling`, `scalingXYZ`, `rotationX`, `rotationY`, `rotationZ`, `perspective`, `lookAt`, `dot`, `cross`, `normalize`, `lerpVec3`, `addVec3`, `subVec3`, `scaleVec3`, `clamp`, `smoothstep`, `DEG`, `nowSec`
- **`common/texture_utils.js`**: `window.TEXTURE_UTILS.tintTexture(path, color)` — 원본 이미지 로드 후 팀 색상 곱셈 합성 Canvas 캐싱
- **`common/app.js`**: `findNodeById(rootNode, targetId)` — 모델 트리 재귀 탐색 유틸리티
