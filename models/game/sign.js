'use strict';

// [역할 3: 게임] 경기장 이름 간판 — 정문(홈 뒤 외벽 앞 건물) 꼭대기 간판(어두운 판 위 빨간 판) 위에 "덕진 중앙처리장"
//   글자는 캔버스에 그려 텍스처로 붙임 (배경 투명 → blend: 'alpha')
//   낮: 햇빛을 받는 흰 글자 / 밤: 글자가 스스로 빛나고(emissive) 뒤에 번지는 빛(더하기 혼합) 한 겹이 켜짐
//   정문 위치·방향은 stadium_model.js의 STADIUM_INFO.mainGate에서 받음
(function () {
  const gate = window.STADIUM_INFO?.mainGate;
  if (!gate) return;

  const NAME = '덕진 중앙처리장';
  const SIGN_W = 11.6, SIGN_H = 2.9;        // 글자 판 크기(m): 간판의 빨간 판(13.8 × 2.9m, stadium_model.js) 안에 들어감
  const SIGN_Y = gate.height - 3.6;         // 간판 가운데 높이 (처마 바로 아래)
  const SIGN_Z = gate.front + 0.6;          // 빨간 판 앞면(정문 앞면 + 0.55m)보다 살짝 앞

  // 글자 그림. glow = true면 번지는 빛(밤에만 켜는 겹)
  function drawName(glow) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.font = 'bold 132px "Malgun Gothic", "Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (glow) {
      ctx.shadowColor = 'rgba(255, 214, 120, 1)';
      ctx.shadowBlur = 36;
      ctx.fillStyle = 'rgba(255, 214, 120, 0.55)';
      for (let k = 0; k < 3; k++) ctx.fillText(NAME, 512, 132, 960); // 여러 번 겹쳐 그려 빛을 진하게
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(NAME, 512, 132, 960);
    }
    return canvas;
  }

  // 정문 로컬 좌표(x = 가로, y = 위, z = 바깥쪽) → 세계 좌표
  const cos = Math.cos(gate.yaw), sin = Math.sin(gate.yaw);
  const at = (x, y, z) => [gate.position[0] + cos * x + sin * z, y, gate.position[2] - sin * x + cos * z];

  const text = {
    id: 'stadium_sign_text', primitive: 'quad', position: at(0, SIGN_Y, SIGN_Z), rotation: [0, gate.yaw, 0],
    meshScale: [SIGN_W, SIGN_H, 1], color: [255, 255, 255], texture: drawName(false), blend: 'alpha',
    emissive: false, castShadow: false,
  };
  const glow = {
    id: 'stadium_sign_glow', primitive: 'quad', position: at(0, SIGN_Y, SIGN_Z + 0.03), rotation: [0, gate.yaw, 0],
    meshScale: [SIGN_W, SIGN_H, 1], color: [255, 255, 255], texture: drawName(true), blend: 'add',
    emissive: true, fog: false, castShadow: false, visible: false,
  };
  window.SCENE_MODELS = window.SCENE_MODELS ?? [];
  window.SCENE_MODELS.push({ id: 'stadium_sign', children: [text, glow] });

  // 낮·밤이 바뀔 때만 켜고 끔 (lighting.js의 window.isNight)
  let lit = null;
  function update() {
    const night = !!window.isNight?.();
    if (night === lit) return;
    lit = night;
    text.emissive = night;
    glow.visible = night;
  }
  const prevUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    if (typeof prevUpdate === 'function') prevUpdate(timeSec, dt);
    update();
  };
})();
