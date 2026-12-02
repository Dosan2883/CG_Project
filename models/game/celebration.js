'use strict';

// [역할 3: 게임] 우승 세리머니 — 경기가 끝나고 이긴 팀이 있으면
//   ① 마운드를 덮는 원형 3단 단상이 생기고, 헬멧을 쓴 이긴 팀 선수 9명이 만세 점프
//   ② 경기장 바깥(외야 너머) 하늘에서 폭죽이 계속 터짐 (빛 구슬이 사방으로 퍼지며 떨어지고 사라짐)
//   ③ 카메라를 고정하지 않았으면 홈플레이트 쪽에서 좌우로 천천히 흔들며 단상과 그 너머 폭죽 하늘을 함께 보여 줌
//   무승부면 세리머니 없음. 다시 시작하면 모두 원래대로
(function () {
  const G = window.GAME_CONTROLLER;
  const pb = window.PITCHER_BATTER;
  const F = window.FIELDERS;
  const P = window.FIELDER_PARTS;
  const R = window.FIELDER_RUNNERS;
  if (!G || !F?.makePerson) return;
  const DEG = Math.PI / 180;
  const rand = Math.random; // 연출용 (게임 난수 G.rng와 따로)

  // ------------------------------------------------------------------
  // 1) 단상: 마운드를 통째로 덮는 원형 3단 (웨딩 케이크처럼 위로 갈수록 작은 원기둥)
  //   - 마운드는 반지름 2.74m의 볼록한 흙더미 (stadium_model.js) → 아래 단 반지름 3.1m로 마운드를 다 덮음
  //   - 아래 단은 땅(y = 0)부터 쌓아서 공중에 뜨지 않음
  //   - 선수는 각 단에서 윗단에 덮이지 않은 고리 부분(앞쪽, 홈플레이트 쪽)에만 세움 → 몸이 파묻히지 않음
  //   기본 도형 'cylinder'는 반지름 0.5·높이 1 → meshScale = [지름, 높이, 지름]
  // ------------------------------------------------------------------
  const rubber = window.STADIUM_INFO?.rubber ?? [0, 0.34, -18.44];
  const MOUND_CENTER = [rubber[0], 0, rubber[2] + 0.45]; // 마운드 중심 (투수판보다 0.45m 홈 쪽)
  const TIERS = [ // [반지름, 윗면 높이, 색]
    [3.1, 0.6, [235, 235, 240]],
    [2.1, 1.05, [212, 175, 55]],
    [1.0, 1.5, [235, 235, 240]],
  ];
  const tierTop = (i) => TIERS[i][1];
  const podiumParts = TIERS.map(([r, topY, color], i) => {
    const bottom = i === 0 ? 0 : TIERS[i - 1][1];
    return {
      id: `podium_${i}`, primitive: 'cylinder',
      position: [MOUND_CENTER[0], (bottom + topY) / 2, MOUND_CENTER[2]],
      meshScale: [r * 2, topY - bottom, r * 2],
      color, specular: 0.6, shininess: 24,
    };
  });
  // i단 고리(윗단 바깥 ~ 이 단 가장자리)의 가운데 반지름, 각도 θ(0 = 홈플레이트 쪽 +z)의 자리
  const ringR = (i) => (TIERS[i][0] + (TIERS[i + 1]?.[0] ?? 0)) / 2;
  const onRing = (i, deg) => [
    MOUND_CENTER[0] + Math.sin(deg * DEG) * (i === 2 ? 0 : ringR(i)),
    tierTop(i),
    MOUND_CENTER[2] + Math.cos(deg * DEG) * (i === 2 ? 0 : ringR(i)),
  ];

  // 선수 9명 자리: 맨 위 가운데 1명(주장), 가운데 단 앞쪽 3명, 아래 단 앞쪽 5명 — 모두 홈플레이트 쪽(+z)을 봄
  const SPOTS = [
    onRing(2, 0),
    onRing(1, -45), onRing(1, 0), onRing(1, 45),
    onRing(0, -76), onRing(0, -38), onRing(0, 0), onRing(0, 38), onRing(0, 76),
  ];
  // 양팔을 머리 바깥으로 들어 올린 접지 자세를 두 점프 구간의 공통 경계로 쓴다.
  function readyChampion(person) {
    const j = person.joints;
    j.torso.rotation = [4 * DEG, 0, 0];
    j.neck.rotation = [-6 * DEG, 0, 0];
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      j[`hip${side}`].rotation = [-10 * DEG, 0, sign * 10 * DEG];
      j[`knee${side}`].rotation = [20 * DEG, 0, 0];
      j[`shoulder${side}`].rotation = [12 * DEG, 0, sign * (144 * DEG + person.spread)];
      j[`elbow${side}`].rotation = [-18 * DEG, 0, 0];
    }
    P.groundFeet(person);
  }

  const players = SPOTS.map((pos, i) => {
    // 공용 주자 모듈이 없는 독립 실행 환경은 기존 경량 모델을 사용한다.
    const person = typeof R?.makeRunner === 'function' && P
      ? R.makeRunner(`champion_${i}`, pos, { detail: 'medium', logo: true, earflaps: 'both' })
      : F.makePerson(`champion_${i}`, pos, { logo: true });
    person.rotation = [0, Math.PI, 0]; // 몸 앞(로컬 −z)이 홈플레이트 쪽(+z)을 보게
    person.baseY = pos[1];
    person.basePosition = [...pos];
    person.phase = rand(); // 주기 비율. 선수별 박자를 조금씩 다르게 한다.
    person.jumpHeight = i === 0 ? .62 : i < 4 ? .54 + rand() * .04 : .50 + rand() * .06;
    person.speed = i === 0 ? 1.48 : i < 4 ? 1.38 + rand() * .14 : 1.35 + rand() * .20;
    person.spread = (i === 0 ? 4 : (rand() * 2 - 1) * (i < 4 ? 5 : 6)) * DEG;
    if (person.joints && P) {
      readyChampion(person);
      person.basePose = P.snapshotPose(person);
    }
    return person;
  });
  const podiumRoot = { id: 'celebration_podium', visible: false, children: [...podiumParts, ...players] };

  function resetChampion(person) {
    person.position = [...person.basePosition];
    person.rotation = [0, Math.PI, 0];
    if (person.basePose) P.restorePose(person, person.basePose);
  }

  function poseChampionJump(person, timeSec) {
    if (!person.basePose) {
      person.position[1] = person.baseY + Math.abs(Math.sin(timeSec * 5 + person.phase * Math.PI * 2)) * .55;
      return;
    }
    resetChampion(person);
    const j = person.joints;
    const cycle = ((timeSec * person.speed + person.phase) % 1 + 1) % 1;
    if (cycle < .24) {
      const u = cycle / .24;
      // 양끝에서 변화 속도도 0이 되도록 착지 흡수와 도약 반동을 연결한다.
      const squash = Math.sin(u * Math.PI) ** 2;
      j.torso.rotation = [(4 + 10 * squash) * DEG, 0, 0];
      j.neck.rotation = [(-6 - 6 * squash) * DEG, 0, 0];
      for (const [side, sign] of [['L', 1], ['R', -1]]) {
        j[`hip${side}`].rotation = [(-10 - 22 * squash) * DEG, 0, sign * 10 * DEG];
        j[`knee${side}`].rotation = [(20 + 42 * squash) * DEG, 0, 0];
        j[`shoulder${side}`].rotation = [12 * DEG, 0, sign * ((144 - 12 * squash) * DEG + person.spread)];
        j[`elbow${side}`].rotation = [(-18 - 16 * squash) * DEG, 0, 0];
      }
      // 무릎 굴곡에 맞춰 골반을 낮추고 신발은 단상 윗면에 고정한다.
      P.groundFeet(person);
      return;
    }

    const u = (cycle - .24) / .76;
    const air = 4 * u * (1 - u);
    person.position[1] = person.baseY + air * person.jumpHeight;
    // 공중 목표각을 공통 경계 자세에 섞어 착지·도약 프레임의 각도 차이를 없앤다.
    j.torso.rotation = [(4 - 14 * air) * DEG, 0,
      Math.sin(timeSec * 3.2 + person.phase * Math.PI * 2) * 4 * DEG * air];
    j.neck.rotation = [(-6 - 6 * air) * DEG, 0, 0];
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      j[`hip${side}`].rotation = [(-10 - 4 * air) * DEG, 0, sign * (10 + 6 * air) * DEG];
      j[`knee${side}`].rotation = [(20 + 14 * air) * DEG, 0, 0];
      j[`shoulder${side}`].rotation = [12 * DEG * (1 - .35 * air), 0,
        sign * ((144 + 20 * air) * DEG + person.spread)];
      j[`elbow${side}`].rotation = [(-18 + 14 * air) * DEG, 0, 0];
      // 골반은 공중에서 접지 보정하지 않고, 발끝만 아래로 뻗는다.
      P.aimWorld(person, j[`shoe${side}`], [18 * DEG * air, person.rotation[1] + Math.PI, 0]);
    }
  }

  // ------------------------------------------------------------------
  // 2) 폭죽: 빛 구슬(더하기 블렌딩) 묶음을 미리 만들어 두고 돌려 씀
  //   터질 때: 경기장 바깥 하늘의 한 점에서 구슬 40개가 사방으로 퍼짐 → 중력으로 떨어지며 점점 투명해짐
  // ------------------------------------------------------------------
  const FIREWORK_COLORS = [[255, 90, 90], [255, 210, 70], [90, 200, 255], [150, 255, 120], [255, 130, 230], [255, 255, 255]];
  const POOL_SIZE = 320;
  const pool = Array.from({ length: POOL_SIZE }, (_, i) => ({
    node: {
      id: `firework_${i}`, primitive: 'sphereLow', position: [0, -100, 0], meshScale: 2.2,
      color: FIREWORK_COLORS[0], emissive: true, blend: 'add', fog: false, castShadow: false, visible: false, opacity: 1,
    },
    vel: [0, 0, 0], life: 0, age: 0,
  }));
  const fireworkRoot = { id: 'celebration_fireworks', children: pool.map((p) => p.node) };
  const STADIUM_CENTER = [0, 0, -45];
  const GRAVITY = 6;

  // 터지는 곳: 외야 너머(중견수 방향 기준 ±75°) 경기장 바깥 하늘 → 홈 쪽 카메라들에서 잘 보임
  function burst() {
    const a = (rand() * 150 - 75) * DEG;
    const r = 170 + rand() * 50;
    const origin = [STADIUM_CENTER[0] + Math.sin(a) * r, 50 + rand() * 50, STADIUM_CENTER[2] - Math.cos(a) * r];
    const color = FIREWORK_COLORS[Math.floor(rand() * FIREWORK_COLORS.length)];
    const speed = 20 + rand() * 12;
    let count = 0;
    for (const p of pool) {
      if (p.node.visible) continue;
      // 구 표면에 고르게 퍼지는 방향
      const u = rand() * 2 - 1, t = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      p.vel = [s * Math.cos(t) * speed, u * speed, s * Math.sin(t) * speed];
      p.node.position = [...origin];
      p.node.color = color;
      p.node.visible = true;
      p.node.opacity = 1;
      p.age = 0;
      p.life = 1.6 + rand() * 1.0;
      if (++count >= 40) break;
    }
    pop(r);
  }

  // 폭죽 터지는 소리: 짧은 노이즈를 걸러서 "펑" (멀수록 작게)
  let audioCtx = null;
  function pop(distance) {
    try {
      audioCtx = audioCtx ?? new (window.AudioContext || window.webkitAudioContext)();
      const ctx = audioCtx, now = ctx.currentTime, len = Math.floor(ctx.sampleRate * 0.6);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (rand() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      const gain = ctx.createGain();
      gain.gain.value = Math.min(0.6, 60 / distance);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
    } catch (error) { /* 소리는 없어도 됨 */ }
  }

  window.SCENE_MODELS = window.SCENE_MODELS ?? [];
  window.SCENE_MODELS.push(podiumRoot, fireworkRoot);

  // ------------------------------------------------------------------
  // 3) 시작 / 끝
  // ------------------------------------------------------------------
  let active = false;
  let nextBurst = 0;
  let camAngle = 0;
  let lastTeamKey = null;
  let startedAt = null;
  let lastTime = null;
  let runnerVisibility = null;

  // 경기장에 있던 사람들을 잠시 숨김: 야수·포수(미트)·심판 4명(fielders/index.js), 투수·타자, 덕아웃 감독·벤치 선수
  //   → 그라운드에는 단상 위 이긴 팀만 남음
  const findRoot = (id) => (window.SCENE_MODELS ?? []).find((n) => n.id === id);
  function setFieldPlayersVisible(on) {
    for (const id of ['fielders_root', 'dugout_people']) {
      const root = findRoot(id);
      if (root) root.visible = on;
    }
    if (pb?.pitcher) pb.pitcher.visible = on;
    if (pb?.batter) pb.batter.visible = on;
    // 디버그 우승 버튼도 경기 중 루 점유 상태를 잃지 않고 주자들을 숨겼다가 복구한다.
    if (!on) {
      runnerVisibility ??= (R?.runnerNodes ?? []).map((node) => [node, node.visible]);
      for (const [node] of runnerVisibility) node.visible = false;
    } else if (runnerVisibility) {
      for (const [node, visible] of runnerVisibility) node.visible = visible;
      runnerVisibility = null;
    }
  }

  function celebrate(teamKey) {
    const team = G.TEAMS[teamKey];
    if (!team) return;
    if (lastTeamKey !== teamKey) {
      for (const p of players) F.wearTeam(p, team);
      lastTeamKey = teamKey;
    }
    for (const p of players) resetChampion(p);
    for (const p of pool) p.node.visible = false;
    podiumRoot.visible = true;
    setFieldPlayersVisible(false);
    active = true;
    nextBurst = 0;
    camAngle = 0;
    startedAt = lastTime = null;
  }

  function stopCelebration() {
    active = false;
    podiumRoot.visible = false;
    for (const p of pool) p.node.visible = false;
    setFieldPlayersVisible(true);
    for (const p of players) resetChampion(p);
    startedAt = lastTime = null;
    nextBurst = camAngle = 0;
  }

  // ------------------------------------------------------------------
  // 4) 매 프레임
  // ------------------------------------------------------------------
  function update(timeSec) {
    if (!active) return;
    if (!Number.isFinite(timeSec)) timeSec = performance.now() / 1000;
    const dt = lastTime == null ? 0 : Math.min(0.1, Math.max(0, timeSec - lastTime));
    lastTime = timeSec;
    startedAt ??= timeSec;

    // 폭죽 구슬 움직이기. 비활성 상태에서는 파티클·선수 갱신을 모두 건너뛴다.
    for (const p of pool) {
      if (!p.node.visible) continue;
      p.age += dt;
      if (p.age >= p.life) { p.node.visible = false; continue; }
      p.vel[1] -= GRAVITY * dt;
      for (let i = 0; i < 3; i++) p.vel[i] *= 1 - 0.6 * dt; // 공기 저항
      p.node.position = p.node.position.map((v, i) => v + p.vel[i] * dt);
      p.node.opacity = 1 - p.age / p.life;
    }

    // 새 폭죽: 0.35~0.9초마다
    if (timeSec >= nextBurst) {
      burst();
      nextBurst = timeSec + 0.35 + rand() * 0.55;
    }

    // 선수마다 다른 높이·속도·위상으로 웅크림 → 공중 만세 → 착지를 반복한다.
    for (const p of players) poseChampionJump(p, Math.max(0, timeSec - startedAt));

    // 카메라: 고정하지 않았으면 단상 앞(홈플레이트 쪽)에서 좌우 ±35°로 천천히 흔들며,
    //   단상 너머 외야 하늘을 바라봄 → 단상 위 선수들(화면 아래)과 폭죽(화면 위)이 함께 보임
    if (!window.isCameraLocked?.() && !window.isCameraFollowing?.()) {
      camAngle += dt;
      const sway = Math.sin(camAngle * 0.25) * 35 * DEG;
      const cam = window.ACTIVE_CAMERA;
      const R = 26, H = 8;
      cam.eye = [rubber[0] + Math.sin(sway) * R, H, rubber[2] + Math.cos(sway) * R];
      cam.target = [rubber[0], 9, rubber[2] - 25];
      cam.fov = 62 * DEG;
    }
  }

  const prevUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    if (typeof prevUpdate === 'function') prevUpdate(timeSec, dt);
    update(timeSec);
  };

  Object.assign(G, { celebrate, stopCelebration });
})();
