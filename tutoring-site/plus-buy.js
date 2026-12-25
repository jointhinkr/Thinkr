/* Thinkr+ page: start Thinkr+, buy a cram pack, see or cancel a membership (Dec 24, 2026).
   Prices and rules live on the server (plus-checkout, thinkr_plus_can_buy). Payment happens on Stripe's page.
   vault.js owns the login and tells this file who is signed in ("thinkr:plus"). Until sales open in Admin the page
   keeps the early list, and only admins and testers see the real buttons. */
(function(){
  var view=document.getElementById("v-plus"); if(!view) return;
  var $=function(s,r){return (r||view).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||view).querySelectorAll(s))};
  var shop=null,me=null,plan="monthly",paid=(location.search.match(/[?&]paid=(plus|cram|no)\b/)||[])[1]||"",polling=false;
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function T(){return window.ThinkrPlus||{}}
  function day(iso){return new Date(iso).toLocaleDateString("en-US",{month:"long",day:"numeric",year:"numeric",timeZone:"America/New_York"})}
  function show(open){ $$("[data-when]").forEach(function(e){ e.hidden=(e.getAttribute("data-when")==="open")!==open }) }
  function flag(on){ try{ on?localStorage.setItem("thinkrBuy",Date.now()):localStorage.removeItem("thinkrBuy") }catch(e){} }
  function wants(){ try{ return Date.now()-Number(localStorage.getItem("thinkrBuy")||0)<864e5 }catch(e){ return false } }

  function load(){
    var sb=T().sb; if(!sb) return;
    return Promise.all([sb.rpc("thinkr_plus_shop"),T().user?sb.rpc("thinkr_plus_me"):{data:{plus:false}}]).then(function(r){
      if(r[0].error||r[1].error) return; // the early list stays up if this can't load
      shop=r[0].data; me=r[1].data||{plus:false}; draw(); after();
    }).catch(function(){});
  }

  function draw(){
    var on=shop.open||shop.tester;
    show(on);
    var f=shop.features||{};
    $$("[data-feat]").forEach(function(e){ var live=!!f[e.getAttribute("data-feat")]; e.textContent=live?"Open now":"Coming soon"; e.classList.toggle("now",live) });
    if(on){ plus(); cram(); }
  }

  var WHY={admin:"You're an admin, so everything is open for you.",tutor:"Thinkr tutors have Thinkr+ free.",ambassador:"Thinkr ambassadors have Thinkr+ free.",
    gold:"You're Thinkr Gold this month, so Thinkr+ is free for you."};
  function adultBox(id){ return '<label class="adult"><input type="checkbox" id="'+id+'"> <span>I\'m 18 or older, or my parent or guardian is paying or said yes to this.</span></label>' }
  function who(){ return T().user?'<p class="fine">It goes on the account you\'re logged in with: '+esc(T().user.email||"")+'. A student uses this same login to study.</p>':
    '<p class="fine">You\'ll log in or make a free account first. A parent can pay on the student\'s account.</p>' }

  // an admin who has a test membership sees it the way a member does, to try "Manage or cancel"
  function mine(){ return me.why==="admin"&&shop.tester&&!shop.open&&me.plan?"membership":me.why }

  function plus(){
    var box=$("[data-buyplus]"),test=shop.tester&&!shop.open,why=mine();
    // an admin still sees the button while sales are closed, to try the whole thing with a test card
    if(me.plus&&!(why==="admin"&&test)){
      box.innerHTML='<p class="eyebrow" style="margin:0">Your membership</p><h3 class="have">You have Thinkr+ <span class="gold">✦</span></h3>'+
        (why==="membership"?'<p>'+(me.why==="admin"?"Test membership. ":"")+(me.plan==="yearly"?"$149.99 a year":"$14.99 a month")+'. '+(me.status==="past_due"?'Your last payment didn\'t go through. Update your card to keep Thinkr+.':
          me.cancel_at_end?'You cancelled, so it ends on '+esc(day(me.period_end))+'. You won\'t be charged again.':'It renews on '+esc(day(me.period_end))+'.')+'</p>'+
          '<button class="btn ghost" type="button" data-manage>'+(me.status==="past_due"?"Update my card":me.cancel_at_end?"Manage membership":"Manage or cancel")+'</button>':'<p>'+esc(WHY[why]||"")+'</p>')+
        '<a class="btn primary" href="#plusvault" data-tovault>Open the Vault</a><p class="err" role="alert" hidden></p>';
      var m=$("[data-manage]",box); if(m) m.onclick=function(){ go(box,m,"plus-manage",{}) };
      $("[data-tovault]",box).onclick=toVault; return;
    }
    box.innerHTML=(test?'<p class="testnote">Test mode. Only you can see this, and no card is charged. Use card 4242 4242 4242 4242.</p>':'')+
      '<h3 class="have">Thinkr+</h3><p class="muted2">Every class, all year.</p>'+
      '<div class="seg" role="group" aria-label="Plan"><button type="button" data-p="monthly" aria-pressed="'+(plan==="monthly")+'">Monthly</button><button type="button" data-p="yearly" aria-pressed="'+(plan==="yearly")+'">Yearly <span class="save">Save $29</span></button></div>'+
      '<div class="price"><span class="amt">'+(plan==="yearly"?"$149.99":"$14.99")+'</span><span class="per">'+(plan==="yearly"?"a year":"a month")+'</span></div>'+
      '<div class="rules"><p>The whole Vault, with no weekly limit</p><p>Every cram pack</p><p>Unlimited Arena games once the Arena is open</p><p>Every part of Thinkr+ we add later</p></div>'+
      adultBox("pbOk")+'<button class="btn primary go" type="button" data-start>Start Thinkr+</button><p class="err" role="alert" hidden></p>'+
      '<p class="fine">Renews '+(plan==="yearly"?"at $149.99 every year":"at $14.99 every month")+' until you cancel. Cancel any time on this page. <a href="/terms/#plus" target="_blank" rel="noopener">Thinkr+ terms</a></p>'+who();
    $$("[data-p]",box).forEach(function(b){ b.onclick=function(){ plan=b.dataset.p; plus() } });
    $("[data-start]",box).onclick=function(){ buy(box,this,{kind:"plus",plan:plan},$("#pbOk",box)) };
  }

  function cram(){
    var box=$("[data-buycram]"),packs=me.packs||[],why=mine();
    var have=packs.length?'<div class="rules">'+packs.map(function(p){return '<p><span><strong>'+esc(p.name)+'</strong> is open through '+esc(day(Date.parse(p.expires_at)-1000))+'</span></p>'}).join("")+'</div>':'';
    if(why==="membership"||why==="gold"||why==="tutor"||why==="ambassador"){ box.innerHTML='<h3 class="have">Cram packs</h3><p>You already have every cram pack with Thinkr+.</p>'+have; return; }
    var ids=packs.map(function(p){return p.id}),list=(shop.cram||[]).filter(function(c){return ids.indexOf(c.id)<0});
    var now=new Date(),iso=function(d){return new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
    box.innerHTML='<h3 class="have">Cram pack</h3><p class="muted2">One class, until 3 days after your test.</p>'+have+
      '<div class="price"><span class="amt">$29.99</span><span class="per">one time</span></div>'+
      '<label for="cpClass">Class</label><select id="cpClass"><option value="">Pick your class</option>'+list.map(function(c){return '<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>'}).join("")+'</select>'+
      '<p class="fine" data-cpwhat aria-live="polite"></p>'+
      '<label for="cpDate">Test date</label><input id="cpDate" type="date" min="'+iso(now)+'" max="'+iso(new Date(now.getTime()+180*864e5))+'">'+
      adultBox("cpOk")+'<button class="btn ghost go" type="button" data-cpgo>Get this cram pack</button><p class="err" role="alert" hidden></p>'+
      '<p class="fine">One payment. It doesn\'t renew. <a href="/terms/#plus" target="_blank" rel="noopener">Thinkr+ terms</a></p>'+who();
    var sel=$("#cpClass",box);
    sel.onchange=function(){ var c=list.filter(function(x){return x.id===sel.value})[0]; $("[data-cpwhat]",box).textContent=c?c.guides+" guides and worksheets"+(c.arena?", plus unlimited Arena games for this class.":"."):"" };
    $("[data-cpgo]",box).onclick=function(){ var d=$("#cpDate",box).value;
      if(!sel.value) return err(box,"Pick your class.");
      if(!d) return err(box,"Pick your test date.");
      buy(box,this,{kind:"cram","class":sel.value,test_date:d},$("#cpOk",box)) };
  }

  function err(box,t){ var e=$(".err",box); e.textContent=t||""; e.hidden=!t }
  function toVault(e){ if(e) e.preventDefault(); var v=document.getElementById("plusvault"); v.scrollIntoView({behavior:"smooth",block:"start"}) }
  function buy(box,btn,body,ok){
    err(box,"");
    if(!ok.checked) return err(box,"Please check the box above first.");
    if(!T().user){ flag(true); toVault(); var l=document.querySelector("[data-vlede]"); if(l) l.textContent="Log in or make a free account, then you'll come right back to finish."; return; }
    body.adult=true; go(box,btn,"plus-checkout",body);
  }
  function go(box,btn,fn,body){
    var l=btn.textContent; btn.disabled=true; btn.textContent="Opening…"; err(box,"");
    T().sb.auth.getSession().then(function(r){ var s=r.data&&r.data.session; if(!s) throw new Error("Please log in again.");
      return fetch("/.netlify/functions/"+fn,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+s.access_token},body:JSON.stringify(body)}); })
    .then(function(r){ return r.json().catch(function(){return{}}) }).then(function(d){
      if(!d.ok||!/^https:\/\/(checkout|billing)\.stripe\.com\//.test(d.url||"")) throw new Error(d.error||"That didn't open. Try again in a minute.");
      flag(false); location.href=d.url; })
    .catch(function(e){ btn.disabled=false; btn.textContent=l; err(box,/fetch|network|load failed/i.test(e.message)?"Check your connection and try again.":e.message) });
  }

  /* back from Stripe, or back from logging in to buy */
  function note(t){ var n=$("[data-paidnote]"); n.textContent=t; n.hidden=!t }
  function join(){ $("#plusjoin").scrollIntoView({block:"start"}) }
  function after(){
    if(paid){
      if(paid==="no"){ note("No payment was made. You can start again any time."); join(); clean(); }
      else if(!T().user) note("Thanks! Log in below to open what you bought.");
      else if(!polling){ polling=true; join(); poll(0); }
    } else if(T().user&&wants()){ flag(false); join(); }
  }
  function clean(){ paid=""; try{ history.replaceState(null,"","/#plus") }catch(e){} }
  function got(){ return paid==="cram"?(me.packs||[]).some(function(p){return true}):me.why==="membership"||(me.why&&me.why!=="admin") }
  function poll(n){
    if(n>0&&got()||(me.why==="admin"&&n>3)){ note(paid==="cram"?"Your cram pack is open. Your guides are below.":"Welcome to Thinkr+. Everything is open."); clean(); polling=false; T().reload&&T().reload(); return; }
    if(n>20){ note("Your payment went through and your account is still updating. Refresh in a minute, or email jointhinkr@gmail.com if it isn't open."); polling=false; return; }
    note("Payment received. Opening your account…");
    setTimeout(function(){ T().sb.rpc("thinkr_plus_me").then(function(r){ if(r.data){ me=r.data; draw() } poll(n+1) }).catch(function(){ poll(n+1) }) },n<5?1500:3000);
  }
  document.addEventListener("thinkr:plus",load);
  if(T().sb) load();
  // Thinky's clip on the Thinkr+ page plays only while it's on screen.
  var tv=document.querySelector("[data-thinkyvid]");
  if(tv&&"IntersectionObserver" in window&&!matchMedia("(prefers-reduced-motion: reduce)").matches)new IntersectionObserver(function(e){e[0].isIntersecting?tv.play().catch(function(){}):tv.pause()}).observe(tv);
})();
