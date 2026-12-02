/* global THREE */
const TagArena = (() => {
  const height = 3.9;
  const outerX = 36, outerZ = 28, innerX = 14, innerZ = 8;
  const banks = [
    {x: 39, z: 0, dx: -1, dz: 0}, {x: -39, z: 0, dx: 1, dz: 0},
    {x: 0, z: 31, dx: 0, dz: -1}, {x: 0, z: -31, dx: 0, dz: 1},
    {x: 10.8, z: 0, dx: 1, dz: 0}, {x: -10.8, z: 0, dx: -1, dz: 0},
  ];

  function hasIce(x, z) {
    return (x / outerX) ** 2 + (z / outerZ) ** 2 <= 1 &&
      (x / innerX) ** 2 + (z / innerZ) ** 2 >= 1;
  }
  function surfaceBelow(x, y, z) {
    return y >= height - .05 && hasIce(x, z) ? height : 0;
  }
  function landingHeight(fromX, fromY, fromZ, to) {
    if (fromY < height || to.y > height || fromY === to.y) return 0;
    const t = (fromY - height) / (fromY - to.y);
    return hasIce(fromX + (to.x - fromX) * t, fromZ + (to.z - fromZ) * t) &&
      hasIce(to.x, to.z) ? height : 0;
  }
  function launchBanks() {
    return banks.map(({x, z}) => ({x, z, isSnowbank: true}));
  }

  function iceTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const wash = ctx.createLinearGradient(100, 0, 412, 512);
    wash.addColorStop(0, "#9ac5c9");
    wash.addColorStop(.52, "#84a9bd");
    wash.addColorStop(1, "#a8aec9");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 512, 512);
    let seed = 41;
    const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    ctx.strokeStyle = "rgba(248,255,255,.22)";
    for (let i = 0; i < 900; i++) {
      const x = random() * 512, y = random() * 512;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 9, y + 1, x + 3 + random() * 20, y - random() * 5);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(32,94,111,.36)";
    ctx.lineWidth = 2;
    for (const [rx, rz] of [[outerX - .8, outerZ - .8], [innerX + .8, innerZ + .8]]) {
      ctx.beginPath();
      ctx.ellipse(256, 256, 256 * rx / outerX, 256 * rz / outerZ, 0, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.setLineDash([18, 13]);
    ctx.strokeStyle = "rgba(239,252,249,.44)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(256, 256, 256 * (innerX + outerX) / (2 * outerX),
      256 * (innerZ + outerZ) / (2 * outerZ), 0, 0, 2 * Math.PI);
    ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    return texture;
  }

  function build(scene) {
    const group = new THREE.Group();
    const surface = new THREE.MeshPhongMaterial({
      map: iceTexture(), shininess: 55, specular: 0x83b7c5,
      side: THREE.DoubleSide, transparent: true,
    });
    const edge = new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: .67, side: THREE.DoubleSide, transparent: true,
    });
    const rim = new THREE.LineBasicMaterial({color: 0xe8ffff, transparent: true});
    const top = [], uv = [], faces = [], sides = [], colors = [], lines = [];
    const sideColors = [0x3c8197, 0x65a5b2, 0x46899c, 0x6a9cb6].map(c => new THREE.Color(c));
    const segments = 96;
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI * 2;
      const cx = Math.cos(angle), cz = Math.sin(angle);
      for (const [rx, rz] of [[outerX, outerZ], [innerX, innerZ]]) {
        const x = rx * cx, z = rz * cz;
        top.push(x, height, z);
        uv.push(.5 + x / (outerX * 2), .5 - z / (outerZ * 2));
      }
      if (!i) continue;
      const n = i * 2;
      faces.push(n - 2, n - 1, n, n, n - 1, n + 1);
      for (const k of [0, 1]) {
        const p = (n - 2 + k) * 3, q = (n + k) * 3;
        const ax = top[p], az = top[p + 2], bx = top[q], bz = top[q + 2];
        const inset = k ? 1.015 : .989;
        const bottom = height - .48;
        sides.push(ax,height,az, bx,height,bz, ax*inset,bottom,az*inset,
          bx,height,bz, bx*inset,bottom,bz*inset, ax*inset,bottom,az*inset);
        for (let v = 0; v < 6; v++) {
          const color = sideColors[(i + k + (v < 3 ? 1 : 0)) % sideColors.length];
          colors.push(color.r, color.g, color.b);
        }
        lines.push(ax,height+.025,az, bx,height+.025,bz);
      }
    }
    function geometry(positions) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      return geo;
    }
    const topGeo = geometry(top);
    topGeo.setIndex(faces);
    topGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    topGeo.computeVertexNormals();
    const sideGeo = geometry(sides);
    sideGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    sideGeo.computeVertexNormals();
    const deck = new THREE.Mesh(topGeo, surface);
    deck.castShadow = true;
    group.add(deck, new THREE.Mesh(sideGeo, edge),
      new THREE.LineSegments(geometry(lines), rim));

    // Each set of chevrons leads into a snowbank along a reachable landing line.
    const paint = [];
    for (const {x, z, dx, dz} of banks) {
      for (const back of [5.3, 7.4]) {
        const px = x - dx * back, pz = z - dz * back;
        for (const side of [-1, 1]) {
          paint.push(px + dx*.7,.045,pz + dz*.7, px - dx*.4 + side*dz*1.3,.045,pz - dz*.4 - side*dx*1.3,
            px - dx*.95 + side*dz*1.3,.045,pz - dz*.95 - side*dx*1.3);
        }
      }
    }
    group.add(new THREE.Mesh(geometry(paint), new THREE.MeshBasicMaterial({color: 0xffdf9f, side: THREE.DoubleSide})));
    scene.add(group);

    let opacity = 1;
    function setView(target, camera, dt) {
      const followingBelow = target && target.y + 1.7 < height && camera.y > height;
      let obstructed = false;
      if (followingBelow) {
        const t = (height - target.y - 1.7) / (camera.y - target.y - 1.7);
        obstructed = hasIce(target.x + (camera.x - target.x) * t, target.z + (camera.z - target.z) * t);
      }
      const goal = obstructed ? .20 : 1;
      opacity = target ? goal + (opacity - goal) * Math.exp(-14 * dt) : goal;
      surface.opacity = edge.opacity = opacity;
      rim.opacity = .4 + .6 * opacity;
      surface.depthWrite = edge.depthWrite = opacity > .98;
    }
    return {group, setView};
  }
  return {build, height, hasIce, surfaceBelow, landingHeight, launchBanks};
})();
