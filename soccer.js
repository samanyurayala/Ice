/* global THREE */
window.SoccerGame = (() => {
  const GOAL_LINE = 64;
  const GOAL_HALF_WIDTH = 5.1;
  const GOAL_HEIGHT = 3.8;
  const POST_WIDTH = .42;
  const POST_RADIUS = POST_WIDTH / 2;
  const BALL_RADIUS = 0.78;
  const PLAYER_RADIUS = 1.05;
  const RINK_LIMIT = 70;
  const MOUND_OFFSET = 6.5;
  const MOUND_RADIUS_X = 5.1;
  const MOUND_RADIUS_Z = 2.6;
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
        netPoints.push(x, 0, z, x, GOAL_HEIGHT, z, x, 0, backZ, x, GOAL_HEIGHT, backZ);
      }
      for (const y of [0, GOAL_HEIGHT / 2, GOAL_HEIGHT]) {
        netPoints.push(-GOAL_HALF_WIDTH, y, z, GOAL_HALF_WIDTH, y, z,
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
      mound.position.set(0, 0, direction * (GOAL_LINE - MOUND_OFFSET));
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
    scene.add(group);

    let x = 0, y = BALL_RADIUS, z = 0, vx = 0, vy = 0, vz = 0, lastTouchId = null;
    function placeBall() {
      ball.position.set(x, y, z);
    }
    function reset() {
      x = z = vx = vy = vz = 0;
      y = BALL_RADIUS;
      lastTouchId = null;
      placeBall();
    }
    function kick(position, heading, playerId) {
      if (Math.hypot(position.x - x, position.z - z) > 4.2) return false;
      vx += Math.sin(heading) * 17;
      vz += Math.cos(heading) * 17;
      const speed = Math.hypot(vx, vz);
      if (speed > 24) {
        vx *= 24 / speed;
        vz *= 24 / speed;
      }
      lastTouchId = playerId;
      return true;
    }
    function transferPlayerMomentum(position, velocity, playerId, maxDistance) {
      const dx = x - position.x, dz = z - position.z;
      const distance = Math.hypot(dx, dz);
      if (distance > maxDistance) return false;
      const nx = distance > 1e-6 ? dx / distance : -velocity.x / (Math.hypot(velocity.x, velocity.z) || 1);
      const nz = distance > 1e-6 ? dz / distance : -velocity.z / (Math.hypot(velocity.x, velocity.z) || 1);
      const approach = (velocity.x - vx) * nx + (velocity.z - vz) * nz;
      if (approach <= .35) return false;
      const tangentSpeed = velocity.x * -nz + velocity.z * nx;
      vx += nx * approach * 1.35 - nz * tangentSpeed * .12;
      vz += nz * approach * 1.35 + nx * tangentSpeed * .12;
      const speed = Math.hypot(vx, vz);
      if (speed > 27) {
        vx *= 27 / speed;
        vz *= 27 / speed;
      }
      lastTouchId = playerId;
      return true;
    }
    function collidePlayer(position, velocity, playerId, authoritative, previousX, previousZ) {
      if (y > 2.8) return null;
      const startX = Number.isFinite(previousX) ? previousX : position.x;
      const startZ = Number.isFinite(previousZ) ? previousZ : position.z;
      const moveX = position.x - startX, moveZ = position.z - startZ;
      const moveLengthSq = moveX * moveX + moveZ * moveZ;
      const t = moveLengthSq
        ? Math.max(0, Math.min(1, ((x - startX) * moveX + (z - startZ) * moveZ) / moveLengthSq))
        : 1;
      const contactX = startX + moveX * t, contactZ = startZ + moveZ * t;
      const dx = contactX - x, dz = contactZ - z;
      const distance = Math.hypot(dx, dz);
      const contactDistance = BALL_RADIUS + PLAYER_RADIUS;
      if (distance >= contactDistance) return null;

      const nx = distance > 1e-6 ? dx / distance : -velocity.x / (Math.hypot(velocity.x, velocity.z) || 1);
      const nz = distance > 1e-6 ? dz / distance : -velocity.z / (Math.hypot(velocity.x, velocity.z) || 1);
      position.x = x + nx * contactDistance;
      position.z = z + nz * contactDistance;

      const towardBallX = -nx, towardBallZ = -nz;
      const approach = (velocity.x - vx) * towardBallX + (velocity.z - vz) * towardBallZ;
      let hit = false;
      const impactVx = velocity.x, impactVz = velocity.z;
      if (approach > .35) {
        if (authoritative) {
          hit = transferPlayerMomentum(
            {x:contactX, z:contactZ}, velocity, playerId, contactDistance + .1,
          );
        } else hit = true;
        velocity.x -= towardBallX * approach * 1.2;
        velocity.z -= towardBallZ * approach * 1.2;
      }
      return hit ? {x:contactX, z:contactZ, vx:impactVx, vz:impactVz, playerId} : null;
    }
    function hitByPlayer(position, velocity, playerId) {
      if (y > 2.8) return false;
      return transferPlayerMomentum(position, velocity, playerId, 4.6);
    }
    function bounceOffPlayers(players) {
      if (y > 2.8) return;
      for (const player of players) {
        const dx = x - player.x, dz = z - player.z;
        const distance = Math.hypot(dx, dz);
        const reach = BALL_RADIUS + PLAYER_RADIUS;
        if (distance >= reach) continue;
        const nx = distance > 1e-6 ? dx / distance :
          -(player.vx || 0) / (Math.hypot(player.vx || 0, player.vz || 0) || 1);
        const nz = distance > 1e-6 ? dz / distance :
          -(player.vz || 0) / (Math.hypot(player.vx || 0, player.vz || 0) || 1);
        x = player.x + nx * reach;
        z = player.z + nz * reach;
        const closing = (player.vx - vx) * nx + (player.vz - vz) * nz;
        if (closing > .35) {
          vx += nx * closing * 1.35;
          vz += nz * closing * 1.35;
          const speed = Math.hypot(vx, vz);
          if (speed > 27) {
            vx *= 27 / speed;
            vz *= 27 / speed;
          }
          lastTouchId = player.id;
        }
      }
    }
    function bounceOffMounds() {
      for (const direction of [-1, 1]) {
        const centerZ = direction * (GOAL_LINE - MOUND_OFFSET);
        const nx = x / MOUND_RADIUS_X;
        const nz = (z - centerZ) / MOUND_RADIUS_Z;
        const distanceSq = nx * nx + nz * nz;
        if (distanceSq >= 1) continue;
        const surface = MOUND_HEIGHT * Math.sqrt(1 - distanceSq);
        if (y - BALL_RADIUS > surface || vy > .5) continue;
        y = surface + BALL_RADIUS;
        vy = Math.min(11.2, 8.2 + Math.hypot(vx, vz) * .09);
        vx *= .88;
        vz = vz * .88 + direction * 1.1;
      }
    }
    function update(dt, players = []) {
      const steps = Math.max(1, Math.ceil(dt / .025));
      const step = dt / steps;
      for (let i = 0; i < steps; i++) {
        const previousZ = z;
        x += vx * step;
        z += vz * step;
        y += vy * step;
        vy -= GRAVITY * step;
        const friction = Math.pow(.9998, step * 60);
        vx *= friction;
        vz *= friction;
        bounceOffPlayers(players);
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
      return {x, y, z, vx, vy, vz, lastTouchId};
    }
    function applyState(data) {
      if (![data.x, data.z, data.vx, data.vz].every(Number.isFinite)) return;
      x = data.x;
      y = Number.isFinite(data.y) ? Math.max(BALL_RADIUS, data.y) : BALL_RADIUS;
      z = data.z;
      vx = data.vx;
      vy = Number.isFinite(data.vy) ? data.vy : 0;
      vz = data.vz;
      lastTouchId = typeof data.lastTouchId === "string" ? data.lastTouchId : null;
      placeBall();
    }
    function show(visible) {
      group.visible = visible;
    }
    return {reset, kick, collidePlayer, hitByPlayer, update, state, applyState, show};
  }

  return {create};
})();
