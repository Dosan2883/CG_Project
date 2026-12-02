'use strict';

// [역할 2] 투구와 타격 모션. 그립과 발 위치를 먼저 정하고 각 관절을 맞춘다.
(function () {
  const pb = window.PITCHER_BATTER;
  const { pitcher, batter, ball, ballStart, pitcherJoints, batterJoints } = pb;
  const PITCH_DURATION = 0.55;
  const PITCH_ARC = 0.45;
  const DEFAULT_WINDUP = 1.05;
  const PITCH_BALANCE_LEAD = 0.64;
  const PITCH_BREAK_LEAD = 0.42;
  const HAND_BREAK = 0.45;
  const FOOT_PLANT = 0.76;
  const ARM_LAYBACK = 0.89;
  const FIELDING_HOLD_END = 0.64;
  const RECOVERY_END = 1.10;
  const SWING_LEAD = 0.15;
  const SWEET_SPOT = 0.66; // 오른손 그립에서 배트 배럴의 임팩트 지점까지 (m)
  const SECOND_GRIP = 0.085;
  const PITCHER_TORSO_HEIGHT = pitcherJoints.torso.position[1];
  let windup = null, delivery = null, flight = null, swing = null;
  let idleSince = 0, batterIdleSince = 0;
  let batterPrep = null;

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

  const kneeDirection = (yaw) => [Math.sin(yaw), 0, Math.cos(yaw)];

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

  // 발은 루트 기준, 양손과 배트 축은 흉부 기준으로 움직인다.
  function applyBody(j, pose) {
    j.pelvis.position = pose.pelvis;
    j.pelvis.rotation = pose.pelvisRot;
    j.torso.rotation = pose.torso;
    const pelvisMatrix = jointMatrix(j.pelvis);
    const chestMatrix = multiply(pelvisMatrix, jointMatrix(j.torso));
    const pelvisOrigin = pelvisMatrix.subarray(12, 15);
    for (const side of ['L', 'R']) {
      const foot = pose[`foot${side}`];
      const footRot = pose[`footRot${side}`];
      const desired = orientation({ rotation: footRot });
      const kneeBend = pose[`kneeBend${side}`] ?? kneeDirection(footRot[1]);
      const leg = placeLimb(j[`hip${side}`], j[`knee${side}`], j[`shoe${side}`],
        inverseDirection(pelvisMatrix, sub(foot, pelvisOrigin)), inverseDirection(pelvisMatrix, kneeBend));
      j[`shoe${side}`].rotation = relativeRotation(multiply(pelvisMatrix, leg), desired);
    }
    let rightArm;
    if (pose.shoulderR) {
      // 상박의 회전은 어깨가 담당하고, 팔꿈치는 로컬 X축으로만 굽힌다.
      j.shoulderR.rotation = pose.shoulderR;
      j.elbowR.rotation = [pose.elbowRFlex, 0, 0];
      rightArm = multiply(orientation(j.shoulderR), orientation(j.elbowR));
    } else {
      rightArm = placeLimb(j.shoulderR, j.elbowR, j.handR, pose.handRLocal, pose.bendR);
    }
    placeLimb(j.shoulderL, j.elbowL, j.handL, pose.handLLocal, pose.bendL);
    if (pose.batAxisLocal) {
      j.batPivot.rotation = aimDown(inverseDirection(rightArm, scale(pose.batAxisLocal, -1)));
    }
    if (pose.handRotR) j.handR.rotation = pose.handRotR;
    if (pose.gloveRot) j.glove.rotation = pose.gloveRot;
    return chestMatrix;
  }

  // 투수 발의 Y는 마운드 평탄부에서 발바닥까지의 높이. 투수판 윗면은 2cm 높다.
  const pitchSet = {
    pelvis: [-0.02, 0.805, 0.10], pelvisRot: [0.02, -1.32, 0], torso: [0.04, -0.10, 0], torsoLift: 0,
    footL: [0.04, 0, 0.32], footR: [-0.05, 0.02, -0.04],
    footRotL: [0, -1.32, 0], footRotR: [0, -1.48, 0],
    // 글러브와 손의 접촉을 유지하며 팔꿈치가 소매 밖에서 셔츠를 피하는 각도.
    shoulderR: [-0.095, 1.123, -0.657], elbowRFlex: -1.832,
    handLLocal: [0.06, 0.30, 0.29], bendL: [0.85, -0.65, -0.25],
    handRotR: [0, 0, 0], gloveRot: [-0.30, -0.15, -0.25], lookWeight: 1,
  };
  const pitchGather = {
    ...pitchSet, pelvis: [-0.08, 0.790, 0.05], pelvisRot: [0.02, -1.44, 0.06], torso: [0.02, -0.16, 0.02],
    footL: [0.04, 0.03, 0.28], footRotL: [0.24, -1.42, -0.05],
    shoulderR: [-0.084, 1.082, -0.686], elbowRFlex: -1.895,
    handLLocal: [0.05, 0.31, 0.29], lookWeight: 0.35,
  };
  const pitchBalance = {
    ...pitchSet, pelvis: [-0.12, 0.80, 0.05], pelvisRot: [-0.04, -1.66, 0.15], torso: [-0.06, -0.20, -0.05],
    // 종아리가 무릎 아래로 접히도록 발을 당겨 무릎을 몸통 하단 높이로 들어 올린다.
    footL: [-0.40, 0.37, 0.19], footRotL: [0.62, -1.55, -0.12],
    footRotR: [0.08, -1.48, 0.04],
    shoulderR: [-0.156, 1.106, -0.727], elbowRFlex: -1.872,
    handLLocal: [0.06, 0.33, 0.29], lookWeight: 0.12,
  };
  const pitchBreak = {
    ...pitchSet, pelvis: [-0.065, 0.725, 0.32], pelvisRot: [0.10, -1.30, 0.09], torso: [-0.10, -0.44, 0.11],
    // 골반이 먼저 전진하고 왼발은 몸 아래에서 닫힌 채 따라간다.
    footL: [0.02, 0.18, 0.54], footRotL: [0.34, -1.08, -0.08],
    footRotR: [0.33, -1.25, 0],
    shoulderR: [-0.30, -0.62, -0.68], elbowRFlex: -0.65,
    handLLocal: [0.62, 0.36, 0.22], bendL: [0.45, -0.80, -0.35],
    handRotR: [0.14, -0.12, 0.18], gloveRot: [-0.18, 0.40, -0.15], lookWeight: 0.78,
  };
  const pitchPlant = {
    ...pitchSet, pelvis: [0.015, 0.659, 0.55], pelvisRot: [0.11, -0.32, 0.04], torso: [0.00, -0.92, 0.14],
    // 살짝 닫힌 앞발로 착지하고 이후 릴리스·감속 동안 위치를 유지한다.
    footL: [0.11, 0, 1.00], footRotL: [0, -0.14, 0],
    footR: [-0.14, 0, 0.18], footRotR: [0.65, -0.78, 0.06],
    shoulderR: [-1.35, -0.58, -1.45], elbowRFlex: -1.52,
    handLLocal: [0.52, 0.30, 0.24], bendL: [0.55, -0.70, -0.50],
    handRotR: [-0.57, -0.26, -0.26], gloveRot: [-0.25, 0.45, -0.25],
  };
  // 최대 외회전. 골반이 열릴 때 팔꿈치가 선행하고 던지는 손은 어깨 뒤에 남는다.
  const pitchAccel = {
    ...pitchPlant, pelvis: [0.043, 0.677, 0.63], pelvisRot: [0.135, 0.34, -0.02], torso: [0.16, -0.48, -0.02],
    footR: [-0.18, 0.04, 0.44], footRotR: [0.80, -0.45, 0.10],
    shoulderR: [-2.05, 0.18, -1.55], elbowRFlex: -1.55,
    handLLocal: [0.39, 0.27, 0.24], bendL: [0.60, -0.60, -0.70],
    handRotR: [-0.67, -0.22, -0.22], gloveRot: [-0.43, 0.05, -0.37],
  };
  const pitchRelease = {
    ...pitchPlant, pelvis: [0.075, 0.696, 0.715], pelvisRot: [0.14, 0.56, -0.06], torso: [0.42, 0.08, -0.18],
    footRotL: [0, -0.06, 0],
    footR: [-0.23, 0.13, 0.70], footRotR: [0.72, -0.25, 0.08],
    shoulderR: [-0.70, 0.55, -1.88], elbowRFlex: -0.42,
    handLLocal: [0.23, 0.24, 0.24], bendL: [0.65, -0.50, -0.85],
    handRotR: [0.42, 0.16, 0.13], gloveRot: [-0.55, -0.35, -0.45], lookWeight: 0.93,
  };
  const pitchDecel = {
    ...pitchRelease, pelvis: [0.10, 0.68, 0.825], pelvisRot: [0.16, 0.74, -0.10], torso: [0.62, 0.52, -0.24],
    footRotL: [0, -0.04, 0],
    footR: [-0.27, 0.20, 1.00], footRotR: [0.40, -0.12, 0.04],
    shoulderR: [0.35, 1.25, -0.85], elbowRFlex: -0.50,
    handLLocal: [0.27, 0.20, 0.245], bendL: [0.70, -0.45, -0.85],
    handRotR: [0.61, 0.88, 0.45], lookWeight: 0.65,
  };
  const pitchFielding = {
    ...pitchPlant, pelvis: [-0.016, 0.755, 0.94], pelvisRot: [0.10, 0.10, 0], torso: [0.18, -0.05, 0],
    footRotL: [0, -0.04, 0],
    footR: [-0.24, 0, 1.10], footRotR: [0, -0.16, 0],
    shoulderR: [-0.205, 0.924, -0.904], elbowRFlex: -1.928,
    handLLocal: [0.08, 0.24, 0.32], bendL: [0.85, -0.65, -0.25],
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
      shoulderR: add(pitchSet.shoulderR, [0.014 * breath, 0.018 * sway, -0.010 * breath]),
      elbowRFlex: pitchSet.elbowRFlex - 0.012 * breath,
      handLLocal: add(pitchSet.handLLocal, hands),
    };
  }

  const pitchSpline = {
    monotone: new Set(['lookWeight', 'handLLocal', 'bendL', 'elbowRFlex']),
    offsets: { pelvis: 0.55, pelvisRot: 2.6, torso: -0.9, handLLocal: 1.1, shoulderR: -1.0, elbowRFlex: -1.45, handRotR: -1.45 },
    // 같은 각속도 접선(rad/s)으로 릴리스 전후의 어깨 회전과 팔꿈치 신전을 연결한다.
    contactVel: { shoulderR: [4.5, 2.4, 1.8], elbowRFlex: 1.5 },
    contactScale: (track) => Math.min(1, DEFAULT_WINDUP / -track[0][0]),
  };

  function pitchTrack(duration, start) {
    return [
      [-duration, idlePose(start)], [-0.86 * duration, pitchGather], [-PITCH_BALANCE_LEAD * duration, pitchBalance],
      [-PITCH_BREAK_LEAD * duration, pitchBreak], [(FOOT_PLANT - 1) * duration, pitchPlant],
      [(ARM_LAYBACK - 1) * duration, pitchAccel], [0, pitchRelease],
      [0.17, pitchDecel], [0.40, pitchFielding], [FIELDING_HOLD_END, pitchFielding], [RECOVERY_END, pitchSet],
    ];
  }

  // 불균등한 키 간격을 초 단위로 계산하는 Catmull–Rom 접선. 고정 채널의 속도는 0이다.
  function trackTangent(track, index, key, value, component, spline) {
    if (index === 0 || index === track.length - 1) return 0;
    const [time] = track[index];
    const contactVelocity = spline.contactVel[key];
    if (time === 0 && contactVelocity != null) {
      const velocity = component == null ? contactVelocity : contactVelocity[component];
      return velocity * (spline.contactScale?.(track) ?? 1);
    }
    const [before, a] = track[index - 1], [after, b] = track[index + 1];
    const previous = component == null ? a[key] : a[key][component];
    const next = component == null ? b[key] : b[key][component];
    if (value === previous || value === next) return 0;
    const slope = (next - previous) / (after - before);
    if (!key.startsWith('foot') && !spline.monotone.has(key)) return slope;
    const left = (value - previous) / (time - before), right = (next - value) / (after - time);
    return left * right > 0 ? Math.sign(slope) * Math.min(Math.abs(slope), 2 * Math.abs(left), 2 * Math.abs(right)) : 0;
  }

  function catmullRomScalar(a, b, m0, m1, t) {
    const t2 = t * t, t3 = t2 * t;
    return a + (b - a) * (3 * t2 - 2 * t3) + m0 * (t3 - 2 * t2 + t) + m1 * (t3 - t2);
  }

  function sampleSegment(track, index, progress, accelerating, spline) {
    const [from, a] = track[index - 1], [to, b] = track[index];
    const span = to - from;
    const pose = {};
    for (const key of Object.keys(a)) {
      // 위상차는 가속 구간 안에서만 적용한다. 구간 양끝의 위치와 접선은 그대로 유지한다.
      const phase = accelerating ? progress + (spline.offsets[key] ?? 0) * 2 * progress ** 2 * (1 - progress) ** 3 : progress;
      const sample = (left, right, axis) => catmullRomScalar(left, right,
        trackTangent(track, index - 1, key, left, axis, spline) * span,
        trackTangent(track, index, key, right, axis, spline) * span, phase);
      pose[key] = Array.isArray(a[key]) ? a[key].map((value, axis) => sample(value, b[key][axis], axis)) : sample(a[key], b[key]);
    }
    return pose;
  }

  function samplePitch(track, time) {
    const index = track.findIndex(([at], i) => i > 0 && time <= at);
    if (index < 0) return pitchSet;
    const [from, a] = track[index - 1], [to, b] = track[index];
    const progress = clamp((time - from) / (to - from));
    const accelerating = from >= track[0][0] * (1 - FOOT_PLANT) && to <= 0;
    const pose = sampleSegment(track, index, progress, accelerating, pitchSpline);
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

  function groundedFoot(foot, rotation, groundY) {
    const matrix = orientation({ rotation });
    const flat = rotationY(rotation[1]);
    // models.js 발바닥 박스의 치수. 피치가 바뀌어도 발끝/뒤꿈치 접점을 유지한다.
    const pivot = [0, -0.039, rotation[0] >= 0 ? 0.1665 : -0.0705];
    const offset = sub(direction(flat, pivot), direction(matrix, pivot));
    const lowest = -0.025 * matrix[5] + 0.048 * matrix[9]
      - 0.067 * Math.abs(matrix[1]) - 0.014 * Math.abs(matrix[5]) - 0.1185 * Math.abs(matrix[9]);
    return [foot[0] + offset[0], Math.max(0, foot[1]) + groundY - lowest, foot[2] + offset[2]];
  }

  function applyGaze({ neck, head }, chestMatrix, target, neckYawLimit = Math.PI, headYawLimit = Math.PI) {
    const [x, y, z] = inverseDirection(chestMatrix, target);
    const neckYaw = clamp(Math.atan2(x, z), -neckYawLimit, neckYawLimit);
    neck.rotation = [-Math.atan2(y, Math.hypot(x, z)) * 0.55, neckYaw * 0.55, 0];
    const neckMatrix = multiply(chestMatrix, orientation(neck));
    const [hx, hy, hz] = inverseDirection(neckMatrix, target);
    const headYaw = clamp(Math.atan2(hx, hz), -headYawLimit, headYawLimit);
    head.rotation = [-Math.atan2(hy, Math.hypot(hx, hz)), headYaw, 0];
    const up = inverseDirection(multiply(neckMatrix, orientation(head)), [0, 1, 0]);
    head.rotation[2] = Math.atan2(-up[0], up[1]) * 0.85;
  }

  function applyPitch(pose) {
    pitcherJoints.torso.position[1] = PITCHER_TORSO_HEIGHT + pose.torsoLift;
    const chest = applyBody(pitcherJoints, {
      ...pose,
      footL: groundedFoot(pose.footL, pose.footRotL, -0.04),
      footR: groundedFoot(pose.footR, pose.footRotR, -0.04),
    });
    const target = lerpVec3(chest.subarray(8, 11), [pose.torsoLift, 0, 1], clamp(pose.lookWeight));
    target[1] *= 0.70; // 팔로스루에서 몸통을 깊게 숙여도 시선은 홈 쪽에 가깝게 둔다.
    applyGaze(pitcherJoints, chest, target, 1.50, 0.70);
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
    prepareBatter(start, start + HAND_BREAK * duration, start + FOOT_PLANT * duration);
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
    if (!batterPrep && !swing) prepareBatter(start, start, start + Math.min(0.18, duration));
    if (batterPrep) batterPrep.holdUntil = start + duration;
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

  const BAT_KICK_LEAD = 0.32;
  const BAT_FULL_KICK_MIN_LEAD = 0.25;
  const BAT_LAG_LEAD = 0.055;
  const BAT_EXTEND_AT = 0.085;
  const BAT_HOLD_END = 0.46;
  const BAT_RECOVERY_END = 0.98;
  const TAKE_RECOVERY = 0.34;

  // 우타자 루트의 +X는 투수, +Z는 홈플레이트 방향이다. 발 Y는 흙바닥에서의 높이다.
  const batStance = {
    pelvis: [0, 0.80, 0], pelvisRot: [0.02, -0.10, 0], torso: [0.08, -0.14, 0.02],
    footL: [0.26, 0, 0.02], footR: [-0.26, 0, -0.04],
    footRotL: [0, 0.14, 0], footRotR: [0, -0.16, 0], kneeBendL: kneeDirection(0.14),
    handRLocal: [-0.23, 0.46, 0.25], batAxisLocal: [-0.44, 0.82, -0.35],
    bendR: [-1, -0.45, 0.35], bendL: [0.85, -0.65, 0.28],
    gaze: [1, 0, 0.15],
  };
  const batKick = {
    ...batStance, pelvis: [-0.18, 0.80, -0.02], pelvisRot: [0.07, -0.50, -0.08], torso: [0.14, -0.46, 0.10],
    footL: [0.11, 0.33, 0.15], footRotL: [0.45, -0.22, -0.05], footRotR: [0, -0.22, 0],
    kneeBendL: [-0.22, 0.65, 0.73],
    handRLocal: [-0.27, 0.48, 0.24], batAxisLocal: [-0.08, 0.84, -0.54],
  };
  const batLoad = {
    ...batStance, pelvis: [-0.11, 0.775, -0.01], pelvisRot: [0.02, -0.32, 0], torso: [0.10, -0.38, 0.03],
    footL: [0.22, 0.06, 0.04], footRotL: [0.22, 0.10, 0], footRotR: [0, -0.22, 0], kneeBendL: kneeDirection(0.10),
    handRLocal: [-0.28, 0.45, 0.24], batAxisLocal: [-0.42, 0.77, -0.48],
  };
  // 투구를 기다리는 동안에는 앞발을 낮게 두고 코일을 유지한다.
  const batReady = { ...batLoad, footL: [0.235, 0.028, 0.04], footRotL: [0.12, 0.10, 0] };
  const batPlant = {
    ...batStance, pelvis: [-0.05, 0.735, 0.025], pelvisRot: [0.02, 0.24, 0], torso: [0.12, -0.84, 0.06],
    footL: [0.39, 0, 0.05], footRotL: [0, 0.66, 0], footRotR: [0.18, -0.04, 0], kneeBendL: kneeDirection(0.66),
    handRLocal: [-0.25, 0.38, 0.25], batAxisLocal: [-0.64, 0.64, -0.42],
  };
  const batLag = {
    ...batPlant, pelvis: [-0.045, 0.728, 0.025], pelvisRot: [0.02, 0.88, 0], torso: [0.17, -0.80, 0.12],
    footR: [-0.24, 0, -0.02], footRotL: [0, 1.05, 0], footRotR: [0.50, 0.50, 0], kneeBendL: kneeDirection(1.05),
    handRLocal: [-0.24, 0.29, 0.25], batAxisLocal: [-0.88, 0.42, -0.22],
    gaze: [-0.25, -0.35, 0.88],
  };
  const batFollow = {
    ...batLag, pelvis: [0.09, 0.77, 0.04], pelvisRot: [0.02, 1.32, 0], torso: [0.16, 0.54, -0.08],
    footR: [-0.20, 0, 0.02], footRotL: [0, 1.50, 0], footRotR: [0.82, 1.18, 0], kneeBendL: kneeDirection(1.50),
    handRLocal: [0.22, 0.54, 0.30], batAxisLocal: [0.80, 0.60, 0],
    gaze: [0.95, 0.18, 0.15],
  };
  const batSpline = {
    monotone: new Set(['gaze', 'handRLocal', 'bendL', 'bendR', 'kneeBendL']),
    offsets: { pelvis: 0.6, pelvisRot: 2.2, footRotL: 1.2, kneeBendL: 1.2, footRotR: 1.5, torso: -0.6, handRLocal: -1.4, batAxisLocal: -1.6 },
    // 임팩트 양쪽의 손과 배트에 같은 접선을 적용한다.
    contactVel: { batAxisLocal: [14.0, -1.5, 12.0], handRLocal: [2.4, 0.2, 2.2] },
  };

  function makeImpactPose(target) {
    const height = clamp(target[1] - 0.70, -0.267, 0.267);
    const pose = {
      // 스트라이드가 길어진 만큼 높은 공에서도 왼다리가 과하게 뻗지 않도록 골반의 상승을 제한한다.
      ...batLag, pelvis: [-0.04, 0.72 + Math.min(0.030, 0.28 * height), 0.025],
      pelvisRot: [0.02, 1.00, 0], torso: [0.17 - 0.46 * height, -0.46, 0.16 - 0.30 * height],
      footR: [-0.22, 0, 0], footRotL: [0, 1.26, 0], footRotR: [0.70, 0.88, 0], kneeBendL: kneeDirection(1.26),
      gaze: [-0.25, -0.35 + 0.65 * height, 0.88],
    };
    const chest = multiply(jointMatrix({ position: pose.pelvis, rotation: pose.pelvisRot }),
      jointMatrix({ position: batterJoints.torso.position, rotation: pose.torso }));
    // 같은 흉부 좌표계에서 타점으로부터 스위트스팟 거리만큼 역산한다.
    const targetLocal = inverseDirection(chest, sub(target, chest.subarray(12, 15)));
    pose.batAxisLocal = normalize(sub(targetLocal, [-0.14, 0.24, 0.31]));
    pose.handRLocal = sub(targetLocal, scale(pose.batAxisLocal, SWEET_SPOT));
    return pose;
  }

  function makeExtendPose(impact) {
    return {
      ...batFollow, pelvis: [0.04, 0.735 + (impact.pelvis[1] - 0.72) * 0.5, 0.035],
      pelvisRot: [0.02, 1.18, 0], torso: [0.14 + (impact.torso[0] - 0.17) * 0.5, 0.02, 0.04],
      footR: [-0.21, 0, 0.015], footRotL: [0, 1.40, 0], footRotR: [0.77, 1.04, 0], kneeBendL: kneeDirection(1.40),
      handRLocal: [0.04, 0.30, 0.44], batAxisLocal: [0.75, -0.04, 0.66],
      gaze: [0.55, 0.02, 0.66],
    };
  }

  function applyBatter(pose) {
    const batAxisLocal = normalize(pose.batAxisLocal);
    const chest = applyBody(batterJoints, {
      ...pose, batAxisLocal, handLLocal: sub(pose.handRLocal, scale(batAxisLocal, SECOND_GRIP)),
      footL: groundedFoot(pose.footL, pose.footRotL, -0.03),
      footR: groundedFoot(pose.footR, pose.footRotR, -0.03),
    });
    // 깊게 코일한 상태에서 목과 머리의 합산 요 회전을 약 84°로 제한한다.
    applyGaze(batterJoints, chest, pose.gaze, 1.46, 0.66);
  }

  function batterIdlePose(time, since = batterIdleSince) {
    const elapsed = Math.max(0, time - since);
    const phase = elapsed * Math.PI * 2 / 3.2;
    const breath = Math.sin(phase) * ease(elapsed / 0.32);
    const waggle = Math.sin(2 * phase) * ease(elapsed / 0.32);
    return {
      ...batStance, pelvis: add(batStance.pelvis, [0, 0.004 * breath, 0]),
      torso: add(batStance.torso, [0.012 * breath, 0.008 * waggle, 0]),
      handRLocal: add(batStance.handRLocal, [0.006 * waggle, 0.008 * breath, 0.004 * waggle]),
      batAxisLocal: add(batStance.batAxisLocal, [0.035 * waggle, 0, 0.025 * waggle]),
    };
  }

  function blendBatterPose(a, b, progress) {
    const weight = ease(progress);
    return Object.fromEntries(Object.keys(a).map((key) => [key, lerpVec3(a[key], b[key], weight)]));
  }

  function prepareBatter(start, loadStart, loadEnd) {
    const from = swing || batterPrep ? sampleBatter(start) : null;
    swing = null;
    batterPrep = { from, loadStart, loadEnd, holdUntil: Infinity };
  }

  function sampleBatter(time) {
    if (swing) {
      const relative = time - swing.contact;
      const { track, plantAt } = swing;
      const index = track.findIndex(([at], i) => i > 0 && relative <= at);
      if (index < 0) return batterIdlePose(time, swing.contact + BAT_RECOVERY_END);
      const from = track[index - 1][0], to = track[index][0];
      const progress = clamp((relative - from) / (to - from));
      const pose = sampleSegment(track, index, progress, from >= plantAt && to <= 0, batSpline);
      if (from === BAT_HOLD_END) pose.footL[1] += 0.08 * Math.sin(Math.PI * progress) ** 2;
      return pose;
    }
    if (!batterPrep) return batterIdlePose(time);
    const { from, loadStart, loadEnd, holdUntil } = batterPrep;
    if (time < loadStart) return from ?? batterIdlePose(time);
    if (time < loadEnd) return blendBatterPose(from ?? batterIdlePose(loadStart), batLoad, (time - loadStart) / (loadEnd - loadStart));
    if (time >= holdUntil + TAKE_RECOVERY) return batterIdlePose(time, holdUntil + TAKE_RECOVERY);
    const ready = blendBatterPose(batLoad, batReady, (Math.min(time, holdUntil) - loadEnd) / 0.24);
    return time <= holdUntil ? ready : blendBatterPose(ready, batStance, (time - holdUntil) / TAKE_RECOVERY);
  }

  function startSwing(targetPos, contactInSec = SWING_LEAD, start = nowSec()) {
    const currentBatterPose = sampleBatter(start);
    const lead = Math.max(0, contactInSec);
    const plantAt = -Math.min(SWING_LEAD, lead * 0.46);
    const lagAt = -Math.min(BAT_LAG_LEAD, -plantAt * 0.6);
    const track = [];
    if (lead > 0) {
      // 스윙이 시작되면 무릎을 들어 올린 뒤 내딛는다. 수동 스윙은 타점을 유지하도록 리프트 높이를 줄인다.
      const kickAt = -Math.min(BAT_KICK_LEAD, lead * 0.72);
      const kick = blendBatterPose(batLoad, batKick, lead / BAT_FULL_KICK_MIN_LEAD);
      track.push([-lead, currentBatterPose], [kickAt, kick], [plantAt, batPlant], [lagAt, batLag]);
    }
    const target = inverseDirection(orientation(batter), sub(targetPos, batter.position));
    const impact = makeImpactPose(target);
    track.push([0, impact], [BAT_EXTEND_AT, makeExtendPose(impact)], [0.26, batFollow],
      [BAT_HOLD_END, batFollow], [BAT_RECOVERY_END, batStance]);
    swing = { contact: start + lead, track, plantAt };
    batterPrep = null;
  }

  function updateBatter(time) {
    if (swing && time >= swing.contact + BAT_RECOVERY_END) {
      batterIdleSince = swing.contact + BAT_RECOVERY_END;
      swing = null;
    }
    if (batterPrep && time >= batterPrep.holdUntil + TAKE_RECOVERY) {
      batterIdleSince = batterPrep.holdUntil + TAKE_RECOVERY;
      batterPrep = null;
    }
    applyBatter(sampleBatter(time));
  }

  function resetPose() {
    windup = delivery = flight = swing = batterPrep = null;
    idleSince = batterIdleSince = nowSec();
    applyPitch(pitchSet);
    applyBatter(batStance);
    ball.visible = false;
    ball.position = [...ballStart];
    ball.rotation = [0, 0, 0];
  }

  resetPose();
  const prevUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    prevUpdate?.(timeSec, dt);
    updatePitch(timeSec);
    updateBatter(timeSec);
  };
  Object.assign(pb, {
    preparePitch, triggerPitch, finishPitch, isPitching: () => Boolean(flight),
    pitchDuration: PITCH_DURATION, startSwing, resetPose, swingLead: SWING_LEAD,
  });
})();
