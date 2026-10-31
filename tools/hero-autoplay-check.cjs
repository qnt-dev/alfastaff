'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const main=fs.readFileSync(path.join(root,'js/main.js'),'utf8');
const wiring=main.slice(main.indexOf('  // сферы\n'),main.indexOf('  /* ---------- первый экран: сфера'));
assert.ok(wiring.length>1000,'test uses the actual main-page sphere wiring');

function fixture(search='',fallback=false){
  let now=0,serial=0,pauseClicks=0,current=-1,card=null;
  const timers=new Map(),events=new Map(),shown=[],cards=[];
  const setTimer=(fn,delay=0)=>{const id=++serial;timers.set(id,{at:now+Math.max(0,delay),fn});return id;};
  function advance(ms){const end=now+ms;for(let guard=0;guard<10000;guard++){
    const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
    if(!next){now=end;return;}now=next[1].at;timers.delete(next[0]);next[1].fn();
  }throw Error('timer loop did not settle');}
  function node(){const listeners={},attrs={};return{listeners,attrs,classList:{add(){},remove(){},toggle(){}},addEventListener(name,fn){listeners[name]=fn;},setAttribute(k,v){attrs[k]=v;},getBoundingClientRect(){return{left:0,right:1920,top:0,bottom:1080};}};}
  const pause=node(),hero=node(),geo=node(),maps=node(),list=node();
  pause.click=()=>{pauseClicks++;pause.listeners.click();};
  const context=vm.createContext({console,performance:{now:()=>now},setTimeout:setTimer,clearTimeout:id=>timers.delete(id),location:{search},Float32Array,Uint16Array,Uint32Array});
  context.window=context;context.matchMedia=()=>({matches:false});
  context.addEventListener=(name,fn)=>events.set(name,fn);
  vm.runInContext(fs.readFileSync(path.join(root,'assets/vendor/three.min.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'js/objects.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'js/sphere-company.js'),'utf8'),context);
  const AS=context.AS,RealSphere=AS.Sphere,buttons=AS.OBJECTS.map(()=>node()),items=AS.OBJECTS.map(()=>node());
  let sphere,menu;
  AS.Sphere=function(element,opts){
    if(fallback)throw Error('fixture WebGL unavailable');
    sphere=Object.create(RealSphere.prototype);
    Object.assign(sphere,{opts,mode:'hero',objects:AS.OBJECTS,paused:false,state:{inside:false},controls:{dragging:false},prompt:{timer:0,index:0,visible:false,mode:'',cursor:0,order:[]},globe:{quaternion:new context.THREE.Quaternion()},objectIndex:AS.OBJECTS.map((_,i)=>i),dirs:AS.OBJECTS.map(()=>new context.THREE.Vector3(0,0,1))});
    sphere.targetQuatFor=()=>new context.THREE.Quaternion();sphere.pickFrontPoint=()=>new context.THREE.Vector3(0,0,1);
    sphere.hideCard=()=>{sphere.prompt.visible=false;};
    sphere.renderCard=o=>{card=o.id;cards.push(o.id);};
    sphere.revealCard=mode=>{sphere.prompt.visible=true;sphere.prompt.mode=mode;opts.onShow(sphere.prompt.index);};
    sphere.queueAutoplay(1200);return sphere;
  };
  AS.HeroGeo=()=>({show(i){current=i;shown.push(i);},current:()=>current,object:()=>AS.OBJECTS[current]});
  AS.MapsMenu=(el,opts)=>(menu=opts,{sync(){}});
  context.$=selector=>({'[data-hero-index-list]':list,'[data-hero-geo]':geo,'[data-geo-pause]':pause,'[data-geo-maps]':maps,'[data-sphere="hero"]':hero,'#hero-stage':node()})[selector]||null;
  context.$$=(selector,parent)=>parent===list?(selector==='button'?buttons:selector==='li'?items:[]):[];
  context.safely=(label,fn)=>{try{return fn();}catch{return null;}};
  vm.runInContext(wiring,context,{filename:'main.js:hero-wiring'});
  return{advance,fireLoad(){events.get('load')?.();},pause,buttons,menu,AS,shown,cards,get sphere(){return sphere;},get current(){return current;},get card(){return card;},get pauseClicks(){return pauseClicks;}};
}

for(const fallback of [false,true]){
  const h=fixture('?clayid=ym-sofyino',fallback);h.fireLoad();h.advance(1500);
  assert.equal(h.pauseClicks,0,'opening a warehouse link must not click the pause control');
  assert.equal(h.current,0,'the linked object is selected initially');
  if(!fallback)assert.equal(h.card,h.AS.OBJECTS[h.current].id,'sphere card and map agree');
  const first=h.current,eventStart=h.shown.length;h.advance(30000);
  assert.ok(h.shown.slice(eventStart).some(i=>i!==first),'linked main page continues automatic object changes after its initial selection');
  if(!fallback)assert.equal(h.card,h.AS.OBJECTS[h.current].id,'autoplay updates the sphere card and map together');
  h.pause.click();const stopped=h.current;h.advance(30000);assert.equal(h.current,stopped,'explicit pause is respected');
  h.buttons[13].listeners.click();h.advance(30000);assert.equal(h.current,13,'manual selection while paused stays selected');
  h.pause.click();h.advance(20000);assert.ok(h.shown.slice(-2).some(i=>i!==13),'resume restarts automatic changes');
}
const normal=fixture();normal.fireLoad();normal.advance(20000);assert.ok(new Set(normal.shown).size>=2,'plain homepage autoplays');
const invalid=fixture('?clayid=unknown');invalid.fireLoad();invalid.advance(20000);assert.ok(new Set(invalid.shown).size>=2,'unknown id preserves normal autoplay');
const manual=fixture('?clayid=ym-sofyino');manual.buttons[13].listeners.click();manual.fireLoad();manual.advance(1500);assert.equal(manual.current,13,'late load cannot overwrite an early manual selection');
const menu=fixture('?clayid=ym-sofyino');menu.advance(1500);menu.menu.onOpen();const held=menu.current;menu.advance(20000);assert.equal(menu.current,held,'open maps menu temporarily holds the current object');
const menuStart=menu.shown.length;menu.menu.onClose();menu.advance(20000);assert.ok(menu.shown.slice(menuStart).some(i=>i!==held),'closing maps menu resumes an unpaused slideshow');
menu.pause.click();menu.menu.onOpen();const explicitlyHeld=menu.current;menu.menu.onClose();menu.advance(20000);assert.equal(menu.current,explicitlyHeld,'closing maps menu cannot override explicit pause');
console.log('PASS linked/plain/invalid homepage autoplay, synchronized card/map, explicit pause/resume, early manual selection and WebGL fallback');
