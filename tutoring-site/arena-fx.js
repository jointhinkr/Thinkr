/* Thinkr Arena effects (Dec 24, 2026): Thinky, the dive, constellations, threads and sounds.
   Everything is drawn with code, so there is nothing to download. Every scene can be skipped with a tap or a key,
   nothing here runs while a Ranked clock is counting for longer than a blink, and "reduce motion" or Effects off turns it all off. */
(function(){
  var W=window,D=document,mq=W.matchMedia?matchMedia("(prefers-reduced-motion: reduce)"):{matches:false};
  function get(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function put(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  var can=(function(){try{return !!D.createElement("canvas").getContext("2d")}catch(e){return false}})();
  var pref=get("arenaFx"),sound=get("arenaSound")==="1",TAU=Math.PI*2;
  var GOLD=["#FFF1C2","#F5D98B","#E9C46A","#C89B3C"],COL={g:"#58D68D",b:"#F5D98B",x:"#7A7D92",l0:"#F5D98B",l1:"#8C99FF",l2:"#B795FF",l3:"#6FE0CC",bad:"#F07A6C"};
  function on(){return can&&!mq.matches&&pref!=="0"}
  function clamp(v,a,b){return v<a?a:v>b?b:v}
  function mix(a,b,p){return a+(b-a)*p}
  function eio(p){return p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2}
  function eo(p){return 1-Math.pow(1-p,3)}
  function back(p){var c=1.7;return 1+(c+1)*Math.pow(p-1,3)+c*Math.pow(p-1,2)}
  function rnd(a,b){return a+Math.random()*(b-a)}
  function hex(h,a){var n=parseInt(h.slice(1),16);return "rgba("+(n>>16)+","+(n>>8&255)+","+(n&255)+","+a+")"}

  /* ---------- the canvas on top of the page: only there while something is moving ---------- */
  var cv=null,cx=null,vw=0,vh=0,dpr=1,raf=0,last=0,parts=[],acts=[],scene=null,slow=0;
  function size(){vw=W.innerWidth||360;vh=W.innerHeight||640;dpr=Math.min(vw<700?1.5:2,W.devicePixelRatio||1)*(slow>20?.66:1);cv.width=Math.round(vw*dpr);cv.height=Math.round(vh*dpr);cv.style.width=vw+"px";cv.style.height=vh+"px"}
  function top(){
    if(!cv){cv=D.createElement("canvas");cv.className="afxtop";cv.setAttribute("aria-hidden","true");cx=cv.getContext("2d");W.addEventListener("resize",function(){if(cv.isConnected)size()});
      cv.addEventListener("pointerdown",function(e){if(!scene)return;scene.px=e.clientX;scene.dn={x:e.clientX,y:e.clientY,t:Date.now(),m:0}});
      cv.addEventListener("pointermove",function(e){if(!scene)return;if(scene.dn)scene.dn.m=Math.max(scene.dn.m,Math.abs(e.clientX-scene.dn.x));if(scene.dn||e.pointerType==="mouse")scene.px=e.clientX});
      cv.addEventListener("pointerup",function(){if(scene&&scene.dn&&scene.dn.m<12)skip();else if(scene)scene.dn=null});
      cv.addEventListener("pointercancel",function(){if(scene)scene.dn=null})}
    if(!cv.isConnected){D.body.appendChild(cv);size()}
    if(!raf){last=0;raf=requestAnimationFrame(tick)}
  }
  function skip(){if(scene)scene.t=scene.dur}
  D.addEventListener("keydown",function(e){if(!scene||e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==="ArrowLeft"||e.key==="ArrowRight"){scene.px=clamp((scene.px==null?vw/2:scene.px)+(e.key==="ArrowLeft"?-60:60),40,vw-40);e.preventDefault();return}if(e.key==="Tab"||e.key==="Shift")return;e.preventDefault();e.stopPropagation();skip()},true);
  D.addEventListener("visibilitychange",function(){if(D.hidden)skip()});
  function tick(now){
    raf=0;var dt=last?Math.min(.05,(now-last)/1000):.016;if(last&&now-last>30)slow++;last=now;
    cx.setTransform(dpr,0,0,dpr,0,0);cx.clearRect(0,0,vw,vh);cv.style.pointerEvents=scene?"auto":"none";
    var s=scene;
    if(s){s.t+=dt*1000;var p=clamp(s.t/s.dur,0,1);try{s.draw(cx,p,dt,s)}catch(e){p=1}if(p>=1){scene=null;cv.style.pointerEvents="none";s.ok()}}
    for(var i=acts.length-1;i>=0;i--){var a=acts[i];a.t+=dt*1000;var q=clamp((a.t-(a.wait||0))/a.dur,0,1);if(a.t>=(a.wait||0))a.draw(cx,q,dt);if(q>=1){acts.splice(i,1);if(a.done)a.done()}}
    sparks(cx,dt);
    if(scene||acts.length||parts.length)raf=requestAnimationFrame(tick);else if(cv.parentNode)cv.parentNode.removeChild(cv);
  }
  function play(dur,draw){return new Promise(function(ok){if(!on())return ok();if(scene){var o=scene;scene=null;o.ok()}scene={t:0,dur:dur,draw:draw,ok:ok,px:null};top();
    // if the browser stops drawing (a hidden tab), the game still goes on
    var me=scene;setTimeout(function(){if(scene===me){scene=null;if(cv)cv.style.pointerEvents="none";ok()}},dur+900)})}
  function act(dur,draw,wait,done){if(!on()){if(done)done();return}acts.push({t:0,dur:dur,draw:draw,wait:wait||0,done:done});top()}

  /* ---------- sparks: four-point Thinkr stars and dust ---------- */
  function star4(c,x,y,r,rot){c.save();c.translate(x,y);c.rotate(rot||0);c.beginPath();for(var i=0;i<8;i++){var a=i*Math.PI/4,q=i%2?r*.3:r;c[i?"lineTo":"moveTo"](Math.cos(a)*q,Math.sin(a)*q)}c.closePath();c.fill();c.restore()}
  function spark(o){if(parts.length<(vw<700?170:320))parts.push(o)}
  function sparks(c,dt){
    for(var i=parts.length-1;i>=0;i--){var p=parts[i];p.life-=dt;if(p.life<=0){parts.splice(i,1);continue}
      p.vy+=(p.g||0)*dt;p.vx*=1-(p.drag||0)*dt;p.vy*=1-(p.drag||0)*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.rot+=p.vr*dt;
      var a=clamp(p.life/p.max*1.6,0,1);c.globalAlpha=a;c.fillStyle=p.c;if(p.dot){c.beginPath();c.arc(p.x,p.y,p.r*a,0,TAU);c.fill()}else star4(c,p.x,p.y,p.r*(.4+.6*a),p.rot)}
    c.globalAlpha=1;
  }
  function burst(x,y,n,cols,pow){if(!on())return;cols=cols||GOLD;pow=pow||1;top();for(var i=0;i<n;i++){var a=Math.random()*TAU,v=rnd(60,300)*pow,l=rnd(.45,1);spark({x:x,y:y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,g:170,drag:1.6,r:rnd(2.5,8)*Math.sqrt(pow),rot:a,vr:rnd(-5,5),life:l,max:l,c:cols[i%cols.length],dot:i%3===0})}}
  function ring(x,y,r,col,dur,wait){act(dur||480,function(c,p){c.globalAlpha=1-p;c.strokeStyle=col;c.lineWidth=mix(5,.5,p);c.beginPath();c.arc(x,y,r*eo(p),0,TAU);c.stroke();c.globalAlpha=1},wait)}
  function mid(el){var r=el.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}}
  function glow(c,x,y,r,col,a){var g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,hex(col,a));g.addColorStop(1,hex(col,0));c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)}
  /* a tapered tail, thin at the oldest point: q[0] is the oldest */
  function ribbon(c,q,w,col,al){var n=q.length;if(n<2)return;var L=[],R=[],i;for(i=0;i<n;i++){var a=q[Math.max(0,i-1)],b=q[Math.min(n-1,i+1)],dx=b[0]-a[0],dy=b[1]-a[1],d=Math.sqrt(dx*dx+dy*dy)||1,h=w/2*i/(n-1);L.push([q[i][0]-dy/d*h,q[i][1]+dx/d*h]);R.push([q[i][0]+dy/d*h,q[i][1]-dx/d*h])}
    function side(P){for(var k=1;k<P.length;k++){var m=P[k-1],o=P[k];c.quadraticCurveTo(m[0],m[1],(m[0]+o[0])/2,(m[1]+o[1])/2)}c.lineTo(P[P.length-1][0],P[P.length-1][1])}
    var g=c.createLinearGradient(q[0][0],q[0][1],q[n-1][0],q[n-1][1]);g.addColorStop(0,hex(col,0));g.addColorStop(1,hex(col,.9));c.globalAlpha=al==null?1:al;c.fillStyle=g;c.beginPath();c.moveTo(q[0][0],q[0][1]);side(L);R.reverse();c.lineTo(R[0][0],R[0][1]);side(R);c.closePath();c.fill()}
  /* a comet that flies along a curve with a gold tail */
  function comet(a,b,o){o=o||{};if(!on()){if(o.done)o.done();return}var bx=(a.x+b.x)/2+(o.bend==null?rnd(-60,60):o.bend),by=Math.min(a.y,b.y)-(o.lift==null?50:o.lift),tail=[],col=o.col||"#F5D98B",r=o.r||6;
    act(o.dur||300,function(c,p){var e=o.ease?o.ease(p):p,q=1-e,x=q*q*a.x+2*q*e*bx+e*e*b.x,y=q*q*a.y+2*q*e*by+e*e*b.y;tail.push([x,y]);if(tail.length>(o.tail||9))tail.shift();
      ribbon(c,tail,r*1.8,col,.8);
      c.globalAlpha=1;glow(c,x,y,r*3.4,col,.55);c.fillStyle="#FFF8E1";star4(c,x,y,r*1.25,p*6)},o.wait,o.done)}

  /* ---------- Thinky, drawn as shapes so he can bend, dive and wave. s is his height in pixels ---------- */
  function thinky(c,x,y,s,o){
    o=o||{};var k=s/340,t=o.t||0,m=o.mood||"happy",sq=o.sq||0;c.save();c.translate(x,y);c.rotate(o.rot||0);c.scale(k*(1+sq*.5),k*(1-sq*.5));
    if(o.glow!==0){glow(c,0,-20,270,"#F5C04A",.34*(o.glow||1))}
    var G=c.createLinearGradient(0,-200,0,150);G.addColorStop(0,"#FFD784");G.addColorStop(.55,"#F3BA55");G.addColorStop(1,"#DE9A35");c.fillStyle=G;c.strokeStyle="#FFE9B0";c.lineWidth=5;c.lineJoin="round";
    function limb(px,py,len,w,a){c.save();c.translate(px,py);c.rotate(a);c.beginPath();if(c.roundRect)c.roundRect(-w/2,-w/2,w,len+w/2,w/2);else c.rect(-w/2,-w/2,w,len+w/2);c.fill();c.stroke();c.restore()}
    limb(-30,108,54,48,(o.legL||0)+.04);limb(30,108,54,48,(o.legR||0)-.04);
    limb(-52,4,78,40,o.armL==null?1.35:o.armL);limb(52,4,78,40,o.armR==null?-1.35:o.armR);
    c.beginPath();c.moveTo(-26,-176);c.quadraticCurveTo(0,-216,26,-176);c.bezierCurveTo(40,-146,52,-132,86,-124);c.bezierCurveTo(124,-114,130,-88,108,-66);c.bezierCurveTo(82,-40,62,-22,62,10);c.lineTo(63,112);c.quadraticCurveTo(62,130,44,130);c.lineTo(-44,130);c.quadraticCurveTo(-62,130,-63,112);c.lineTo(-62,10);c.bezierCurveTo(-62,-22,-82,-40,-108,-66);c.bezierCurveTo(-130,-88,-124,-114,-86,-124);c.bezierCurveTo(-52,-132,-40,-146,-26,-176);c.closePath();c.stroke();c.fill();
    var lx=(o.lx||0)*6,ly=(o.ly||0)*5,bl=m==="cheer"||m==="dizzy"?0:(t%3.6<.13?1:0);c.fillStyle="#2B2331";c.strokeStyle="#2B2331";c.lineWidth=6;c.lineCap="round";
    [-34,34].forEach(function(e){c.beginPath();if(m==="dizzy"){c.moveTo(e-9,-73);c.lineTo(e+9,-55);c.moveTo(e+9,-73);c.lineTo(e-9,-55);c.stroke()}else if(m==="cheer"){c.arc(e,-58,11,Math.PI*1.1,Math.PI*1.9);c.stroke()}else if(bl){c.moveTo(e-9,-63);c.lineTo(e+9,-63);c.stroke()}else{c.ellipse(e+lx,-64+ly,8,11,0,0,TAU);c.fill();c.fillStyle="#fff";c.beginPath();c.arc(e+lx+3,-68+ly,3,0,TAU);c.fill();c.fillStyle="#2B2331"}});
    c.fillStyle="rgba(240,122,108,.42)";[-56,56].forEach(function(e){c.beginPath();c.ellipse(e,-42,13,8,0,0,TAU);c.fill()});
    c.fillStyle="#2B2331";c.lineWidth=5;c.beginPath();if(m==="cheer"){c.arc(0,-48,15,0,Math.PI);c.fill()}else if(m==="oh"){c.ellipse(0,-42,7,9,0,0,TAU);c.fill()}else if(m==="dizzy"){c.moveTo(-14,-38);c.quadraticCurveTo(-7,-48,0,-38);c.quadraticCurveTo(7,-28,14,-38);c.stroke()}else if(m==="think"){c.moveTo(-4,-40);c.lineTo(12,-43);c.stroke()}else{c.arc(0,-52,13,.25,Math.PI-.25);c.stroke()}
    c.restore();
  }

  /* ---------- Thinky's corner: he watches the game and reacts. Tap him for a trick. ---------- */
  var bud=null;
  function buddy(host){
    if(bud&&bud.stop)bud.stop();bud=null;if(!can||!host)return;
    var b=D.createElement("button");b.type="button";b.className="abud";b.setAttribute("aria-label","Thinky");b.innerHTML='<canvas width="180" height="200" aria-hidden="true"></canvas><span class="abub" aria-live="polite"></span>';host.appendChild(b);
    var c2=b.firstChild,c=c2.getContext("2d"),t=0,mood="happy",until=0,trick=0,tk=0,lx=0,ly=0,r2=0,l2=0,seen=true,bt=0;
    function draw(){c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,90,100);var tp=tk?1-tk:0,hop=tk?Math.sin(tp*Math.PI)*(trick===1?18:12):0,rot=trick===0&&tk?eio(tp)*TAU:trick===2&&tk?Math.sin(tp*18)*.16:Math.sin(t*1.3)*.03,arm=mood==="cheer"?2.05+Math.sin(t*14)*.25:mood==="think"?.5:1.15+Math.sin(t*2)*.08;
      thinky(c,45,64-hop+Math.sin(t*2)*1.6,62,{t:t,mood:mood,rot:rot,armL:arm,armR:mood==="think"?-2.2:-arm,lx:lx,ly:ly,sq:tk&&trick===1?Math.sin(tp*TAU)*.14:0,glow:.8})}
    function loop(n){r2=0;if(!b.isConnected)return;var dt=l2?Math.min(.06,(n-l2)/1000):.016;l2=n;t+=dt;if(tk)tk=Math.max(0,tk-dt/.75);if(until&&Date.now()>until){until=0;mood="happy"}draw();if(on()&&seen&&!D.hidden)r2=requestAnimationFrame(loop)}
    function go(){if(!r2){l2=0;r2=requestAnimationFrame(loop)}}
    function say(x){var s=b.lastChild;clearTimeout(bt);s.textContent=x||"";s.classList.toggle("on",!!x);if(x)bt=setTimeout(function(){s.classList.remove("on")},2600)}
    function react(m,x,ms){mood=m;until=Date.now()+(ms||1700);if(on()){trick=m==="cheer"?1:2;tk=1;go()}else draw();if(x!==undefined)say(x)}
    var mv=function(e){var m=mid(b);lx=clamp((e.clientX-m.x)/260,-1,1);ly=clamp((e.clientY-m.y)/260,-1,1)};D.addEventListener("pointermove",mv,{passive:true});
    var vis=function(){if(!D.hidden)go()};D.addEventListener("visibilitychange",vis);
    var io=W.IntersectionObserver?new IntersectionObserver(function(es){seen=es[0].isIntersecting;if(seen)go()}):null;if(io)io.observe(b);
    b.onclick=function(){trick=(trick+1)%3;tk=on()?1:0;mood="cheer";until=Date.now()+900;go();var m=mid(b);burst(m.x,m.y,10);beep("tap")};
    draw();go();bud={el:b,react:react,say:say,stop:function(){D.removeEventListener("pointermove",mv);D.removeEventListener("visibilitychange",vis);if(io)io.disconnect();b.remove()}};
  }
  function react(m,x,ms){if(bud&&bud.el.isConnected)bud.react(m,x,ms)}

  /* ---------- the dive: Thinky dives head first from one Thinkrillion level to the next. Drag or use the arrows to steer into stardust. ---------- */
  var SEA=[["#0A1030","#142258"],["#150F3C","#33206E"],["#230E44","#5A2378"],["#2A1440","#8A5A2A"]];
  function sea(l){return SEA[l>=13?3:l>=11?2:l>=6?1:0]}
  function streaks(n){var a=[];for(var i=0;i<n;i++)a.push({x:Math.random(),y:Math.random(),d:Math.pow(Math.random(),1.6)});return a}
  function dive(o){ // {level, label, safe, first, streak} resolves with the stardust picked up
    var ls=streaks(vw&&vw<700||W.innerWidth<700?70:120),dust=[],got=0,tx=null,tr=[],i,dur=o.first?1500:1300;for(i=0;i<9;i++)dust.push({x:rnd(.18,.82),y:.75+i*.34,on:true});
    beep("dive");
    return play(dur,function(c,p,dt,s){
      var f=p<.12?p/.12:p>.84?(1-p)/.16:1,sp=Math.sin(Math.min(1,p*1.12)*Math.PI),A=sea(o.level),y0=p*3.1,cw=vw/2,x,y;
      c.globalAlpha=clamp(f,0,1);var g=c.createLinearGradient(0,0,0,vh);g.addColorStop(0,A[0]);g.addColorStop(1,A[1]);c.fillStyle=g;c.fillRect(0,0,vw,vh);
      if(o.level>=13)glow(c,cw,vh*1.05,vh*.7,"#F5C04A",.5*p);
      // stars rush up past him, near ones faster and longer
      c.lineCap="round";for(i=0;i<ls.length;i++){var l=ls[i];y=((l.y-p*(1.2+l.d*5))%1+1)%1*vh;var len=(3+l.d*140)*sp;c.globalAlpha=f*(.25+l.d*.6);c.strokeStyle=i%5?"#CFD6FF":"#F5D98B";c.lineWidth=.6+l.d*2.2;c.beginPath();c.moveTo(l.x*vw,y);c.lineTo(l.x*vw,y+len+1);c.stroke()}
      // the ring of the next level comes up to meet him
      var ry=mix(vh*1.35,vh*.6,eo(clamp((p-.38)/.46,0,1))),rw=Math.min(vw*.42,230)*mix(.7,1,p),hit=p>.8,rc=o.safe?"#6FE0CC":"#F5D98B";
      if(p>.38){c.globalAlpha=f;glow(c,cw,ry,rw*1.35,rc,.28);c.strokeStyle=rc;c.lineWidth=5;c.beginPath();c.ellipse(cw,ry,rw,rw*.24,0,Math.PI,TAU);c.stroke()}
      // Thinky
      if(tx==null)tx=cw;var want=s.px==null?cw+Math.sin(p*9)*vw*.05:s.px;if(p>.62)want=mix(want,cw,(p-.62)/.2>1?1:(p-.62)/.2);var ox=tx;tx+=(clamp(want,40,vw-40)-tx)*Math.min(1,dt*9);
      var ty=mix(-120,vh*.42,eo(clamp(p/.3,0,1)))+(p>.7?(p-.7)*vh*.62:0),h=clamp(vh*.2,110,170),tilt=clamp((tx-ox)/Math.max(dt,.001)/900,-.5,.5);
      tr.unshift([tx,ty]);if(tr.length>14)tr.pop();var tcol=o.streak>=10?"#B795FF":o.streak>=5?"#6FE0CC":"#F5D98B";
      ribbon(c,tr.map(function(q,k){return[q[0],q[1]-k*h*.16*sp-h*.2]}).reverse(),h*(.3+Math.min(o.streak||0,14)*.022),tcol,f*.6);
      for(i=0;i<dust.length;i++){var q=dust[i];if(!q.on)continue;x=q.x*vw;y=(q.y-y0)*vh+vh*.1;if(y<-20||y>vh+20)continue;c.globalAlpha=f;glow(c,x,y,22,"#F5D98B",.35);c.fillStyle="#FFF1C2";star4(c,x,y,9,p*7+i);if(Math.abs(x-tx)<h*.42&&Math.abs(y-ty)<h*.5&&p<.8){q.on=false;got++;burst(x,y,7,GOLD,.5);beep("dust",got)}}
      c.globalAlpha=f;thinky(c,tx,ty,h,{rot:Math.PI-tilt,mood:p>.75?"cheer":"oh",armL:.75+Math.sin(p*36)*.3,armR:-.75-Math.sin(p*36+1)*.3,legL:Math.sin(p*40)*.22,legR:-Math.sin(p*40)*.22,sq:-.16*sp,t:1});
      if(p>.38){c.globalAlpha=f;c.strokeStyle=rc;c.lineWidth=6;c.beginPath();c.ellipse(cw,ry,rw,rw*.24,0,0,Math.PI);c.stroke()}
      if(hit&&!s.hit){s.hit=1;burst(cw,ry,26,o.safe?["#6FE0CC","#C9FFF4","#F5D98B"]:GOLD,1.3);beep(o.safe?"safe":"land")}
      c.textAlign="center";c.fillStyle="#FFF8E1";var ta=clamp((p-.3)/.15,0,1)*f;c.globalAlpha=ta;c.font="800 "+clamp(vw*.1,38,72)+"px 'Bricolage Grotesque', Figtree, sans-serif";c.fillText(o.title||"Level "+o.level,cw,vh*.17);
      c.font="700 "+clamp(vw*.042,16,22)+"px Figtree, sans-serif";c.fillStyle=rc;c.fillText(o.label||"",cw,vh*.17+34);
      c.globalAlpha=f*.6;c.fillStyle="#CFD6FF";c.font="600 14px Figtree, sans-serif";c.fillText("Drag to steer. Tap to skip.",cw,vh-26);c.globalAlpha=1;
    }).then(function(){return got});
  }
  /* wrong answer: his light flickers, he tumbles and a safe ring (or a soft cloud of stars) catches him */
  function tumble(o){
    var ls=streaks(60);beep("miss");
    return play(1500,function(c,p,dt,s){var f=p<.1?p/.1:p>.86?(1-p)/.14:1,A=sea(o.level),i,cw=vw/2;c.globalAlpha=f*.96;var g=c.createLinearGradient(0,0,0,vh);g.addColorStop(0,"#07070D");g.addColorStop(1,A[0]);c.fillStyle=g;c.fillRect(0,0,vw,vh);
      for(i=0;i<ls.length;i++){var l=ls[i],y=((l.y-p*(.5+l.d*1.4))%1+1)%1*vh;c.globalAlpha=f*(.2+l.d*.4);c.fillStyle="#CFD6FF";c.beginPath();c.arc(l.x*vw,y,.6+l.d*1.4,0,TAU);c.fill()}
      var land=vh*.62,q=clamp(p/.55,0,1),bn=p>.55?Math.abs(Math.sin((p-.55)/.45*Math.PI*2))*Math.pow(1-(p-.55)/.45,1.6)*70:0,ty=q<1?mix(-90,land-60,q*q):land-60-bn,h=clamp(vh*.18,100,150),rc=o.bank?"#6FE0CC":"#8C99FF";
      c.globalAlpha=f;glow(c,cw,land,190,rc,.3);c.strokeStyle=rc;c.lineWidth=5;var dip=p>.55&&p<.75?Math.sin((p-.55)/.2*Math.PI)*16:0;c.beginPath();c.ellipse(cw,land+dip,150,34,0,0,TAU);c.stroke();
      thinky(c,cw+Math.sin(p*7)*16*(1-q),ty+dip,h,{rot:q<1?q*q*TAU*1.5+Math.PI:0,mood:q<1?"dizzy":p>.8?"happy":"dizzy",armL:q<1?2+Math.sin(p*50)*.5:1.2,armR:q<1?-2-Math.cos(p*50)*.5:-1.2,sq:dip/50,glow:q<1?.4+.4*Math.sin(p*60):1,t:1});
      if(q>=1&&!s.hit){s.hit=1;burst(cw,land,16,[rc,"#fff"],.8);beep("safe")}
      c.globalAlpha=f*clamp((p-.55)/.15,0,1);c.textAlign="center";c.fillStyle="#FFF8E1";c.font="800 "+clamp(vw*.075,28,46)+"px 'Bricolage Grotesque', Figtree, sans-serif";c.fillText(o.bank?"You kept "+Number(o.bank).toLocaleString():"Good run",cw,vh*.2);c.globalAlpha=1});
  }
  /* the win: he dives into the core and it lights up the whole page */
  function nova(){
    var ls=streaks(110),B=[];for(var i=0;i<64;i++)B.push({a:Math.random()*TAU,v:rnd(.35,1),r:rnd(5,16),c:GOLD[i%4]});beep("win");
    return play(3000,function(c,p,dt,s){var f=p<.05?p/.05:p>.9?(1-p)/.1:1,cw=vw/2,ch=vh*.52,i,a=clamp(p/.42,0,1),b=clamp((p-.42)/.58,0,1),R=Math.max(vw,vh);c.globalAlpha=f;var g=c.createLinearGradient(0,0,0,vh);g.addColorStop(0,"#160B2C");g.addColorStop(1,"#3A1F2C");c.fillStyle=g;c.fillRect(0,0,vw,vh);
      for(i=0;i<ls.length;i++){var l=ls[i],an=l.x*TAU,d0=(l.y+(b?b*.3:-a*.6)+2)%1,d=d0*R*.8,e=d+(6+l.d*60)*(b?.3:a);c.globalAlpha=f*(.2+l.d*.6);c.strokeStyle=i%3?"#CFD6FF":"#F5D98B";c.lineWidth=.6+l.d*1.8;c.beginPath();c.moveTo(cw+Math.cos(an)*d,ch+Math.sin(an)*d);c.lineTo(cw+Math.cos(an)*e,ch+Math.sin(an)*e);c.stroke()}
      c.globalAlpha=f;glow(c,cw,ch,b?mix(R*.95,R*.5,eo(b)):mix(50,190,a*a),"#F5C04A",b?mix(1,.42,b):.75);
      if(!b){thinky(c,cw+Math.sin(p*16)*30*(1-a),mix(-120,ch,a*a),mix(170,20,a*a*a),{rot:Math.PI,mood:"cheer",armL:.7,armR:-.7,t:1})}
      else{if(!s.hit){s.hit=1;burst(cw,ch,vw<700?90:150,GOLD,2.4);beep("boom")}
        for(i=0;i<3;i++){var q=clamp(b*1.5-i*.16,0,1);c.globalAlpha=f*(1-q);c.strokeStyle=GOLD[i];c.lineWidth=mix(14,1,q);c.beginPath();c.arc(cw,ch,R*.7*eo(q),0,TAU);c.stroke()}
        for(i=0;i<B.length;i++){var k=B[i],dd=eo(b)*k.v*R*.52;c.globalAlpha=f*(1-b*.5);c.fillStyle=k.c;star4(c,cw+Math.cos(k.a)*dd,ch+Math.sin(k.a)*dd+b*b*50,k.r*(1-b*.3),b*5+i)}
        var z=back(clamp(b*2.6,0,1));c.globalAlpha=f;thinky(c,cw,ch-Math.abs(Math.sin(b*12))*16*(1-b),clamp(vh*.27,150,230)*z,{mood:"cheer",armL:2.02+Math.sin(p*60)*.22,armR:-2.02-Math.sin(p*60)*.22,t:1});
        c.textAlign="center";c.fillStyle="#FFF1C2";c.globalAlpha=f*clamp(b*4-.6,0,1);c.font="800 "+clamp(vw*.105,38,92)+"px 'Bricolage Grotesque', Figtree, sans-serif";c.fillText("1 Thinkrillion",cw,vh*.22)}
      c.globalAlpha=1});
  }

  /* ---------- Terminal: the solved word leaves the board and becomes a constellation Thinky skates across ---------- */
  function constellation(els,word){
    var P=els.map(mid),n=P.length,far=[],span,i;if(!n)return Promise.resolve();beep("win");
    return play(2100,function(c,p){var f=p<.1?p/.1:p>.88?(1-p)/.12:1,cw=vw/2,a=back(clamp(p/.34,0,1)),i,x,y,pt=[];span=Math.min(vw*.84,n*84);c.globalAlpha=f*.9;var g=c.createLinearGradient(0,0,0,vh);g.addColorStop(0,"#0A0B1C");g.addColorStop(1,"#1D1640");c.fillStyle=g;c.fillRect(0,0,vw,vh);
      if(!far.length)far=streaks(70);for(i=0;i<far.length;i++){c.globalAlpha=f*(.25+.5*Math.abs(Math.sin(p*5+i)));c.fillStyle=i%4?"#CFD6FF":"#F5D98B";star4(c,far[i].x*vw,far[i].y*vh,1+far[i].d*3,0)}
      for(i=0;i<n;i++){var hx=cw-span/2+span*(n<2?.5:i/(n-1)),hy=vh*.42+((i%2)*2-1)*34+Math.sin(i*2.1)*18;pt.push([mix(P[i].x,hx,a),mix(P[i].y,hy,a)])}
      var L=clamp((p-.3)/.3,0,1)*(n-1);c.strokeStyle="#F5D98B";c.lineWidth=2.5;c.globalAlpha=f*.85;c.beginPath();for(i=0;i<=Math.min(Math.ceil(L),n-1);i++){x=pt[i][0];y=pt[i][1];if(i&&i>L){var q=L-(i-1);x=mix(pt[i-1][0],x,q);y=mix(pt[i-1][1],y,q)}c[i?"lineTo":"moveTo"](x,y)}c.stroke();
      for(i=0;i<n;i++){x=pt[i][0];y=pt[i][1];var lit=L>=i-.05&&p>.3;c.globalAlpha=f;glow(c,x,y,lit?44:24,lit?"#F5C04A":"#58D68D",.5);c.fillStyle=lit?"#FFF1C2":"#9fe2bf";star4(c,x,y,lit?15:10,p*2);c.textAlign="center";c.fillStyle="#FFF8E1";c.font="800 "+clamp(span/n*.5,18,34)+"px 'Bricolage Grotesque', Figtree, sans-serif";c.fillText(word[i]||"",x,y+(i%2?46:-24))}
      if(p>.3){var u=clamp((p-.3)/.5,0,1)*(n-1),k=Math.min(n-2,Math.floor(u)),w=u-k;if(n>1){x=mix(pt[k][0],pt[k+1][0],w);y=mix(pt[k][1],pt[k+1][1],w);thinky(c,x,y-58-Math.abs(Math.sin(u*Math.PI))*30,86,{mood:"cheer",rot:Math.sin(u*3)*.2,armL:2.2,armR:-2.2,t:1})}}
      c.globalAlpha=1}).then(function(){});
  }
  /* each letter answers in its own way: right spot lights up, wrong spot gets a ring, not in the word falls as dust */
  function reveal(els,marks){if(!on())return;els.forEach(function(el,i){setTimeout(function(){if(!el.isConnected)return;var m=mid(el),r=marks[i];if(r==="g"){burst(m.x,m.y,12,["#C9FFD9","#58D68D","#F5D98B"],.8);ring(m.x,m.y,m.w,COL.g)}else if(r==="b"){act(620,function(c,p){c.globalAlpha=1-p;c.fillStyle=COL.b;for(var k=0;k<3;k++){var a=p*7+k*TAU/3;star4(c,m.x+Math.cos(a)*m.w*.72,m.y+Math.sin(a)*m.w*.72,5,a)}c.globalAlpha=1})}else{top();for(var k=0;k<4;k++)spark({x:m.x+rnd(-12,12),y:m.y+m.h/2,vx:rnd(-14,14),vy:rnd(10,40),g:240,r:2.4,rot:0,vr:0,life:.55,max:.55,c:COL.x,dot:true})}beep(r==="g"?"right":r==="b"?"near":"dull",i)},i*120+250)})}

  /* ---------- Think Links: four tiles are pulled together into their group ---------- */
  function fuse(ghosts,target,k){
    if(!on()||!target)return;var t=target.getBoundingClientRect(),col=COL["l"+k]||GOLD[1];
    ghosts.forEach(function(g,i){var e=D.createElement("div");e.className="aghost";e.setAttribute("aria-hidden","true");e.textContent=g.text;e.style.cssText="left:"+g.r.left+"px;top:"+g.r.top+"px;width:"+g.r.width+"px;height:"+g.r.height+"px;--c:"+col;D.body.appendChild(e);
      requestAnimationFrame(function(){requestAnimationFrame(function(){e.style.transform="translate("+(t.left+t.width*(.2+i*.2)-g.r.left-g.r.width/2)+"px,"+(t.top+t.height/2-g.r.top-g.r.height/2)+"px) scale(.5) rotate("+(i%2?8:-8)+"deg)";e.style.opacity="0"})});setTimeout(function(){e.remove()},620)});
    setTimeout(function(){burst(t.left+t.width/2,t.top+t.height/2,26,[col,"#fff",GOLD[1]],1.2);ring(t.left+t.width/2,t.top+t.height/2,t.width*.5,col,600)},330);beep("link",k);
  }
  function snap(els){if(!on())return;beep("miss2");for(var i=1;i<els.length;i++){var a=mid(els[i-1]),b=mid(els[i]);burst((a.x+b.x)/2,(a.y+b.y)/2,7,[COL.bad,"#FFD3CB"],.6)}}
  function unite(bands){ // all four groups: four comets meet and Thinky pops out
    var B=bands.map(mid);if(!B.length)return Promise.resolve();beep("win");var T=B.map(function(){return[]});
    return play(1900,function(c,p,dt,s){var f=p<.08?p/.08:p>.86?(1-p)/.14:1,cw=vw/2,ch=vh*.46,a=clamp(p/.45,0,1),e=eio(a),i;c.globalAlpha=f*.86;c.fillStyle="#0A0A18";c.fillRect(0,0,vw,vh);
      if(a<1)B.forEach(function(b,i){var an=e*TAU*1.25+i*TAU/4,r=(1-e)*Math.min(vw,vh)*.42,x=mix(b.x,cw+Math.cos(an)*r,Math.min(1,e*3)),y=mix(b.y,ch+Math.sin(an)*r,Math.min(1,e*3)),q=T[i];q.push([x,y]);if(q.length>16)q.shift();ribbon(c,q,16,COL["l"+i],f);c.globalAlpha=f;glow(c,x,y,40,COL["l"+i],.7)});
      else{var b=clamp((p-.45)/.55,0,1);if(!s.hit){s.hit=1;burst(cw,ch,70,[COL.l0,COL.l1,COL.l2,COL.l3],1.8);beep("boom")}for(i=0;i<4;i++){var q=clamp(b*1.8-i*.12,0,1);c.globalAlpha=f*(1-q);c.strokeStyle=COL["l"+i];c.lineWidth=mix(10,1,q);c.beginPath();c.arc(cw,ch,Math.max(vw,vh)*.5*eo(q),0,TAU);c.stroke()}c.globalAlpha=f;thinky(c,cw,ch,clamp(vh*.24,130,200)*back(clamp(b*2.4,0,1)),{mood:"cheer",armL:2.02+Math.sin(p*70)*.2,armR:-2.02-Math.sin(p*70)*.2,t:1});c.globalAlpha=f*clamp(b*4-.6,0,1);c.textAlign="center";c.fillStyle="#FFF1C2";c.font="800 "+clamp(vw*.085,32,64)+"px 'Bricolage Grotesque', Figtree, sans-serif";c.fillText("All linked!",cw,vh*.2)}
      c.globalAlpha=1});
  }
  /* Mistake Review: a question you now know turns into a star and Thinky catches it */
  function catchStar(el,done){var a=mid(el),b=bud&&bud.el.isConnected?mid(bud.el):{x:a.x,y:a.y-160};if(!on()){done();return}burst(a.x,a.y,14);beep("link",2);comet(a,b,{dur:620,r:11,tail:16,lift:120,ease:eio,done:function(){burst(b.x,b.y,18);react("cheer","Caught it!")}});done()}
  function right(el,n){if(!on()||!el)return;var m=mid(el);burst(m.x,m.y,18+Math.min(n||0,14)*2,n>=10?["#B795FF","#F5D98B","#fff"]:n>=5?["#6FE0CC","#F5D98B","#fff"]:GOLD,1);ring(m.x,m.y,m.w*.55,"#64d79b",520);beep("right",n)}
  function wrong(el){if(!on()||!el)return;var m=mid(el);burst(m.x,m.y,12,[COL.bad,"#5a1f25","#FFD3CB"],.7);beep("miss2")}
  function count(el,to,ms){if(!on()||!(to>0)){el.textContent=Number(to).toLocaleString()+" pts";return}var t0=0;function f(t){if(!t0)t0=t;var p=clamp((t-t0)/(ms||900),0,1);el.textContent=Math.round(to*eo(p)).toLocaleString()+" pts";if(p<1&&el.isConnected)requestAnimationFrame(f)}requestAnimationFrame(f)}

  /* how you compare: 100 stars, one for each 1 in 100 players. Thinky flies along and lights the ones you did better than. */
  function climb(cv2,pct,fresh,num){
    if(!cv2||!can)return;var w=cv2.clientWidth||320,h=96,k=Math.min(2,W.devicePixelRatio||1),c=cv2.getContext("2d");cv2.width=w*k;cv2.height=h*k;var move=fresh&&on(),t0=0,beat=-1;
    function draw(p,t){c.setTransform(k,0,0,k,0,0);c.clearRect(0,0,w,h);var lit=Math.round(pct*p),i,x,y,fx=0,fy=0;
      for(i=0;i<100;i++){x=26+(w-52)*(Math.floor(i/4)/24);y=30+(i%4)*14+Math.sin(Math.floor(i/4)*.55)*9;var yes=i<lit;if(yes&&i>lit-9&&p<1)glow(c,x,y,12,"#F5C04A",.5);c.globalAlpha=yes?1:.3;c.fillStyle=yes?GOLD[i%3]:"#8C90B0";star4(c,x,y,yes?5.4:3.2,i)}
      c.globalAlpha=1;fx=26+(w-52)*(Math.max(0,lit-1)/99);fy=48+Math.sin(lit/4*.55)*9;thinky(c,fx,fy+4,54,{mood:p<1?"oh":"cheer",rot:p<1?1.15:Math.sin((t||0)*3)*.08,armL:p<1?.7:2.05,armR:p<1?-.7:-2.05,t:1,glow:.9})}
    if(!move){draw(1,0);return}if(num)num.textContent="0%";
    function f(n){if(!cv2.isConnected)return;if(!t0)t0=n;var p=clamp((n-t0-350)/1500,0,1),e=eio(p);draw(e,0);if(num)num.textContent=Math.round(pct*e)+"%";var b=Math.floor(e*10);if(b!==beat&&p<1){beat=b;beep("dust",b)}if(p<1)requestAnimationFrame(f);else{if(num)num.textContent=pct+"%";var m=mid(cv2);burst(m.x-m.w/2+26+(m.w-52)*pct/100,m.y,pct>=90?60:28,GOLD,pct>=90?1.7:1.1);beep(pct>=90?"win":"land");react("cheer",pct>=100?"Top of the sky!":pct>=90?"Wow!":pct>=75?"Way up there!":"Above the middle!",2800)}}
    draw(0,0);requestAnimationFrame(f);
  }
  /* a new level: Thinky climbs through rings of light and brings the new mark up with him */
  function levelUp(o){
    var ls=streaks(100),im=new Image(),col=o.color||"#F5D98B";try{im.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(String(o.mark||"").replace("<svg ",'<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" '))}catch(e){}beep("dive");
    return play(2900,function(c,p,dt,s){var f=p<.06?p/.06:p>.9?(1-p)/.1:1,cw=vw/2,ch=vh*.44,a=clamp(p/.42,0,1),b=clamp((p-.42)/.58,0,1),i;c.globalAlpha=f;var g=c.createLinearGradient(0,0,0,vh);g.addColorStop(0,"#0A0B22");g.addColorStop(1,"#2B1B5E");c.fillStyle=g;c.fillRect(0,0,vw,vh);
      var sp=1-eo(b);c.lineCap="round";for(i=0;i<ls.length;i++){var l=ls[i],y=((l.y+p*(.6+l.d*3.4))%1)*vh;c.globalAlpha=f*(.25+l.d*.55);c.strokeStyle=i%4?"#CFD6FF":col;c.lineWidth=.6+l.d*2;c.beginPath();c.moveTo(l.x*vw,y);c.lineTo(l.x*vw,y-(3+l.d*120*sp));c.stroke()}
      for(i=0;i<4;i++){var q=(a*1.5-i*.24);if(q<=0||q>=1||b>0)continue;y=mix(-60,vh+80,q);c.globalAlpha=f*.9;c.strokeStyle=i%2?"#F5D98B":col;c.lineWidth=5;c.beginPath();c.ellipse(cw,y,170-i*10,34,0,0,TAU);c.stroke()}
      if(b>0){if(!s.hit){s.hit=1;burst(cw,ch,vw<700?70:120,[col,"#fff","#F5D98B"],2);beep("win")}for(i=0;i<3;i++){var r=clamp(b*1.8-i*.18,0,1);c.globalAlpha=f*(1-r);c.strokeStyle=i%2?"#F5D98B":col;c.lineWidth=mix(12,1,r);c.beginPath();c.arc(cw,ch,Math.max(vw,vh)*.55*eo(r),0,TAU);c.stroke()}}
      var z=back(clamp(b*2.4,0,1)),R=clamp(vh*.13,70,110);if(b>0){c.globalAlpha=f;glow(c,cw,ch,R*2.4,col,.5);c.fillStyle="rgba(10,11,34,.75)";c.beginPath();c.arc(cw,ch,R*z,0,TAU);c.fill();c.strokeStyle=col;c.lineWidth=4;c.stroke();if(im.complete&&im.naturalWidth)c.drawImage(im,cw-R*.68*z,ch-R*.68*z,R*1.36*z,R*1.36*z);else{c.fillStyle=col;star4(c,cw,ch,R*.6*z,0)}}
      var h=clamp(vh*.16,96,140);c.globalAlpha=f;if(!b){var ty=mix(vh+90,ch,eo(a));ribbon(c,[0,1,2,3,4,5].map(function(k){return[cw+Math.sin(p*20+k)*3,ty+h*(1.5-k*.25)]}),h*.6,col,f*.7);c.globalAlpha=f;thinky(c,cw,ty,h,{mood:"cheer",armL:2.5,armR:-2.5,sq:-.14,t:1})}
      else{var an=mix(Math.PI*.95,.1,eo(b)),ox=cw+Math.cos(an)*Math.min(R*1.75,vw/2-46),oy=ch+Math.sin(an)*R*.62;thinky(c,mix(cw,ox,clamp(b*4,0,1)),mix(ch,oy,clamp(b*4,0,1))+(b<1?Math.sin(p*22)*3:0),h*.72,{mood:"cheer",rot:Math.sin(p*14)*.14,armL:2.1,armR:-2.1,t:1})}
      c.textAlign="center";c.globalAlpha=f*clamp(b*4-.5,0,1);c.fillStyle=col;c.font="800 "+clamp(vw*.045,17,24)+"px Figtree, sans-serif";c.fillText("LEVEL "+o.level,cw,ch+R+56);c.fillStyle="#FFF8E1";c.font="800 "+clamp(vw*.12,44,84)+"px 'Bricolage Grotesque', Figtree, sans-serif";c.fillText(o.name,cw,ch+R+56+clamp(vw*.12,44,84));c.globalAlpha=1});
  }

  /* ---------- sound: short tones made on the spot. Off until you turn it on. ---------- */
  var ac=null;
  function tone(f,at,len,type,vol,to){var o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+at;o.type=type||"sine";o.frequency.setValueAtTime(f,t);if(to)o.frequency.exponentialRampToValueAtTime(to,t+len);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol||.07,t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+len);o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+len+.03)}
  var PENTA=[523,587,659,784,880,1047,1175,1319,1568,1760];
  function beep(k,n){if(!sound)return;try{ac=ac||new (W.AudioContext||W.webkitAudioContext)();if(ac.state==="suspended")ac.resume();var q=PENTA[Math.min(9,n||0)];
    ({key:function(){tone(660,0,.05,"triangle",.035)},tap:function(){tone(784,0,.09,"triangle",.05);tone(1047,.06,.12,"triangle",.05)},right:function(){tone(q,0,.16,"triangle",.07);tone(q*1.5,.07,.2,"sine",.05)},near:function(){tone(440,0,.12,"triangle",.045)},dull:function(){tone(196,0,.09,"sine",.045)},
      dive:function(){tone(880,0,.9,"sine",.05,180)},dust:function(){tone(q*1.5,0,.12,"sine",.045)},land:function(){tone(392,0,.2,"triangle",.07);tone(784,.05,.3,"sine",.05)},safe:function(){tone(523,0,.2,"triangle",.06);tone(659,.08,.2,"triangle",.06);tone(784,.16,.32,"triangle",.06)},
      miss:function(){tone(420,0,.6,"sine",.05,130)},miss2:function(){tone(220,0,.18,"triangle",.05,150)},link:function(){tone(q,0,.14,"triangle",.06);tone(q*1.25,.07,.14,"triangle",.06);tone(q*1.5,.14,.24,"triangle",.06)},
      win:function(){[523,659,784,1047].forEach(function(f,i){tone(f,i*.11,.3,"triangle",.06)})},boom:function(){tone(110,0,.7,"sine",.12,45);[1047,1319,1568].forEach(function(f){tone(f,.05,.8,"sine",.035)})}}[k]||function(){})()}catch(e){}}

  W.ArenaFX={on:on,can:can&&!mq.matches,effects:function(v){if(v!==undefined){pref=v?"1":"0";put("arenaFx",pref);if(!v)skip()}return on()},sound:function(v){if(v!==undefined){sound=!!v;put("arenaSound",v?"1":"0");if(v)beep("tap")}return sound},
    beep:beep,burst:function(el,n,c,p){if(el&&on()){var m=mid(el);burst(m.x,m.y,n||16,c,p)}},comet:function(a,b,o){if(a&&b&&on())comet(mid(a),mid(b),o);else if(o&&o.done)o.done()},buddy:buddy,react:react,dive:dive,tumble:tumble,nova:nova,constellation:constellation,reveal:reveal,fuse:fuse,snap:snap,unite:unite,catchStar:catchStar,right:right,wrong:wrong,count:count,busy:function(){return !!scene},skip:skip,climb:climb,levelUp:levelUp,thinky:thinky,_thinky:thinky};
})();
