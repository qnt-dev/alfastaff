/* Circular object model built from the existing building and road contours. */
(function (host) {
  'use strict';
  // Straighten the display paths without moving endpoints or shared junctions.
  // The source road network remains untouched.
  function straightRoads(roads,tolerance) {
    var uses=new Map();
    function key(p){return p[0].toFixed(1)+','+p[1].toFixed(1);}
    roads.forEach(function(r){var seen=new Set();r.p.forEach(function(p){var id=key(p);if(!seen.has(id)){uses.set(id,(uses.get(id)||0)+1);seen.add(id);}});});
    function simplify(ps){
      if(ps.length<3)return ps.slice();
      var a=ps[0],b=ps[ps.length-1],dx=b[0]-a[0],dy=b[1]-a[1],length2=dx*dx+dy*dy,max=tolerance*tolerance,index=-1;
      for(var i=1;i<ps.length-1;i++){
        var t=length2?Math.max(0,Math.min(1,((ps[i][0]-a[0])*dx+(ps[i][1]-a[1])*dy)/length2)):0;
        var distance2=Math.pow(ps[i][0]-a[0]-t*dx,2)+Math.pow(ps[i][1]-a[1]-t*dy,2);
        if(distance2>max){max=distance2;index=i;}
      }
      if(index<0)return[a,b];
      return simplify(ps.slice(0,index+1)).slice(0,-1).concat(simplify(ps.slice(index)));
    }
    return roads.map(function(r){
      var points=[],start=0;
      for(var i=1;i<r.p.length;i++)if(i===r.p.length-1||uses.get(key(r.p[i]))>1){
        var part=simplify(r.p.slice(start,i+1));points=points.concat(start?part.slice(1):part);start=i;
      }
      return Object.assign({},r,{p:points.length?points:r.p.slice()});
    });
  }
  function area(b) {
    return Math.abs(b.p.reduce(function (sum, p, i) {
      var q = b.p[(i + 1) % b.p.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0));
  }
  function inside(p, polygon) {
    var hit = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var a = polygon[i], b = polygon[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < a[0] + (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1])) hit = !hit;
    }
    return hit;
  }
  function distanceToSegment(p, a, b) {
    var dx=b[0]-a[0], dy=b[1]-a[1], length=dx*dx+dy*dy;
    var t=length ? Math.min(1, Math.max(0, ((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)) : 0;
    return Math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy);
  }
  function longestRoofEdge(polygon) {
    var longest=0, angle=0;
    polygon.forEach(function (p, i) {
      var q=polygon[(i+1)%polygon.length], dx=q[0]-p[0], dy=q[1]-p[1], length=Math.hypot(dx,dy);
      if (length>longest) { longest=length; angle=Math.atan2(dy,dx); }
    });
    return angle;
  }
  function roofFrame(polygon) {
    var angle=longestRoofEdge(polygon), cos=Math.cos(angle), sin=Math.sin(angle);
    function toRoof(p) { return [p[0]*cos+p[1]*sin, p[1]*cos-p[0]*sin]; }
    function toMap(p) { return [p[0]*cos-p[1]*sin, p[0]*sin+p[1]*cos]; }
    var points=polygon.map(toRoof), us=points.map(function (p) { return p[0]; }), vs=points.map(function (p) { return p[1]; });
    var minV=Math.min.apply(null,vs);
    return { angle:angle, points:points, toRoof:toRoof, toMap:toMap, minV:minV,
      spanU:Math.max.apply(null,us)-Math.min.apply(null,us), spanV:Math.max.apply(null,vs)-minV };
  }
  function roofSamples(frame) {
    var polygon=frame.points, points=[];
    // Sampling each covered strip separately keeps points inside concave and narrow roofs.
    for (var row=1; row<8; row++) {
      var v=frame.minV+frame.spanV*row/8, crossings=[];
      polygon.forEach(function (p, i) {
        var q=polygon[(i+1)%polygon.length];
        if ((p[1]>v)!==(q[1]>v)) crossings.push(p[0]+(q[0]-p[0])*(v-p[1])/(q[1]-p[1]));
      });
      crossings.sort(function (a, b) { return a-b; });
      for (var i=0; i+1<crossings.length; i+=2) {
        for (var col=1; col<12; col++) points.push([crossings[i]+(crossings[i+1]-crossings[i])*col/12, v]);
      }
    }
    return points;
  }
  function roofCalloutPoints(polygon) {
    var frame=roofFrame(polygon);
    var samples=roofSamples(frame).map(function (p) {
      return { p:frame.toMap(p), clearance:frame.points.reduce(function (best, a, i, ps) {
        return Math.min(best,distanceToSegment(p,a,ps[(i+1)%ps.length]));
      },Infinity) };
    });
    var setback=Math.min(14,Math.max.apply(null,samples.map(function (s) { return s.clearance; }))*.55);
    var points=samples.filter(function (s) { return s.clearance>=setback; }).map(function (s) { return s.p; });
    function distance(a, b) { return Math.hypot(a[0]-b[0],a[1]-b[1]); }
    function bestPoint(score) { return points.reduce(function (best, p) { return score(p)>score(best) ? p : best; }); }
    var left=bestPoint(function (p) { return -p[0]; });
    var far=bestPoint(function (p) { return distance(p,left); });
    var middle=bestPoint(function (p) { return Math.min(distance(p,left),distance(p,far)); });
    return [left].concat([far,middle].sort(function (a, b) { return b[1]-a[1]; }));
  }
  function fitRoofMark(frame, center, ratio, limit) {
    var polygon=frame.points, padding=Math.min(5,frame.spanV*.09);
    function fits(p, width) {
      var halfW=width/2+padding, halfH=width/ratio/2+padding;
      var left=p[0]-halfW, right=p[0]+halfW, bottom=p[1]-halfH, top=p[1]+halfH;
      // Any outline segment entering the rectangle can reveal a notch that corner tests miss.
      return !polygon.some(function (a, i) {
        var b=polygon[(i+1)%polygon.length], minX=Math.min(a[0],b[0]), maxX=Math.max(a[0],b[0]);
        if (maxX<=left || minX>=right || Math.max(a[1],b[1])<=bottom || Math.min(a[1],b[1])>=top) return false;
        if (a[0]===b[0]) return true;
        var slope=(b[1]-a[1])/(b[0]-a[0]);
        var nearY=a[1]+(Math.max(left,minX)-a[0])*slope, farY=a[1]+(Math.min(right,maxX)-a[0])*slope;
        return Math.max(nearY,farY)>bottom && Math.min(nearY,farY)<top;
      });
    }
    var point=frame.toRoof(center), width=Math.min(limit,frame.spanU*.72,frame.spanV*ratio*.78);
    if (inside(point,polygon) && fits(point,width)) return { point:center, width:width };
    var best={ point:point, width:0 };
    var candidates=roofSamples(frame);
    if (inside(point,polygon)) candidates.unshift(point);
    candidates.forEach(function (p) {
      if (fits(p,best.width)) {
        var low=best.width, high=width;
        for (var i=0; i<10; i++) {
          var mid=(low+high)/2;
          if (fits(p,mid)) low=mid; else high=mid;
        }
        if (low>best.width+.01) best={ point:p, width:low };
      }
    });
    return { point:frame.toMap(best.point), width:best.width };
  }
  function prepare(data, thumbnail) {
    if (!data || !data.origin || !data.warehouses || !data.warehouses[data.selectedWarehouse]) throw new Error('Missing object geometry');
    var warehouses = data.b.filter(function (b) { return b.wh; });
    var selected = warehouses.filter(function (b) { return b.warehouseId === data.selectedWarehouse; });
    if (!selected.length) throw new Error('Missing warehouse footprint: ' + data.selectedWarehouse);
    var primary = selected.reduce(function (best, b) { return area(b) > area(best) ? b : best; });
    var points = warehouses.reduce(function (all, b) { return all.concat(b.p); }, []);
    var xs = points.map(function (p) { return p[0]; }), ys = points.map(function (p) { return p[1]; });
    var center = { x: (Math.min.apply(null,xs)+Math.max.apply(null,xs))/2, y: (Math.min.apply(null,ys)+Math.max.apply(null,ys))/2 };
    var sofyino = data.selectedWarehouse === 'ym-sofyino' || data.selectedWarehouse === 'ozon-sofyino';
    var radius = sofyino ? 580 : Math.max(235, data.size * .64, Math.max.apply(null, points.map(function (p) {
      return Math.hypot(p[0] - center.x, p[1] - center.y);
    })) + 85);
    var buildings = thumbnail ? [] : data.b.filter(function (b) { return b.wh || b.p.every(function (p) { return Math.hypot(p[0]-center.x,p[1]-center.y)<radius-3; }); });
    return { center:center, radius:radius, buildings:buildings, selected:selected, primary:primary, sofyino:sofyino, displayRoads:thumbnail ? [] : straightRoads(data.roads || [],8), green:data.green||[], water:data.water||[] };
  }
  if (typeof module === 'object' && module.exports) { module.exports = {prepare:prepare}; return; }
  (host.AS = host.AS || {}).ObjectOrbitScene = function (T, own, data, thumbnail, roofAssets) {
    var model=prepare(data, thumbnail), geometry=own.geometry, material=own.material, texture=own.texture;
    var sweep=own.sweep, center=model.center, radius=model.radius/100;
    function standard(color,options){return material(new T.MeshStandardMaterial(Object.assign({color:color,roughness:.88,metalness:.025},options||{})));}
    function mesh(root,g,m,x,y,z,cast){var o=new T.Mesh(geometry(g),m);o.position.set(x||0,y||0,z||0);o.castShadow=cast!==false;o.receiveShadow=true;root.add(o);return o;}
    function position(p,local){var c=local||center;return [(p[0]-c.x)/100,(p[1]-c.y)/100];}
    // Geographic footprints stay at one scale. Vertical exaggeration makes
    // low industrial roofs legible in a small architectural overview.
    var verticalExaggeration=2.8;
    function height(b){return(b.wh?16:Math.max(3,b.h||6))*verticalExaggeration;}
    function centroid(ps){var p=ps.reduce(function(a,b){a[0]+=b[0];a[1]+=b[1];return a;},[0,0]);return{x:p[0]/ps.length,y:p[1]/ps.length};}
    function outline(b,local){var sh=new T.Shape();b.p.forEach(function(p,i){var q=position(p,local);if(i)sh.lineTo(q[0],q[1]);else sh.moveTo(q[0],q[1]);});return sh;}
    function extrude(b,local){var h=height(b)/100,g=new T.ExtrudeGeometry(outline(b,local),{depth:h,bevelEnabled:false,curveSegments:1});g.rotateX(-Math.PI/2);var a=g.attributes;for(var i=0;i<a.position.count;i++){if(Math.abs(a.normal.getY(i))<.1)a.uv.setY(i,a.position.getY(i)/h);}return g;}
    function stripTexture(roof){
      var c=document.createElement('canvas');c.width=256;c.height=128;var g=c.getContext('2d');
      g.fillStyle=roof?'#49525f':'#333d4a';g.fillRect(0,0,256,128);
      if(roof){for(var i=0;i<256;i+=16){g.fillStyle='#151e2929';g.fillRect(i,0,2,128);g.fillStyle='#a5adb81c';g.fillRect(i+2,0,1,128);}}
      else{for(var x=0;x<256;x+=32){g.fillStyle='#151d2a';g.fillRect(x,0,2,128);g.fillStyle='#8592a51a';g.fillRect(x+2,0,1,128);g.fillStyle='#18212e';g.fillRect(x+9,86,19,30);g.fillStyle='#596577';g.fillRect(x+9,84,19,3);g.fillStyle='#6c768425';for(var y=90;y<113;y+=5)g.fillRect(x+10,y,17,1);}g.fillStyle='#1c2534';g.fillRect(0,118,256,10);}
      var t=texture(new T.CanvasTexture(c));t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;
    }
    var roofMap=stripTexture(true), wallMap=stripTexture(false);
    var roof=standard('#b2b8c3',{map:roofMap}), wall=standard('#a7b0c1',{map:wallMap});
    var ordinaryWall=standard('#303a48');
    function pulse(base){
      var m=base.clone();material(m);m.onBeforeCompile=function(shader){shader.uniforms.uSweep=sweep;
        shader.vertexShader='varying vec3 vLocation;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvLocation=position;');
        shader.fragmentShader='uniform float uSweep; varying vec3 vLocation;\n'+shader.fragmentShader
          .replace('#include <color_fragment>','#include <color_fragment>\nfloat d=(vLocation.x-uSweep)/.14; float band=exp(-d*d); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.04,.1),band*.75);')
          .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(.003,.19,.7)*band;');
      };m.customProgramCacheKey=function(){return 'object-orbit-pulse-v1';};return m;
    }
    function lights(scene,size){
      scene.add(new T.HemisphereLight(0xe5ebff,0x747985,1.15));var key=new T.DirectionalLight(0xfff6ed,3);key.position.set(-7,13,7);key.castShadow=true;
      key.shadow.mapSize.set(size>5?2048:1024,size>5?2048:1024);Object.assign(key.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:.5,far:40});key.shadow.bias=-.0002;key.shadow.normalBias=.008;key.shadow.radius=3;scene.add(key);
      var fill=new T.DirectionalLight(0xc0d2fa,.55);fill.position.set(8,5,-6);scene.add(fill);
    }
    function terrain(){
      var c=document.createElement('canvas');c.width=c.height=1536;var g=c.getContext('2d'),k=1536/(model.radius*2);
      function point(p){return[768+(p[0]-center.x)*k,768-(p[1]-center.y)*k];}
      function polygon(ps){g.beginPath();ps.forEach(function(p,i){var q=point(p);if(i)g.lineTo(q[0],q[1]);else g.moveTo(q[0],q[1]);});g.closePath();}
      g.fillStyle='#e1e4ec';g.fillRect(0,0,1536,1536);
      g.fillStyle='#ced4df';model.green.forEach(function(p){polygon(p);g.fill();});g.fillStyle='#bac6d8';model.water.forEach(function(p){polygon(p);g.fill();});
      // Rectangular paving follows the warehouse axes. Seams need enough
      // contrast and width to survive texture filtering at the overview size.
      var pavingAngle=-longestRoofEdge(model.primary.p);
      g.save();g.translate(768,768);g.rotate(pavingAngle);g.strokeStyle='#adb6c599';g.lineWidth=1.4;
      for(var at=-1200;at<1200;at+=24*k){g.beginPath();g.moveTo(at,-1200);g.lineTo(at,1200);g.stroke();}
      for(var row=-1200;row<1200;row+=36*k){g.beginPath();g.moveTo(-1200,row);g.lineTo(1200,row);g.stroke();}g.restore();
      g.lineCap='butt';g.lineJoin='miter';g.miterLimit=2;model.displayRoads.forEach(function(r){
        function line(){g.beginPath();r.p.forEach(function(p,i){var q=point(p);if(i)g.lineTo(q[0],q[1]);else g.moveTo(q[0],q[1]);});g.stroke();}
        g.strokeStyle='#fbfcfe';g.lineWidth=(r.w+3)*k;line();
      });
      var t=texture(new T.CanvasTexture(c));t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t;
    }
    function roofBrand(root,b,local){
      var meta=data.warehouses[b.warehouseId];if(!meta)return;
      var selected=b.warehouseId===data.selectedWarehouse;
      if (selected && b!==model.primary) return;
      var ps=b.p,c=centroid(ps),point=[c.x,c.y],angle,width;
      if (model.sofyino) {
        // Preserve the approved marks on Sofyino's two surveyed roof sectors.
        var edges=ps.map(function (p,i) { var q=ps[(i+1)%ps.length]; return Math.hypot(q[0]-p[0],q[1]-p[1]); });
        angle=longestRoofEdge(ps);
        width=Math.min(selected?140:90,Math.max.apply(null,edges)*(selected ? .72 : .48),Math.min.apply(null,edges)*.8);
      } else {
        var frame=roofFrame(ps), placement=fitRoofMark(frame,point,meta.roofAspect,selected?140:90);
        angle=frame.angle;point=placement.point;width=placement.width;
      }
      if (!(width>0)) return;
      width/=100;
      var t=texture(new T.TextureLoader().load(new URL(meta.roofAsset,roofAssets).href));t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;
      var m=material(new T.MeshBasicMaterial({map:t,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,opacity:selected?1:.65}));
      var q=position(point,local),group=new T.Group();group.position.set(q[0],height(b)/100+.008,-q[1]);group.rotation.y=angle;root.add(group);
      var logo=mesh(group,new T.PlaneGeometry(width,width/meta.roofAspect),m,0,0,0,false);logo.rotation.x=-Math.PI/2;
    }
    // Schematic roof construction adds architectural cues inside the measured
    // footprint. These are surface details, not surveyed rooftop equipment.
    var skylightFrame=standard('#313c4b'),roofGlass=standard('#7c8b9c',{roughness:.48,metalness:.08});
    function roofDetails(root,b,local){
      var c=centroid(b.p),axis=[1,0],longest=0;
      b.p.forEach(function(p,i){var q=b.p[(i+1)%b.p.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);if(len>longest){longest=len;axis=[dx/len,dy/len];}});
      var side=[-axis[1],axis[0]],us=b.p.map(function(p){return(p[0]-c.x)*axis[0]+(p[1]-c.y)*axis[1];}),vs=b.p.map(function(p){return(p[0]-c.x)*side[0]+(p[1]-c.y)*side[1];});
      var spanU=Math.max.apply(null,us)-Math.min.apply(null,us),spanV=Math.max.apply(null,vs)-Math.min.apply(null,vs);
      if (b.p.length !== 4 || spanV < 28 || spanU < 35) return;
      var rows=Math.max(2,Math.floor(spanU/45)),count=rows*2;
      var bases=new T.InstancedMesh(geometry(new T.BoxGeometry(.105,.012,.19)),skylightFrame,count),tops=new T.InstancedMesh(geometry(new T.BoxGeometry(.085,.004,.165)),roofGlass,count),dummy=new T.Object3D(),at=0;
      [-1,1].forEach(function(sign){for(var i=0;i<rows;i++){var u=((i+.5)/rows-.5)*spanU*.75,v=sign*spanV*.31,p=[c.x+axis[0]*u+side[0]*v,c.y+axis[1]*u+side[1]*v],q=position(p,local);dummy.position.set(q[0],height(b)/100+.008,-q[1]);dummy.rotation.y=Math.atan2(side[1],side[0]);dummy.updateMatrix();bases.setMatrixAt(at,dummy.matrix);dummy.position.y+=.009;dummy.updateMatrix();tops.setMatrixAt(at,dummy.matrix);at++;}});
      bases.castShadow=true;bases.receiveShadow=tops.receiveShadow=true;root.add(bases,tops);
    }
    var doorMaterial=standard('#738091',{side:T.DoubleSide}),awningMaterial=standard('#353f4e');
    function facadeDetails(root,b,local){
      var area=0,places=[];b.p.forEach(function(p,i){var q=b.p[(i+1)%b.p.length];area+=p[0]*q[1]-q[0]*p[1];});var sign=area>0?1:-1;
      b.p.forEach(function(p,i){var q=b.p[(i+1)%b.p.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy),count=Math.floor(len/17);for(var j=0;j<count;j++){var t=(j+.5)/count;places.push({p:[p[0]+dx*t,p[1]+dy*t],angle:Math.atan2(dy,dx),nx:sign*dy/len,nz:sign*dx/len});}});
      if(!places.length)return;
      var doors=new T.InstancedMesh(geometry(new T.PlaneGeometry(.055,.125)),doorMaterial,places.length),awnings=new T.InstancedMesh(geometry(new T.BoxGeometry(.07,.012,.045)),awningMaterial,places.length),dummy=new T.Object3D();
      places.forEach(function(d,i){var p=position(d.p,local);dummy.position.set(p[0]+d.nx*.003,.065,-p[1]+d.nz*.003);dummy.rotation.y=d.angle;dummy.updateMatrix();doors.setMatrixAt(i,dummy.matrix);dummy.position.y=.139;dummy.position.x+=d.nx*.012;dummy.position.z+=d.nz*.012;dummy.updateMatrix();awnings.setMatrixAt(i,dummy.matrix);});
      doors.receiveShadow=awnings.receiveShadow=true;awnings.castShadow=true;root.add(doors,awnings);
    }
    function combine(list){
      if(!list.length)return null;var len=list.reduce(function(s,g){return s+g.attributes.position.count;},0),p=new Float32Array(len*3),n=new Float32Array(len*3),uv=new Float32Array(len*2),at=0;
      list.forEach(function(g){p.set(g.attributes.position.array,at*3);n.set(g.attributes.normal.array,at*3);uv.set(g.attributes.uv.array,at*2);at+=g.attributes.position.count;g.dispose();});
      var out=new T.BufferGeometry();out.setAttribute('position',new T.BufferAttribute(p,3));out.setAttribute('normal',new T.BufferAttribute(n,3));out.setAttribute('uv',new T.BufferAttribute(uv,2));return out;
    }
    if (!thumbnail) {
    var selectedRoof=pulse(roof),selectedWall=pulse(wall);
    var scene=new T.Scene(),root=new T.Group(),buildings=new T.Group();scene.add(root);root.add(buildings);lights(scene,Math.max(5, radius*1.38));
    var plate=mesh(root,new T.CylinderGeometry(radius,radius-.025,.22,144),standard('#c9ced9'),0,-.12,0,false);
    var floor=mesh(root,new T.CircleGeometry(radius-.002,144),standard('#ffffff',{map:terrain(),roughness:1}),0,-.003,0,false);floor.rotation.x=-Math.PI/2;
    var ordinary=[];model.buildings.forEach(function(b){if(!b.wh){ordinary.push(extrude(b));return;}
      var selected=b.warehouseId===data.selectedWarehouse;
      var o=mesh(buildings,extrude(b),selected?[selectedRoof,selectedWall]:[roof,wall]);o.userData.osmId=b.osmId;o.userData.warehouseId=b.warehouseId;
      roofBrand(buildings,b);roofDetails(buildings,b);facadeDetails(buildings,b);
    });
    var merged=combine(ordinary);if(merged)mesh(buildings,merged,ordinaryWall);
    // Schematic landscaping: three small groups on clear ground, outside
    // mapped footprints and the stylized paths. No extra animated objects.
    var treeSites=model.sofyino ? [[-410,-92],[-378,-68],[-368,-95],[130,331],[162,347],[188,336],[-206,332],[-166,356],[-140,369]] : [];
    for (var i = 0; !model.sofyino && i < 24 && treeSites.length < 6; i++) {
      var angle = i * 2.4, distance = model.radius * (.63 + (i % 3) * .11);
      var p = [center.x + Math.cos(angle) * distance, center.y + Math.sin(angle) * distance];
      if (model.buildings.some(function (b) { return inside(p, b.p); }) || model.water.some(function (b) { return inside(p, b); })) continue;
      if (model.displayRoads.some(function (road) { return road.p.some(function (a, j) {
        var b = road.p[j + 1]; return b && distanceToSegment(p,a,b)<road.w/2+12;
      }); })) continue;
      treeSites.push(p);
    }
    var trunks=new T.InstancedMesh(geometry(new T.CylinderGeometry(.009,.014,.12,6)),standard('#78808b'),treeSites.length);
    var crowns=new T.InstancedMesh(geometry(new T.IcosahedronGeometry(.087,1)),standard('#bec7d3',{flatShading:true}),treeSites.length);
    var treeTransform=new T.Object3D(),treeColor=new T.Color();
    treeSites.forEach(function(site,i){
      var p=position(site),scale=.88+(i%3)*.12;
      treeTransform.position.set(p[0],.06,-p[1]);treeTransform.rotation.set(0,0,0);treeTransform.scale.set(1,1,1);treeTransform.updateMatrix();trunks.setMatrixAt(i,treeTransform.matrix);
      treeTransform.position.y=.19*scale;treeTransform.rotation.y=i*1.7;treeTransform.scale.set(scale,scale*1.12,scale);treeTransform.updateMatrix();crowns.setMatrixAt(i,treeTransform.matrix);
      treeColor.set(['#c0c9d4','#aebac9','#cbd2dc'][i%3]);crowns.setColorAt(i,treeColor);
    });
    trunks.castShadow=crowns.castShadow=true;trunks.receiveShadow=crowns.receiveShadow=true;buildings.add(trunks,crowns);
    var sweepXs=model.selected.reduce(function(all,b){return all.concat(b.p.map(function(p){return(p[0]-center.x)/100;}));},[]);
    var footprint=model.primary.p, roofPoints;
    if (model.sofyino) {
      var roofCenter=centroid(footprint);
      roofPoints=[0,1,footprint.length-1].map(function (index) {
        return [T.MathUtils.lerp(roofCenter.x,footprint[index][0],.58),T.MathUtils.lerp(roofCenter.y,footprint[index][1],.58)];
      });
    } else {
      roofPoints=roofCalloutPoints(footprint);
    }
    var roofAnchors=roofPoints.map(function (p) {
      var point=position(p);
      return new T.Vector3(point[0], height(model.primary) / 100 + .014, -point[1]);
    });
    return {scene:scene,root:root,buildings:buildings,plate:plate,floor:floor,radius:radius,roofAnchors:roofAnchors,sweep:[Math.min.apply(null,sweepXs)-.5,Math.max.apply(null,sweepXs)+.5]};
    }
    var selectedCenter=centroid(model.primary.p);
    var miniScene=new T.Scene(),miniRoot=new T.Group();miniScene.add(miniRoot);lights(miniScene,4);
    var modelGroup=new T.Group();miniRoot.add(modelGroup);
    var b=model.primary;
    mesh(modelGroup,extrude(b,selectedCenter),[roof,wall]);roofBrand(modelGroup,b,selectedCenter);roofDetails(modelGroup,b,selectedCenter);facadeDetails(modelGroup,b,selectedCenter);
    var extent=Math.max.apply(null,b.p.map(function(p){return Math.hypot(p[0]-selectedCenter.x,p[1]-selectedCenter.y)/100;}));
    var miniScale=model.sofyino&&data.selectedWarehouse==='ym-sofyino' ? 1 : T.MathUtils.clamp(1.17/extent,.16,4);
    modelGroup.scale.setScalar(miniScale);
    // Sphere-card rule for future objects: one building miniature and one tree.
    // Place the tree outside a footprint corner without changing the building.
    var corner=position(b.p[0],selectedCenter).map(function (n) { return n * miniScale; });
    var cornerLength=Math.hypot(corner[0],corner[1]);
    var treeOffset=(cornerLength+.24)/Math.max(.001,cornerLength),miniTree=new T.Group();miniTree.name='Thumbnail tree';
    miniTree.position.set(corner[0]*treeOffset,0,-corner[1]*treeOffset);miniRoot.add(miniTree);
    var miniTrunk=new T.Mesh(geometry(new T.CylinderGeometry(.009,.014,.12,6)),standard('#78808b'));
    var miniCrown=new T.Mesh(geometry(new T.IcosahedronGeometry(.087,1)),standard('#bec7d3',{flatShading:true}));
    miniTrunk.position.y=.06;miniCrown.position.y=.19;miniCrown.scale.set(1,1.12,1);
    miniTrunk.castShadow=miniCrown.castShadow=true;miniTrunk.receiveShadow=miniCrown.receiveShadow=true;miniTree.add(miniTrunk,miniCrown);
    function thumbnailPaving(){
      var c=document.createElement('canvas');c.width=c.height=1024;
      var g=c.getContext('2d'),k=1024/4.8,ps=b.p,angle=-longestRoofEdge(ps);
      // Match the overview's 24 x 36 metre paving, in the model's ground plane.
      g.save();g.translate(512,512);g.rotate(angle);g.strokeStyle='#a1acbd';g.lineWidth=2.1;
      for(var x=-760;x<760;x+=.24*k){g.beginPath();g.moveTo(x,-760);g.lineTo(x,760);g.stroke();}
      for(var y=-760;y<760;y+=.36*k){g.beginPath();g.moveTo(-760,y);g.lineTo(760,y);g.stroke();}g.restore();
      // Fade into the white card at the perimeter, and erase seams softly
      // around the actual building footprint rather than drawing a hard base.
      g.globalCompositeOperation='destination-in';
      var fade=g.createRadialGradient(512,512,1.05*k,512,512,1.85*k);
      fade.addColorStop(0,'#ffffff');fade.addColorStop(.55,'#ffffff88');fade.addColorStop(1,'#ffffff00');
      g.fillStyle=fade;g.fillRect(0,0,1024,1024);
      g.globalCompositeOperation='destination-out';g.fillStyle='#ffffff';g.shadowColor='#ffffff';g.shadowBlur=38;
      g.beginPath();ps.forEach(function(p,i){var q=position(p,selectedCenter),x=512+q[0]*k*miniScale,y=512-q[1]*k*miniScale;if(i)g.lineTo(x,y);else g.moveTo(x,y);});g.closePath();g.fill();
      var map=texture(new T.CanvasTexture(c));map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;return map;
    }
    var paving=mesh(miniScene,new T.PlaneGeometry(4.8,4.8),material(new T.MeshBasicMaterial({map:thumbnailPaving(),transparent:true,depthWrite:false,toneMapped:false})),0,-.014,0,false);
    paving.name='Thumbnail paving';paving.rotation.x=-Math.PI/2;
    var shadow=mesh(miniScene,new T.PlaneGeometry(12,12),material(new T.ShadowMaterial({opacity:.24})),0,-.012,0,false);shadow.rotation.x=-Math.PI/2;
    return {scene:miniScene};
  };
})(typeof window!=='undefined'?window:globalThis);
