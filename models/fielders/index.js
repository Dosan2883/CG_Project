'use strict';

// 포수·야수·심판 모듈을 게임 API와 장면에 연결한다.
(function () {
  const P = window.FIELDER_PARTS;
  const C = window.FIELDER_CATCHER;
  const D = window.FIELDER_DEFENSE;
  const U = window.FIELDER_UMPIRES;
  function setTeam(team) { C.setTeam(team); D.setTeam(team); }
  const setTeamColor = (color) => setTeam({ color });

  const { umpire, baseUmpires, callStrike } = U;
  const root = { id: 'fielders_root', children: [...D.fielders.map((f) => f.node), C.node, umpire, ...baseUmpires] };
  (window.SCENE_MODELS ??= []).push(root);

  let caughtBall = null;
  // 타격 판정이 끝난 공만 미트로 넘긴다. 스트라이크존의 타격 좌표는 유지한다.
  function receiveBall() {
    const ball = window.PITCHER_BATTER?.ball;
    if (ball?.visible) caughtBall = { ball, from: [...ball.position], start: nowSec() };
  }
  function resetMitt() { caughtBall = null; C.resetMitt(); }
  function resetPose() {
    C.resetPose(); D.resetFielders(); U.resetPose(); caughtBall = null;
  }
  const previousUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    if (typeof previousUpdate === 'function') previousUpdate(timeSec, dt);
    const now = Number.isFinite(timeSec) ? timeSec : nowSec();
    C.update(now); D.update(now); U.update(now);
    if (caughtBall) {
      const { ball, from, start } = caughtBall;
      if (!ball.visible) caughtBall = null;
      else ball.position = lerpVec3(from, C.getPocketPosition(), P.smoothstep((now - start) / .06));
    }
  };
  window.FIELDERS = { fielders: D.fielders, catcher: C.node, umpire, baseUmpires,
    wearTeam: P.wearTeam, setTeam, setTeamColor, callStrike, resetPose,
    catchAt: C.catchAt, resetMitt, receiveBall, chaseBall: D.chaseBall, resetFielders: D.resetFielders };
  setTeam(window.PITCHER_BATTER?.defaultFieldingTeam ?? { color: [79, 149, 216], cap: [33, 96, 155] });
})();
