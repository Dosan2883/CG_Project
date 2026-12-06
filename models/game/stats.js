'use strict';

// [역할 3: 게임] 경기 기록(스탯) 화면 — 경기가 끝나고 "스탯 보기"를 누르면
//   ① 경기 화면이 뿌옇게 흐려짐 (backdrop-filter blur)
//   ② 화면 양쪽에서 철문 두 짝이 밀려와 가운데서 "쾅" 부딪힘
//      - 왼쪽 문 안쪽 가장자리 가운데: 야구공 문양이 튀어나와 있음
//      - 오른쪽 문 안쪽 가장자리 가운데: 같은 크기로 파인 홈 (반원 모양으로 잘라 냄)
//      - 부딪히는 순간 공이 홈에 딱 맞물리고, 문이 흔들리며 가운데서 빛이 번짐
//   ③ 맞물린 문 위에 팀별 기록 카드가 하나씩 나타남 (왼쪽 문 = 선공 팀, 오른쪽 문 = 후공 팀, 가운데 공은 그대로 보임)
//      득점·안타·1루타·2루타·홈런·볼넷·삼진·수비 아웃·파울·투구 수
//   "닫기"(또는 Esc)를 누르면 문이 다시 열리고 경기 화면으로
//   기록은 game.js가 state.stats에 모음
(function () {
  const G = window.GAME_CONTROLLER;
  const overlay = document.getElementById('gameOverlay');
  if (!G || !overlay) return;

  const ROWS = [
    ['runs', '득점'], ['hits', '안타'], ['singles', '1루타'], ['doubles', '2루타'], ['homeruns', '홈런'],
    ['walks', '볼넷'], ['strikeouts', '삼진'], ['fieldOuts', '수비 아웃'], ['fouls', '파울'], ['pitches', '투구 수'],
  ];
  const CLOSE_MS = 560;   // 문이 밀려와 부딪히기까지
  const SLAM_MS = 420;    // 부딪힌 뒤 흔들림·빛

  // 야구공 그림 (흰 공 + 빨간 실밥 두 줄). 입체감은 CSS의 그림자·그라디언트로
  const BALL_SVG = `
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="sBallShade" cx="38%" cy="32%" r="70%">
          <stop offset="0%" stop-color="#ffffff"/><stop offset="70%" stop-color="#e9e6dc"/><stop offset="100%" stop-color="#b9b4a6"/>
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill="url(#sBallShade)" stroke="#9d978a" stroke-width="1.5"/>
      <path d="M27 9 Q44 50 27 91" fill="none" stroke="#c8322f" stroke-width="2.4"/>
      <path d="M73 9 Q56 50 73 91" fill="none" stroke="#c8322f" stroke-width="2.4"/>
      <path d="M27 9 Q44 50 27 91" fill="none" stroke="#c8322f" stroke-width="7" stroke-dasharray="1.6 5.4" transform="translate(-2.5 0)"/>
      <path d="M73 9 Q56 50 73 91" fill="none" stroke="#c8322f" stroke-width="7" stroke-dasharray="1.6 5.4" transform="translate(2.5 0)"/>
    </svg>`;

  const style = document.createElement('style');
  style.textContent = `
    .s-root { position: absolute; inset: 0; display: none; overflow: hidden; z-index: 20; --R: clamp(34px, 8vh, 58px); }
    .s-root.open { display: block; }
    .s-blur { position: absolute; inset: 0; backdrop-filter: blur(9px) brightness(0.7) saturate(0.8);
      -webkit-backdrop-filter: blur(9px) brightness(0.7) saturate(0.8); background: rgba(10, 14, 24, 0.25);
      opacity: 0; transition: opacity 0.35s ease; }
    .s-root.closed .s-blur { opacity: 1; }

    /* 문 두 짝: 처음엔 화면 밖, closed가 되면 가속하며 가운데로 (부딪히는 느낌) */
    .s-door { position: absolute; top: 0; bottom: 0; width: 50%; transition: transform ${CLOSE_MS}ms cubic-bezier(.6, 0, 1, .55); }
    .s-door.left { left: 0; transform: translateX(calc(-100% - var(--R) - 8px)); }
    .s-door.right { right: 0; transform: translateX(calc(100% + 8px)); }
    .s-root.closed .s-door { transform: translateX(0); }
    .s-root.opening .s-door { transition-timing-function: cubic-bezier(.3, .6, .4, 1); }
    .s-face { position: absolute; inset: 0;
      background:
        radial-gradient(circle at 50% 50%, rgba(255,255,255,.07), transparent 60%),
        repeating-linear-gradient(0deg, transparent 0 58px, rgba(0,0,0,.35) 58px 60px, rgba(255,255,255,.06) 60px 61px),
        linear-gradient(90deg, #232b3a, #3a475e 45%, #2a3344);
      box-shadow: inset 0 0 40px rgba(0,0,0,.55); }
    /* 오른쪽 문은 왼쪽 문의 거울상 → 가운데 맞닿는 곳 색이 같음 */
    .s-door.left .s-face { border-right: 4px solid #7d89a3; }
    .s-door.right .s-face { border-left: 4px solid #7d89a3;
      background:
        radial-gradient(circle at 50% 50%, rgba(255,255,255,.07), transparent 60%),
        repeating-linear-gradient(0deg, transparent 0 58px, rgba(0,0,0,.35) 58px 60px, rgba(255,255,255,.06) 60px 61px),
        linear-gradient(270deg, #232b3a, #3a475e 45%, #2a3344);
      /* 왼쪽 가장자리 가운데를 공 크기의 반원으로 파냄 */
      -webkit-mask: radial-gradient(circle at 0 50%, transparent var(--R), #000 calc(var(--R) + 1px));
      mask: radial-gradient(circle at 0 50%, transparent var(--R), #000 calc(var(--R) + 1px)); }
    /* 리벳(못) 줄 */
    .s-face::before { content: ''; position: absolute; top: 14px; bottom: 14px; width: 10px;
      background: radial-gradient(circle, #8f9bb3 2.5px, transparent 3.5px) 0 0 / 10px 40px repeat-y; }
    .s-door.left .s-face::before { right: 16px; }
    .s-door.right .s-face::before { left: 16px; }
    .s-emblem { position: absolute; top: 50%; height: 40%; max-height: 200px; width: auto; left: 50%; transform: translate(-50%, -50%); opacity: .55;
      filter: drop-shadow(0 0 1.5px rgba(255,255,255,.7)) drop-shadow(0 0 10px rgba(255,255,255,.3)); pointer-events: none; }

    /* 왼쪽 문의 튀어나온 공 / 오른쪽 문의 파인 홈 테두리 */
    .s-ball { position: absolute; top: 50%; right: calc(var(--R) * -1 - 1px); width: calc(var(--R) * 2 + 2px); height: calc(var(--R) * 2 + 2px);
      transform: translateY(-50%); border-radius: 50%; }
    .s-ball svg { width: 100%; height: 100%; display: block; }
    /* 파인 홈의 테두리: 공과 같은 크기, 문이 맞물리면(공이 홈에 들어가면) 사라짐 → 공 옆에 그림자(잔상)가 남지 않음 */
    .s-socket { position: absolute; top: 50%; left: calc(var(--R) * -1); width: calc(var(--R) * 2); height: calc(var(--R) * 2);
      transform: translateY(-50%); border-radius: 50%; box-sizing: border-box;
      box-shadow: inset 8px 0 12px rgba(0,0,0,.75), 0 0 0 2px rgba(154,166,191,.55);
      clip-path: inset(-4px -4px -4px 50%); pointer-events: none; transition: opacity .15s ease; }
    .s-root.slam .s-socket, .s-root.show .s-socket { opacity: 0; }

    /* 부딪힘: 문이 흔들리고 가운데서 빛이 번짐 */
    .s-root.slam .s-door.left { animation: sShakeL ${SLAM_MS}ms ease-out; }
    .s-root.slam .s-door.right { animation: sShakeR ${SLAM_MS}ms ease-out; }
    @keyframes sShakeL { 0% { transform: translateX(-10px); } 25% { transform: translateX(5px); } 50% { transform: translateX(-3px); } 75% { transform: translateX(1px); } 100% { transform: translateX(0); } }
    @keyframes sShakeR { 0% { transform: translateX(10px); } 25% { transform: translateX(-5px); } 50% { transform: translateX(3px); } 75% { transform: translateX(-1px); } 100% { transform: translateX(0); } }
    .s-flash { position: absolute; top: 50%; left: 50%; width: calc(var(--R) * 2); height: calc(var(--R) * 2);
      transform: translate(-50%, -50%) scale(.5); border-radius: 50%; opacity: 0; pointer-events: none;
      background: radial-gradient(circle, rgba(255,240,190,.95), rgba(255,210,90,.35) 45%, transparent 70%); }
    .s-root.slam .s-flash { animation: sFlash ${SLAM_MS + 200}ms ease-out; }
    @keyframes sFlash { 0% { opacity: 1; transform: translate(-50%, -50%) scale(.6); } 100% { opacity: 0; transform: translate(-50%, -50%) scale(4.5); } }

    /* 기록: 가운데 공을 가리지 않도록 문 두 짝 위에 팀별 카드 하나씩 (가운데는 공 자리로 비워 둠) */
    .s-board { position: absolute; inset: 0; display: grid; grid-template-columns: 1fr calc(var(--R) * 2 + 28px) 1fr;
      grid-template-rows: auto minmax(0, 1fr) auto; align-items: center; padding: 8px 16px; gap: 4px 0;
      opacity: 0; transform: scale(.96); transition: opacity .3s ease, transform .3s ease; pointer-events: none; }
    .s-root.show .s-board { opacity: 1; transform: scale(1); pointer-events: auto; }
    .s-title { grid-column: 1 / -1; text-align: center; }
    .s-title h3 { margin: 0; font-size: 20px; letter-spacing: 2px; color: #ffd84a; text-shadow: 0 2px 6px #000; }
    .s-card { align-self: center; width: min(300px, 100%); box-sizing: border-box; max-height: 100%; overflow: auto; background: rgba(10, 14, 24, .5); border: 1px solid rgba(61,74,102,.7);
      border-radius: 10px; padding: 9px 16px; box-shadow: 0 10px 30px rgba(0,0,0,.5); font-variant-numeric: tabular-nums; }
    .s-card.left { justify-self: end; }
    .s-card.right { justify-self: start; }
    .s-team { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; font-weight: bold; font-size: 16px; }
    .s-card.left .s-team { flex-direction: row-reverse; }
    .s-team img { height: 30px; }
    .s-row { display: flex; justify-content: space-between; align-items: center; gap: 18px; padding: 2px 2px; line-height: 1.3; border-top: 1px solid rgba(255,255,255,.08); }
    .s-card.left .s-row { flex-direction: row-reverse; }  /* 숫자가 가운데(공) 쪽에 오게 */
    .s-row .s-label { color: #8792aa; font-size: 14px; }
    .s-row .s-val { color: #d6dbe5; font-size: 17px; min-width: 2ch; text-align: center; }
    .s-row.s-big .s-val { font-size: 22px; font-weight: bold; }
    .s-row .s-val.s-win { color: #ffe27a; font-weight: bold; }
    .s-foot { grid-column: 1 / -1; text-align: center; }
    .s-close { margin: 0 !important; padding: 6px 24px; font-size: 14px; font-weight: bold; border: 0; border-radius: 6px;
      background: #3a7bd5; color: #fff; cursor: pointer; }
  `;
  document.head.append(style);

  const root = document.createElement('div');
  root.className = 's-root';
  root.innerHTML = `
    <div class="s-blur"></div>
    <div class="s-door left"><div class="s-face"><img class="s-emblem" alt=""></div><div class="s-ball">${BALL_SVG}</div></div>
    <div class="s-door right"><div class="s-face"><img class="s-emblem" alt=""></div><div class="s-socket"></div></div>
    <div class="s-flash"></div>
    <div class="s-board"></div>
  `;
  overlay.append(root);
  const board = root.querySelector('.s-board');
  const [leftEmblem, rightEmblem] = root.querySelectorAll('.s-emblem');
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()); };

  // 기록 카드: 왼쪽 = 선공 팀(왼쪽 문), 오른쪽 = 후공 팀(오른쪽 문). 더 좋은 쪽 숫자는 노란색
  //   삼진·수비 아웃은 공격 기록이라 적을수록 좋음
  const LOWER_IS_BETTER = new Set(['strikeouts', 'fieldOuts']);
  function renderCard(state) {
    const away = state.order === 'offense' ? 'me' : 'cpu';
    const home = away === 'me' ? 'cpu' : 'me';
    const team = (side) => G.TEAMS[state.teams[side]];
    const name = (side) => `${team(side).name}${side === 'me' ? ' (나)' : ''}`;
    // 행마다 더 좋은 쪽 (같거나 비교가 의미 없는 파울·투구 수는 표시 안 함)
    const better = ROWS.map(([key]) => {
      const a = state.stats[away][key], h = state.stats[home][key];
      if (a === h || key === 'pitches' || key === 'fouls') return null;
      return LOWER_IS_BETTER.has(key) ? (a < h ? 'a' : 'h') : (a > h ? 'a' : 'h');
    });
    const cardHtml = (side, mine, cls) => `
      <div class="s-card ${cls}">
        <div class="s-team"><img src="${team(side).mark}" alt=""><span>${name(side)}</span></div>
        ${ROWS.map(([key, label], i) => `
          <div class="s-row ${key === 'runs' ? 's-big' : ''}">
            <span class="s-label">${label}</span><span class="s-val ${better[i] === mine ? 's-win' : ''}">${state.stats[side][key]}</span>
          </div>`).join('')}
      </div>`;
    board.innerHTML = `
      <div class="s-title"><h3>경기 기록</h3></div>
      ${cardHtml(away, 'a', 'left')}
      <div></div>
      ${cardHtml(home, 'h', 'right')}
      <div class="s-foot"><button type="button" class="s-close">닫기 (Esc)</button></div>`;
    board.querySelector('.s-close').addEventListener('click', hideStats);
    leftEmblem.src = team(away).mark;
    rightEmblem.src = team(home).mark;
  }

  // data를 주면 그 기록으로 보여 줌 (디버깅의 예시 기록), 없으면 지금 경기 기록
  function showStats(data) {
    const state = data ?? G.state;
    if (!state?.stats || !state.teams) return;
    clearTimers();
    renderCard(state);
    root.className = 's-root open';
    void root.offsetWidth; // 처음 위치를 한 번 그린 뒤 닫히는 애니메이션 시작
    root.classList.add('closed');
    // 소리: 문 애니메이션이 '실제로 시작된' 순간부터 CLOSE_MS 뒤에 맞닿음.
    //   스피커까지 걸리는 지연(출력 지연)만큼 먼저 틀어서 맞닿는 순간에 들리게 함
    const door = root.querySelector('.s-door.left');
    const ctx = G.getAudio?.();
    const lagMs = ctx ? ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000 : 0;
    let sounded = false;
    const playSlam = () => {
      if (sounded || !root.classList.contains('closed')) return; // 이미 닫기를 눌렀으면 소리 안 냄
      sounded = true;
      G.sfx?.('gate'); // 철문이 쾅 닫히는 묵직한 소리
    };
    door.addEventListener('transitionstart', (e) => {
      if (e.target !== door || e.propertyName !== 'transform') return;
      G.sfx?.('gateSlide', { duration: CLOSE_MS / 1000 }); // 문이 밀려오는 우르릉
      later(Math.max(0, CLOSE_MS - lagMs), playSlam);
    }, { once: true });
    // 흔들림·빛은 문 애니메이션이 실제로 끝나는 순간에 (타이머 오차 없이). 소리가 아직이면 같이
    let slammed = false;
    const slam = () => {
      if (slammed) return;
      slammed = true;
      door.removeEventListener('transitionend', onEnd);
      root.classList.add('slam');
      playSlam();
      later(SLAM_MS + 150, () => root.classList.add('show')); // 맞물리는 순간을 보여 준 뒤 기록 표시
    };
    const onEnd = (e) => { if (e.target === door && e.propertyName === 'transform') slam(); };
    door.addEventListener('transitionend', onEnd);
    later(CLOSE_MS + 120, slam); // transitionend가 안 오는 경우 대비
  }

  function hideStats() {
    if (!root.classList.contains('open')) return;
    clearTimers();
    root.classList.remove('show', 'slam');
    later(220, () => { root.classList.add('opening'); root.classList.remove('closed'); });
    later(220 + CLOSE_MS, () => { root.className = 's-root'; });
  }

  window.addEventListener('keydown', (e) => { if (e.code === 'Escape') hideStats(); });

  // 새 경기를 시작하면 닫아 둠
  const prevNewGame = G.onNewGame;
  G.onNewGame = function () {
    clearTimers();
    root.className = 's-root';
    return prevNewGame?.apply(this, arguments);
  };

  Object.assign(G, { showStats, hideStats });
})();
