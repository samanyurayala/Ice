/* global THREE */
const TagArena = (() => {
  const height = 3.9;
  const legacyBanks = [
    {x: 39, z: 0, dx: -1, dz: 0}, {x: -39, z: 0, dx: 1, dz: 0},
    {x: 0, z: 31, dx: 0, dz: -1}, {x: 0, z: -31, dx: 0, dz: 1},
    {x: 10.8, z: 0, dx: 1, dz: 0}, {x: -10.8, z: 0, dx: -1, dz: 0},
  ];

  function ellipse(rx, rz) {
    return Array.from({length:96}, (_, i) => {
      const angle = i * Math.PI / 48;
      return [rx * Math.cos(angle), rz * Math.sin(angle)];
    });
  }

  function bridgeOpening(rx, rz, halfWidth) {
    const quadrant = [[4,0], [4,halfWidth-1.6], [4.2,halfWidth-.8], [4.9,halfWidth-.2], [6,halfWidth],
      [rx-3.5,halfWidth], [rx-2.1,halfWidth+.2], [rx-1.4,halfWidth+.6]];
    const start = Math.asin((halfWidth + 1.2) / rz);
    for (let i = 0; i < 20; i++) {
      const angle = start + (Math.PI / 2 - start) * i / 20;
      quadrant.push([rx * Math.cos(angle), rz * Math.sin(angle)]);
    }
    quadrant.push([0,rz]);
    const right = [...quadrant.slice(1).reverse().map(([x,z]) => [x,-z]), ...quadrant];
    return [...right, ...right.slice(1,-1).reverse().map(([x,z]) => [-x,z])];
  }

  function makeBridgeDeck(radius, openingX, openingZ, runwayWidth) {
    const outside = radius + 3;
    const inside = openingZ - 4.5;
    const banks = [
      {x:outside, z:0, dx:-1, dz:0}, {x:-outside, z:0, dx:1, dz:0},
      {x:0, z:outside, dx:0, dz:-1}, {x:0, z:-outside, dx:0, dz:1},
      {x:0, z:inside, dx:0, dz:1}, {x:0, z:-inside, dx:0, dz:-1},
      {x:8.5, z:0, dx:-1, dz:0, y:height}, {x:-8.5, z:0, dx:1, dz:0, y:height},
    ];
    return {
      rx:radius, rz:radius, outer:ellipse(radius,radius), opening:bridgeOpening(openingX,openingZ,runwayWidth / 2),
      lapX:(radius + openingX) / 2, lapZ:(radius + openingZ) / 2, banks,
    };
  }

  const oldDeck = {rx:36, rz:28, outer:ellipse(36,28), opening:ellipse(14,8), lapX:25, lapZ:18, banks:legacyBanks};
  const compactDeck = makeBridgeDeck(36,18,20,10.6);
  const bridgeDeck = makeBridgeDeck(42,20,22,12);
  let activeDeck = bridgeDeck, showDeck;

  function layoutFor(bridges, wide) {
    if (!bridges) return oldDeck;
    return wide ? bridgeDeck : compactDeck;
  }
  function outerRadius(bridges = true, wide = true) {
    return layoutFor(bridges, wide).rx;
  }
  function matchesWideLayout(obstacles) {
    const outside = bridgeDeck.banks[0];
    return obstacles.some(o => o.isSnowbank && o.x === outside.x && o.z === outside.z);
  }
  function useLayout(bridges, wide = true) {
    activeDeck = layoutFor(bridges, wide);
    showDeck?.(activeDeck);
  }
  function inside(outline, x, z) {
    let hit = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [ax,az] = outline[j], [bx,bz] = outline[i];
      if ((az > z) !== (bz > z) && x < ax + (z - az) * (bx - ax) / (bz - az)) hit = !hit;
    }
    return hit;
  }
  function hasIce(x, z) {
    if (activeDeck === oldDeck) {
      return (x / 36) ** 2 + (z / 28) ** 2 <= 1 && (x / 14) ** 2 + (z / 8) ** 2 >= 1;
    }
    return Math.abs(x) <= activeDeck.rx && Math.abs(z) <= activeDeck.rz &&
      inside(activeDeck.outer, x, z) && !inside(activeDeck.opening, x, z);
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
  function launchBanks(bridges = true, wide = true) {
    if (!bridges) return legacyBanks.map(({x,z}) => ({x,z,isSnowbank:true}));
    return layoutFor(bridges, wide).banks.map(({x,z,dx,dz,y = 0}) => ({x,z,dx,dz,y,isSnowbank:true}));
  }

  function clearOfLaunchLanes(x, z, radius, bridges = true, wide = true) {
    return layoutFor(bridges, wide).banks.every(bank => {
      if (bank.y === height) return true;
      const offsetX = x - bank.x, offsetZ = z - bank.z;
      // Reserve the run-up behind the painted arrows and the exit onto the deck.
      const along = Math.max(-12, Math.min(6, offsetX * bank.dx + offsetZ * bank.dz));
      return Math.hypot(offsetX - along * bank.dx, offsetZ - along * bank.dz) >= radius + 3.5;
    });
  }

  function iceTexture(layout) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const wash = ctx.createLinearGradient(100, 0, 412, 512);
    wash.addColorStop(0, layout === oldDeck ? "#9ac5c9" : "#8bcddd");
    wash.addColorStop(.52, layout === oldDeck ? "#84a9bd" : "#659bc1");
    wash.addColorStop(1, layout === oldDeck ? "#a8aec9" : "#9faed5");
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
    for (const [outline, scale] of [[layout.outer,.979], [layout.opening,1.042]]) {
      ctx.beginPath();
      for (let i = 0; i < outline.length; i++) {
        const x = 256 * (1 + outline[i][0] * scale / layout.rx);
        const y = 256 * (1 + outline[i][1] * scale / layout.rz);
        if (!i) ctx.moveTo(x,y);
        else ctx.lineTo(x,y);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.setLineDash([18, 13]);
    ctx.strokeStyle = "rgba(239,252,249,.44)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(256, 256, 256 * layout.lapX / layout.rx, 256 * layout.lapZ / layout.rz, 0, 0, 2 * Math.PI);
    ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    return texture;
  }

  function buildDeck(layout) {
    const group = new THREE.Group();
    const surface = new THREE.MeshPhongMaterial({
      map: iceTexture(layout), shininess: 55, specular: 0x83b7c5,
      side: THREE.DoubleSide, transparent: true,
    });
    const edge = new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: .67, side: THREE.DoubleSide, transparent: true,
    });
    const rim = new THREE.LineBasicMaterial({color: 0xe8ffff, transparent: true});
    const top = [], uv = [], sides = [], colors = [], lines = [];
    const sideColors = [0x3c8197, 0x65a5b2, 0x46899c, 0x6a9cb6].map(c => new THREE.Color(c));
    const path = outline => outline.map(([x,z]) => new THREE.Vector2(x,z));
    const faces = THREE.ShapeUtils.triangulateShape(path(layout.outer), [path(layout.opening)])
      .flatMap(([a,b,c]) => [a,c,b]);
    for (const outline of [layout.outer, layout.opening]) {
      const inner = outline === layout.opening;
      for (let i = 0; i < outline.length; i++) {
        const [ax,az] = outline[i], [bx,bz] = outline[(i + 1) % outline.length];
        top.push(ax, height, az);
        uv.push(.5 + ax / (layout.rx * 2), .5 - az / (layout.rz * 2));
        const inset = inner ? 1.015 : .989;
        const bottom = height - .48;
        sides.push(ax,height,az, bx,height,bz, ax*inset,bottom,az*inset,
          bx,height,bz, bx*inset,bottom,bz*inset, ax*inset,bottom,az*inset);
        for (let v = 0; v < 6; v++) {
          const color = sideColors[(i + (inner ? 1 : 0) + (v < 3 ? 1 : 0)) % sideColors.length];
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
    for (const {x, z, dx, dz, y = 0} of layout.banks) {
      const paintY = y + .045;
      for (const back of [5.3, 7.4]) {
        const px = x - dx * back, pz = z - dz * back;
        for (const side of [-1, 1]) {
          paint.push(px + dx*.7,paintY,pz + dz*.7, px - dx*.4 + side*dz*1.3,paintY,pz - dz*.4 - side*dx*1.3,
            px - dx*.95 + side*dz*1.3,paintY,pz - dz*.95 - side*dx*1.3);
        }
      }
    }
    group.add(new THREE.Mesh(geometry(paint), new THREE.MeshBasicMaterial({color: 0xffdf9f, side: THREE.DoubleSide})));
    return {group, surface, edge, rim};
  }

  function build(scene) {
    const group = new THREE.Group();
    scene.add(group);
    const decks = new Map();
    let current;
    showDeck = layout => {
      if (!decks.has(layout)) {
        const deck = buildDeck(layout);
        decks.set(layout, deck);
        group.add(deck.group);
      }
      if (current) current.group.visible = false;
      current = decks.get(layout);
      current.group.visible = true;
    };
    showDeck(activeDeck);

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
      const {surface, edge, rim} = current;
      surface.opacity = edge.opacity = opacity;
      rim.opacity = .4 + .6 * opacity;
      surface.depthWrite = edge.depthWrite = opacity > .98;
    }
    return {group, setView};
  }
  return {build, height, useLayout, outerRadius, matchesWideLayout, hasIce, surfaceBelow, landingHeight, launchBanks, clearOfLaunchLanes};
})();
