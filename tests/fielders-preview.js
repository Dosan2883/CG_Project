'use strict';
// 5단계 게임 연결과 독립적인 개발용 확인 장면.
const catcherModule = window.FIELDER_CATCHER;
const defenseModule = window.FIELDER_DEFENSE;
window.SCENE_MODELS = [
  { id: 'preview_people', children: [catcherModule.node, ...defenseModule.fielders.map((f) => f.node)] },
  { primitive: 'plane', meshScale: [220, 1, 220], color: [87, 115, 74] },
];
window.ACTIVE_LIGHTING = { skyColor: [.13, .19, .25, 1], ambientLight: [.48, .48, .48], mainLightPos: [-4, 12, -7], mainLightColor: [1, .97, .91],
  shadow: { enabled: true, center: [0, 0, 1], halfSize: 5 } };
window.updateBaseballScene = (timeSec) => { catcherModule.update(timeSec); defenseModule.update(timeSec); };
window.view = (kind) => {
  const first = defenseModule.fielders[0].pos, center = defenseModule.fielders[5].pos;
  const cameras = {
    front: [[0, 1.40, -1.8], [0, .70, 1]], back: [[1.5, 1.6, 3.6], [0, .7, 1.1]], side: [[2.8, 1.25, 1.2], [0, .65, 1.1]],
    infield: [[first[0] - 2.2, 1.8, first[2] + 2.4], [first[0], .9, first[2]]],
    outfield: [[center[0] - 2.2, 1.8, center[2] + 2.4], [center[0], .9, center[2]]],
  };
  const [eye, target] = cameras[kind];
  window.ACTIVE_CAMERA = { eye, target, up: [0, 1, 0], fov: Math.PI / 4 };
};
window.receive = () => catcherModule.catchAt(document.getElementById('course').value.split(',').map(Number), .65);
window.chase = (reach) => {
  const p = defenseModule.fielders[0].pos;
  defenseModule.chaseBall([p[0] - 5, 0, p[2] + 3], 2.3, reach);
  window.ACTIVE_CAMERA = { eye: [p[0] - 7, 3.2, p[2] + 7], target: [p[0] - 2.5, .8, p[2] + 1.5], up: [0, 1, 0], fov: Math.PI / 4 };
};
let alternate = false;
window.team = () => {
  alternate = !alternate;
  const team = alternate ? { color: [98, 59, 148], cap: [65, 31, 105], mark: 'textures/mark_deokjin.png' }
    : { color: [40, 100, 220], cap: [28, 60, 130], mark: 'textures/mark_wansan.png' };
  window.FIELDER_PARTS.wearTeam(catcherModule.node, team); defenseModule.setTeam(team);
};
view('front'); team();
