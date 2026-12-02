/* global buildRaceArt */
function createRaceCourse(scene) {
  const halfWidth = 6.8;
  // Each row gives the two control points and endpoint of a cubic, in rink coordinates.
  const grid = [44, 0];
  const curves = [
    [44,-8,    44,-16,    44,-24],  // North straight
    [44,-37,   36,-47,    23,-47],
    [8,-47,   -13,-41,   -28,-41],
    [-36.28,-41, -43,-34.28, -43,-26],  // 15-unit-radius hairpin
    [-43,-17.72, -36.28,-11, -28,-11],
    [-19,-11, -17,-14,    -9,-14],
    [-.72,-14,  6,-7.28,    6,1],
    [6,9.28,   -2,15,     -11,18],
    [-20,21,  -30,22,     -30,32],
    [-30,43,  -16,51,      -3,51],
    [8,51,     14,41,      24,39],
    [34,37,    44,34,      44,22],
    [44,15,    44,7,       44,0],
  ];

  const samples = [{x:grid[0], z:grid[1], dx:0, dz:-1, s:0}];
  const curveStarts = [];
  for (const [x1,z1,x2,z2,x3,z3] of curves) {
    const start = samples[samples.length - 1];
    curveStarts.push(start.s);
    for (let i = 1; i <= 32; i++) {
      const t = i/32, u = 1-t;
      const x = u*u*u*start.x + 3*t*u*u*x1 + 3*t*t*u*x2 + t*t*t*x3;
      const z = u*u*u*start.z + 3*t*u*u*z1 + 3*t*t*u*z2 + t*t*t*z3;
      const tx = u*u*(x1-start.x) + 2*t*u*(x2-x1) + t*t*(x3-x2);
      const tz = u*u*(z1-start.z) + 2*t*u*(z2-z1) + t*t*(z3-z2);
      const norm = Math.hypot(tx,tz);
      const prev = samples[samples.length-1];
      const segX = x-prev.x, segZ = z-prev.z, len = Math.hypot(segX, segZ);
      Object.assign(prev, {segX, segZ, len, invLenSq:1/(len*len)});
      samples.push({x,z,dx:tx/norm,dz:tz/norm,s:prev.s+len});
    }
  }
  const length = samples[samples.length-1].s;

  function section(distance, offset=0) {
    const s = ((distance % length) + length) % length;
    let lo=0, hi=samples.length-1;
    while (lo+1<hi) {
      const mid=(lo+hi)>>>1;
      if (samples[mid].s<=s) lo=mid;
      else hi=mid;
    }
    const a=samples[lo], b=samples[hi], t=(s-a.s)/a.len;
    const tx=a.dx+(b.dx-a.dx)*t, tz=a.dz+(b.dz-a.dz)*t, n=Math.hypot(tx,tz);
    const dx=tx/n, dz=tz/n;
    return {x:a.x+a.segX*t-offset*dz, z:a.z+a.segZ*t+offset*dx, dx,dz};
  }

  function nearest(x,z) {
    let bestSq=Infinity, best=0, along=0;
    for (let i=0; i<samples.length-1; i++) {
      const a=samples[i], ox=x-a.x, oz=z-a.z;
      const t=Math.max(0,Math.min(1,(ox*a.segX+oz*a.segZ)*a.invLenSq));
      const ex=ox-t*a.segX, ez=oz-t*a.segZ, sq=ex*ex+ez*ez;
      if (sq<bestSq) {bestSq=sq;best=i;along=t;}
    }
    const a=samples[best], s=a.s+along*a.len;
    return {x:a.x+a.segX*along,z:a.z+a.segZ*along,s:s>=length?0:s,distSq:bestSq};
  }

  const route = {
    length, width:2*halfWidth, halfWidth, section,
    sectors:[
      {name:'North Straight',start:0}, {name:'North Sweep',start:curveStarts[1]},
      {name:'Quarry Hairpin',start:curveStarts[3]}, {name:'Needle Esses',start:curveStarts[5]},
      {name:'Lodge Bend',start:curveStarts[9]}, {name:'Home Straight',start:curveStarts[12]},
    ],
  };
  function generateObstacles() {
    const obstacleTypes = [
      ...Array(15).fill(false),
      ...Array(10).fill(true),
    ];
    for (let i = obstacleTypes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [obstacleTypes[i], obstacleTypes[j]] = [obstacleTypes[j], obstacleTypes[i]];
    }
    const sectorCount = 35;
    const shuffledSectors = Array.from({length:sectorCount}, (_, i) => i);
    for (let i = shuffledSectors.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledSectors[i], shuffledSectors[j]] = [shuffledSectors[j], shuffledSectors[i]];
    }
    const edgeSectors = new Set(shuffledSectors.slice(0, 10));

    let edgeIndex = 0;
    let laneIndex = 0;
    const obstacles = [];
    for (let sector = 0; sector < sectorCount; sector++) {
      const jitter = .35 + Math.random() * .30;
      const distance = (sector + jitter) * length / sectorCount;
      let offset;
      let isSnowbank;
      if (edgeSectors.has(sector)) {
        const side = edgeIndex % 2 ? 1 : -1;
        offset = side * (5.4 + Math.random() * .55);
        isSnowbank = false;
        edgeIndex++;
      } else {
        offset = Math.random() * 4.6 - 2.3;
        isSnowbank = obstacleTypes[laneIndex++];
      }
      const {x, z} = section(distance, offset);
      obstacles.push({x, z, isSnowbank, rot:Math.random() * Math.PI});
    }
    return obstacles;
  }

  function spawn(index) {
    const offset=halfWidth*(2*((index%8)+.5)/8-1);
    const p=section(0,offset);
    return {x:p.x,z:p.z,heading:Math.atan2(p.dx,p.dz)};
  }

  function constrain(pos,vel) {
    const near=nearest(pos.x,pos.z), bound=halfWidth-.6;
    if (near.distSq<=bound*bound) return;
    const dist=Math.sqrt(near.distSq), nx=(pos.x-near.x)/dist,nz=(pos.z-near.z)/dist;
    pos.x=near.x+nx*bound;
    pos.z=near.z+nz*bound;
    const out=vel.x*nx+vel.z*nz;
    if (out>0) {vel.x-=1.28*out*nx;vel.z-=1.28*out*nz;}
  }

  function createRunner() {
    return {laps:0, progress:0, finished:false, distance:0, valid:true};
  }

  function advance(runner, beforeX,beforeZ,pos) {
    if (runner.finished) return;
    const a=nearest(beforeX,beforeZ), b=nearest(pos.x,pos.z);
    // A discontinuity or an off-course sample invalidates this lap until the next start-line pass.
    if (Math.hypot(pos.x-beforeX,pos.z-beforeZ)>8 || Math.max(a.distSq,b.distSq)>(halfWidth+.1)**2) {
      runner.valid=false; runner.progress=0; return;
    }
    let delta=b.s-a.s;
    const crossesLine=delta < -length/2;
    if (crossesLine) delta+=length;
    else if (delta>length/2) delta-=length;
    if (!runner.valid && !crossesLine) return;
    runner.distance+=delta;
    if (crossesLine && (runner.distance>=length-1e-6 || !runner.valid)) {
      if (runner.valid) runner.laps++;
      runner.valid=true;
      runner.distance=b.s;
    }
    runner.finished=runner.laps>=course.totalLaps;
    runner.progress=runner.finished?0:Math.max(0,Math.min(1,runner.distance/length));
  }

  let art;
  function show(visible) {
    if (visible && !art) art=buildRaceArt(scene,route);
    if (art) art.visible=visible;
  }
  const course = {route, generateObstacles, spawn, constrain, createRunner, advance, totalLaps:3, show};
  return course;
}
