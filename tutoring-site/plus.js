/* Thinkr+ page: vault door, galaxy sky, live founding spots, the join form and the demos. Calm under reduced motion. */
(function(){
  var RM=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var FINE=window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
  var view=$("#v-plus"); if(!view) return;
  var MAX=100, state={left:null,plan:"monthly",who:"student",built:false,timers:[]};
  function onPlus(){return document.body.getAttribute("data-view")==="plus"}
  function rpc(name,body){return fetch(SB_URL+"/rest/v1/rpc/"+name,{method:"POST",headers:{"apikey":SB_KEY,"Content-Type":"application/json"},body:JSON.stringify(body||{})}).then(function(r){if(!r.ok) throw new Error("http "+r.status);return r.json()})}

  /* ---------- the vault door, once per visit ---------- */
  function gate(){
    var g=$("#vaultgate"); if(!g||RM) return;
    var seen=false; try{seen=sessionStorage.getItem("thinkrVault")==="1"}catch(e){}
    if(seen) return; try{sessionStorage.setItem("thinkrVault","1")}catch(e){}
    var bolts=$("#vgBolts");
    if(bolts&&!bolts.childNodes.length){
      var h="";for(var i=0;i<12;i++){var a=i/12*Math.PI*2,x=260+Math.cos(a)*226,y=260+Math.sin(a)*226,bx=(-Math.cos(a)*26).toFixed(1),by=(-Math.sin(a)*26).toFixed(1);
        h+='<rect class="bolt" style="--bx:'+bx+'px;--by:'+by+'px" x="'+(x-11)+'" y="'+(y-11)+'" width="22" height="22" rx="6" fill="url(#vg1)" transform="rotate('+(a*180/Math.PI)+' '+x+' '+y+')"/>';}
      bolts.innerHTML=h;
    }
    g.hidden=false; g.classList.remove("go"); void g.offsetWidth;
    document.documentElement.style.overflow="hidden";
    var done=function(){ if(g.hidden) return; g.hidden=true; g.classList.remove("go"); document.documentElement.style.overflow=""; lightUp(); };
    requestAnimationFrame(function(){ g.classList.add("go") });
    var t=setTimeout(done,2700);
    g.onclick=function(){clearTimeout(t);done()};
    addEventListener("keydown",function k(e){ if(e.key==="Escape"){clearTimeout(t);done();removeEventListener("keydown",k)} });
    return true;
  }

  /* ---------- headline words rise in ---------- */
  function splitTitle(){
    var h=$("#plusTitle"); if(!h||h.dataset.split) return; h.dataset.split="1";
    h.setAttribute("aria-label",h.textContent.replace(/\s+/g," ").trim());
    var i=0;
    function wrap(node,gold){
      if(node.classList&&node.classList.contains("gold")){ node.classList.remove("gold"); gold=true; }
      Array.prototype.slice.call(node.childNodes).forEach(function(n){
        if(n.nodeType===3){
          var frag=document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(function(w){
            if(!w) return; if(/^\s+$/.test(w)){frag.appendChild(document.createTextNode(" "));return}
            var s=document.createElement("span"); s.className=gold?"w gold":"w"; s.setAttribute("aria-hidden","true"); s.style.setProperty("--i",i++); s.textContent=w; frag.appendChild(s);
          });
          node.replaceChild(frag,n);
        } else if(n.nodeType===1) wrap(n,gold);
      });
    }
    wrap(h);
  }
  function lightUp(){ view.classList.add("lit"); }

  /* ---------- galaxy sky: stars, gold dust, the odd shooting star ---------- */
  var sky={c:null,x:null,stars:[],dust:[],shoot:null,w:0,h:0,mx:0,my:0,run:false,raf:0};
  function skyInit(){
    sky.c=$("#plusSky"); if(!sky.c||!sky.c.getContext) return; sky.x=sky.c.getContext("2d");
    function size(){var d=Math.min(window.devicePixelRatio||1,2);sky.w=innerWidth;sky.h=innerHeight;sky.c.width=sky.w*d;sky.c.height=sky.h*d;sky.x.setTransform(d,0,0,d,0,0);
      var n=Math.round(sky.w*sky.h/5200); sky.stars=[]; for(var i=0;i<n;i++) sky.stars.push({x:Math.random()*sky.w,y:Math.random()*sky.h,r:Math.random()*1.25+.2,z:Math.random()*.8+.2,t:Math.random()*6.28,s:Math.random()*.02+.004,gold:Math.random()<.12});
      sky.dust=[]; for(var j=0;j<Math.round(n/9);j++) sky.dust.push(newDust(true)); if(RM) draw(0);}
    size(); addEventListener("resize",size);
    if(FINE) addEventListener("pointermove",function(e){sky.mx=(e.clientX/sky.w-.5);sky.my=(e.clientY/sky.h-.5)},{passive:true});
  }
  function newDust(any){return {x:Math.random()*sky.w,y:any?Math.random()*sky.h:sky.h+10,r:Math.random()*1.8+.6,v:Math.random()*.35+.12,dx:(Math.random()-.5)*.2,a:Math.random()*.6+.25}}
  function draw(dt){
    var x=sky.x,w=sky.w,h=sky.h,sy=(window.scrollY||0); x.clearRect(0,0,w,h);
    for(var i=0;i<sky.stars.length;i++){var s=sky.stars[i]; s.t+=s.s*dt;
      var px=s.x+sky.mx*-28*s.z, py=((s.y-sy*.08*s.z)%h+h)%h+sky.my*-18*s.z, a=.35+.65*Math.abs(Math.sin(s.t));
      x.globalAlpha=a; x.fillStyle=s.gold?"#F7E3A1":"#E8E6FF"; x.beginPath(); x.arc(px,py,s.r,0,6.283); x.fill();
      if(s.r>1.25&&s.gold){x.globalAlpha=a*.35;x.fillRect(px-4,py-.4,8,.8);x.fillRect(px-.4,py-4,.8,8)}}
    for(var j=0;j<sky.dust.length;j++){var d=sky.dust[j]; d.y-=d.v*dt; d.x+=d.dx*dt; if(d.y<-10) sky.dust[j]=d=newDust(false);
      var g=x.createRadialGradient(d.x,d.y,0,d.x,d.y,d.r*4); g.addColorStop(0,"rgba(247,227,161,"+d.a+")"); g.addColorStop(1,"rgba(233,196,106,0)");
      x.globalAlpha=1; x.fillStyle=g; x.beginPath(); x.arc(d.x,d.y,d.r*4,0,6.283); x.fill();}
    if(!RM){
      if(!sky.shoot&&Math.random()<.0035*dt) sky.shoot={x:Math.random()*w*.7+w*.2,y:Math.random()*h*.35,l:0};
      if(sky.shoot){var sh=sky.shoot; sh.l+=dt*14; var hx=sh.x-sh.l,hy=sh.y+sh.l*.45, tl=Math.min(sh.l,160);
        var gr=x.createLinearGradient(hx,hy,hx+tl,hy-tl*.45); gr.addColorStop(0,"rgba(255,244,204,.95)"); gr.addColorStop(1,"rgba(255,244,204,0)");
        x.globalAlpha=1; x.strokeStyle=gr; x.lineWidth=1.6; x.beginPath(); x.moveTo(hx,hy); x.lineTo(hx+tl,hy-tl*.45); x.stroke(); if(sh.l>w*.6) sky.shoot=null;}
    }
    x.globalAlpha=1;
  }
  function loop(){ var last=performance.now();
    function f(now){ if(!sky.run) return; var dt=Math.min((now-last)/16.7,3); last=now; draw(dt); sky.raf=requestAnimationFrame(f); }
    sky.raf=requestAnimationFrame(f); }
  function skyOn(on){ if(!sky.x||RM){ if(sky.x&&on) draw(0); return; } if(on&&!sky.run&&!document.hidden){sky.run=true;loop()} else if(!on&&sky.run){sky.run=false;cancelAnimationFrame(sky.raf)} }
  document.addEventListener("visibilitychange",function(){skyOn(onPlus()&&!document.hidden)});

  /* ---------- the dial's ticks and a 3D tilt that follows the pointer ---------- */
  function dial(){
    var g=$("#plusTicks"); if(g&&!g.childNodes.length){var h="";for(var i=0;i<120;i++){var a=i*3,L=i%10===0?16:(i%5===0?10:5);
      h+='<line x1="200" y1="'+(28)+'" x2="200" y2="'+(28+L)+'" stroke="#E9C46A" stroke-opacity="'+(i%10===0?.95:.45)+'" stroke-width="'+(i%10===0?2:1)+'" transform="rotate('+a+' 200 200)"/>';}
      g.innerHTML=h;}
    var st=$(".stage",view); if(!st||!FINE||RM) return;
    view.addEventListener("pointermove",function(e){var r=st.getBoundingClientRect(),x=(e.clientX-(r.left+r.width/2))/r.width,y=(e.clientY-(r.top+r.height/2))/r.height;
      st.style.setProperty("--ry",(Math.max(-1,Math.min(1,x))*14).toFixed(2)+"deg"); st.style.setProperty("--rx",(Math.max(-1,Math.min(1,y))*-10).toFixed(2)+"deg")},{passive:true});
  }

  /* ---------- cards: a soft gold light follows the pointer ---------- */
  function spot(){ if(!FINE) return; $$(".card",view).forEach(function(c){ c.addEventListener("pointermove",function(e){var r=c.getBoundingClientRect(); c.style.setProperty("--mx",(e.clientX-r.left)+"px"); c.style.setProperty("--my",(e.clientY-r.top)+"px")},{passive:true}) }); }

  /* ---------- live founding spots: odometer + 100 dots ---------- */
  function odo(n){
    var el=$("[data-odo]",view); if(!el) return; var s=String(n);
    if(el.children.length!==s.length){ el.innerHTML=s.split("").map(function(){return '<span class="col">'+"0123456789".split("").map(function(d){return "<span>"+d+"</span>"}).join("")+"</span>"}).join(""); void el.offsetWidth; }
    s.split("").forEach(function(d,i){ el.children[i].style.transform="translateY(-"+(+d)+"em)" });
    var rd=$("[data-spotsread]",view); if(rd) rd.textContent=n+" of 100 founding spots left";
    var line=$("[data-spotsline]",view); if(line) line.textContent=n>0?(n+" of 100 founding spots left"):"Founding spots are full";
  }
  function dots(left){
    var g=$("[data-dots]",view); if(!g) return;
    if(!g.children.length){var h="";for(var i=0;i<MAX;i++){var col=i%20,row=Math.floor(i/20);h+='<i style="--d:'+(col+row*3)+'"></i>'}g.innerHTML=h}
    var taken=MAX-left; Array.prototype.forEach.call(g.children,function(d,i){ d.className=i<taken?"taken":"open" });
  }
  function setLeft(n){ n=Math.max(0,Math.min(MAX,n|0)); state.left=n; odo(n); dots(n); }
  function loadSpots(){ rpc("thinkr_plus_spots").then(function(n){ setLeft(typeof n==="number"?n:+n) }).catch(function(){ if(state.left==null) setLeft(MAX) }); }

  /* ---------- plan + who toggles with a sliding pill ---------- */
  function seg(box,attr,onPick){
    if(!box) return; var pill=$(".pill",box), btns=$$("button["+attr+"]",box);
    function place(b){ if(!pill||!b) return; pill.style.width=b.offsetWidth+"px"; pill.style.transform="translateX("+(b.offsetLeft-5)+"px)"; }
    btns.forEach(function(b){ b.addEventListener("click",function(){ btns.forEach(function(x){x.setAttribute("aria-pressed",x===b?"true":"false")}); place(b); onPick(b.getAttribute(attr)); }) });
    var reflow=function(){ place(btns.filter(function(b){return b.getAttribute("aria-pressed")==="true"})[0]) };
    addEventListener("resize",reflow); return reflow;
  }
  var PRICES={monthly:["$7.99","a month","$10.99"],yearly:["$85","a year","$120"]};
  function setPrice(plan){
    var amt=$("[data-amt]",view),per=$("[data-per]",view),was=$("[data-was]",view),p=PRICES[plan]; if(!amt) return;
    if(RM){amt.textContent=p[0];per.textContent=p[1];was.textContent=p[2];return}
    var olds=$$(".ch",amt); if(!olds.length){amt.innerHTML=amt.textContent.split("").map(function(c){return '<span class="ch">'+c+'</span>'}).join("");olds=$$(".ch",amt)}
    olds.forEach(function(c,i){ setTimeout(function(){c.classList.add("out")},i*35) });
    setTimeout(function(){ amt.innerHTML=p[0].split("").map(function(c){return '<span class="ch out">'+c+'</span>'}).join(""); per.textContent=p[1]; was.textContent=p[2];
      $$(".ch",amt).forEach(function(c,i){ setTimeout(function(){c.classList.remove("out")},30+i*45) }); },260);
  }

  /* ---------- join the founding list ---------- */
  function burst(host){
    if(RM) return; var c=document.createElement("canvas"); c.className="burst"; host.appendChild(c);
    var r=host.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2); c.width=r.width*d;c.height=r.height*d; var x=c.getContext("2d"); x.scale(d,d);
    var P=[],cx=r.width/2,cy=r.height*.35; for(var i=0;i<140;i++){var a=Math.random()*6.283,v=Math.random()*7+2;P.push({x:cx,y:cy,vx:Math.cos(a)*v,vy:Math.sin(a)*v-3,r:Math.random()*3+1.2,l:1,s:Math.random()<.5,rot:Math.random()*6})}
    var t0=performance.now(); (function f(now){ var k=(now-t0)/1600; x.clearRect(0,0,r.width,r.height);
      P.forEach(function(p){ p.vy+=.18; p.vx*=.985; p.x+=p.vx; p.y+=p.vy; p.rot+=.2; x.globalAlpha=Math.max(0,1-k); x.fillStyle=p.s?"#F7E3A1":"#E9C46A";
        x.save(); x.translate(p.x,p.y); x.rotate(p.rot); if(p.s) x.fillRect(-p.r,-p.r/3,p.r*2,p.r/1.5); else {x.beginPath();x.arc(0,0,p.r/1.4,0,6.283);x.fill()} x.restore(); });
      if(k<1) requestAnimationFrame(f); else c.remove(); })(t0);
  }
  function form(){
    var f=$("[data-joinform]",view); if(!f) return; var err=$("[data-joinerr]",view), done=$("[data-joindone]",view), go=$(".go",f), em=$("#plusEmail");
    f.addEventListener("submit",function(e){
      e.preventDefault(); err.hidden=true;
      if(f.website&&f.website.value) return;
      var v=(em.value||"").trim();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)||v.length>254){ err.textContent="Enter a real email address."; err.hidden=false; em.focus(); return; }
      go.disabled=true; var label=go.textContent; go.textContent="Saving your spot…";
      fetch("/.netlify/functions/plus-join",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:v,who:state.who,plan:state.plan})}).then(function(res){return res.json().catch(function(){throw new Error("x")})}).then(function(r){
        if(!r||r.ok===false){ throw new Error((r&&r.error)||"x"); }
        if(typeof r.left==="number") setLeft(r.left);
        var t=$("[data-donetitle]",view), p=$("[data-donetext]",view);
        if(r.status==="already"){ t.textContent="You're already on the list."; p.textContent=r.founding?"Your founding spot is saved. We'll email you on December 30.":"We'll email you when Thinkr+ opens."; }
        else if(r.founding){ var nth=MAX-(typeof r.left==="number"?r.left:MAX-1); t.textContent="Spot saved. You're founding member "+nth+" of 100."; p.textContent="We'll email "+v+" when founding access opens on December 30. Your price stays "+(state.plan==="yearly"?"$85 a year":"$7.99 a month")+" for as long as you're a member."; }
        else { t.textContent="You're on the list."; p.textContent="All 100 founding spots are taken, so we'll email "+v+" when Thinkr+ opens."; }
        f.hidden=true; done.hidden=false; try{done.focus({preventScroll:true})}catch(x){} burst(f.parentElement||view);
      }).catch(function(x){
        err.textContent=(x&&x.message&&/email/i.test(x.message))?x.message:"That didn't go through. Check your connection and try again."; err.hidden=false;
      }).then(function(){ go.disabled=false; go.textContent=label; });
    });
  }

  /* ---------- Vault demo ---------- */
  var FOLDERS=[["Geometry","1 guide",1],["Algebra 2","Soon",0],["Precalculus","Soon",0],["Chemistry","Soon",0],["Biology","Soon",0],["SAT","Soon",0],["AP World History","Soon",0],["Spanish","Soon",0]];
  var LOCK='<svg class="lk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0',OPEN='<svg class="lk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2';
  function folders(){ var g=$("[data-folders]",view); if(!g||g.children.length) return;
    g.innerHTML=FOLDERS.map(function(f,i){return '<div class="fold'+(f[2]?" open":"")+'" style="--i:'+i+'">'+(f[2]?'<span class="peek"></span>':"")+(f[2]?OPEN:LOCK)+'"/></svg><b>'+f[0]+'</b><small>'+f[1]+'</small></div>'}).join(""); }

  /* ---------- Arena demo: a round that plays itself ---------- */
  var QS=[["sin 30° =",["1/2","√3/2","1","√2/2"],0],["Which is a noble gas?",["Oxygen","Neon","Sodium","Iron"],1],["What's the slope of y = 3x − 2?",["−2","2","3","1/3"],2],["The powerhouse of the cell is the…",["Nucleus","Ribosome","Golgi","Mitochondria"],3],["Derivative of x²",["x","2x","x²/2","2"],1]];
  function arena(){
    var A=$("[data-arena]",view); if(!A||A.dataset.on) return; A.dataset.on="1";
    var q=$("[data-q]",A),o=$("[data-opts]",A),sc=$("[data-score]",A),rd=$("[data-round]",A),tm=$(".timer",A),pts=$("[data-pts]",A),i=0,score=0;
    function round(){
      if(!onPlus()){ state.timers.push(setTimeout(round,1500)); return; }
      var Q=QS[i%QS.length]; rd.textContent=(i%5)+1; if(i%5===0){score=0;sc.textContent=0}
      q.textContent=Q[0]; o.innerHTML=Q[1].map(function(t){return "<span>"+t+"</span>"}).join("");
      tm.classList.remove("run"); void tm.offsetWidth; if(!RM) tm.classList.add("run");
      var spans=$$("span",o);
      state.timers.push(setTimeout(function(){ spans[Q[2]].classList.add("pick") },1500));
      state.timers.push(setTimeout(function(){ spans.forEach(function(s,k){ s.classList.add(k===Q[2]?"right":"dim") }); score+=100; sc.textContent=score; if(!RM){pts.classList.remove("go");void pts.offsetWidth;pts.classList.add("go")} },2200));
      i++; state.timers.push(setTimeout(round,4200));
    }
    round();
  }

  /* ---------- Study Hall demo: seats fill, the focus ring counts down ---------- */
  var REEL=["Unit circle in 60 seconds","How to start an essay","Balancing equations","SAT reading trick","Mitosis vs meiosis","Factoring fast","APUSH timeline","Note-taking that works"];
  function hall(){
    var H=$("[data-hall]",view); if(!H||H.dataset.on) return; H.dataset.on="1";
    var seats=$("[data-seats]",H),COL=["#F7E3A1","#C9B8FF","#9FE3EA","#FFC7A8","#E9C46A","#B9F0C8"],IN=["L","D","S","R","M","A"];
    seats.innerHTML=IN.map(function(n,k){return '<div class="seat" style="--dl:'+(k*.6)+'s"><i style="background:'+COL[k]+'">'+n+'</i><span class="bar"><b style="--w:'+(20+k*12)+'%"></b></span></div>'}).join("");
    var all=$$(".seat",seats); all.forEach(function(s,k){ state.timers.push(setTimeout(function(){s.classList.add("in")},RM?0:300+k*380)) });
    var r=$("[data-reel]",H); r.innerHTML=REEL.concat(REEL).map(function(t){return "<span>▶ "+t+"</span>"}).join("");
    var arc=$("[data-ringarc]",H),clk=$("[data-clock]",H),T=25*60,left=T;
    function tick(){ if(onPlus()&&!document.hidden){ left=left<=0?T:left-7; var m=Math.floor(left/60),s=left%60; clk.textContent=m+":"+(s<10?"0":"")+s; arc.style.strokeDashoffset=(326.7*(1-left/T)).toFixed(1); } }
    if(!RM) state.timers.push(setInterval(tick,250)); else tick();
  }

  /* ---------- scroll: reveals, the gold beam, lit timeline nodes ---------- */
  function scroll(){
    var rv=$$(".rv",view), stops=$$(".stop",view), beam=$(".inside .beam i",view), tl=$(".inside .tl",view), dotsEl=$("[data-dots]",view), fold=$("[data-folders]",view);
    if(RM||!("IntersectionObserver" in window)){ rv.forEach(function(e){e.classList.add("in")}); stops.forEach(function(s){s.classList.add("lit")}); if(dotsEl) dotsEl.classList.add("on"); if(fold) fold.classList.add("on"); if(beam) beam.style.setProperty("--p",1); return; }
    var io=new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ e.target.classList.add(e.target.matches(".dots,.folders")?"on":"in"); io.unobserve(e.target);} }) },{rootMargin:"0px 0px -10% 0px"});
    rv.forEach(function(e){io.observe(e)}); if(dotsEl) io.observe(dotsEl); if(fold) io.observe(fold);
    function onS(){ if(!onPlus()||!tl) return; var r=tl.getBoundingClientRect(),vh=innerHeight,p=(vh*.6-r.top)/r.height; p=Math.max(0,Math.min(1,p)); beam.style.setProperty("--p",p.toFixed(3));
      stops.forEach(function(s){ var n=$(".node",s).getBoundingClientRect(); s.classList.toggle("lit",n.top<vh*.6) }); }
    addEventListener("scroll",onS,{passive:true}); addEventListener("resize",onS); onS();
  }

  /* ---------- magnetic gold buttons ---------- */
  function magnet(){ if(!FINE||RM) return; $$(".btn.primary",view).forEach(function(b){
    b.addEventListener("pointermove",function(e){var r=b.getBoundingClientRect();b.style.transform="translate("+((e.clientX-r.left-r.width/2)*.18).toFixed(1)+"px,"+((e.clientY-r.top-r.height/2)*.28).toFixed(1)+"px)"});
    b.addEventListener("pointerleave",function(){b.style.transform=""}); }); }

  /* ---------- in-page jumps to the form ---------- */
  function jumps(){ $$("[data-plusjump]",view).forEach(function(a){ a.addEventListener("click",function(e){ e.preventDefault(); var id=(a.getAttribute("href")||"#plusjoin").slice(1), t=document.getElementById(id)||$("#plusjoin"); if(!t) return;
    if(id==="plusjoin"){ t.scrollIntoView({behavior:RM?"auto":"smooth",block:"start"}); setTimeout(function(){var em=$("#plusEmail"); if(em&&FINE) em.focus({preventScroll:true})},RM?0:700); return; }
    var card=t.closest(".stop")||t; card.scrollIntoView({behavior:RM?"auto":"smooth",block:"center"}); var c=card.querySelector(".card"); if(c&&!RM){ c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash"); } }) }); }

  function build(){
    if(state.built) return; state.built=true;
    splitTitle(); if(!RM) view.classList.add("armed");
    skyInit(); dial(); spot(); folders(); form(); jumps(); magnet(); scroll(); dots(MAX); odo(MAX);
    var r1=seg($("[data-planseg]",view),"data-plan",function(p){state.plan=p;setPrice(p)}), r2=seg($("[data-whoseg]",view),"data-who",function(w){state.who=w});
    setTimeout(function(){ r1&&r1(); r2&&r2(); },60);
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(function(){ r1&&r1(); r2&&r2(); });
  }
  function enter(){
    build(); loadSpots(); arena(); hall(); skyOn(true);
    setTimeout(function(){ $$(".seg",view).forEach(function(s){ var b=$("button[aria-pressed=true]",s),p=$(".pill",s); if(b&&p){p.style.width=b.offsetWidth+"px";p.style.transform="translateX("+(b.offsetLeft-5)+"px)"} }) },80);
    if(!gate()) setTimeout(lightUp,RM?0:60);
  }
  function check(){ if(onPlus()) enter(); else skyOn(false); }
  // the router in index.html sets body[data-view] on load and on every hash change
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",check); else check();
})();
