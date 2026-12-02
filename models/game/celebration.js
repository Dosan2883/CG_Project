'use strict';

// [역할 3: 게임] 우승 세리머니 — 경기가 끝나고 이긴 팀이 있으면
//   ① 마운드를 덮는 원형 3단 단상이 생기고, 이긴 팀 선수 9명이 단상 위에서 번갈아 점프
//   ② 경기장 바깥(외야 너머) 하늘에서 폭죽이 계속 터짐 (빛 구슬이 사방으로 퍼지며 떨어지고 사라짐)
//   ③ 카메라를 고정하지 않았으면 홈플레이트 쪽에서 좌우로 천천히 흔들며 단상과 그 너머 폭죽 하늘을 함께 보여 줌
//   무승부면 세리머니 없음. 다시 시작하면 모두 원래대로
(function () {
  const G = window.GAME_CONTROLLER;
  const pb = window.PITCHER_BATTER;
  const F = window.FIELDERS;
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
  const players = SPOTS.map((pos, i) => {
    const person = F.makePerson(`champion_${i}`, pos, { logo: true });
    person.rotation = [0, Math.PI, 0]; // 몸 앞(로컬 −z)이 홈플레이트 쪽(+z)을 보게
    person.baseY = pos[1];
    person.phase = rand() * Math.PI * 2; // 점프 박자를 조금씩 다르게
    return person;
  });
  const podiumRoot = { id: 'celebration_podium', visible: false, children: [...podiumParts, ...players] };

  // ------------------------------------------------------------------
  // 2) 폭죽: 빛 구슬(더하기 블렌딩) 묶음을 미리 만들어 두고 돌려 씀
  //   터질 때: 경기장 바깥 하늘의 한 점에서 구슬 40개가 사방으로 퍼짐 → 중력으로 떨어지며 점점 투명해짐
  // ------------------------------------------------------------------
  const FIREWORK_COLORS = [[255, 90, 90], [255, 210, 70], [90, 200, 255], [150, 255, 120], [255, 130, 230], [255, 255, 255]];
  const POOL_SIZE = 320;
  const pool = Array.from({ length: POOL_SIZE }, (_, i) => ({
    node: {
      id: `firework_${i}`, primitive: 'sphere', position: [0, -100, 0], meshScale: 2.2,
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
  }

  function celebrate(teamKey) {
    const team = G.TEAMS[teamKey];
    if (!team) return;
    for (const p of players) F.wearTeam(p, team);
    podiumRoot.visible = true;
    setFieldPlayersVisible(false);
    active = true;
    nextBurst = 0;
    camAngle = 0;
  }

  function stopCelebration() {
    active = false;
    podiumRoot.visible = false;
    for (const p of pool) p.node.visible = false;
    setFieldPlayersVisible(true);
    for (const p of players) p.position[1] = p.baseY;
  }

  // ------------------------------------------------------------------
  // 4) 매 프레임
  // ------------------------------------------------------------------
  let lastTime = null;
  function update(timeSec) {
    const dt = lastTime == null ? 0 : Math.min(0.1, timeSec - lastTime);
    lastTime = timeSec;

    // 폭죽 구슬 움직이기 (세리머니가 끝나도 이미 터진 것은 마저 떨어짐)
    for (const p of pool) {
      if (!p.node.visible) continue;
      p.age += dt;
      if (p.age >= p.life) { p.node.visible = false; continue; }
      p.vel[1] -= GRAVITY * dt;
      for (let i = 0; i < 3; i++) p.vel[i] *= 1 - 0.6 * dt; // 공기 저항
      p.node.position = p.node.position.map((v, i) => v + p.vel[i] * dt);
      p.node.opacity = 1 - p.age / p.life;
    }
    if (!active) return;

    // 새 폭죽: 0.35~0.9초마다
    if (timeSec >= nextBurst) {
      burst();
      nextBurst = timeSec + 0.35 + rand() * 0.55;
    }

    // 선수 점프: 바닥에서 위로만 (|sin|), 사람마다 박자가 조금씩 다름
    for (const p of players) {
      p.position[1] = p.baseY + Math.abs(Math.sin(timeSec * 5 + p.phase)) * 0.55;
    }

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
