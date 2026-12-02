window.RaceUI = (() => {
  const el = id => document.getElementById(id);
  let previousOrder = "";
  let previousCountdown = 0;
  let goUntil = 0;
  let courseMap;

  const modes = {
    crystal: {name: "Crystal Rush", description: "One minute to collect crystals and land tricks. Highest score wins."},
    tricks: {name: "Freestyle", description: "Two minutes to score with three-turns, shoot-the-duck and midair combos."},
    race: {name: "Track Race", description: "Three laps of Switchback Circuit. First across the line wins."},
    soccer: {name: "Ice Soccer", description: "Score in 90 seconds. Practice solo or play a team match with your party."},
    tag: {name: "Ice Tag", description: "Chase for 90 seconds. If you’re It, bump another skater to tag them. Least time as It wins."},
  };

  function isGameMode(mode) {
    return Object.hasOwn(modes, mode);
  }

  function modeName(mode) {
    return modes[mode].name;
  }

  function selectedMode() {
    return document.querySelector('input[name="game-mode"]:checked').value;
  }

  function formatTime(ms) {
    const hundredths = Math.floor(Math.max(0, ms) / 10);
    const minutes = Math.floor(hundredths / 6000);
    const seconds = String(Math.floor(hundredths / 100) % 60).padStart(2, "0");
    return minutes + ":" + seconds + "." + String(hundredths % 100).padStart(2, "0");
  }

  function showLobby(mode) {
    el("waiting-subtitle").textContent = modes[mode].description;
    el("host-start-match-btn").textContent = mode === "race" ? "Start race" :
      mode === "soccer" ? "Start match" : "Start " + modeName(mode);
  }

  function setMode(mode) {
    el("game-container").dataset.playMode = mode;
    el("feed-label").textContent = mode === "tag" || mode === "soccer" ? "Match feed" : "Trick feed";
    previousOrder = "";
    previousCountdown = 0;
    goUntil = 0;
    el("race-cue").hidden = true;
  }

  function prepareMap(route) {
    const image = document.createElement("canvas");
    image.width = 320;
    image.height = 232;
    const points = Array.from({length:240}, (_, i) => route.section(route.length * i / 240));
    const xs = points.map(p => p.x), zs = points.map(p => p.z);
    const left = Math.min(...xs), right = Math.max(...xs);
    const top = Math.min(...zs), bottom = Math.max(...zs);
    const scale = Math.min((image.width-18)/(right-left+route.width), (image.height-18)/(bottom-top+route.width));
    const u = x => image.width/2 + (x-(left+right)/2)*scale;
    const v = z => image.height/2 + (z-(top+bottom)/2)*scale;
    const c = image.getContext("2d");
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(u(points[0].x),v(points[0].z));
    for (const p of points) c.lineTo(u(p.x),v(p.z));
    c.closePath();
    c.strokeStyle = "#8aa9ad";
    c.lineWidth = route.width * scale + 2;
    c.stroke();
    c.strokeStyle = "#395561";
    c.lineWidth = route.width * scale - 1;
    c.stroke();
    const a = route.section(0,-route.width/2), b = route.section(0, route.width/2);
    c.beginPath();
    c.moveTo(u(a.x),v(a.z)); c.lineTo(u(b.x),v(b.z));
    c.strokeStyle = "#fff3cb"; c.lineWidth = 4; c.stroke();
    return {route, image, u, v};
  }

  function drawMap(route, entries, mine, skater, remotes) {
    if (courseMap?.route !== route) courseMap = prepareMap(route);
    const {image, u, v} = courseMap;
    const c = el("circuit-map").getContext("2d");
    c.clearRect(0,0,image.width,image.height);
    c.drawImage(image,0,0);
    for (const entry of entries) {
      const other = remotes.get(entry.id);
      if (!other || entry.id === mine.id || entry.withdrawn || entry.finishMs != null) continue;
      c.beginPath();
      c.arc(u(other.pos.x),v(other.pos.z),5.5,0,Math.PI*2);
      c.fillStyle = entry.colorCss;
      c.fill();
      c.strokeStyle = "#102630"; c.lineWidth = 2; c.stroke();
    }
    c.save();
    c.translate(u(skater.pos.x),v(skater.pos.z));
    c.rotate(-skater.heading);
    c.beginPath(); c.moveTo(0,10); c.lineTo(-6,-6); c.lineTo(0,-3); c.lineTo(6,-6); c.closePath();
    c.fillStyle = "#e5fff1"; c.fill(); c.strokeStyle = "#12332e"; c.lineWidth = 2; c.stroke();
    c.restore();
    const distance = mine.progress * route.length;
    const section = route.sectors.filter(s => s.start <= distance).pop();
    el("circuit-section").textContent = section?.name || "Finish straight";
  }

  function update({entries, myId, elapsedMs, route, localSkater, remotes, totalLaps = 3, countdown = 0}) {
    const myIndex = entries.findIndex(e => e.id === myId);
    if (myIndex < 0) return;
    const mine = entries[myIndex];
    drawMap(route, entries, mine, localSkater, remotes);
    const finished = Number.isFinite(mine.finishMs);
    el("race-lap").textContent = Math.min(totalLaps, mine.laps + 1) + " / " + totalLaps;
    el("race-place-box").hidden = entries.length === 1;
    el("race-place").textContent = (myIndex + 1) + " / " + entries.length;
    el("race-time").textContent = formatTime(finished ? mine.finishMs : elapsedMs);

    const standings = el("race-standings");
    standings.hidden = entries.length === 1;
    if (entries.length > 1) {
      const order = JSON.stringify([myId, entries.map(e => [e.id, e.name, e.finishMs, e.withdrawn])]);
      if (order !== previousOrder) {
        previousOrder = order;
        standings.replaceChildren(...entries.map((e, i) => {
          const row = document.createElement("li");
          row.classList.toggle("me", e.id === myId);
          const number = document.createElement("span");
          number.className = "race-slot";
          if (e.colorCss) number.style.borderColor = e.colorCss;
          number.textContent = String(i + 1).padStart(2, "0");
          const name = document.createElement("span");
          name.className = "race-name";
          name.textContent = e.name;
          row.append(number, name);
          if (e.withdrawn || Number.isFinite(e.finishMs)) {
            const status = document.createElement("span");
            status.className = "race-state";
            status.textContent = e.withdrawn ? "DNF" : "FIN";
            row.append(status);
          }
          return row;
        }));
      }
    }

    const cue = el("race-cue");
    const seconds = Math.max(0, Math.ceil(countdown));
    if (previousCountdown > 0 && !seconds) goUntil = performance.now() + 650;
    previousCountdown = seconds;
    const message = finished ? "Finished · Waiting for skaters" :
      seconds ? String(seconds) : performance.now() < goUntil ? "Go!" : "";
    cue.classList.toggle("race-wait", finished);
    if (cue.textContent !== message) cue.textContent = message;
    cue.hidden = !message;
  }

  function results({entries, myId, canRestart}) {
    const myIndex = entries.findIndex(e => e.id === myId);
    const myResult = entries[myIndex];
    el("gameover-title").textContent = entries.length > 1 && myIndex === 0 && Number.isFinite(myResult?.finishMs)
      ? "First across!" : "Race results";
    let detail = "Final classification";
    if (Number.isFinite(myResult?.finishMs)) {
      detail = entries.length === 1 ? "Time trial · " + formatTime(myResult.finishMs)
        : "P" + (myIndex + 1) + " of " + entries.length + " · " + formatTime(myResult.finishMs);
    }
    el("gameover-subtitle").textContent = detail;
    el("final-leaderboard").replaceChildren(...entries.map((e, i) => {
      const row = document.createElement("div");
      row.className = "final-row";
      row.classList.toggle("winner", i === 0 && Number.isFinite(e.finishMs));
      const skater = document.createElement("span");
      skater.textContent = (e.withdrawn ? "—" : String(i + 1).padStart(2, "0")) + "   " +
        e.name + (e.id === myId ? " (You)" : "");
      const time = document.createElement("span");
      time.textContent = !e.withdrawn && Number.isFinite(e.finishMs) ? formatTime(e.finishMs) : "DNF";
      row.append(skater,time);
      return row;
    }));
    el("restart-btn").textContent = "Race again";
    el("restart-btn").classList.toggle("hidden", !canRestart);
    el("gameover-screen").classList.remove("hidden");
  }

  document.addEventListener("DOMContentLoaded", () => {
    const subtitle = document.querySelector("#start-screen .subtitle");
    const original = subtitle.textContent.trim();
    document.querySelector(".mode-picker").addEventListener("change", () => {
      const mode = selectedMode();
      const race = mode === "race";
      subtitle.textContent = mode === "crystal" ? original : modes[mode].description;
      el("solo-btn").textContent = race ? "Race solo" : mode === "soccer" ? "Play soccer" : "Skate solo";
    });
  });

  return {selectedMode, isGameMode, modeName, setMode, showLobby, update, results};
})();
