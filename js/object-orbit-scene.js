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
  // Здание у края не выбрасываем, а срезаем по кругу (Сазерленд — Ходжман, круг выпуклый).
  function clipToCircle(ps, c, r) {
    var n = 120, out = ps;
    for (var i = 0; i < n && out.length; i++) {
      var a = [c.x + r * Math.cos(i / n * 2 * Math.PI), c.y + r * Math.sin(i / n * 2 * Math.PI)];
      var b = [c.x + r * Math.cos((i + 1) / n * 2 * Math.PI), c.y + r * Math.sin((i + 1) / n * 2 * Math.PI)];
      var input = out; out = [];
      for (var j = 0; j < input.length; j++) {
        var p = input[j], q = input[(j + 1) % input.length];
        var sp = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        var sq = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
        if (sp >= 0) out.push(p);
        if ((sp >= 0) !== (sq >= 0)) { var t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
    }
    return out;
  }
  // Часть многоугольника, где value(точка) >= 0.
  function clipBy(ps, value) {
    return ps.reduce(function (out, p, i) {
      var q = ps[(i + 1) % ps.length], a = value(p), b = value(q);
      if (a >= 0) out.push(p);
      if ((a >= 0) !== (b >= 0)) { var t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      return out;
    }, []);
  }
  function seeded(seed) {
    return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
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
  function roofSamples(frame, rows, cols) {
    var polygon=frame.points, points=[];
    rows=rows||8; cols=cols||12;
    // Sampling each covered strip separately keeps points inside concave and narrow roofs.
    for (var row=1; row<rows; row++) {
      var v=frame.minV+frame.spanV*row/rows, crossings=[];
      polygon.forEach(function (p, i) {
        var q=polygon[(i+1)%polygon.length];
        if ((p[1]>v)!==(q[1]>v)) crossings.push(p[0]+(q[0]-p[0])*(v-p[1])/(q[1]-p[1]));
      });
      crossings.sort(function (a, b) { return a-b; });
      for (var i=0; i+1<crossings.length; i+=2) {
        for (var col=1; col<cols; col++) points.push([crossings[i]+(crossings[i+1]-crossings[i])*col/cols, v]);
      }
    }
    return points;
  }
  // Точки на крыше для выносок «Оплата», «Должности» и «Вахта». view — угол камеры в осях карты, mark — надпись,
  // px — метров в одном пикселе на большом экране. Точка стоит со стороны своей подписи, метки не слипаются,
  // а линия к подписи не проходит через надпись. Если на крыше тесно, отступы постепенно уменьшаются.
  function roofCalloutPoints(polygon, view, mark, px, center, radius) {
    var frame=roofFrame(polygon), cos=Math.cos(view), sin=Math.sin(view);
    var samples=roofSamples(frame,18,30).map(function (p) {
      var q=frame.toMap(p), dx=q[0]-center.x, dy=q[1]-center.y;
      return { p:q, x:dx*cos+dy*sin, y:dy*cos-dx*sin, clearance:frame.points.reduce(function (best, a, i, ps) {
        return Math.min(best,distanceToSegment(p,a,ps[(i+1)%ps.length]));
      },Infinity) };
    });
    var widest=Math.max.apply(null,samples.map(function (s) { return s.clearance; }));
    var xs=samples.map(function (s) { return s.x; }), middle=(Math.min.apply(null,xs)+Math.max.apply(null,xs))/2;
    // где примерно стоят подписи относительно центра круга, в осях экрана, положенных на землю
    var ports=[[-.04,1.5],[.61,1.3],[.61,-1.35]].map(function (p) { return { x:p[0]*radius, y:p[1]*radius }; });
    var scores=[function (s) { return s.y-s.x*.4; }, function (s) { return s.x+s.y*.7; }, function (s) { return s.x*.8-s.y; }];
    // Точки и надпись лежат на крыше (44,8 м), подписи — в плоскости экрана: переносим их на уровень крыши.
    ports.forEach(function (p) { p.y-=44.8/Math.tan(34*Math.PI/180); });
    var swings=[-8,0,8].map(function (a) { a*=Math.PI/180; return [Math.cos(a),Math.sin(a)]; });
    // Подпись стоит на месте, а макет качается: в осях макета подпись поворачивается.
    var turned=ports.map(function (port) { return swings.map(function (r) { return { x:port.x*r[0]-port.y*r[1], y:port.x*r[1]+port.y*r[0] }; }); });
    function crosses(s, n) {
      s.crossed=s.crossed||[];
      if (s.crossed[n]===undefined) s.crossed[n]=turned[n].some(function (to) {
        for (var t=.02; t<.7; t+=.02) {
          var x=s.x+(to.x-s.x)*t, y=s.y+(to.y-s.y)*t;
          if (onMark([center.x+x*cos-y*sin,center.y+x*sin+y*cos],mark,3*px)) return true;
        }
        return false;
      });
      return s.crossed[n];
    }
    function side(a, b, c) { return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x); }
    function passes(a, b, c) {   // линия a–b идёт через чужую метку c
      var dx=b.x-a.x, dy=b.y-a.y, t=Math.max(0,Math.min(1,((c.x-a.x)*dx+(c.y-a.y)*dy)/(dx*dx+dy*dy)));
      return Math.hypot(a.x+dx*t-c.x,(a.y+dy*t-c.y)*.56)<11*px;
    }
    function meet(a, n, b, k) {
      return turned[n].some(function (p, i) {
        var q=turned[k][i];
        return side(a,p,b)*side(a,p,q)<0 && side(b,q,a)*side(b,q,p)<0 || passes(a,p,b) || passes(b,q,a);
      });
    }
    function pick(setback, margin, gap, strict, sided, order) {
      var chosen=[], result=[];
      (order||[0,1,2]).forEach(function (n) {
        var best=null, score=scores[n];
        samples.forEach(function (s) {
          if (s.clearance<Math.min(setback,widest*.6) || (mark && margin>=0 && onMark(s.p,mark,margin*px))) return;
          if (chosen.some(function (c) { return Math.hypot(s.x-c.x,(s.y-c.y)*.56)<gap*px; })) return;   // расстояние как на экране, с наклоном круга
          if (sided && n===2 && s.x<middle) return;   // «Вахта» справа: линия не пересекает весь корпус
          if (best && score(s)<=score(best)) return;
          if (strict && mark && crosses(s,n)) return;
          if (strict && chosen.some(function (c) { return meet(s,n,c,result.indexOf(c)); })) return;
          best=s;
        });
        if (best) { chosen.push(best); result[n]=best; }
      });
      return chosen.length===3 ? result : null;
    }
    var found=null;
    [[true,true],[false,true],[true,false],[false,false]].forEach(function (mode) {
      [34,28,22].forEach(function (gap) {
        [[14,11],[9,10],[6,9],[4,7],[2.5,5],[2,2]].forEach(function (step) {
          [[0,1,2],[2,0,1]].forEach(function (order) { found=found || pick(step[0],step[1],gap,mode[0],mode[1],order); });
        });
      });
    });
    found=found || pick(2,-1,12,false) || pick(0,-1,0,false);
    return found.map(function (s) { return s.p; });
  }
  function onMark(p, mark, margin) {
    var dx=p[0]-mark.point[0], dy=p[1]-mark.point[1], cos=Math.cos(mark.angle), sin=Math.sin(mark.angle);
    return Math.abs(dx*cos+dy*sin)<mark.width/2+margin && Math.abs(dy*cos-dx*sin)<mark.height/2+margin;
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
  // Срезанная часть дома годится, если это не обрезок и не тонкая «игла» (у соседей высота увеличена в 2,8 раза).
  function solid(ps, b) {
    var s = area({ p: ps }) / 2;
    if (ps.length < 3 || s <= Math.min(70, area(b) / 2 * .6)) return false;
    var half = ps.reduce(function (sum, p, i) { var q = ps[(i + 1) % ps.length]; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0) / 2;
    return Math.max(3, b.h || 6) * 2.8 <= 12 * s / (half + Math.sqrt(Math.max(0, half * half - 4 * s)));
  }
  function reaches(ps, c, r) {
    return inside([c.x, c.y], ps) || ps.some(function (p, i) { return distanceToSegment([c.x, c.y], p, ps[(i + 1) % ps.length]) < r; });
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
    var radius = sofyino ? 580 : data.selectedWarehouse === 'starodvorskie' ? 270 : data.selectedWarehouse === 'fm-kazan' ? 190 : Math.max(235, data.size * .64, Math.max.apply(null, points.map(function (p) {
      return Math.hypot(p[0] - center.x, p[1] - center.y);
    })) + 85);
    var buildings = thumbnail ? [] : data.b.reduce(function (list, b) {
      if (b.wh) { list.push(b); return list; }
      if (area(b) / 2 < 5) return list;   // контур меньше 5 м² на макете выглядит чёрной палочкой
      if (!thumbnail && area(b) / 2 < 1000) return list;   // мелкие постройки не спорят с движением машин
      var far = Math.max.apply(null, b.p.map(function (p) { return Math.hypot(p[0]-center.x,p[1]-center.y); }));
      if (far < radius - 3) list.push(b);
      else if (far < radius * 4 && reaches(b.p, center, radius)) {
        var cut = clipToCircle(b.p, center, radius - 2);
        if (solid(cut, b)) list.push(Object.assign({}, b, { p: cut, cut: true, full: b.p }));
      }
      return list;
    }, []);
    return { center:center, radius:radius, buildings:buildings, selected:selected, primary:primary, sofyino:sofyino, displayRoads:thumbnail ? [] : straightRoads(data.roads || [],8), green:data.green||[], water:data.water||[] };
  }
  if (typeof module === 'object' && module.exports) { module.exports = {prepare:prepare}; return; }
  (host.AS = host.AS || {}).ObjectOrbitScene = function (T, own, data, thumbnail, roofAssets, lean) {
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
    // Центр площади: среднее вершин сдвигалось туда, где на контуре больше углов.
    function middleOf(ps){
      var sum=0,x=0,y=0,o=ps[0];
      ps.forEach(function(p,i){var q=ps[(i+1)%ps.length],ax=p[0]-o[0],ay=p[1]-o[1],bx=q[0]-o[0],by=q[1]-o[1],k=ax*by-bx*ay;sum+=k;x+=(ax+bx)*k;y+=(ay+by)*k;});
      return{x:o[0]+x/(3*sum),y:o[1]+y/(3*sum)};
    }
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
    // Высота букв названия, ниже которой берём надпись крупнее, и ниже которой крыша для надписи мала (доли радиуса).
    var LETTERS=.05, TINY=.031;
    function roofMark(b,meta,limit,local){
      var frame=roofFrame(b.p),c=local?centroid(b.p):middleOf(b.p);
      var marks=!local&&meta.roofMarks||[{file:meta.roofAsset,aspect:meta.roofAspect,name:.4,city:true}];
      var list=marks.map(function(m){
        var placement=fitRoofMark(frame,[c.x,c.y],m.aspect,limit);
        return {file:m.file,point:placement.point,angle:frame.angle,width:placement.width,height:placement.width/m.aspect,letters:placement.width/m.aspect*m.name,city:m.city,stack:m.stack};
      });
      var big=LETTERS*model.radius,largest=list.reduce(function(a,q){return q.letters>a.letters?q:a;});
      // по порядку: в строку с городом, в две строки с городом, самая крупная (с городом, если она почти такая же)
      return list.filter(function(q){return q.city&&!q.stack&&q.letters>=big;})[0]
        ||list.filter(function(q){return q.city&&q.letters>=big;})[0]
        ||list.filter(function(q){return q.city&&q.letters>=largest.letters*.95;})[0]||largest;
    }
    // Надпись на свободной земле перед складом. Склад можно показать с любой длинной стороны, выбираем ту, где земля ближе.
    function groundMark(b,meta){
      var frame=roofFrame(b.p),c=centroid(b.p),R=model.radius,best=null;
      function free(p){
        return Math.hypot(p[0]-center.x,p[1]-center.y)<R-16&&!model.water.some(function(w){return inside(p,w);})
          &&!model.buildings.some(function(q){return inside(p,q.p)||q.p.some(function(a,i){return distanceToSegment(p,a,q.p[(i+1)%q.p.length])<7;});})
          &&!model.displayRoads.some(function(r){return r.p.some(function(a,i){var q=r.p[i+1];return q&&distanceToSegment(p,a,q)<r.w/2+3;});});
      }
      [.062,.054,.046].some(function(letters){
        return meta.roofMarks.some(function(m){
          var h=letters*R/m.name,w=h*m.aspect;
          if(w>R*1.05)return false;
          [frame.angle,frame.angle+Math.PI].forEach(function(angle){
            var cos=Math.cos(angle),sin=Math.sin(angle);
            for(var down=frame.spanV/2+h/2+14;down<R*1.2;down+=8)for(var n=0;n<15;n++){
              var side=(n%2?-1:1)*Math.ceil(n/2)*R*.06,cost=down+Math.abs(side)*.5+(side>frame.spanU/2-w/2-R*.11?R*.35:0);
              if(best&&best.cost<=cost)continue;
              var p=[c.x+sin*down+cos*side,c.y-cos*down+sin*side],ok=true;
              for(var i=-4;ok&&i<=4;i++)for(var j=-2;ok&&j<=2;j++){
                var dx=i/4*(w/2+6),dy=j/2*(h/2+5);ok=free([p[0]+cos*dx-sin*dy,p[1]+sin*dx+cos*dy]);
              }
              if(ok)best={file:m.file,point:p,angle:angle,width:w,height:h,letters:letters*R,ground:true,cost:cost};
            }
          });
          return !!best;
        });
      });
      return best;
    }
    function paintMark(root,mark,y,options,local){
      var t=texture(new T.TextureLoader().load(new URL(mark.file,roofAssets).href,own.loaded));t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;
      var m=material(new T.MeshBasicMaterial(Object.assign({map:t,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1},options)));
      var q=position(mark.point,local),group=new T.Group();group.position.set(q[0],y,-q[1]);group.rotation.y=mark.angle;root.add(group);
      var logo=mesh(group,new T.PlaneGeometry(mark.width/100,mark.height/100),m,0,0,0,false);logo.rotation.x=-Math.PI/2;
    }
    function roofBrand(root,b,local){
      var meta=data.warehouses[b.warehouseId];if(!meta)return;
      var selected=b.warehouseId===data.selectedWarehouse,mark;
      if (selected && b!==model.primary) return;
      if (model.sofyino) {
        // Preserve the approved marks on Sofyino's two surveyed roof sectors.
        var ps=b.p,c=centroid(ps),edges=ps.map(function (p,i) { var q=ps[(i+1)%ps.length]; return Math.hypot(q[0]-p[0],q[1]-p[1]); });
        var width=Math.min(selected?140:90,Math.max.apply(null,edges)*(selected ? .72 : .48),Math.min.apply(null,edges)*.8);
        mark={file:meta.roofAsset,point:[c.x,c.y],angle:longestRoofEdge(ps),width:width,height:width/meta.roofAspect};
      } else {
        mark=roofMark(b,meta,selected?Math.max(140,local?0:model.radius*.5):90,local);
        if(selected&&!local&&meta.roofMarks&&mark.letters<TINY*model.radius)mark=groundMark(b,meta)||mark;
      }
      if (!(mark.width>0)) return;
      if(mark.ground)paintMark(root,mark,.006,{color:'#2d3747'});
      else paintMark(root,mark,height(b)/100+.008,{opacity:selected?1:.65},local);
      return mark;
    }
    // Schematic roof construction adds architectural cues inside the measured
    // footprint. These are surface details, not surveyed rooftop equipment.
    var skylightFrame=standard('#313c4b'),roofGlass=standard('#7c8b9c',{roughness:.48,metalness:.08});
    function roofDetails(root,b,local,mark){
      var c=centroid(b.p),axis=[1,0],longest=0;
      b.p.forEach(function(p,i){var q=b.p[(i+1)%b.p.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy);if(len>longest){longest=len;axis=[dx/len,dy/len];}});
      var side=[-axis[1],axis[0]],us=b.p.map(function(p){return(p[0]-c.x)*axis[0]+(p[1]-c.y)*axis[1];}),vs=b.p.map(function(p){return(p[0]-c.x)*side[0]+(p[1]-c.y)*side[1];});
      var spanU=Math.max.apply(null,us)-Math.min.apply(null,us),spanV=Math.max.apply(null,vs)-Math.min.apply(null,vs);
      if (b.p.length !== 4 || spanV < 28 || spanU < 35) return;
      var rows=Math.max(2,Math.floor(spanU/45)),count=rows*2;
      var bases=new T.InstancedMesh(geometry(new T.BoxGeometry(.105,.012,.19)),skylightFrame,count),tops=new T.InstancedMesh(geometry(new T.BoxGeometry(.085,.004,.165)),roofGlass,count),dummy=new T.Object3D(),at=0;
      [-1,1].forEach(function(sign){for(var i=0;i<rows;i++){var u=((i+.5)/rows-.5)*spanU*.75,v=sign*spanV*.31,p=[c.x+axis[0]*u+side[0]*v,c.y+axis[1]*u+side[1]*v],q=position(p,local);dummy.scale.setScalar((b.limit&&[[0,0],[12,0],[-12,0],[0,12],[0,-12]].some(function(d){return !inside([p[0]+d[0],p[1]+d[1]],b.limit);}))||(mark&&!local&&!mark.ground&&onMark(p,mark,11))?0:1);dummy.position.set(q[0],height(b)/100+.008,-q[1]);dummy.rotation.y=Math.atan2(side[1],side[0]);dummy.updateMatrix();bases.setMatrixAt(at,dummy.matrix);dummy.position.y+=.009;dummy.updateMatrix();tops.setMatrixAt(at,dummy.matrix);at++;}});
      bases.castShadow=true;bases.receiveShadow=tops.receiveShadow=true;root.add(bases,tops);
    }
    var doorMaterial=standard('#738091',{side:T.DoubleSide}),awningMaterial=standard('#353f4e');
    function facadeDetails(root,b,local){
      var area=0,places=[];b.p.forEach(function(p,i){var q=b.p[(i+1)%b.p.length];area+=p[0]*q[1]-q[0]*p[1];});var sign=area>0?1:-1;
      b.p.forEach(function(p,i){var q=b.p[(i+1)%b.p.length],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy),count=Math.floor(len/17);for(var j=0;j<count;j++){var t=(j+.5)/count;places.push({p:[p[0]+dx*t,p[1]+dy*t],angle:Math.atan2(dy,dx),nx:sign*dy/len,nz:sign*dx/len});}});
      if(!places.length)return;
      var doors=new T.InstancedMesh(geometry(new T.PlaneGeometry(.055,.125)),doorMaterial,places.length),awnings=new T.InstancedMesh(geometry(new T.BoxGeometry(.07,.012,.045)),awningMaterial,places.length),dummy=new T.Object3D();
      places.forEach(function(d,i){var p=position(d.p,local);dummy.position.set(p[0]+d.nx*.003,.065,-p[1]+d.nz*.003);dummy.rotation.y=d.angle;dummy.updateMatrix();doors.setMatrixAt(i,dummy.matrix);dummy.position.y=.139;dummy.position.x+=d.nx*.012;dummy.position.z+=d.nz*.012;dummy.updateMatrix();awnings.setMatrixAt(i,dummy.matrix);});
      doors.userData.facade=awnings.userData.facade=true;doors.receiveShadow=awnings.receiveShadow=true;awnings.castShadow=true;root.add(doors,awnings);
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
    var ordinary=[],primaryMark=null;model.buildings.forEach(function(b){
      if(!b.wh)return;
      var selected=b.warehouseId===data.selectedWarehouse;
      var o=mesh(buildings,extrude(b),selected?[selectedRoof,selectedWall]:[roof,wall]);o.userData.osmId=b.osmId;o.userData.warehouseId=b.warehouseId;
      var mark=roofBrand(buildings,b);if(b===model.primary)primaryMark=mark;
      roofDetails(buildings,b,undefined,mark);facadeDetails(buildings,b);
    });
    var labelAngle=primaryMark?primaryMark.angle:longestRoofEdge(model.primary.p),facing=labelAngle+(lean||0);
    var views=[0,-8,8].map(function(a){a=facing+a*Math.PI/180;return{cos:Math.cos(a),sin:Math.sin(a)};});   // покой и края покачивания
    model.buildings=clearNotch(model.buildings);
    model.buildings.forEach(function(b){
      if(b.wh)return;
      if(area(b)/2>5000){   // крупные соседние склады — с такой же крышей
        mesh(buildings,extrude(b),[roof,b.cut?ordinaryWall:wall]);
        roofDetails(buildings,b.cut?Object.assign({},b,{p:b.full,limit:b.p}):b);
      }else ordinary.push(extrude(b));
    });
    var merged=combine(ordinary);if(merged)mesh(buildings,merged,ordinaryWall);
    decorate();
    // Дома не закрывают зазор выреза: слева крыша не выходит за край круга больше чем на 4 px (круг — 323 px в радиусе).
    // Крыша высотой h на экране сдвинута вглубь на h / tan 34°. Выступ срезаем по кругу или по краю карточки,
    // смотря где потеря меньше. Небольшой дом, от которого осталось меньше двух третей, убираем.
    function clearNotch(list) {
      var R = model.radius, reach = R + R * 4 / 323;
      return list.reduce(function (out, b) {
        var h = height(b) / Math.tan(34 * Math.PI / 180), ps = b.p;
        if (!b.wh) views.forEach(function (v) {
          function beside(p) { return (p[0] - center.x) * v.cos + (p[1] - center.y) * v.sin + .7 * R; }
          var c = { x: center.x + v.sin * h, y: center.y - v.cos * h };
          if (!clipBy(ps, function (p) { return -beside(p); }).some(function (p) { return Math.hypot(p[0] - c.x, p[1] - c.y) > reach; })) return;
          var round = clipToCircle(ps, c, reach), straight = clipBy(ps, beside);
          ps = area({ p: round }) > area({ p: straight }) ? round : straight;
        });
        if (ps === b.p) out.push(b);
        else if (solid(ps, b) && (area(b) > 3000 || area({ p: ps }) > area(b) * .66)) out.push(Object.assign({}, b, { p: ps, cut: true, full: b.full || b.p }));
        return out;
      }, []);
    }
    // Условное заполнение: деревья и фуры. Места постоянные, дороги, здания и вода не заняты.
    function decorate() {
      var rnd = seeded(20261201), R = model.radius, cell = 60, grid = new Map();
      function keys(x0, y0, x1, y1, add) {
        for (var x = Math.floor(x0 / cell); x <= Math.floor(x1 / cell); x++) for (var y = Math.floor(y0 / cell); y <= Math.floor(y1 / cell); y++) add(x + ':' + y);
      }
      function index(type, a, b, extra) {
        var item = { type: type, a: a, b: b, extra: extra };
        keys(Math.min(a[0], b[0]) - 40, Math.min(a[1], b[1]) - 40, Math.max(a[0], b[0]) + 40, Math.max(a[1], b[1]) + 40, function (k) {
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(item);
        });
      }
      function fromCentre(p) { return Math.hypot(p[0] - center.x, p[1] - center.y); }
      model.displayRoads.forEach(function (r) { for (var i = 1; i < r.p.length; i++) if (Math.min(fromCentre(r.p[i - 1]), fromCentre(r.p[i])) < R + 900) { index('road', r.p[i - 1], r.p[i], r.w / 2); if (r.w >= 6) index('street', r.p[i - 1], r.p[i], r.w / 2); } });
      model.buildings.forEach(function (b) { var big = b.wh || area(b) / 2 > 5000; b.p.forEach(function (p, i) { index(big ? 'big' : 'wall', p, b.p[(i + 1) % b.p.length], 0); }); });
      // Ближайшие дорога и стена не дальше 40 м: этого хватает для всех отступов.
      function gaps(p) {
        var out = { road: 40, street: 40, wall: 40, big: 40 };
        (grid.get(Math.floor(p[0] / cell) + ':' + Math.floor(p[1] / cell)) || []).forEach(function (s) {
          var d = distanceToSegment(p, s.a, s.b) - s.extra;
          if (d < out[s.type]) out[s.type] = d;
          if (s.type === 'big' && d < out.wall) out.wall = d;
        });
        return out;
      }
      var plot = primaryMark && primaryMark.ground ? primaryMark : null;
      function covers(p) {
        if (!plot) return false;
        var dx = p[0] - plot.point[0], dy = p[1] - plot.point[1], cos = Math.cos(plot.angle), sin = Math.sin(plot.angle), along = dx * cos + dy * sin, up = dy * cos - dx * sin;
        return Math.abs(along) < plot.width / 2 + 22 && up < plot.height / 2 + 14 && up > -plot.height / 2 - 60;
      }
      function taken(p) { return covers(p) || model.water.some(function (w) { return inside(p, w); }) || model.buildings.some(function (b) { return inside(p, b.p); }); }
      var dummy = new T.Object3D(), tint = new T.Color();
      function instances(shape, surface, list, place, colour) {
        if (!list.length) return;
        var m = new T.InstancedMesh(geometry(shape), surface, list.length);
        list.forEach(function (item, i) {
          dummy.position.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
          place(item); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
          if (colour) { tint.set(colour(item)); m.setColorAt(i, tint); }
        });
        m.castShadow = m.receiveShadow = true; buildings.add(m);
      }

      (function trees() {
        var spots = [];
        function tree(p, size, road, wall) {
          if (fromCentre(p) > R - 11) return;
          var g = gaps(p);
          if (g.road < road || g.wall < wall || g.big < 34 || taken(p)) return;
          if (spots.some(function (s) { return Math.hypot(s.p[0] - p[0], s.p[1] - p[1]) < 8.5; })) return;
          spots.push({ p: p, size: size, turn: rnd() * 6.28, tone: Math.floor(rnd() * 4) });
        }
        // Леса на карте бывают больше половины круга: чем их больше, тем шире шаг посадки.
        var wood = 0, open = 0;
        for (var gx = center.x - R; gx < center.x + R; gx += 24) for (var gy = center.y - R; gy < center.y + R; gy += 24) {
          var at0 = [gx, gy];
          if (fromCentre(at0) > R) continue;
          if (model.green.some(function (g) { return inside(at0, g); })) wood += 576; else if (!taken(at0)) open += 576;
        }
        var step = Math.max(14, Math.min(24, Math.sqrt(wood / 800))), limit = Math.round(8 + open / 1e4 * .32);
        // деревья в минимум, чтобы не спорили с машинами: без посадок вдоль улиц и случайных групп, рощи в 7 раз реже
        var few = true;
        step *= 2.6;
        // 1) рощи на зелёных зонах карты
        model.green.forEach(function (zone) {
          var xs = zone.map(function (p) { return p[0]; }), ys = zone.map(function (p) { return p[1]; });
          var x0 = Math.max(Math.min.apply(null, xs), center.x - R), x1 = Math.min(Math.max.apply(null, xs), center.x + R);
          var y0 = Math.max(Math.min.apply(null, ys), center.y - R), y1 = Math.min(Math.max.apply(null, ys), center.y + R);
          for (var x = x0; x < x1; x += step) for (var y = y0; y < y1; y += step) {
            var p = [x + rnd() * step * .64, y + rnd() * step * .64];
            if (inside(p, zone)) tree(p, (.72 + rnd() * .5) * Math.sqrt(step / 14), 6, 8);
          }
        });
        // 2) посадки вдоль широких дорог
        if (!few) model.displayRoads.forEach(function (r) {
          if (r.w < 6) return;
          for (var i = 1; i < r.p.length; i++) {
            var a = r.p[i - 1], b = r.p[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (len < 30) continue;
            var ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, off = r.w / 2 + 10;
            for (var at = 12; at < len - 8; at += 25) {
              tree([a[0] + ux * at - uy * off, a[1] + uy * at + ux * off], .58 + rnd() * .18, 6.5, 10);
              tree([a[0] + ux * at + uy * off, a[1] + uy * at - ux * off], .58 + rnd() * .18, 6.5, 10);
            }
          }
        });
        // 3) группы на оставшихся пустых местах
        for (var tries = 0, groups = 0; !few && tries < 900 && groups < limit; tries++) {
          var turn = rnd() * 6.28, far = Math.sqrt(rnd()) * (R - 30), c = [center.x + Math.cos(turn) * far, center.y + Math.sin(turn) * far], free = gaps(c);
          if (free.wall < 34 || free.road < 22 || taken(c)) continue;
          if (spots.some(function (s) { return Math.hypot(s.p[0] - c[0], s.p[1] - c[1]) < 46; })) continue;
          groups++;
          for (var k = 0, count = 5 + Math.floor(rnd() * 8); k < count; k++) {
            var t = rnd() * 6.28, d = Math.sqrt(rnd()) * 27;
            tree([c[0] + Math.cos(t) * d, c[1] + Math.sin(t) * d], .68 + rnd() * .55, 8, 14);
          }
        }
        // кроны не закрывают зазор выреза
        spots = spots.filter(function (s) {
          return !views.some(function (v) {
            var dx = s.p[0] - center.x, dy = s.p[1] - center.y, x = dx * v.cos + dy * v.sin, y = dy * v.cos - dx * v.sin;
            return x < -.6 * R && Math.hypot(x, y + 28 * s.size) + 10 * s.size > R + R * 4 / 323;
          });
        });
        while (spots.length > 24) spots.splice(Math.floor(rnd() * spots.length), 1);   // деревья в минимум и в лесу
        var tones = ['#b4c0ce', '#9fadbf', '#c3ccd8', '#8c9cb0'];
        function stand(s, y) { var q = position(s.p); dummy.position.set(q[0], y, -q[1]); dummy.rotation.y = s.turn; }
        instances(new T.CylinderGeometry(.009, .014, .12, 5), standard('#78808b'), spots, function (s) { stand(s, .06 * s.size); dummy.scale.setScalar(s.size); });
        instances(new T.IcosahedronGeometry(.087, 1), standard('#ffffff', { flatShading: true }), spots,
          function (s) { stand(s, .19 * s.size); dummy.scale.set(s.size, s.size * 1.15, s.size); }, function (s) { return tones[s.tone]; });
      })();

      var docks = [], parkedTrucks = [];   // ворота нашего склада для подъезжающих фур; стоящие фуры
      (function trucks() {
        // фуры стоят прицепом к длинным стенам складов
        var parked = [];
        model.buildings.forEach(function (b) {
          if (!b.wh && area(b) / 2 < 5000 || height(b) < 17) return;   // у низких зданий прицеп был бы выше крыши
          var signed = b.p.reduce(function (sum, p, i) { var q = b.p[(i + 1) % b.p.length]; return sum + p[0] * q[1] - q[0] * p[1]; }, 0), s = signed > 0 ? 1 : -1;
          var longest = Math.max.apply(null, b.p.map(function (p, i) { var q = b.p[(i + 1) % b.p.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }));
          b.p.forEach(function (p, i) {
            var q = b.p[(i + 1) % b.p.length], dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
            if (len < Math.min(140, Math.max(36, longest * .45))) return;
            var nx = s * dy / len, ny = -s * dx / len;
            // за складом видна только кабина, а белый прицеп сливается с землёй
            if (ny * Math.cos(facing) - nx * Math.sin(facing) > .5) return;
            for (var at = 20; at < len - 16; at += 17) {
              if (rnd() < .3) continue;
              var c = [p[0] + dx * at / len + nx * 17, p[1] + dy * at / len + ny * 17];
              if (fromCentre(c) > R - 18 || gaps(c).wall < 9 || taken(c)) continue;
              parked.push({ p: c, a: Math.atan2(ny, nx), red: rnd() < .4, b: b });
            }
          });
        });
        parked = parked.reduce(function (kept, t) {
          if (!onRoad(t) && !hidden(t) && !kept.some(function (o) { return tight(t, o); })) kept.push(t);
          return kept;
        }, []);
        function ahead(t, along) { return [t.p[0] + Math.cos(t.a) * along, t.p[1] + Math.sin(t.a) * along]; }
        // фура не заезжает на улицу, дворовые проезды уже 6 м не считаем
        function onRoad(t) { return [-12, 0, 7, 14].some(function (d) { return gaps(ahead(t, d)).street < 4; }); }
        // Кабину (10,7 м) закрывает дом перед ней: остался бы торчащий над крышей кусок прицепа.
        function hidden(t) {
          var cab = ahead(t, 11);
          return model.buildings.some(function (b) {
            var far = (height(b) - 10.7) / Math.tan(34 * Math.PI / 180);
            if (far <= 0 || !b.p.some(function (p) { return Math.hypot(p[0] - cab[0], p[1] - cab[1]) < far + 400; })) return false;
            return views.some(function (v) {
              var end = [cab[0] + v.sin * far, cab[1] - v.cos * far];
              return inside(end, b.p) || b.p.some(function (p, i) { return segmentsMeet(cab, end, p, b.p[(i + 1) % b.p.length]); });
            });
          });
        }
        function turn(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
        function segmentsMeet(a, b, c, d) { return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0; }
        // Фуры (27,1 × 8,2 м) не стоят друг в друге, а в узком проезде не смотрят кабинами друг на друга.
        function tight(t, o) {
          var dx = o.p[0] - t.p[0], dy = o.p[1] - t.p[1];
          if (Math.hypot(dx, dy) > 60) return false;
          var along = dx * Math.cos(t.a) + dy * Math.sin(t.a), across = Math.abs(dy * Math.cos(t.a) - dx * Math.sin(t.a));
          if (Math.cos(t.a - o.a) < -.7 && along > 0 && along < 28 && across < 24) return true;
          return ![t.a, t.a + Math.PI / 2, o.a, o.a + Math.PI / 2].some(function (axis) {   // есть ось, на которой они разделены
            function span(q) {
              var m = ahead(q, .55), c = Math.cos(q.a - axis), s = Math.sin(q.a - axis);
              return { at: m[0] * Math.cos(axis) + m[1] * Math.sin(axis), half: Math.abs(c) * 13.55 + Math.abs(s) * 4.1 };
            }
            var one = span(t), two = span(o);
            return Math.abs(one.at - two.at) > one.half + two.half + 1.5;
          });
        }
        // 2–3 ворота нашего склада со свободным двором отдаются под разгрузку; стоящие там и рядом фуры убираем
        (function () {
          function yardFree(t, deep) {
            var nx = Math.cos(t.a), ny = Math.sin(t.a);
            for (var out = 22; out <= deep; out += 6) for (var side = -14; side <= 14; side += 14) {
              var q = [t.p[0] + nx * out - ny * side, t.p[1] + ny * out + nx * side];
              if (fromCentre(q) > R - 26 || taken(q) || gaps(q).big < 8) return false;
              if (parked.some(function (o) { return o !== t && Math.hypot(o.p[0] - t.p[0], o.p[1] - t.p[1]) > 26 && Math.hypot(o.p[0] - q[0], o.p[1] - q[1]) < 18; })) return false;
            }
            return true;
          }
          var mine = parked.filter(function (t) { return t.b === model.primary && yardFree(t, 86); });
          if (!mine.length) mine = parked.filter(function (t) { return t.b === model.primary && yardFree(t, 64); });
          mine.sort(function (u, v) { return fromCentre(u.p) - fromCentre(v.p); });
          mine.forEach(function (t) { if (docks.length < 3 && docks.every(function (d) { return Math.hypot(d.p[0] - t.p[0], d.p[1] - t.p[1]) > 52; })) docks.push(t); });
          parked = parked.filter(function (o) { return !docks.some(function (d) { return Math.hypot(o.p[0] - d.p[0], o.p[1] - d.p[1]) < 26; }); });
        })();
        parkedTrucks = parked;
        function park(item, along, y) { var q = position([item.p[0] + Math.cos(item.a) * along, item.p[1] + Math.sin(item.a) * along]); dummy.position.set(q[0], y, -q[1]); dummy.rotation.y = item.a; }
        instances(new T.BoxGeometry(.2, .12, .082), standard('#f6f8fb', { roughness: .7 }), parked, function (t) { park(t, -3, .078); });
        instances(new T.BoxGeometry(.062, .094, .076), standard('#ffffff', { roughness: .6 }), parked, function (t) { park(t, 11, .06); }, function (t) { return t.red ? '#c41718' : '#39424f'; });
      })();

      // Машины едут по улицам. Ездят по сети улиц: на перекрёстке выбирают
      // дорогу, в тупике разворачиваются, плавно исчезают только за краем круга или у выреза под карточкой.
      (function cars() {
        var Rc = R - 16, CAR = Math.max(.8, Math.min(2.2, 2.2 * R / 580));   // на экране как на Софьино (круг 580 м, ×2,2)
        var LANE = Math.max(1, CAR / 1.55), FADE = 16;
        function dist(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
        function unit(a, b) { var L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; }
        function clipSeg(a, b) {   // часть отрезка внутри круга Rc
          var dx = b[0] - a[0], dy = b[1] - a[1], fx = a[0] - center.x, fy = a[1] - center.y;
          var A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - Rc * Rc, D = B * B - 4 * A * C;
          if (A < 1e-6 || D <= 0) return null;
          var q = Math.sqrt(D), t0 = Math.max(0, (-B - q) / (2 * A)), t1 = Math.min(1, (-B + q) / (2 * A));
          if (t1 - t0 < 1e-4) return null;
          return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
        }
        function cutZone(p) {   // зазор выреза под карточкой: как у деревьев
          var dx = p[0] - center.x, dy = p[1] - center.y;
          return views.some(function (v) { var u = dx * v.cos + dy * v.sin, w = dy * v.cos - dx * v.sin; return u < -.6 * R && Math.hypot(u, w + 8) + 10 > R + R * 4 / 323; });
        }
        // сеть улиц от 7 м; длинные прямые режем по 30 м, чтобы узлы были и у выреза
        var byKey, nodes, inner, entries;
        function node(p) {
          var k = Math.round(p[0]) + ':' + Math.round(p[1]), n = byKey.get(k);
          if (!n) { n = { p: p, e: [], id: nodes.length, exit: fromCentre(p) > Rc - 1.5 || cutZone(p) }; byKey.set(k, n); nodes.push(n); }
          return n;
        }
        // дворовый проезд занят стоящей фурой или двором разгрузки
        function busy(a, b) {
          for (var t = 0; t <= 1; t += .2) {
            var x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
            if (parkedTrucks.some(function (o) { return Math.hypot(o.p[0] - Math.cos(o.a) - x, o.p[1] - Math.sin(o.a) - y) < 18; })) return true;
            if (docks.some(function (d) { return Math.hypot(d.p[0] + Math.cos(d.a) * 40 - x, d.p[1] + Math.sin(d.a) * 40 - y) < 48; })) return true;
          }
          return false;
        }
        // кусок дороги проходит под зданием (проезд в карте под навесом или сквозь цех) — машины там не ездят
        function underRoof(a, b, w) {
          var u = unit(a, b), off = (w < 6 ? 2.6 : Math.max(3.6, w / 4)) * LANE;
          for (var t = 0; t <= 1; t += .2) for (var k = -1; k <= 1; k++) {
            var x = a[0] + (b[0] - a[0]) * t + u[1] * off * k, y = a[1] + (b[1] - a[1]) * t - u[0] * off * k;
            if (model.buildings.some(function (bd) { return inside([x, y], bd.p); })) return true;
          }
          return false;
        }
        function build(minW) {
          byKey = new Map(); nodes = []; inner = []; entries = [];
          model.displayRoads.forEach(function (r) {
            if (r.w < minW) return;
            for (var i = 1; i < r.p.length; i++) {
              var seg = clipSeg(r.p[i - 1], r.p[i]);
              if (!seg) continue;
              var parts = Math.max(1, Math.ceil(dist(seg[0], seg[1]) / 30)), prev = node(seg[0]);
              for (var j = 1; j <= parts; j++) {
                var q = j === parts ? seg[1] : [seg[0][0] + (seg[1][0] - seg[0][0]) * j / parts, seg[0][1] + (seg[1][1] - seg[0][1]) * j / parts];
                var v = node(q), L = dist(prev.p, q);
                if (v !== prev && L >= .5 && !(prev.exit && v.exit) && !(r.w < 7 && busy(prev.p, q)) && !underRoof(prev.p, q, r.w)) { prev.e.push({ from: prev, to: v, L: L, w: r.w }); v.e.push({ from: v, to: prev, L: L, w: r.w }); }
                prev = v;
              }
            }
          });
          nodes.forEach(function (n) { n.e.forEach(function (e) { if (!e.from.exit) inner.push(e); }); if (n.exit && n.e.length) entries.push(n); });
          return inner.reduce(function (sum, e) { return sum + e.L; }, 0) / 2;
        }
        var minW = 7;
        if (build(7) < 200) { minW = 4.5; build(4.5); }   // улиц от 7 м внутри круга почти нет (Чехов, Толбино)
        if (!inner.length) return;
        var palette = ['#2b2b2b', '#2b2b2b', '#2b2b2b', '#f4f4f4', '#f4f4f4', '#9a9a9a', '#c41718'];
        var COUNT = Math.min(16, Math.max(8, Math.round(inner.reduce(function (sum, e) { return sum + e.L; }, 0) / 2 / 150)));
        var list = [];
        for (var i = 0; i < COUNT; i++) {
          var e0 = inner[Math.floor(rnd() * inner.length)];
          list.push({ e: e0, s: rnd() * e0.L, speed: 10 + rnd() * 6, colour: palette[Math.floor(rnd() * palette.length)], prevOff: null, prevHead: null });
        }
        function offOf(e) { var u = unit(e.from.p, e.to.p), off = (e.w < 6 ? 2.6 : Math.max(3.6, e.w / 4)) * LANE; return [u[1] * off, -u[0] * off]; }   // справа по ходу
        function headOf(e) { var u = unit(e.from.p, e.to.p); return Math.atan2(u[1], u[0]); }
        // на узле: дальше прямо или в поворот (чаще по широкой улице), разворот только в тупике
        function next(c) {
          var at = c.e.to, back = c.e.from, opts = at.e.filter(function (e) { return e.to !== back; });
          if (!opts.length) opts = at.e;
          var h = headOf(c.e), total = 0, ws = opts.map(function (e) { var d = Math.cos(headOf(e) - h); var w = (1.25 + d) * (e.w / 7); total += w; return w; });
          var r = Math.random() * total;
          for (var i = 0; i < opts.length; i++) { r -= ws[i]; if (r <= 0) return opts[i]; }
          return opts[opts.length - 1];
        }
        function respawn(c) {
          var n = entries.length ? entries[Math.floor(Math.random() * entries.length)] : null, e = n && n.e[Math.floor(Math.random() * n.e.length)];
          if (!e) { e = inner[Math.floor(Math.random() * inner.length)]; }
          c.e = e; c.s = 0; c.prevOff = null; c.prevHead = null;
        }
        function advance(c, ds) {
          c.s += ds;
          var guard = 0;
          while (c.s >= c.e.L && guard++ < 20) {
            c.s -= c.e.L;
            if (c.e.to.exit) { respawn(c); return; }   // уехала за край — въезжает с другого края
            c.prevOff = offOf(c.e); c.prevHead = headOf(c.e);
            c.e = next(c);
          }
        }
        function poseOf(c) {
          var e = c.e, u = unit(e.from.p, e.to.p), base = [e.from.p[0] + u[0] * c.s, e.from.p[1] + u[1] * c.s];
          var off = offOf(e), head = headOf(e), k = Math.min(1, c.s / 12);
          if (c.prevOff && k < 1) {   // поворот: полоса и курс переходят плавно, без скачка
            off = [c.prevOff[0] + (off[0] - c.prevOff[0]) * k, c.prevOff[1] + (off[1] - c.prevOff[1]) * k];
            var d = Math.atan2(Math.sin(head - c.prevHead), Math.cos(head - c.prevHead)); head = c.prevHead + d * k;
          }
          var vis = 1;
          if (e.from.exit) vis = Math.min(vis, c.s / FADE);
          if (e.to.exit) vis = Math.min(vis, (e.L - c.s) / FADE);
          return { x: base[0] + off[0], y: base[1] + off[1], a: head, k: Math.max(0, Math.min(1, vis)) };
        }
        function inst(geo, mat, colour) {
          var m = new T.InstancedMesh(geometry(geo), mat, list.length);
          m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true;
          if (colour) list.forEach(function (c, i) { tint.set(colour(c)); m.setColorAt(i, tint); });
          buildings.add(m); return m;
        }
        var shadowGeo = new T.PlaneGeometry(.112 * CAR, .056 * CAR); shadowGeo.rotateX(-Math.PI / 2);
        var shade = inst(shadowGeo, material(new T.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: .14, depthWrite: false })));
        shade.receiveShadow = false;
        var body = inst(new T.BoxGeometry(.1 * CAR, .03 * CAR, .044 * CAR), standard('#ffffff', { roughness: .55 }), function (c) { return c.colour; });
        var cabin = inst(new T.BoxGeometry(.05 * CAR, .022 * CAR, .038 * CAR), standard('#ffffff', { roughness: .3 }), function (c) { return c.colour === '#f4f4f4' ? '#9da3a8' : '#1c1f22'; });
        var reduceQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
        var last = 0;
        function place(now) {
          var dt = last ? Math.min(.1, Math.max(0, (now - last) / 1000)) : 0; last = now;
          if (reduceQ.matches) dt = 0;
          // не наезжать на впереди идущую машину той же полосы
          list.forEach(function (c) {
            var v = c.speed;
            list.forEach(function (o) { if (o !== c && o.e === c.e && o.s > c.s && o.s - c.s < 20) v = Math.min(v, o.speed * .95); });
            advance(c, v * dt);
          });
          list.forEach(function (c, i) {
            var p = poseOf(c), q = position([p.x, p.y]);
            [shade, body, cabin].forEach(function (m, j) {
              dummy.position.set(q[0] - (j === 2 ? Math.cos(p.a) * .008 * CAR : 0), j === 0 ? .0015 : (j === 1 ? .019 : .045) * CAR, -q[1] + (j === 2 ? Math.sin(p.a) * .008 * CAR : 0));
              dummy.rotation.set(0, p.a, 0); dummy.scale.setScalar(Math.max(.0001, p.k)); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
            });
          });
          shade.instanceMatrix.needsUpdate = body.instanceMatrix.needsUpdate = cabin.instanceMatrix.needsUpdate = true;
        }
        place(0);
        body.onBeforeRender = function () { place(performance.now()); };
      })();

      // Фуры подъезжают к нашему складу: по улице во двор, задом к воротам, разгрузка паллет, выезд.
      if (docks.length) (function deliveries() {
        var Rc = R - 16, CAR = Math.max(.8, Math.min(2.2, 2.2 * R / 580));   // на экране как на Софьино (круг 580 м, ×2,2)
        var LANE = Math.max(1, CAR / 1.55);
        function dist(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
        function clipSeg(a, b) {
          var dx = b[0] - a[0], dy = b[1] - a[1], fx = a[0] - center.x, fy = a[1] - center.y;
          var A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - Rc * Rc, D = B * B - 4 * A * C;
          if (A < 1e-6 || D <= 0) return null;
          var q = Math.sqrt(D), t0 = Math.max(0, (-B - q) / (2 * A)), t1 = Math.min(1, (-B + q) / (2 * A));
          if (t1 - t0 < 1e-4) return null;
          return [[a[0] + dx * t0, a[1] + dy * t0], [a[0] + dx * t1, a[1] + dy * t1]];
        }
        // граф улиц и дворовых проездов (5 м — дороже: фуры предпочитают улицы) внутри круга
        var byKey = new Map(), nodes = [];
        function node(p) {
          var k = Math.round(p[0]) + ':' + Math.round(p[1]), n = byKey.get(k);
          if (!n) { n = { p: p, e: [], id: nodes.length }; byKey.set(k, n); nodes.push(n); }
          return n;
        }
        model.displayRoads.forEach(function (r) {
          if (r.w < 4.5) return;
          for (var i = 1; i < r.p.length; i++) {
            var seg = clipSeg(r.p[i - 1], r.p[i]);
            if (!seg) continue;
            // длинные прямые хранятся двумя точками: режем по 40 м, чтобы у любого двора был узел рядом
            var L0 = dist(seg[0], seg[1]), parts = Math.max(1, Math.ceil(L0 / 40)), prevN = node(seg[0]);
            for (var j = 1; j <= parts; j++) {
              var q = j === parts ? seg[1] : [seg[0][0] + (seg[1][0] - seg[0][0]) * j / parts, seg[0][1] + (seg[1][1] - seg[0][1]) * j / parts];
              var v = node(q), L = dist(prevN.p, q);
              var cost = L * (r.w < 6 ? 2.5 : 1);
              if (hiddenByCut((prevN.p[0] + q[0]) / 2, (prevN.p[1] + q[1]) / 2)) { prevN = v; continue; }   // в зазоре выреза фуры не ездят
              if (v !== prevN && L >= .5) { prevN.e.push({ to: v, L: cost, w: r.w }); v.e.push({ to: prevN, L: cost, w: r.w }); }
              prevN = v;
            }
          }
        });
        if (!nodes.length) return;
        function paths(src) {
          var d = nodes.map(function () { return Infinity; }), prev = nodes.map(function () { return null; }), done = nodes.map(function () { return false; });
          d[src.id] = 0;
          for (;;) {
            var best = -1;
            for (var i = 0; i < nodes.length; i++) if (!done[i] && d[i] < Infinity && (best < 0 || d[i] < d[best])) best = i;
            if (best < 0) break;
            done[best] = true;
            nodes[best].e.forEach(function (e) { var nd = d[best] + e.L; if (nd < d[e.to.id]) { d[e.to.id] = nd; prev[e.to.id] = { n: nodes[best], w: e.w }; } });
          }
          return { d: d, prev: prev };
        }
        function bez(P0, P1, P2, P3, n) {
          var out = [];
          for (var i = 0; i <= n; i++) {
            var t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
            out.push([a * P0[0] + b * P1[0] + c * P2[0] + d * P3[0], a * P0[1] + b * P1[1] + c * P2[1] + d * P3[1]]);
          }
          return out;
        }
        function add(p, v, k) { return [p[0] + v[0] * k, p[1] + v[1] * k]; }
        function unit(a, b) { var L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; }
        // полоса справа по ходу движения
        function lane(pts, ws) {
          return pts.map(function (p, i) {
            var a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], u = unit(a, b);
            var w = ws[Math.min(ws.length - 1, Math.max(0, i - 1))], off = w < 6 ? 0 : Math.max(3.6, w / 4) * LANE;   // в проезде 5 м — по середине
            return [p[0] + u[1] * off, p[1] - u[0] * off];
          });
        }
        function hiddenByCut(x, y) {
          var dx = x - center.x, dy = y - center.y;
          return views.some(function (v) { var u = dx * v.cos + dy * v.sin, w = dy * v.cos - dx * v.sin; return u < -.6 * R && Math.hypot(u, w + 10) + 14 > R + R * 4 / 323; });
        }
        // путь во дворе не задевает здания; у своих ворот (keep) можно ближе
        function clear(pts, keep) {
          return pts.every(function (q) {
            if (fromCentre(q) > R - 20 || taken(q)) return false;
            if (keep && dist(q, keep) < 40) return true;
            var g = gaps(q);
            return g.big > 7 && g.wall > 5;
          });
        }
        function leg(pts, mode, speed) {
          var cum = [0];
          for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
          var len = cum[cum.length - 1];
          // road — ровно; in — тормозит к концу; out — разгоняется; back — задом, плавно
          var dur = mode === 'in' || mode === 'out' ? 2 * len / speed : len / speed;
          return { pts: pts, cum: cum, len: len, mode: mode, dur: Math.max(.4, dur) };
        }
        var trips = [], why = [];
        // углы нашего склада, отодвинутые на 45 м наружу: через них фура объезжает склад
        var mid = model.primary.p.reduce(function (c, p) { return [c[0] + p[0] / model.primary.p.length, c[1] + p[1] / model.primary.p.length]; }, [0, 0]);
        var corners = model.primary.p.map(function (p) { return add(p, unit(mid, p), 45); }).filter(function (W) { return clear([W], null); });
        docks.forEach(function (dock, di) {
          var n = [Math.cos(dock.a), Math.sin(dock.a)], tw = [-n[1], n[0]];
          var wall = add(dock.p, n, -17), D = add(dock.p, n, 19);   // фура встаёт в 23 м от стены: паллеты видны в пути
          var found = null;
          [1, -1].some(function (side) {
            var A = add(add(D, n, 38), tw, 36 * side), h = [tw[0] * side, tw[1] * side];
            var back = bez(A, add(A, h, -24), add(D, n, 30), D, 30);
            if (!clear(back, D)) { why.push(di + ':' + side + ':back ' + back.filter(function (q) { return !clear([q], D); }).length); return false; }
            var cands = nodes.filter(function (m) { return m.e.length && dist(m.p, A) < 460; }).sort(function (u, v) { return dist(u.p, A) - dist(v.p, A); }).slice(0, 8);
            if (!cands.length) why.push(di + ':' + side + ': нет узлов');
            return cands.some(function (N) {
              var P = paths(N), entry = null;
              nodes.forEach(function (m) { if (fromCentre(m.p) > Rc - 1.5 && !hiddenByCut(m.p[0], m.p[1]) && P.d[m.id] < Infinity && (!entry || P.d[m.id] < P.d[entry.id])) entry = m; });
              if (!entry || P.d[entry.id] < 60) { why.push(di + ':' + side + ':N' + N.id + ' no-entry d=' + Math.round(dist(N.p, A))); return false; }
              var route = [entry.p], ws = [], m = entry;
              while (P.prev[m.id]) { ws.push(P.prev[m.id].w); m = P.prev[m.id].n; route.push(m.p); }
              var inLane = lane(route, ws), outLane = lane(route.slice().reverse(), ws.slice().reverse());
              var Nin = inLane[inLane.length - 1], din = unit(inLane[inLane.length - 2], Nin);
              var k1 = dist(Nin, A) / 3;
              var approach = bez(Nin, add(Nin, din, k1), add(A, h, -k1), A, 30);
              var Nout = outLane[0], dout = unit(Nout, outLane[1]), k2 = dist(D, Nout) / 3;
              var leave = bez(D, add(D, n, Math.max(34, k2)), add(Nout, dout, -k2), Nout, 30);
              if (!clear(approach, null)) corners.some(function (W) {
                var t = unit(Nin, A), a = dist(Nin, W) / 3, b = dist(W, A) / 3;
                var path = bez(Nin, add(Nin, din, a), add(W, t, -a), W, 24).concat(bez(W, add(W, t, b), add(A, h, -b), A, 24).slice(1));
                if (clear(path, null)) { approach = path; return true; }
                return false;
              });
              if (!clear(leave, D)) corners.some(function (W) {
                var t = unit(D, Nout), a = dist(D, W) / 3, b = dist(W, Nout) / 3;
                var path = bez(D, add(D, n, Math.max(34, a)), add(W, t, -a), W, 24).concat(bez(W, add(W, t, b), add(Nout, dout, -b), Nout, 24).slice(1));
                if (clear(path, D)) { leave = path; return true; }
                return false;
              });
              if (!clear(approach, null) || !clear(leave, D)) { why.push(di + ':' + side + ':N' + N.id + (clear(approach, null) ? '' : ' approach') + (clear(leave, D) ? '' : ' leave')); return false; }
              found = { legs: [leg(inLane, 'road', 20), leg(approach, 'in', 20), leg(back, 'back', 7), { mode: 'wait', dur: 8 }, leg(leave, 'out', 20), leg(outLane, 'road', 20)], D: D, n: n, wall: wall };
              return true;
            });
          });
          if (found) { found.T = found.legs.reduce(function (sum, l) { return sum + l.dur; }, 0) + 3; found.offset = di * 21; trips.push(found); }
        });
        if (!trips.length) return;

        var PAL = 6;
        function inst(geo, mat, count, colour) {
          var m = new T.InstancedMesh(geometry(geo), mat, count);
          m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true;
          if (colour) for (var i = 0; i < count; i++) { tint.set(colour(i)); m.setColorAt(i, tint); }
          buildings.add(m); return m;
        }
        var shGeo = new T.PlaneGeometry(.29, .1); shGeo.rotateX(-Math.PI / 2);
        var shade = inst(shGeo, material(new T.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: .14, depthWrite: false })), trips.length);
        shade.receiveShadow = false;
        var trailer = inst(new T.BoxGeometry(.2, .12, .082), standard('#f6f8fb', { roughness: .7 }), trips.length);
        var cab = inst(new T.BoxGeometry(.062, .094, .076), standard('#ffffff', { roughness: .6 }), trips.length, function (i) { return i % 2 ? '#c41718' : '#39424f'; });
        var pallet = inst(new T.BoxGeometry(.06, .045, .06), standard('#2d3747', { roughness: .8 }), trips.length * PAL);   // тёмные: на светлой земле видны
        var reduceQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
        var t0 = performance.now();
        function along(l, s) {
          var cum = l.cum, i = 1;
          while (i < cum.length - 1 && cum[i] < s) i++;
          var a = l.pts[i - 1], b = l.pts[i], L = cum[i] - cum[i - 1] || 1, f = Math.min(1, Math.max(0, (s - cum[i - 1]) / L));
          return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], u: unit(a, b) };
        }
        function set(m, i, x, y, z, a, k) {
          dummy.position.set(x, y, z); dummy.rotation.set(0, a, 0); dummy.scale.setScalar(Math.max(.0001, k)); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
        }
        function pose(t, now) {
          var docked = t.legs.slice(0, 3).reduce(function (sum, l) { return sum + l.dur; }, 0) + 4;
          var tau = reduceQ.matches ? docked : (((now - t0) / 1000 + t.offset) % t.T + t.T) % t.T;
          var p = null, head = 0, wait = -1, rest = tau;
          for (var i = 0; i < t.legs.length; i++) {
            var l = t.legs[i];
            if (rest > l.dur) { rest -= l.dur; continue; }
            if (l.mode === 'wait') { p = t.D; head = Math.atan2(t.n[1], t.n[0]); wait = rest; break; }
            var u = rest / l.dur, f = l.mode === 'road' ? u : l.mode === 'in' ? 1 - (1 - u) * (1 - u) : l.mode === 'out' ? u * u : u * u * (3 - 2 * u);
            var at = along(l, f * l.len);
            p = at.p; head = Math.atan2(at.u[1], at.u[0]) + (l.mode === 'back' ? Math.PI : 0);
            break;
          }
          if (!p) return { k: 0 };   // пауза за краем круга
          var k = Math.min(1, tau / .8, (t.T - 3 - tau) / .8);
          if (hiddenByCut(p[0], p[1])) k = 0;
          return { p: p, a: head, k: Math.max(0, k), wait: wait };
        }
        function place(now) {
          trips.forEach(function (t, i) {
            var s = pose(t, now), c = Math.cos(s.a || 0), sn = Math.sin(s.a || 0);
            t.state = s;
            if (!s.k) { [shade, trailer, cab].forEach(function (m) { set(m, i, 0, -1, 0, 0, 0); }); }
            else {
              var qt = position([s.p[0] - c * 3, s.p[1] - sn * 3]), qc = position([s.p[0] + c * 11, s.p[1] + sn * 11]), qs = position([s.p[0] + c * 3, s.p[1] + sn * 3]);
              set(shade, i, qs[0], .0015, -qs[1], s.a, s.k); set(trailer, i, qt[0], .078, -qt[1], s.a, s.k); set(cab, i, qc[0], .06, -qc[1], s.a, s.k);
            }
            // паллеты: из прицепа через двор в ворота, по одной
            for (var j = 0; j < PAL; j++) {
              var w = s.wait, st = .6 + j * .9, f = w < 0 || reduceQ.matches ? -1 : (w - st) / 2.2;   // цепочкой: в пути 2–3 паллеты
              if (!(f >= 0 && f <= 1)) { set(pallet, i * PAL + j, 0, -1, 0, 0, 0); continue; }
              var from = add(t.D, t.n, -13), to = add(t.wall, t.n, 1), e = f * f * (3 - 2 * f), q = position([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]);
              set(pallet, i * PAL + j, q[0], .0225, -q[1], Math.atan2(t.n[1], t.n[0]), f > .88 ? (1 - f) / .12 : f < .06 ? f / .06 : 1);
            }
          });
          [shade, trailer, cab, pallet].forEach(function (m) { m.instanceMatrix.needsUpdate = true; });
        }
        place(t0);
        trailer.onBeforeRender = function () { place(performance.now()); };
      })();
    }
    var sweepXs=model.selected.reduce(function(all,b){return all.concat(b.p.map(function(p){return(p[0]-center.x)/100;}));},[]);
    var roofPoints=roofCalloutPoints(model.primary.p,facing,primaryMark,model.radius/323,center,model.radius);
    var roofAnchors=roofPoints.map(function (p) {
      var point=position(p);
      return new T.Vector3(point[0], height(model.primary) / 100 + .014, -point[1]);
    });
    // контур главного склада на земле макета, [x, z] — для кольца вокруг него (object-orbit.js, RING_HUD)
    var primaryGround=model.primary.p.map(function (p) { var q=position(p); return [q[0], -q[1]]; });
    return {scene:scene,root:root,buildings:buildings,plate:plate,floor:floor,radius:radius,roofAnchors:roofAnchors,labelAngle:labelAngle,primary:primaryGround,sweep:[Math.min.apply(null,sweepXs)-.5,Math.max.apply(null,sweepXs)+.5]};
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
