'use strict';

// [역할 3: 게임] 공수 교대에 맞춰 유니폼을 위임하고 덕아웃을 배치한다.
(function () {
  const G = window.GAME_CONTROLLER;
  const pb = window.PITCHER_BATTER;
  if (!G || !pb) return;

  // 공격 팀 = 타자, 수비 팀 = 투수·포수·야수. 인자는 rules.js의 TEAMS 키 ('deokjin' | 'wansan')
  function dressTeams(battingKey, fieldingKey) {
    const bat = G.TEAMS[battingKey], field = G.TEAMS[fieldingKey];
    pb.applyTeamUniforms(bat, field);
    window.FIELDERS?.setTeam(field);
  }

  G.dressTeams = dressTeams;

  // ------------------------------------------------------------------
  // 덕아웃 위 팀 엠블럼: 네트 위 시점 기준 왼쪽(3루 쪽) = 덕진 C, 오른쪽(1루 쪽) = 완산 A
  //   덕아웃 위치·방향은 stadium_model.js와 같은 식으로 계산
  //     중심 = dir(s·FOUL) × 24 + dir(s·135°) × DUGOUT_OUT, Y축 회전 s·FOUL (s = +1 1루 쪽, −1 3루 쪽)
  //     DUGOUT_OUT = 파울 라인에서 덕아웃 중심까지 거리 (stadium_model.js가 STADIUM_INFO.dugoutOffset으로 알려 줌)
  //     덕아웃 상자는 바닥 기준 높이 2.2 + 지붕 0.2, 앞면(그라운드 쪽) = 로컬 −z
  //   엠블럼 판은 지붕 위에 눕혀서 붙임 (판 앞면이 하늘을 봄)
  //     X축 −90°: 판의 앞면 +z → 위(+y), 이미지 위쪽 +y → −z
  //     Y축 회전 = 덕아웃 회전(s·FOUL): 이미지 위쪽이 덕아웃 앞(그라운드 쪽)을 향함
  //       → 덕아웃 뒤 관중석에서 그라운드 쪽을 보며 내려다보면 글자가 똑바로 읽힘
  // ------------------------------------------------------------------
  const parts = window.STADIUM_PARTS;
  if (parts?.dir && parts.FOUL != null) {
    const DUGOUT_SIDES = [{ s: -1, team: 'deokjin' }, { s: 1, team: 'wansan' }];
    const DUGOUT_OUT = window.STADIUM_INFO?.dugoutOffset ?? 14.5;
    const SIGN_HEIGHT = 3.6;   // 엠블럼 세로 길이 (m) — 지붕 폭 4.4m 안에 들어가는 크기
    const ROOF_TOP = 2.4;      // 덕아웃 지붕 윗면 높이
    const signs = DUGOUT_SIDES.map(({ s, team }) => {
      const d = parts.dir(s * parts.FOUL), n = parts.dir(s * 135 * Math.PI / 180);
      const center = [d[0] * 24 + n[0] * DUGOUT_OUT, 0, d[2] * 24 + n[2] * DUGOUT_OUT];
      // 지붕 한가운데, 지붕 윗면보다 2cm 위 (지붕과 겹쳐 깜빡이지 않게)
      const position = [center[0], ROOF_TOP + 0.02, center[2]];
      const info = G.TEAMS[team];
      // 눕힌 뒤 이미지 위쪽(로컬 −z)을 덕아웃과 같이 s·FOUL만큼 돌림 → 덕아웃 앞(그라운드 쪽)을 향함
      const yaw = s * parts.FOUL;
      return {
        id: `dugout_sign_${team}`, primitive: G.QUAD, position, rotation: [-Math.PI / 2, yaw, 0],
        meshScale: [SIGN_HEIGHT * info.markAspect, SIGN_HEIGHT, 1],
        color: [255, 255, 255], texture: info.mark, blend: 'alpha', castShadow: false,
      };
    });
    window.SCENE_MODELS = window.SCENE_MODELS ?? [];
    window.SCENE_MODELS.push({ id: 'dugout_signs', children: signs });

    // ------------------------------------------------------------------
    // 덕아웃 앞 벤치 선수와 감독
    //   공격 팀: 타자·주자를 뺀 나머지 선수(8 − 주자 수)가 자기 팀 덕아웃 앞에 한 줄로 서 있음
    //   수비 팀: 선수는 모두 그라운드에 있으므로 덕아웃에는 감독만
    //   감독: 공수 상관없이 항상 자기 팀 덕아웃의 홈플레이트 쪽 끝에 있음 (팀 모자 + 어두운 점퍼)
    //   덕아웃 로컬 좌표 (x = 길이 방향, z = 앞뒤, 앞 = −z) → 월드: Y축으로 s·FOUL 돌리고 덕아웃 중심으로 이동
    // ------------------------------------------------------------------
    const F = window.FIELDERS, P = window.FIELDER_PARTS, D = window.FIELDER_DEFENSE;
    if (F?.makePerson) {
      const DEG = Math.PI / 180;
      const BENCH_SIZE = 8;               // 9명 중 타자를 뺀 인원
      const BENCH_Z = -2.6;               // 덕아웃 앞 (덕아웃 깊이 4m → 앞면 z = −2)
      const FOUL_GRASS_Y = .07;           // stadium_model.js의 파울 지역 잔디 윗면
      const MANAGER_JACKET = [45, 45, 55];
      const articulated = Boolean(P && typeof D?.makeFielder === 'function');
      const benches = {};
      const managers = [];

      function setWatchPose(person, index, homeEnd) {
        const j = person.joints;
        const preset = index % 4;
        person.watchPose = ['arms_crossed', 'hands_on_hips', 'lean_watch', 'relaxed_stand'][preset];
        j.torso.rotation = [0, 0, 0];
        j.neck.rotation = [0, -homeEnd * (18 + preset * 2) * DEG, 0];
        for (const [side, sign] of [['L', 1], ['R', -1]]) {
          j[`hip${side}`].rotation = [-3 * DEG, sign * 4 * DEG, sign * 7 * DEG];
          j[`knee${side}`].rotation = [6 * DEG, 0, 0];
          j[`shoulder${side}`].rotation = [-5 * DEG, 0, -sign * 4 * DEG];
          j[`elbow${side}`].rotation = [-30 * DEG, 0, 0];
          j[`hand${side}`].rotation = [0, 0, 0];
        }
        if (preset === 0) {
          j.torso.rotation[0] = -3 * DEG;
          for (const [side, sign] of [['L', 1], ['R', -1]]) {
            // 팔꿈치를 앞에 두고 양손을 가슴 안쪽으로 모은다. 좌우 높이를 조금 달리해 교차한다.
            j[`shoulder${side}`].rotation = [(side === 'L' ? -38 : -48) * DEG, -sign * 55 * DEG, sign * 12 * DEG];
            j[`elbow${side}`].rotation = [-112 * DEG, 0, 0];
          }
        } else if (preset === 1) {
          for (const [side, sign] of [['L', 1], ['R', -1]]) {
            j[`shoulder${side}`].rotation = [20 * DEG, -sign * 65 * DEG, sign * 22 * DEG];
            j[`elbow${side}`].rotation = [-76 * DEG, 0, 0];
            j[`hand${side}`].rotation = [0, sign * 15 * DEG, 0];
          }
        } else if (preset === 2) {
          j.torso.rotation[0] = 10 * DEG;
          j.neck.rotation[0] = -8 * DEG;
          for (const [side, sign] of [['L', 1], ['R', -1]]) {
            j[`hip${side}`].rotation[0] = -7 * DEG;
            j[`knee${side}`].rotation[0] = 14 * DEG;
            j[`shoulder${side}`].rotation = [-12 * DEG, -sign * 18 * DEG, -sign * 6 * DEG];
            j[`elbow${side}`].rotation[0] = -48 * DEG;
          }
        } else {
          j.hipL.rotation[0] = -7 * DEG;
          j.hipR.rotation[0] = 5 * DEG;
          j.kneeL.rotation[0] = 14 * DEG;
          j.kneeR.rotation[0] = 6 * DEG;
          j.elbowL.rotation[0] = -24 * DEG;
          j.elbowR.rotation[0] = -34 * DEG;
          j.shoulderL.rotation[0] = 3 * DEG;
          j.shoulderR.rotation[0] = -6 * DEG;
        }
      }

      function rememberWatchPose(person, phase) {
        P.groundFeet(person);
        // 비대칭 다리 자세의 미세 높이 차이도 생성 시에만 보정해 양발을 잔디에 맞춘다.
        const scale = person.facing.scale ?? 1;
        for (const side of ['L', 'R']) {
          const footY = P.worldPoint(person, person.joints[`shoe${side}`], [0, -.039, 0])[1];
          person.joints[`hip${side}`].position[1] -= (footY - person.position[1]) / scale;
        }
        person.readyPose = P.snapshotPose(person);
        person.dugoutPhase = phase;
      }

      function makeDugoutManager(id, position, homeEnd) {
        const manager = D.makeFielder(id, position, {
          detail: 'medium', logo: true, height: 1.82, jerseyPath: undefined, glove: false,
        });
        const outfit = manager.outfit, j = manager.joints;
        const sleeveIds = new Set(['L', 'R'].flatMap((side) =>
          ['upper_arm', 'elbow_joint', 'forearm'].map((name) => `${id}_${name}_${side}`)));
        const sleeves = outfit.skin.filter((node) => sleeveIds.has(node.id));
        outfit.skin = outfit.skin.filter((node) => !sleeveIds.has(node.id));
        outfit.jersey.push(...sleeves);
        // 기존 팔 메쉬를 긴팔 원단으로 재사용하며 손·얼굴은 피부 재질을 유지한다.
        for (const node of sleeves) {
          Object.assign(node, P.MATERIALS.cloth, { texture: undefined });
          node.meshScale = node.meshScale.map((value, axis) => axis === 1 ? value : value * 1.16);
        }
        const small = { ...P.MATERIALS.cloth, castShadow: false };
        const collar = P.part(j.torso, `${id}_jacket_collar`, 'cylinder', [0, .503, 0], [.16, .08, .15], MANAGER_JACKET, small);
        outfit.jersey.push(collar);
        P.part(j.torso, `${id}_jacket_zipper`, 'box', [0, .255, .139], [.012, .43, .012], [147, 151, 158],
          { specular: .2, shininess: 16, castShadow: false });
        const trim = { ...small, tintChannel: 'cap', tintFactor: 1 };
        outfit.gear.push(P.part(j.torso, `${id}_jacket_hem`, 'box', [0, .018, 0], [.45, .055, .272], MANAGER_JACKET, trim));
        for (const side of ['L', 'R']) {
          outfit.gear.push(P.part(j[`elbow${side}`], `${id}_jacket_cuff_${side}`, 'cylinder', [0, -.266, 0],
            [.123, .045, .123], MANAGER_JACKET, trim));
        }
        setWatchPose(manager, 0, homeEnd);
        j.torso.rotation[1] = -homeEnd * 10 * DEG;
        j.neck.rotation[1] = -homeEnd * 25 * DEG;
        return manager;
      }

      for (const { s, team } of DUGOUT_SIDES) {
        const d = parts.dir(s * parts.FOUL), n = parts.dir(s * 135 * Math.PI / 180);
        const center = [d[0] * 24 + n[0] * DUGOUT_OUT, 0, d[2] * 24 + n[2] * DUGOUT_OUT];
        const yaw = s * parts.FOUL;
        const toWorld = (x, z) => [center[0] + Math.cos(yaw) * x + Math.sin(yaw) * z, FOUL_GRASS_Y,
          center[2] - Math.sin(yaw) * x + Math.cos(yaw) * z];
        const info = G.TEAMS[team];
        const homeEnd = -s; // 덕아웃 길이 방향 중 홈플레이트 쪽 끝 (1루 쪽은 −x, 3루 쪽은 +x)

        benches[team] = Array.from({ length: BENCH_SIZE }, (_, i) => {
          // 홈플레이트 쪽부터 차례로 (주자가 나가면 바깥쪽부터 비게)
          const x = homeEnd * (4.9 - i * 1.4);
          const zJitter = (((i * 5) % 7) - 3) / 3 * .07;
          const height = 1.76 + (i % 5) * .02;
          const position = toWorld(x, BENCH_Z + zJitter);
          const person = articulated
            ? D.makeFielder(`bench_${team}_${i}`, position, { detail: 'low', logo: true, height, glove: false })
            : F.makePerson(`bench_${team}_${i}`, position, { logo: true });
          person.rotation = [0, yaw + (((i * 3) % 7) - 3) * 2 * DEG, 0]; // 그라운드 쪽을 봄
          person.visible = false;
          if (articulated) {
            setWatchPose(person, i, homeEnd);
            rememberWatchPose(person, i * .91 + (s > 0 ? 1.37 : 0));
          }
          F.wearTeam(person, info);
          return person;
        });

        const managerPos = toWorld(homeEnd * 6.4, BENCH_Z - 0.5);
        const manager = articulated
          ? makeDugoutManager(`manager_${team}`, managerPos, homeEnd)
          : F.makePerson(`manager_${team}`, managerPos, { logo: true });
        manager.rotation = [0, yaw, 0];
        manager.visible = true;
        if (articulated) rememberWatchPose(manager, s > 0 ? 2.43 : .57);
        F.wearTeam(manager, info, MANAGER_JACKET);
        managers.push(manager);
      }
      const dugoutPeople = [...managers, ...Object.values(benches).flat()];
      const dugoutRoot = { id: 'dugout_people', children: dugoutPeople };
      window.SCENE_MODELS.push(dugoutRoot);

      // ui.js의 render가 부름: 공격 중인 팀의 덕아웃에만 벤치 선수를 보여 줌
      G.updateBench = (state) => {
        const battingKey = state.choosing || state.over ? null : G.battingTeamKey?.();
        const runners = (state.bases ?? []).filter(Boolean).length;
        for (const [team, people] of Object.entries(benches)) {
          const count = team === battingKey ? BENCH_SIZE - runners : 0;
          people.forEach((person, i) => {
            const visible = i < count;
            if (visible && !person.visible && person.readyPose) P.restorePose(person, person.readyPose);
            person.visible = visible;
          });
        }
      };

      const previousUpdate = window.updateBaseballScene;
      window.updateBaseballScene = function (timeSec, dt) {
        if (typeof previousUpdate === 'function') previousUpdate(timeSec, dt);
        if (dugoutRoot.visible === false) return;
        const now = Number.isFinite(timeSec) ? timeSec : performance.now() / 1000;
        for (const person of dugoutPeople) {
          if (!person.visible || !person.readyPose) continue;
          const j = person.joints, ready = person.readyPose, phase = person.dugoutPhase;
          const breath = Math.sin(now * 1.7 + phase);
          // 하체는 저장된 접지 자세 그대로 두고 상체 회전만 갱신한다.
          j.torso.rotation[0] = ready.torso.rotation[0] + breath * .010;
          j.neck.rotation[1] = ready.neck.rotation[1] + Math.sin(now * .43 + phase) * .07;
          j.shoulderL.rotation[0] = ready.shoulderL.rotation[0] + breath * .006;
          j.shoulderR.rotation[0] = ready.shoulderR.rotation[0] + Math.sin(now * 1.7 + phase + .35) * .006;
        }
      };
    }
  }
})();
