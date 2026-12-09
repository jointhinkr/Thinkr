/* Thinkr motion layer (preview). Calm by default, off under reduced motion, no cursor effects on touch. */
(function(){
  var RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var FINE = window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var $ = function(s,r){return (r||document).querySelector(s)}, $$ = function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};

  /* ---------- class wall ---------- */
  // Every class on tutor profiles (cleaned list, Dec 8). In the live build this comes from a public class-list function.
  var CLASSES = [
    ["SAT","Test prep",1],["SAT Math","Test prep",1],["FAST ELA","State test",1],["B.E.S.T. Writing","State test",1],
    ["AP US History","AP",0],["AP World History","AP",0],["AP European History","AP",0],["AP US Government","AP",0],
    ["AP Precalculus","AP",0],["AP Calculus AB","AP",0],["AP Statistics","AP",0],["AP Macroeconomics","AP",0],["AP Microeconomics","AP",0],
    ["AP English Language","AP",0],["AP Environmental Science","AP",0],["AP Spanish Language","AP",0],["AP Spanish Literature","AP",0],
    ["IB English Literature","IB",0],["Algebra 1","Math",0],["Algebra 1 Honors","Math",0],["Geometry Honors","Math",0],["Algebra 2 Honors","Math",0],
    ["Pre-Algebra","Middle school",0],["Civics","Middle school",0],["Biology Honors","Science",0],["Chemistry Honors","Science",0],
    ["World History Honors","History",0],["US History Honors","History",0],["English 9","English",0],["Spanish 2","Spanish",0],
    ["Spanish for Spanish Speakers","Spanish",0],["College Algebra","College",0],["Business Calculus","College",0],
    ["Reading, K to 2nd grade","Elementary",0],["Math, K to 2nd grade","Elementary",0]
  ];
  var ALIAS = {calc:"calculus",apush:"ap us history",apwh:"ap world history",apes:"environmental",chem:"chemistry",bio:"biology",
    gov:"government",econ:"economics",lit:"literature",lang:"language",precalc:"precalculus",stats:"statistics",act:"test prep"};

  function buildWall(){
    var home = $("#v-home"), proof = $("#v-home .proof"); if(!home||!proof) return;
    var sec = document.createElement("section"); sec.className = "wallsec";
    sec.innerHTML = '<div class="wrap"><div class="head"><div><p class="eyebrow">Classes our tutors teach</p><h2>Every class our tutors teach.</h2></div>'+
      '<label class="find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'+
      '<input id="wallq" type="search" placeholder="Stuck on something? Try Geometry or SAT" aria-label="Find a class" autocomplete="off"></label></div>'+
      '<div class="wall" id="wall" role="group" aria-label="Classes our tutors teach. Drag to move, tap to book."></div>'+
      '<p class="wallhint">Drag them around. Tap a class to book a tutor who took it.</p></div>';
    proof.after(sec);
    var wall = $("#wall", sec), els = [];
    CLASSES.forEach(function(c,i){
      var b = document.createElement("button"); b.type="button";
      b.className = "sticker " + (c[2] ? "test" : "c"+(i%5));
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = c[0]; b.lastChild.textContent = c[1];
      b.dataset.k = (c[0]+" "+c[1]).toLowerCase();
      wall.appendChild(b); els.push({el:b,x:0,y:0,r:0,vx:0,vy:0});
    });
    var more = document.createElement("button"); more.type="button"; more.className="btn wallmore"; wall.appendChild(more);
    var showAll = false;

    function layout(){
      var W = wall.clientWidth, H, narrow = W < 600, n = narrow && !showAll ? 16 : els.length;
      more.hidden = !narrow; more.textContent = showAll ? "Show fewer" : "Show all " + els.length + " classes";
      var cols = narrow ? 2 : W < 900 ? 4 : 5, cw = (W-24)/cols, ch = narrow ? 66 : 74;
      var rows = Math.ceil(n/cols); H = Math.max(rows*ch + (narrow?70:40), narrow?420:440);
      wall.style.height = H + "px";
      var cells = []; for(var k=0;k<rows*cols;k++) cells.push(k);
      var seed = 7; function rnd(){seed=(seed*9301+49297)%233280;return seed/233280}
      els.forEach(function(o,i){
        o.el.hidden = i >= n; if(i>=n) return;
        var cell = i, cx = cell%cols, cy = Math.floor(cell/cols);
        var w = o.el.offsetWidth, h = o.el.offsetHeight;
        var x = 12 + cx*cw + (cw-w)/2 + (rnd()-.5)*Math.max(0,cw-w)*.7;
        var y = 16 + cy*ch + (rnd()-.5)*14 + (cx%2)*10;
        o.x = Math.max(6, Math.min(W-w-6, x)); o.y = Math.max(6, Math.min(H-h-6, y)); o.r = o.r0 = (rnd()-.5)*9; o.vx=o.vy=0;
        place(o);
        if(!RM){ o.el.classList.add("idle"); o.el.style.setProperty("--bt",(5+rnd()*3).toFixed(2)+"s"); o.el.style.animationDelay=(-rnd()*6).toFixed(2)+"s" }
      });
    }
    function place(o){ o.el.style.transform = "translate("+o.x+"px,"+o.y+"px) rotate("+o.r+"deg)"; }
    more.addEventListener("click",function(){showAll=!showAll;layout()});

    // Physics: every class is its own little object. Drag it, throw it, or sweep the mouse through to knock them around.
    var drag=null, z=10, ptr={x:-999,y:-999,vx:0,vy:0,in:false,t:0}, running=0;
    function W(){return wall.clientWidth} function H(){return wall.clientHeight}
    function wake(){ if(!running&&!RM) running=requestAnimationFrame(step) }
    function step(){
      running=0; var moving=false, w=W(), h=H(), list=els.filter(function(o){return !o.el.hidden});
      list.forEach(function(o){ o.w=o.el.offsetWidth; o.h=o.el.offsetHeight; });
      // the mouse knocks what it passes through
      if(ptr.in && !drag && performance.now()-ptr.t<60){
        list.forEach(function(o){
          if(ptr.x>o.x-8&&ptr.x<o.x+o.w+8&&ptr.y>o.y-8&&ptr.y<o.y+o.h+8){ o.vx+=ptr.vx*.35; o.vy+=ptr.vy*.35; o.el.classList.remove("idle"); }
        });
      }
      list.forEach(function(o){
        if(drag&&drag.o===o) return;
        o.vx*=.94; o.vy*=.94; o.x+=o.vx; o.y+=o.vy; o.r+=(o.r0-o.r)*.06+o.vx*.04;
        if(o.x<4){o.x=4;o.vx=Math.abs(o.vx)*.6} if(o.x+o.w>w-4){o.x=w-4-o.w;o.vx=-Math.abs(o.vx)*.6}
        if(o.y<4){o.y=4;o.vy=Math.abs(o.vy)*.6} if(o.y+o.h>h-4){o.y=h-4-o.h;o.vy=-Math.abs(o.vy)*.6}
      });
      // stickers bump into each other
      for(var i=0;i<list.length;i++) for(var j=i+1;j<list.length;j++){
        var A=list[i],B=list[j], ox=Math.min(A.x+A.w,B.x+B.w)-Math.max(A.x,B.x), oy=Math.min(A.y+A.h,B.y+B.h)-Math.max(A.y,B.y);
        if(ox<=0||oy<=0) continue;
        var fast=Math.abs(A.vx)+Math.abs(A.vy)+Math.abs(B.vx)+Math.abs(B.vy)>.6 || (drag&&(drag.o===A||drag.o===B));
        if(!fast) continue;
        var ad=drag&&drag.o===A, bd=drag&&drag.o===B;
        if(ox<oy){ var sx=(A.x<B.x?-1:1)*ox; if(ad){B.x-=sx}else if(bd){A.x+=sx}else{A.x+=sx/2;B.x-=sx/2} var t=A.vx;A.vx=B.vx*.8;B.vx=t*.8; }
        else{ var sy=(A.y<B.y?-1:1)*oy; if(ad){B.y-=sy}else if(bd){A.y+=sy}else{A.y+=sy/2;B.y-=sy/2} var u=A.vy;A.vy=B.vy*.8;B.vy=u*.8; }
      }
      list.forEach(function(o){ place(o); if(Math.abs(o.vx)+Math.abs(o.vy)>.08||Math.abs(o.r-o.r0)>.1) moving=true; });
      if(moving||drag||(ptr.in&&performance.now()-ptr.t<200)) running=requestAnimationFrame(step);
    }
    wall.addEventListener("pointermove",function(e){
      var r=wall.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top, now=performance.now(), dt=Math.max(8,now-ptr.t);
      ptr.vx=Math.max(-40,Math.min(40,(x-ptr.x)/dt*16)); ptr.vy=Math.max(-40,Math.min(40,(y-ptr.y)/dt*16));
      if(now-ptr.t>120){ptr.vx=0;ptr.vy=0} ptr.x=x; ptr.y=y; ptr.t=now; ptr.in=e.pointerType==="mouse";
      if(drag){ var o=drag.o, dx=e.clientX-drag.sx, dy=e.clientY-drag.sy; if(Math.abs(dx)+Math.abs(dy)>6) drag.moved=true;
        o.vx=ptr.vx; o.vy=ptr.vy; o.x=clampX(o,drag.ox+dx); o.y=clampY(o,drag.oy+dy); o.r=Math.max(-16,Math.min(16,o.r0+o.vx*.8)); place(o); }
      wake();
    });
    wall.addEventListener("pointerleave",function(){ptr.in=false});
    wall.addEventListener("pointerdown",function(e){
      var b=e.target.closest(".sticker"); if(!b||b===more) return;
      var o=els.find(function(q){return q.el===b});
      drag={o:o,sx:e.clientX,sy:e.clientY,ox:o.x,oy:o.y,moved:false};
      b.setPointerCapture(e.pointerId); b.classList.add("drag"); b.classList.remove("idle"); b.style.zIndex=++z; wake();
    });
    var COLORS=["c0","c1","c2","c3","c5","c6"];
    function end(){
      if(!drag) return; var o=drag.o; o.el.classList.remove("drag");
      if(!drag.moved){ // a click changes its color, then offers the booking card
        if(!o.el.classList.contains("test")){ var cur=COLORS.findIndex(function(c){return o.el.classList.contains(c)}); o.el.classList.remove(COLORS[cur]); o.el.classList.add(COLORS[(cur+1)%COLORS.length]); }
        o.el.classList.remove("boop"); void o.el.offsetWidth; o.el.classList.add("boop"); openPop(o);
      }
      drag=null; wake();
    }
    wall.addEventListener("pointerup",end); wall.addEventListener("pointercancel",end);
    function clampX(o,x){return Math.max(4,Math.min(W()-o.el.offsetWidth-4,x))}
    function clampY(o,y){return Math.max(4,Math.min(H()-o.el.offsetHeight-4,y))}
    wall.addEventListener("keydown",function(e){var b=e.target.closest(".sticker"); if(b&&(e.key==="Enter"||e.key===" ")){e.preventDefault();openPop(els.find(function(q){return q.el===b}))}});

    var pop=null;
    function closePop(){ if(pop){pop.remove();pop=null} }
    function openPop(o){
      closePop(); pop=document.createElement("div"); pop.className="wallpop"; pop.setAttribute("role","dialog");
      pop.innerHTML='<strong></strong><span>Tutors who recently took this class and earned a top grade in it.</span><a class="btn primary" href="#book">Book now</a>';
      pop.firstChild.textContent=o.el.firstChild.textContent;
      wall.appendChild(pop);
      var x=Math.min(wall.clientWidth-pop.offsetWidth-8,Math.max(8,o.x)), y=o.y+o.el.offsetHeight+8;
      if(y+pop.offsetHeight>wall.clientHeight-8) y=Math.max(8,o.y-pop.offsetHeight-8);
      pop.style.left=x+"px"; pop.style.top=y+"px"; pop.querySelector("a").focus({preventScroll:true});
    }
    document.addEventListener("pointerdown",function(e){ if(pop&&!e.target.closest(".wallpop,.sticker")) closePop(); });
    document.addEventListener("keydown",function(e){ if(e.key==="Escape") closePop(); });

    var q=$("#wallq",sec);
    q.addEventListener("input",function(){
      var v=q.value.trim().toLowerCase(); Object.keys(ALIAS).forEach(function(a){ if(v===a) v=ALIAS[a]; });
      wall.classList.toggle("searching",!!v); var first=null;
      els.forEach(function(o){var hit=!!v&&o.el.dataset.k.indexOf(v)>-1; o.el.classList.toggle("hit",hit); if(hit&&o.el.hidden){showAll=true;layout()} if(hit&&!first) first=o;});
    });
    q.addEventListener("keydown",function(e){ if(e.key==="Enter"){ var h=$(".sticker.hit",wall); if(h){e.preventDefault(); openPop(els.find(function(o){return o.el===h}))} } });

    var lastW=0; new ResizeObserver(function(){ if(wall.clientWidth&&wall.clientWidth!==lastW){lastW=wall.clientWidth;layout()} }).observe(wall);
  }

  /* ---------- headings: words rise, last word gets the highlighter ---------- */
  function splitHeads(){
    $$(".view .head h2, .wallsec h2, .ctaband h2, .endcta h2").forEach(function(h){
      if(h.dataset.split) return; h.dataset.split="1";
      if(Array.prototype.some.call(h.childNodes,function(n){return n.nodeType!==3})) return;
      var words=h.textContent.trim().split(/\s+/);
      h.setAttribute("aria-label",h.textContent.trim());
      h.innerHTML=words.map(function(w,i){
        var last=i===words.length-1;
        return '<span class="w" aria-hidden="true"><span style="--wd:'+(i*0.045).toFixed(3)+'s"'+(last?' class="hlword"':'')+'>'+w.replace(/[<&]/g,"")+'</span></span>';
      }).join(" ");
    });
    if(RM){ $$("h2[data-split]").forEach(function(h){h.classList.add("words-in")}); return; }
    var io=new IntersectionObserver(function(es){es.forEach(function(e){ if(e.isIntersecting){
      e.target.classList.add("words-in"); var hw=e.target.querySelector(".hlword"); if(hw) hw.classList.add("seen"); io.unobserve(e.target);} })},{rootMargin:"0px 0px -12% 0px"});
    $$("h2[data-split]").forEach(function(h){io.observe(h)});
  }

  /* ---------- stagger the site's existing reveals ---------- */
  function stagger(){
    $$(".reveal").forEach(function(el){
      var sib=Array.prototype.filter.call(el.parentElement.children,function(c){return c.classList.contains("reveal")});
      var i=sib.indexOf(el); if(el.classList.contains("seen")||el.dataset.st) return; el.dataset.st="1"; el.style.setProperty("--d",Math.min(i*0.09,0.45)+"s");
      el.addEventListener("transitionend",function f(e){ if(e.propertyName==="opacity"&&el.classList.contains("seen")){ el.style.setProperty("--d","0s"); el.removeEventListener("transitionend",f);} });
    });
  }

  /* ---------- hero ---------- */
  function hero(){
    var h=$(".hero"); if(!h) return;
    var bl=document.createElement("div"); bl.className="blobs"; bl.setAttribute("aria-hidden","true");
    bl.innerHTML='<span class="b1"></span><span class="b2"></span><span class="b3"></span>'; h.prepend(bl);
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ h.classList.add("go") }) });
    var g=$("#t-grade"), v=$(".transcript .verified");
    if(g&&!RM) new MutationObserver(function(){ g.classList.remove("stamp"); void g.offsetWidth; g.classList.add("stamp"); if(v){v.classList.remove("tick"); void v.offsetWidth; v.classList.add("tick")} }).observe(g,{childList:true,characterData:true,subtree:true});
    var card=$(".hero .transcript");
    if(card&&FINE&&!RM){
      var tx=0,ty=0,cx=0,cy=0,raf=0;
      h.addEventListener("pointermove",function(e){ var r=card.getBoundingClientRect(); tx=((e.clientX-(r.left+r.width/2))/r.width); ty=((e.clientY-(r.top+r.height/2))/r.height); if(!raf) raf=requestAnimationFrame(tick); });
      h.addEventListener("pointerleave",function(){tx=0;ty=0; if(!raf) raf=requestAnimationFrame(tick)});
      function tick(){ cx+=(tx-cx)*.12; cy+=(ty-cy)*.12;
        card.style.transform="perspective(900px) rotateY("+(cx*7).toFixed(2)+"deg) rotateX("+(-cy*7).toFixed(2)+"deg)";
        bl.style.transform="translate("+(cx*-18).toFixed(1)+"px,"+(cy*-18).toFixed(1)+"px)";
        raf = (Math.abs(tx-cx)+Math.abs(ty-cy)>.002) ? requestAnimationFrame(tick) : 0; }
    }
  }

  /* ---------- pen line + scroll parallax ---------- */
  function pen(){
    if(RM) return;
    var p=document.createElement("div"); p.className="penline"; p.setAttribute("aria-hidden","true"); p.innerHTML="<i></i><b>✦</b>"; document.body.appendChild(p);
    var i=p.firstChild, star=p.lastChild, logo=$(".logo span"), raf=0;
    function upd(){ raf=0;
      var max=document.documentElement.scrollHeight-innerHeight, f=max>0?Math.min(1,scrollY/max):0;
      var vertical=getComputedStyle(p).width==="2px";
      i.style.transform=vertical?"scaleY("+f+")":"scaleX("+f+")"; star.style.top=(f*100)+"%";
      if(logo){ logo.style.display="inline-block"; logo.style.transform="rotate("+(scrollY*.25)+"deg)"; }
      var bl=$(".hero .blobs"); if(bl) bl.style.translate="0 "+(scrollY*.18).toFixed(1)+"px";
    }
    addEventListener("scroll",function(){ if(!raf) raf=requestAnimationFrame(upd) },{passive:true});
    addEventListener("resize",upd); addEventListener("hashchange",function(){setTimeout(upd,50)}); upd();
  }

  /* ---------- pointer: cards glow, big buttons pull, a soft ring follows ---------- */
  function pointer(){
    if(!FINE||RM) return;
    $$(".svc,.whycard,.price,.splitcard,.endcta .box").forEach(function(c){
      c.classList.add("glow");
      c.addEventListener("pointermove",function(e){ var r=c.getBoundingClientRect(); c.style.setProperty("--mx",(e.clientX-r.left)+"px"); c.style.setProperty("--my",(e.clientY-r.top)+"px"); });
    });
    $$(".btn.big,.navcta").forEach(function(b){
      b.addEventListener("pointermove",function(e){ var r=b.getBoundingClientRect(); var dx=(e.clientX-r.left-r.width/2)*.22, dy=(e.clientY-r.top-r.height/2)*.3; b.style.transform="translate("+dx.toFixed(1)+"px,"+dy.toFixed(1)+"px)"; });
      b.addEventListener("pointerleave",function(){ b.style.transform=""; });
    });
    var ring=document.createElement("div"); ring.className="ring"; ring.setAttribute("aria-hidden","true"); document.body.appendChild(ring);
    var mx=-99,my=-99,rx=-99,ry=-99,run=0;
    addEventListener("pointermove",function(e){ if(e.pointerType!=="mouse") return; mx=e.clientX; my=e.clientY; ring.classList.add("on");
      ring.classList.toggle("big",!!e.target.closest("a,button,.sticker,input,select,textarea,summary,label")); if(!run) run=requestAnimationFrame(loop); });
    document.addEventListener("pointerleave",function(){ring.classList.remove("on")});
    function loop(){ rx+=(mx-rx)*.2; ry+=(my-ry)*.2; ring.style.transform="translate("+rx.toFixed(1)+"px,"+ry.toFixed(1)+"px)";
      run=(Math.abs(mx-rx)+Math.abs(my-ry)>.3)?requestAnimationFrame(loop):0; }
  }

  function start(){ document.documentElement.classList.add("motion"); buildWall(); splitHeads(); stagger(); hero(); pen(); pointer();
    addEventListener("hashchange",function(){ setTimeout(stagger,30) }); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start); else start();
})();

/* ===== round 2 ===== */
(function(){
  var RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function(s,r){return (r||document).querySelector(s)}, $$ = function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};

  /* auras on the blue bands */
  function auras(){
    $$(".ctaband,.band").forEach(function(b){ if($(".aura",b)) return; var a=document.createElement("div"); a.className="aura"; a.setAttribute("aria-hidden","true"); b.prepend(a); });
    var bl=$(".hero .blobs"); if(bl&&!$(".b4",bl)){ var s=document.createElement("span"); s.className="b4"; bl.appendChild(s); }
  }

  /* opening line, once per visit */
  function intro(done){
    var seen=false; try{ seen=sessionStorage.getItem("thinkr-intro")==="1"; sessionStorage.setItem("thinkr-intro","1"); }catch(e){}
    if(RM||seen){ done(); return; }
    var d=document.createElement("div"); d.className="intro"; d.setAttribute("aria-hidden","true");
    d.innerHTML='<div class="t"></div><div class="b"></div><i></i><b>✦</b>'; document.body.appendChild(d);
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ d.classList.add("draw"); }); });
    setTimeout(function(){ d.classList.add("open"); done(); }, 620);
    setTimeout(function(){ d.remove(); }, 1500);
  }

  /* genie squash while scrolling fast */
  function genie(){
    if(RM) return;
    $$(".svc,.whycard,.price,.compare > div,.class-card,.splitcard").forEach(function(c){ c.classList.add("gn"); });
    var lastY=scrollY, lastT=performance.now(), timer=0, root=document.documentElement;
    addEventListener("scroll",function(){
      var now=performance.now(), v=(scrollY-lastY)/Math.max(8,now-lastT); lastY=scrollY; lastT=now;
      var sq=Math.min(.07,Math.abs(v)*.018);
      root.style.setProperty("--sq",sq.toFixed(3)); root.classList.add("scrolling"); root.classList.toggle("up",v<0);
      clearTimeout(timer); timer=setTimeout(function(){ root.classList.remove("scrolling"); root.style.setProperty("--sq","0"); },90);
    },{passive:true});
  }

  function start(){
    auras(); genie();
  }
  // hold the hero's entrance until the opening line has opened
  var h=$(".hero"); if(h) h.classList.add("wait");
  intro(function(){ if(h) h.classList.remove("wait"); });
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start); else start();
})();

/* ===== round 3: one effect per page, each with a job ===== */
(function(){
  var RM = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var FINE = window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var $ = function(s,r){return (r||document).querySelector(s)}, $$ = function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
  function cv(n,f){ return (getComputedStyle(document.documentElement).getPropertyValue(n)||"").trim()||f; }
  function onSee(el,fn,th){
    if(!("IntersectionObserver" in window)){ fn(); return; }
    var io=new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ io.disconnect(); fn(); } }); },{threshold:th||.35});
    io.observe(el);
  }
  function themed(fn){ try{ matchMedia("(prefers-color-scheme: dark)").addEventListener("change",fn); new MutationObserver(fn).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]}); }catch(e){} }
  function countUp(el,to,ms){ if(RM){ el.textContent=to; return; } var t0=performance.now(); (function f(now){ var k=Math.min(1,Math.max(0,(now-t0)/ms)); el.textContent=Math.round(to*(1-Math.pow(1-k,3))); if(k<1) requestAnimationFrame(f); })(t0); }

  /* ---------- Home: an eraser that clears the pencil notes off the page ---------- */
  function eraser(){
    var h=$(".hero"); if(!h) return;
    var c=document.createElement("canvas"); c.className="chalk"; c.setAttribute("aria-hidden","true");
    var bl=$(".blobs",h); if(bl) bl.after(c); else h.prepend(c);
    var x=c.getContext("2d"), dpr=Math.min(2,window.devicePixelRatio||1), W=0, H=0;
    var NOTES=["a² + b² = c²","x = (−b ± √(b² − 4ac)) / 2a","∫ x² dx = x³/3 + C","sin²θ + cos²θ = 1","F = ma","PV = nRT","y = mx + b","ser vs. estar","1776","H₂O","lim x→0 sin x / x","thesis, evidence, analysis","Δy / Δx","E = mc²","checks and balances","π r²","f(x) = 2x + 3","mitosis → 2 cells","3x − 7 = 11","√144 = 12"];
    function boxes(){
      var hr=h.getBoundingClientRect();
      return $$(".hero h1,.hero .lede,.hero .ctas,.hero .eyebrow,.hero .reassure,.hero .transcript").map(function(e){
        var r=e.getBoundingClientRect(); return {l:r.left-hr.left-18,t:r.top-hr.top-14,r:r.right-hr.left+18,b:r.bottom-hr.top+14};
      }).concat((function(){ // keep notes out from under the sticky header too
        var hd=document.querySelector("header"), r=hd&&hd.getBoundingClientRect();
        return r&&r.bottom>hr.top ? [{l:-1e4,t:-1e4,r:1e4,b:r.bottom-hr.top+8}] : [];
      })());
    }
    function paint(){
      W=h.clientWidth; H=h.clientHeight; c.width=W*dpr; c.height=H*dpr; c.style.width=W+"px"; c.style.height=H+"px";
      x.setTransform(dpr,0,0,dpr,0,0); x.globalCompositeOperation="source-over"; x.clearRect(0,0,W,H);
      var lead=cv("--ink-2","#4A4E66"), keep=boxes(), seed=11;
      function r(){ seed=(seed*9301+49297)%233280; return seed/233280; }
      x.textBaseline="middle"; x.lineCap="round"; x.lineJoin="round"; x.fillStyle=lead; x.strokeStyle=lead;
      // notes never touch the page's text, the header or each other: each one gets its own box with a gap around it
      var want=Math.round(W*H/26000), placed=0, used=[];
      function hits(b){ return function(k){ return b.l<k.r && b.r>k.l && b.t<k.b && b.b>k.t; }; }
      for(var tries=0; tries<want*15 && placed<want; tries++){
        var t=NOTES[placed%NOTES.length], size=14+Math.round(r()*9), px=10+r()*(W-20), py=16+r()*(H-32), rot=(r()-.5)*.2;
        x.font="italic 500 "+size+"px Georgia, 'Times New Roman', serif";
        var w=x.measureText(t).width, tilt=Math.abs(Math.sin(rot))*w, bx={l:px-10,t:py-size*.75-tilt-6,r:px+w+10,b:py+size*.95+tilt+6};
        if(px+w>W-6) continue;
        if(keep.some(hits(bx))||used.some(hits(bx))) continue;
        used.push(bx);
        x.save(); x.translate(px,py); x.rotate(rot); x.globalAlpha=.2+r()*.1; x.fillText(t,0,0);
        if(r()<.25){ x.lineWidth=1.2; x.beginPath(); x.moveTo(0,size*.7); for(var q=0;q<=w;q+=8) x.lineTo(q,size*.7+Math.sin(q/5)*1.6); x.stroke(); }
        x.restore(); placed++;
      }
      x.globalAlpha=1;
    }
    // the eraser itself
    var ers=document.createElement("div"); ers.className="eraser"; ers.setAttribute("aria-hidden","true"); ers.innerHTML="<i></i>"; document.body.appendChild(ers);
    var last=null, moved=0, touched=false;
    function rub(px,py){
      x.save(); x.setTransform(dpr,0,0,dpr,0,0); x.globalCompositeOperation="destination-out";
      x.translate(px,py); x.rotate(-.32); x.beginPath();
      if(x.roundRect) x.roundRect(-24,-13,48,26,7); else x.rect(-24,-13,48,26);
      x.fill(); x.restore();
    }
    function crumb(cx,cy){
      if(RM) return;
      var s=document.createElement("span"); s.className="crumb"; s.setAttribute("aria-hidden","true");
      s.style.left=cx+"px"; s.style.top=cy+"px"; s.style.setProperty("--dx",((Math.random()-.5)*30).toFixed(0)+"px");
      document.body.appendChild(s); setTimeout(function(){ s.remove(); },800);
    }
    function wipe(cx,cy){ // client coords
      touched=true;
      var rc=h.getBoundingClientRect(), px=cx-rc.left, py=cy-rc.top;
      if(last){ var dx=px-last.x, dy=py-last.y, d=Math.hypot(dx,dy), n=Math.max(1,Math.ceil(d/6));
        for(var i=1;i<=n;i++) rub(last.x+dx*i/n,last.y+dy*i/n);
        moved+=d; if(moved>46){ moved=0; crumb(cx+10,cy+8); } }
      else rub(px,py);
      last={x:px,y:py};
      ers.style.transform="translate3d("+cx+"px,"+cy+"px,0) rotate(-18deg)";
    }
    h.addEventListener("pointermove",function(e){
      if(e.pointerType==="touch") return;
      if(e.target.closest(".transcript,.btn,a,button,input")){ last=null; ers.classList.remove("on"); document.documentElement.classList.remove("on-hero"); return; }
      ers.classList.add("on"); document.documentElement.classList.add("on-hero"); wipe(e.clientX,e.clientY);
    });
    h.addEventListener("pointerdown",function(e){ if(e.pointerType==="touch"&&!e.target.closest(".transcript,.btn,a,button,input")){ last=null; wipe(e.clientX,e.clientY); } });
    h.addEventListener("pointerleave",function(){ last=null; ers.classList.remove("on"); document.documentElement.classList.remove("on-hero"); });
    if(FINE) h.classList.add("erasable");
    paint(); themed(paint);
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(function(){ if(!touched) paint(); });
    var lw=W; if(window.ResizeObserver) new ResizeObserver(function(){ if(h.clientWidth!==lw){ lw=h.clientWidth; paint(); } }).observe(h);
    // one sweep on its own, so phones and first-time visitors see what it does
    if(RM) return;
    setTimeout(function(){
      if(scrollY>H*.5) return;
      var cp=$(".hero .copy"), rc=h.getBoundingClientRect(), base=cp?cp.getBoundingClientRect():null;
      var x0=rc.left+W*.04, y0=rc.top+(base?Math.max(24,base.bottom-rc.top+26):H*.86), x1=rc.left+W*(window.innerWidth<880?.96:.58);
      if(y0>rc.top+H-14) y0=rc.top+H-18;
      ers.classList.add("on","auto"); last=null; var t0=performance.now(), D=1300;
      (function f(now){
        var k=Math.min(1,(now-t0)/D), e=k<.5?2*k*k:1-Math.pow(-2*k+2,2)/2;
        wipe(x0+(x1-x0)*e, y0+Math.sin(k*Math.PI*6)*9);
        if(k<1) requestAnimationFrame(f); else setTimeout(function(){ ers.classList.remove("on","auto"); last=null; },250);
      })(t0);
    }, 1500);
  }

  /* ---------- How it works: the grade climbs as you read the steps ---------- */
  function climb(){
    var p=$("#how-steps"), ol=p&&$("ol.steps",p); if(!ol) return;
    var lis=$$(":scope > li",ol); if(lis.length<2) return;
    var G=["B","B+","A−","A","A+"];  // Dec 9 (Cami): starts at B, no C
    p.classList.add("climbwrap");
    var box=document.createElement("div"); box.className="climb"; box.setAttribute("aria-hidden","true");
    box.innerHTML='<span class="ck">Your grade</span><b class="cg">B</b><span class="cb"><i></i></span><span class="cs">Step 1 of '+lis.length+'</span>';
    p.insertBefore(box,ol);
    var g=$(".cg",box), bar=$(".cb i",box), cur=-1, tick=0;
    function set(i){
      if(i===cur) return; cur=i;
      var gi=Math.round(i*(G.length-1)/(lis.length-1));
      g.textContent=G[gi]; box.dataset.g=G[gi].charAt(0); $(".cs",box).textContent=(i===lis.length-1?"Top grade":"Step "+(i+1)+" of "+lis.length);
      bar.style.width=Math.round((i+1)/lis.length*100)+"%";
      lis.forEach(function(li,k){ li.classList.toggle("reached",k<=i); });
      if(!RM){ g.classList.remove("stamp"); void g.offsetWidth; g.classList.add("stamp"); }
    }
    function check(){
      tick=0; if(p.hidden) return;
      var line=innerHeight*.55, i=0;
      lis.forEach(function(li,k){ if(li.getBoundingClientRect().top<line) i=k; });
      set(i);
    }
    addEventListener("scroll",function(){ if(!tick) tick=requestAnimationFrame(check); },{passive:true});
    addEventListener("hashchange",function(){ setTimeout(check,60); });
    $$(".howtabs [data-how]").forEach(function(b){ b.addEventListener("click",function(){ setTimeout(check,60); }); });
    if("IntersectionObserver" in window) new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ box.classList.add("seen"); cur=-1; check(); } }); },{threshold:.2}).observe(ol);
    set(0); setTimeout(check,300);
  }

  /* ---------- About us: where our tutors are ---------- */
  var DOTS={"w":{"l0":-180,"a1":78,"s":2.0,"cols":181,"rows":["000000003080f3ffffff80007400000000080000000000","00000004c9c8000fffff8000000000f0007fe001c00000","0000000f00180003ffff00000000030003ffc000000000","0000000df4c7f801fffe000000000c067fffffe0f80000","007fe060ff78ff81fffe000007c0000fffffffffffc000","c0ffffff8e5dcbc0ffc000003ffe4ffefffffffffffff0","fdfffffffffe0760ff0160007ff1fffffffffffffffff0","003ffffffffdc3c07c01c001fbfffffffffffffffffff0","00fffffffff03c0038000007e7fffffffffffffffff7c0","01fd1fffffe00f0000000007f27fffffffffffffff1800","000801fffff00fe000000080e1ffffffffffffff807000","002000fffffe0ff000000081c7fffffffffffffe00f000","000000ffffff9ffc00000241bffffffffffffffe80e000","0000001fffffdffe000002e7ffffffffffffffffc04000","0000003fffffff820000001fffffffffffffffffa00000","0000000fffffffc7000000ffffffffffffffffff400000","00000007ffffffe80000003fffd7e7fffffffffe000000","0000000fffffff400000003fbf83cffffffffffc600000","0000000fffffff00000003f0cf11e7fffffffff0800000","0000000ffffff800000003e02effe7fffffffdc0800000","00000007fffff000000003c066ffe7fffffffc60800000","00000003fffff8000000001f0007fffffffffe23800000","00000001fffff000000001ff000ffffffffffe0e000000","00000000ffffc000000003ffce0ffffffffffe00000000","000000003ffc4000000003ffffffeffffffffe00000000","000000005fc0400000000fffffffeffffffffe00000000","000000002fc0000000001ffffff7f1fffffffc00000000","0000000017c0000000001ffffff3fe0ffffff800000000","0000000003c0b00000003ffffffbff07ffffe000000000","0000000003c6080000003ffffff9fe01fc7f4000000000","0000000001fc004000003ffffffdfe01f03f0100000000","00000000003d000000003ffffffcf801e01f8200000000","000000000007800000003ffffffee000e00f8100000000","000000000001830000003fffffff0000c0038000000000","00000000000087e000001ffffffff00040010000000000","0000000000001ff800000ffffffff000200800c0000000","0000000000000ffc000007e7ffffe00000040000000000","0000000000000fff80000001ffffc00000141800000000","0000000000001fff80000001ffff8000000a3800000000","0000000000003fff80000001ffff0000000c7a20000000","0000000000003ffff0000001fffe000000063a05000000","0000000000003ffffe000000fffc000000020303e00000","0000000000003fffff8000007ffc000000010000f40000","0000000000001fffff8000007ffc000000003001d80000","0000000000001fffff8000007ffc0000000002800c0000","0000000000000fffff0000007ffe000000000006400000","0000000000000ffffe0000007ffe30000000001c400000","00000000000007fffe000000fffe60000000007e600000","00000000000001fffe000000fff86000000000fff00010","00000000000001fffc0000007ff06000000003fff80000","00000000000001fffc0000003ff0e00000000ffff80400","00000000000001ffe00000003ff0c00000001ffffc0000","00000000000001ffc00000003fe0000000001ffffe0000","00000000000001ffc00000003fe0000000000ffffe0000","00000000000001ff800000001fc0000000000ffffe0000","00000000000001ff800000000f80000000000fe7fe0000","00000000000001ff000000000c00000000000c03fc0000","00000000000003fc000000000000000000000000fc0040","00000000000003fc000000000000000000000000700030","00000000000003e0000000000000000000000000000020","00000000000007c00000000000000000000000001800c0","00000000000003c0000000000000000000000000000180","0000000000000780000000000000000000000000000300","00000000000007c0000000000000000000000000000000","0000000000000700000000000000000000000000000000","0000000000000700000000000000000000000000000000","0000000000000380000000000000000000000000000000","0000000000000000000000000000000000000000000000"]},"u":{"l0":-128,"a1":52,"s":0.5,"cols":129,"rows":["7ffffffffffffffffffffffc1fffffff8","7fffffffffffffffffffffff3fffffff8","7fffffffffffffffffffffffffffffff8","c7ffffffffffffffffffffffffffffff8","fdffffffffffffffffffffffffffffe00","1e7fffffffffffffffffffffffffffc00","079ffffffffffffffffffffffffffe1e0","009ffffffffffffffffffffffffffcfe0","01cffffffffffffffffffffffffffbfc0","00effffffffffffffffffffffffff7fe0","00ffffffffffffffffffffffffffeffe8","00fffffffffffffffffffffffffffffe8","007fffffffffffffffffffffffffffff8","007fffffffffffffffffffffffffffff8","007fffffffffffffffffffffffffffc38","00ffffffffffffffffffffffffffff8f8","00fffffffffffffffffffffffffffc0e0","00fffffffffffffffffffffffffff0000","00ffffffffffffffffffffffffffe0000","00ffffffffffffffffffffffffffe0000","00ffffffffffffffffffffffffffe8000","00ffffffffffffffffffffffffffe0000","00fffffffffffffffffffffffffb00000","00fffffffffffffffffffffffff000000","00fffffffffffffffffffffffff000000","007ffffffffffffffffffffffff000000","007fffffffffffffffffffffffc000000","003fffffffffffffffffffffffc000000","001fffffffffffffffffffffff4000000","001fffffffffffffffffffffff0000000","000fffffffffffffffffffffff0000000","0007ffffffffffffffffffffff8000000","0007ffffffffffffffffffffff8000000","0003ffffffffffffffffffffff8000000","0001ffffffffffffffffffffff0000000","0000fffffffffffffffffffffc0000000","00001ffffffffffffffffffff80000000","000007ffffffffffffffffffc00000000","000003ffffffffffffffffffc00000000","000003ffffffffffffffffff000000000","000001fffffffffffffffffe000000000","000001e7fffffffffffffffc000000000","000000e3fffffffffffffffc000000000","000000e3fffffffffffffffc000000000","00000061fffffffffffc077c000000000","00000030ffffffffe03c003c000000000","00000018ffffffffc000001e000000000","0000000c7fffffff0000001e000000000","0000000e3ffffffe0000001e000000000","0000001f1ffffffc0000001f000000000","0000000f0ffffffc0000000f000000000","0000000383fffffc0000000f100000000","00000000c3fffffc00000007000000000","00000000c3fffffc00000003000000000","00000000e0fffff800000000080000000","00000000607ffff800000000080000000","00000000183ffff800000000000000000","00000000081ffff800000000000000000","00000000080ffff80000003f000000000","000000000007fff8000000cfc00000000","000000000007fff800000180f80000000"]}};
  // Live: counts by metro area from public_tutor_map(), never a school, street or name.
  var SB="https://annjjvxxpfkxqzznwlcv.supabase.co", SBK="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  // used only if the live count can't load
  var FALLBACK={total:12,regions:[{label:"South Florida",n:5,lat:26.0,lon:-80.25},{label:"Dallas area",n:4,lat:33.0,lon:-96.8},{label:"New York and New Jersey",n:2,lat:40.78,lon:-73.95},{label:"Atlanta area",n:1,lat:33.75,lon:-84.39}]};
  function decode(g){
    var out=[];
    g.rows.forEach(function(hex,r){ var lat=g.a1-r*g.s;
      for(var j=0;j<hex.length;j++){ var v=parseInt(hex.charAt(j),16); if(!v) continue;
        for(var b=0;b<4;b++) if(v&(8>>b)){ var col=j*4+b; if(col<g.cols) out.push(g.l0+col*g.s,lat); } } });
    return out;
  }
  // One fetch feeds both maps (About us and the home page).
  var mapData=null;
  function getMapData(cb){
    if(!mapData) mapData=new Promise(function(res){
      var done=false, timer=setTimeout(function(){ if(!done){ done=true; res(FALLBACK); } },6000);
      fetch(SB+"/rest/v1/rpc/public_tutor_map",{method:"POST",headers:{"apikey":SBK,"Content-Type":"application/json"},body:"{}"})
        .then(function(r){ if(!r.ok) throw 0; return r.json(); })
        .then(function(d){ if(done) return; done=true; clearTimeout(timer); res(d&&d.regions?d:FALLBACK); })
        .catch(function(){ if(done) return; done=true; clearTimeout(timer); res(FALLBACK); });
    });
    mapData.then(cb);
  }
  var MAPBOX='<div class="mapbox"><canvas aria-hidden="true"></canvas><div class="pins" aria-hidden="true"></div></div><ul class="maplegend" aria-live="polite"></ul>';
  function tutorMap(){
    var today=$("#v-about #today");
    if(today){
      var sec=document.createElement("div"); sec.className="aboutblock tmap"; sec.id="where";
      sec.innerHTML='<div class="head"><p class="eyebrow">Where our tutors are</p><h2>Our tutors on the map</h2></div>'+MAPBOX+
        '<p class="hint">Counts are by metro area and update as new tutors join.</p>';
      today.after(sec); mapIn(sec); honors(function(b){ sec.appendChild(b); });
      if(location.hash==="#where") sec.scrollIntoView();
    }
    // Dec 9 (Cami): a small map on the home page, right below the reviews, with a link to the full map on About us.
    var rev=$("#v-home #reviewsSec");
    if(rev){
      var hs=document.createElement("section"); hs.id="homeMap"; hs.setAttribute("aria-label","Where our tutors are");
      hs.innerHTML='<div class="wrap"><div class="head"><p class="eyebrow">Where our tutors are</p><h2>Our tutors on the map.</h2></div>'+
        '<div class="tmap mini">'+MAPBOX+'</div><a class="textlink fullmap" href="#where">Click to see the full map <span aria-hidden="true">→</span></a></div>';
      rev.after(hs); mapIn($(".tmap",hs)); honors(function(b){ var fm=$(".fullmap",hs); fm.parentNode.insertBefore(b,fm); });
    }
  }
  function mapIn(sec){
    var box=$(".mapbox",sec), c=$("canvas",sec), x=c.getContext("2d"), pinsEl=$(".pins",sec), leg=$(".maplegend",sec);
    var world=decode(DOTS.w), us=decode(DOTS.u), dpr=Math.min(2,window.devicePixelRatio||1), W=0, H=0, T=0, PLACES=[], total=0, seen=false, ready=false;
    function build(data){
      total=+data.total||0; PLACES=(data.regions||[]).filter(function(r){ return r&&r.n>0&&isFinite(r.lat)&&isFinite(r.lon); }).slice(0,40)
        .map(function(r){ return {label:r.label,lat:+r.lat,lon:+r.lon,n:+r.n}; }); // own copy per map, so the two maps never share dots
      pinsEl.innerHTML=""; leg.innerHTML="";
      var tl=document.createElement("li"); tl.className="all"; tl.innerHTML="<b>0</b><span>tutors</span>"; leg.appendChild(tl); tl.n=total;
      PLACES.forEach(function(p,i){
        var pin=document.createElement("span"); pin.className="pin"; pin.style.setProperty("--z",Math.min(40,18+p.n*3)+"px"); pin.style.setProperty("--i",i);
        pin.innerHTML="<i></i><b></b><em></em>"; pin.querySelector("b").textContent=p.n; pin.querySelector("em").textContent=p.label;
        pinsEl.appendChild(pin); p.el=pin;
        var li=document.createElement("li"); li.innerHTML='<b>0</b><span></span>'; li.lastChild.textContent=p.label; leg.appendChild(li); p.li=li;
        // Dec 9 (Cami): just dots. A dot shows its area name on hover (CSS) or tap; pointing at a legend name lights up its dot.
        li.setAttribute("data-pin","");
        li.addEventListener("mouseenter",function(){ show(pin); }); li.addEventListener("mouseleave",function(){ show(null); });
        li.addEventListener("click",function(){ show(pin.classList.contains("on")?null:pin); });
        pin.addEventListener("click",function(e){ e.stopPropagation(); show(pin.classList.contains("on")?null:pin); });
      });
      ready=true; draw(T); if(seen) go();
    }
    function show(el){ $$(".pin",pinsEl).forEach(function(q){ q.classList.toggle("on",q===el); }); }
    document.addEventListener("click",function(e){ if(!sec.contains(e.target)||!e.target.closest(".pin,.maplegend li")) show(null); });
    var Y=1.22, A={lon:10,lat:12}, B={lon:-95.5,lat:36.6};
    function spanFor(t){
      var sw=360, su=Math.max(64,30*Y*W/Math.max(1,H));
      return Math.exp(Math.log(sw)+(Math.log(su)-Math.log(sw))*t);
    }
    function cam(t){ var e=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2; return {lon:A.lon+(B.lon-A.lon)*e,lat:A.lat+(B.lat-A.lat)*e,span:spanFor(e)}; }
    function dots(pts,cm,step,alpha,col){
      if(alpha<=.01) return;
      var k=W/cm.span, rad=Math.max(.9,Math.min(step*k*.32,4.2)), cx=W/2, cy=H/2;
      x.globalAlpha=alpha; x.fillStyle=col; x.beginPath();
      for(var i=0;i<pts.length;i+=2){
        var sx=cx+(pts[i]-cm.lon)*k, sy=cy-(pts[i+1]-cm.lat)*Y*k;
        if(sx<-5||sx>W+5||sy<-5||sy>H+5) continue;
        x.moveTo(sx+rad,sy); x.arc(sx,sy,rad,0,6.2832);
      }
      x.fill(); x.globalAlpha=1;
    }
    function sm(a,b,t){ t=Math.min(1,Math.max(0,(t-a)/(b-a))); return t*t*(3-2*t); }
    function draw(t){
      T=t; if(!W) return; var cm=cam(t), col=cv("--pen","#2A3BD1");
      x.setTransform(dpr,0,0,dpr,0,0); x.clearRect(0,0,W,H);
      var flat=1-sm(0,.55,G);
      dots(world,cm,DOTS.w.s,.26*(1-sm(.45,.85,t))*flat,col);
      dots(us,cm,DOTS.u.s,.3*sm(.55,.95,t)*flat,col);
      if(G>.001) globe(col);
      var k=W/cm.span, eg=sm(0,.6,G);
      PLACES.forEach(function(p){
        var sx=W/2+(p.lon-cm.lon)*k, sy=H/2-(p.lat-cm.lat)*Y*k, back=false;
        // Dec 9 (Cami): the tutor dots stay on the globe and spin with it; dots on the far side hide.
        if(eg>0){ var g=gproj(p.lon,p.lat); sx+=(g.x-sx)*eg; sy+=(g.y-sy)*eg; back=g.z<0&&G>.3; }
        var fx=sx/W;
        p.el.style.left=(fx*100).toFixed(2)+"%"; p.el.style.top=(sy/H*100).toFixed(2)+"%";
        p.el.className="pin "+(fx>.72?"s-t":(fx<.55&&fx>.2)?"s-l":"s-r")+(p.el.classList.contains("on")?" on":"")+(back?" back":"");
        p.el.style.visibility=(sx<-20||sx>W+20||sy<-20||sy>H+20)?"hidden":"";
      });
    }
    // Dec 9 (Cami): on the home map, hover (or tap on a phone) turns the flat map into a spinning globe; the tutor dots ride along as plain dots.
    var G=0, Gto=0, ROT=-95, spin=0;
    function gR(){ return Math.min(W,H)*.44*(.72+.28*sm(.25,1,G)); }
    function gproj(lon,lat){
      var D=Math.PI/180, p0=.38, la=lat*D, dl=(lon-ROT)*D, cl=Math.cos(la), cd=Math.cos(dl), R=gR();
      return {x:W/2+R*cl*Math.sin(dl), y:H/2-R*(Math.cos(p0)*Math.sin(la)-Math.sin(p0)*cl*cd), z:Math.sin(p0)*Math.sin(la)+Math.cos(p0)*cl*cd};
    }
    function globe(col){
      var e=sm(.25,1,G), R=gR(), cx=W/2, cy=H/2, p0=.38, sp0=Math.sin(p0), cp0=Math.cos(p0), D=Math.PI/180, rad=Math.max(.8,R/150);
      x.globalAlpha=.07*e; x.strokeStyle=col; x.lineWidth=1.5; x.beginPath(); x.arc(cx,cy,R,0,6.2832); x.stroke();
      var front=[], back=[];
      for(var i=0;i<world.length;i+=2){
        var la=world[i+1]*D, dl=(world[i]-ROT)*D, cl=Math.cos(la), cd=Math.cos(dl);
        var z=sp0*Math.sin(la)+cp0*cl*cd, px=cx+R*cl*Math.sin(dl), py=cy-R*(cp0*Math.sin(la)-sp0*cl*cd);
        (z>=0?front:back).push(px,py);
      }
      function put(a,al){ x.globalAlpha=al; x.fillStyle=col; x.beginPath(); for(var j=0;j<a.length;j+=2){ x.moveTo(a[j]+rad,a[j+1]); x.arc(a[j],a[j+1],rad,0,6.2832); } x.fill(); }
      put(back,.07*e); put(front,.5*e); x.globalAlpha=1;
    }
    function toGlobe(on){
      Gto=on?1:0; sec.classList.toggle("globe",on); sec.classList.add("spun");
      if(RM){ G=Gto; draw(T); return; }
      if(spin) return;
      var last=performance.now();
      spin=requestAnimationFrame(function f(now){
        var dt=Math.min(64,Math.max(0,now-last)); last=now;
        G+=(Gto>G?1:-1)*dt/650; G=Math.min(1,Math.max(0,G)); ROT-=dt*.018;
        draw(T);
        if(Gto===1||G>0) spin=requestAnimationFrame(f); else spin=0;
      });
    }
    if(sec.classList.contains("mini")){
      box.addEventListener("pointerenter",function(e){ if(e.pointerType==="mouse") toGlobe(true); });
      box.addEventListener("pointerleave",function(e){ if(e.pointerType==="mouse") toGlobe(false); });
      box.addEventListener("click",function(e){
        if(e.pointerType==="mouse"||(e.detail&&matchMedia("(hover:hover)").matches)){ location.hash="#where"; return; }
        toGlobe(!Gto);
      });
      document.addEventListener("click",function(e){ if(Gto&&!box.contains(e.target)) toGlobe(false); });
    }
    function size(){ W=box.clientWidth; H=box.clientHeight; c.width=W*dpr; c.height=H*dpr; c.style.width=W+"px"; c.style.height=H+"px"; draw(T); }
    size(); themed(function(){ draw(T); });
    if(window.ResizeObserver) new ResizeObserver(size).observe(box);
    function land(){
      sec.classList.add("landed");
      countUp(leg.firstChild.firstChild,total,900);
      PLACES.forEach(function(p,i){ setTimeout(function(){ countUp(p.li.firstChild,p.n,900); },RM?0:120+i*140); });
    }
    var went=false;
    function go(){
      if(went||!ready) return; went=true;
      if(RM){ draw(1); land(); return; }
      var t0=performance.now(), D=2400;
      (function f(now){ var k=Math.min(1,Math.max(0,(now-t0)/D)); draw(k); if(k<1) requestAnimationFrame(f); else land(); })(t0);
    }
    onSee(box,function(){ seen=true; go(); },.45);
    getMapData(build);
  }

  /* ---------- Under both tutor maps: what our tutors have earned ---------- */
  // Dec 9 (Cami): totals across all tutors from public_tutor_honors(). Totals only, never a name or one tutor's grades.
  // A-, A and A+ count as A. No 4s for now. Dec 9: SAT Math 750+, SAT Reading and Writing 750+, SAT 1500+, ACT 35+ (her ask).
  // Counts are read live from the database on every page load, so they change as soon as a tutor's profile changes. If the live totals can't load, the block stays hidden rather than show old numbers.
  var HON=[["ap5","5","AP exam 5s"],["a","A","A's in their classes"],["sat_math","750+","SAT Math scores of 750+"],["sat_rw","750+","SAT Reading and Writing scores of 750+"],["sat1500","1500+","SAT scores of 1500+"],["act35","35+","ACT scores of 35+"]];
  var honData=null;
  function getHonors(cb){
    if(!honData) honData=new Promise(function(res){
      if(window.THINKR_HONORS_PREVIEW){ res(window.THINKR_HONORS_PREVIEW); return; }
      var done=false, timer=setTimeout(function(){ if(!done){ done=true; res(null); } },6000);
      fetch(SB+"/rest/v1/rpc/public_tutor_honors",{method:"POST",headers:{"apikey":SBK,"Content-Type":"application/json"},body:"{}"})
        .then(function(r){ if(!r.ok) throw 0; return r.json(); })
        .then(function(d){ if(done) return; done=true; clearTimeout(timer); res(d&&typeof d==="object"?d:null); })
        .catch(function(){ if(done) return; done=true; clearTimeout(timer); res(null); });
    });
    honData.then(cb);
  }
  function honors(where){
    var box=document.createElement("div"); box.className="honors"; box.hidden=true;
    box.innerHTML='<p class="eyebrow">What our tutors earned</p><ul class="hon-row"></ul>'+
      '<p class="hint">Totals across all our tutors, from the grades on their approved profiles. They go up as new tutors join.</p>';
    where(box);
    getHonors(function(d){
      if(!d) return;
      var row=$(".hon-row",box), cells=[];
      HON.forEach(function(h){
        var n=Math.max(0,Math.floor(+d[h[0]]||0)); if(!n) return;
        var li=document.createElement("li"); li.className="hon"; li.setAttribute("data-k",h[0]);
        li.innerHTML='<span class="hon-mark" aria-hidden="true"></span><span class="odo" aria-hidden="true"></span><span class="hon-lbl"></span><span class="vh"></span>';
        $(".hon-mark",li).textContent=h[1]; if(h[1].length>3) $(".hon-mark",li).classList.add("hon-long"); $(".hon-lbl",li).textContent=h[2]; $(".vh",li).textContent=n+" "+h[2];
        var odo=$(".odo",li), digits=String(n).split("");
        digits.forEach(function(ch,i){
          var reel=document.createElement("span"); reel.className="reel";
          var strip=document.createElement("span"); strip.className="strip";
          var loops=RM?0:1+i, d=+ch, html="";
          for(var l=0;l<loops;l++) for(var k=0;k<10;k++) html+="<span>"+k+"</span>";
          for(var k2=0;k2<=d;k2++) html+="<span>"+k2+"</span>";
          strip.innerHTML=html; strip.dataset.to=loops*10+d; reel.appendChild(strip); odo.appendChild(reel);
        });
        row.appendChild(li); cells.push(li);
      });
      if(!cells.length) return;
      box.hidden=false;
      // Dec 9 (Cami, "Star, push now"): the scores sit around the Thinkr star, half on each side.
      var star=cells.length>=2, half=Math.ceil(cells.length/2), core=null;
      if(star){
        box.classList.add("star"); row.style.setProperty("--rows",half);
        cells.forEach(function(li,ci){ var right=ci>=half; li.style.gridColumn=right?"3":"1"; li.style.gridRow=String((right?ci-half:ci)+1); li.dataset.r=right?ci-half:ci; li.dataset.c=right?1:0; });
        core=document.createElement("li"); core.className="hon-core"; core.setAttribute("aria-hidden","true"); core.style.gridRow="1 / "+(half+1);
        core.innerHTML='<span class="hon-disc"><b>\u2726</b><small>thinkr</small></span>';
        row.appendChild(core);
      }
      if(RM){ box.classList.add("rolled"); cells.forEach(function(li){ $$(".strip",li).forEach(function(s){ s.style.transform="translateY("+(-s.dataset.to)+"em)"; }); }); return; }
      // Dec 9 (Cami, "add both"): each tile flips in one after another, then its score rolls and a gold shine sweeps across it as it lands.
      box.classList.add("armed");
      onSee(box,function(){
        box.classList.add("rolling");
        // the star spins in first, then each tile bursts out of it to its own place
        var cr=core&&core.getBoundingClientRect();
        if(core) core.classList.add("in");
        cells.forEach(function(li,ci){
          var start=ci*160+350;
          if(core){
            var r=li.getBoundingClientRect(), bd=650+(+li.dataset.r)*120+(+li.dataset.c)*60;
            li.style.setProperty("--dx",Math.round((cr.left+cr.width/2)-(r.left+r.width/2))+"px");
            li.style.setProperty("--dy",Math.round((cr.top+cr.height/2)-(r.top+r.height/2))+"px");
            li.style.setProperty("--bd",bd+"ms"); start=bd+450;
          }
          li.style.setProperty("--ci",ci); li.classList.add("flip");
          var strips=$$(".strip",li);
          strips.forEach(function(s,i){
            var dur=1500+i*260+ci*120;
            s.style.transitionDuration=dur+"ms,"+dur+"ms"; s.style.transitionDelay=start+"ms";
          });
          void li.offsetWidth;
          strips.forEach(function(s){ s.style.transform="translateY("+(-s.dataset.to)+"em)"; s.classList.add("go"); });
          var last=strips[strips.length-1]; last.addEventListener("transitionend",function te(e){ if(e.propertyName!=="transform") return; last.removeEventListener("transitionend",te); li.classList.add("landed"); });
        });
      },.4);
    });
  }

  /* ---------- Become a tutor and Pricing: the Loyalty Ladder fills in ---------- */
  var STEPS=[["Hours 1 to 3",70],["Hours 4 to 9",80],["Hour 10 on",85]];
  function ladder(){
    var pay=$$("#v-tutors .point .tag").filter(function(t){ return t.textContent.trim()==="Pay"; })[0], grid=pay&&pay.closest(".grid3");
    if(grid){
      var d=document.createElement("div"); d.className="ladder";
      d.innerHTML='<p class="eyebrow">Loyalty Ladder</p><ol></ol>';
      STEPS.forEach(function(s,i){
        var li=document.createElement("li"); li.style.setProperty("--v",s[1]+"%"); li.style.setProperty("--i",i);
        li.innerHTML='<span class="lh"></span><span class="lb"><i></i></span><b>You keep <span>0</span>%</b>';
        li.firstChild.textContent=s[0]; d.querySelector("ol").appendChild(li);
      });
      grid.after(d);
      onSee(d,function(){ d.classList.add("fill"); $$("li",d).forEach(function(li,i){ setTimeout(function(){ countUp($("b span",li),STEPS[i][1],1000); },RM?0:i*380); }); },.4);
    }
    var cards=$$("#loyalty-ladder .grid3 .point");
    if(cards.length===3){
      cards.forEach(function(cd,i){ var b=document.createElement("span"); b.className="lb mini"; b.setAttribute("aria-hidden","true"); b.style.setProperty("--v",STEPS[i][1]+"%"); b.style.setProperty("--i",i); b.innerHTML="<i></i>"; cd.appendChild(b); });
      var wrap=$("#loyalty-ladder"); onSee(wrap,function(){ wrap.classList.add("fill"); },.3);
    }
  }

  /* ---------- Book now and Apply: a pen ticks off each finished step ---------- */
  var TICK='<svg viewBox="0 0 20 16" aria-hidden="true"><path d="M2.5 8.8c1.6 1.1 3 2.6 4.2 4.6C9 8.6 12.6 4.4 17.5 2"/></svg>';
  function penChecks(){
    ["bk-prog","ap-prog"].forEach(function(id){
      var ol=document.getElementById(id); if(!ol) return;
      ol.classList.add("inked");
      function sync(){
        var lis=$$(":scope > li",ol), on=lis.filter(function(li){ return li.classList.contains("on"); }).length;
        lis.forEach(function(li,i){
          var done=i<on-1, has=li.querySelector("svg");
          if(done&&!has) li.insertAdjacentHTML("beforeend",TICK);
          if(!done&&has) has.remove();
        });
      }
      new MutationObserver(sync).observe(ol,{subtree:true,attributes:true,attributeFilter:["class"],childList:true});
      sync();
    });
  }


  /* ---------- Safety: the points become a stack of cards you click, swipe or arrow through ---------- */
  var ARR_L='<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ARR_R='<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function safetyDeck(){
    var stage=document.querySelector("#v-parents .safe"); if(!stage||stage.dataset.deck) return;
    var cards=$$(":scope > div",stage), n=cards.length; if(n<2) return;
    stage.dataset.deck="1";
    var deck=document.createElement("div"); deck.className="deck";
    deck.setAttribute("role","region"); deck.setAttribute("aria-roledescription","carousel"); deck.setAttribute("aria-label","Safety and transparency");
    stage.parentNode.insertBefore(deck,stage); deck.appendChild(stage); stage.classList.add("deckstage");
    var pad=function(x){return (x<10?"0":"")+x};
    var i=0, all=false;
    cards.forEach(function(c,k){
      c.classList.remove("reveal","seen"); c.classList.add("dcard");
      c.setAttribute("role","group"); c.setAttribute("aria-roledescription","slide"); c.setAttribute("aria-label",(k+1)+" of "+n);
      c.insertAdjacentHTML("afterbegin",'<span class="dnum" aria-hidden="true">'+pad(k+1)+' / '+pad(n)+'</span>');
      var h=c.querySelector("h3"); if(h) h.scrollIntoView=function(o){ if(!all) go(k); deck.style.scrollMarginTop="96px"; Element.prototype.scrollIntoView.call(deck,o); };
    });
    var bar=document.createElement("div"); bar.className="deckbar";
    bar.innerHTML='<button type="button" class="dbtn prev" aria-label="Previous">'+ARR_L+'</button><div class="dots"></div><span class="dcount" aria-live="polite"></span><button type="button" class="dbtn next" aria-label="Next">'+ARR_R+'</button>';
    deck.appendChild(bar);
    var allBtn=document.createElement("button"); allBtn.type="button"; allBtn.className="dall"; allBtn.setAttribute("aria-pressed","false"); allBtn.textContent="Show all "+n;
    deck.appendChild(allBtn);
    var dots=$(".dots",bar), count=$(".dcount",bar);
    cards.forEach(function(c,k){ var b=document.createElement("button"); b.type="button"; b.setAttribute("aria-label",(k+1)+" of "+n); b.addEventListener("click",function(){go(k)}); dots.appendChild(b); });
    var dotEls=$$("button",dots);

    function size(){
      if(all){ stage.style.height=""; cards.forEach(function(c){c.style.minHeight=""}); return; }
      cards.forEach(function(c){c.style.minHeight=""});
      var h=0; cards.forEach(function(c){h=Math.max(h,c.offsetHeight)}); if(!h) return;
      cards.forEach(function(c){c.style.minHeight=h+"px"});
      stage.style.height=(h+40)+"px";
    }
    function render(){
      cards.forEach(function(c,k){
        if(all){ c.style.transform=""; c.style.opacity=""; c.style.zIndex=""; c.inert=false; c.removeAttribute("aria-hidden"); c.classList.remove("front"); return; }
        var d=k-i, t, o;
        if(d<0){ t="translate(-112%,12px) rotate(-6deg)"; o=0; }
        else if(d===0){ t="none"; o=1; }
        else { var s=Math.min(d,3); t="translateY("+(s*13)+"px) scale("+(1-s*.04)+")"; o=d>3?0:1-s*.22; }
        c.style.transform=t; c.style.opacity=o; c.style.zIndex=n-Math.abs(d);
        c.inert=d!==0; if(d!==0) c.setAttribute("aria-hidden","true"); else c.removeAttribute("aria-hidden");
        c.classList.toggle("front",d===0);
      });
      count.textContent=(i+1)+" of "+n;
      dotEls.forEach(function(b,k){ b.setAttribute("aria-current",k===i?"true":"false"); });
    }
    function go(k){ i=(k+n)%n; render(); }
    $(".prev",bar).addEventListener("click",function(){go(i-1)});
    $(".next",bar).addEventListener("click",function(){go(i+1)});
    allBtn.addEventListener("click",function(){
      all=!all; deck.classList.toggle("all",all); allBtn.setAttribute("aria-pressed",all?"true":"false");
      allBtn.textContent=all?"Show one at a time":"Show all "+n; size(); render();
    });
    deck.addEventListener("keydown",function(e){
      if(all||e.target.closest("a,input,textarea")) return;
      if(e.key==="ArrowRight"){e.preventDefault();go(i+1)} else if(e.key==="ArrowLeft"){e.preventDefault();go(i-1)}
    });
    // tap the card for the next point, or drag it sideways like flipping an index card
    var drag=null, moved=false;
    stage.addEventListener("pointerdown",function(e){
      if(all||e.button>0) return; var c=e.target.closest(".dcard.front"); if(!c||e.target.closest("a")) return;
      drag={c:c,x:e.clientX,y:e.clientY,id:e.pointerId,on:false}; moved=false;
    });
    stage.addEventListener("pointermove",function(e){
      if(!drag||e.pointerId!==drag.id) return;
      var dx=e.clientX-drag.x, dy=e.clientY-drag.y;
      if(!drag.on){ if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(dy)) { if(Math.abs(dy)>12) drag=null; return; } drag.on=true; moved=true; drag.c.classList.add("drag"); try{stage.setPointerCapture(e.pointerId)}catch(_){} }
      drag.c.style.transform="translateX("+dx+"px) rotate("+(dx/26)+"deg)";
    });
    function up(e){
      if(!drag||e.pointerId!==drag.id) return;
      var d=drag; drag=null; if(!d.on) return;
      d.c.classList.remove("drag"); var dx=e.clientX-d.x;
      if(dx<-60) go(i+1); else if(dx>60) go(i-1); else render();
    }
    stage.addEventListener("pointerup",up); stage.addEventListener("pointercancel",function(e){ if(drag){ drag.c.classList.remove("drag"); drag=null; render(); } });
    stage.addEventListener("click",function(e){
      if(moved){moved=false;return} if(all||e.target.closest("a")) return;
      if(e.target.closest(".dcard.front")&&!String(getSelection()||"")) go(i+1);
    });
    new ResizeObserver(function(){ size(); }).observe(stage.parentNode);
    render(); size();
  }

  function start(){ eraser(); climb(); tutorMap(); ladder(); penChecks(); safetyDeck(); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start); else start();
})();
