'use strict';

// 주심·루심의 심판복, 보호장구와 관절 모션. 씬 등록은 index.js가 담당한다.
(function () {
  const P = window.FIELDER_PARTS;
  const { DEG, add, part, smoothstep, snapshotPose, restorePose, groundFeet } = P;
  const nowSec = () => performance.now() / 1000;
  const SHIRT = [28, 36, 52], COLLAR = [22, 28, 40], SLACKS = [96, 100, 108];
  const BLACK = [18, 22, 30], LEATHER = [20, 22, 26], SILVER = [132, 140, 150];
  const cloth = { ...P.MATERIALS.cloth, castShadow: false };
  const leather = { specular: .16, shininess: 14, castShadow: false };
  const metal = { specular: .70, shininess: 48, castShadow: false };
  const plastic = { specular: .20, shininess: 16, castShadow: false };
  const dirAt = (degrees, radius) => [Math.sin(degrees * DEG) * radius, 0, -Math.cos(degrees * DEG) * radius];
  const primitives = window.getPrimitives();
  const fixedMeshes = new Map();

  // 같은 관절·재질을 쓰는 소형 장식을 병합한다. 원래 ID 노드는 조회용 피벗으로 남긴다.
  function mergeFixedParts(parent, id, nodes, color, material, cacheKey) {
    let mesh = fixedMeshes.get(cacheKey);
    if (!mesh) {
      mesh = P.mergeMeshes(nodes.map((node) => ({
        mesh: typeof node.primitive === 'string' ? primitives[node.primitive] : node.primitive,
        position: node.position, rotation: node.rotation,
        scale: Array.isArray(node.meshScale) ? node.meshScale : [node.meshScale, node.meshScale, node.meshScale],
      })));
      fixedMeshes.set(cacheKey, mesh);
    }
    for (const node of nodes) node.primitive = undefined;
    return part(parent, id, mesh, [0, 0, 0], 1, color, material);
  }

  // 모든 프레임과 가로·세로 바를 한 번 생성한 철망 메쉬로 묶는다.
  function makeMaskMesh() {
    const positions = [], normals = [], texCoords = [], indices = [];
    const unit = (v) => { const size = Math.hypot(...v); return v.map((n) => n / size); };
    function tube(a, b, radius) {
      const axis = unit(b.map((v, i) => v - a[i]));
      const tangent = unit(cross(axis, Math.abs(axis[1]) < .9 ? [0, 1, 0] : [1, 0, 0]));
      const bitangent = cross(axis, tangent), start = positions.length / 3, sides = 8;
      for (let end = 0; end < 2; end++) {
        for (let i = 0; i <= sides; i++) {
          const angle = i / sides * Math.PI * 2;
          const normal = tangent.map((v, j) => v * Math.cos(angle) + bitangent[j] * Math.sin(angle));
          positions.push(...normal.map((v, j) => (end ? b : a)[j] + radius * v));
          normals.push(...normal); texCoords.push(i / sides, end);
          if (end && i < sides) {
            const p = start + i, q = p + sides + 1;
            indices.push(p, p + 1, q, p + 1, q + 1, q);
          }
        }
      }
    }
    function line(points, radius = .007) {
      for (let i = 1; i < points.length; i++) tube(points[i - 1], points[i], radius);
    }
    const rim = Array.from({ length: 33 }, (_, i) => {
      const angle = i / 32 * Math.PI * 2;
      return [.15 * Math.cos(angle), -.012 + .168 * Math.sin(angle), .171];
    });
    line(rim, .009);
    for (const y of [.073, -.017, -.106]) {
      const half = .15 * Math.sqrt(1 - Math.pow((y + .012) / .168, 2));
      line(Array.from({ length: 13 }, (_, i) => {
        const x = -half + i / 12 * half * 2;
        return [x, y, .176 + .040 * Math.sqrt(Math.max(0, 1 - (x / .15) ** 2))];
      }));
    }
    for (const x of [-.052, .052]) {
      line(Array.from({ length: 13 }, (_, i) => {
        const y = -.166 + i / 12 * .310;
        return [x, y, .171 + .046 * Math.sin(i / 12 * Math.PI)];
      }));
    }
    return { positions: new Float32Array(positions), normals: new Float32Array(normals),
      texCoords: new Float32Array(texCoords), indices: new Uint16Array(indices) };
  }
  const UMPIRE_MASK_MESH = makeMaskMesh();

  function addBallBag(person, side, small = false) {
    const sign = side === 'L' ? 1 : -1;
    const bag = add(person.joints.pelvis, `${person.id}_ballbag_${side}`, {
      position: [sign * .225, -.075, -.025], scale: small ? .82 : 1,
    });
    part(bag, `${person.id}_ballbag_${side}_pouch`, 'box', [0, 0, 0], [.065, .19, .14], [22, 26, 36], cloth);
    part(bag, `${person.id}_ballbag_${side}_opening`, 'box', [0, .096, 0], [.069, .012, .144], [10, 12, 17], cloth);
    part(bag, `${person.id}_ballbag_${side}_loop`, 'box', [0, .115, -.045], [.04, .052, .018], BLACK, cloth);
    if (!small) part(bag, `${person.id}_ballbag_${side}_ball`, 'sphereLow', [0, .096, .022], .032, [240, 236, 224],
      { texture: 'textures/baseball.png', specular: .1, shininess: 12, castShadow: false });
    return bag;
  }

  function addPlateEquipment(person) {
    const j = person.joints, id = person.id;
    const mask = add(j.head, `${id}_mask_group`, { position: [0, 0, 0] });
    part(mask, `${id}_mask_cage`, UMPIRE_MASK_MESH, [0, 0, 0], 1, [30, 34, 42], metal);
    const padding = [
      part(mask, `${id}_mask_pad_top`, 'sphereMedium', [0, .133, .142], [.126, .031, .025], LEATHER, leather),
      part(mask, `${id}_mask_pad_chin`, 'sphereMedium', [0, -.145, .144], [.103, .034, .026], LEATHER, leather),
    ];
    // 뒤통수의 가로 밴드와 정수리 방향 두 갈래를 마스크 양옆에 연결한다.
    padding.push(part(mask, `${id}_mask_strap`, 'sphereMedium', [0, .004, -.113], [.133, .018, .025], LEATHER, leather));
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      padding.push(part(mask, `${id}_mask_strap_side_${side}`, 'box', [sign * .129, .018, .019], [.015, .025, .26], LEATHER, leather),
        part(mask, `${id}_mask_strap_crown_${side}`, 'box', [sign * .045, .068, -.119], [.018, .14, .016], LEATHER,
          { ...leather, rotation: [0, 0, -sign * .48] }));
    }
    mergeFixedParts(mask, `${id}_mask_padding_mesh`, padding, LEATHER, leather, 'mask_padding');
    part(mask, `${id}_throat_guard`, 'box', [0, -.205, .155], [.104, .069, .017], BLACK,
      { ...plastic, rotation: [-.20, 0, 0] });
    addBallBag(person, 'L'); addBallBag(person, 'R');
    const indicator = part(j.handL, `${id}_indicator`, 'box', [0, -.015, .047], [.054, .075, .019], BLACK, plastic);
    const dials = [-1, 1].map((sign) => part(indicator, `${id}_indicator_dial_${sign}`, 'sphereLow', [sign * .015, .011, .012],
      [.009, .015, .005], [125, 130, 136], plastic));
    mergeFixedParts(indicator, `${id}_indicator_dials_mesh`, dials, [125, 130, 136], plastic, 'indicator_dials');
    for (const side of ['L', 'R']) part(j[`shoe${side}`], `${id}_shoe_plate_${side}`, 'sphereMedium', [0, .049, .085],
      [.071, .023, .096], BLACK, { specular: .25, shininess: 22, castShadow: false });
    person.mask = mask; person.indicator = indicator;
  }

  function setReady(person, plate) {
    const j = person.joints, flex = (plate ? 16 : 14) * DEG;
    j.pelvis.position = [0, plate ? .85 : .86, 0];
    j.torso.rotation = [(plate ? 12 : 9) * DEG, 0, 0];
    j.neck.rotation = [-(plate ? 10 : 7) * DEG, 0, 0];
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      j[`hip${side}`].rotation = [-flex * .5, sign * .08, sign * .14];
      j[`knee${side}`].rotation = [flex, 0, 0];
      j[`shoulder${side}`].rotation = [-.10, 0, plate && side === 'R' ? 0 : -sign * .10];
      j[`elbow${side}`].rotation = [plate ? (side === 'L' ? -75 : -12) * DEG : -34 * DEG, 0, 0];
      j[`hand${side}`].rotation = [0, side === 'L' ? -.15 : .10, 0];
    }
    groundFeet(person);
  }

  function makeUmpire(id, position, plate = false) {
    const person = P.makeHumanoid(id, position, {
      color: SHIRT, height: 1.82, detail: plate ? 'high' : 'medium', logo: false,
      pantsColor: SLACKS, pantsTexture: undefined, sockColor: [26, 28, 34], shoeColor: BLACK,
      capBrimScale: [.088, .007, .052],
    });
    const j = person.joints;
    if (plate) { person.rotation = [0, 0, 0]; j.shoulderR.id = 'umpire_arm'; j.torso.meshScale[2] = .30; }
    // 심판복은 팀 유니폼 갱신에 참여하지 않는 고정 팔레트다.
    for (const node of person.outfit.pants) { node.color = [...SLACKS]; node.texture = undefined; }
    for (const node of person.outfit.cap) node.color = [...BLACK];
    const tint = window.PITCHER_BATTER?.tintTexture;
    if (typeof tint === 'function') {
      for (const [nodes, path, color] of [[person.outfit.jersey, 'textures/pitcher_uniform.png', SHIRT],
        [person.outfit.cap, 'textures/pitcher_cap.png', BLACK]]) {
        tint(path, color).then((texture) => {
          if (texture) for (const node of nodes) node.texture = texture;
        });
      }
    }
    const front = plate ? .151 : .131;
    const collarParts = [part(j.torso, `${id}_collar`, 'cylinder', [0, .49, 0], [.15, .043, .15], COLLAR, cloth)];
    for (const sign of [-1, 1]) collarParts.push(part(j.torso, `${id}_collar_tip_${sign}`, 'box', [sign * .047, .464, front],
      [.06, .058, .012], COLLAR, { ...cloth, rotation: [0, 0, sign * .42] }));
    collarParts.push(part(j.torso, `${id}_shirt_placket`, 'box', [0, .399, front], [.024, .137, .01], COLLAR, cloth));
    mergeFixedParts(j.torso, `${id}_collar_mesh`, collarParts, COLLAR, cloth, `collar_${plate ? 'plate' : 'base'}`);
    const buttons = Array.from({ length: 3 }, (_, i) => part(j.torso, `${id}_shirt_button_${i}`, 'sphereLow', [0, .446 - i * .038, front + .008],
      [.005, .005, .003], [132, 139, 150], plastic));
    mergeFixedParts(j.torso, `${id}_shirt_buttons_mesh`, buttons, [132, 139, 150], plastic, `buttons_${plate ? 'plate' : 'base'}`);
    part(j.torso, `${id}_chest_badge`, 'box', [.11, .355, front + .002], [.047, .056, .009], [177, 185, 193], plastic);
    part(j.torso, `${id}_chest_badge_center`, 'box', [.11, .355, front + .008], [.028, .034, .006], [49, 61, 78], plastic);
    part(j.pelvis, `${id}_belt_buckle`, 'box', [0, .057, .128], [.046, .032, .012], SILVER, metal);
    if (plate) addPlateEquipment(person);
    else addBallBag(person, 'R', true);
    setReady(person, plate);
    return person;
  }

  const umpire = makeUmpire('umpire', [0, 0, 2.05], true);
  const baseUmpires = [
    ['first', dirAt(49, 31)], ['second', dirAt(6, 44)], ['third', dirAt(-49, 31)],
  ].map(([name, position]) => makeUmpire(`umpire_${name}`, position));
  const people = [umpire, ...baseUmpires].map((node, index) => ({ node, ready: snapshotPose(node), phase: index * .97 }));
  let strike = null;

  function blendPose(person, targets, weight) {
    for (const [name, target] of Object.entries(targets)) {
      const joint = person.joints[name];
      joint.rotation = joint.rotation.map((angle, axis) => angle + (target[axis] - angle) * weight);
    }
  }
  function callStrike() { strike = { start: nowSec() }; }
  function resetPose() {
    strike = null;
    for (const { node, ready } of people) restorePose(node, ready);
  }
  function update(timeSec = nowSec()) {
    const now = Number.isFinite(timeSec) ? timeSec : nowSec();
    for (const { node, ready, phase } of people) {
      restorePose(node, ready);
      const breath = Math.sin(now * 1.8 + phase);
      node.joints.torso.rotation[0] += breath * .010;
      node.joints.neck.rotation[0] -= breath * .006;
    }
    if (!strike) return;
    const elapsed = Math.max(0, now - strike.start);
    if (elapsed >= 1.2) { strike = null; restorePose(umpire, people[0].ready); return; }
    const weight = elapsed < .18 ? smoothstep(elapsed / .18) :
      elapsed <= .85 ? 1 : 1 - smoothstep((elapsed - .85) / .35);
    const recoil = elapsed >= .18 && elapsed < .30 ? Math.sin((elapsed - .18) / .12 * Math.PI * 2) * 8 * DEG : 0;
    blendPose(umpire, {
      torso: [4 * DEG, -8 * DEG, 0], neck: [-4 * DEG, 8 * DEG, 0],
      shoulderR: [-25 * DEG, 0, 135 * DEG], elbowR: [-95 * DEG + recoil, 0, 0],
      handR: [.12, -.15, -.08],
    }, weight);
  }

  window.FIELDER_UMPIRES = { umpire, baseUmpires, callStrike, resetPose, update };
})();
