'use strict';

// [역할 2] 투구와 타격 모션. 그립과 발 위치를 먼저 정하고 각 관절을 맞춘다.
(function () {
  const pb = window.PITCHER_BATTER;
  const { pitcher, batter, ball, ballStart, pitcherJoints, batterJoints } = pb;
  const PITCH_DURATION = 0.55;
  const PITCH_ARC = 0.45;
  const DEFAULT_WINDUP = 1.05;
  const HAND_BREAK = 0.45;
  const FOOT_PLANT = 0.76;
  const ARM_LAYBACK = 0.89;
  const FIELDING_HOLD_END = 0.64;
  const RECOVERY_END = 1.10;
  const SWING_DURATION = 0.30;
  const CONTACT_FRACTION = 0.4;
  const SWING_LEAD = SWING_DURATION * CONTACT_FRACTION;
  const SWEET_SPOT = 0.66; // 오른손 그립에서 배트 배럴의 임팩트 지점까지 (m)
  const SECOND_GRIP = 0.085;
  const PITCHER_TORSO_HEIGHT = pitcherJoints.torso.position[1];
  let windup = null, delivery = null, flight = null, swing = null;
  let idleSince = 0;

  const nowSec = () => performance.now() / 1000;
  const clamp = (n, min = 0, max = 1) => Math.min(max, Math.max(min, n));
  const ease = (t) => { const n = clamp(t); return n * n * (3 - 2 * n); };
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, s) => a.map((v) => v * s);

  function orientation(node) {
    const [rx, ry, rz] = node.rotation ?? [0, 0, 0];
    let matrix = identity();
    if (ry) matrix = multiply(matrix, rotationY(ry));
    if (rx) matrix = multiply(matrix, rotationX(rx));
    if (rz) matrix = multiply(matrix, rotationZ(rz));
    return matrix;
  }

  function jointMatrix(node) {
    const [x, y, z] = node.position ?? [0, 0, 0];
    const rotation = orientation(node);
    return (x || y || z) ? multiply(translation(x, y, z), rotation) : rotation;
  }

  // 방향 벡터는 평행 이동을 제외한 회전 성분의 전치로 역변환한다.
  function inverseDirection(matrix, vector) {
    return [
      dot(matrix.subarray(0, 3), vector),
      dot(matrix.subarray(4, 7), vector),
      dot(matrix.subarray(8, 11), vector),
    ];
  }

  function direction(matrix, [x, y, z]) {
    return [
      matrix[0] * x + matrix[4] * y + matrix[8] * z,
      matrix[1] * x + matrix[5] * y + matrix[9] * z,
      matrix[2] * x + matrix[6] * y + matrix[10] * z,
    ];
  }

  function relativeRotation(parent, desired) {
    const x = inverseDirection(parent, desired.subarray(0, 3));
    const y = inverseDirection(parent, desired.subarray(4, 7));
    const z = inverseDirection(parent, desired.subarray(8, 11));
    return [Math.asin(clamp(-z[1], -1, 1)), Math.atan2(z[0], z[2]), Math.atan2(x[1], y[1])];
  }

  function aimDown([x, y, z]) {
    return [Math.atan2(-z, -y), 0, Math.asin(clamp(x, -1, 1))];
  }

  // 뼈 길이를 유지한 채 어깨/팔꿈치 또는 고관절/무릎을 목표점에 맞춘다.
  // bend는 팔꿈치나 무릎이 굽는 방향이고, 반환값은 마지막 관절의 부모 기준 회전이다.
  function placeLimb(upper, lower, end, target, bend) {
    const offset = sub(target, upper.position);
    const rawDistance = Math.hypot(...offset);
    const axis = rawDistance > 0.0001 ? normalize(offset) : [0, -1, 0];
    const a = -lower.position[1], b = -end.position[1];
    const distance = clamp(rawDistance, Math.abs(a - b) + 0.0001, a + b - 0.0001);
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    let pole = sub(bend, scale(axis, dot(bend, axis)));
    if (Math.hypot(...pole) < 0.0001) pole = cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
    const elbow = add(scale(axis, along), scale(normalize(pole), Math.sqrt(Math.max(0, a * a - along * along))));
    upper.rotation = aimDown(normalize(elbow));
    const upperRotation = orientation(upper);
    const lowerDirection = normalize(sub(scale(axis, distance), elbow));
    lower.rotation = aimDown(inverseDirection(upperRotation, lowerDirection));
    return multiply(upperRotation, orientation(lower));
  }

  // 발과 타자의 양손은 루트 기준, 투수의 양손은 흉부 기준으로 움직인다.
  function applyBody(j, pose) {
    j.pelvis.position = pose.pelvis;
    j.pelvis.rotation = pose.pelvisRot ?? [0, pose.yaw, 0];
    j.torso.rotation = pose.torso;
    const pelvisMatrix = jointMatrix(j.pelvis);
    const chestMatrix = multiply(pelvisMatrix, jointMatrix(j.torso));
    const pelvisOrigin = pelvisMatrix.subarray(12, 15);
    const chestOrigin = chestMatrix.subarray(12, 15);

    for (const [side, foot, fallbackYaw] of [['L', pose.footL, 0.13], ['R', pose.footR, -0.15]]) {
      const footRot = pose[`footRot${side}`];
      const desired = footRot ? orientation({ rotation: footRot }) : rotationY(fallbackYaw);
      const kneeBend = pose[`kneeBend${side}`] ?? [0, 0, 1];
      const leg = placeLimb(j[`hip${side}`], j[`knee${side}`], j[`shoe${side}`],
        inverseDirection(pelvisMatrix, sub(foot, pelvisOrigin)), inverseDirection(pelvisMatrix, kneeBend));
      j[`shoe${side}`].rotation = relativeRotation(multiply(pelvisMatrix, leg), desired);
    }
    const rightTarget = pose.handRLocal ?? inverseDirection(chestMatrix, sub(pose.handR, chestOrigin));
    const rightArm = placeLimb(j.shoulderR, j.elbowR, j.handR, rightTarget, pose.bendR);
    const leftTarget = pose.handLLocal ?? inverseDirection(chestMatrix, sub(pose.handL, chestOrigin));
    placeLimb(j.shoulderL, j.elbowL, j.handL, leftTarget, pose.bendL);
    if (pose.batAxis) {
      const handRotation = multiply(chestMatrix, rightArm);
      j.batPivot.rotation = aimDown(inverseDirection(handRotation, scale(normalize(pose.batAxis), -1)));
    }
    if (pose.handRotR) j.handR.rotation = pose.handRotR;
    if (pose.gloveRot) j.glove.rotation = pose.gloveRot;
    return chestMatrix;
  }

  function blendPose(a, b, t) {
    const pose = {};
    for (const key of Object.keys(a)) {
      pose[key] = key === 'yaw' ? a.yaw + (b.yaw - a.yaw) * t : lerpVec3(a[key], b[key], t);
    }
    return pose;
  }

  // 투수 발의 Y는 마운드 평탄부에서 발바닥까지의 높이. 투수판 윗면은 2cm 높다.
  const pitchSet = {
    pelvis: [-0.02, 0.805, 0.10], pelvisRot: [0.02, -1.32, 0], torso: [0.04, -0.10, 0], torsoLift: 0,
    footL: [0.04, 0, 0.32], footR: [-0.05, 0.02, -0.04],
    footRotL: [0, -1.32, 0], footRotR: [0, -1.48, 0],
    handRLocal: [-0.021, 0.291, 0.252], handLLocal: [0.06, 0.30, 0.29],
    bendR: [-1, -0.65, 0], bendL: [0.85, -0.65, -0.25],
    handRotR: [0, 0, 0], gloveRot: [-0.30, -0.15, -0.25], lookWeight: 1,
  };
  const pitchGather = {
    ...pitchSet, pelvis: [-0.08, 0.790, 0.05], pelvisRot: [0.02, -1.38, 0.05], torso: [0.02, -0.12, 0.02],
    footL: [0.04, 0.03, 0.28], footRotL: [0.24, -1.32, -0.05],
    handRLocal: [-0.036, 0.305, 0.251], handLLocal: [0.05, 0.31, 0.29], lookWeight: 0.35,
  };
  const pitchBalance = {
    ...pitchSet, pelvis: [-0.12, 0.80, 0.05], pelvisRot: [-0.03, -1.42, 0.12], torso: [-0.05, -0.10, -0.04],
    footL: [0.05, 0.54, 0.22], footRotL: [0.58, -1.15, -0.10],
    footRotR: [0.08, -1.48, 0.04],
    handRLocal: [-0.025, 0.327, 0.261], handLLocal: [0.06, 0.33, 0.29], lookWeight: 0.12,
  };
  const pitchBreak = {
    ...pitchSet, pelvis: [-0.055, 0.745, 0.26], pelvisRot: [0.095, -1.05, 0.07], torso: [-0.11, -0.32, 0.09],
    footL: [0.135, 0.16, 0.64], footRotL: [0.27, -0.25, -0.06],
    footRotR: [0.33, -1.25, 0],
    handRLocal: [-0.54, 0.10, 0.17], handLLocal: [0.62, 0.36, 0.22],
    bendR: [-1, -0.38, 0.19], bendL: [0.45, -0.80, -0.35],
    handRotR: [0.14, -0.12, 0.18], gloveRot: [-0.18, 0.40, -0.15], lookWeight: 0.90,
  };
  const pitchPlant = {
    ...pitchSet, pelvis: [0.015, 0.659, 0.55], pelvisRot: [0.11, -0.35, 0.03], torso: [0.02, -0.68, 0.10],
    footL: [0.16, 0, 1.02], footRotL: [0, 0.18, 0],
    footR: [-0.14, 0, 0.18], footRotR: [0.65, -0.78, 0.06],
    handRLocal: [-0.55, 0.56, -0.22], handLLocal: [0.52, 0.30, 0.24],
    bendR: [-1, 0.22, 0.61], bendL: [0.55, -0.70, -0.50],
    handRotR: [-0.57, -0.26, -0.26], gloveRot: [-0.25, 0.45, -0.25],
  };
  // 최대 외회전. 골반이 열릴 때 팔꿈치가 선행하고 던지는 손은 어깨 뒤에 남는다.
  const pitchAccel = {
    ...pitchPlant, pelvis: [0.043, 0.677, 0.63], pelvisRot: [0.135, 0.26, -0.015], torso: [0.18, -0.30, -0.025],
    footR: [-0.18, 0.04, 0.44], footRotR: [0.80, -0.45, 0.10],
    handRLocal: [-0.50, 0.68, -0.24], handLLocal: [0.39, 0.27, 0.24],
    bendR: [-0.72, -0.05, 0.60], bendL: [0.60, -0.60, -0.70],
    handRotR: [-0.67, -0.22, -0.22], gloveRot: [-0.43, 0.05, -0.37],
  };
  const pitchRelease = {
    ...pitchPlant, pelvis: [0.075, 0.696, 0.715], pelvisRot: [0.14, 0.52, -0.06], torso: [0.42, 0.04, -0.18],
    footR: [-0.23, 0.13, 0.70], footRotR: [0.72, -0.25, 0.08],
    // 마운드 높이와 상체 기울기를 포함해 공이 지면에서 약 1.54m 높이로 나간다.
    handRLocal: [-0.596, 0.59, 0.39], handLLocal: [0.23, 0.24, 0.24],
    bendR: [-1, 0.10, 0.25], bendL: [0.65, -0.50, -0.85],
    handRotR: [0.42, 0.16, 0.13], gloveRot: [-0.55, -0.35, -0.45], lookWeight: 0.93,
  };
  const pitchDecel = {
    ...pitchRelease, pelvis: [0.10, 0.68, 0.825], pelvisRot: [0.16, 0.72, -0.10], torso: [0.62, 0.48, -0.24],
    footR: [-0.27, 0.20, 1.00], footRotR: [0.40, -0.12, 0.04],
    // 글러브 엄지까지 셔츠 바깥에 남도록 감속 중 손을 약간 앞으로 유지한다.
    handRLocal: [0.08, 0.14, 0.34], handLLocal: [0.27, 0.20, 0.245],
    bendR: [-0.65, 0, 0.90], bendL: [0.70, -0.45, -0.85],
    handRotR: [0.61, 0.88, 0.45], lookWeight: 0.65,
  };
  const pitchFielding = {
    ...pitchPlant, pelvis: [-0.016, 0.755, 0.94], pelvisRot: [0.10, 0.10, 0], torso: [0.18, -0.05, 0],
    footR: [-0.24, 0, 1.10], footRotR: [0, -0.16, 0],
    handRLocal: [-0.09, 0.377, 0.30], handLLocal: [0.08, 0.24, 0.32],
    bendR: [-1, -0.65, 0], bendL: [0.85, -0.65, -0.25],
    handRotR: [0.06, 0.10, 0], gloveRot: [-0.35, 0.05, -0.28], lookWeight: 1,
  };

  function idlePose(time) {
    const elapsed = Math.max(0, time - idleSince);
    const phase = elapsed * Math.PI * 2 / 3.2;
    const breath = Math.sin(phase) * ease(elapsed / 0.32);
    const sway = Math.sin(phase + Math.PI / 4) * ease(elapsed / 0.32);
    const hands = [0.009 * sway, 0.008 * breath, 0.004 * breath];
    return {
      ...pitchSet, torsoLift: 0.008 * breath,
      torso: add(pitchSet.torso, [0.014 * breath, 0.014 * sway, 0.009 * sway]),
      handRLocal: add(pitchSet.handRLocal, hands),
      handLLocal: add(pitchSet.handLLocal, hands),
    };
  }

  const pitchChannels = Object.keys(pitchSet);
  const monotoneChannels = new Set(['lookWeight', 'handLLocal', 'bendL', 'bendR']);
  const phaseOffsets = { pelvis: 0.55, pelvisRot: 2.6, torso: -0.6, handLLocal: 1.1, handRLocal: -1.45, bendR: -1.45, handRotR: -1.45 };
  // 릴리스 양쪽에 같은 흉부 로컬 접선(m/s)을 써서 회전하는 몸통 위에서 채찍 궤적을 잇는다.
  const releaseLocalVel = [1.8, -1.6, 2.0];

  function pitchTrack(duration, start) {
    return [
      [-duration, idlePose(start)], [-0.86 * duration, pitchGather], [-0.64 * duration, pitchBalance],
      [-0.42 * duration, pitchBreak], [(FOOT_PLANT - 1) * duration, pitchPlant],
      [(ARM_LAYBACK - 1) * duration, pitchAccel], [0, pitchRelease],
      [0.17, pitchDecel], [0.40, pitchFielding], [FIELDING_HOLD_END, pitchFielding], [RECOVERY_END, pitchSet],
    ];
  }

  // 불균등한 키 간격을 초 단위로 계산하는 Catmull–Rom 접선. 고정 채널의 속도는 0이다.
  function pitchTangent(track, index, key, value, component) {
    if (index === 0 || index === track.length - 1) return 0;
    const [time] = track[index];
    if (time === 0 && key === 'handRLocal') {
      // 긴 와인드업에서도 릴리스 전 팔이 도달 거리 밖으로 휘지 않게 한다.
      return releaseLocalVel[component] * Math.min(1, DEFAULT_WINDUP / -track[0][0]);
    }
    const [before, a] = track[index - 1], [after, b] = track[index + 1];
    const previous = component == null ? a[key] : a[key][component];
    const next = component == null ? b[key] : b[key][component];
    if (value === previous || value === next) return 0;
    const slope = (next - previous) / (after - before);
    if (!key.startsWith('foot') && !monotoneChannels.has(key)) return slope;
    const left = (value - previous) / (time - before), right = (next - value) / (after - time);
    return left * right > 0 ? Math.sign(slope) * Math.min(Math.abs(slope), 2 * Math.abs(left), 2 * Math.abs(right)) : 0;
  }

  function catmullRomScalar(a, b, m0, m1, t) {
    const t2 = t * t, t3 = t2 * t;
    return a + (b - a) * (3 * t2 - 2 * t3) + m0 * (t3 - 2 * t2 + t) + m1 * (t3 - t2);
  }

  function samplePitch(track, time) {
    const index = track.findIndex(([at], i) => i > 0 && time <= at);
    if (index < 0) return pitchSet;
    const [from, a] = track[index - 1], [to, b] = track[index];
    const span = to - from, progress = clamp((time - from) / span);
    const accelerating = from >= track[0][0] * (1 - FOOT_PLANT) && to <= 0;
    const pose = {};
    for (const key of pitchChannels) {
      // 위상차는 가속 구간 안에서만 적용하고 릴리스에서는 속도와 가속도에 영향을 주지 않는다.
      const phase = accelerating ? progress + (phaseOffsets[key] ?? 0) * 2 * progress ** 2 * (1 - progress) ** 3 : progress;
      const sample = (left, right, axis) => catmullRomScalar(left, right,
        pitchTangent(track, index - 1, key, left, axis) * span,
        pitchTangent(track, index, key, right, axis) * span, phase);
      pose[key] = Array.isArray(a[key]) ? a[key].map((value, axis) => sample(value, b[key][axis], axis)) : sample(a[key], b[key]);
    }
    if (from === FIELDING_HOLD_END) {
      // 체중을 뒤로 옮기는 동안 오른발부터 한 발씩 들어 올려 복귀한다.
      const step = (side, delay) => {
        const t = clamp((progress - delay) / 0.66);
        const foot = `foot${side}`, rotation = `footRot${side}`;
        const motion = ease(t);
        pose[foot] = lerpVec3(a[foot], b[foot], motion);
        pose[foot][1] += 0.105 * Math.sin(Math.PI * t) ** 2;
        pose[rotation] = lerpVec3(a[rotation], b[rotation], motion);
      };
      step('R', 0);
      step('L', 0.34);
      pose.pelvis[1] -= 0.065 * Math.sin(Math.PI * progress) ** 2;
    }
    return pose;
  }

  function pitchFoot(foot, rotation) {
    const matrix = orientation({ rotation });
    const flat = rotationY(rotation[1]);
    // models.js 발바닥 박스의 치수. 피치가 바뀌어도 발끝/뒤꿈치 접점을 유지한다.
    const pivot = [0, -0.039, rotation[0] >= 0 ? 0.1665 : -0.0705];
    const offset = sub(direction(flat, pivot), direction(matrix, pivot));
    const lowest = -0.025 * matrix[5] + 0.048 * matrix[9]
      - 0.067 * Math.abs(matrix[1]) - 0.014 * Math.abs(matrix[5]) - 0.1185 * Math.abs(matrix[9]);
    return [foot[0] + offset[0], Math.max(0, foot[1]) - 0.04 - lowest, foot[2] + offset[2]];
  }

  function applyPitcherGaze(chestMatrix, weight, sway = 0) {
    const { neck, head } = pitcherJoints;
    const target = lerpVec3(chestMatrix.subarray(8, 11), [sway, 0, 1], clamp(weight));
    target[1] *= 0.70; // 팔로스루에서 몸통을 깊게 숙여도 시선은 홈 쪽에 가깝게 둔다.
    const [x, y, z] = inverseDirection(chestMatrix, target);
    neck.rotation = [-Math.atan2(y, Math.hypot(x, z)) * 0.55, Math.atan2(x, z) * 0.55, 0];
    const neckMatrix = multiply(chestMatrix, orientation(neck));
    const [hx, hy, hz] = inverseDirection(neckMatrix, target);
    head.rotation = [-Math.atan2(hy, Math.hypot(hx, hz)), Math.atan2(hx, hz), 0];
    const up = inverseDirection(multiply(neckMatrix, orientation(head)), [0, 1, 0]);
    head.rotation[2] = Math.atan2(-up[0], up[1]) * 0.85;
  }

  function applyPitch(pose) {
    const knee = (yaw) => [Math.sin(yaw), 0, Math.cos(yaw)];
    pitcherJoints.torso.position[1] = PITCHER_TORSO_HEIGHT + pose.torsoLift;
    const chest = applyBody(pitcherJoints, {
      ...pose,
      footL: pitchFoot(pose.footL, pose.footRotL), footR: pitchFoot(pose.footR, pose.footRotR),
      kneeBendL: knee(pose.footRotL[1]), kneeBendR: knee(pose.footRotR[1]),
    });
    applyPitcherGaze(chest, pose.lookWeight, pose.torsoLift);
    return chest;
  }

  function heldBall(chest) {
    const { shoulderR, elbowR, handR } = pitcherJoints;
    let matrix = multiply(jointMatrix(pitcher), chest);
    for (const joint of [shoulderR, elbowR, handR]) matrix = multiply(matrix, jointMatrix(joint));
    // 손바닥 중심에서 홈 방향으로 공 반지름만큼 띄운다. 투구 코스와 무관한 접점이다.
    return add(matrix.subarray(12, 15), direction(orientation(pitcher), [0, 0, ball.meshScale]));
  }

  function preparePitch(duration, start = nowSec()) {
    windup = { start, duration, track: pitchTrack(duration, start) };
    delivery = flight = null;
    ball.visible = false;
    ball.rotation = [0, 0, 0];
  }

  function triggerPitch(target = [0, 1, 0.2], duration = PITCH_DURATION, start = nowSec()) {
    const track = windup?.track ?? pitchTrack(DEFAULT_WINDUP, start);
    const release = heldBall(applyPitch(pitchRelease));
    ballStart.splice(0, 3, ...release);
    ball.position = release;
    ball.rotation = [0, 0, 0];
    ball.visible = true;
    windup = null;
    delivery = { start, track };
    flight = { start, duration, from: release, to: [...target] };
  }

  function updatePitch(time) {
    if (windup) {
      const t = clamp((time - windup.start) / windup.duration);
      const chest = applyPitch(samplePitch(windup.track, (t - 1) * windup.duration));
      if (t >= HAND_BREAK) {
        ball.position = heldBall(chest);
        ball.visible = true;
      }
    } else if (delivery && time - delivery.start < RECOVERY_END) {
      applyPitch(samplePitch(delivery.track, Math.max(0, time - delivery.start)));
    } else {
      if (delivery) {
        idleSince = delivery.start + RECOVERY_END;
        delivery = null;
      }
      applyPitch(idlePose(time));
    }
    if (flight) {
      const t = clamp((time - flight.start) / flight.duration);
      const pos = lerpVec3(flight.from, flight.to, t);
      pos[1] += 4 * t * (1 - t) * PITCH_ARC;
      ball.position = pos;
      ball.rotation[0] = t * flight.duration * 35;
      if (t === 1) flight = null;
    }
  }

  function finishPitch() {
    if (!flight) return;
    ball.position = flight.to;
    ball.rotation[0] = flight.duration * 35;
    flight = null;
  }

  const stance = {
    pelvis: [0, 0.803, 0], yaw: -0.08, torso: [0.09, -0.17, 0.02],
    footL: [0.245, 0.009, 0.02], footR: [-0.245, 0.009, -0.055],
    handR: [-0.223, 1.325, 0.272], handL: [0, 0, 0], batAxis: [-0.38, 0.88, -0.27],
    bendR: [-1, -0.12, -0.12], bendL: [1, -0.72, 0],
  };
  const load = {
    ...stance, pelvis: [-0.055, 0.785, -0.011], yaw: -0.19, torso: [0.12, -0.39, 0.08],
    handR: [-0.293, 1.35, 0.185], batAxis: [-0.35, 0.79, -0.47],
  };
  const follow = {
    ...stance, pelvis: [0.086, 0.8, 0.045], yaw: 0.63, torso: [0.19, 0.84, -0.10],
    handR: [0.25, 1.36, 0.22], batAxis: [0.76, 0.53, -0.37], bendR: [-1, -0.65, 0.15],
  };

  function batPose(pose, neckYaw) {
    const handL = sub(pose.handR, scale(normalize(pose.batAxis), SECOND_GRIP));
    applyBody(batterJoints, { ...pose, handL });
    batterJoints.neck.rotation[1] = neckYaw - pose.yaw - pose.torso[1];
  }

  function startSwing(targetPos, contactInSec = SWING_LEAD, start = nowSec()) {
    const target = inverseDirection(orientation(batter), sub(targetPos, batter.position));
    const y = target[1];
    const grip = [-0.25, clamp(y + 0.14, 0.83, 1.14), 0.25];
    const batAxis = normalize(sub(target, grip));
    const impact = {
      ...stance,
      pelvis: [-0.09, clamp(0.71 + (y - 0.7) * 0.19, 0.652, 0.84), 0.06], yaw: 0.22,
      torso: [clamp(0.22 + (0.7 - y) * 0.35, 0.08, 0.56), 0.18, 0.12],
      handR: sub(target, scale(batAxis, SWEET_SPOT)), batAxis,
    };
    swing = { called: start, start: start + contactInSec - SWING_LEAD, impact };
  }

  function updateSwing(time) {
    if (!swing) return;
    const t = (time - swing.start) / SWING_DURATION;
    let pose;
    if (t < 0) {
      pose = blendPose(stance, load, ease((time - swing.called) / (swing.start - swing.called)));
    } else if (t <= CONTACT_FRACTION) {
      const startPose = swing.start > swing.called ? load : stance;
      pose = blendPose(startPose, swing.impact, (t / CONTACT_FRACTION) ** 2);
    } else if (t <= 1) {
      pose = blendPose(swing.impact, follow, 1 - ((1 - t) / (1 - CONTACT_FRACTION)) ** 2);
    } else {
      pose = blendPose(follow, stance, ease((t - 1.35) / 1.25));
    }
    batPose(pose, 1.04 + 0.24 * ease(t));
    if (t >= 2.6) {
      swing = null;
      batPose(stance, 1.04);
    }
  }

  function resetPose() {
    windup = delivery = flight = swing = null;
    idleSince = nowSec();
    applyPitch(pitchSet);
    batPose(stance, 1.04);
    ball.visible = false;
    ball.position = [...ballStart];
    ball.rotation = [0, 0, 0];
  }

  resetPose();
  const prevUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    prevUpdate?.(timeSec, dt);
    updatePitch(timeSec);
    updateSwing(timeSec);
  };
  Object.assign(pb, {
    preparePitch, triggerPitch, finishPitch, isPitching: () => Boolean(flight),
    pitchDuration: PITCH_DURATION, startSwing, resetPose, swingLead: SWING_LEAD,
  });
})();
