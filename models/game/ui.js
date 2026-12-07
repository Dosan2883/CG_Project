'use strict';

// [역할 3: 게임] 화면 UI (캔버스 위에 겹쳐 그림)
//   왼쪽 위 점수판(이닝별 점수·B/S/O·주자), 오른쪽 입력 패널, 가운데 알림 문구, 아래 상태 줄
//   버튼을 누르면 game.js의 입력 함수(G.onPitchButton 등)를 부릅니다.
(function () {
  const G = window.GAME_CONTROLLER;
  if (!G) return;
  const { RULES, ZONES } = G;

  const overlay = document.createElement('div');
  overlay.id = 'gameOverlay';
  overlay.innerHTML = '<div class="g-board"></div><div class="g-panel"></div><div class="g-toast"></div>' +
    '<button type="button" class="g-stats-btn">기록 (Tab)</button>' +
    '<div class="g-timing"><div class="g-tbar"></div><div class="g-tpress"></div><div class="g-tnow"></div><div class="g-tlabel"></div></div>';
  document.body.append(overlay);
  const boardEl = overlay.querySelector('.g-board');
  const panelEl = overlay.querySelector('.g-panel');
  const toastEl = overlay.querySelector('.g-toast');
  // 오른쪽 위 "기록" 버튼: 경기 중간에도 기록 화면(stats.js)을 열고 닫음 (Tab과 같음)
  const statsBtn = overlay.querySelector('.g-stats-btn');
  statsBtn.addEventListener('click', () => { statsBtn.blur(); G.toggleStats?.(); });
  const timingEl = overlay.querySelector('.g-timing');
  const tBar = timingEl.querySelector('.g-tbar');
  const tNow = timingEl.querySelector('.g-tnow');
  const tPress = timingEl.querySelector('.g-tpress');
  const tLabel = timingEl.querySelector('.g-tlabel');

  // 화면 가운데 큰 알림 (ms 동안 보였다가 사라짐)
  let toastTimer = null;
  function toast(text, color = '#fff', ms = 1500) {
    toastEl.textContent = text;
    toastEl.style.color = color;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = '0'; }, ms);
  }

  // 캔버스 아래 상태 줄 (투구 결과 한 줄 설명)
  function log(text) {
    const status = document.getElementById('status');
    if (status) status.textContent = text;
  }

  function renderBoard(state) {
    // 왼쪽 위 점수판은 게임을 시작하고 팀까지 고른 뒤에만 보임
    boardEl.style.display = state.choosing ? 'none' : '';
    statsBtn.style.display = state.choosing ? 'none' : '';
    if (state.choosing) return;
    const head = Array.from({ length: RULES.innings }, (_, i) => `<th>${i + 1}</th>`).join('');
    const row = (team, name, half) => {
      const cells = state.line[team].map((v, i) => {
        const now = !state.over && state.inning === i + 1 && state.half === half;
        return `<td class="${now ? 'now' : ''}">${v ?? ''}</td>`;
      }).join('');
      return `<tr><td class="team">${name}</td>${cells}<td class="total">${state.score[team]}</td></tr>`;
    };
    const dots = (n, max, cls) => Array.from({ length: max }, (_, i) => `<span class="g-dot ${i < n ? cls : ''}"></span>`).join('');
    const base = (on, number) => `<span class="g-base g-base-${number} ${on ? 'on' : ''}"></span>`;
    const halfText = state.over ? '경기 종료' : `${state.inning}회${state.half === 'top' ? '초' : '말'} · ${G.playerBatting() ? '공격' : '수비'}`;
    // 위 줄 = 선공 팀(회 초에 공격), 아래 줄 = 후공 팀(회 말에 공격)
    const away = G.awayTeam(), home = G.homeTeam();
    const names = { me: `${G.TEAMS[state.teams.me].short}(나)`, cpu: G.TEAMS[state.teams.cpu].short };
    boardEl.innerHTML = `
      <table><tr><th></th>${head}<th>R</th></tr>${row(away, names[away], 'top')}${row(home, names[home], 'bottom')}</table>
      <div class="g-situ">
        <div class="g-count">
          <div><b>B</b>${dots(state.balls, 3, 'b')}</div>
          <div><b>S</b>${dots(state.strikes, 2, 's')}</div>
          <div><b>O</b>${dots(state.outs, 2, 'o')}</div>
        </div>
        <div class="g-diamond">${base(state.bases[1], 2)}${base(state.bases[2], 3)}${base(state.bases[0], 1)}</div>
        <div class="g-half">${halfText}</div>
      </div>`;
  }

  // 수비 칸 버튼: R 높게 / T 가운데 / Y 낮게 (키보드로도 던짐)
  const PITCH_KEY_LABELS = ['R', 'T', 'Y'];
  function gridHtml(state) {
    return `<div class="g-grid">${ZONES.map((zone, b) =>
      `<button type="button" data-b="${b}" class="${b === state.lastPitchButton ? 'last' : ''}"><b>${PITCH_KEY_LABELS[b]}</b> · ${zone.label}</button>`).join('')}</div>`;
  }

  // 오른쪽 입력 패널: 수비면 칸 버튼, 공격이면 휘두르기/안 휘두르기 버튼, 경기 끝이면 다시 시작
  function renderPanel(state) {
    const disabled = state.busy ? 'disabled' : '';
    panelEl.style.display = state.choosing ? 'none' : '';
    if (state.over) {
      const { me, cpu } = state.score;
      panelEl.innerHTML = `<div class="g-title">경기 종료<br><b class="g-final-score">나 ${me} : ${cpu} CPU</b></div>
        <button type="button" class="g-big g-swing" data-act="restart">다시 시작</button>`;
    } else if (state.choosing) {
      panelEl.innerHTML = ''; // 타이틀·팀 고르기 화면(intro.js)이 대신 보임
    } else if (!G.playerBatting()) {
      // 수비: 3칸 중 던질 칸 (확률은 일부러 보여 주지 않음)
      panelEl.innerHTML = `<div class="g-title">수비 · 던질 칸을 고르세요</div>${gridHtml(state)}
        <div class="g-hint">키보드: R 높게 · T 가운데 · Y 낮게</div>`;
    } else {
      // 공격(타이밍): 투구 받기 → 공이 오면 스윙
      const phase = state.batPhase;
      const canSwing = phase === 'pitch' && state.swingWindow?.press == null;
      const main = phase === 'ready'
        ? `<button type="button" class="g-big g-take" data-act="request" ${disabled}>투구 받기 (Enter)</button>`
        : `<button type="button" class="g-big g-swing g-swing-now" data-act="swing" ${canSwing ? '' : 'disabled'}>` +
          `${phase === 'windup' ? '준비…' : canSwing ? '스윙! (F)' : '…'}</button>`;
      panelEl.innerHTML = `<div class="g-title">공격 · 타이밍 맞춰 치기</div>${main}
        <div class="g-hint">공이 오면 F 키 또는 버튼으로 스윙</div>`;
    }
    panelEl.querySelectorAll('.g-grid button').forEach((button) => { button.disabled = state.busy; });
  }

  panelEl.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    const state = G.state;
    if (!button || button.disabled || !state) return;
    button.blur(); // 버튼에 포커스가 남아 Space 등이 버튼을 누르지 않도록
    if (button.dataset.b != null) {
      const b = Number(button.dataset.b);
      if (!G.playerBatting()) G.onPitchButton(b);
      return;
    }
    const act = button.dataset.act;
    if (act === 'restart') G.newGame();
    else if (act === 'request') G.requestPitch();
    else if (act === 'swing') G.pressSwing();
  });

  // 점수판·패널·주자를 지금 상태(G.state)대로 다시 그림
  function render() {
    const state = G.state;
    if (!state) return;
    renderBoard(state);
    renderPanel(state);
    // 주자 = 공격 팀 유니폼 (색 + 엠블럼)
    const batting = G.battingTeamKey?.();
    G.showRunners?.(state.over || state.choosing ? [] : state.bases, batting ? G.TEAMS[batting] : null);
    G.updateScoreboard?.(state); // 외야 전광판 (scoreboard.js)
    G.updateBench?.(state);      // 덕아웃 벤치 선수 (uniforms.js)
  }

  // 오버레이를 캔버스 위에 정확히 겹침 (창 크기·스크롤이 바뀌어도 따라감)
  const canvas = document.getElementById('glCanvas');
  const overlayBounds = { left: NaN, top: NaN, width: NaN, height: NaN };
  let overlayPlacementPending = false;
  function placeOverlay() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const bounds = { left: rect.left + window.scrollX, top: rect.top + window.scrollY,
      width: rect.width, height: rect.height };
    for (const key of ['left', 'top', 'width', 'height']) {
      if (bounds[key] === overlayBounds[key]) continue;
      overlayBounds[key] = bounds[key];
      overlay.style[key] = `${bounds[key]}px`;
    }
  }
  // 레이아웃 이벤트가 몰리더라도 한 프레임에 한 번만 읽고, 평상시 렌더 루프에서는 읽지 않는다.
  function scheduleOverlayPlacement() {
    if (overlayPlacementPending || !canvas) return;
    overlayPlacementPending = true;
    requestAnimationFrame(() => {
      overlayPlacementPending = false;
      placeOverlay();
    });
  }
  window.addEventListener('resize', scheduleOverlayPlacement, { passive: true });
  window.addEventListener('scroll', scheduleOverlayPlacement, { passive: true, capture: true });
  if (canvas && typeof ResizeObserver !== 'undefined') {
    const canvasObserver = new ResizeObserver(scheduleOverlayPlacement);
    canvasObserver.observe(canvas);
  }
  // ------------------------------------------------------------------
  // 타이밍 바 (공격할 때 화면 아래): 공이 나온 순간(왼쪽) → 도착 뒤 늦게 칠 수 있는 끝(오른쪽)
  //   색 구간 = 스윙 버튼을 누르기 좋은 때 (금색 완벽, 초록 좋음, 회색 아슬아슬)
  //   흰 선 = 지금 시각, 빨간 선 = 내가 누른 시각
  // ------------------------------------------------------------------
  const WINDOW_COLORS = { perfect: '#ffd23c', good: '#4cd964', edge: 'rgba(200,220,200,.55)' };
  let barFor = null; // 지금 그려 둔 색 구간이 어느 투구 것인지
  function updateTiming(now) {
    const state = G.state;
    const w = state?.swingWindow ?? state?.lastSwing;
    if (!w || !G.playerBatting()) { timingEl.style.display = 'none'; return; }
    timingEl.style.display = 'block';
    const windows = RULES.batting.windows;
    const end = w.ideal + windows[windows.length - 1].within;
    const span = end - w.start;
    const x = (t) => `${clamp((t - w.start) / span) * 100}%`;
    if (barFor !== w.start) { // 투구마다 색 구간을 한 번만 그림 (넓은 구간부터 깔고 좁은 구간을 위에)
      barFor = w.start;
      tBar.innerHTML = [...windows].reverse().map((win) =>
        `<span style="left:${x(w.ideal - win.within)};right:calc(100% - ${x(w.ideal + win.within)});background:${WINDOW_COLORS[win.key] ?? '#888'}"></span>`).join('');
    }
    tNow.style.left = x(state.swingWindow ? now : (w.press ?? end));
    tPress.style.display = w.press != null ? 'block' : 'none';
    if (w.press != null) tPress.style.left = x(w.press);
    if (state.swingWindow) tLabel.textContent = '';
    else if (w.press == null) tLabel.textContent = '스윙 안 함';
    else if (w.window) tLabel.textContent = `${w.error < 0 ? '-' : '+'}${Math.round(Math.abs(w.error) * 1000)}ms`;
    else tLabel.textContent = `${w.error < 0 ? '너무 빨라요' : '너무 늦어요'} (${Math.round(Math.abs(w.error) * 1000)}ms)`;
  }

  const prevUpdate = window.updateBaseballScene;
  window.updateBaseballScene = function (timeSec, dt) {
    if (typeof prevUpdate === 'function') prevUpdate(timeSec, dt);
    updateTiming(timeSec);
  };

  // ------------------------------------------------------------------
  // 화면 위 버튼 정리 (캔버스 밖, 위쪽): 카메라 위치 / 시점 / 시간대 세 줄로 묶음
  //   버튼은 역할 1(camera.js·lighting.js)이 만든 것을 그대로 옮기기만 함 → 클릭·숫자 키 단축키는 그대로 동작
  //   번호는 보이는 순서대로: 카메라 위치 = 1~6 / 시점 = 7 자동, 8 공 따라가기, 9 자유 카메라, 0 멈춤
  // ------------------------------------------------------------------
  function arrangeControls() {
    const group = document.querySelector('.controls .control-group');
    if (!group) return;
    const cam = (n) => group.querySelector(`[data-camera-button="${n}"]`);
    const rows = [
      { label: '카메라 위치', items: [1, 2, 3, 4, 5, 6].map(cam) },
      { label: '시점', items: [7, 8, 9, 0].map(cam) },
      { label: '시간대', items: ['#dayNightButton', '#timeLabel', '#timeSlider'].map((sel) => group.querySelector(sel)) },
    ];
    const box = document.createElement('div');
    box.className = 'ctrl-box';
    for (const { label, items } of rows) {
      const row = document.createElement('div');
      row.className = 'ctrl-row';
      row.innerHTML = `<span class="ctrl-label">${label}</span>`;
      for (const el of items) if (el) row.append(el);
      box.append(row);
    }
    group.replaceWith(box);
  }
  arrangeControls();
  placeOverlay();

  Object.assign(G, { toast, log, render });
})();
