/* Thinkr Arena (Dec 21, 2026): Daily Spark (Terminal and Think Links) and Thinkrillion.
   Every answer is checked in the database (arena_* functions), so the page never holds an answer before you play it.
   Same login as the portal and the Vault (supabase-js, loaded only when the Arena opens). */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var root=document.getElementById("arenaApp"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
  var sb=null,started=false,user=null,stats=null,classes=[],cls=null,tab="terminal",board="daily",state={},busy=false;
  // Animations and sound live in arena-fx.js. Without it (or with Effects off) every call below does nothing and the games play the same.
  var FX=(function(){var no=function(){},yes=function(){return Promise.resolve(0)},f={can:false,on:function(){return false},effects:function(){return false},sound:function(){return false},busy:function(){return false},comet:function(a,b,o){if(o&&o.done)o.done()},catchStar:function(e,d){d()},count:function(e,n){e.textContent=Number(n).toLocaleString()+" pts"}};
    ["climb","thinky","beep","burst","buddy","react","reveal","fuse","snap","right","wrong"].forEach(function(k){f[k]=no});["dive","tumble","nova","constellation","unite","levelUp"].forEach(function(k){f[k]=yes});return window.ArenaFX||f})();
  var extras=null,LVL=function(n){return n>=13?4:n>=11?3:n>=6?2:1};
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  var toastT;function toast(t){var e=document.getElementById("arenaToast");if(!e){e=document.createElement("div");e.id="arenaToast";e.className="atoast";e.setAttribute("role","status");document.body.appendChild(e)}e.textContent=t;e.classList.add("on");clearTimeout(toastT);toastT=setTimeout(function(){e.classList.remove("on")},2200)}
  function rpc(fn,args){return sb.rpc(fn,args||{}).then(function(r){if(r.error)throw new Error(r.error.message||"Something went wrong.");return r.data})}
  function fail(e){busy=false;var g=$("#aGame");if(g)g.classList.remove("aswap");toast((e&&e.message)||"That didn't go through. Try again.")}
  function lib(){if(window.supabase&&window.supabase.createClient)return Promise.resolve();return new Promise(function(ok,no){var s=document.createElement("script");s.src=LIB;s.async=true;s.onload=ok;s.onerror=function(){no(new Error("lib"))};document.head.appendChild(s)})}
  // Levels, scores, leaderboards, profiles and avatars live in arena-players.js.
  var PL=window.ArenaPlayers&&window.ThinkrAvatar?window.ArenaPlayers({FX:FX,esc:esc,rpc:function(f,a){return rpc(f,a)},toast:function(t){toast(t)},copy:function(t){share(t)},cls:function(){return cls},cur:function(){return cur()},stats:function(){return stats||{}},playing:function(){return !!(state.run&&state.run.status==="playing")||busy||party}}):null;
  // Games with friends live in arena-party.js. While one is on, it owns the whole Arena panel.
  var party=false,PT=window.ArenaParty?window.ArenaParty({FX:FX,esc:esc,root:root,rpc:function(f,a){return rpc(f,a)},toast:function(t){toast(t)},copy:function(t){share(t)},cur:function(){return cur()},free:function(){return free()},drawQ:function(c,t){drawQ(c,t)},
    busy:function(x){if(x!==undefined)party=x;return party},home:function(){state={};render();refreshStats()},refresh:function(){return rpc("arena_my_stats").then(function(s){stats=s||stats}).catch(function(){})}}):null;
  // a friend's link: thinkr.social/?party=CODE#arena. It's kept while they log in or make an account.
  var CODE=(function(){var c=(location.search.match(/[?&]party=([A-Za-z0-9]{6})(?:&|$)/)||[])[1]||null;try{if(c)sessionStorage.setItem("arenaParty",c);else c=sessionStorage.getItem("arenaParty")}catch(e){}return c})();
  function used(){CODE=null;try{sessionStorage.removeItem("arenaParty");if(/[?&]party=/.test(location.search))history.replaceState(null,"",location.pathname+location.hash)}catch(e){}}
  function onArena(){return document.body.getAttribute("data-view")==="arena"}

  /* ---------- start ---------- */
  function start(){
    if(started)return;started=true;root.innerHTML='<p class="muted">Loading the Arena…</p>';
    lib().then(function(){
      sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      sb.auth.onAuthStateChange(function(ev,s){var u=s?s.user:null;if((u&&u.id)!==(user&&user.id)){user=u;if(PT)PT.off();boot()}});
      return sb.auth.getSession();
    }).then(function(r){user=r&&r.data&&r.data.session?r.data.session.user:null;boot()})
      .catch(function(){root.innerHTML='<div class="apanel"><p>The Arena didn\'t load. Check your connection and refresh the page.</p></div>'});
  }
  function boot(){
    rpc("arena_classes_list").then(function(c){
      classes=(c||[]).filter(function(x){return x.ladder||x.terminal||x.links});
      if(!user)return classes.length?loggedOut():closed(true);
      return rpc("arena_my_stats").then(function(s){stats=s||{};
        if(!stats.username)return pickName();
        if(!classes.length)return closed();
        var saved=null;try{saved=localStorage.getItem("arenaClass")}catch(e){}
        cls=(classes.filter(function(x){return x.slug===saved})[0]||classes[0]).slug;
        render();if(PT&&CODE){var c=CODE;used();PT.join(c)}
      });
    }).catch(fail);
  }
  function closed(guest){
    root.innerHTML='<div class="apanel" style="text-align:center"><p class="ey">Opening soon</p><h2>The Arena opens December 30.</h2><p class="muted" style="max-width:520px;margin:10px auto 0">SAT Math, AP Calculus BC, APUSH and AP Biology come first.</p>'+(guest?'<button class="alink" type="button" id="aLog" style="margin-top:12px">Log in</button>':'')+'</div>';
    if(guest)$("#aLog").onclick=loggedOut;
  }

  /* ---------- logged out: log in or make a free account ---------- */
  function loggedOut(){
    root.innerHTML='<div class="agrid2"><div class="apanel alogin"><p class="ey">'+(CODE?"A friend invited you":"Free to play")+'</p><h2>'+(CODE?"Log in to join their game":"Log in to play")+'</h2>'+
      '<p class="muted" style="margin:8px 0 0">A free account gets one game a day in any class. Your account saves your streak, your scores and your Mistake Review. Use the same login as the student portal.</p>'+
      '<form id="aIn" novalidate><label for="aEm">Email</label><input id="aEm" type="email" autocomplete="email" required><label for="aPw">Password</label><input id="aPw" type="password" autocomplete="current-password" required>'+
      '<div class="arow" style="margin-top:14px"><button class="abtn gold" type="submit">Log in</button><button class="alink" type="button" id="aNew">New here? Make a free account</button></div><p class="amsg" id="aMsg" role="alert"></p></form>'+
      '<form id="aNewF" novalidate hidden><label for="aNewEm">Your email</label><input id="aNewEm" type="email" autocomplete="email" required>'+
      '<p class="muted" style="font-size:.88rem;margin:8px 0 0">Students 13 and older make their own account. For students under 13, a parent makes the account with their own email.</p>'+
      '<div class="arow" style="margin-top:14px"><button class="abtn gold" type="submit">Email me a link to set my password</button><button class="alink" type="button" id="aBack">I have an account</button></div><p class="amsg" id="aNewMsg" role="alert"></p></form></div>'+
      '<div class="apanel"><p class="ey">How it works</p><h3>Three games, one class at a time</h3><ul class="muted" style="margin:10px 0 0;padding-left:18px">'+
      '<li><strong style="color:var(--a-ink)">Terminal</strong>: guess today\'s class term in 6 tries.</li><li><strong style="color:var(--a-ink)">Think Links</strong>: find 4 groups of 4.</li>'+
      '<li><strong style="color:var(--a-ink)">Thinkrillion</strong>: dive 15 questions deep to one Thinkrillion. The last 3 are niche concepts.</li></ul>'+
      '<p class="muted" style="margin:12px 0 0"><a href="#plus">Thinkr+</a> has no daily limit. Leaderboards show usernames only, never real names.</p></div></div>';
    $("#aIn").addEventListener("submit",function(e){e.preventDefault();var em=$("#aEm").value.trim(),pw=$("#aPw").value,m=$("#aMsg");m.className="amsg bad";
      if(!em||!pw){m.textContent="Enter your email and password.";return}
      sb.auth.signInWithPassword({email:em,password:pw}).then(function(r){if(r.error){m.textContent=/rate|many/i.test(r.error.message)?"Too many tries. Wait a few minutes.":"That email and password don't match.";return}user=r.data.user;boot()})});
    $("#aNew").onclick=function(){$("#aIn").hidden=true;$("#aNewF").hidden=false;$("#aNewEm").focus()};
    $("#aBack").onclick=function(){$("#aIn").hidden=false;$("#aNewF").hidden=true};
    $("#aNewF").addEventListener("submit",function(e){e.preventDefault();var em=$("#aNewEm").value.trim(),m=$("#aNewMsg"),b=e.target.querySelector("button[type=submit]");
      if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){m.className="amsg bad";m.textContent="Enter a real email.";return}
      b.disabled=true;sb.functions.invoke("portal-login-help",{body:{email:em,for:"family"}}).then(function(r){b.disabled=false;
        if(r.error){m.className="amsg bad";m.textContent="That didn't go through. Try again in a minute.";return}
        m.className="amsg ok";m.textContent="Check your email for a link to set your password. Then come back to the Arena and log in."})});
  }

  /* ---------- username ---------- */
  function pickName(){
    root.innerHTML='<div class="apanel alogin"><p class="ey">One more thing</p><h2>Pick your Thinkr username</h2><p class="muted" style="margin:8px 0 0">This is how you show up on leaderboards. It never shows your real name or email. 3 to 20 letters, numbers, dots or underscores. Keep it school-friendly.</p>'+
      '<form id="aUn" novalidate><label for="aUnIn">Username</label><input id="aUnIn" maxlength="21" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="mathwhiz.22"><p class="amsg" id="aUnChk" aria-live="polite"></p>'+
      '<button class="abtn gold" type="submit">Save and play</button></form></div>';
    var inp=$("#aUnIn"),out=$("#aUnChk"),tm=null,seq=0;
    inp.addEventListener("input",function(){inp.value=inp.value.replace(/\s/g,"").toLowerCase();clearTimeout(tm);var v=inp.value;if(!v){out.textContent="";return}
      tm=setTimeout(function(){var my=++seq;rpc("portal_username_available",{p:v}).then(function(d){if(my!==seq)return;out.className="amsg "+(d&&d.ok?"ok":"bad");out.textContent=d&&d.ok?"@"+d.username+" is available ✓":(d&&d.reason)||""})},300)});
    $("#aUn").addEventListener("submit",function(e){e.preventDefault();rpc("portal_set_my_username",{p:inp.value}).then(function(){fetch("/.netlify/functions/moderate-now",{method:"POST"}).catch(function(){});boot()}).catch(function(er){out.className="amsg bad";out.textContent=er.message})});
  }

  /* ---------- the daily limit: free accounts get 1 game a day, Thinkr+ and cram pack classes have no limit ---------- */
  function free(){return !!stats&&!stats.plus&&(stats.packs||[]).indexOf(cls)<0}
  function locked(){return free()&&(stats.free_left||0)<=0}
  function leftText(){return stats.plus?"Thinkr+":!free()?"Cram pack":stats.free_left>0?"1 free game today":"Free game played"}
  function limitPanel(g){
    g.innerHTML='<div class="aend"><p class="ey">'+esc(cur().name)+'</p><h2>You\'ve played your free game for today.</h2><p class="muted" style="max-width:480px;margin:10px auto 0">A new one opens at midnight Miami time, in any class. With Thinkr+ you can play every game in every class, every day.</p>'+
      '<div class="arow" style="justify-content:center;margin-top:18px"><a class="abtn gold" href="#plus">See Thinkr+</a><button class="abtn" type="button" id="aToMis">Mistake Review</button></div></div>';
    $("#aToMis",g).onclick=function(){tab="mistakes";render()};
  }

  /* ---------- the hub ---------- */
  function cur(){return classes.filter(function(x){return x.slug===cls})[0]||{}}
  function render(){
    var c=cur(),admin=classes.some(function(x){return !x.live});
    root.innerHTML=(admin?'<p class="amsg" style="margin:0 0 12px;color:var(--a-gold)">Preview: classes that aren\'t open yet show here only for admins and testers.</p>':'')+
      '<div class="abar"><div class="achips" role="group" aria-label="Pick a class">'+classes.map(function(x){return '<button type="button" data-cls="'+esc(x.slug)+'" aria-pressed="'+(x.slug===cls)+'">'+esc(x.name)+(x.live?'':' (draft)')+'</button>'}).join("")+'</div>'+
      '<div class="astreak"><span class="pill" title="Days in a row you\'ve finished a game or studied for 5 minutes">🔥 '+(stats.streak||0)+' day'+((stats.streak||0)===1?'':'s')+'</span><span class="pill" id="aLeft">'+esc(leftText())+'</span><button class="alink" type="button" id="aOut">Log out</button></div></div>'+(PL?PL.row:'')+(PT?'<div id="aParty"></div>':'')+
      (FX.can?'<div class="atools"><button type="button" id="aFx" aria-pressed="'+FX.effects()+'">✦ Effects <b>'+(FX.effects()?"on":"off")+'</b></button><button type="button" id="aSnd" aria-pressed="'+FX.sound()+'">♪ Sound <b>'+(FX.sound()?"on":"off")+'</b></button></div>':'')+
      '<div class="atabs" role="tablist">'+
        (c.terminal?'<button role="tab" data-tab="terminal" aria-selected="'+(tab==="terminal")+'"><strong>Daily Spark: Terminal</strong><span>Guess today\'s class term</span></button>':'')+
        (c.links?'<button role="tab" data-tab="links" aria-selected="'+(tab==="links")+'"><strong>Daily Spark: Think Links</strong><span>Find the 4 groups of 4</span></button>':'')+
        (c.ladder?'<button role="tab" data-tab="tk" aria-selected="'+(tab==="tk")+'"><strong>Thinkrillion</strong><span>15 questions to a Thinkrillion</span></button>':'')+
        '<button role="tab" data-tab="mistakes" aria-selected="'+(tab==="mistakes")+'"><strong>Mistake Review</strong><span>'+(stats.mistakes||0)+' to review</span></button></div>'+
      '<div class="'+(tab==="tk"?"agrid1":"agrid2")+'"><div class="agstage"><div class="adaily" id="aDaily"></div><div class="apanel" id="aGame" aria-live="polite"></div></div><div class="apanel" id="aBoard"></div></div>'+
      '<p class="anote">Questions are written by Thinkr. Once a tutor has checked one, it says so. See something wrong? Tap Report and we\'ll look at it.</p>';
    $$("[data-cls]").forEach(function(b){b.onclick=function(){cls=b.dataset.cls;try{localStorage.setItem("arenaClass",cls)}catch(e){}state={};render()}});
    $$("[data-tab]").forEach(function(b){b.onclick=function(){if(state.run&&state.run.status==="playing"&&state.run.mode==="ranked"&&tab==="tk"){toast("Finish your Ranked dive or come up first.");return}tab=b.dataset.tab;render()}});
    $("#aOut").onclick=function(){sb.auth.signOut().then(function(){user=null;state={};if(PL)PL.reset();if(PT)PT.off();boot()})};
    if(!$("[data-tab=\""+tab+"\"]")){var f=$("[data-tab]");tab=f?f.dataset.tab:"mistakes";$$("[data-tab]").forEach(function(b){b.setAttribute("aria-selected",b.dataset.tab===tab)})}
    var x=$("#aFx");if(x)x.onclick=function(){FX.effects(!FX.effects());render()};if(x=$("#aSnd"))x.onclick=function(){FX.sound(!FX.sound());x.setAttribute("aria-pressed",FX.sound());$("b",x).textContent=FX.sound()?"on":"off"};
    root.classList.toggle("acalm",FX.can&&!FX.on());FX.buddy($("#aDaily"));daily();loadExtras();
    ({terminal:terminal,links:links,tk:tkHome,mistakes:mistakes})[tab]();
    lb();if(PL){PL.paint();PL.load()}if(PT){PT.paint();PT.load()}
  }
  /* ---------- today's challenge, personal bests and the last 7 days ---------- */
  var CH={terminal4:["Solve Terminal in 4 tries or fewer","terminal"],links1:["Finish Think Links with 1 mistake or less","links"],dive5:["Get 5 right in one Thinkrillion dive","tk"],dive8:["Get 8 right in one Thinkrillion dive","tk"]};
  function daily(){
    var e=$("#aDaily"),x=extras&&extras.cls===cls?extras:null,c=x&&x.challenge,t=c&&(c.done||!locked()||state.run||(state.t&&!state.t.done&&!state.t.limit)||(state.l&&!state.l.done&&!state.l.limit))&&CH[c.kind],w=(x&&x.week)||[],box=$(".adin",e);if(!e)return;
    if(!box){box=document.createElement("div");box.className="adin";e.insertBefore(box,e.firstChild)}
    box.innerHTML=(t?'<button type="button" class="achal'+(c.done?" done":"")+'" id="aChal"><i aria-hidden="true">'+(c.done?"★":"☆")+'</i><span><small>'+(c.done?"Today\'s challenge done":"Today\'s challenge")+'</small><strong>'+esc(t[0])+'</strong>'+(!c.done&&c.goal>1&&c.got?'<em>Best today: '+c.got+' of '+c.goal+'</em>':'')+'</span></button>':'')+
      (w.length?'<div class="aweek" role="img" aria-label="You played '+w.filter(Boolean).length+' of the last 7 days">'+w.map(function(d){return '<i class="'+(d?"on":"")+'">'+(d?"✦":"·")+'</i>'}).join("")+'</div>':'');
    var b=$("#aChal",e);if(b)b.onclick=function(){if(t[1]===tab)return;var go=$('[data-tab="'+t[1]+'"]');if(go)go.click()};
  }
  function loadExtras(){var c=cls,was=extras&&extras.cls===c&&extras.challenge?extras.challenge.done:null;return rpc("arena_extras",{p_class:c}).then(function(x){if(!x||c!==cls)return;x.cls=c;extras=x;daily();bestLine();
    if(was===false&&x.challenge&&x.challenge.done){FX.comet($("#aGame"),$("#aChal i"),{dur:700,r:10,tail:14,done:function(){FX.burst($("#aChal i"),22)}});FX.react("cheer","Challenge done!",2400);toast("Today's challenge: done!")}}).catch(function(){})}
  function refreshStats(){loadExtras();if(PL)PL.load();return rpc("arena_my_stats").then(function(s){stats=s||stats;var f=$("#aLeft");if(f)f.textContent=leftText();var p=$(".astreak .pill");if(p)p.textContent="🔥 "+(stats.streak||0)+" day"+((stats.streak||0)===1?"":"s")})}
  // only a real check by a tutor puts this line on a question
  function CKD(x){return x&&x.checked?'<p class="ackd">✓ Checked by a Thinkr tutor</p>':""}
  // we took this one out while it was open: carry on with a new one, and nothing is lost
  var SWAP="We took that one out, so here's a new one. You didn't lose any points.";
  function stale(kind,e){
    if(kind==="run"){if(!/next question first/.test((e&&e.message)||""))return fail(e);return rpc("arena_run_next",{p_run:state.run.run}).then(function(r){busy=false;state.run=r;state.hint=null;state.res=null;drawRun();toast(SWAP)}).catch(fail)}
    var t=kind==="terminal",old=t?state.t:state.l;
    rpc(t?"arena_terminal":"arena_links",{p_class:cls}).then(function(d){if(!d||!old||!d.item_id||d.item_id===old.item_id)return fail(e);busy=false;if(t){state.t=d;state.cur="";drawT()}else{state.l=d;state.sel=[];state.tried=[];drawL()}toast(SWAP)}).catch(function(){fail(e)});
  }
  function report(kind,id){
    var g=$("#aGame"),box=document.createElement("div");box.className="abox ahint";
    box.innerHTML='<label for="aRep" style="font-weight:700">What\'s wrong with it?</label><textarea id="aRep" rows="2" maxlength="500" style="width:100%;margin-top:6px;border-radius:10px;border:1px solid var(--a-line);background:#0d0e17;color:var(--a-ink);padding:8px;font:inherit" placeholder="Wrong answer, typo, two answers could be right…"></textarea><div class="arow" style="margin-top:8px"><button class="abtn gold" type="button" id="aRepGo">Send report</button><button class="alink" type="button" id="aRepNo">Cancel</button></div>';
    g.appendChild(box);$("#aRep",box).focus();
    $("#aRepNo",box).onclick=function(){box.remove()};
    $("#aRepGo",box).onclick=function(){rpc("arena_report",{p_kind:kind,p_item:id,p_note:$("#aRep",box).value}).then(function(){box.remove();toast("Thanks! The Thinkr team will check it.")}).catch(fail)};
  }
  // With avatars loaded, sharing opens a picture of the score. Without them it copies the text, like before.
  function sharing(card,text){if(!PL)return share(text);card.text=text;PL.share(card)}
  function share(text){(navigator.clipboard?navigator.clipboard.writeText(text):Promise.reject()).then(function(){toast("Copied! Paste it anywhere.")},function(){toast("Couldn't copy here.")})}

  /* ---------- leaderboard ---------- */
  function lb(){
    var b=$("#aBoard");if(!b)return;if(PL)return PL.boards();
    b.innerHTML='<p class="ey">Today\'s leaderboard · '+esc(cur().name||"")+'</p><div class="aseg" role="group"><button type="button" data-b="daily" aria-pressed="'+(board==="daily")+'">Daily Spark</button><button type="button" data-b="thinkrillion" aria-pressed="'+(board==="thinkrillion")+'">Thinkrillion</button></div><ol class="alb" id="aLb"><li class="muted">Loading…</li></ol>'+
      '<p class="muted" style="font-size:.85rem;margin:12px 0 0">'+(board==="daily"?"Terminal plus Think Links points today.":"Best Ranked run today. Practice runs don't count.")+' Resets at midnight Miami time.</p>';
    $$("[data-b]",b).forEach(function(x){x.onclick=function(){board=x.dataset.b;lb()}});
    rpc("arena_leaderboard",{p_class:cls,p_board:board}).then(function(d){
      var rows=(d&&d.rows)||[],me=d&&d.me,ol=$("#aLb");
      ol.innerHTML=rows.length?rows.map(function(r){return '<li class="'+(r.me?"me":"")+'"><b>'+r.rank+'</b>@'+esc(r.username)+'<em>'+Number(r.score).toLocaleString()+'</em></li>'}).join(""):'<li class="muted">No scores yet today. Be the first!</li>';
      if(me&&!rows.some(function(r){return r.me}))ol.insertAdjacentHTML("beforeend",'<li class="me"><b>'+me.rank+'</b>You<em>'+Number(me.score).toLocaleString()+'</em></li>');
    }).catch(function(){});
  }

  /* ---------- Terminal ---------- */
  function terminal(){
    var g=$("#aGame");g.innerHTML='<p class="muted">Loading today\'s word…</p>';
    rpc("arena_terminal",{p_class:cls}).then(function(d){if(d.limit)return limitPanel(g);state.t=d;state.cur="";drawT()}).catch(fail);
  }
  function drawT(flip){
    var d=state.t,g=$("#aGame");if(!d||!g)return;g.className="apanel";var hold=flip!==undefined&&FX.on(),done=d.done&&!hold;
    if(d.none){g.innerHTML='<p>No Terminal word for this class yet. Check back soon.</p>';return}
    var L=d.length,rows="",keys={};
    (hold?d.guesses.slice(0,-1):d.guesses||[]).forEach(function(x){x.w.split("").forEach(function(ch,i){var r=x.r[i],rk={x:1,b:2,g:3};if(!keys[ch]||rk[r]>rk[keys[ch]])keys[ch]=r})});
    for(var r=0;r<d.tries;r++){var x=d.guesses[r],cells="";for(var c=0;c<L;c++){var ch=x?x.w[c]:(r===d.guesses.length&&!d.done?state.cur[c]||"":"");var cl=x?" "+x.r[c]+(r===flip?" flip":""):(ch?" fill":"");cells+='<div class="atile'+cl+'"'+(x?' aria-label="'+esc(ch)+", "+({g:"right spot",b:"in the word, wrong spot",x:"not in the word"})[x.r[c]]+'" role="img"':'')+' style="'+(r===flip?'animation-delay:'+(c*.12)+'s':'')+'">'+esc(ch)+'</div>'}rows+='<div class="awrow" id="aw'+r+'">'+cells+'</div>'}
    var K=["QWERTYUIOP","ASDFGHJKL","⏎ZXCVBNM⌫"];
    g.innerHTML='<p class="ey">Daily Spark · Terminal · '+esc(cur().name)+'</p><h2>Guess today\'s class term.</h2><p class="muted" style="margin:6px 0 0">'+L+' letters, '+d.tries+' tries. Every answer is a real term from the class.</p>'+
      '<div class="alegend" style="margin-top:14px"><span><i class="lg"></i>Right spot</span><span><i class="lb"></i>In the word, wrong spot</span><span><i class="lx"></i>Not in the word</span></div>'+
      '<div class="awgrid">'+rows+'</div>'+(d.clue&&!d.done&&!hold?'<div class="abox ahint" style="max-width:560px;margin:0 auto 14px"><strong>Clue unlocked:</strong> '+esc(d.clue)+'</div>':'')+
      (done?'<div class="aend" style="padding:8px"><h2>'+(d.win?["Genius","Brilliant","Sharp","Solid","Nice","Phew"][d.guesses.length-1]+"!":"The term was "+esc(d.word))+'</h2><p class="muted" style="max-width:520px;margin:8px auto">'+esc(d.clue||"")+'</p><p style="font-weight:700;color:var(--a-gold)">+'+d.score+' points</p><div class="ares" id="aRes" hidden></div>'+
        '<div class="arow" style="justify-content:center"><button class="abtn gold" id="aShare">Share result</button>'+(cur().links?'<button class="abtn" id="aNext">Play Think Links →</button>':'')+'</div>'+CKD(d)+'<button class="areport" id="aRepT">Report this word</button></div>':
       '<div class="akb">'+K.map(function(row){return '<div>'+row.split("").map(function(k){return '<button type="button" class="'+(keys[k]||"")+(k==="⏎"||k==="⌫"?" wide":"")+'" data-k="'+k+'" aria-label="'+(k==="⏎"?"Enter":k==="⌫"?"Delete":k)+'">'+(k==="⏎"?"Enter":k)+'</button>'}).join("")+'</div>'}).join("")+'</div>');
    $$(".akb button",g).forEach(function(b){b.onclick=function(){tKey(b.dataset.k)}});
    var s=$("#aShare",g);var cardT={game:"Terminal",big:d.win?["Genius","Brilliant","Sharp","Solid","Nice","Phew"][d.guesses.length-1]+"!":"So close",sub:d.win?"Solved in "+d.guesses.length+(d.guesses.length===1?" try":" tries"):"All "+d.tries+" tries used",grid:d.guesses.map(function(x){return x.r.split("").map(function(c){return{g:"#1F8A4C",b:"#E9C46A",x:"#4A4C5C"}[c]})})};
    if(done&&PL){PL.result("terminal",state.fresh==="terminal",cardT);state.fresh=null}
    if(s)s.onclick=function(){sharing(cardT,"Thinkr Daily Spark · Terminal · "+cur().name+" "+(d.win?d.guesses.length:"X")+"/"+d.tries+"\n"+d.guesses.map(function(x){return x.r.split("").map(function(c){return c==="g"?"🟩":c==="b"?"🟨":"⬛"}).join("")}).join("\n")+"\nthinkr.social/#arena")};
    var n=$("#aNext",g);if(n)n.onclick=function(){tab="links";render()};
    var rp=$("#aRepT",g);if(rp)rp.onclick=function(){report("word",d.item_id)};
  }
  function tKey(k){
    var d=state.t;if(!d||d.done||d.none||busy)return;var L=d.length;
    if(k==="⌫"||k==="Backspace"){state.cur=state.cur.slice(0,-1);FX.beep("dull");return drawT()}
    if(k==="⏎"||k==="Enter"){
      if(state.cur.length<L){var r=document.getElementById("aw"+d.guesses.length);if(r){r.classList.remove("shake");void r.offsetWidth;r.classList.add("shake")}return toast("Needs "+L+" letters")}
      busy=true;rpc("arena_terminal_guess",{p_class:cls,p_guess:state.cur}).then(function(nd){busy=false;state.t=nd;state.cur="";if(nd.done){state.fresh="terminal";if(PL)PL.settle()}var n=nd.guesses.length-1,last=nd.guesses[n],mine=function(){return state.t===nd&&tab==="terminal"&&onArena()};
        drawT(n);var after=function(){if(nd.guesses.length===1||nd.done)refreshStats();if(nd.done)lb()};
        if(!FX.on())return after();
        // each letter answers one at a time, then the board opens up again
        busy=true;var row=$$("#aw"+n+" .atile"),near=(last.r.match(/[gb]/g)||[]).length;FX.reveal(row,last.r.split(""));
        setTimeout(function(){busy=false;if(!mine())return after();
          if(nd.win)return FX.constellation(row,last.w).then(function(){after();if(!mine())return;drawT();FX.react("cheer",nd.guesses.length<=3?"Brilliant!":"You got it!",2600)});
          drawT();after();if(nd.done)FX.react("shy","A new word opens tomorrow.",2600);else FX.react(near>L/2?"cheer":"think",near>L/2?"So close!":near?"Good clue.":"Try new letters.")},L*120+420)}).catch(function(e){stale("terminal",e)});return;
    }
    if(/^[A-Z]$/i.test(k)&&state.cur.length<L){state.cur+=k.toUpperCase();FX.beep("key");drawT();var at=state.cur.length-1;FX.comet($('.akb [data-k="'+k.toUpperCase()+'"]'),$$("#aw"+d.guesses.length+" .atile")[at],{dur:170,r:4,tail:6,lift:10,bend:0})}
  }
  document.addEventListener("keydown",function(e){if(!onArena()||party||tab!=="terminal"||e.metaKey||e.ctrlKey||e.altKey)return;var t=e.target;if(t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA"))return;
    if(/^[a-z]$/i.test(e.key)||e.key==="Enter"||e.key==="Backspace"){e.preventDefault();tKey(e.key)}});

  /* ---------- Think Links ---------- */
  function links(){
    var g=$("#aGame");g.innerHTML='<p class="muted">Loading today\'s puzzle…</p>';
    rpc("arena_links",{p_class:cls}).then(function(d){if(d.limit)return limitPanel(g);state.l=d;state.sel=[];state.tried=[];drawL()}).catch(fail);
  }
  function drawL(){
    var d=state.l,g=$("#aGame");if(!d||!g)return;g.className="apanel";
    if(d.none){g.innerHTML='<p>No Think Links puzzle for this class yet. Check back soon.</p>';return}
    var solved=(d.solved||[]).map(function(s){return '<div class="asolved ac'+s.i+(state.pop===s.i?" new":"")+'"><strong>'+esc(s.name)+'</strong><span>'+(s.words||[]).map(esc).join(" · ")+'</span><small>'+esc(s.why)+'</small></div>'}).join("");
    g.innerHTML='<p class="ey">Daily Spark · Think Links · '+esc(cur().name)+'</p><h2>Find the 4 groups of 4.</h2><p class="muted" style="margin:6px 0 0">Pick 4 terms that belong together. Some terms look like they fit more than one group. Tap them, or drag from one to the next.</p>'+
      '<div class="algrid">'+solved+(d.tiles||[]).map(function(t){return '<button type="button" class="alt'+(state.sel.indexOf(t)>-1?" sel":"")+'" data-t="'+esc(t)+'">'+esc(t)+'</button>'}).join("")+'<svg class="athread" aria-hidden="true"><path></path></svg></div>'+
      (d.done?'<div class="aend" style="padding:6px"><h2>'+(d.mistakes<4?"You linked them all!":"Out of tries")+'</h2><p style="font-weight:700;color:var(--a-gold)">+'+d.score+' points</p><div class="ares" id="aRes" hidden></div><div class="arow" style="justify-content:center"><button class="abtn gold" id="aShare">Share result</button>'+(cur().ladder?'<button class="abtn" id="aNext">Try Thinkrillion →</button>':'')+'</div>'+CKD(d)+'<button class="areport" id="aRepL">Report this puzzle</button></div>':
       '<div class="arow" style="justify-content:center"><span class="muted" style="font-size:.9rem">Mistakes left</span><span class="adots">'+[0,1,2,3].map(function(k){return '<i class="'+(k<4-d.mistakes?"":"off")+'"></i>'}).join("")+'</span></div>'+
       '<div class="arow" style="justify-content:center;margin-top:14px"><button class="abtn" id="aShuf">Shuffle</button><button class="abtn" id="aClr"'+(state.sel.length?'':' disabled')+'>Deselect</button><button class="abtn gold" id="aSub"'+(state.sel.length===4?'':' disabled')+'>Submit</button></div>');
    var grid=$(".algrid",g),tile=function(t){return $$(".alt",g).filter(function(b){return b.dataset.t===t})[0]},from=null,drag=false,quiet=false;
    // the gold thread runs through the tiles you've picked, in the order you picked them
    function thread(){var o=grid.getBoundingClientRect(),p=state.sel.map(tile).filter(Boolean).map(function(b){var q=b.getBoundingClientRect();return[(q.left-o.left+q.width/2).toFixed(1),(q.top-o.top+q.height/2).toFixed(1)]});
      $(".athread path",g).setAttribute("d",p.length>1?p.map(function(q,i){return(i?"L":"M")+q.join(" ")}).join(" "):"")}
    function paint(){$$(".alt",g).forEach(function(b){var y=state.sel.indexOf(b.dataset.t)>-1;b.classList.toggle("sel",y);b.setAttribute("aria-pressed",y)});thread();var c=$("#aClr",g),s=$("#aSub",g);if(c)c.disabled=!state.sel.length;if(s)s.disabled=state.sel.length!==4}
    function pick(t,only){if(busy)return;var k=state.sel.indexOf(t);if(k>-1){if(only)return;state.sel.splice(k,1);FX.beep("dull")}else if(state.sel.length<4){state.sel.push(t);FX.beep("key");FX.burst(tile(t),5,null,.4);if(state.sel.length===4)FX.react("think","Sure about those 4?")}else return;paint()}
    $$(".alt",g).forEach(function(b){b.onclick=function(){if(quiet){quiet=false;return}pick(b.dataset.t)};
      b.addEventListener("pointerdown",function(e){if(e.button)return;from=b;drag=false;quiet=false;try{b.releasePointerCapture(e.pointerId)}catch(x){}})});
    grid.addEventListener("pointermove",function(e){if(!from||busy)return;var h=document.elementFromPoint(e.clientX,e.clientY),b=h&&h.closest&&h.closest(".alt");if(!b||!grid.contains(b))return;if(b!==from&&!drag){drag=true;quiet=true;pick(from.dataset.t,true)}if(drag)pick(b.dataset.t,true)});
    ["pointerup","pointercancel","pointerleave"].forEach(function(n){grid.addEventListener(n,function(){from=null;if(drag){drag=false;setTimeout(function(){quiet=false},60)}})});
    paint();
    var e;
    if(e=$("#aShuf",g))e.onclick=function(){var o=spots();d.tiles.sort(function(){return Math.random()-.5});FX.beep("tap");drawL();glide(o)};
    if(e=$("#aClr",g))e.onclick=function(){state.sel=[];paint()};
    if(e=$("#aSub",g))e.onclick=function(){if(busy)return;var key=state.sel.slice().sort().join("|");if(state.tried.indexOf(key)>-1)return toast("You already tried those 4");state.tried.push(key);busy=true;rpc("arena_links_guess",{p_class:cls,p_words:state.sel}).then(function(nd){var kept=d.tiles,old=spots(),sel=state.sel.slice(),els=sel.map(tile),hit=nd.hit!==null&&nd.hit!==undefined,mine=function(){return state.l===nd&&tab==="links"&&onArena()};state.l=nd;if(nd.done){state.fresh="links";if(PL)PL.settle()}
      // keep the player's own order for the tiles still in play
      if(!nd.done)nd.tiles=kept.filter(function(t){return nd.tiles.indexOf(t)>-1});
      var after=function(){if((nd.guesses||[]).length===1||nd.done)refreshStats();if(nd.done)lb()},ghosts=els.filter(Boolean).map(function(b){return{text:b.dataset.t,r:b.getBoundingClientRect()}});
      var show=function(){busy=false;state.sel=[];if(!mine())return after();var end=nd.done;if(end&&hit&&FX.on())nd.done=false;state.pop=hit?nd.hit:null;drawL();state.pop=null;glide(old);
        if(!hit){after();return}
        FX.fuse(ghosts,$(".asolved.ac"+nd.hit),nd.hit);
        if(!end||!FX.on())return after();
        // the last group is in: hold the score back until all four have met
        busy=true;setTimeout(function(){nd.done=true;if(!mine()){busy=false;return after()}FX.unite($$(".asolved")).then(function(){busy=false;after();if(mine()){drawL();FX.react("cheer",nd.mistakes?"All linked!":"No mistakes!",2600)}})},900)};
      if(hit){if(!nd.done||!FX.on())toast(["Nice!","Linked!","Great find!","Perfect!"][Math.min(3,(nd.solved||[]).length-1)]);FX.react("cheer",["That's one.","Two down.","Three down!","All linked!"][Math.min(3,(nd.solved||[]).length-1)]);show()}
      else{toast(nd.one_away?"One away…":"Not a group");FX.react(nd.one_away?"oh":"think",nd.one_away?"Swap just one.":"Look for another link.");
        if(!FX.on())return show();busy=true;FX.snap(els);$(".athread",g).classList.add("snap");els.forEach(function(b){if(b)b.classList.add("nope")});setTimeout(show,520)}}).catch(function(er){state.tried.pop();stale("links",er)})};
    var cardL={game:"Think Links",big:d.mistakes<4?"All linked!":"Out of tries",sub:d.mistakes<4?(d.mistakes?d.mistakes+(d.mistakes===1?" mistake":" mistakes"):"No mistakes"):(d.guesses||[]).filter(function(q){return q.every(function(z){return z===q[0]})}).length+" of 4 groups found",grid:(d.guesses||[]).map(function(gr){return gr.map(function(x){return ["#F5D98B","#8C99FF","#B795FF","#6FE0CC"][x]})})};
    if(d.done&&PL){PL.result("links",state.fresh==="links",cardL);state.fresh=null}
    if(e=$("#aShare",g))e.onclick=function(){sharing(cardL,"Thinkr Daily Spark · Think Links · "+cur().name+"\n"+(d.guesses||[]).map(function(gr){return gr.map(function(x){return ["🟨","🟦","🟪","🟩"][x]}).join("")}).join("\n")+"\nthinkr.social/#arena")};
    if(e=$("#aNext",g))e.onclick=function(){tab="tk";render()};
    if(e=$("#aRepL",g))e.onclick=function(){report("links",d.item_id)};
  }

  // tiles slide to their new places instead of jumping
  function spots(){var o={};$$(".alt").forEach(function(b){o[b.dataset.t]=b.getBoundingClientRect()});return o}
  function glide(o){if(!FX.on())return;$$(".alt").forEach(function(b){var a=o[b.dataset.t];if(!a||!b.animate)return;var q=b.getBoundingClientRect(),x=a.left-q.left,y=a.top-q.top;if(x||y)b.animate([{transform:"translate("+x+"px,"+y+"px)"},{transform:"none"}],{duration:420,easing:"cubic-bezier(.2,.8,.2,1)"})})}

  /* ---------- Thinkrillion ---------- */
  var timer=null;
  function stopTimer(){clearInterval(timer);timer=null}
  function tkHome(){
    stopTimer();var g=$("#aGame");g.className="apanel";var left=stats.ranked_left==null?3:stats.ranked_left;
    if(state.run&&state.run.status==="playing"&&state.run.class===cls)return drawRun();
    if(locked())return limitPanel(g);
    g.innerHTML='<p class="ey">Thinkrillion · '+esc(cur().name)+'</p><h2>Dive 15 questions deep to one Thinkrillion.</h2>'+
      '<p class="muted" style="margin:8px 0 0">Questions get harder as you go deeper. The last 3 levels (✦) are niche concepts. Safe levels at 1,000 and 32,000 keep what you earned. You get one 50:50, one tutor hint and one swap per run.</p>'+
      '<div class="amodes"><button class="amode" type="button" data-mode="practice"><strong>Practice</strong><span>No timer and no leaderboard'+(free()?', and it\'s your free game for today':', as many times as you want')+'. Missed questions go to Mistake Review.</span></button>'+
      '<button class="amode" type="button" data-mode="ranked"'+(left<=0?' disabled':'')+'><strong>Ranked</strong><span>'+(left>0?left+' of 3 left today. ':'No Ranked runs left today. ')+'20 seconds a question (30 for the last levels). Leaving this tab counts as a wrong answer.</span></button></div><p class="abest" id="aBest"></p>';bestLine();
    $$("[data-mode]",g).forEach(function(b){b.onclick=function(){if(busy)return;busy=true;var c=cls,mode=b.dataset.mode;state.dust=0;
      // the dive plays first, so a Ranked clock only starts once the question is on screen
      FX.dive({level:1,title:"Dive in",label:"Level 1, for 100",first:true,streak:0}).then(function(n){state.dust+=n||0;if(c!==cls||tab!=="tk"){busy=false;return}return rpc("arena_run_start",{p_class:c,p_mode:mode}).then(function(r){busy=false;state.run=r;state.hint=null;state.res=null;drawRun();refreshStats()})}).catch(fail)}});
  }
  function bestLine(){var e=$("#aBest"),b=extras&&extras.cls===cls&&extras.best;if(!e||!b||!(b.practice||b.ranked))return;e.innerHTML="Your best in "+esc(cur().name)+": "+[b.practice?"<b>"+Number(b.practice).toLocaleString()+"</b> in Practice":"",b.ranked?"<b>"+Number(b.ranked).toLocaleString()+"</b> in Ranked":""].filter(Boolean).join(" and ")}
  function drawQ(canvas,text){
    // The question is drawn as a picture so it can't be copied and pasted into another app.
    var w=canvas.parentNode.clientWidth||600,dpr=Math.min(2,window.devicePixelRatio||1),fs=w<520?20:26,lh=fs*1.3,ctx=canvas.getContext("2d");
    ctx.font="700 "+fs+"px 'Bricolage Grotesque', Figtree, sans-serif";var words=String(text).split(/\s+/),lines=[],line="";
    words.forEach(function(wd){var t=line?line+" "+wd:wd;if(ctx.measureText(t).width>w-4&&line){lines.push(line);line=wd}else line=t});if(line)lines.push(line);
    canvas.width=w*dpr;canvas.height=Math.ceil(lines.length*lh+8)*dpr;canvas.style.height=Math.ceil(lines.length*lh+8)+"px";
    ctx=canvas.getContext("2d");ctx.scale(dpr,dpr);ctx.font="700 "+fs+"px 'Bricolage Grotesque', Figtree, sans-serif";ctx.fillStyle="#F6F3EA";ctx.textBaseline="top";
    lines.forEach(function(l,i){ctx.fillText(l,0,i*lh+2)});canvas.setAttribute("aria-label",text);canvas.setAttribute("role","img");
  }
  function drawRun(){
    stopTimer();if(party)return;var r=state.run,g=$("#aGame");if(!r)return tkHome();
    if(r.status!=="playing")return endRun();
    var q=r.question||{},L=r.ladder,res=state.res,fresh=state.seen!==(q.id||0)+":"+r.rung;state.seen=(q.id||0)+":"+r.rung;g.className="apanel ad"+LVL(r.rung)+(fresh?" arrive":"");
    g.innerHTML='<div class="atk"><div><p class="aqn"><span>Level '+r.rung+' of 15 · for '+Number(L[r.rung-1]).toLocaleString()+'</span>'+(r.rung>=13?'<span style="color:#B795FF">✦ Niche concept</span>':'')+
      (r.mode==="ranked"?'<span class="atimer" id="aTime">⏱ '+(r.seconds_left==null?r.seconds:r.seconds_left)+'s</span>':'<span>Practice</span>')+'</p>'+
      (r.mode==="ranked"&&!res?'<i class="atbar" id="aBar"></i>':'')+'<canvas class="aq" id="aQ"></canvas><div class="aopts">'+(q.options||[]).map(function(o,k){var cls_="aopt";if(r.hidden&&r.hidden.indexOf(k)>-1)cls_+=" gone";if(res){if(k===res.answer)cls_+=" right";else if(k===res.chose)cls_+=" wrong"}
        return '<button type="button" class="'+cls_+'" data-k="'+k+'"'+(res?' disabled':'')+'><b>'+"ABCD"[k]+'</b><span>'+esc(o)+'</span></button>'}).join("")+'</div>'+
      (state.hint&&!res?'<div class="abox ahint"><strong>🧑‍🏫 Tutor hint:</strong> '+esc(state.hint)+'</div>':'')+
      (res?'<div class="abox awhy"><strong>'+(res.correct?"Correct!":res.late?"Time's up.":"Not quite.")+'</strong> '+esc(res.why||"")+'<div class="arow" style="margin-top:12px"><button class="abtn gold" id="aNx">'+(res.correct?(r.rung===15&&res.state.status==="won"?"Claim your Thinkrillion":"Dive to level "+(r.rung+1)+" →"):"See your score")+'</button></div></div>':
       '<div class="alife"><button type="button" data-l="ff"'+(r.lifelines.ff?'':' disabled')+'>50:50</button><button type="button" data-l="hint"'+(r.lifelines.hint?'':' disabled')+'>Ask a tutor</button><button type="button" data-l="swap"'+(r.lifelines.swap?'':' disabled')+'>Swap question</button><button type="button" class="walk" id="aWalk">Come up and keep '+Number(r.walk).toLocaleString()+'</button></div>')+
      CKD(q)+'<button class="areport" id="aRepQ">Report this question</button></div>'+
      '<ol class="aladder" aria-label="How deep you are">'+L.map(function(v,k){return '<li class="'+(k<r.rung-1?"done ":"")+(k===r.rung-1?"now ":"")+(k===4||k===9?"safe ":"")+(k>=12?"niche":"")+'"><span>'+(k+1)+'</span><span>'+(k===14?"1 Thinkrillion":Number(v).toLocaleString())+'</span></li>'}).join("")+'</ol></div>';
    drawQ($("#aQ",g),q.q||"");
    var qid=q.id;
    $$(".aopt",g).forEach(function(b){b.onclick=function(){answer(+b.dataset.k,b)}});
    $$("[data-l]",g).forEach(function(b){b.onclick=function(){if(busy)return;busy=true;rpc("arena_run_lifeline",{p_run:r.run,p_kind:b.dataset.l}).then(function(nr){busy=false;if(nr.hint)state.hint=nr.hint;else if(b.dataset.l==="swap")state.hint=null;state.run=nr;drawRun()}).catch(function(e){stale("run",e)})}});
    var w=$("#aWalk",g);if(w)w.onclick=function(){if(busy)return;busy=true;rpc("arena_run_walk",{p_run:r.run}).then(function(nr){busy=false;state.run=nr;state.how="walk";FX.beep("safe");endRun()}).catch(fail)};
    var nx=$("#aNx",g);if(nx)nx.onclick=function(){if(busy)return;busy=true;nx.disabled=true;var ns=res.state,here=function(){return tab==="tk"&&onArena()};
      if(ns.status!=="playing"){var won=ns.status==="won";return(won?FX.nova():FX.tumble({level:r.rung,bank:ns.points})).then(function(){busy=false;state.res=null;state.hint=null;state.run=ns;state.how=won?"win":"miss";if(here())endRun()})}
      // the dive plays first: the server only starts the clock when the next question opens
      g.classList.add("aswap");var safe=ns.rung===6||ns.rung===11;
      FX.dive({level:ns.rung,safe:safe,streak:r.rung,label:safe?Number(L[ns.rung-2]).toLocaleString()+" is safe now":(ns.rung>=13?"Niche concept, for ":"For ")+(ns.rung===15?"1 Thinkrillion":Number(L[ns.rung-1]).toLocaleString())}).then(function(n){state.dust=(state.dust||0)+(n||0);
        return rpc("arena_run_next",{p_run:r.run})}).then(function(nr){busy=false;state.res=null;state.hint=null;state.run=nr;if(here())drawRun()}).catch(function(e){nx.disabled=false;fail(e)})};
    $("#aRepQ",g).onclick=function(){report("question",res?res.question_id:qid)};
    if(r.mode==="ranked"&&!res){var left=r.seconds_left==null?r.seconds:r.seconds_left,t0=Date.now(),bar=$("#aBar",g);
      if(bar){bar.style.transform="scaleX("+left/r.seconds+")";void bar.offsetWidth;bar.style.transition="transform "+left+"s linear";bar.style.transform="scaleX(0)"}
      timer=setInterval(function(){var s=Math.max(0,left-Math.floor((Date.now()-t0)/1000)),el=document.getElementById("aTime");if(el){el.textContent="⏱ "+s+"s";el.classList.toggle("low",s<=5)}if(s<=0){stopTimer();answer(-1)}},250);}
  }
  function answer(k,btn){
    var r=state.run;if(busy||!r||state.res)return;busy=true;stopTimer();
    if(btn){btn.classList.add("pick");FX.beep("key")}$$(".aopt").forEach(function(b){b.disabled=true});
    var t0=Date.now();rpc("arena_run_answer",{p_run:r.run,p_choice:k}).then(function(res){state.res=res;if(!res.correct)stats.mistakes=(stats.mistakes||0)+1;
      // a short held breath after you lock in, then the answer
      setTimeout(function(){busy=false;if(tab!=="tk"||!onArena()||state.run!==r)return;drawRun();var n=r.rung;
        if(res.correct){FX.right($("#aGame .aopt.right"),n);FX.react("cheer",n===15?"You did it!":n===3||n===5||n===8||n===10||n===12?n+" in a row!":["Got it!","Yes!","Nice one.","Right on."][n%4])}
        else{FX.wrong($("#aGame .aopt.wrong")||$("#aGame .awhy"));FX.react("shy",res.late?"Time ran out.":n>1?"Good run. See why below.":"See why below.",2600)}},FX.on()?Math.max(0,650-(Date.now()-t0)):0)}).catch(function(e){stale("run",e)});
  }
  // Ranked: leaving the tab during a question counts as a wrong answer.
  document.addEventListener("visibilitychange",function(){if(document.hidden&&state.run&&state.run.mode==="ranked"&&state.run.status==="playing"&&!state.res&&tab==="tk"&&onArena())answer(-1)});
  function endRun(){
    stopTimer();var r=state.run,g=$("#aGame");g.className="apanel";var how=state.how||(r.status==="won"?"win":r.status==="walked"?"walk":"miss");
    var bw=extras&&extras.cls===r["class"]&&extras.best?extras.best[r.mode]:null,rec=bw!==null&&r.points>bw&&r.points>0,dust=state.dust||0;
    g.innerHTML='<div class="aend">'+(rec?'<p class="arec">★ New personal best</p>':'')+'<p class="ey">'+(how==="win"?"You did it":"Dive over")+' · '+(r.mode==="ranked"?"Ranked":"Practice")+'</p><h2>'+(how==="win"?"You reached a Thinkrillion!":how==="walk"?"You came up with":"You leave with")+'</h2>'+
      '<div class="big">'+(how==="win"?"1 Thinkrillion":Number(r.points).toLocaleString()+" pts")+'</div><div class="ares" id="aRes" hidden></div><p class="muted">'+(how==="miss"?"Safe levels at 1,000 and 32,000 keep what you earned. ":"")+'Missed questions are waiting in Mistake Review.</p>'+(dust?'<p class="adust">✦ '+dust+' stardust caught on the way down</p>':'')+
      '<div class="arow" style="justify-content:center;margin-top:16px"><button class="abtn gold" id="aAgain">Dive again</button><button class="abtn" id="aShare">Share</button><button class="abtn" id="aMis">Mistake Review</button></div></div>';
    var deep=how==="win"?15:r.rung-1,cardR={game:"Thinkrillion",big:how==="win"?"1 Thinkrillion":Number(r.points).toLocaleString()+" pts",sub:deep+" of 15 right"};
    state.run=null;state.how=null;if(PL){PL.settle();PL.result(r.mode,true,cardR)}refreshStats();lb();
    $("#aShare",g).onclick=function(){sharing(cardR,"Thinkrillion · "+cur().name+"\n"+cardR.big+", "+cardR.sub+"\nthinkr.social/#arena")};
    $("#aAgain",g).onclick=tkHome;$("#aMis",g).onclick=function(){tab="mistakes";render()};
    if(how!=="win")FX.count($(".big",g),r.points,1000);if(rec||how==="win"){FX.burst($(".big",g),40,null,1.5);FX.react("cheer",rec?"Your best yet!":"One Thinkrillion!",3000)}
  }

  /* ---------- Mistake Review ---------- */
  function mistakes(){
    var g=$("#aGame");g.className="apanel";g.innerHTML='<p class="muted">Loading…</p>';
    rpc("arena_my_mistakes",{p_class:cls}).then(function(list){
      var left=list.length,empty='<p class="ey">Mistake Review · '+esc(cur().name)+'</p><h2>Nothing to review.</h2><p class="muted" style="margin:8px 0 0">Questions you miss in Thinkrillion show up here so you can try them again.</p>';
      if(!left){g.innerHTML=empty;return}
      g.innerHTML='<p class="ey">Mistake Review · '+esc(cur().name)+'</p><h2><span id="aLeftN">'+left+'</span> to review</h2><p class="muted" style="margin:6px 0 14px">Try each one again. Get it right and it turns into a star.<span id="aTy"></span></p>'+
        list.map(function(m,n){return '<div class="amist" data-m="'+n+'"><strong>'+esc(m.q)+'</strong><div class="amo">'+m.options.map(function(o,k){return '<button type="button" data-o="'+k+'"><b>'+"ABCD"[k]+'</b><span>'+esc(o)+'</span></button>'}).join("")+'</div><div class="amw" hidden></div></div>'}).join("");
      $$(".amist",g).forEach(function(card){var m=list[+card.dataset.m],w=$(".amw",card);
        function clear(){rpc("arena_clear_mistake",{p_question:m.id}).then(function(){stats.mistakes=Math.max(0,(stats.mistakes||1)-1);left--;var n=$("#aLeftN",g);if(n)n.textContent=left;var t=$('[data-tab="mistakes"] span');if(t)t.textContent=stats.mistakes+" to review";
          FX.catchStar(card,function(){card.classList.add("gone");setTimeout(function(){card.remove();if(!left&&tab==="mistakes")g.innerHTML=empty},FX.on()?420:0)})}).catch(fail)}
        $$("[data-o]",card).forEach(function(b){b.onclick=function(){var k=+b.dataset.o,ok=k===m.answer;$$("[data-o]",card).forEach(function(x){x.disabled=true;if(+x.dataset.o===m.answer)x.classList.add("ok")});if(!ok)b.classList.add("no");
          if(ok)FX.right(b,1);else{FX.wrong(b);FX.react("think","This one will come back.")}
          w.hidden=false;w.innerHTML='<p class="muted">'+esc(m.why||"")+'</p><button class="abtn'+(ok?" gold":"")+'" type="button">'+(ok?"Turn it into a star ★":"Try it again")+'</button>';
          $("button",w).onclick=function(){if(ok){this.disabled=true;return clear()}w.hidden=true;$$("[data-o]",card).forEach(function(x){x.disabled=false;x.className=""})}}})});
      if(window.askThinky)rpc("thinky_me").then(function(t){var e=$("#aTy",g);if(!e||!t||!t.open||t.off)return;e.innerHTML=' <button class="alink" type="button">Or have Thinky quiz you on these</button>';$("button",e).onclick=function(){window.askThinky("Quiz me on what I missed in the Arena",{"sat-math":"SAT prep","ap-calculus-bc":"AP Calculus BC","apush":"AP US History","ap-biology":"AP Biology"}[cls])}}).catch(function(){});
    }).catch(fail);
  }

  function check(){if(onArena())start()}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  check();
})();
