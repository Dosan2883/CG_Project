'use strict';

// 포수·야수 모듈을 기존 게임 API에 연결한다. 벤치·심판은 경량 프로필을 유지한다.
(function () {
  const P = window.FIELDER_PARTS;
  const C = window.FIELDER_CATCHER;
  const D = window.FIELDER_DEFENSE;
  const nowSec = () => performance.now() / 1000;
  const dirAt = (degrees, radius) => [Math.sin(degrees * P.DEG) * radius, 0, -Math.cos(degrees * P.DEG) * radius];
  const DECAL = {
    positions: new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    texCoords: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
  const decal = (id, position, height) => ({
    id, primitive: DECAL, position, rotation: [0, Math.PI, 0], meshScale: [height, height, 1], decalHeight: height,
    color: [255, 255, 255], blend: 'alpha', castShadow: false, visible: false,
  });

  // 덕아웃·우승 단상·심판용 인물: 기존 호출 규약과 -Z 정면을 유지한다.
  function makePerson(id, position, { color = [40, 100, 220], height = 1.8, width = .55, depth = .38, crouch = false, logo = false } = {}) {
    const bodyH = crouch ? .85 : height - .36;
    const bodyY = crouch ? .55 : bodyH / 2, headY = crouch ? 1.1 : bodyH + .18;
    const body = { id: `${id}_body`, primitive: 'box', meshOffset: [0, bodyY, 0], meshScale: [width, bodyH, depth], color };
    const head = { id: `${id}_head`, primitive: 'sphere', position: [0, headY, 0], meshScale: .17, color: [235, 195, 160] };
    const cap = { id: `${id}_cap`, primitive: 'sphere', position: [0, headY + .07, 0], meshScale: [.18, .1, .18], color };
    const chestY = bodyY + bodyH * .18, chestH = Math.min(width * .55, bodyH * .35);
    const decals = logo ? [decal(`${id}_chest_logo`, [0, chestY, -(depth / 2 + .006)], chestH),
      decal(`${id}_cap_logo`, [0, headY + .09, -.19], .1)] : [];
    const patches = logo ? [
      { ...decal(`${id}_chest_patch`, [0, chestY, -(depth / 2 + .003)], chestH * 1.25), color: [245, 245, 245], blend: undefined },
      { ...decal(`${id}_cap_patch`, [0, headY + .09, -.187], .12), color: [245, 245, 245], blend: undefined },
    ] : [];
    return { id, position: [...position], rotation: [0, Math.atan2(position[0], position[2]), 0],
      children: [body, head, cap, ...patches, ...decals], body, cap, decals, patches };
  }
  function wearTeam(person, team, bodyColor) {
    if (person.outfit) { P.wearTeam(person, team, bodyColor); return; }
    person.body.color = bodyColor ?? team.color;
    person.cap.color = team.cap ?? team.color;
    for (const patch of person.patches) patch.visible = Boolean(team.mark);
    for (const logo of person.decals) {
      logo.texture = team.mark; logo.visible = Boolean(team.mark);
      logo.meshScale = [logo.decalHeight * (team.markAspect ?? 1), logo.decalHeight, 1];
    }
  }
  function setTeam(team) { C.setTeam(team); D.setTeam(team); }
  const setTeamColor = (color) => setTeam({ color });

  const umpire = makePerson('umpire', [0, 0, 2.05], { color: [25, 25, 30], height: 1.82 });
  umpire.rotation[1] = 0; umpire.cap.color = [15, 15, 18];
  const umpireArm = { id: 'umpire_arm', position: [.33, 1.38, 0], rotation: [0, 0, 0], children: [
    { id: 'umpire_arm_mesh', primitive: 'box', meshOffset: [0, -.3, 0], meshScale: [.13, .6, .13], color: [25, 25, 30] },
  ] };
  umpire.children.push(umpireArm);
  const baseUmpires = [
    { key: 'first', pos: dirAt(49, 31) }, { key: 'second', pos: dirAt(6, 44) }, { key: 'third', pos: dirAt(-49, 31) },
  ].map(({ key, pos }) => {
    const person = makePerson(`umpire_${key}`, pos, { color: [25, 25, 30], height: 1.82 });
    person.cap.color = [15, 15, 18]; return person;
  });
  const root = { id: 'fielders_root', children: [...D.fielders.map((f) => f.node), C.node, umpire, ...baseUmpires] };
  (window.SCENE_MODELS ??= []).push(root);

  let armRaise = null, caughtBall = null;
  function callStrike() { armRaise = { start: nowSec() }; }
  // 타격 판정이 끝난 공만 미트로 넘긴다. 스트라이크존의 타격 좌표는 유지한다.
  function receiveBall() {
    const ball = window.PITCHER_BATTER?.ball;
    if (ball?.visible) caughtBall = { ball, from: [...ball.position], start: nowSec() };
  }
  function resetMitt() { caughtBall = null; C.resetMitt(); }
  function resetPose() {
    C.resetPose(); D.resetFielders(); caughtBall = null; armRaise = null; umpireArm.rotation[2] = 0;
  }
  const previousUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    if (typeof previousUpdate === 'function') previousUpdate(timeSec, dt);
    const now = Number.isFinite(timeSec) ? timeSec : nowSec();
    C.update(now); D.update(now);
    if (caughtBall) {
      const { ball, from, start } = caughtBall;
      if (!ball.visible) caughtBall = null;
      else ball.position = lerpVec3(from, C.getPocketPosition(), P.smoothstep((now - start) / .06));
    }
    if (armRaise) {
      const elapsed = Math.max(0, now - armRaise.start);
      const up = elapsed < .15 ? elapsed / .15 : elapsed < .85 ? 1 : Math.max(0, 1 - (elapsed - .85) / .3);
      umpireArm.rotation[2] = up * 150 * P.DEG;
      if (elapsed >= 1.2) { armRaise = null; umpireArm.rotation[2] = 0; }
    }
  };
  window.FIELDERS = { root, fielders: D.fielders, catcher: C.node, mitt: C.mitt, umpire, baseUmpires,
    makePerson, wearTeam, setTeam, setTeamColor, callStrike, resetPose,
    catchAt: C.catchAt, resetMitt, receiveBall, chaseBall: D.chaseBall, resetFielders: D.resetFielders };
  setTeam(window.PITCHER_BATTER?.defaultFieldingTeam ?? { color: [79, 149, 216], cap: [33, 96, 155] });
})();
