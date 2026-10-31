const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const win = { matchMedia: () => ({ matches: false }) };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/clay-holo.js'), 'utf8'), { window: win });
const H = win.AS.ClayHolo;
assert.equal(typeof H.sweepFrame, 'function', 'warehouse sweep needs a horizontal footprint frame');
assert.equal(typeof H.sampleSweep, 'function', 'pulse needs a continuous spatial phase');
assert.equal(typeof H.connectedComponent, 'function', 'touching footprints need one component');
assert.equal(typeof H.componentFrame, 'function', 'a connected warehouse needs one sweep frame');
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, `${a} ~= ${b}`);
const rect = [[-120,-25],[120,-25],[120,25],[-120,25]];
const frame = H.sweepFrame(rect);
near(frame.span, 240); near(frame.width,50); near(Math.abs(frame.axis[0]),1);
const angle=.67;
const rotate = p => [p[0]*Math.cos(angle)-p[1]*Math.sin(angle),p[0]*Math.sin(angle)+p[1]*Math.cos(angle)];
const rotated = H.sweepFrame(rect.map(rotate));
near(rotated.span,240); near(rotated.width,50);
for(const p of rect.map(rotate)) {
  const u=(p[0]*rotated.axis[0]-p[1]*rotated.axis[1]-rotated.min)/rotated.span;
  assert.ok(u>=-1e-6 && u<=1+1e-6, 'all roof corners remain inside sweep range');
}
near(H.sampleSweep(.3,0).phase,.121);
near(H.sampleSweep(.3,.2).phase,.921);
assert.ok(H.sampleSweep(.3,.2).energy > .7, 'cyan rises in final quarter of the ramp');
near(H.sampleSweep(.3,.5).energy,0);
assert.ok(H.sampleSweep(.3,.5).alpha > .5, 'surface opacity changes more broadly than cyan emission');
near(H.sampleSweep(.3,.2).phase,H.sampleSweep(.3,1.2).phase);
assert.notEqual(H.sampleSweep(.1,.2).phase,H.sampleSweep(.8,.2).phase,'phase travels horizontally across the footprint');
near(H.sampleSweep(-2,.2).phase,H.sampleSweep(0,.2).phase);
near(H.sampleSweep(2,.2).phase,H.sampleSweep(1,.2).phase);
near(H.sampleSweep(.3,-.8).phase,H.sampleSweep(.3,.2).phase);
near(H.sampleSweep(.3,.2,0).alpha,.5);
assert.ok(H.sampleSweep(.3,.2,1).alpha>H.sampleSweep(.3,.2,.3).alpha,'AO controls broad surface opacity');
for(const value of Object.values(H.sampleSweep(NaN,Infinity,NaN))) assert.ok(Number.isFinite(value),'invalid inputs stay finite');
for(const v of Object.values(H.sweepFrame([[2,3],[2,3]]))) {
  if(typeof v==='number') assert.ok(Number.isFinite(v),'degenerate footprint stays finite');
}
const joined = [
  {p:[[0,0],[2,0],[2,1],[0,1]]},
  {p:[[2,0],[4,0],[4,1],[2,1]]},
  {p:[[4.02,0],[6.02,0],[6.02,1],[4.02,1]]}
];
assert.deepEqual(Array.from(H.connectedComponent(joined,0,0.01)),[0,1], 'shared full edge joins the two roofs, nearby gap does not');
assert.deepEqual(Array.from(H.connectedComponent(joined,2,0.01)),[2], 'non-neighbor remains a separate component');
const common = H.componentFrame(joined.slice(0,2));
const seamFromA = joined[0].p[1], seamFromB = joined[1].p[0];
const sweepAt = p => H.sampleSweep((p[0]*common.axis[0]-p[1]*common.axis[1]-common.min)/common.span,0).phase;
near(sweepAt(seamFromA),sweepAt(seamFromB));
const all = joined.slice(0,2).flatMap(b=>b.p);
const projected = all.map(p=>(p[0]*common.axis[0]-p[1]*common.axis[1]-common.min)/common.span);
near(Math.min(...projected),0); near(Math.max(...projected),1);
assert.ok(projected.some(u=>u<0.5) && projected.some(u=>u>0.5), 'one frame covers both connected roof ends');
assert.ok(H.sampleSweep(1,.7).energy>0 && H.sampleSweep(0,0.15).energy>0, 'both ends light during one sweep cycle');
for(let tick=0;tick<1000;tick++) {
  const a=H.sampleSweep(0,tick/1000).energy, b=H.sampleSweep(1,tick/1000).energy;
  assert.ok(a===0 || b===0, 'one wave reaches the far end before restarting at the near end');
}
for(const file of ['ozon-sofyino.json','ym-sofyino.json']) {
  const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/clay',file),'utf8'));
  const roofs=data.b.filter(b=>b.wh), members=H.connectedComponent(roofs,0,0.01);
  assert.equal(roofs.length,2,`${file} has the expected pair of warehouse polygons`);
  assert.deepEqual(Array.from(members),[0,1],`${file} pair shares a full edge`);
  const f=H.componentFrame(members.map(i=>roofs[i]));
  const ends=roofs.flatMap(b=>b.p).map(p=>(p[0]*f.axis[0]-p[1]*f.axis[1]-f.min)/f.span);
  near(Math.min(...ends),0); near(Math.max(...ends),1);
}
console.log('PASS horizontal frame, rotation, connected membership, shared phase, both roof ends, cyan gate and reference alpha helper');

const placement = H.roofPlacement([{h:10,p:[[0,0],[100,0],[100,30],[30,30],[30,100],[0,100]]}],3,false);
assert.ok(placement && placement.width > 20, 'concave roof supports a legible inset brand');
assert.ok(placement.width / 3 < 30, 'brand never bridges the L-shaped roof cutout');
assert.equal(H.roofPlacement([],3,false),null);
assert.equal(H.roofPlacement([{h:3,p:rect}],0,false),null);
