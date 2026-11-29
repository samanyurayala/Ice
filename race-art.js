/* global THREE */
function buildRaceArt(scene, route) {
  const group = new THREE.Group();
  const half = route.width / 2;
  const count = Math.ceil(route.length / .55);
  const step = route.length / count;
  const samples = Array.from({length: count}, (_, i) => route.section(i * step));
  const asphalt = '#214757', cream = '#f6f5df', vermilion = '#ef7758', mint = '#98ffe1';

  function bend(s) {
    const a = route.section(s - 3), b = route.section(s + 3);
    return Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz);
  }
  function trackClearance(x, z) {
    let nearest = Infinity;
    for (const p of samples) nearest = Math.min(nearest, (x - p.x) ** 2 + (z - p.z) ** 2);
    return Math.sqrt(nearest) - half;
  }
  function texture(width, height, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    paint(canvas.getContext('2d'));
    const map = new THREE.CanvasTexture(canvas);
    map.anisotropy = 4;
    return map;
  }

  const span = 144;
  const surface = texture(2048, 2048, c => {
    c.translate(1024, 1024);
    c.scale(2048 / span, 2048 / span);
    const path = (offset, reverse = false) => {
      for (let i = 0; i < count; i++) {
        const p = route.section((reverse ? count - 1 - i : i) * step, offset);
        if (!i) c.moveTo(p.x, p.z); else c.lineTo(p.x, p.z);
      }
      c.closePath();
    };
    function edge(offset, color, width) {
      c.beginPath(); path(offset);
      c.strokeStyle = color; c.lineWidth = width; c.stroke();
    }
    c.beginPath(); path(-half);
    c.fillStyle = 'rgba(49,93,127,.27)'; c.fill();
    c.beginPath(); path(-half); path(half, true);
    c.fillStyle = 'rgba(216,250,249,.46)'; c.fill('evenodd');
    for (const side of [-1, 1]) {
      edge(side * half, asphalt, .46);
      edge(side * (half - .22), '#e5fff2', .18);
    }

    const blocks = Math.ceil(route.length / 1.35);
    for (let i = 0; i < blocks; i++) {
      const s = route.length * i / blocks, turn = bend(s);
      if (Math.abs(turn) < .13) continue;
      const side = Math.sign(turn), next = route.length * (i + 1) / blocks;
      const corners = [
        route.section(s, side * (half - .21)), route.section(s, side * (half - 1.06)),
        route.section(next, side * (half - 1.06)), route.section(next, side * (half - .21)),
      ];
      c.beginPath();
      corners.forEach((p, j) => j ? c.lineTo(p.x, p.z) : c.moveTo(p.x, p.z));
      c.closePath(); c.fillStyle = i % 2 ? cream : vermilion; c.fill();
    }

    for (let s = 10; s < route.length - 8; s += 14) {
      const p = route.section(s, half - 1.7);
      c.save(); c.translate(p.x, p.z); c.rotate(Math.atan2(p.dz, p.dx));
      c.beginPath();
      c.moveTo(1.05, 0); c.lineTo(-.12, -.74); c.lineTo(-.85, -.74);
      c.lineTo(.30, 0); c.lineTo(-.85, .74); c.lineTo(-.12, .74);
      c.closePath(); c.fillStyle = '#4f7b8b'; c.fill(); c.restore();
    }

    const start = route.section(0);
    c.save(); c.translate(start.x, start.z); c.rotate(Math.atan2(start.dx, -start.dz));
    const tile = route.width / 24;
    for (let row = 0; row < 3; row++) for (let col = 0; col < 24; col++) {
      c.fillStyle = (row + col) % 2 ? cream : asphalt;
      c.fillRect(-half + col * tile, (row - 1.5) * tile, tile + .012, tile + .012);
    }
    c.strokeStyle = 'rgba(35,74,91,.65)'; c.lineWidth = .13;
    for (let lane = 0; lane < 8; lane++) {
      const x = -half + (lane + .5) * route.width / 8;
      c.beginPath(); c.moveTo(x - .48, 2.4); c.lineTo(x - .48, 1.65);
      c.lineTo(x + .48, 1.65); c.lineTo(x + .48, 2.4); c.stroke();
    }
    c.restore();
  });
  const ice = new THREE.Mesh(new THREE.PlaneGeometry(span, span),
    new THREE.MeshBasicMaterial({map: surface, transparent: true, depthWrite: false}));
  ice.rotation.x = -Math.PI / 2; ice.position.y = .018; ice.renderOrder = -2;
  group.add(ice);

  const box = new THREE.BoxGeometry(1, 1, 1);
  const bollard = new THREE.CylinderGeometry(.66, 1, 1, 8);
  const crag = new THREE.DodecahedronGeometry(1);
  const wedge = new THREE.ConeGeometry(1, 1, 5);
  const batches = new Map();
  const object = new THREE.Object3D();
  function solid(shape, x, y, z, sx, sy, sz, color, yaw = 0, lean = 0) {
    object.position.set(x, y, z); object.scale.set(sx, sy, sz);
    object.rotation.set(0, yaw, lean); object.updateMatrix();
    if (!batches.has(shape)) batches.set(shape, []);
    batches.get(shape).push([object.matrix.clone(), new THREE.Color(color)]);
  }
  for (let s = 3; s < route.length; s += 4.6) {
    const turn = bend(s);
    for (const side of [-1, 1]) {
      const p = route.section(s, side * (half + .28));
      const apex = Math.abs(turn) > .13 && side === Math.sign(turn);
      solid(bollard, p.x, .15, p.z, .41, .3, .41, apex ? 0xf4764c : 0x4b7590);
    }
  }

  function board(map, x, y, z, w, h, yaw) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({map}));
    sign.position.set(x, y, z); sign.rotation.y = yaw;
    group.add(sign);
  }
  const finish = texture(512, 128, c => {
    c.fillStyle = asphalt; c.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) {
      if ((i + j) % 2) { c.fillStyle = cream; c.fillRect(i * 16, j * 16, 16, 16); }
    }
    c.fillStyle = mint; c.font = 'italic 800 36px "Barlow Condensed", sans-serif';
    c.fillText('SWITCHBACK CIRCUIT', 84, 47, 414);
    c.fillStyle = '#ffffff'; c.font = 'italic 800 66px "Barlow Condensed", sans-serif';
    c.fillText('START / FINISH', 84, 110, 408);
  });
  const start = route.section(0);
  const yaw = Math.atan2(-start.dx, -start.dz);
  for (const side of [-1, 1]) {
    const p = route.section(0, side * (half + 1));
    solid(box, p.x, .3, p.z, 1.2, .6, 1.5, 0x8197a7, yaw);
    solid(box, p.x, 2.8, p.z, .38, 5.5, .55, 0x274958, yaw);
    solid(box, p.x, 3.85, p.z, .43, .68, .59, 0xff9c73, yaw);
    solid(box, p.x, 5.65, p.z, .47, .35, .62, 0xcaefe6, yaw);
    const f = route.section(0, side * (half + 3.15));
    solid(box, f.x, 4.82, f.z, 4.7, 1.21, .26, 0x314d62, yaw);
    board(finish, f.x - start.dx * .15, 4.82, f.z - start.dz * .15, 4.7, 1.18, yaw);
  }

  const signs = [-1, 1].map(direction => texture(128, 64, c => {
    c.fillStyle = asphalt; c.fillRect(0, 0, 128, 64);
    c.fillStyle = '#ffbc8f';
    if (direction < 0) { c.translate(128, 0); c.scale(-1, 1); }
    for (const x of [8, 43, 78]) {
      c.beginPath(); c.moveTo(x, 8); c.lineTo(x + 17, 8); c.lineTo(x + 37, 32);
      c.lineTo(x + 17, 56); c.lineTo(x, 56); c.lineTo(x + 20, 32);
      c.closePath(); c.fill();
    }
  }));
  const turns = [];
  for (let s = 3; s < route.length - 3; s += 1.75) turns.push({s, angle: bend(s)});
  turns.sort((a, b) => Math.abs(b.angle) - Math.abs(a.angle));
  const signedTurns = [];
  for (const turn of turns) {
    if (signedTurns.length >= 6 || Math.abs(turn.angle) < .2) break;
    if (signedTurns.some(s => Math.min(Math.abs(s - turn.s), route.length - Math.abs(s - turn.s)) < 20)) continue;
    const side = -Math.sign(turn.angle), p = route.section(turn.s, side * (half + 1.3));
    if (trackClearance(p.x, p.z) < .8) continue;
    signedTurns.push(turn.s);
    const view = route.section(turn.s - 6);
    const yaw = Math.atan2(view.x - p.x, view.z - p.z);
    solid(box, p.x, .65, p.z, .21, 1.3, .21, 0x526674, yaw);
    solid(box, p.x, 1.38, p.z, 2.1, .99, .17, 0x263e50, yaw);
    board(signs[turn.angle > 0 ? 1 : 0], p.x + Math.sin(yaw) * .10, 1.38,
      p.z + Math.cos(yaw) * .10, 2.1, .99, yaw);
  }

  // Keep the quarry landmark clear of both legs of the hairpin.
  const quarry = route.sectors.find(sector => /quarry|hairpin/i.test(sector.name));
  if (quarry) {
    const s = quarry.start + 14;
    const anchors = [-1, 1].map(side => route.section(s, side * (half + 6.3)));
    const p = anchors.find(a => Math.hypot(a.x, a.z) < 63 && trackClearance(a.x, a.z) > 5.1);
    if (p) {
      for (const [x,z,size] of [[-1.8,.5,1.8],[.3,0,2.5],[2.2,-.4,1.4],[-.4,1.9,.9]]) {
        solid(crag, p.x + x, .28, p.z + z, size, size * .54, size * .82, 0x647a8b, size);
        solid(crag, p.x + x, .61, p.z + z, size * .97, size * .42, size * .82, 0xdbebed, size);
      }
      for (const [x,z,h,lean] of [[-.9,0,3.4,.22],[.8,-.4,4,-.19],[1.5,.6,2.5,-.28]]) {
        solid(wedge, p.x+x, h*.5, p.z+z, .92,h,.69,0x91cbcd,x,lean);
      }
    }
  }
  const material = new THREE.MeshStandardMaterial({roughness:.86, flatShading:true});
  for (const [shape, instances] of batches) {
    const mesh = new THREE.InstancedMesh(shape, material, instances.length);
    instances.forEach(([matrix, color], i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
    group.add(mesh);
  }
  scene.add(group);
  return group;
}
