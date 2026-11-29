/* global THREE */
function createLanternRun(scene) {
  const course = [
    {x:0, z:-20, angle:0}, {x:22,z:-35,angle:-1.1},
    {x:40,z:-10,angle:.35}, {x:23,z:17,angle:1.05},
  ];
  const wood = new THREE.MeshStandardMaterial({color:0x795e52, roughness:.8});
  const dim = new THREE.MeshStandardMaterial({color:0xc8a878, emissive:0x563d25});
  const active = new THREE.MeshBasicMaterial({color:0x86ffdf});
  const bar = new THREE.CylinderGeometry(.16,.2,4.5,8);
  const globe = new THREE.SphereGeometry(.48,12,8);
  const arch = new THREE.TorusGeometry(3.8,.11,7,32,Math.PI);
  const gates = course.map((gate,index)=>{
    const group = new THREE.Group();
    group.position.set(gate.x,0,gate.z);
    group.rotation.y=gate.angle;
    const top = new THREE.Mesh(arch,dim);
    top.position.y=4.2;group.add(top);
    const lights=[top];
    for(const side of [-1,1]){
      const post=new THREE.Mesh(bar,wood);
      post.position.set(side*3.8,2.22,0);group.add(post);
      const lamp=new THREE.Mesh(globe,dim);
      lamp.position.set(side*3.8,4.25,0);group.add(lamp);lights.push(lamp);
    }
    const cv=document.createElement("canvas");cv.width=cv.height=64;
    const c=cv.getContext("2d");
    c.fillStyle="#23434b";c.beginPath();c.arc(32,32,29,0,Math.PI*2);c.fill();
    c.strokeStyle="#c5ffe6";c.lineWidth=3;c.stroke();
    c.fillStyle="#e5fff2";c.font="bold 36px sans-serif";c.textAlign="center";c.textBaseline="middle";c.fillText(String(index+1),32,34);
    const sign=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),transparent:true}));
    sign.position.y=8.15;sign.scale.set(1.7,1.7,1);group.add(sign);
    scene.add(group);
    return {lights,sign};
  });
  let next=0;
  function highlight(){
    gates.forEach((gate,i)=>{
      gate.lights.forEach(mesh=>{mesh.material=i===next?active:dim;});
      gate.sign.material.opacity=i===next?1:.7;
    });
  }
  highlight();
  return {
    reset(){next=0;highlight();},
    clearOfGate(x,z){return course.every(g=>Math.hypot(x-g.x,z-g.z)>7.5);},
    cross(x0,z0,pos){
      const gate=course[next],sin=Math.sin(gate.angle),cos=Math.cos(gate.angle);
      const side=(x,z)=>(x-gate.x)*sin+(z-gate.z)*cos;
      const a=side(x0,z0),b=side(pos.x,pos.z);
      if(a*b>0||a===b||pos.y>6)return null;
      const t=a/(a-b),x=x0+(pos.x-x0)*t,z=z0+(pos.z-z0)*t;
      if(Math.abs((x-gate.x)*cos-(z-gate.z)*sin)>3.48)return null;
      next=(next+1)%course.length;highlight();
      return next===0?{points:400,label:"Lantern lap!"}:{points:75,label:"Gate "+next+" / "+course.length};
    }
  };
}
