window.RaceUI = (() => {
  const el = id => document.getElementById(id);
  let previousOrder = "";
  let previousCountdown = 0;
  let goUntil = 0;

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
    el("waiting-subtitle").textContent = mode === "race"
      ? "Track race · Three laps around the oval. Share your invite to fill the grid."
      : "Crystal rush · Share the invite link so everyone opens the same rink.";
    el("host-start-match-btn").textContent = mode === "race" ? "Start race" : "Start the round";
  }

  function setMode(mode) {
    el("game-container").dataset.playMode = mode;
    previousOrder = "";
    previousCountdown = 0;
    goUntil = 0;
    el("race-cue").hidden = true;
  }

  function update({entries, myId, elapsedMs, totalLaps = 3, countdown = 0}) {
    const myIndex = entries.findIndex(e => e.id === myId);
    if (myIndex < 0) return;
    const mine = entries[myIndex];
    const finished = Number.isFinite(mine.finishMs);
    el("race-lap").textContent = Math.min(totalLaps, mine.laps + 1) + " / " + totalLaps;
    el("race-place-box").hidden = entries.length === 1;
    el("race-place").textContent = (myIndex + 1) + " / " + entries.length;
    el("race-time").textContent = formatTime(finished ? mine.finishMs : elapsedMs);

    const standings = el("race-standings");
    standings.hidden = entries.length === 1;
    if (entries.length > 1) {
      const order = JSON.stringify(entries.map(e => [e.id, e.name, e.finishMs, e.withdrawn]));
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
      const race = selectedMode() === "race";
      subtitle.textContent = race ? "Three laps around the oval. Chase the clock solo or race your friends." : original;
      el("solo-btn").textContent = race ? "Race solo" : "Skate solo";
    });
  });

  return {selectedMode, setMode, showLobby, update, results};
})();
