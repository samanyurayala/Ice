/* global THREE */
function createRaceCourse(scene) {
  const radius = 35, straight = 20, width = 20;
  const inner = radius - width / 2, outer = radius + width / 2;
  const arc = Math.PI * radius, length = 4 * straight + 2 * arc;
  const totalLaps = 3;
  let circuit;

  // Station zero is the finish stripe. All eight start slots have the same station.
  function station(x, z) {
    if (z < -straight) return straight + radius * Math.atan2(-z - straight, x);
    if (z > straight) return 3 * straight + arc + radius * Math.atan2(z - straight, -x);
    if (x < 0) return 2 * straight + arc + z;
    return z <= 0 ? -z : length - z;
  }

  function section(s, r = radius) {
    s = ((s % length) + length) % length;
    if (s < straight) return { x:r, z:-s, dx:0, dz:-1 };
    s -= straight;
    if (s < arc) {
      const a = s / radius;
      return { x:r*Math.cos(a), z:-straight-r*Math.sin(a), dx:-Math.sin(a), dz:-Math.cos(a) };
    }
    s -= arc;
    if (s < 2*straight) return { x:-r, z:s-straight, dx:0, dz:1 };
    s -= 2*straight;
    if (s < arc) {
      const a = s / radius;
      return { x:-r*Math.cos(a), z:straight+r*Math.sin(a), dx:Math.sin(a), dz:Math.cos(a) };
    }
    return { x:r, z:straight-(s-arc), dx:0, dz:-1 };
  }

  function spawn(index) {
    return { x:inner + width * ((index % 8 + .5) / 8), z:0, heading:Math.PI };
  }

  function constrain(pos, vel) {
    const centerZ = Math.max(-straight, Math.min(straight, pos.z));
    const dx = pos.x, dz = pos.z - centerZ, distance = Math.hypot(dx, dz);
    const bound = Math.max(inner + .65, Math.min(outer - .65, distance));
    if (distance === bound) return;
    const nx = distance ? dx/distance : 1, nz = distance ? dz/distance : 0;
    pos.x = nx*bound;
    pos.z = centerZ + nz*bound;
    const v = vel.x*nx + vel.z*nz;
    if ((distance-bound)*v > 0) {
      vel.x -= 1.28*v*nx;
      vel.z -= 1.28*v*nz;
    }
  }

  function createRunner() {
    return { distance:0, laps:0, progress:0, finished:false };
  }

  function advance(runner, beforeX, beforeZ, pos) {
    if (runner.finished) return;
    // The game caps each local step at 2.4 units. A reposition must not earn distance.
    if (Math.hypot(pos.x-beforeX, pos.z-beforeZ) > 8) return;
    let delta = station(pos.x,pos.z) - station(beforeX,beforeZ);
    if (delta > length/2) delta -= length;
    if (delta < -length/2) delta += length;
    runner.distance += delta;
    const completed = Math.max(0, (runner.distance + 1e-8)/length);
    runner.finished = completed >= totalLaps;
    runner.laps = Math.min(totalLaps, Math.floor(completed));
    runner.progress = runner.finished ? 0 : completed-runner.laps;
  }

  function paintTrack() {
    const size = 1536, span = 138;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const c = canvas.getContext('2d');
    c.translate(size/2,size/2);
    c.scale(size/span,size/span);
    function oval(r) {
      c.beginPath();
      c.moveTo(r,straight);
      c.lineTo(r,-straight);
      c.arc(0,-straight,r,0,-Math.PI,true);
      c.lineTo(-r,straight);
      c.arc(0,straight,r,Math.PI,0,true);
      c.closePath();
    }
    function stripe(r,color,thickness) {
      oval(r);c.strokeStyle=color;c.lineWidth=thickness;c.stroke();
    }
    // Translucent board paint leaves the scored ice and live blade marks visible.
    oval(inner);c.fillStyle='rgba(55,97,127,.27)';c.fill();
    stripe(radius,'rgba(231,255,251,.21)',width);
    for (const r of [inner,outer]) {
      stripe(r,'#345b73',.48);
      stripe(r+(r===inner?.50:-.50),'#e0fff3',.23);
    }
    c.setLineDash([.56,1.28]);
    for (const r of [inner+5, inner+10, inner+15]) stripe(r,'rgba(255,255,255,.62)',.12);
    c.setLineDash([]);
    for (let i=0;i<18;i++) {
      const p = section(length*(i+.5)/18, inner+1.8);
      c.save();c.translate(p.x,p.z);c.rotate(Math.atan2(p.dz,p.dx));
      c.beginPath();c.moveTo(1.17,0);c.lineTo(-.12,-.84);c.lineTo(-.75,-.84);
      c.lineTo(.47,0);c.lineTo(-.75,.84);c.lineTo(-.12,.84);c.closePath();
      c.fillStyle='#456b82';c.fill();c.restore();
    }
    const tile = width/32;
    for (let row=0;row<3;row++) for (let i=0;i<32;i++) {
      c.fillStyle=(row+i)%2 ? '#f7faec' : '#253e52';
      c.fillRect(inner+i*tile,(row-1.5)*tile,tile+.005,tile+.005);
    }
    c.textAlign='center';c.textBaseline='middle';
    c.fillStyle='rgba(29,72,88,.55)';
    c.font='italic 800 5px "Barlow Condensed",sans-serif';
    c.fillText('AURORA BASIN',0,1,31);
    c.font='700 1.8px "Barlow Condensed",sans-serif';
    c.fillText('SPEED SKATING',0,5);
    c.lineWidth=.55;c.lineJoin='round';c.strokeStyle='rgba(29,72,88,.55)';
    c.beginPath();c.moveTo(-6,-3);c.lineTo(-2,-9);c.lineTo(.25,-5.5);
    c.lineTo(2.4,-11);c.lineTo(7,-3);c.closePath();c.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 4;
    const material = new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false});
    const ice = new THREE.Mesh(new THREE.PlaneGeometry(span,span), material);
    ice.rotation.x = -Math.PI/2;ice.position.y = .018;ice.renderOrder = -2;
    return ice;
  }

  function build() {
    const group = new THREE.Group();
    group.add(paintTrack());
    const markerCount=96, marker=new THREE.Object3D();
    const bumpers=new THREE.InstancedMesh(
      new THREE.CylinderGeometry(.35,.57,.38,10),
      new THREE.MeshStandardMaterial({roughness:.75}),markerCount
    );
    const color=new THREE.Color();
    for (let i=0;i<markerCount;i++) {
      const inside = i%2 === 0;
      const p = section((Math.floor(i/2)+.5)*length/(markerCount/2), inside?inner-.3:outer+.3);
      marker.position.set(p.x,.19,p.z);marker.updateMatrix();
      bumpers.setMatrixAt(i,marker.matrix);
      bumpers.setColorAt(i,color.set(inside ? 0xd3624c : 0x486e8d));
    }
    group.add(bumpers);
    const poleMat = new THREE.MeshStandardMaterial({color:0x31495a,roughness:.6});
    const pennant = document.createElement('canvas');
    pennant.width=256;pennant.height=64;
    const c=pennant.getContext('2d');
    c.fillStyle='#1e4052';c.fillRect(0,0,256,64);
    for (let row=0;row<4;row++) for (let i=0;i<3;i++) {
      c.fillStyle=(i+row)%2?'#f4f4db':'#324f5a';c.fillRect(i*16,row*16,16,16);
    }
    c.fillStyle='#b5ffe9';c.font='italic 800 48px "Barlow Condensed",sans-serif';
    c.textAlign='center';c.textBaseline='middle';c.fillText('FINISH',151,33,177);
    const flagMaterial=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(pennant)});
    for (const side of [-1,1]) {
      const x = side===1 ? outer+.8 : inner-.8;
      const pole=new THREE.Mesh(new THREE.CylinderGeometry(.085,.12,4.75,8),poleMat);
      pole.position.set(x,2.375,0);group.add(pole);
      const flagX=x+side*1.65;
      for(const face of [0,Math.PI]){
        const flag=new THREE.Mesh(new THREE.PlaneGeometry(3.32,.86),flagMaterial);
        flag.position.set(flagX,4.23,face===0?.023:-.023);
        flag.rotation.y=face;group.add(flag);
      }
    }
    scene.add(group);
    return group;
  }

  return {spawn,constrain,createRunner,advance,totalLaps,show(visible) {
    if (visible && !circuit) circuit=build();
    if (circuit) circuit.visible=visible;
  }};
}
