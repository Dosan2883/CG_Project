'use strict';

// 계획 2·4단계: 포수 장비와 접지된 포구 모션. 씬 등록은 통합 단계에서 수행한다.
(function () {
  const P = window.FIELDER_PARTS;
  if (!P) throw new Error('catcher.js requires models/fielders/parts.js');
  const { DEG, clamp, smoothstep, add, part } = P;
  const nowSec = () => performance.now() / 1000;
  const REST = [0, 0.85, 0.55];
  const LEATHER = [125, 78, 43];
  const CHEST_COLOR = P.tone([40, 100, 220], 0.88);
  const LEG_COLOR = P.tone([35, 60, 115], 0.92);
  const SHELL = P.MATERIALS.helmet;
  const METAL = { specular: 0.70, shininess: 48, castShadow: false };
  const FABRIC = P.MATERIALS.chest;
  const LEG = P.MATERIALS.legguard;
  const NO_SHADOW = { castShadow: false };
  const vecAdd = (a, b) => a.map((v, i) => v + b[i]);
  const vecSub = (a, b) => a.map((v, i) => v - b[i]);
  const vecScale = (a, n) => a.map((v) => v * n);
  const vecDot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const unit = (a) => { const n = Math.hypot(...a); return n > 1e-8 ? vecScale(a, 1 / n) : [0, -1, 0]; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  function meshBuilder() {
    const positions = [], normals = [], texCoords = [], indices = [];
    return {
      positions, normals, texCoords, indices,
      vertex(position, normal, uv) {
        const index = positions.length / 3;
        positions.push(...position); normals.push(...normal); texCoords.push(...uv);
        return index;
      },
      finish() {
        return { positions: new Float32Array(positions), normals: new Float32Array(normals),
          texCoords: new Float32Array(texCoords), indices: new Uint16Array(indices) };
      },
    };
  }

  function helmetMesh() {
    const m = meshBuilder(), slices = 32, rings = 14;
    for (let row = 0; row <= rings; row++) {
      for (let col = 0; col <= slices; col++) {
        const u = col / slices, a = u * Math.PI * 2;
        // 얼굴 앞은 이마에서 열리고, 뒤통수·귀 쪽은 더 아래까지 감싼다.
        const rim = -0.52 + 0.82 * Math.max(0, Math.sin(a));
        const polar = Math.acos(rim) * row / rings;
        const n = [Math.cos(a) * Math.sin(polar), Math.cos(polar), Math.sin(a) * Math.sin(polar)];
        m.vertex(n, n, [u, 1 - row / rings]);
        if (row && col < slices) {
          const b = row * (slices + 1) + col, t = b - slices - 1;
          m.indices.push(t, b, t + 1, b, b + 1, t + 1);
        }
      }
    }
    return m.finish();
  }

  // 모든 케이지 봉을 하나의 메쉬로 합쳐 그림자 패스와 드로 콜을 줄인다.
  function cageMesh() {
    const m = meshBuilder();
    function tube(a, b, radius = 0.008) {
      const axis = unit(vecSub(b, a));
      const tangent = unit(cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      const bitangent = cross(axis, tangent), start = m.positions.length / 3, sides = 8;
      for (let end = 0; end < 2; end++) {
        for (let i = 0; i <= sides; i++) {
          const angle = i / sides * Math.PI * 2;
          const n = vecAdd(vecScale(tangent, Math.cos(angle)), vecScale(bitangent, Math.sin(angle)));
          m.vertex(vecAdd(end ? b : a, vecScale(n, radius)), n, [i / sides, end]);
          if (end && i < sides) {
            const k = start + i, q = k + sides + 1;
            m.indices.push(k, k + 1, q, k + 1, q + 1, q);
          }
        }
      }
    }
    function polyline(points, radius) { for (let i = 1; i < points.length; i++) tube(points[i - 1], points[i], radius); }
    const rim = [];
    for (let i = 0; i <= 32; i++) {
      const a = i / 32 * Math.PI * 2;
      rim.push([Math.cos(a) * 0.16, -0.022 + Math.sin(a) * 0.174, 0.166]);
    }
    polyline(rim, 0.009);
    for (const y of [0.073, -0.017, -0.106]) {
      const half = 0.153 * Math.sqrt(1 - Math.pow((y + 0.022) / 0.174, 2));
      polyline(Array.from({ length: 13 }, (_, i) => {
        const x = -half + 2 * half * i / 12;
        return [x, y, 0.17 + 0.057 * Math.sqrt(Math.max(0, 1 - Math.pow(x / 0.16, 2)))];
      }));
    }
    for (const x of [-0.055, 0.055]) {
      polyline(Array.from({ length: 13 }, (_, i) => {
        const y = -0.18 + i / 12 * 0.315;
        return [x, y, 0.166 + 0.059 * Math.sin(i / 12 * Math.PI)];
      }));
    }
    return m.finish();
  }

  function chestMesh() {
    const m = meshBuilder(), columns = 16, rows = [];
    const profile = [[-0.245, 0.14], [-0.145, 0.207], [0.125, 0.225], [0.245, 0.14]];
    const bend = (x) => 0.045 * Math.pow(x / 0.225, 2);
    for (let band = 0; band < profile.length - 1; band++) {
      const [y0, w0] = profile[band], [y1, w1] = profile[band + 1];
      for (let i = 0; i < 4; i++) rows.push([y0 + (y1 - y0) * i / 4, w0 + (w1 - w0) * i / 4]);
    }
    rows.push(profile.at(-1));
    // 좌우 가장자리가 몸을 감싸도록 굽힌 판. 분할된 표면과 해석 법선을 함께 사용한다.
    for (const [z, sign] of [[0.035, 1], [-0.02, -1]]) {
      const start = m.positions.length / 3;
      rows.forEach(([y, width], row) => {
        for (let col = 0; col <= columns; col++) {
          const x = -width + 2 * width * col / columns;
          const normal = vecScale(unit([0.09 * x / (0.225 * 0.225), 0, 1]), sign);
          m.vertex([x, y, z - bend(x)], normal, [x / 0.45 + 0.5, y / 0.49 + 0.5]);
          if (row && col < columns) {
            const b = start + row * (columns + 1) + col, a = b - columns - 1;
            if (sign > 0) m.indices.push(a, a + 1, b, a + 1, b + 1, b);
            else m.indices.push(a, b, a + 1, a + 1, b, b + 1);
          }
        }
      });
    }
    const edge = [[-0.14, 0.245], [0.14, 0.245], [0.225, 0.125], [0.207, -0.145],
      [0.14, -0.245], [-0.14, -0.245], [-0.207, -0.145], [-0.225, 0.125]];
    edge.forEach(([x, y], i) => {
      const [nx, ny] = edge[(i + 1) % edge.length], n = unit([y - ny, nx - x, 0]);
      for (let step = 0; step < 8; step++) {
        const a = [x + (nx - x) * step / 8, y + (ny - y) * step / 8];
        const b = [x + (nx - x) * (step + 1) / 8, y + (ny - y) * (step + 1) / 8];
        const start = m.positions.length / 3;
        [[...a, -0.02 - bend(a[0])], [...b, -0.02 - bend(b[0])],
          [...b, 0.035 - bend(b[0])], [...a, 0.035 - bend(a[0])]]
          .forEach((p, j) => m.vertex(p, n, [[0, 0], [1, 0], [1, 1], [0, 1]][j]));
        m.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
      }
    });
    return m.finish();
  }

  function shinMesh() {
    const m = meshBuilder(), segments = 18;
    for (const [radius, sign] of [[1, 1], [0.84, -1]]) {
      const start = m.positions.length / 3;
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i <= segments; i++) {
          const a = i / segments * Math.PI, n = [Math.cos(a), 0, Math.sin(a)];
          m.vertex([n[0] * radius, row - 0.5, n[2] * radius], vecScale(n, sign), [i / segments, row]);
          if (row && i < segments) {
            const b = start + i, t = b + segments + 1;
            if (sign > 0) m.indices.push(b, t, b + 1, t, t + 1, b + 1);
            else m.indices.push(b, b + 1, t, t, b + 1, t + 1);
          }
        }
      }
    }
    return m.finish();
  }

  function mittRimMesh() {
    const m = meshBuilder(), around = 32, tube = 10;
    for (let row = 0; row <= around; row++) {
      const a = row / around * Math.PI * 2;
      for (let col = 0; col <= tube; col++) {
        const b = col / tube * Math.PI * 2, r = 0.025 * Math.cos(b);
        const n = unit([Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)]);
        m.vertex([(0.135 + r) * Math.cos(a), (0.145 + r) * Math.sin(a), 0.022 + 0.033 * Math.sin(b)], n,
          [row / around, col / tube]);
        if (row && col < tube) {
          const q = row * (tube + 1) + col, p = q - tube - 1;
          m.indices.push(p, q, p + 1, q, q + 1, p + 1);
        }
      }
    }
    return m.finish();
  }

  function mittCupMesh() {
    const m = meshBuilder(), rings = 12, slices = 48, rx = 0.119, ry = 0.13, depth = 0.029;
    const center = m.vertex([0, 0, 0.012], [0, 0, 1], [0.5, 0.5]);
    for (let ring = 1; ring <= rings; ring++) {
      const radius = ring / rings, start = m.positions.length / 3;
      for (let i = 0; i <= slices; i++) {
        const a = i / slices * Math.PI * 2, x = rx * radius * Math.cos(a), y = ry * radius * Math.sin(a);
        const n = unit([-2 * depth * x / (rx * rx), -2 * depth * y / (ry * ry), 1]);
        m.vertex([x, y, 0.012 + depth * radius * radius], n, [x / (2 * rx) + 0.5, y / (2 * ry) + 0.5]);
        if (i < slices) {
          if (ring === 1) m.indices.push(center, start + i, start + i + 1);
          else {
            const inner = start + i - slices - 1, outer = start + i;
            m.indices.push(inner, outer, outer + 1, inner, outer + 1, inner + 1);
          }
        }
      }
    }
    return m.finish();
  }

  // 메쉬는 한 번 생성하고, 장비를 움직일 때에는 관절 행렬만 갱신한다.
  const HELMET_MESH = helmetMesh(), CAGE_MESH = cageMesh(), CHEST_MESH = chestMesh();
  const { sphereMedium, box } = window.getPrimitives();
  const CALF_STRAPS_MESH = P.mergeMeshes(Array.from({ length: 3 }, (_, i) => ({
    mesh: box, position: [0, -.115 - i * .095, -.071], scale: [.174, .027, .022],
  })));
  const shin = shinMesh();
  const SHIN_MESH = { L: P.cropUV(shin, [0.09, 0.04, 0.41, 0.72]), R: P.cropUV(shin, [0.59, 0.04, 0.91, 0.72]) };
  const LEG_PATCH = Object.fromEntries(['L', 'R'].map((side) => {
    const offset = side === 'L' ? 0 : 0.5, region = [0.20 + offset, 0.30, 0.30 + offset, 0.47];
    return [side, { sphere: P.cropUV(sphereMedium, region), box: P.cropUV(box, region) }];
  }));
  const SHOULDER_MESH = P.cropUV(sphereMedium, [0.37, 0.35, 0.63, 0.62]);
  const MITT_RIM_MESH = mittRimMesh(), MITT_CUP_MESH = mittCupMesh();
  const person = P.makeHumanoid('catcher', [0, 0, 1.15], { logo: false, cap: false, detail: 'high' });
  const j = person.joints;
  const gear = person.outfit.gear;
  const equipment = [];
  function equip(parent, id, primitive, position, meshScale, color, props = {}) {
    const item = part(parent, `catcher_${id}`, primitive, position, meshScale, color, props);
    equipment.push(item);
    if (props.tintPath || props.teamTint) gear.push(item);
    return item;
  }

  const helmetMaterial = { ...SHELL, texture: 'textures/batter_helmet.png', tintPath: 'textures/batter_helmet.png',
    tintChannel: 'cap', tintFactor: 1 };
  const helmet = equip(j.head, 'helmet_shell', HELMET_MESH, [0, 0.035, 0], [0.158, 0.155, 0.158], [35, 60, 115], helmetMaterial);
  person.cap = helmet;
  for (const sign of [-1, 1]) {
    equip(j.head, `helmet_ear_${sign}`, 'sphereMedium', [sign * 0.145, -0.039, -0.002], [0.026, 0.082, 0.09], [35, 60, 115], helmetMaterial);
  }
  P.addEmblem(person, j.head, 'catcher_helmet_emblem', [0, 0.132, 0.146], 0.052);
  const mask = equip(j.head, 'mask_cage', CAGE_MESH, [0, 0, 0], 1, [35, 38, 44], METAL);
  const throat = equip(j.head, 'throat_guard', 'box', [0, -0.195, 0.165], [0.11, 0.068, 0.018], [40, 45, 54],
    { specular: 0.35, shininess: 24, castShadow: false, rotation: [-0.25, 0, 0] });
  const chestMaterial = { ...FABRIC, texture: 'textures/catcher_chest.png', tintPath: 'textures/catcher_chest.png', tintFactor: 0.88 };
  const chest = equip(j.torso, 'chest_guard', CHEST_MESH, [0, 0.255, 0.145], 1, CHEST_COLOR, chestMaterial);
  for (const side of ['L', 'R']) {
    equip(j[`shoulder${side}`], `shoulder_guard_${side}`, SHOULDER_MESH, [0, -0.025, 0.012], [0.103, 0.058, 0.098], CHEST_COLOR,
      chestMaterial);
  }
  for (const sign of [-1, 1]) {
    equip(j.torso, `back_strap_${sign}`, 'box', [0, 0.26, -0.145], [0.026, 0.49, 0.014], [39, 40, 43],
      { ...NO_SHADOW, rotation: [0, 0, sign * 28 * DEG] });
  }
  equip(j.torso, 'back_buckle', 'box', [0, 0.26, -0.16], [0.063, 0.052, 0.024], [93, 98, 107], NO_SHADOW);
  P.addEmblem(person, j.torso, 'catcher_guard', [0, 0.335, 0.195], 0.085);

  const legguards = [];
  const legMaterial = { ...LEG, texture: 'textures/catcher_legguard.png', tintPath: 'textures/catcher_legguard.png',
    tintChannel: 'cap', tintFactor: 0.92 };
  for (const side of ['L', 'R']) {
    const knee = j[`knee${side}`], shoe = j[`shoe${side}`];
    const upper = equip(knee, `kneecap_upper_${side}`, LEG_PATCH[side].sphere, [0, 0.006, 0.037], [0.108, 0.1, 0.071], LEG_COLOR,
      legMaterial);
    const lower = equip(knee, `kneecap_lower_${side}`, LEG_PATCH[side].sphere, [0, -0.084, 0.05], [0.094, 0.071, 0.052], LEG_COLOR,
      legMaterial);
    const shin = equip(knee, `shin_guard_${side}`, SHIN_MESH[side], [0, -0.23, 0.01], [0.102, 0.29, 0.087], LEG_COLOR,
      legMaterial);
    for (const sign of [-1, 1]) {
      equip(knee, `shin_wing_${side}_${sign}`, LEG_PATCH[side].box, [sign * 0.096, -0.23, 0.001], [0.025, 0.265, 0.055], LEG_COLOR,
        { ...legMaterial, rotation: [0, sign * 0.2, 0] });
    }
    for (let i = 0; i < 3; i++) {
      // 같은 무릎·재질의 세 끈을 한 번에 그리며 나머지 ID는 숨은 별칭으로 보존한다.
      equip(knee, `calf_strap_${side}_${i}`, i === 0 ? CALF_STRAPS_MESH : 'box',
        i === 0 ? [0, 0, 0] : [0, -0.115 - i * 0.095, -0.071],
        i === 0 ? 1 : [0.174, 0.027, 0.022], [34, 38, 45], { ...NO_SHADOW, visible: i === 0 });
    }
    const foot = equip(shoe, `foot_plate_${side}`, LEG_PATCH[side].sphere, [0, 0.046, 0.074], [0.08, 0.023, 0.13], LEG_COLOR,
      { ...legMaterial, castShadow: false });
    legguards.push({ side, upper, lower, shin, foot });
  }

  // 포켓 중심을 손목에서 +z 4cm에 고정. 손목 방향과 팔 IK를 각각 푼다.
  const mitt = add(j.handL, 'catcher_mitt', { position: [0, 0, 0], rotation: [0, 0, 0], children: [] });
  const mittMaterial = { ...P.MATERIALS.mitt, texture: 'textures/pitcher_glove.png' };
  part(mitt, 'catcher_mitt_rim', MITT_RIM_MESH, [0, 0, 0], 1, LEATHER, mittMaterial);
  part(mitt, 'catcher_mitt_cup', MITT_CUP_MESH, [0, 0, 0.009], 1, [255, 255, 255],
    { ...P.MATERIALS.mitt, texture: 'textures/catcher_mitt.png' });
  part(mitt, 'catcher_mitt_back', 'sphereMedium', [0, 0, -0.018], [0.14, 0.15, 0.037], LEATHER, mittMaterial);
  part(mitt, 'catcher_mitt_backstrap', 'box', [0, -0.07, -0.06], [0.15, 0.042, 0.017], LEATHER, { ...NO_SHADOW, ...mittMaterial });
  for (let i = 0; i < 3; i++) {
    part(mitt, `catcher_mitt_web_${i}`, 'box', [0.052 + i * 0.022, 0.093 - i * 0.01, 0.047], [0.014, 0.072, 0.009], LEATHER,
      { ...NO_SHADOW, ...mittMaterial, rotation: [0, 0, -0.7] });
  }
  const pocket = add(mitt, 'catcher_mitt_pocket', { position: [0, 0, 0.04], children: [] });
  mitt.pocket = pocket;

  const standing = P.snapshotPose(person);
  let currentTarget = [...REST], motion = null, phase = 'ready';
  const lastAppliedTarget = [NaN, NaN, NaN];
  function inverseDirection(matrix, vector) {
    return [vecDot(Array.from(matrix.subarray(0, 3)), vector), vecDot(Array.from(matrix.subarray(4, 7)), vector),
      vecDot(Array.from(matrix.subarray(8, 11)), vector)];
  }
  function aimDown([x, y, z]) { return [Math.atan2(-z, -y), 0, Math.asin(clamp(x, -1, 1))]; }
  function orientation(node) {
    const [rx, ry, rz] = node.rotation ?? [0, 0, 0];
    return multiply(multiply(rotationY(ry), rotationX(rx)), rotationZ(rz));
  }
  function poseLeg(side, foot) {
    const hip = j[`hip${side}`], knee = j[`knee${side}`], shoe = j[`shoe${side}`];
    const anchor = vecAdd(j.pelvis.position, hip.position);
    const offset = vecSub(foot, anchor), raw = Math.hypot(...offset), axis = unit(offset);
    const a = -knee.position[1], b = -shoe.position[1];
    const distance = clamp(raw, Math.abs(a - b) + 0.0001, a + b - 0.0001);
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const pole = unit(vecSub([0, 0, 1], vecScale(axis, axis[2])));
    const joint = vecAdd(vecScale(axis, along), vecScale(pole, Math.sqrt(Math.max(0, a * a - along * along))));
    hip.rotation = aimDown(unit(joint));
    knee.rotation = aimDown(inverseDirection(orientation(hip), unit(vecSub(vecScale(axis, distance), joint))));
    P.aimWorld(person, shoe, [0, Math.PI + (side === 'L' ? 0.2 : -0.2), 0]);
  }

  function applyPose(target) {
    P.restorePose(person, standing);
    const low = clamp((0.85 - target[1]) / 0.57), high = clamp((target[1] - 0.85) / 0.57);
    // 글러브 쪽으로 몸을 돌리면 어깨가 뒤로 빠지므로 골반도 조금 전진한다.
    j.pelvis.position = [-target[0] * 0.55, 0.43 - low * 0.12 + high * 0.29,
      clamp(-target[0] / 0.385) * 0.11];
    j.pelvis.rotation = [0, 0, 0];
    const turn = clamp(Math.atan2(-target[0], 0.95), -12 * DEG, 12 * DEG);
    j.torso.rotation = [(26 + low * 19) * DEG, turn, target[0] * 0.8];
    j.neck.rotation = [-j.torso.rotation[0] * 0.6,
      clamp(Math.atan2(-target[0], 0.65) - turn, -12 * DEG, 12 * DEG), -j.torso.rotation[2] * 0.45];
    poseLeg('L', [0.28, 0.055, 0.035]);
    poseLeg('R', [-0.28, 0.055, 0.035]);
    // 신발 밑창을 지면에 맞춘 다음 월드 좌표의 포구 목표를 푼다.
    P.groundFeet(person);
    const handTarget = [target[0], target[1], target[2] + 0.04];
    P.solveArm(person, 'L', handTarget);
    P.aimWorld(person, j.handL, [0, Math.PI, 0]);
    // 맨손은 타구·파울에 노출되지 않도록 오른쪽 골반 뒤에 감춘다.
    P.solveArm(person, 'R', P.worldPoint(person, j.pelvis, [-0.17, 0.025, -0.04]));
    P.aimWorld(person, j.handR, [0, Math.PI, 0]);
    for (let i = 0; i < 3; i++) lastAppliedTarget[i] = target[i];
  }

  function catchAt(target, duration = 0.45) {
    if (!Array.isArray(target) || target.length < 2 || !Number.isFinite(target[0]) || !Number.isFinite(target[1])) return;
    motion = { kind: 'catch', from: [...currentTarget], to: [target[0], target[1], 0.50],
      start: nowSec(), duration: Math.max(0.001, Number.isFinite(duration) ? duration : 0.45) };
    phase = 'tracking';
  }
  function resetMitt() {
    motion = { kind: 'reset', from: [...currentTarget], to: [...REST], start: nowSec(), duration: 0.4 };
    phase = 'recovering';
  }
  function resetPose() {
    motion = null; currentTarget = [...REST]; phase = 'ready'; applyPose(currentTarget);
  }
  function update(timeSec = nowSec()) {
    if (!Number.isFinite(timeSec)) timeSec = nowSec();
    if (motion) {
      const elapsed = Math.max(0, timeSec - motion.start);
      const t = clamp(elapsed / motion.duration);
      currentTarget = mix(motion.from, motion.to, smoothstep(t));
      if (motion.kind === 'reset') {
        if (t >= 1) { motion = null; phase = 'ready'; }
      } else if (t >= 1) {
        const impact = elapsed - motion.duration;
        currentTarget = [...motion.to];
        if (impact < 0.06) {
          phase = 'receiving';
          currentTarget[2] += 0.04 * smoothstep(clamp(impact / 0.06));
        } else if (impact < 0.18) {
          phase = 'framing';
          const e = smoothstep(clamp((impact - 0.06) / 0.12));
          currentTarget[0] -= Math.sign(motion.to[0]) * Math.min(Math.abs(motion.to[0]), 0.02) * e;
          currentTarget[1] += clamp(0.85 - motion.to[1], -0.02, 0.02) * e;
          currentTarget[2] += 0.04 * (1 - e);
        } else {
          currentTarget[0] -= Math.sign(motion.to[0]) * Math.min(Math.abs(motion.to[0]), 0.02);
          currentTarget[1] += clamp(0.85 - motion.to[1], -0.02, 0.02);
          motion = null; phase = 'holding';
        }
      }
    }
    // 대기·포구 유지 중 목표가 같으면 IK와 접지를 반복하지 않는다.
    // motion이 마지막 프레임에 null이 되어도 바뀐 최종 목표는 한 번 적용한다.
    if (currentTarget.some((value, i) => value !== lastAppliedTarget[i])) applyPose(currentTarget);
  }

  resetPose();
  window.FIELDER_CATCHER = {
    node: person, mitt, pocket, helmet, mask, throat, chest, legguards, equipment,
    catchAt, resetMitt, resetPose, update,
    setTeam: (team) => P.wearTeam(person, team),
    getPhase: () => phase,
    getTarget: () => [...currentTarget],
    getPocketPosition: () => P.worldPoint(person, pocket),
  };
})();
