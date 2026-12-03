'use strict';

// 포수·야수·심판·주자 공통 파츠. 장면 등록은 각 통합 모듈에서 담당한다.
(function () {
  const { box, cylinder, sphere, sphereMedium = sphere, sphereLow = sphere, plane } = window.getPrimitives();
  const skin = [218, 164, 119], pants = [229, 224, 211], boots = [34, 40, 47];
  const MATERIALS = {
    cloth: { specular: 0, shininess: 10 }, skin: { specular: 0, shininess: 10 },
    cap: { specular: .08, shininess: 10 }, glove: { specular: .18, shininess: 14 },
    helmet: { specular: .85, shininess: 56 }, chest: { specular: .14, shininess: 14 },
    legguard: { specular: .55, shininess: 38 }, mitt: { specular: .20, shininess: 16 },
  };
  const tone = (rgb, factor = 1) => rgb.map((value) => Math.round(clamp(value * factor, 0, 255)));
  const unit = (v) => Math.hypot(...v) > 1e-8 ? normalize(v) : [0, -1, 0];

  const parents = new WeakMap();
  const indexedRoots = new WeakSet();
  function indexParents(root) {
    for (const child of root.children ?? []) {
      parents.set(child, root);
      indexParents(child);
    }
  }
  function add(parent, id, props = {}) {
    const child = { id, children: [], ...props };
    (parent.children ??= []).push(child);
    parents.set(child, parent);
    if (child.children.length) indexParents(child);
    return child;
  }
  function part(parent, id, primitive, position, meshScale, color, props = {}) {
    return add(parent, id, { primitive, position, meshScale, color, ...props });
  }
  function orientation(node) {
    const [x, y, z] = node.rotation ?? [0, 0, 0];
    return multiply(multiply(rotationY(y), rotationX(x)), rotationZ(z));
  }
  function localMatrix(node) {
    const p = node.position ?? [0, 0, 0];
    const s = node.scale ?? 1, v = Array.isArray(s) ? s : [s, s, s];
    return multiply(multiply(translation(...p), orientation(node)), scalingXYZ(...v));
  }
  function point(m, p = [0, 0, 0]) {
    return [0, 1, 2].map((i) => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
  }
  // 모델의 계층 스케일은 균일하다. 축 길이로 나누어 월드 좌표를 역변환한다.
  function inverseDirection(m, v) {
    return [0, 4, 8].map((i) => dot(m.subarray(i, i + 3), v) / Math.max(1e-12, dot(m.subarray(i, i + 3), m.subarray(i, i + 3))));
  }
  function inversePoint(m, p) { return inverseDirection(m, subVec3(p, m.subarray(12, 15))); }
  function worldMatrix(person, target) {
    const chain = [];
    let current = target;
    while (current && current !== person) {
      chain.push(current);
      current = parentOf(person, current);
    }
    if (current !== person) throw new Error(`인물 계층에서 노드를 찾을 수 없습니다: ${target?.id}`);
    let matrix = localMatrix(person);
    for (let i = chain.length - 1; i >= 0; i--) matrix = multiply(matrix, localMatrix(chain[i]));
    return matrix;
  }
  const worldPoint = (person, node, p) => point(worldMatrix(person, node), p);
  function parentOf(person, target) {
    if (person === target) return null;
    // add() 밖에서 조립한 기존 인물도 최초 접근 때 한 번만 부모 인덱스를 만든다.
    if (!parents.has(target) && !indexedRoots.has(person)) {
      indexParents(person);
      indexedRoots.add(person);
    }
    return parents.get(target) ?? null;
  }
  function relativeRotation(parent, desired) {
    const x = unit(inverseDirection(parent, desired.subarray(0, 3)));
    const y = unit(inverseDirection(parent, desired.subarray(4, 7)));
    const z = unit(inverseDirection(parent, desired.subarray(8, 11)));
    return [Math.asin(clamp(-z[1], -1, 1)), Math.atan2(z[0], z[2]), Math.atan2(x[1], y[1])];
  }
  function aimWorld(person, node, rotation = [0, 0, 0]) {
    const parent = parentOf(person, node);
    node.rotation = relativeRotation(parent ? worldMatrix(person, parent) : identity(), orientation({ rotation }));
  }
  function aimDown([x, y, z]) {
    return [Math.atan2(-z, -y), 0, Math.asin(clamp(x, -1, 1))];
  }
  function solveLimb(upper, lower, end, target, bend) {
    const raw = Math.hypot(...target), axis = raw > 1e-8 ? scaleVec3(target, 1 / raw) : [0, -1, 0];
    const a = -lower.position[1], b = -end.position[1];
    const distance = clamp(raw, Math.abs(a - b) + 0.0001, a + b - 0.0001);
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    let pole = subVec3(bend, scaleVec3(axis, dot(bend, axis)));
    if (Math.hypot(...pole) < 1e-5) pole = cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
    const elbow = addVec3(scaleVec3(axis, along), scaleVec3(unit(pole), Math.sqrt(Math.max(0, a * a - along * along))));
    upper.rotation = aimDown(unit(elbow));
    lower.rotation = aimDown(unit(inverseDirection(orientation(upper), subVec3(scaleVec3(axis, distance), elbow))));
  }
  function solveArm(person, side, worldTarget) {
    const j = person.joints;
    const upper = j[`shoulder${side}`], lower = j[`elbow${side}`], hand = j[`hand${side}`];
    const target = subVec3(inversePoint(worldMatrix(person, j.torso), worldTarget), upper.position);
    solveLimb(upper, lower, hand, target, [side === 'L' ? 1 : -1, -0.65, -0.25]);
    return worldPoint(person, hand);
  }
  function solveLeg(person, side, foot) {
    const j = person.joints;
    const hip = j[`hip${side}`], knee = j[`knee${side}`], shoe = j[`shoe${side}`];
    const target = subVec3(foot, addVec3(j.pelvis.position, hip.position));
    solveLimb(hip, knee, shoe, target, [0, 0, 1]);
    aimWorld(person, shoe, [0, Math.PI + (side === 'L' ? .2 : -.2), 0]);
  }

  function atlasUV(uv, column, row) {
    return Array.from(uv, (v, i) => v * 0.484375 + (i % 2 === 0 ? column : row) * 0.5 + 0.0078125);
  }
  function cropUV(mesh, [left, bottom, right, top]) {
    return { ...mesh, texCoords: new Float32Array(Array.from(mesh.texCoords, (value, i) =>
      i % 2 === 0 ? left + value * (right - left) : bottom + value * (top - bottom))) };
  }
  // 포수·주심 마스크의 서로 다른 철망 경로를 같은 원통 생성기로 조립한다.
  function wireMesh(lines) {
    const positions = [], normals = [], texCoords = [], indices = [];
    for (const { points, radius = .007 } of lines) {
      for (let segment = 1; segment < points.length; segment++) {
        const a = points[segment - 1], b = points[segment];
        const axis = normalize(subVec3(b, a));
        const tangent = normalize(cross(axis, Math.abs(axis[1]) < .9 ? [0, 1, 0] : [1, 0, 0]));
        const bitangent = cross(axis, tangent), start = positions.length / 3, sides = 8;
        for (let end = 0; end < 2; end++) {
          for (let i = 0; i <= sides; i++) {
            const angle = i / sides * Math.PI * 2;
            const normal = addVec3(scaleVec3(tangent, Math.cos(angle)), scaleVec3(bitangent, Math.sin(angle)));
            positions.push(...addVec3(end ? b : a, scaleVec3(normal, radius)));
            normals.push(...normal); texCoords.push(i / sides, end);
            if (end && i < sides) {
              const p = start + i, q = p + sides + 1;
              indices.push(p, p + 1, q, p + 1, q + 1, q);
            }
          }
        }
      }
    }
    return { positions: new Float32Array(positions), normals: new Float32Array(normals),
      texCoords: new Float32Array(texCoords), indices: new Uint16Array(indices) };
  }
  // 한 번 생성한 메쉬를 모든 선수에서 공유해 렌더러의 WeakMap VBO 캐시를 재사용한다.
  const torsoMesh = { ...box, texCoords: new Float32Array([[0, 1], [1, 1], [0, 0], [0, 0], [0, 0], [0, 0]]
    .flatMap(([col, row]) => atlasUV(plane.texCoords, col, row))) };
  const sleeveMesh = { ...cylinder, texCoords: new Float32Array(atlasUV(cylinder.texCoords, 1, 0)) };
  // 타자와 같은 곡면 알고리즘. 주자 전원이 하나의 쉘/VBO를 공유한다.
  function createHelmetShell() {
    const slices = 32, rings = 16;
    const positions = [], normals = [], texCoords = [], indices = [];
    for (let row = 0; row <= rings; row++) {
      for (let col = 0; col <= slices; col++) {
        const u = col / slices, v = row / rings;
        const azimuth = (col % slices) * 2 * Math.PI / slices;
        const polar = Math.acos(-0.53 + 0.45 * Math.sin(azimuth)) * v;
        const p = [Math.cos(azimuth) * Math.sin(polar), Math.cos(polar), Math.sin(azimuth) * Math.sin(polar)];
        positions.push(...p); normals.push(...p); texCoords.push(u, 1 - v);
        if (row === 0 || col === slices) continue;
        const bottom = row * (slices + 1) + col, top = bottom - slices - 1;
        indices.push(top, top + 1, bottom, bottom, top + 1, bottom + 1);
      }
    }
    return { positions: new Float32Array(positions), normals: new Float32Array(normals),
      texCoords: new Float32Array(texCoords), indices: new Uint16Array(indices) };
  }
  const HELMET_SHELL_MESH = createHelmetShell();
  const capMeshes = new Map();
  function capMesh(brimScale, lowDetail) {
    const key = `${lowDetail ? 1 : 0}|${brimScale[0]},${brimScale[1]},${brimScale[2]}`;
    if (!capMeshes.has(key)) {
      capMeshes.set(key, mergeMeshes([
        { mesh: lowDetail ? sphereLow : sphereMedium, position: [0, .04, 0], scale: [.132, .095, .136] },
        { mesh: sphereMedium, position: [0, .016, .065 + brimScale[2]], scale: brimScale, rotation: [.08, 0, 0] },
      ]));
    }
    return capMeshes.get(key);
  }
  function addEmblem(person, parent, id, position, height, patchWidth = height * 1.18) {
    const patch = part(parent, `${id}_patch`, 'quad', position, [patchWidth, height * 1.15, 1],
      [236, 236, 232], { visible: false, castShadow: false });
    const logo = part(parent, `${id}_logo`, 'quad', [position[0], position[1], position[2] + .001], [height, height, 1],
      [255, 255, 255], { visible: false, castShadow: false, blend: 'alpha', decalHeight: height });
    person.patches.push(patch); person.decals.push(logo);
    return { patch, logo };
  }

  function makeHumanoid(id, position, options = {}) {
    const { color = [40, 100, 220], height = 1.8, detail = 'medium', logo = true } = options;
    const pantsColor = options.pantsColor ?? pants, sockColor = options.sockColor ?? boots;
    const shoeColor = options.shoeColor ?? [47, 54, 62];
    // undefined를 명시하면 심판 슬랙스를 텍스처 없는 무광 재질로 만들 수 있다.
    const pantsTexture = Object.prototype.hasOwnProperty.call(options, 'pantsTexture')
      ? options.pantsTexture : 'textures/pitcher_pants.png';
    const person = { id, position: [...position], rotation: [0, Math.atan2(position[0], position[2]), 0], children: [] };
    person.jerseyPath = Object.prototype.hasOwnProperty.call(options, 'jerseyPath')
      ? options.jerseyPath : 'textures/pitcher_uniform.png';
    const joints = person.joints = {};
    const outfit = person.outfit = { jersey: [], pants: [], skin: [], cap: [], gear: [], decals: [], patches: [] };
    person.decals = outfit.decals; person.patches = outfit.patches;
    function joint(parent, name, pos, props = {}) {
      return joints[name] = add(parent, `${id}_${name}`, { position: pos, rotation: [0, 0, 0], ...props });
    }
    const facing = joint(person, 'facing', [0, 0, 0], { rotation: [0, Math.PI, 0], scale: height / 1.8 });
    person.facing = facing;
    const pelvis = joint(facing, 'pelvis', [0, .895, 0], { primitive: 'box', meshScale: [.37, .16, .235], color: pantsColor });
    outfit.pants.push(pelvis);
    part(pelvis, `${id}_belt`, 'box', [0, .058, 0], [.376, .031, .241], boots, { castShadow: false });
    const torso = joint(pelvis, 'torso', [0, .07, 0], {
      primitive: torsoMesh, meshOffset: [0, .25, 0], meshScale: [.44, .53, .26], color, ...MATERIALS.cloth,
    });
    outfit.jersey.push(torso); person.body = torso;
    if (logo) addEmblem(person, torso, `${id}_chest`, [.105, .337, .131], .125, .115);
    const neck = joint(torso, 'neck', [0, .509, 0], {
      primitive: 'cylinder', meshOffset: [0, .044, 0], meshScale: [.113, .115, .113], color: skin,
    });
    const head = joint(neck, 'head', [0, .145, 0], { primitive: detail === 'high' ? 'sphere' : detail === 'low' ? 'sphereLow' : 'sphereMedium',
      meshScale: [.123, .132, .122], color: skin });
    outfit.skin.push(neck, head);
    if (detail === 'high') {
      part(head, `${id}_nose`, 'sphereLow', [0, -.014, .117], [.025, .025, .027], skin, { castShadow: false });
      part(head, `${id}_mouth`, 'sphereLow', [0, -.066, .104], [.033, .005, .008], [124, 73, 61], { castShadow: false });
      for (const sign of [-1, 1]) {
        part(head, `${id}_ear_${sign}`, 'sphereLow', [sign * .117, -.018, 0], [.023, .042, .025], skin, { castShadow: false });
        part(head, `${id}_eye_${sign}`, 'sphereLow', [sign * .045, .016, .112], [.016, .012, .009], [237, 230, 215], { castShadow: false });
        part(head, `${id}_pupil_${sign}`, 'sphereLow', [sign * .045, .017, .12], [.008, .009, .005], [52, 36, 30], { castShadow: false });
      }
    }
    const capGroup = joint(head, 'capGroup', [0, .04, 0], { visible: options.cap !== false });
    const brimScale = options.capBrimScale ?? [.097, .007, .081];
    // 크라운과 챙은 같은 재질·관절이므로 한 메쉬로 그린다.
    const crown = part(capGroup, `${id}_cap`, capMesh(brimScale, detail === 'low'), [0, 0, 0], 1, color, MATERIALS.cap);
    outfit.cap.push(crown); person.cap = crown;
    if (detail !== 'low') outfit.cap.push(part(capGroup, `${id}_cap_button`, 'sphereLow', [0, .135, 0], [.014, .009, .014], color,
      { ...MATERIALS.cap, castShadow: false }));
    if (logo && options.cap !== false) addEmblem(person, capGroup, `${id}_cap_emblem`, [0, .051, .137], .055, .057);

    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      const shoulder = joint(torso, `shoulder${side}`, [sign * .228, .442, 0]);
      outfit.jersey.push(part(shoulder, `${id}_sleeve_${side}`, sleeveMesh, [0, -.069, 0], [.155, .223, .155], color, MATERIALS.cloth));
      outfit.skin.push(part(shoulder, `${id}_upper_arm_${side}`, 'cylinder', [0, -.215, 0], [.112, .23, .112], skin));
      const elbow = joint(shoulder, `elbow${side}`, [0, -.30, 0]);
      outfit.skin.push(part(elbow, `${id}_elbow_joint_${side}`, 'sphereMedium', [0, 0, 0], [.055, .056, .055], skin),
        part(elbow, `${id}_forearm_${side}`, 'cylinder', [0, -.143, 0], [.096, .29, .096], skin));
      const hand = joint(elbow, `hand${side}`, [0, -.29, 0], { primitive: 'sphereMedium', meshScale: [.053, .063, .047], color: skin });
      outfit.skin.push(hand);
      const hip = joint(pelvis, `hip${side}`, [sign * .111, -.037, 0], {
        primitive: 'cylinder', meshOffset: [0, -.199, 0], meshScale: [.199, .445, .194], color: pantsColor,
      });
      const knee = joint(hip, `knee${side}`, [0, -.419, 0]);
      outfit.pants.push(hip, part(knee, `${id}_knee_pad_${side}`, 'sphereMedium', [0, 0, 0], [.079, .086, .08], pantsColor),
        part(knee, `${id}_shin_${side}`, 'cylinder', [0, -.146, 0], [.151, .323, .152], pantsColor));
      part(knee, `${id}_sock_${side}`, 'cylinder', [0, -.348, 0], [.12, .12, .124], sockColor, MATERIALS.cloth);
      const shoe = joint(knee, `shoe${side}`, [0, -.40, 0]);
      part(shoe, `${id}_sole_${side}`, 'box', [0, -.025, .048], [.134, .028, .237], [26, 28, 33]);
      part(shoe, `${id}_cleat_${side}`, 'sphereMedium', [0, .01, .05], [.073, .053, .13], shoeColor);
    }
    for (const p of outfit.pants) Object.assign(p, MATERIALS.cloth, { texture: pantsTexture });
    for (const p of outfit.skin) Object.assign(p, MATERIALS.skin, { texture: 'textures/player_skin.png' });
    return person;
  }

  function makeHelmet(person, { earflaps = 'both', logo = true } = {}) {
    if (person.helmet) return person.helmet;
    person.joints.capGroup.visible = false;
    person.outfit.cap = [];
    const group = person.joints.helmetGroup = add(person.joints.head, `${person.id}_helmetGroup`, {
      position: [0, .03, 0], rotation: [0, 0, 0],
    });
    const material = { ...MATERIALS.helmet, texture: 'textures/batter_helmet.png',
      tintPath: 'textures/batter_helmet.png', tintChannel: 'cap', tintFactor: 1 };
    const color = [...person.cap.color];
    function shell(name, position, scale, primitive = 'sphereMedium', extra = {}) {
      const node = part(group, `${person.id}_helmet_${name}`, primitive, position, scale, color, { ...material, ...extra });
      person.outfit.gear.push(node);
      return node;
    }
    person.cap = shell('shell', [0, .035, -.008], [.15, .13, .155], HELMET_SHELL_MESH);
    shell('brim', [0, .012, .148], [.103, .011, .053], 'sphereMedium', { rotation: [.12, 0, 0] });
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      if (earflaps !== 'both' && earflaps !== side) continue;
      shell(`earflap_${side}`, [sign * .132, -.048, .025], [.026, .072, .063]);
      part(group, `${person.id}_helmet_earhole_${side}`, 'sphereLow', [sign * .157, -.066, .046],
        [.004, .018, .021], [24, 28, 34], { specular: .05, shininess: 10, castShadow: false });
    }
    shell('neckguard', [0, -.041, -.118], [.114, .049, .047]);
    if (logo) addEmblem(person, group, `${person.id}_helmet_emblem`, [0, .05, .148], .058, .060);
    person.helmet = group;
    return group;
  }

  // 정적인 글러브 손가락/엄지는 한 메쉬로 묶어 인물 간 공유한다.
  function mergeMeshes(pieces) {
    const positions = [], normals = [], texCoords = [], indices = [];
    for (const { mesh, position = [0, 0, 0], scale = [1, 1, 1], rotation = [0, 0, 0] } of pieces) {
      const start = positions.length / 3, r = orientation({ rotation });
      const m = multiply(translation(...position), multiply(r, scalingXYZ(...scale)));
      for (let i = 0; i < mesh.positions.length; i += 3) {
        positions.push(...point(m, Array.from(mesh.positions.slice(i, i + 3))));
        const n = [0, 1, 2].map((j) => mesh.normals[i + j] / scale[j]);
        normals.push(...unit([0, 1, 2].map((j) => r[j] * n[0] + r[4 + j] * n[1] + r[8 + j] * n[2])));
      }
      texCoords.push(...mesh.texCoords);
      indices.push(...Array.from(mesh.indices, (i) => i + start));
    }
    if (positions.length / 3 > 65535) throw new Error('병합 메쉬가 Uint16 정점 한도를 초과했습니다.');
    return { positions: new Float32Array(positions), normals: new Float32Array(normals), texCoords: new Float32Array(texCoords), indices: new Uint16Array(indices) };
  }
  function gloveMesh(first) {
    const pieces = [{ mesh: sphereMedium, scale: [.098, .105, .041] }];
    if (first) {
      pieces.push({ mesh: sphereMedium, position: [0, -.064, 0], scale: [.10, .11, .043] });
    } else {
      for (let i = 0; i < 4; i++) pieces.push({ mesh: sphereMedium, position: [(i - 1.5) * .044, -.085 + Math.abs(i - 1.5) * .009, 0], scale: [.027, .08, .039], rotation: [0, 0, -(1.5 - i) * .13] });
    }
    pieces.push({ mesh: sphereMedium, position: [-.104, -.018, .009], scale: [.044, .085, .043], rotation: [0, 0, .65] });
    return mergeMeshes(pieces);
  }
  const gloveMeshes = { first: gloveMesh(true), standard: gloveMesh(false) };
  function makeGlove(person, { kind = 'infield' } = {}) {
    const size = kind === 'outfield' ? 1.13 : 1;
    const node = add(person.joints.handL, `${person.id}_glove`, { position: [0, -.02, .025], rotation: [0, 0, 0], scale: size });
    const leather = { texture: 'textures/pitcher_glove.png', ...MATERIALS.glove };
    part(node, `${person.id}_glove_shell`, gloveMeshes[kind === 'first' ? 'first' : 'standard'], [0, 0, 0], [1, 1, 1], [142, 86, 45], leather);
    part(node, `${person.id}_glove_pocket`, 'sphereMedium', [0, 0, .04], [.071, .08, .014], [77, 43, 24], { ...leather, castShadow: false });
    part(node, `${person.id}_glove_web`, 'box', [-.06, -.095, .023], [.073, .07, .022], [112, 66, 34], { ...leather, castShadow: false });
    part(node, `${person.id}_glove_strap`, 'box', [0, .061, -.04], [.13, .037, .022], [105, 60, 30], { ...leather, castShadow: false });
    person.glove = { node };
    return person.glove;
  }
  function snapshotPose(person) {
    return Object.fromEntries(Object.entries(person.joints).map(([name, node]) => [name, {
      position: [...(node.position ?? [0, 0, 0])], rotation: [...(node.rotation ?? [0, 0, 0])],
    }]));
  }
  function restorePose(person, pose) {
    for (const [name, transform] of Object.entries(pose)) {
      const node = person.joints[name];
      const position = node.position ?? (node.position = [0, 0, 0]);
      const rotation = node.rotation ?? (node.rotation = [0, 0, 0]);
      for (let i = 0; i < 3; i++) { position[i] = transform.position[i]; rotation[i] = transform.rotation[i]; }
    }
  }
  function blendPose(person, targets, weight) {
    for (const [name, rotation] of Object.entries(targets)) {
      const joint = person.joints[name];
      joint.rotation = lerpVec3(joint.rotation, rotation, weight);
    }
  }
  function groundFeet(person) {
    for (const side of ['L', 'R']) aimWorld(person, person.joints[`shoe${side}`], [0, person.rotation[1] + Math.PI, 0]);
    const low = Math.min(...['L', 'R'].map((side) => worldPoint(person, person.joints[`shoe${side}`], [0, -.039, 0])[1]));
    const up = worldMatrix(person, person.joints.facing)[5];
    person.joints.pelvis.position[1] += (person.position[1] - low) / up;
  }

  // 호출자가 기준 포즈를 복구한 뒤 적용한다. 야수 질주와 후속 주루 모션이 공유한다.
  function applyRunCycle(person, elapsed, amplitude = 1) {
    const j = person.joints, weight = clamp(amplitude), phase = elapsed * 13;
    const swing = Math.sin(phase), cosine = Math.cos(phase);
    j.pelvis.position[1] = .85;
    j.torso.rotation = [.26, 0, -swing * .025 * weight];
    j.neck.rotation = [-.18, 0, 0];
    j.hipL.rotation = [swing * .65 * weight, 0, .035];
    j.hipR.rotation = [-swing * .65 * weight, 0, -.035];
    j.kneeL.rotation = [Math.max(0, -cosine) * .95 * weight, 0, 0];
    j.kneeR.rotation = [Math.max(0, cosine) * .95 * weight, 0, 0];
    j.shoulderL.rotation = [-swing * .55 * weight, 0, -.10];
    j.shoulderR.rotation = [swing * .55 * weight, 0, .10];
    j.elbowL.rotation = [-.85, 0, 0]; j.elbowR.rotation = [-.85, 0, 0];
    groundFeet(person);
    j.pelvis.position[1] += Math.abs(swing) * .07 * weight;
  }

  const versions = new WeakMap();
  function wearTeam(person, team, bodyColor) {
    const version = {};
    versions.set(person, version);
    const outfit = person.outfit;
    const jersey = bodyColor ?? team.color, cap = team.cap ?? team.color;
    const groups = [
      [outfit.jersey, person.jerseyPath, jersey],
      [outfit.cap, 'textures/pitcher_cap.png', cap],
    ];
    // 장비는 tintPath와 tintChannel로 상의/모자 색을 선택한다.
    for (const gear of outfit.gear) groups.push([[gear], gear.tintPath,
      tone(gear.tintChannel === 'cap' ? cap : team.color, gear.tintFactor ?? 1)]);
    for (const [nodes, path, color] of groups) {
      if (!color) continue;
      for (const node of nodes) { node.color = [...color]; node.texture = undefined; }
      if (!path || !nodes.length) continue;
      window.TEXTURE_UTILS.tintTexture(path, color).then((texture) => {
        if (texture && versions.get(person) === version) for (const node of nodes) node.texture = texture;
      });
    }
    for (const patch of person.patches) patch.visible = Boolean(team.mark);
    for (const decal of person.decals) {
      decal.texture = team.mark; decal.visible = Boolean(team.mark);
      decal.meshScale[0] = decal.decalHeight * (team.markAspect ?? 1);
    }
  }

  window.FIELDER_PARTS = { DEG, MATERIALS, tone, cropUV, wireMesh, clamp, smoothstep, add, part, addEmblem, makeHumanoid, makeGlove, makeHelmet, mergeMeshes,
    snapshotPose, restorePose, blendPose, groundFeet, applyRunCycle,
    worldPoint, aimWorld, solveArm, solveLeg, wearTeam };
})();
