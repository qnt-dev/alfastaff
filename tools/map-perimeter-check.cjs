'use strict';
// Inspect actual Three.js perimeter buffers for every published object.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const context = vm.createContext({console, URL, Float32Array, Uint16Array, Uint32Array, Math});
context.window = context; context.matchMedia = () => ({matches:false});
vm.runInContext(fs.readFileSync(path.join(root,'assets/vendor/three.min.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(root,'js/clay-holo.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(root,'js/objects.js'),'utf8'),context);
const T = context.THREE, H = context.AS.ClayHolo;
const renderer = {capabilities:{getMaxAnisotropy:()=>1},setRenderTarget(){},render(){}};
const key = p => p.map(v=>Number(v).toFixed(2)).join(',');
const segmentKey = (a,b) => [key(a),key(b)].sort().join('|');
let objectCount=0, roofCount=0;
for (const object of context.AS.OBJECTS) {
  const data=JSON.parse(fs.readFileSync(path.join(root,'data/clay',object.id+'.json'),'utf8'));
  data.roads=[];
  const scene=new T.Scene(), resources=[], h=H(T,renderer);
  const track=x=>(resources.push(x),x);
  const half=Math.round(0.8*data.size);   // плита макета, как в js/clay-map.js; высоты без масштаба
  h.build(scene,{size:data.size,far:data.far,buildings:{},maquette:{halfX:half,halfZ:half,depth:32,warehouseScale:1,buildingScale:1},maquetteRoads:[]},data,{ground:track(new T.Texture()),track,geometry:track});
  const roofs=data.b.filter(b=>b.wh && b.warehouseId===data.selectedWarehouse);
  assert.equal(h.warehouseTargets().length,roofs.length,object.id+' targets every selected building');
  const outlines=scene.children.filter(n=>n.name==='warehouse-perimeter' && n.userData.warehouseId===data.selectedWarehouse);
  const actual=new Set();
  for (const outline of outlines) {
    assert.equal(outline.material.uniforms.uGain.value,1,object.id+' pulses every selected component');
    const p=outline.geometry.attributes.position;
    for (let i=0;i<p.count;i+=2) {
      const a=[p.getX(i),p.getY(i),p.getZ(i)],b=[p.getX(i+1),p.getY(i+1),p.getZ(i+1)];
      if(Math.abs(a[1]-b[1])<.001) actual.add(segmentKey(a,b));
    }
  }
  const expected=new Map();
  for (const roof of roofs) for(let i=0;i<roof.p.length;i++) {
    const a=roof.p[i],b=roof.p[(i+1)%roof.p.length], y=Math.max(3,roof.h)+.12;
    const k=segmentKey([a[0],y,-a[1]],[b[0],y,-b[1]]);
    const planar=segmentKey(a,b);
    expected.set(planar,{key:k,count:(expected.get(planar)?.count||0)+1});
  }
  for(const edge of expected.values()) if(edge.count===1) assert.ok(actual.has(edge.key),object.id+' has every exterior roof edge, including the closing edge');
  for(const info of Object.values(data.warehouses)) assert.ok(info.roofAsset,object.id+' has explicit roof identity');
  const placement=H.roofPlacement(roofs,Number(data.warehouses[data.selectedWarehouse].roofAspect),false);
  assert.ok(placement && placement.width>0.5,object.id+' has a fitted roof mark');
  h.clear(); resources.forEach(r=>r.dispose&&r.dispose()); roofCount+=roofs.length; objectCount++;
}
assert.equal(objectCount,22,'all active objects are exercised');
console.log(`PASS ${objectCount} objects / ${roofCount} selected roofs: closed exterior perimeters, all-component pulse/hover and fitted roof marks`);
