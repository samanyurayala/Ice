/* global THREE */
window.SoccerGame = (() => {
  const GOAL_LINE = 64;
  const GOAL_HALF_WIDTH = 7;
  const GOAL_HEIGHT = 3.8;
  const POST_WIDTH = .42;
  const POST_RADIUS = POST_WIDTH / 2;
  const BALL_RADIUS = 0.78;
  const DRIBBLE_REACH = 2.9;
  const CARRY_DISTANCE = 2.15;
  const RINK_LIMIT = 70;
  const MOUND_OFFSET = 6.5;
  const MOUND_RADIUS_X = 5.1;
  const MOUND_RADIUS_Z = 2.6;
  const MOUND_WING = 11;
  const MOUND_HEIGHT = 1.6;
  const GRAVITY = 24;

  function makeBallTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#f7f7ef";
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = "#17232a";
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 8; col++) {
        if ((row + col) % 2) continue;
        const x = col * 32 + (row % 2) * 16;
        const y = row * 52 + 6;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const angle = Math.PI / 3 * i - Math.PI / 6;
          const px = x + 12 * Math.cos(angle);
          const py = y + 12 * Math.sin(angle);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    return new THREE.CanvasTexture(canvas);
  }

  function create(scene, onGoal) {
    const group = new THREE.Group();
    const netMaterial = new THREE.LineBasicMaterial({color:0xa8c1c4, transparent:true, opacity:.58});
    const postGeometry = new THREE.BoxGeometry(POST_WIDTH, GOAL_HEIGHT, POST_WIDTH);
    const crossbarGeometry = new THREE.BoxGeometry(GOAL_HALF_WIDTH * 2 + POST_WIDTH, POST_WIDTH, POST_WIDTH);

    function addGoal(z, direction, color) {
      const goal = new THREE.Group();
      const postMat = new THREE.MeshStandardMaterial({color, roughness:.45});
      for (const x of [-GOAL_HALF_WIDTH, GOAL_HALF_WIDTH]) {
        const post = new THREE.Mesh(postGeometry, postMat);
        post.position.set(x, GOAL_HEIGHT / 2, z);
        goal.add(post);
      }
      const bar = new THREE.Mesh(crossbarGeometry, postMat);
      bar.position.set(0, GOAL_HEIGHT, z);
      goal.add(bar);

      const netPoints = [];
      const backZ = z + direction * 3.2;
      for (const x of [-GOAL_HALF_WIDTH, -GOAL_HALF_WIDTH / 2, 0, GOAL_HALF_WIDTH / 2, GOAL_HALF_WIDTH]) {
        netPoints.push(x, GOAL_HEIGHT, z, x, GOAL_HEIGHT, backZ, x, 0, backZ, x, GOAL_HEIGHT, backZ);
      }
      for (const y of [0, GOAL_HEIGHT / 2, GOAL_HEIGHT]) {
        netPoints.push(-GOAL_HALF_WIDTH, y, z, -GOAL_HALF_WIDTH, y, backZ,
          GOAL_HALF_WIDTH, y, z, GOAL_HALF_WIDTH, y, backZ,
          -GOAL_HALF_WIDTH, y, backZ, GOAL_HALF_WIDTH, y, backZ);
      }
      const netGeometry = new THREE.BufferGeometry();
      netGeometry.setAttribute("position", new THREE.Float32BufferAttribute(netPoints, 3));
      goal.add(new THREE.LineSegments(netGeometry, netMaterial));
      group.add(goal);
    }

    addGoal(-GOAL_LINE, -1, 0xffcf84);
    addGoal(GOAL_LINE, 1, 0xb5f9e1);

    const moundGeometry = new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const moundMaterial = new THREE.MeshStandardMaterial({color:0xe8f5f2, roughness:.88});
    for (const direction of [-1, 1]) {
      const mound = new THREE.Mesh(moundGeometry, moundMaterial);
      mound.scale.set(MOUND_RADIUS_X, MOUND_HEIGHT, MOUND_RADIUS_Z);
      mound.position.set(direction * MOUND_WING, 0, direction * (GOAL_LINE - MOUND_OFFSET));
      mound.receiveShadow = true;
      group.add(mound);
    }

    const lineMaterial = new THREE.LineBasicMaterial({color:0xffffff, transparent:true, opacity:.55});
    const markGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-RINK_LIMIT, .035, 0),
      new THREE.Vector3(RINK_LIMIT, .035, 0),
      new THREE.Vector3(-GOAL_HALF_WIDTH, .035, -GOAL_LINE),
      new THREE.Vector3(GOAL_HALF_WIDTH, .035, -GOAL_LINE),
      new THREE.Vector3(-GOAL_HALF_WIDTH, .035, GOAL_LINE),
      new THREE.Vector3(GOAL_HALF_WIDTH, .035, GOAL_LINE),
    ]);
    group.add(new THREE.LineSegments(markGeometry, lineMaterial));

    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 20, 16),
      new THREE.MeshStandardMaterial({map:makeBallTexture(), roughness:.62}),
    );
    ball.castShadow = true;
    ball.position.y = BALL_RADIUS;
    group.add(ball);
    const aimGuide = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 5),
        new THREE.Vector3(-.55, 0, 4.25), new THREE.Vector3(0, 0, 5),
        new THREE.Vector3(.55, 0, 4.25), new THREE.Vector3(0, 0, 5),
      ]),
      new THREE.LineBasicMaterial({color:0x163d50}),
    );
    aimGuide.visible = false;
    group.add(aimGuide);
    scene.add(group);

    let x = 0, y = BALL_RADIUS, z = 0, vx = 0, vy = 0, vz = 0;
    let lastTouchId = null, carrierId = null, pickupDelay = 0, snapshotAge = 0;
    function placeBall() {
      ball.position.set(x, y, z);
    }
    function reset() {
      x = z = vx = vy = vz = 0;
      y = BALL_RADIUS;
      carrierId = lastTouchId = null;
      pickupDelay = snapshotAge = 0;
      aimGuide.visible = false;
      placeBall();
    }
    function kick(position, heading, playerId, attackingEnd = 0) {
      if (!Number.isFinite(heading) || y > 2.3 || (carrierId !== null && carrierId !== playerId)) return false;
      if (carrierId !== playerId && ((lastTouchId === playerId && pickupDelay > 0) ||
          Math.hypot(position.x - x, position.z - z) > DRIBBLE_REACH + 0.65)) return false;

      let aim = heading;
      const end = attackingEnd || (Math.cos(heading) > 0 ? 1 : -1);
      const dz = end * GOAL_LINE - z;
      if (Math.abs(dz) < 34 && dz * Math.cos(heading) > 0) {
        const postMargin = GOAL_HALF_WIDTH - BALL_RADIUS - POST_WIDTH;
        const goalX = Math.max(-postMargin, Math.min(postMargin, x + dz * Math.tan(heading)));
        const target = Math.atan2(goalX - x, dz);
        const correction = Math.atan2(Math.sin(target - heading), Math.cos(target - heading));
        if (Math.abs(correction) < 0.20) aim += correction;
      }
      carrierId = null;
      lastTouchId = playerId;
      pickupDelay = 0.45;
      vx = Math.sin(aim) * 37;
      vz = Math.cos(aim) * 37;
      vy = 0;
      return true;
    }

    function findCarrier(players, step) {
      pickupDelay = Math.max(0, pickupDelay - step);
      let carrier = players.find(player => player.id === carrierId);
      if (!carrier) carrierId = null;
      if (y > BALL_RADIUS + 0.85 || (carrier && pickupDelay > 0)) return carrier;

      let closest = carrier ? 1.75 : DRIBBLE_REACH;
      let next = null;
      for (const player of players) {
        if (carrier && (player.id === carrierId || (carrier.team && player.team === carrier.team))) continue;
        if (pickupDelay > 0 && player.id === lastTouchId) continue;
        const distance = Math.hypot(player.x - x, player.z - z);
        if (distance < closest) {
          closest = distance;
          next = player;
        }
      }
      if (next) {
        carrier = next;
        carrierId = lastTouchId = next.id;
        pickupDelay = 0.4;
      }
      return carrier;
    }

    function carry(player, step) {
      const dx = player.x + Math.sin(player.heading) * CARRY_DISTANCE - x;
      const dz = player.z + Math.cos(player.heading) * CARRY_DISTANCE - z;
      const reach = 46 * step;
      const fraction = Math.min(1, reach / (Math.hypot(dx, dz) || 1));
      vx = dx * fraction / step;
      vz = dz * fraction / step;
      vy = 0;
      y = BALL_RADIUS;
    }
    function bounceOffMounds() {
      for (const direction of [-1, 1]) {
        const centerZ = direction * (GOAL_LINE - MOUND_OFFSET);
        const nx = (x - direction * MOUND_WING) / MOUND_RADIUS_X;
        const nz = (z - centerZ) / MOUND_RADIUS_Z;
        const distanceSq = nx * nx + nz * nz;
        if (distanceSq >= 1) continue;
        const surface = MOUND_HEIGHT * Math.sqrt(1 - distanceSq);
        if (y - BALL_RADIUS > surface || vy > .5) continue;
        y = surface + BALL_RADIUS;
        carrierId = null;
        vy = Math.min(11.2, 8.2 + Math.hypot(vx, vz) * .09);
        vx *= .88;
        vz = vz * .88 + direction * 1.1;
      }
    }
    function update(dt, players = []) {
      if (!(dt > 0)) return;
      const steps = Math.max(1, Math.ceil(dt / .025));
      const step = dt / steps;
      for (let i = 0; i < steps; i++) {
        const carrier = findCarrier(players, step);
        if (carrier) carry(carrier, step);
        const previousZ = z;
        x += vx * step;
        z += vz * step;
        y += vy * step;
        vy -= GRAVITY * step;
        if (!carrier) {
          const friction = Math.pow(y <= BALL_RADIUS + .05 ? .48 : .94, step);
          vx *= friction;
          vz *= friction;
        }
        bounceOffMounds();
        if (y < BALL_RADIUS) {
          y = BALL_RADIUS;
          vy = vy < -2 ? -vy * .38 : 0;
        }

        for (const goalZ of [-GOAL_LINE, GOAL_LINE]) {
          if (y > GOAL_HEIGHT + BALL_RADIUS) continue;
          for (const postX of [-GOAL_HALF_WIDTH, GOAL_HALF_WIDTH]) {
            const dx = x - postX, dz = z - goalZ;
            const distance = Math.hypot(dx, dz);
            const reach = BALL_RADIUS + POST_RADIUS;
            if (distance >= reach) continue;
            const nx = distance > 1e-6 ? dx / distance : (vx > 0 ? -1 : 1);
            const nz = distance > 1e-6 ? dz / distance : 0;
            x = postX + nx * reach;
            z = goalZ + nz * reach;
            const intoPost = vx * nx + vz * nz;
            if (intoPost < 0) {
              carrierId = null;
              pickupDelay = 0.25;
              vx -= 1.65 * intoPost * nx;
              vz -= 1.65 * intoPost * nz;
            }
          }
        }

        const lineCrossed = (previousZ < GOAL_LINE && z >= GOAL_LINE) ||
          (previousZ > -GOAL_LINE && z <= -GOAL_LINE);
        if (lineCrossed && Math.abs(x) < GOAL_HALF_WIDTH - BALL_RADIUS - POST_RADIUS) {
          if (y <= GOAL_HEIGHT - BALL_RADIUS) {
            if (lastTouchId !== null) onGoal(lastTouchId, Math.sign(z));
            reset();
            return;
          }
          if (y <= GOAL_HEIGHT + BALL_RADIUS) {
            z = Math.sign(z) * (GOAL_LINE - BALL_RADIUS - POST_RADIUS);
            vz = -vz * .55;
            vy = -Math.abs(vy) * .35;
          }
        }

        const distance = Math.hypot(x, z);
        if (distance > RINK_LIMIT) {
          const nx = x / distance, nz = z / distance;
          x = nx * RINK_LIMIT;
          z = nz * RINK_LIMIT;
          const outward = vx * nx + vz * nz;
          if (outward > 0) {
            vx -= 1.7 * outward * nx;
            vz -= 1.7 * outward * nz;
          }
        }
      }
      if (Math.hypot(vx, vz) < .12) vx = vz = 0;
      ball.rotation.x += vz * dt / BALL_RADIUS;
      ball.rotation.z -= vx * dt / BALL_RADIUS;
      placeBall();
    }
    function state() {
      return {x, y, z, vx, vy, vz, lastTouchId, carrierId};
    }
    function applyState(data) {
      if (!data || ![data.x, data.z, data.vx, data.vz].every(Number.isFinite)) return;
      x = data.x;
      y = Number.isFinite(data.y) ? Math.max(BALL_RADIUS, data.y) : BALL_RADIUS;
      z = data.z;
      vx = data.vx;
      vy = Number.isFinite(data.vy) ? data.vy : 0;
      vz = data.vz;
      lastTouchId = typeof data.lastTouchId === "string" ? data.lastTouchId : null;
      carrierId = typeof data.carrierId === "string" ? data.carrierId : null;
      snapshotAge = 0;
      if (Math.hypot(ball.position.x - x, ball.position.z - z) > 8) placeBall();
    }
    function drawGuest(dt, players) {
      snapshotAge = Math.min(snapshotAge + dt, .10);
      const carrier = players.find(player => player.id === carrierId);
      const targetX = carrier ? carrier.x + Math.sin(carrier.heading) * CARRY_DISTANCE : x + vx * snapshotAge;
      const targetZ = carrier ? carrier.z + Math.cos(carrier.heading) * CARRY_DISTANCE : z + vz * snapshotAge;
      const blend = 1 - Math.exp(-30 * dt);
      const oldX = ball.position.x, oldZ = ball.position.z;
      ball.position.x += (targetX - oldX) * blend;
      ball.position.z += (targetZ - oldZ) * blend;
      const targetY = Math.max(BALL_RADIUS, y + vy * snapshotAge - .5 * GRAVITY * snapshotAge ** 2);
      ball.position.y += (targetY - ball.position.y) * blend;
      ball.rotation.x += (ball.position.z - oldZ) / BALL_RADIUS;
      ball.rotation.z -= (ball.position.x - oldX) / BALL_RADIUS;
    }
    function showAim(id, heading) {
      aimGuide.visible = carrierId === id;
      if (aimGuide.visible) {
        aimGuide.position.set(ball.position.x, .07, ball.position.z);
        aimGuide.rotation.y = heading;
      }
    }
    function show(visible) {
      group.visible = visible;
    }
    return {reset, kick, update, state, applyState, drawGuest, showAim, show};
  }

  return {create};
})();
