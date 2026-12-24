/* Thinkr Arena (Dec 21, 2026): Daily Spark (Terminal and Think Links) and Thinkrillion.
   Every answer is checked in the database (arena_* functions), so the page never holds an answer before you play it.
   Same login as the portal and the Vault (supabase-js, loaded only when the Arena opens). */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var root=document.getElementById("arenaApp"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
  var sb=null,started=false,user=null,stats=null,classes=[],cls=null,tab="terminal",board="daily",state={},busy=false;
  var RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  var toastT;function toast(t){var e=document.getElementById("arenaToast");if(!e){e=document.createElement("div");e.id="arenaToast";e.className="atoast";e.setAttribute("role","status");document.body.appendChild(e)}e.textContent=t;e.classList.add("on");clearTimeout(toastT);toastT=setTimeout(function(){e.classList.remove("on")},2200)}
  function rpc(fn,args){return sb.rpc(fn,args||{}).then(function(r){if(r.error)throw new Error(r.error.message||"Something went wrong.");return r.data})}
  function fail(e){busy=false;toast((e&&e.message)||"That didn't go through. Try again.")}
  function lib(){if(window.supabase&&window.supabase.createClient)return Promise.resolve();return new Promise(function(ok,no){var s=document.createElement("script");s.src=LIB;s.async=true;s.onload=ok;s.onerror=function(){no(new Error("lib"))};document.head.appendChild(s)})}
  function onArena(){return document.body.getAttribute("data-view")==="arena"}

  /* ---------- start ---------- */
  function start(){
    if(started)return;started=true;root.innerHTML='<p class="muted">Loading the Arena…</p>';
    lib().then(function(){
      sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      sb.auth.onAuthStateChange(function(ev,s){var u=s?s.user:null;if((u&&u.id)!==(user&&user.id)){user=u;boot()}});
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
        render();
      });
    }).catch(fail);
  }
  function closed(guest){
    root.innerHTML='<div class="apanel" style="text-align:center"><p class="ey">Opening soon</p><h2>The Arena opens December 30.</h2><p class="muted" style="max-width:520px;margin:10px auto 0">We\'re checking every question with tutors who aced each class. SAT Math, AP Calculus BC, APUSH and AP Biology come first.</p>'+(guest?'<button class="alink" type="button" id="aLog" style="margin-top:12px">Log in</button>':'')+'</div>';
    if(guest)$("#aLog").onclick=loggedOut;
  }

  /* ---------- logged out: log in or make a free account ---------- */
  function loggedOut(){
    root.innerHTML='<div class="agrid2"><div class="apanel alogin"><p class="ey">Free to play</p><h2>Log in to play</h2>'+
      '<p class="muted" style="margin:8px 0 0">A free account gets one game a day in any class. Your account saves your streak, your scores and your Mistake Review. Use the same login as the student portal.</p>'+
      '<form id="aIn" novalidate><label for="aEm">Email</label><input id="aEm" type="email" autocomplete="email" required><label for="aPw">Password</label><input id="aPw" type="password" autocomplete="current-password" required>'+
      '<div class="arow" style="margin-top:14px"><button class="abtn gold" type="submit">Log in</button><button class="alink" type="button" id="aNew">New here? Make a free account</button></div><p class="amsg" id="aMsg" role="alert"></p></form>'+
      '<form id="aNewF" novalidate hidden><label for="aNewEm">Your email</label><input id="aNewEm" type="email" autocomplete="email" required>'+
      '<p class="muted" style="font-size:.88rem;margin:8px 0 0">Students 13 and older make their own account. For students under 13, a parent makes the account with their own email.</p>'+
      '<div class="arow" style="margin-top:14px"><button class="abtn gold" type="submit">Email me a link to set my password</button><button class="alink" type="button" id="aBack">I have an account</button></div><p class="amsg" id="aNewMsg" role="alert"></p></form></div>'+
      '<div class="apanel"><p class="ey">How it works</p><h3>Three games, one class at a time</h3><ul class="muted" style="margin:10px 0 0;padding-left:18px">'+
      '<li><strong style="color:var(--a-ink)">Terminal</strong>: guess today\'s class term in 6 tries.</li><li><strong style="color:var(--a-ink)">Think Links</strong>: find 4 groups of 4.</li>'+
      '<li><strong style="color:var(--a-ink)">Thinkrillion</strong>: climb 15 questions to one Thinkrillion. The top 3 are niche concepts.</li></ul>'+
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
    $("#aUn").addEventListener("submit",function(e){e.preventDefault();rpc("portal_set_my_username",{p:inp.value}).then(function(){boot()}).catch(function(er){out.className="amsg bad";out.textContent=er.message})});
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
      '<div class="astreak"><span class="pill" title="Days in a row you\'ve finished a game">🔥 '+(stats.streak||0)+' day'+((stats.streak||0)===1?'':'s')+'</span><span class="pill" id="aLeft">'+esc(leftText())+'</span><span class="muted">@'+esc(stats.username)+'</span><button class="alink" type="button" id="aOut">Log out</button></div></div>'+
      '<div class="atabs" role="tablist">'+
        (c.terminal?'<button role="tab" data-tab="terminal" aria-selected="'+(tab==="terminal")+'"><strong>Daily Spark: Terminal</strong><span>Guess today\'s class term</span></button>':'')+
        (c.links?'<button role="tab" data-tab="links" aria-selected="'+(tab==="links")+'"><strong>Daily Spark: Think Links</strong><span>Find the 4 groups of 4</span></button>':'')+
        (c.ladder?'<button role="tab" data-tab="tk" aria-selected="'+(tab==="tk")+'"><strong>Thinkrillion</strong><span>15 questions to a Thinkrillion</span></button>':'')+
        '<button role="tab" data-tab="mistakes" aria-selected="'+(tab==="mistakes")+'"><strong>Mistake Review</strong><span>'+(stats.mistakes||0)+' to review</span></button></div>'+
      '<div class="'+(tab==="tk"?"agrid1":"agrid2")+'"><div class="apanel" id="aGame" aria-live="polite"></div><div class="apanel" id="aBoard"></div></div>'+
      '<p class="anote">Questions are written by Thinkr and checked by tutors who aced the class. See something wrong? Tap Report under any question.</p>';
    $$("[data-cls]").forEach(function(b){b.onclick=function(){cls=b.dataset.cls;try{localStorage.setItem("arenaClass",cls)}catch(e){}state={};render()}});
    $$("[data-tab]").forEach(function(b){b.onclick=function(){if(state.run&&state.run.status==="playing"&&state.run.mode==="ranked"&&tab==="tk"){toast("Finish or walk away from your Ranked run first.");return}tab=b.dataset.tab;render()}});
    $("#aOut").onclick=function(){sb.auth.signOut().then(function(){user=null;state={};boot()})};
    if(!$("[data-tab=\""+tab+"\"]")){var f=$("[data-tab]");tab=f?f.dataset.tab:"mistakes";$$("[data-tab]").forEach(function(b){b.setAttribute("aria-selected",b.dataset.tab===tab)})}
    ({terminal:terminal,links:links,tk:tkHome,mistakes:mistakes})[tab]();
    lb();
  }
  function refreshStats(){return rpc("arena_my_stats").then(function(s){stats=s||stats;var f=$("#aLeft");if(f)f.textContent=leftText();var p=$(".astreak .pill");if(p)p.textContent="🔥 "+(stats.streak||0)+" day"+((stats.streak||0)===1?"":"s")})}
  function report(kind,id){
    var g=$("#aGame"),box=document.createElement("div");box.className="abox ahint";
    box.innerHTML='<label for="aRep" style="font-weight:700">What\'s wrong with it?</label><textarea id="aRep" rows="2" maxlength="500" style="width:100%;margin-top:6px;border-radius:10px;border:1px solid var(--a-line);background:#0d0e17;color:var(--a-ink);padding:8px;font:inherit" placeholder="Wrong answer, typo, two answers could be right…"></textarea><div class="arow" style="margin-top:8px"><button class="abtn gold" type="button" id="aRepGo">Send report</button><button class="alink" type="button" id="aRepNo">Cancel</button></div>';
    g.appendChild(box);$("#aRep",box).focus();
    $("#aRepNo",box).onclick=function(){box.remove()};
    $("#aRepGo",box).onclick=function(){rpc("arena_report",{p_kind:kind,p_item:id,p_note:$("#aRep",box).value}).then(function(){box.remove();toast("Thanks! The Thinkr team will check it.")}).catch(fail)};
  }
  function burst(el){if(RM||!el)return;var r=el.getBoundingClientRect();for(var z=0;z<16;z++){var s=document.createElement("span"),a=Math.random()*6.28,d=60+Math.random()*90;s.textContent=z%3?"✦":"★";s.setAttribute("aria-hidden","true");s.style.cssText="position:fixed;z-index:70;pointer-events:none;color:#F5D98B;font-size:"+(12+Math.random()*14)+"px;left:"+(r.left+r.width/2)+"px;top:"+(r.top+r.height/2)+"px;transition:transform .9s cubic-bezier(.2,.8,.2,1),opacity .9s";document.body.appendChild(s);(function(s,a,d){requestAnimationFrame(function(){s.style.transform="translate("+Math.cos(a)*d+"px,"+Math.sin(a)*d+"px) rotate(180deg)";s.style.opacity="0"});setTimeout(function(){s.remove()},950)})(s,a,d)}}
  function share(text){(navigator.clipboard?navigator.clipboard.writeText(text):Promise.reject()).then(function(){toast("Copied! Paste it anywhere.")},function(){toast("Couldn't copy here.")})}

  /* ---------- leaderboard ---------- */
  function lb(){
    var b=$("#aBoard");if(!b)return;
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
    var d=state.t,g=$("#aGame");if(!d||!g)return;
    if(d.none){g.innerHTML='<p>No Terminal word for this class yet. Check back soon.</p>';return}
    var L=d.length,rows="",keys={};
    (d.guesses||[]).forEach(function(x){x.w.split("").forEach(function(ch,i){var r=x.r[i],rk={x:1,b:2,g:3};if(!keys[ch]||rk[r]>rk[keys[ch]])keys[ch]=r})});
    for(var r=0;r<d.tries;r++){var x=d.guesses[r],cells="";for(var c=0;c<L;c++){var ch=x?x.w[c]:(r===d.guesses.length&&!d.done?state.cur[c]||"":"");var cl=x?" "+x.r[c]+(r===flip?" flip":""):(ch?" fill":"");cells+='<div class="atile'+cl+'"'+(x?' aria-label="'+esc(ch)+", "+({g:"right spot",b:"in the word, wrong spot",x:"not in the word"})[x.r[c]]+'" role="img"':'')+' style="'+(r===flip?'animation-delay:'+(c*.12)+'s':'')+'">'+esc(ch)+'</div>'}rows+='<div class="awrow" id="aw'+r+'">'+cells+'</div>'}
    var K=["QWERTYUIOP","ASDFGHJKL","⏎ZXCVBNM⌫"];
    g.innerHTML='<p class="ey">Daily Spark · Terminal · '+esc(cur().name)+'</p><h2>Guess today\'s class term.</h2><p class="muted" style="margin:6px 0 0">'+L+' letters, '+d.tries+' tries. Every answer is a real term from the class.</p>'+
      '<div class="alegend" style="margin-top:14px"><span><i class="lg"></i>Right spot</span><span><i class="lb"></i>In the word, wrong spot</span><span><i class="lx"></i>Not in the word</span></div>'+
      '<div class="awgrid">'+rows+'</div>'+(d.clue&&!d.done?'<div class="abox ahint" style="max-width:560px;margin:0 auto 14px"><strong>Clue unlocked:</strong> '+esc(d.clue)+'</div>':'')+
      (d.done?'<div class="aend" style="padding:8px"><h2>'+(d.win?["Genius","Brilliant","Sharp","Solid","Nice","Phew"][d.guesses.length-1]+"!":"The term was "+esc(d.word))+'</h2><p class="muted" style="max-width:520px;margin:8px auto">'+esc(d.clue||"")+'</p><p style="font-weight:700;color:var(--a-gold)">+'+d.score+' points</p>'+
        '<div class="arow" style="justify-content:center"><button class="abtn gold" id="aShare">Share result</button>'+(cur().links?'<button class="abtn" id="aNext">Play Think Links →</button>':'')+'</div><button class="areport" id="aRepT">Report this word</button></div>':
       '<div class="akb">'+K.map(function(row){return '<div>'+row.split("").map(function(k){return '<button type="button" class="'+(keys[k]||"")+(k==="⏎"||k==="⌫"?" wide":"")+'" data-k="'+k+'" aria-label="'+(k==="⏎"?"Enter":k==="⌫"?"Delete":k)+'">'+(k==="⏎"?"Enter":k)+'</button>'}).join("")+'</div>'}).join("")+'</div>');
    $$(".akb button",g).forEach(function(b){b.onclick=function(){tKey(b.dataset.k)}});
    var s=$("#aShare",g);if(s)s.onclick=function(){share("Thinkr Daily Spark · Terminal · "+cur().name+" "+(d.win?d.guesses.length:"X")+"/"+d.tries+"\n"+d.guesses.map(function(x){return x.r.split("").map(function(c){return c==="g"?"🟩":c==="b"?"🟨":"⬛"}).join("")}).join("\n")+"\nthinkr.social/#arena")};
    var n=$("#aNext",g);if(n)n.onclick=function(){tab="links";render()};
    var rp=$("#aRepT",g);if(rp)rp.onclick=function(){report("word",d.item_id)};
  }
  function tKey(k){
    var d=state.t;if(!d||d.done||d.none||busy)return;var L=d.length;
    if(k==="⌫"||k==="Backspace"){state.cur=state.cur.slice(0,-1);return drawT()}
    if(k==="⏎"||k==="Enter"){
      if(state.cur.length<L){var r=document.getElementById("aw"+d.guesses.length);if(r){r.classList.remove("shake");void r.offsetWidth;r.classList.add("shake")}return toast("Needs "+L+" letters")}
      busy=true;rpc("arena_terminal_guess",{p_class:cls,p_guess:state.cur}).then(function(nd){busy=false;state.t=nd;state.cur="";drawT(nd.guesses.length-1);
        if(nd.guesses.length===1||nd.done)refreshStats();if(nd.done){if(nd.win)burst($("#aGame .awgrid"));lb()}}).catch(fail);return;
    }
    if(/^[A-Z]$/i.test(k)&&state.cur.length<L){state.cur+=k.toUpperCase();drawT()}
  }
  document.addEventListener("keydown",function(e){if(!onArena()||tab!=="terminal"||e.metaKey||e.ctrlKey||e.altKey)return;var t=e.target;if(t&&(t.tagName==="INPUT"||t.tagName==="TEXTAREA"))return;
    if(/^[a-z]$/i.test(e.key)||e.key==="Enter"||e.key==="Backspace"){e.preventDefault();tKey(e.key)}});

  /* ---------- Think Links ---------- */
  function links(){
    var g=$("#aGame");g.innerHTML='<p class="muted">Loading today\'s puzzle…</p>';
    rpc("arena_links",{p_class:cls}).then(function(d){if(d.limit)return limitPanel(g);state.l=d;state.sel=[];state.tried=[];drawL()}).catch(fail);
  }
  function drawL(){
    var d=state.l,g=$("#aGame");if(!d||!g)return;
    if(d.none){g.innerHTML='<p>No Think Links puzzle for this class yet. Check back soon.</p>';return}
    var solved=(d.solved||[]).map(function(s){return '<div class="asolved ac'+s.i+'"><strong>'+esc(s.name)+'</strong><span>'+(s.words||[]).map(esc).join(" · ")+'</span><small>'+esc(s.why)+'</small></div>'}).join("");
    g.innerHTML='<p class="ey">Daily Spark · Think Links · '+esc(cur().name)+'</p><h2>Find the 4 groups of 4.</h2><p class="muted" style="margin:6px 0 0">Pick 4 terms that belong together. Some terms look like they fit more than one group.</p>'+
      '<div class="algrid">'+solved+(d.tiles||[]).map(function(t){return '<button type="button" class="alt'+(state.sel.indexOf(t)>-1?" sel":"")+'" data-t="'+esc(t)+'">'+esc(t)+'</button>'}).join("")+'</div>'+
      (d.done?'<div class="aend" style="padding:6px"><h2>'+(d.mistakes<4?"You linked them all!":"Out of tries")+'</h2><p style="font-weight:700;color:var(--a-gold)">+'+d.score+' points</p><div class="arow" style="justify-content:center"><button class="abtn gold" id="aShare">Share result</button>'+(cur().ladder?'<button class="abtn" id="aNext">Try Thinkrillion →</button>':'')+'</div><button class="areport" id="aRepL">Report this puzzle</button></div>':
       '<div class="arow" style="justify-content:center"><span class="muted" style="font-size:.9rem">Mistakes left</span><span class="adots">'+[0,1,2,3].map(function(k){return '<i class="'+(k<4-d.mistakes?"":"off")+'"></i>'}).join("")+'</span></div>'+
       '<div class="arow" style="justify-content:center;margin-top:14px"><button class="abtn" id="aShuf">Shuffle</button><button class="abtn" id="aClr"'+(state.sel.length?'':' disabled')+'>Deselect</button><button class="abtn gold" id="aSub"'+(state.sel.length===4?'':' disabled')+'>Submit</button></div>');
    $$(".alt",g).forEach(function(b){b.onclick=function(){var t=b.dataset.t,k=state.sel.indexOf(t);if(k>-1)state.sel.splice(k,1);else if(state.sel.length<4)state.sel.push(t);drawL()}});
    var e;
    if(e=$("#aShuf",g))e.onclick=function(){d.tiles.sort(function(){return Math.random()-.5});drawL()};
    if(e=$("#aClr",g))e.onclick=function(){state.sel=[];drawL()};
    if(e=$("#aSub",g))e.onclick=function(){if(busy)return;var key=state.sel.slice().sort().join("|");if(state.tried.indexOf(key)>-1)return toast("You already tried those 4");state.tried.push(key);busy=true;rpc("arena_links_guess",{p_class:cls,p_words:state.sel}).then(function(nd){busy=false;var kept=d.tiles;state.l=nd;state.sel=[];
      // keep the player's own order for the tiles still in play
      if(!nd.done)nd.tiles=kept.filter(function(t){return nd.tiles.indexOf(t)>-1});
      if(nd.hit!==null&&nd.hit!==undefined)toast(["Nice!","Linked!","Great find!","Perfect!"][Math.min(3,(nd.solved||[]).length-1)]);else toast(nd.one_away?"One away…":"Not a group");
      drawL();if((nd.guesses||[]).length===1||nd.done)refreshStats();if(nd.done){if(nd.mistakes<4)burst($("#aGame .algrid"));lb()}}).catch(function(er){state.tried.pop();fail(er)})};
    if(e=$("#aShare",g))e.onclick=function(){share("Thinkr Daily Spark · Think Links · "+cur().name+"\n"+(d.guesses||[]).map(function(gr){return gr.map(function(x){return ["🟨","🟦","🟪","🟩"][x]}).join("")}).join("\n")+"\nthinkr.social/#arena")};
    if(e=$("#aNext",g))e.onclick=function(){tab="tk";render()};
    if(e=$("#aRepL",g))e.onclick=function(){report("links",d.item_id)};
  }

  /* ---------- Thinkrillion ---------- */
  var timer=null;
  function stopTimer(){clearInterval(timer);timer=null}
  function tkHome(){
    stopTimer();var g=$("#aGame"),left=stats.ranked_left==null?3:stats.ranked_left;
    if(state.run&&state.run.status==="playing"&&state.run.class===cls)return drawRun();
    if(locked())return limitPanel(g);
    g.innerHTML='<p class="ey">Thinkrillion · '+esc(cur().name)+'</p><h2>Climb 15 questions to one Thinkrillion.</h2>'+
      '<p class="muted" style="margin:8px 0 0">Questions get harder as you climb. The top 3 rungs (✦) are niche concepts. Safe rungs at 1,000 and 32,000 keep what you banked. You get one 50:50, one tutor hint and one swap per run.</p>'+
      '<div class="amodes"><button class="amode" type="button" data-mode="practice"><strong>Practice</strong><span>No timer and no leaderboard'+(free()?', and it\'s your free game for today':', as many times as you want')+'. Missed questions go to Mistake Review.</span></button>'+
      '<button class="amode" type="button" data-mode="ranked"'+(left<=0?' disabled':'')+'><strong>Ranked</strong><span>'+(left>0?left+' of 3 left today. ':'No Ranked runs left today. ')+'20 seconds a question (30 for the top rungs). Leaving this tab counts as a wrong answer.</span></button></div>';
    $$("[data-mode]",g).forEach(function(b){b.onclick=function(){if(busy)return;busy=true;rpc("arena_run_start",{p_class:cls,p_mode:b.dataset.mode}).then(function(r){busy=false;state.run=r;state.hint=null;state.res=null;drawRun();refreshStats()}).catch(fail)}});
  }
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
    stopTimer();var r=state.run,g=$("#aGame");if(!r)return tkHome();
    if(r.status!=="playing")return endRun();
    var q=r.question||{},L=r.ladder,res=state.res;
    g.innerHTML='<div class="atk"><div><p class="aqn"><span>Question '+r.rung+' of 15 · for '+Number(L[r.rung-1]).toLocaleString()+'</span>'+(r.rung>=13?'<span style="color:#B795FF">✦ Niche concept</span>':'')+
      (r.mode==="ranked"?'<span class="atimer" id="aTime">⏱ '+(r.seconds_left==null?r.seconds:r.seconds_left)+'s</span>':'<span>Practice</span>')+'</p>'+
      '<canvas class="aq" id="aQ"></canvas><div class="aopts">'+(q.options||[]).map(function(o,k){var cls_="aopt";if(r.hidden&&r.hidden.indexOf(k)>-1)cls_+=" gone";if(res){if(k===res.answer)cls_+=" right";else if(k===res.chose)cls_+=" wrong"}
        return '<button type="button" class="'+cls_+'" data-k="'+k+'"'+(res?' disabled':'')+'><b>'+"ABCD"[k]+'</b><span>'+esc(o)+'</span></button>'}).join("")+'</div>'+
      (state.hint&&!res?'<div class="abox ahint"><strong>🧑‍🏫 Tutor hint:</strong> '+esc(state.hint)+'</div>':'')+
      (res?'<div class="abox awhy"><strong>'+(res.correct?"Correct!":res.late?"Time's up.":"Not quite.")+'</strong> '+esc(res.why||"")+'<div class="arow" style="margin-top:12px"><button class="abtn gold" id="aNx">'+(res.correct?(r.rung===15&&res.state.status==="won"?"Claim your Thinkrillion":"Next question →"):"See your score")+'</button></div></div>':
       '<div class="alife"><button type="button" data-l="ff"'+(r.lifelines.ff?'':' disabled')+'>50:50</button><button type="button" data-l="hint"'+(r.lifelines.hint?'':' disabled')+'>Ask a tutor</button><button type="button" data-l="swap"'+(r.lifelines.swap?'':' disabled')+'>Swap question</button><button type="button" class="walk" id="aWalk">Walk away with '+Number(r.walk).toLocaleString()+'</button></div>')+
      '<button class="areport" id="aRepQ">Report this question</button></div>'+
      '<ol class="aladder" aria-label="Prize ladder">'+L.map(function(v,k){return '<li class="'+(k<r.rung-1?"done ":"")+(k===r.rung-1?"now ":"")+(k===4||k===9?"safe ":"")+(k>=12?"niche":"")+'"><span>'+(k+1)+'</span><span>'+(k===14?"1 Thinkrillion":Number(v).toLocaleString())+'</span></li>'}).join("")+'</ol></div>';
    drawQ($("#aQ",g),q.q||"");
    var qid=q.id;
    $$(".aopt",g).forEach(function(b){b.onclick=function(){answer(+b.dataset.k,b)}});
    $$("[data-l]",g).forEach(function(b){b.onclick=function(){if(busy)return;busy=true;rpc("arena_run_lifeline",{p_run:r.run,p_kind:b.dataset.l}).then(function(nr){busy=false;if(nr.hint)state.hint=nr.hint;else if(b.dataset.l==="swap")state.hint=null;state.run=nr;drawRun()}).catch(fail)}});
    var w=$("#aWalk",g);if(w)w.onclick=function(){if(busy)return;busy=true;rpc("arena_run_walk",{p_run:r.run}).then(function(nr){busy=false;state.run=nr;state.how="walk";endRun()}).catch(fail)};
    var nx=$("#aNx",g);if(nx)nx.onclick=function(){var ns=res.state;state.res=null;state.hint=null;state.run=ns;if(ns.status!=="playing"){state.how=ns.status==="won"?"win":"miss";return endRun()}
      // the server starts the clock when the next question opens
      if(busy)return;busy=true;nx.disabled=true;rpc("arena_run_next",{p_run:r.run}).then(function(nr){busy=false;state.run=nr;drawRun()}).catch(function(e){state.res=res;state.run=r;nx.disabled=false;fail(e)})};
    $("#aRepQ",g).onclick=function(){report("question",res?res.question_id:qid)};
    if(r.mode==="ranked"&&!res){var left=r.seconds_left==null?r.seconds:r.seconds_left,t0=Date.now();
      timer=setInterval(function(){var s=Math.max(0,left-Math.floor((Date.now()-t0)/1000)),el=document.getElementById("aTime");if(el){el.textContent="⏱ "+s+"s";el.classList.toggle("low",s<=5)}if(s<=0){stopTimer();answer(-1)}},250);}
  }
  function answer(k,btn){
    var r=state.run;if(busy||!r||state.res)return;busy=true;stopTimer();
    if(btn)btn.classList.add("pick");$$(".aopt").forEach(function(b){b.disabled=true});
    rpc("arena_run_answer",{p_run:r.run,p_choice:k}).then(function(res){busy=false;state.res=res;
      setTimeout(function(){drawRun();if(res.correct)burst($("#aGame .aopt.right"));if(!res.correct){stats.mistakes=(stats.mistakes||0)+1}},RM?0:700)}).catch(fail);
  }
  // Ranked: leaving the tab during a question counts as a wrong answer.
  document.addEventListener("visibilitychange",function(){if(document.hidden&&state.run&&state.run.mode==="ranked"&&state.run.status==="playing"&&!state.res&&tab==="tk"&&onArena())answer(-1)});
  function endRun(){
    stopTimer();var r=state.run,g=$("#aGame"),how=state.how||(r.status==="won"?"win":r.status==="walked"?"walk":"miss");
    g.innerHTML='<div class="aend"><p class="ey">'+(how==="win"?"You did it":"Run over")+' · '+(r.mode==="ranked"?"Ranked":"Practice")+'</p><h2>'+(how==="win"?"You reached a Thinkrillion!":how==="walk"?"You walked away with":"You leave with")+'</h2>'+
      '<div class="big">'+(how==="win"?"1 Thinkrillion":Number(r.points).toLocaleString()+" pts")+'</div><p class="muted">'+(how==="miss"?"Safe rungs at 1,000 and 32,000 keep what you banked. ":"")+'Missed questions are waiting in Mistake Review.</p>'+
      '<div class="arow" style="justify-content:center;margin-top:16px"><button class="abtn gold" id="aAgain">Play again</button><button class="abtn" id="aMis">Mistake Review</button></div></div>';
    state.run=null;state.how=null;refreshStats();lb();
    $("#aAgain",g).onclick=tkHome;$("#aMis",g).onclick=function(){tab="mistakes";render()};
    if(how==="win")for(var z=0;z<3;z++)setTimeout(function(){burst($("#aGame .big"))},z*300);
  }

  /* ---------- Mistake Review ---------- */
  function mistakes(){
    var g=$("#aGame");g.innerHTML='<p class="muted">Loading…</p>';
    rpc("arena_my_mistakes",{p_class:cls}).then(function(list){
      if(!list.length){g.innerHTML='<p class="ey">Mistake Review · '+esc(cur().name)+'</p><h2>Nothing to review.</h2><p class="muted" style="margin:8px 0 0">Questions you miss in Thinkrillion show up here with the answer and why, so you can study them.</p>';return}
      g.innerHTML='<p class="ey">Mistake Review · '+esc(cur().name)+'</p><h2>'+list.length+' to review</h2><p class="muted" style="margin:6px 0 14px">Read the answer and why, then tap Got it.<span id="aTy"></span></p>'+
        list.map(function(m){return '<div class="amist"><strong>'+esc(m.q)+'</strong><ol type="A">'+m.options.map(function(o,k){return '<li class="'+(k===m.answer?"ok":"")+'">'+esc(o)+(k===m.answer?" ✓":"")+'</li>'}).join("")+'</ol><p class="muted" style="margin:8px 0 0">'+esc(m.why||"")+'</p><button class="abtn" type="button" style="margin-top:10px" data-clear="'+m.id+'">Got it</button></div>'}).join("");
      if(window.askThinky)rpc("thinky_me").then(function(t){var e=$("#aTy",g);if(!e||!t||!t.open||t.off)return;e.innerHTML=' <button class="alink" type="button">Or have Thinky quiz you on these</button>';$("button",e).onclick=function(){window.askThinky("Quiz me on what I missed in the Arena",{"sat-math":"SAT prep","ap-calculus-bc":"AP Calculus BC","apush":"AP US History","ap-biology":"AP Biology"}[cls])}}).catch(function(){});
      $$("[data-clear]",g).forEach(function(b){b.onclick=function(){rpc("arena_clear_mistake",{p_question:+b.dataset.clear}).then(function(){b.closest(".amist").remove();stats.mistakes=Math.max(0,(stats.mistakes||1)-1)}).catch(fail)}});
    }).catch(fail);
  }

  function check(){if(onArena())start()}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  check();
})();
