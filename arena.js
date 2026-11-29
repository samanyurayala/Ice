/* global THREE */
const AuroraBasin = (() => {
  const TAU = Math.PI * 2;
  function random(seed) {
    return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  }

  function paintIce(ctx) {
    const rand = random(1208);
    const wash = ctx.createLinearGradient(80, 120, 960, 910);
    wash.addColorStop(0, "#5eacb9");
    wash.addColorStop(.32, "#80bbc8");
    wash.addColorStop(.66, "#82a7c9");
    wash.addColorStop(1, "#947fb2");
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 4000; i++) {
      const x = rand()*1024, y = rand()*1024;
      ctx.strokeStyle = i % 5 ? "rgba(239,255,254,.12)" : "rgba(39,95,127,.12)";
      ctx.lineWidth = .4 + rand()*.8;
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.quadraticCurveTo(x+18, y-1, x+6+rand()*60, y-2-rand()*10);
      ctx.stroke();
    }
    for(let i=0;i<38;i++){
      let x=rand()*1024, y=rand()*1024;
      ctx.strokeStyle="rgba(233,255,255,.28)";
      ctx.beginPath();ctx.moveTo(x,y);
      for(let j=0;j<5;j++){x+=8+rand()*25;y+=(rand()-.5)*32;ctx.lineTo(x,y);}
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(512,512);
    ctx.strokeStyle="rgba(231,255,252,.39)";ctx.lineWidth=2;
    for(let i=0;i<6;i++){
      ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-64);
      for(const y of [-22,-41]){ctx.moveTo(-13,y-12);ctx.lineTo(0,y);ctx.lineTo(13,y-12);}
      ctx.stroke();ctx.rotate(Math.PI/3);
    }
    ctx.restore();
  }

  function sky(scene) {
    const canvas = document.createElement("canvas");
    canvas.width=2048;canvas.height=768;
    const c=canvas.getContext("2d"), rand=random(903);
    const wash=c.createLinearGradient(0,40,0,505);
    wash.addColorStop(0,"#101c3c");wash.addColorStop(.48,"#203954");
    wash.addColorStop(.73,"#465573");wash.addColorStop(.84,"#84788f");
    wash.addColorStop(1,"#d2acac");
    c.fillStyle=wash;c.fillRect(0,0,2048,768);
    for(let i=0;i<2400;i++){
      const x=rand()*2048,y=rand()*374,r=rand();
      c.fillStyle="rgba(228,245,255,"+(.2+r*.6)+")";c.fillRect(x,y,r>.96?2:1,r>.96?2:1);
    }
    c.globalCompositeOperation="screen";
    for(let layer=0;layer<3;layer++){
      for(let x=0;x<2048;x++){
        const a=x/2048*TAU;
        const base=298+30*Math.sin(a*3+layer*.46)+19*Math.sin(a*5+.5)+layer*12;
        const wave=.5+.5*Math.sin(a*11+1.3*Math.sin(a*7)+layer);
        const height=60+24*wave+23*Math.cos(a*4+layer);
        const glow=c.createLinearGradient(0,base-height,0,base+8);
        const rgb=layer===2?"151,110,216":"82,238,184";
        const intensity=(.24+.2*wave)*(.65+.35*Math.cos(a*2));
        glow.addColorStop(0,"rgba("+rgb+",0)");glow.addColorStop(.68,"rgba("+rgb+","+intensity*.46+")");
        glow.addColorStop(.91,"rgba("+rgb+","+intensity+")");glow.addColorStop(1,"rgba("+rgb+",0)");
        c.fillStyle=glow;c.fillRect(x,base-height,1,height+8);
      }
    }
    const texture=new THREE.CanvasTexture(canvas);
    const dome=new THREE.Mesh(new THREE.SphereGeometry(263,60,30),new THREE.MeshBasicMaterial({map:texture,side:THREE.BackSide,depthWrite:false,fog:false}));
    dome.renderOrder=-100;scene.add(dome);
    return dome;
  }

  function build(scene,radius) {
    const rand=random(5326), dome=sky(scene);
    const batches=new Map(),dummy=new THREE.Object3D();
    const box=new THREE.BoxGeometry(),cone=new THREE.ConeGeometry(1,1,7),trunk=new THREE.CylinderGeometry(1,1,1,8);
    const matte=new THREE.MeshStandardMaterial({roughness:.91,flatShading:true});
    const bright=new THREE.MeshBasicMaterial();
    function put(shape,x,y,z,sx,sy,sz,color,rx=0,ry=0,rz=0,material=matte){
      const key=shape.uuid+material.uuid;
      if(!batches.has(key))batches.set(key,{shape,material,instances:[]});
      dummy.position.set(x,y,z);dummy.scale.set(sx,sy,sz);dummy.rotation.set(rx,ry,rz);dummy.updateMatrix();
      batches.get(key).instances.push([dummy.matrix.clone(),new THREE.Color(color)]);
    }
    const vertices=[],colors=[];
    function mountain(x,z,r,h) {
      const rings=[],sides=10,offset=rand()*2,lean=(rand()-.5)*r*.65;
      for(let j=0;j<5;j++){
        const t=j/4,ring=[];
        for(let i=0;i<sides;i++){
          const angle=TAU*i/sides+offset+j*.08,rr=r*(1-t)*(.84+rand()*.26);
          ring.push([x+rr*Math.cos(angle)+lean*t,h*(t+((j===0||j===4)?0:(rand()-.5)*.11))-2,z+rr*Math.sin(angle)]);
        }
        rings.push(ring);
      }
      function facet(a,b,c,snow){
        vertices.push(...a,...b,...c);
        const shade=new THREE.Color(snow?0xcad8ed:0x626f87).multiplyScalar(.88+rand()*.18);
        for(let i=0;i<3;i++)colors.push(shade.r,shade.g,shade.b);
      }
      for(let j=0;j<4;j++)for(let i=0;i<sides;i++){
        const k=(i+1)%sides,a=rings[j],b=rings[j+1];
        facet(a[i],b[i],a[k],j>=2||(j===1&&rand()>.67));
        if(j<3)facet(a[k],b[i],b[k],j>=1&&rand()>.19);
      }
    }
    for(let i=0;i<35;i++){
      const a=i*TAU/35,r=151+rand()*26;
      mountain(Math.cos(a)*r,Math.sin(a)*r,24+rand()*24,19+rand()*38);
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();
    scene.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,side:THREE.DoubleSide})));
    function pine(x,z,h){
      const twist=rand(),green=rand()>.5?0x254752:0x365761;
      put(trunk,x,h*.13,z,h*.034,h*.29,h*.034,0x594a46);
      for(let j=0;j<4;j++){
        const r=h*.246*(1-j*.205),y=h*(.29+j*.178),ch=h*(.45-j*.024);
        put(cone,x,y,z,r,ch,r,green,0,twist+j*.31);
        put(cone,x,y+ch*.093,z,r*.92,ch*.87,r*.92,j%2?0xcbdde7:0xe2e7ed,0,twist+j*.31);
      }
    }
    for(let i=0;i<360;i++){
      const a=rand()*TAU,r=radius+8+rand()*64;
      const x=Math.cos(a)*r,z=Math.sin(a)*r;
      if(z < -68 && z > -109 && Math.abs(x)<37)continue;
      pine(x,z,5+rand()*12);
    }
    function lodge(x,z,w,depth){
      const h=6,pitch=.58,eave=depth/2+1.1,len=eave/Math.cos(pitch),front=z+depth/2;
      put(box,x,h/2,z,w,h,depth,0x885c4c);
      for(let j=0;j<13;j++)put(box,x,.25+j*.47,z,w+.22,.13,depth+.18,0x694b42);
      for(const s of [-1,1]){
        const y=h+eave*Math.tan(pitch)/2;
        put(box,x,y,z+s*eave/2,w+2,.48,len,0x514c5a,s*pitch);
        put(box,x,y+.4,z+s*eave/2,w+2.25,.32,len+.22,0xdae7ee,s*pitch);
      }
      for(const f of [-.39,-.23,.21,.38]){
        const xx=x+f*w;
        put(box,xx,3,front+.12,2.7,2.75,.28,0x574a48);
        put(box,xx,3.1,front+.29,2.29,2.34,.08,0xffcf81,0,0,0,bright);
        put(box,xx,3.1,front+.34,.14,2.45,.09,0x815c48);
        put(box,xx,3.1,front+.35,2.38,.14,.09,0x815c48);
        put(box,xx,1.64,front+.35,2.98,.19,.59,0xe2e6e7);
      }
      put(box,x,1.92,front+.14,2,3.84,.25,0x494955);
      put(box,x,2.55,front+.3,1.3,1.42,.09,0xf8ca84,0,0,0,bright);
      put(box,x,.22,front+1.4,w+1.2,.46,3.5,0x9b7965);
      put(box,x+w*.24,h+3,z-1,1.4,4.6,1.55,0x7a6d72);
      put(box,x+w*.24,h+5.36,z-1,1.6,.3,1.75,0xecedef);
    }
    lodge(-14,-92,27,13);lodge(16,-99,19,10);
    function rail(a,b,r,y,width,height,color){
      const ax=Math.sin(a)*r,az=Math.cos(a)*r,bx=Math.sin(b)*r,bz=Math.cos(b)*r;
      put(box,(ax+bx)/2,y,(az+bz)/2,width,height,Math.hypot(bx-ax,bz-az),color,0,Math.atan2(bx-ax,bz-az));
    }
    const lamps=[],wire=[];
    for(let i=0;i<96;i++){
      const a=i*TAU/96,b=(i+1)*TAU/96,r=radius+.7,x=Math.sin(a)*r,z=Math.cos(a)*r;
      put(box,x,1,z,.34,2,.34,0x645657,0,a);
      rail(a,b,r,.76,.19,.21,0x95765e);rail(a,b,r,1.81,.25,.21,0x8f705e);rail(a,b,r,1.96,.3,.09,0xe6ebec);
      if(i%6)continue;
      const outer=r+1.5,ax=Math.sin(a)*outer,az=Math.cos(a)*outer;
      put(trunk,ax,2.85,az,.16,5.7,.16,0x4b515c);
      put(box,ax,5.8,az,.76,.94,.76,0xffdc99,0,a,0,bright);
      put(cone,ax,6.47,az,.79,.62,.79,0x4c4d5b,0,a);
      put(box,ax,5.3,az,.9,.15,.9,0x4a5059,0,a);
      lamps.push(ax,5.8,az);
      const end=a+TAU/16,bx=Math.sin(end)*outer,bz=Math.cos(end)*outer;
      let prev=[ax,5.31,az];
      for(let j=1;j<=12;j++){
        const t=j/12,xx=ax+(bx-ax)*t,zz=az+(bz-az)*t,yy=5.31-1.18*Math.sin(Math.PI*t);
        wire.push(...prev,xx,yy,zz);prev=[xx,yy,zz];
        if(j%2){put(trunk,xx,yy-.19,zz,.115,.28,.115,0xffdf9b,0,0,0,bright);lamps.push(xx,yy-.18,zz);}
      }
    }
    const wireGeo=new THREE.BufferGeometry();wireGeo.setAttribute("position",new THREE.Float32BufferAttribute(wire,3));
    scene.add(new THREE.LineSegments(wireGeo,new THREE.LineBasicMaterial({color:0x424857})));
    const glow=document.createElement("canvas");glow.width=glow.height=64;
    const ctx=glow.getContext("2d"),radial=ctx.createRadialGradient(32,32,1,32,32,32);
    radial.addColorStop(0,"rgba(255,232,166,.85)");radial.addColorStop(.21,"rgba(255,198,112,.34)");radial.addColorStop(1,"rgba(255,180,95,0)");ctx.fillStyle=radial;ctx.fillRect(0,0,64,64);
    const lampGeo=new THREE.BufferGeometry();lampGeo.setAttribute("position",new THREE.Float32BufferAttribute(lamps,3));
    scene.add(new THREE.Points(lampGeo,new THREE.PointsMaterial({map:new THREE.CanvasTexture(glow),size:2.8,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending})));
    for(const batch of batches.values()){
      const mesh=new THREE.InstancedMesh(batch.shape,batch.material,batch.instances.length);
      batch.instances.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color);});
      scene.add(mesh);
    }
    return dome;
  }
  return {paintIce,build};
})();
