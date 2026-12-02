'use strict';

// 루 점유 표시는 게임이 결정하고, 관절 주자의 외형과 대기 모션만 관리한다.
(function () {
  const P = window.FIELDER_PARTS;
  const { DEG, makeHumanoid, makeHelmet, snapshotPose, restorePose, groundFeet } = P;
  const info = window.STADIUM_INFO ?? {};
  const home = info.home ?? [0, 0, 0];
  const rubber = info.rubber ?? [0, .34, -18.44];
  const bases = [
    info.bases?.first ?? [19.4, 0, -19.4],
    info.bases?.second ?? [0, 0, -38.8],
    info.bases?.third ?? [-19.4, 0, -19.4],
  ];
  const nowSec = () => performance.now() / 1000;

  // 루 주자와 우승 단상 선수가 공유하는 외형 조립. 배치·포즈·장면 등록은 호출자가 담당한다.
  function makeRunner(id, position, options = {}) {
    const { detail = 'medium', logo = true, earflaps = 'both', ...rest } = options;
    const node = makeHumanoid(id, position, {
      detail, logo, cap: false,
      jerseyPath: 'textures/batter_uniform.png', pantsTexture: 'textures/batter_pants.png',
      ...rest,
    });
    makeHelmet(node, { earflaps, logo });
    return node;
  }

  function leadPosition(base, index) {
    const next = bases[index + 1] ?? home;
    const dx = next[0] - base[0], dz = next[2] - base[2];
    const distance = Math.max(.0001, Math.hypot(dx, dz));
    const position = [base[0] + dx / distance * 1.3, base[1] ?? 0, base[2] + dz / distance * 1.3];
    if (index === 2) {
      // 3루 주자는 타구 진행선과 겹치지 않게 홈 방향 파울라인 바깥에 선다.
      position[0] -= dz / distance * .35;
      position[2] += dx / distance * .35;
    }
    return position;
  }

  function setReady(node) {
    const j = node.joints;
    const flex = 24 * DEG;
    j.pelvis.position = [0, .83, 0];
    j.torso.rotation = [18 * DEG, 0, 0];
    j.neck.rotation = [-14 * DEG, 0, 0];
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      j[`hip${side}`].rotation = [-flex / 2, sign * .08, sign * .16];
      j[`knee${side}`].rotation = [flex, 0, 0];
      j[`shoulder${side}`].rotation = [-.12, 0, -sign * .10];
      j[`elbow${side}`].rotation = [-65 * DEG, 0, 0];
      j[`hand${side}`].rotation = [.08, sign * .12, 0];
    }
    groundFeet(node);
  }

  const runners = bases.map((base, index) => {
    const position = leadPosition(base, index);
    const node = makeRunner(`runner_${index}`, position);
    const target = index === 2 ? home : rubber;
    const yaw = Math.atan2(position[0] - target[0], position[2] - target[2]);
    node.rotation = [0, yaw, 0];
    node.visible = false;
    setReady(node);
    return { node, position, yaw, ready: snapshotPose(node), phase: index * 1.37 };
  });
  const runnerNodes = runners.map(({ node }) => node);
  let teamSignature = null;

  // 객체 참조 대신 팔레트·엠블럼 값으로 비교하여 반복 렌더의 틴트 작업을 막는다.
  function showRunners(occupied = [], team = null) {
    if (team) {
      const signature = JSON.stringify([team.color, team.cap ?? team.color, team.mark ?? null, team.markAspect ?? 1]);
      if (signature !== teamSignature) {
        teamSignature = signature;
        for (const { node } of runners) P.wearTeam(node, team);
      }
    }
    runners.forEach(({ node, ready }, index) => {
      const visible = Boolean(team && occupied?.[index]);
      if (visible !== node.visible) restorePose(node, ready);
      node.visible = visible;
    });
  }

  function resetPose() {
    for (const runner of runners) {
      runner.node.position = [...runner.position];
      runner.node.rotation = [0, runner.yaw, 0];
      restorePose(runner.node, runner.ready);
    }
  }

  function update(timeSec = nowSec()) {
    const now = Number.isFinite(timeSec) ? timeSec : nowSec();
    for (const { node, ready, phase } of runners) {
      if (!node.visible) continue;
      restorePose(node, ready);
      const j = node.joints;
      const breath = Math.sin(now * 1.8 + phase);
      const weight = Math.sin(now * .85 + phase);
      j.pelvis.position[0] += weight * .009;
      j.torso.rotation[0] += breath * .012;
      j.torso.rotation[2] += weight * .008;
      j.neck.rotation[0] -= breath * .009;
      j.neck.rotation[2] -= weight * .006;
      j.shoulderL.rotation[0] += breath * .008;
      j.shoulderR.rotation[0] += breath * .008;
      // 하체 회전과 높이는 접지된 ready 포즈 그대로이므로 접지를 다시 풀지 않는다.
    }
  }

  window.FIELDER_RUNNERS = { runnerNodes, makeRunner, showRunners, update, resetPose };
})();
