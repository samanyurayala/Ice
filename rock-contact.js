/* global THREE */
const RockContact = (() => {
  const partBounds = new THREE.Box3();
  const center = new THREE.Vector3();
  const halfSize = new THREE.Vector3();
  // Clipping a triangle against a dodecahedron's 12 faces can add at most 12 vertices.
  const makeBuffer = () => Array.from({length: 15}, () => new THREE.Vector3());
  const bufferA = makeBuffer();
  const bufferB = makeBuffer();

  function readVertex(mesh, i, target) {
    const geometry = mesh.geometry;
    const index = geometry.index ? geometry.index.getX(i) : i;
    return target.fromBufferAttribute(geometry.attributes.position, index).applyMatrix4(mesh.matrixWorld);
  }

  function fromMesh(mesh) {
    mesh.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    const planes = [];
    const [a, b, c] = bufferA;
    const count = mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count;
    for (let i = 0; i < count; i += 3) {
      readVertex(mesh, i, a);
      readVertex(mesh, i + 1, b);
      readVertex(mesh, i + 2, c);
      bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      const plane = new THREE.Plane().setFromCoplanarPoints(a, b, c);
      if (!planes.some(face => face.normal.dot(plane.normal) > 1 - 1e-8)) planes.push(plane);
    }
    return {bounds, planes};
  }

  // A visible triangle touches the rock if any of it survives clipping to the solid.
  function triangleTouchesRock(planes) {
    let input = bufferA, output = bufferB, count = 3;
    for (const plane of planes) {
      let written = 0;
      let previous = input[count - 1];
      let previousDistance = plane.distanceToPoint(previous);
      for (let i = 0; i < count; i++) {
        const current = input[i];
        const distance = plane.distanceToPoint(current);
        if ((previousDistance < 0 && distance > 0) || (previousDistance > 0 && distance < 0)) {
          output[written++].lerpVectors(previous, current, previousDistance / (previousDistance - distance));
        }
        if (distance <= 0) output[written++].copy(current);
        previous = current;
        previousDistance = distance;
      }
      if (written === 0) return false;
      const swap = input;
      input = output;
      output = swap;
      count = written;
    }
    return true;
  }

  function partTouchesRock(rock, mesh) {
    const geometry = mesh.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    partBounds.copy(geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    if (!rock.bounds.intersectsBox(partBounds)) return false;
    partBounds.getCenter(center);
    partBounds.getSize(halfSize).multiplyScalar(0.5);
    for (const plane of rock.planes) {
      const n = plane.normal;
      const reach = Math.abs(n.x) * halfSize.x + Math.abs(n.y) * halfSize.y + Math.abs(n.z) * halfSize.z;
      if (plane.distanceToPoint(center) > reach) return false;
    }
    const count = geometry.index?.count ?? geometry.attributes.position.count;
    for (let i = 0; i < count; i += 3) {
      readVertex(mesh, i, bufferA[0]);
      readVertex(mesh, i + 1, bufferA[1]);
      readVertex(mesh, i + 2, bufferA[2]);
      if (triangleTouchesRock(rock.planes)) return true;
    }
    return false;
  }

  function touchesSkater(rock, group) {
    group.updateMatrixWorld(true);
    let hit = false;
    group.traverseVisible(part => {
      if (!hit && part.isMesh) hit = partTouchesRock(rock, part);
    });
    return hit;
  }

  function pushClearance(group, direction) {
    partBounds.setFromObject(group);
    const backX = direction.x >= 0 ? partBounds.min.x : partBounds.max.x;
    const backZ = direction.z >= 0 ? partBounds.min.z : partBounds.max.z;
    const reach = (group.position.x - backX) * direction.x + (group.position.z - backZ) * direction.z;
    return Math.max(0.85, reach + 0.1);
  }

  return {fromMesh, touchesSkater, pushClearance};
})();
