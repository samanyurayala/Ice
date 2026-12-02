/* global THREE */
window.IceTag = (() => {
  const duration = 90;
  const grace = 2;

  class Round {
    constructor(ids = []) {
      this.times = new Map(ids.map(id => [id, 0]));
      this.itId = ids[Math.floor(Math.random() * ids.length)] ?? null;
      this.graceUntil = grace;
      this.elapsed = 0;
      this.anchor = performance.now();
      this.done = false;
      this.previousPositions = new Map();
    }

    clock(now = performance.now()) {
      return this.done ? this.elapsed : Math.min(duration, this.elapsed + (now - this.anchor) / 1000);
    }

    timeIt(id, elapsed) {
      return this.times.get(id) + (id === this.itId ? elapsed - this.elapsed : 0);
    }

    snapshot(now = performance.now()) {
      const elapsed = this.clock(now);
      return {
        elapsed, remaining: duration - elapsed, itId: this.itId, graceUntil: this.graceUntil, done: this.done,
        times: Array.from(this.times.keys(), id => [id, this.timeIt(id, elapsed)]),
      };
    }

    apply(snapshot, now = performance.now()) {
      this.elapsed = snapshot.elapsed;
      this.anchor = now;
      this.itId = snapshot.itId;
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
      if (id === this.itId) {
        const remaining = Array.from(this.times.keys());
        this.itId = remaining[Math.floor(Math.random() * remaining.length)] ?? null;
        this.graceUntil = this.elapsed + grace;
      }
      this.done = this.times.size < 2 || this.elapsed >= duration;
      return true;
    }

    tick(positions, now = performance.now()) {
      if (this.done) return false;
      const elapsed = this.clock(now);
      if (elapsed >= duration) {
        this.settle(now);
        this.done = true;
        return true;
      }
      const it = positions.get(this.itId);
      let next = null;
      if (it && elapsed >= this.graceUntil) {
        const before = this.previousPositions.get(this.itId) || it;
        let closest = Infinity;
        for (const [id, pos] of positions) {
          if (id === this.itId || !this.times.has(id)) continue;
          const from = this.previousPositions.get(id) || pos;
          const x = before.x - from.x, y = before.y - from.y, z = before.z - from.z;
          const dx = it.x - pos.x - x, dy = it.y - pos.y - y, dz = it.z - pos.z - z;
          const lengthSq = dx * dx + dy * dy + dz * dz;
          const t = lengthSq ? Math.min(1, Math.max(0, -(x * dx + y * dy + z * dz) / lengthSq)) : 0;
          const distance = (x + t * dx) ** 2 + (z + t * dz) ** 2;
          if (distance <= 1.65 ** 2 && Math.abs(y + t * dy) < 1.75 && distance < closest) {
            next = id;
            closest = distance;
          }
        }
      }
      for (const [id, pos] of positions) {
        let old = this.previousPositions.get(id);
        if (!old) this.previousPositions.set(id, old = {});
        old.x = pos.x; old.y = pos.y; old.z = pos.z;
      }
      if (next === null) return false;
      this.settle(now);
      this.itId = next;
      this.graceUntil = this.elapsed + grace;
      return true;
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

  return {Round, duration, makeTrail};
})();
