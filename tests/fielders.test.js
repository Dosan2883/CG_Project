'use strict';

// 실행: node --test tests/fielders.test.js (외부 패키지 없이 실제 메쉬/행렬을 사용)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
function setup() {
  let time = 0;
  const context = vm.createContext({ window: {}, performance: { now: () => time * 1000 }, console });
  for (const file of ['common/matrix.js', 'common/provided_sphere_data.js', 'common/primitives.js', 'common/texture_utils.js',
    'models/fielders/parts.js', 'models/fielders/catcher.js', 'models/fielders/fielders.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  return { context, parts: context.window.FIELDER_PARTS, catcher: context.window.FIELDER_CATCHER,
    defense: context.window.FIELDER_DEFENSE, at: (t) => { time = t; } };
}
function near(a, b, epsilon = 1e-5) { assert.ok(Math.abs(a - b) < epsilon, `${a} differs from ${b}`); }
function walk(node, visit) { visit(node); for (const child of node.children ?? []) walk(child, visit); }
function finite(node) {
  walk(node, (n) => { for (const key of ['position', 'rotation', 'meshOffset', 'meshScale']) {
    const v = n[key]; if (v !== undefined) assert.ok((Array.isArray(v) ? v : [v]).every(Number.isFinite), `${n.id}.${key}`);
  } });
}
function feet(parts, person) {
  for (const side of ['L', 'R']) near(parts.worldPoint(person, person.joints[`shoe${side}`], [0, -.039, 0])[1], person.position[1]);
}

test('staged modules leave the live scene and FIELDERS interface untouched', () => {
  const { context, catcher, defense } = setup();
  assert.equal(context.window.FIELDERS, undefined);
  assert.equal(context.window.SCENE_MODELS, undefined);
  assert.equal(context.window.updateBaseballScene, undefined);
  assert.equal(defense.fielders.length, 7);
  const ids = new Set();
  for (const person of [catcher.node, ...defense.fielders.map((f) => f.node)]) {
    for (const alias of ['body', 'cap', 'decals', 'patches', 'outfit', 'joints']) assert.ok(person[alias]);
    walk(person, (n) => { assert.ok(!ids.has(n.id), `duplicate ${n.id}`); ids.add(n.id); });
  }
});

test('all players face home through the -Z adapter and ready feet are grounded', () => {
  const { parts, catcher, defense } = setup();
  for (const f of defense.fielders) {
    const front = parts.worldPoint(f.node, f.node.joints.facing, [0, 0, 1]);
    const dx = front[0] - f.pos[0], dz = front[2] - f.pos[2];
    assert.ok(dx * -f.pos[0] + dz * -f.pos[2] > 0);
    feet(parts, f.node); finite(f.node);
  }
  feet(parts, catcher.node); finite(catcher.node);
  assert.ok(defense.fielders[0].node.joints.torso.rotation[0] > defense.fielders[5].node.joints.torso.rotation[0]);
  assert.notEqual(defense.fielders[0].glove.node.children[0].primitive, defense.fielders[1].glove.node.children[0].primitive);
});

test('catcher pocket reaches every game course, absorbs impact, then resets', () => {
  const { parts, catcher, at } = setup();
  const courses = [-.385, 0, .385].flatMap((x) => [.28, .583, .85, 1.117, 1.42].map((y) => [x, y]));
  let clock = 0;
  for (const [x, y] of courses) {
    at(clock); catcher.catchAt([x, y, .2], .45);
    for (let i = 0; i <= 45; i++) {
      catcher.update(clock + i / 100); finite(catcher.node); feet(parts, catcher.node);
    }
    const p = catcher.getPocketPosition();
    near(p[0], x, .003); near(p[1], y, .003); near(p[2], .50, .003);
    catcher.update(clock + .51);
    near(catcher.getPocketPosition()[2], .54, .004);
    catcher.update(clock + .70);
    assert.equal(catcher.getPhase(), 'holding');
    const framed = catcher.getPocketPosition();
    assert.ok(Math.abs(framed[0]) <= Math.abs(x) + .001);
    assert.ok(Math.abs(framed[1] - .85) <= Math.abs(y - .85) + .001);
    at(clock + .70); catcher.resetMitt(); catcher.update(clock + 1.10);
    const rest = catcher.getPocketPosition();
    [0, .85, .55].forEach((v, i) => near(rest[i], v, .003));
    clock += 2;
  }
});

test('chase blends opposite strides into held catch/miss poses and fully resets', () => {
  const { parts, defense, at } = setup();
  const f = defense.fielders[0], ready = JSON.stringify(parts.snapshotPose(f.node));
  const target = [f.pos[0] - 6, 0, f.pos[2] + 4];
  for (const reach of [true, false]) {
    at(0); assert.equal(defense.chaseBall(target, 1, reach), '1루수');
    defense.update(.12);
    assert.ok(f.node.joints.hipL.rotation[0] * f.node.joints.hipR.rotation[0] < 0);
    assert.ok(f.node.joints.shoulderL.rotation[0] * f.node.joints.hipL.rotation[0] < 0);
    for (let i = 0; i <= 100; i++) {
      defense.update(i / 100); finite(f.node);
      for (const side of ['L', 'R']) assert.ok(parts.worldPoint(f.node, f.node.joints[`shoe${side}`], [0, -.039, 0])[1] >= -1e-5);
    }
    const k = reach ? 1 : .55;
    near(f.node.position[0], f.pos[0] + (target[0] - f.pos[0]) * k);
    near(f.node.position[2], f.pos[2] + (target[2] - f.pos[2]) * k);
    const held = JSON.stringify(parts.snapshotPose(f.node)); defense.update(10);
    assert.equal(JSON.stringify(parts.snapshotPose(f.node)), held);
    defense.resetFielders();
    assert.equal(JSON.stringify(parts.snapshotPose(f.node)), ready);
    near(f.node.position[0], f.pos[0]); near(f.node.position[2], f.pos[2]);
  }
  defense.chaseBall(target, 0, true); defense.update(0); finite(f.node);
});

test('team changes discard stale async tints and retain fixed material colors', async () => {
  const { context, parts, catcher, defense } = setup();
  const pending = [];
  context.window.TEXTURE_UTILS = { tintTexture: (path, color) => new Promise((resolve) => pending.push({ path, color, resolve })) };
  const a = { color: [20, 40, 80], cap: [10, 20, 30], mark: 'first', markAspect: 2 };
  const b = { color: [100, 50, 140], cap: [70, 30, 100], mark: 'second', markAspect: 1.5 };
  const maskColor = JSON.stringify(catcher.mask.color);
  parts.wearTeam(catcher.node, a); const split = pending.length;
  parts.wearTeam(catcher.node, b); defense.setTeam(b);
  pending.slice(split).forEach((p) => p.resolve(`new:${p.path}`)); await Promise.resolve();
  pending.slice(0, split).forEach((p) => p.resolve(`old:${p.path}`)); await Promise.resolve();
  assert.ok(catcher.node.body.texture.startsWith('new:'));
  assert.equal(JSON.stringify(catcher.mask.color), maskColor);
  for (const d of catcher.node.decals) { assert.equal(d.texture, 'second'); near(d.meshScale[0], d.decalHeight * 1.5); }
  for (const f of defense.fielders) assert.equal(JSON.stringify(f.node.body.color), JSON.stringify(b.color));
});

test('custom geometry is finite, indexed safely, and equipment textures exist', () => {
  const { catcher, defense } = setup();
  const seen = new Set();
  for (const person of [catcher.node, ...defense.fielders.map((f) => f.node)]) walk(person, (node) => {
    const mesh = node.primitive;
    if (!mesh || typeof mesh === 'string' || seen.has(mesh)) return;
    seen.add(mesh);
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.equal(mesh.texCoords.length, mesh.positions.length / 3 * 2);
    for (const key of ['positions', 'normals', 'texCoords']) assert.ok(Array.from(mesh[key]).every(Number.isFinite));
    assert.ok(Array.from(mesh.indices).every((index) => index >= 0 && index < mesh.positions.length / 3));
  });
  for (const name of ['chest', 'legguard', 'mitt']) {
    const data = fs.readFileSync(path.join(root, `textures/catcher_${name}.png`));
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    assert.equal(data.readUInt32BE(16), 512); assert.equal(data.readUInt32BE(20), 512);
  }
});
