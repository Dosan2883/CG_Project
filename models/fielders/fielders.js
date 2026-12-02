'use strict';

// 3~4단계: 야수 모델과 관절 모션. 씬 등록/FIELDERS 연결은 통합 진입점의 역할이다.
(function () {
  const parts = window.FIELDER_PARTS;
  const { DEG, makeHumanoid, makeGlove, snapshotPose, restorePose, groundFeet } = parts;
  const nowSec = () => performance.now() / 1000;
  const clamp01 = (n) => Math.min(1, Math.max(0, n));
  const ease = (n) => { const t = clamp01(n); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const faceHome = (p) => Math.atan2(p[0], p[2]);
  const dirAt = (angle, radius) => [Math.sin(angle * DEG) * radius, 0, -Math.cos(angle * DEG) * radius];

  // 기존 수비 위치와 key/name/pos/node 계약을 유지한다.
  const FIELD_SPOTS = [
    { key: 'first', name: '1루수', pos: dirAt(38, 30) },
    { key: 'second', name: '2루수', pos: dirAt(14, 37) },
    { key: 'short', name: '유격수', pos: dirAt(-14, 37) },
    { key: 'third', name: '3루수', pos: dirAt(-38, 30) },
    { key: 'left', name: '좌익수', pos: dirAt(-28, 76) },
    { key: 'center', name: '중견수', pos: dirAt(0, 84) },
    { key: 'right', name: '우익수', pos: dirAt(28, 76) },
  ];

  function setReady(person, outfield) {
    const j = person.joints;
    const flex = (outfield ? 12 : 28) * DEG;
    j.pelvis.position = [0, outfield ? 0.86 : 0.80, 0];
    j.pelvis.rotation = [0, 0, 0];
    j.torso.rotation = [(outfield ? 10 : 20) * DEG, 0, 0];
    j.neck.rotation = [-j.torso.rotation[0] * 0.7, 0, 0];
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      j[`hip${side}`].rotation = [-flex * 0.5, sign * 0.12, sign * (outfield ? 0.10 : 0.22)];
      j[`knee${side}`].rotation = [flex, 0, 0];
      j[`shoe${side}`].rotation = [-flex * 0.5, 0, 0];
      // 양손은 무릎 앞, 외야수는 팔꿈치를 더 굽혀 글러브를 허리 가까이 둔다.
      j[`shoulder${side}`].rotation = [outfield ? -0.22 : -0.18, 0, sign * -0.14];
      j[`elbow${side}`].rotation = [outfield ? -1.10 : -0.48, 0, 0];
      j[`hand${side}`].rotation = [0.12, side === 'L' ? -0.25 : 0.15, 0];
    }
    // 신발 밑창과 지면을 맞춘다. 다리 길이에 따른 미세 높이 보정을 포함한다.
    groundFeet(person);
  }

  // 덕아웃도 같은 수비수 외형을 사용하되, 포즈와 장면 등록은 호출자가 정한다.
  function makeFielder(id, position, options = {}) {
    const { color = [40, 100, 220], logo = true, detail = 'medium', glove = false, ...rest } = options;
    const node = makeHumanoid(id, position, { color, logo, detail, ...rest });
    if (glove) makeGlove(node, { kind: typeof glove === 'string' ? glove : 'infield' });
    return node;
  }

  const fielders = FIELD_SPOTS.map((spot, index) => {
    const outfield = index >= 4;
    const gloveKind = spot.key === 'first' ? 'first' : outfield ? 'outfield' : 'infield';
    const node = makeFielder(`fielder_${spot.key}`, spot.pos, {
      color: [40, 100, 220], logo: true, detail: outfield ? 'low' : 'medium', glove: gloveKind,
    });
    node.rotation = [0, faceHome(spot.pos), 0];
    const glove = node.glove;
    setReady(node, outfield);
    return {
      ...spot, node, glove, outfield,
      phase: index * 0.91,
      ready: snapshotPose(node),
    };
  });

  let chase = null;

  function setTeam(team) {
    for (const fielder of fielders) parts.wearTeam(fielder.node, team);
  }

  function setTeamColor(color) { setTeam({ color }); }

  function resetFielders() {
    chase = null;
    for (const fielder of fielders) {
      fielder.node.position = [...fielder.pos];
      fielder.node.rotation = [0, faceHome(fielder.pos), 0];
      restorePose(fielder.node, fielder.ready);
    }
  }

  function chaseBall(landing, duration = 1, reach = true) {
    resetFielders();
    let best = fielders[0];
    let bestDistance = Infinity;
    for (const fielder of fielders) {
      const distance = Math.hypot(fielder.pos[0] - landing[0], fielder.pos[2] - landing[2]);
      if (distance < bestDistance) { best = fielder; bestDistance = distance; }
    }
    const to = [landing[0], 0, landing[2]];
    chase = {
      fielder: best, from: [...best.pos], to, start: nowSec(),
      duration: Number.isFinite(duration) ? Math.max(0, duration) : 0,
      reach: Boolean(reach),
    };
    return best.name;
  }

  function idle(fielder, time) {
    restorePose(fielder.node, fielder.ready);
    const breath = Math.sin(time * 1.9 + fielder.phase);
    fielder.node.joints.torso.rotation[0] += breath * 0.015;
    fielder.node.joints.shoulderL.rotation[0] += Math.sin(time * 1.6 + fielder.phase) * 0.018;
    fielder.node.joints.neck.rotation[0] -= breath * 0.008;
  }

  // 경로의 마지막 18%에서 속도를 연속적으로 0까지 줄이면서 정확한 도착점을 유지한다.
  function travelProgress(t) {
    if (t <= 0.82) return t / 0.91;
    const u = (t - 0.82) / 0.18;
    return 0.82 / 0.91 + (0.18 / 0.91) * (u - u * u * 0.5);
  }

  function run(fielder, elapsed, approach) {
    restorePose(fielder.node, fielder.ready);
    parts.applyRunCycle(fielder.node, elapsed, 1 - approach);
  }

  function finishPose(fielder, weight, reached) {
    const j = fielder.node.joints;
    const targets = reached ? {
      torso: [0.16, -0.08, 0], neck: [-0.12, 0.08, 0],
      shoulderL: [-1.38, -0.15, -0.12], elbowL: [-0.38, 0, 0], handL: [0.55, 0.20, 0],
      shoulderR: [-0.58, 0.20, 0.20], elbowR: [-1.12, 0, 0],
      hipL: [-0.18, 0.12, 0.13], hipR: [-0.18, -0.12, -0.13],
      kneeL: [0.36, 0, 0], kneeR: [0.36, 0, 0],
    } : {
      torso: [0.36, 0, 0.035], neck: [0.08, 0, 0],
      shoulderL: [-0.12, 0, -0.10], elbowL: [-0.40, 0, 0], handL: [0.12, 0, 0],
      shoulderR: [-0.10, 0, 0.10], elbowR: [-0.35, 0, 0],
      hipL: [-0.10, 0.10, 0.10], hipR: [-0.10, -0.10, -0.10],
      kneeL: [0.20, 0, 0], kneeR: [0.20, 0, 0],
    };
    for (const [key, rotation] of Object.entries(targets)) {
      j[key].rotation = j[key].rotation.map((value, axis) => mix(value, rotation[axis], weight));
    }
    groundFeet(fielder.node);
  }

  function update(timeSec = nowSec()) {
    const now = Number.isFinite(timeSec) ? timeSec : nowSec();
    for (const fielder of fielders) {
      if (!chase || chase.fielder !== fielder) idle(fielder, now);
    }
    if (!chase) return;
    const { fielder, from, to, start, duration, reach } = chase;
    const elapsed = Math.max(0, now - start);
    const t = duration > 0 ? clamp01(elapsed / duration) : 1;
    const approach = ease((t - 0.82) / 0.18);
    const progress = travelProgress(t) * (reach ? 1 : 0.55);
    fielder.node.position = [mix(from[0], to[0], progress), 0, mix(from[2], to[2], progress)];
    if (Math.hypot(to[0] - from[0], to[2] - from[2]) > 0.0001) {
      fielder.node.rotation[1] = Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
    }
    run(fielder, elapsed, approach);
    if (approach > 0) finishPose(fielder, approach, reach);
    // t=1에서는 시간에 따라 흔들리지 않는 포구/실패 포즈를 계속 유지한다.
  }

  window.FIELDER_DEFENSE = { fielders, makeFielder, setTeam, setTeamColor, chaseBall, resetFielders, update };
})();
