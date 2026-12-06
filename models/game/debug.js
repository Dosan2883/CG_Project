'use strict';

// [역할 3: 게임] 디버그 — 게임을 시작하지 않고 투수·타자 모션 확인
//   시작 화면에서 "디버깅" 버튼을 누르면 캔버스 오른쪽 아래에 디버그 패널이 나옴 (왼쪽은 타자가 보이는 자리)
//   패널의 "처음으로"를 누르면 시작 화면으로 돌아감
//   시점은 화면 위 카메라 버튼으로 바꿈 (게임·디버깅 모두 같은 버튼)
//   역할 2의 모션 함수(pitcher_batter/motion.js)를 그대로 부름:
//     preparePitch(와인드업 시간) → triggerPitch(도착점, 비행 시간, 시작 시각) / startSwing(공 위치, 임팩트까지 시간, 시작 시각) / resetPose()
(function () {
  const G = window.GAME_CONTROLLER;
  const pb = window.PITCHER_BATTER;
  const overlay = document.getElementById('gameOverlay');
  if (!G || !pb || !overlay) return;
  const { RULES, ZONES } = G;

  const WINDUP = RULES.batting.windupMs / 1000;
  const TRAVEL = 0.65;    // 공 비행 시간 (초)
  const timers = [];
  const later = (sec, fn) => timers.push(setTimeout(fn, sec * 1000));
  function stopAll() {
    while (timers.length) clearTimeout(timers.pop());
    G.hideBall?.(); // 날아가던 타구도 멈춤 (다음 투구와 겹치지 않게)
  }

  // 효과음 (effects.js의 sfx): 투구 "휙", 배트 "딱", 미트 "팡", 배트 휘두르는 바람 소리
  const sfx = (name, opts) => G.sfx?.(name, opts);
  const SWING_CONTACT = 0.58; // 스윙만 할 때: 누른 뒤 배트가 공 높이를 지나기까지 (초)
  const swish = (contactIn) => later(Math.max(0, contactIn - 0.15), () => sfx('pitch', { duration: 0.28 }));

  // 투구 모션: 와인드업 → 릴리스("휙") → 공이 zone 칸으로 날아감
  //   스윙 없이: 포수 미트에 "팡" / 투구 + 스윙: 배트에 "딱" 하고 공이 날아감 → 잠시 뒤 공 숨김
  function debugPitch(zone = 1, thenSwing = false) {
    stopAll();
    pb.resetPose();
    window.FIELDERS?.resetPose();
    pb.preparePitch(WINDUP);
    later(WINDUP, () => {
      const start = G.nowSec();
      const target = ZONES[zone].target;
      pb.triggerPitch(target, TRAVEL, start);
      sfx('pitch', { duration: TRAVEL });
      if (thenSwing) {
        pb.startSwing(target, TRAVEL, start); // 공이 도착하는 순간 배트가 공 위치를 지나도록
        swish(TRAVEL);
        later(TRAVEL, () => { sfx('crack'); G.hitFlight?.('double'); });
        later(TRAVEL + 3.2, () => { pb.finishPitch(); pb.ball.visible = false; });
      } else {
        window.FIELDERS?.catchAt(target, TRAVEL);
        later(TRAVEL, () => { sfx('catch'); window.FIELDERS?.receiveBall(); });
        later(TRAVEL + 1.4, () => { pb.finishPitch(); pb.ball.visible = false; window.FIELDERS?.resetMitt(); });
      }
    });
  }

  // 스윙 모션: 지금 바로 zone 높이로 휘두름 (배트 바람 소리)
  function debugSwing(zone = 1) {
    debugReset();
    pb.startSwing(ZONES[zone].target, SWING_CONTACT);
    swish(SWING_CONTACT);
  }

  function debugReset() {
    stopAll();
    pb.resetPose();
    window.FIELDERS?.resetPose();
  }

  // ------------------------------------------------------------------
  // 패널
  // ------------------------------------------------------------------


  const panel = document.createElement('div');
  panel.className = 'd-panel';
  panel.innerHTML = `
    <div class="d-title">디버그 · 모션 확인 <span class="d-status"></span></div>
    <div class="d-row"><span>투구</span>${ZONES.map((z, i) => `<button type="button" data-pitch="${i}">${z.label}</button>`).join('')}</div>
    <div class="d-row"><span>스윙</span>${ZONES.map((z, i) => `<button type="button" data-swing="${i}">${z.label}</button>`).join('')}</div>
    <div class="d-row"><span>둘 다</span><button type="button" data-both="1">투구 + 스윙 (가운데)</button></div>
    <div class="d-row"><span>세리머니</span>
      <button type="button" data-celebrate="deokjin">덕진 우승</button>
      <button type="button" data-celebrate="wansan">완산 우승</button>
      <button type="button" data-celebrate="draw">무승부</button>
      <button type="button" data-celebrate="stop">끄기</button>
    </div>
    <div class="d-row"><span>스탯</span><button type="button" data-stats="1">스탯 화면 (예시 기록)</button></div>
    <div class="d-row"><button type="button" data-back="1">← 처음으로</button></div>
  `;
  overlay.append(panel);

  const statusEl = () => panel.querySelector('.d-status');
  function say(text) {
    const el = statusEl();
    if (el) el.textContent = text;
  }

  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    b.blur();
    const label = (i) => ZONES[i].label;
    if (b.dataset.pitch != null) { debugPitch(Number(b.dataset.pitch)); say(`▶ 투구 (${label(Number(b.dataset.pitch))})`); }
    else if (b.dataset.swing != null) { debugSwing(Number(b.dataset.swing)); say(`▶ 스윙 (${label(Number(b.dataset.swing))})`); }
    else if (b.dataset.both != null) { debugPitch(1, true); say('▶ 투구 + 스윙 (가운데)'); }
    else if (b.dataset.celebrate) { // 우승 세리머니 (단상 점프 + 폭죽, celebration.js)
      const team = b.dataset.celebrate;
      if (team === 'stop') { G.stopCelebration?.(); say('세리머니 끔'); }
      else if (team === 'draw') { G.stopCelebration?.(); G.emptyField?.(); say('▶ 무승부: 필드 비움'); }
      else { G.stopCelebration?.(); G.celebrate?.(team); G.cheer?.(1.4, 4); say(`▶ ${G.TEAMS[team].short} 우승 세리머니`); }
    }
    else if (b.dataset.stats) { // 경기 기록 화면을 예시 숫자로 (stats.js)
      G.showStats?.({
        teams: { me: 'deokjin', cpu: 'wansan' }, order: 'defense', inning: 5, score: { me: 5, cpu: 3 },
        stats: {
          me: { runs: 5, hits: 8, singles: 5, doubles: 2, homeruns: 1, walks: 3, strikeouts: 4, fieldOuts: 7, fouls: 10, pitches: 68 },
          cpu: { runs: 3, hits: 6, singles: 4, doubles: 1, homeruns: 1, walks: 2, strikeouts: 6, fieldOuts: 5, fouls: 7, pitches: 74 },
        },
      });
      say('▶ 스탯 화면 (예시)');
    }
    else if (b.dataset.back) { // 처음으로: 패널을 바로 닫고 시작 화면으로
      G.hideStats?.();
      G.stopCelebration?.();
      debugReset();
      panel.style.display = 'none';
      wasVisible = false;
      G.showTitle?.();
    }
  });

  // 디버깅 화면에서만 보임. 들어올 때 포수 뒤 시점으로, 나갈 때(처음으로) 하던 모션을 멈추고 자세를 되돌림
  let wasVisible = false;
  const prevUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    if (typeof prevUpdate === 'function') prevUpdate(timeSec, dt);
    const visible = G.introPhase?.() === 'debug';
    if (visible !== wasVisible) {
      panel.style.display = visible ? '' : 'none';
      if (visible) {
        window.setCameraPreset?.('catcher');
        say('');
      } else {
        G.stopCelebration?.();
        debugReset();
      }
      wasVisible = visible;
    }
  };
  panel.style.display = 'none';

})();
