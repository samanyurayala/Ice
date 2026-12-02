/* global THREE */
window.IceTag = (() => {
  const duration = 120;
  const grace = 2;
  const reach = 1.65;
  const height = 1.75;
  const rewindMs = 800;
  const maxGapMs = 300;
  const sampleIntervalMs = 32;
  const maxSamples = 48;

  function contactTime(a, b, c, d, radius = reach, halfHeight = height) {
    const y = a.y - c.y, dy = b.y - d.y - y;
    let start = 0, end = 1;
    if (dy === 0) {
      if (Math.abs(y) >= halfHeight) return -1;
    } else {
      // Return a point inside the vertical bounds so a stationary contact check accepts it too.
      const inside = halfHeight - 1e-6;
      const enter = (-inside - y) / dy, exit = (inside - y) / dy;
      start = Math.max(0, Math.min(enter, exit));
      end = Math.min(1, Math.max(enter, exit));
      if (start >= end) return -1;
    }
    const x = a.x - c.x, z = a.z - c.z;
    const dx = b.x - d.x - x, dz = b.z - d.z - z;
    const length = dx * dx + dz * dz;
    const t = length ? Math.max(start, Math.min(end, -(x * dx + z * dz) / length)) : start;
    return (x + t * dx) ** 2 + (z + t * dz) ** 2 <= radius * radius ? t : -1;
  }

  function contactPoint(beforeIt, it, beforeOther, other) {
    const t = contactTime(beforeIt, it, beforeOther, other);
    if (t < 0) return null;
    return {
      x: beforeIt.x + t * (it.x - beforeIt.x),
      y: beforeIt.y + t * (it.y - beforeIt.y),
      z: beforeIt.z + t * (it.z - beforeIt.z),
    };
  }

  class RecentPath {
    constructor() {
      this.samples = Array.from({length:maxSamples}, () => ({}));
      this.first = 0;
      this.count = 0;
    }

    at(index) {
      return this.samples[(this.first + index) % maxSamples];
    }

    record(pos, now) {
      while (this.count && this.at(0).end < now - rewindMs) {
        this.first = (this.first + 1) % maxSamples;
        this.count--;
      }
      const last = this.count ? this.at(this.count - 1) : null;
      if (last && last.x === pos.x && last.y === pos.y && last.z === pos.z && now - last.end <= maxGapMs) {
        last.end = now;
        return;
      }
      const connected = last && now - last.end <= maxGapMs &&
        Math.hypot(last.x - pos.x, last.y - pos.y, last.z - pos.z) <= 1 + .04 * Math.min(maxGapMs, now - last.start);
      // Keep a fresh endpoint every frame, but retain only one moving sample per interval.
      const merge = connected && last.connected && last.start === last.end && now > last.end &&
        this.count > 1 && now - this.at(this.count - 2).end < sampleIntervalMs;
      let sample = last;
      if (!merge) {
        if (this.count === maxSamples) {
          this.first = (this.first + 1) % maxSamples;
          this.count--;
        }
        sample = this.at(this.count++);
        sample.connected = Boolean(connected);
      }
      sample.x = pos.x; sample.y = pos.y; sample.z = pos.z;
      sample.start = sample.end = now;
    }

    near(point, radius, halfHeight, now) {
      let previous = null;
      for (let i = 0; i < this.count; i++) {
        const sample = this.at(i);
        if (sample.end < now - rewindMs) continue;
        const start = previous && sample.connected ? previous : sample;
        if (contactTime(point, point, start, sample, radius, halfHeight) >= 0) return true;
        previous = sample;
      }
      return false;
    }
  }

  class Round {
    constructor(ids = [], seconds = duration) {
      this.duration = seconds;
      this.times = new Map(ids.map(id => [id, 0]));
      this.itId = ids[Math.floor(Math.random() * ids.length)] ?? null;
      this.turn = 0;
      this.graceUntil = grace;
      this.elapsed = 0;
      this.anchor = performance.now();
      this.done = false;
      this.previousPositions = new Map();
      this.paths = new Map();
    }

    clock(now = performance.now()) {
      return this.done ? this.elapsed : Math.min(this.duration, this.elapsed + (now - this.anchor) / 1000);
    }

    timeIt(id, elapsed) {
      return this.times.get(id) + (id === this.itId ? elapsed - this.elapsed : 0);
    }

    snapshot(now = performance.now()) {
      const elapsed = this.clock(now);
      return {
        elapsed, remaining: this.duration - elapsed, itId: this.itId, turn:this.turn, graceUntil: this.graceUntil, done: this.done,
        times: Array.from(this.times.keys(), id => [id, this.timeIt(id, elapsed)]),
      };
    }

    apply(snapshot, now = performance.now()) {
      const seconds = Math.round(snapshot.elapsed + snapshot.remaining);
      if (seconds >= 30 && seconds <= 300) this.duration = seconds;
      this.elapsed = snapshot.elapsed;
      this.anchor = now;
      this.itId = snapshot.itId;
      this.turn = Number.isSafeInteger(snapshot.turn) && snapshot.turn >= 0 ? snapshot.turn : null;
      this.graceUntil = snapshot.graceUntil;
      this.times = new Map(snapshot.times);
      this.done = snapshot.done;
    }

    settle(now) {
      const elapsed = this.clock(now);
      if (this.times.has(this.itId)) this.times.set(this.itId, this.timeIt(this.itId, elapsed));
      this.elapsed = elapsed;
      this.anchor = now;
    }

    leave(id, now = performance.now()) {
      if (this.done || !this.times.has(id)) return false;
      this.settle(now);
      this.times.delete(id);
      this.previousPositions.delete(id);
      this.paths.delete(id);
      if (id === this.itId) {
        const remaining = Array.from(this.times.keys());
        this.itId = remaining[Math.floor(Math.random() * remaining.length)] ?? null;
        this.turn++;
        this.graceUntil = this.elapsed + grace;
      }
      this.done = this.times.size < 2 || this.elapsed >= this.duration;
      return true;
    }

    recordPosition(id, pos, now = performance.now()) {
      if (this.done || !this.times.has(id) || !pos ||
          !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) return;
      let path = this.paths.get(id);
      if (!path) this.paths.set(id, path = new RecentPath());
      path.record(pos, now);
    }

    transfer(id, now) {
      this.settle(now);
      this.itId = id;
      this.turn++;
      this.graceUntil = this.elapsed + grace;
      return true;
    }

    claimTouch(chaserId, targetId, turn, point, now = performance.now()) {
      const elapsed = this.clock(now);
      if (this.done || elapsed >= this.duration || elapsed < this.graceUntil || chaserId !== this.itId ||
          chaserId === targetId || !this.times.has(chaserId) || !this.times.has(targetId) ||
          !Number.isSafeInteger(turn) || turn !== this.turn ||
          !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return false;
      if (!this.paths.get(chaserId)?.near(point, 1, 1, now) ||
          !this.paths.get(targetId)?.near(point, reach, height, now)) return false;
      return this.transfer(targetId, now);
    }

    previousPosition(id, pos, now) {
      const previous = this.previousPositions.get(id);
      if (!previous || now - previous.at > maxGapMs ||
          Math.hypot(previous.x - pos.x, previous.y - pos.y, previous.z - pos.z) > 1 + .04 * maxGapMs) return pos;
      return previous;
    }

    tick(positions, now = performance.now()) {
      if (this.done) return false;
      const elapsed = this.clock(now);
      if (elapsed >= this.duration) {
        this.settle(now);
        this.done = true;
        return true;
      }
      const it = positions.get(this.itId);
      for (const [id, pos] of positions) this.recordPosition(id, pos, now);
      let next = null;
      if (it && elapsed >= this.graceUntil) {
        const before = this.previousPosition(this.itId, it, now);
        let closest = Infinity;
        for (const [id, pos] of positions) {
          if (id === this.itId || !this.times.has(id)) continue;
          const from = this.previousPosition(id, pos, now);
          const t = contactTime(before, it, from, pos);
          if (t < 0) continue;
          const dx = (before.x - from.x) * (1 - t) + (it.x - pos.x) * t;
          const dz = (before.z - from.z) * (1 - t) + (it.z - pos.z) * t;
          const distance = dx * dx + dz * dz;
          if (distance < closest) {
            next = id;
            closest = distance;
          }
        }
      }
      for (const [id, pos] of positions) {
        let old = this.previousPositions.get(id);
        if (!old) this.previousPositions.set(id, old = {});
        old.x = pos.x; old.y = pos.y; old.z = pos.z; old.at = now;
      }
      if (next === null) return false;
      return this.transfer(next, now);
    }
  }

  function makeTrail(scene) {
    const group = new THREE.Group();
    const red = new THREE.MeshBasicMaterial({color:0xff3454});
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(.32, .48, 5), red);
    arrow.rotation.z = Math.PI;
    group.add(arrow);
    const count = 14;
    const samples = Array.from({length:count}, () => new THREE.Vector3());
    const points = new THREE.BufferAttribute(new Float32Array(count * 6), 3);
    points.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", points);
    const indices = [];
    for (let i = 2; i < count * 2; i++) indices.push(i - 2, i - 1, i);
    geometry.setIndex(indices);
    const ribbon = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color:0xff244b, side:THREE.DoubleSide, transparent:true, opacity:.85, depthWrite:false,
    }));
    ribbon.frustumCulled = false;
    group.add(ribbon);
    scene.add(group);
    group.visible = false;
    let previousId = null, sampleTime = 0;

    return function draw(id, pos, now) {
      group.visible = Boolean(pos);
      if (!pos) { previousId = null; return; }
      arrow.position.set(pos.x, pos.y + 3.8 + Math.sin(now * .006) * .1, pos.z);
      if (id !== previousId) {
        samples.forEach(sample => sample.copy(pos));
        previousId = id;
        sampleTime = now;
      } else if (now - sampleTime >= 32) {
        for (let i = count - 1; i > 0; i--) samples[i].copy(samples[i-1]);
        sampleTime = now;
      }
      samples[0].copy(pos);
      for (let i = 0; i < count; i++) {
        const p = samples[i], next = samples[Math.min(i + 1, count - 1)];
        const prev = samples[Math.max(0, i - 1)];
        const dx = prev.x - next.x, dz = prev.z - next.z;
        const width = .34 * (1 - i / (count - 1)) / (Math.hypot(dx, dz) || 1);
        points.setXYZ(i * 2, p.x + dz * width, p.y + .12, p.z - dx * width);
        points.setXYZ(i * 2 + 1, p.x - dz * width, p.y + .12, p.z + dx * width);
      }
      points.needsUpdate = true;
    };
  }

  return {Round, duration, contactPoint, makeTrail};
})();
