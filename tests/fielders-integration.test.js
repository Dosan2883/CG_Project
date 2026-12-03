'use strict';

// 브라우저 없이 실제 모듈·게임 유니폼·세리머니를 함께 로드하는 통합 검증.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const modules = ['models/fielders/parts.js', 'models/fielders/catcher.js',
  'models/fielders/fielders.js', 'models/fielders/umpires.js',
  'models/fielders/runners.js', 'models/fielders/index.js'];
function scripts() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  return Array.from(html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g), (m) => m[1]);
}
function walk(node, visit) { visit(node); for (const child of node.children ?? []) walk(child, visit); }
function find(node, id) {
  if (node.id === id) return node;
  for (const child of node.children ?? []) { const match = find(child, id); if (match) return match; }
  return undefined;
}
function near(actual, expected, epsilon = 0.003) {
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} differs from ${expected}`);
}
function color(actual, expected) { assert.deepEqual(Array.from(actual), Array.from(expected)); }
function setup({ game = false } = {}) {
  let clock = 0;
  const priorFrames = [], uniforms = [];
  const priorRoot = { id: 'existing_scene', children: [] };
  const context = vm.createContext({ window: {
    SCENE_MODELS: [priorRoot],
    updateBaseballScene: (time, dt) => priorFrames.push([time, dt]),
    PITCHER_BATTER: {
      pitcher: { visible: true }, batter: { visible: true },
      applyTeamUniforms: (bat, field) => uniforms.push({ bat, field }),
    },
    STADIUM_INFO: { dugoutOffset: 14.5 },
    STADIUM_PARTS: { FOUL: Math.PI / 4, dir: (a) => [Math.sin(a), 0, -Math.cos(a)] },
    ACTIVE_CAMERA: { eye: [0, 2, 4], target: [0, 1, 0], fov: 1 },
  }, performance: { now: () => clock * 1000 }, console, setTimeout, clearTimeout });
  const load = (file) => vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  const ordered = scripts();
  for (const file of ['common/matrix.js', 'common/provided_sphere_data.js', 'common/primitives.js', 'common/texture_utils.js',
    ...ordered.filter((file) => modules.includes(file))]) load(file);
  if (game) for (const file of ordered.filter((file) => ['models/game/rules.js',
    'models/game/uniforms.js', 'models/game/celebration.js'].includes(file))) load(file);
  return { context, window: context.window, F: context.window.FIELDERS, priorRoot, priorFrames, uniforms,
    at: (t) => { clock = t; }, load };
}

test('main entry replaces the legacy fielders script with the modules in dependency order', () => {
  const ordered = scripts();
  assert.equal(ordered.includes('models/fielders.js'), false);
  assert.deepEqual(ordered.filter((file) => file.startsWith('models/fielders/')), modules);
  assert.ok(ordered.indexOf(modules[0]) > ordered.indexOf('models/pitcher_batter/motion.js'));
  assert.ok(ordered.indexOf(modules.at(-1)) < ordered.indexOf('models/game/rules.js'));
  for (const file of ordered) assert.ok(fs.existsSync(path.join(root, file)), `missing script ${file}`);
});

test('live FIELDERS facade registers one articulated defense and keeps the public interface', () => {
  const { window, F, priorRoot } = setup();
  assert.ok(F);
  for (const method of ['wearTeam', 'setTeam', 'setTeamColor', 'catchAt', 'resetMitt',
    'callStrike', 'chaseBall', 'resetFielders']) assert.equal(typeof F[method], 'function', method);
  assert.equal(F.fielders.length, 7);
  assert.equal(F.baseUmpires.length, 3);
  assert.equal(F.catcher, window.FIELDER_CATCHER.node);
  assert.equal(F.fielders, window.FIELDER_DEFENSE.fielders);
  assert.equal(window.SCENE_MODELS[0], priorRoot);
  const roots = window.SCENE_MODELS.filter((n) => n.id === 'fielders_root');
  assert.equal(roots.length, 1);
  const live = roots[0], ids = new Set();
  let catchers = 0, mitts = 0;
  walk(live, (n) => {
    assert.ok(!ids.has(n.id), `duplicate live node ${n.id}`); ids.add(n.id);
    if (n === F.catcher) catchers++;
    if (n.id === 'catcher_mitt') mitts++;
  });
  assert.equal(catchers, 1); assert.equal(mitts, 1);
  assert.equal(live.children.includes(window.FIELDER_CATCHER.mitt), false);
  assert.equal(find(F.catcher.joints.handL, 'catcher_mitt'), window.FIELDER_CATCHER.mitt);
  for (const f of F.fielders) assert.ok(live.children.includes(f.node));
  for (const umpire of [F.umpire, ...F.baseUmpires]) assert.ok(live.children.includes(umpire));
});

test('live frame chain advances catcher and chaser, retains the previous updater, and restores strike arm', () => {
  const { window, F, priorFrames, at } = setup();
  at(0); F.catchAt([0.385, 1.42, 0.2], 0.45);
  window.updateBaseballScene(0.45, 0.016);
  const pocket = window.FIELDER_CATCHER.getPocketPosition();
  [0.385, 1.42, 0.50].forEach((v, i) => near(pocket[i], v));
  assert.deepEqual(priorFrames, [[0.45, 0.016]]);
  at(0.45); F.resetMitt(); window.updateBaseballScene(0.85, 0.02);
  [0, 0.85, 0.55].forEach((v, i) => near(window.FIELDER_CATCHER.getPocketPosition()[i], v));

  const first = F.fielders[0], target = [first.pos[0] + 3, 0, first.pos[2] - 4];
  at(1); assert.equal(F.chaseBall(target, 1, true), first.name);
  window.updateBaseballScene(2, 0.016);
  near(first.node.position[0], target[0]); near(first.node.position[2], target[2]);
  F.resetFielders();
  near(first.node.position[0], first.pos[0]); near(first.node.position[2], first.pos[2]);

  const arm = find(F.umpire, 'umpire_arm'); assert.ok(arm);
  at(3); F.callStrike(); window.updateBaseballScene(3.15, 0.016);
  assert.ok(Math.abs(arm.rotation[2]) > 1);
  at(3.2); F.callStrike(); window.updateBaseballScene(3.3, 0.016);
  assert.ok(Math.abs(arm.rotation[2]) > 0.5);
  window.updateBaseballScene(4.5, 0.016); near(arm.rotation[2], 0);
  assert.equal(priorFrames.length, 6);
  assert.deepEqual(priorFrames.at(-1), [4.5, 0.016]);
});

test('team delegation dresses all eight defenders while generic bench and manager aliases stay compatible', () => {
  const { window, F, uniforms } = setup({ game: true });
  const G = window.GAME_CONTROLLER, team = G.TEAMS.wansan;
  const originalUmpireColor = Array.from(F.umpire.body.color);
  G.dressTeams('deokjin', 'wansan');
  assert.equal(uniforms.length, 1);
  assert.equal(uniforms[0].bat, G.TEAMS.deokjin); assert.equal(uniforms[0].field, team);
  for (const person of [F.catcher, ...F.fielders.map((f) => f.node)]) {
    color(person.body.color, team.color); color(person.cap.color, team.cap);
    for (const d of person.decals) { assert.equal(d.texture, team.mark); assert.equal(d.visible, true); }
  }
  color(F.umpire.body.color, originalUmpireColor);
  const dugout = window.SCENE_MODELS.find((n) => n.id === 'dugout_people'); assert.ok(dugout);
  const managers = dugout.children.filter((n) => n.id.startsWith('manager_'));
  const bench = dugout.children.filter((n) => n.id.startsWith('bench_'));
  assert.equal(managers.length, 2); assert.equal(bench.length, 16);
  for (const person of [...managers, ...bench]) for (const alias of ['body', 'cap', 'decals', 'patches']) assert.ok(person[alias]);
  for (const manager of managers) color(manager.body.color, [45, 45, 55]);
  G.battingTeamKey = () => 'wansan';
  G.updateBench({ choosing: false, over: false, bases: [true, false, false] });
  assert.equal(bench.filter((n) => n.id.startsWith('bench_wansan_') && n.visible).length, 7);
  assert.equal(bench.filter((n) => n.id.startsWith('bench_deokjin_') && n.visible).length, 0);
});

test('actual celebration reuses generic people and hides/restores the complete integrated defense', () => {
  const { window } = setup({ game: true });
  const G = window.GAME_CONTROLLER, field = window.SCENE_MODELS.find((n) => n.id === 'fielders_root');
  const dugout = window.SCENE_MODELS.find((n) => n.id === 'dugout_people');
  const podium = window.SCENE_MODELS.find((n) => n.id === 'celebration_podium');
  const champions = podium.children.filter((n) => n.id.startsWith('champion_'));
  assert.equal(champions.length, 9);
  G.celebrate('deokjin');
  assert.equal(podium.visible, true); assert.equal(field.visible, false); assert.equal(dugout.visible, false);
  assert.equal(window.PITCHER_BATTER.pitcher.visible, false); assert.equal(window.PITCHER_BATTER.batter.visible, false);
  for (const champion of champions) color(champion.body.color, G.TEAMS.deokjin.color);
  G.stopCelebration();
  assert.equal(podium.visible, false); assert.equal(field.visible, true); assert.equal(dugout.visible, true);
  assert.equal(window.PITCHER_BATTER.pitcher.visible, true); assert.equal(window.PITCHER_BATTER.batter.visible, true);
});
