window.FreestyleChallenges = (() => {
  const windowSeconds = 30;
  const comboBonuses = [0, 0, 50, 100];
  const rules = {
    "three-turn": {label:"Three-turn", points:75},
    "shoot-the-duck": {label:"Shoot-the-duck", points:100},
    twizzle: {label:"Switch-foot twizzle", points:200},
    spin: {label:"360° spin", points:75},
    split: {label:"Split jump", points:75},
    flip: {label:"Backflip", points:100},
  };
  for (const parts of [["spin","split"], ["spin","flip"], ["split","flip"], ["spin","split","flip"]]) {
    rules[parts.join("+")] = {
      label:parts.map(id => rules[id].label).join(" + "),
      points:parts.reduce((total, id) => total + rules[id].points, comboBonuses[parts.length]),
    };
  }
  const trickIds = Object.keys(rules);

  function jumpId(rotations, split, backflip) {
    const parts = [];
    if (rotations > 0) parts.push("spin");
    if (split) parts.push("split");
    if (backflip) parts.push("flip");
    return parts.join("+");
  }

  class Round {
    constructor(durationSeconds, {includeTwizzle = true} = {}) {
      this.durationSeconds = durationSeconds;
      this.trickIds = includeTwizzle ? trickIds : trickIds.filter(id => id !== "twizzle");
      this.current = null;
      this.ended = false;
    }

    update(elapsedSeconds) {
      if (this.ended || !Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return false;
      if (elapsedSeconds >= this.durationSeconds) {
        const hadChallenge = this.current !== null;
        this.ended = true;
        this.current = null;
        return hadChallenge;
      }
      const slot = Math.floor(elapsedSeconds / windowSeconds);
      if (this.current && slot <= this.current.slot) return false;
      const choices = this.trickIds.filter(id => id !== this.current?.trick);
      const trick = choices[Math.floor(Math.random() * choices.length)];
      this.current = {slot, trick, winnerId:null, endsAt:Math.min(this.durationSeconds, (slot + 1) * windowSeconds)};
      return true;
    }

    claim(slot, trick, playerId, elapsedSeconds, basePoints) {
      const target = this.current;
      if (!target || target.winnerId !== null || slot !== target.slot || trick !== target.trick ||
          typeof playerId !== "string" || !playerId || !Number.isFinite(elapsedSeconds) ||
          elapsedSeconds < slot * windowSeconds || elapsedSeconds >= target.endsAt) return 0;
      const normal = rules[trick].points;
      const doubleSpin = trick.startsWith("spin") && basePoints === normal + rules.spin.points;
      if (basePoints !== normal && !doubleSpin) return 0;
      this.current = {...target, winnerId:playerId};
      const challengeTotal = 3 * basePoints + 250;
      return challengeTotal - basePoints; // The skater already earned the base score.
    }
  }

  return {rules, comboBonuses, jumpId, Round};
})();
