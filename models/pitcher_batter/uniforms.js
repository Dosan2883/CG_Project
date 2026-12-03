'use strict';

// [역할 2] 기본 텍스처와 팀별 유니폼
(function () {
  const pb = window.PITCHER_BATTER;
  const { pitcher, batter } = pb.outfitParts;
  const DEFAULT_FIELDING_TEAM = { color: [79, 149, 216], cap: [33, 96, 155] };
  const activeTeams = new WeakMap();

  function assignTexture(parts, name) {
    for (const part of parts) part.texture = `textures/${name}.png`;
  }

  function applyOutfit(outfit, role, headgear, team) {
    const jersey = team?.color ?? outfit.jersey[0].color;
    const cap = team?.cap ?? outfit[headgear][0].color;
    const version = {};
    activeTeams.set(outfit, version);
    for (const [parts, name, color] of [
      [outfit.jersey, `${role}_uniform`, jersey],
      [outfit[headgear], `${role}_${headgear}`, cap],
    ]) {
      for (const part of parts) {
        part.color = color;
        part.texture = undefined;
      }
      window.TEXTURE_UTILS.tintTexture(`textures/${name}.png`, color).then((texture) => {
        if (texture && activeTeams.get(outfit) === version) {
          for (const part of parts) part.texture = texture;
        }
      });
    }
    for (const patch of outfit.patches) patch.visible = Boolean(team?.mark);
    for (const decal of outfit.decals) {
      decal.visible = Boolean(team?.mark);
      decal.texture = team?.mark;
      decal.meshScale[0] = decal.decalHeight * (team?.markAspect ?? 1);
    }
  }

  const applyPitcherUniform = (team) => applyOutfit(pitcher, 'pitcher', 'cap', team);
  const applyBatterUniform = (team) => applyOutfit(batter, 'batter', 'helmet', team);

  function applyTeamUniforms(battingTeam, fieldingTeam) {
    applyBatterUniform(battingTeam);
    applyPitcherUniform(fieldingTeam);
  }

  function applyBaseTextures() {
    assignTexture(pitcher.pants, 'pitcher_pants');
    assignTexture(pitcher.glove, 'pitcher_glove');
    assignTexture(batter.pants, 'batter_pants');
    assignTexture(batter.bat, 'batter_bat');
    assignTexture([...pitcher.skin, ...batter.skin], 'player_skin');
    assignTexture([pb.ball], 'baseball');
  }

  Object.assign(pb, { defaultFieldingTeam: DEFAULT_FIELDING_TEAM, applyTeamUniforms });
  applyBaseTextures();
  applyTeamUniforms(undefined, DEFAULT_FIELDING_TEAM);
})();
