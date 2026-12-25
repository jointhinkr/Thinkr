/* Thinkr+ page: Vault login, free accounts and downloads. Same login as the portal (supabase-js, loaded only on this page).
   Rules live in the database (thinkr_vault, thinkr_vault_take): guests see the list, a free account gets one new guide a
   week once founding access opens, members get everything. */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
  var box=$("#plusvault"); if(!box) return;
  var sb=null, started=false, info=null, user=null, age="13";

  function onPlus(){return document.body.getAttribute("data-view")==="plus"}
  function show(el,on){ if(el) el.hidden=!on; }
  function say(form,kind,text){ var e=$(".err",form),o=$(".ok",form); show(e,false); show(o,false); if(!text) return; var t=kind==="ok"?o:e; t.textContent=text; show(t,true); }
  function day(iso){ try{ return new Date(iso).toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"America/New_York"}) }catch(e){ return "" } }
  function busy(btn,on,label){ if(!btn) return; if(on){ btn.dataset.l=btn.textContent; btn.textContent=label||"One moment"; btn.disabled=true } else { btn.textContent=btn.dataset.l||btn.textContent; btn.disabled=false } }

  function lib(){
    if(window.supabase&&window.supabase.createClient) return Promise.resolve();
    return new Promise(function(ok,no){ var s=document.createElement("script"); s.src=LIB; s.async=true; s.onload=ok; s.onerror=function(){no(new Error("lib"))}; document.head.appendChild(s); });
  }

  /* segmented buttons with the sliding gold pill, like the join form */
  function seg(el,attr,pick){
    if(!el) return function(){};
    var pill=$(".pill",el);
    function place(){ var b=$("button[aria-pressed=true]",el); if(b&&pill){ pill.style.width=b.offsetWidth+"px"; pill.style.transform="translateX("+(b.offsetLeft-5)+"px)" } }
    el.addEventListener("click",function(e){ var b=e.target.closest("button["+attr+"]"); if(!b) return;
      $$("button["+attr+"]",el).forEach(function(x){x.setAttribute("aria-pressed",x===b?"true":"false")}); place(); pick(b.getAttribute(attr)); });
    return place;
  }

  /* ---------- the guide list ---------- */
  function inPack(it){ return !!(info&&it.folder_id&&(info.packs||[]).indexOf(it.folder_id)>=0) }
  function canTake(it){
    if(!info||info.level==="guest") return false;
    if(info.level==="member") return true;
    if(inPack(it)) return true;
    if(!info.founding_open) return false;
    return !info.next_free_at || (info.taken||[]).indexOf(it.id)>=0;
  }
  function li(cls,text){ var e=document.createElement("li"); e.className=cls; if(text) e.textContent=text; return e; }
  function guide(it){
    var row=li("g"),t=document.createElement("span"); t.className="t"; t.textContent=it.title||it.file_name||"Guide";
    var k=document.createElement("small"); k.textContent=it.kind||""; t.appendChild(k);
    if(it.checked){ var c=document.createElement("small"); c.className="ck"; c.textContent="✓ Checked by a student who aced this class"; t.appendChild(c); }
    row.appendChild(t);
    var b=document.createElement("button"); b.type="button"; b.className="btn small "+(canTake(it)?"primary":"ghost");
    if(canTake(it)){ b.textContent=(info.taken||[]).indexOf(it.id)>=0?"Download again":"Download"; b.addEventListener("click",function(){ take(it,b) }); }
    else { b.disabled=true; b.textContent=!user?"Log in to download":(info.founding_open?"Next week":"Opens Dec 30"); }
    row.appendChild(b); return row;
  }
  /* a video plays right here in YouTube's privacy player. Nothing loads from YouTube until someone presses Watch. */
  function video(v){
    var row=li("g vid"),t=document.createElement("span"); t.className="t"; t.textContent=v.title;
    var k=document.createElement("small"); k.className="ck"; k.textContent="Video"+(v.free?" · Free for everyone":""); t.appendChild(k); row.appendChild(t);
    var b=document.createElement("button"); b.type="button"; b.className="btn small "+(v.yt?"primary":"ghost");
    if(!v.yt){ b.disabled=true; b.textContent="With Thinkr+"; row.appendChild(b); return row; }
    b.textContent="Watch"; b.setAttribute("aria-label","Watch "+v.title); b.setAttribute("aria-expanded","false");
    b.addEventListener("click",function(){ var on=$(".vidbox",row); $$(".vidbox",box).forEach(function(x){ var y=$("button",x.parentNode); y.textContent="Watch"; y.setAttribute("aria-expanded","false"); x.parentNode.removeChild(x); }); if(on) return;
      var w=document.createElement("div"),f=document.createElement("iframe"); w.className="vidbox"; f.src="https://www.youtube-nocookie.com/embed/"+encodeURIComponent(v.yt)+"?autoplay=1&rel=0&playsinline=1&iv_load_policy=3"; f.title=v.title; f.allow="autoplay; encrypted-media; fullscreen"; f.referrerPolicy="strict-origin-when-cross-origin"; f.allowFullscreen=true;
      w.appendChild(f); row.appendChild(w); b.textContent="Close"; b.setAttribute("aria-expanded","true"); });
    row.appendChild(b); return row;
  }
  function list(){
    var ul=$("[data-vlist]",box); if(!ul) return;
    var items=(info&&info.items)||[],vids=(info&&info.videos)||[];
    ul.textContent="";
    /* pages say something about study videos only once there is one */
    $$("[data-hasvideo]").forEach(function(e){ show(e,vids.length>0) });
    if(!items.length&&!vids.length){ ul.appendChild(li("muted","New guides are on the way.")); return; }
    var names=[],key=function(n){ return n||"" }; items.forEach(function(i){ if(names.indexOf(key(i.class_name))<0) names.push(key(i.class_name)) }); vids.forEach(function(v){ if(names.indexOf(key(v["class"]))<0) names.push(key(v["class"])) });
    names.sort(function(x,y){ return !x?1:!y?-1:x.localeCompare(y) }).forEach(function(n){
      ul.appendChild(li("cls",n||"More for every class"));
      items.forEach(function(it){ if(key(it.class_name)===n) ul.appendChild(guide(it)) });
      var mine=vids.filter(function(v){ return key(v["class"])===n }),unit=null; if(!mine.length) return;
      mine.forEach(function(v){ var u=v.unit||"Videos"; if(u!==unit){ unit=u; ul.appendChild(li("unit",v.unit?"Videos: "+v.unit:u)) } ul.appendChild(video(v)) });
    });
  }
  function level(){
    var p=$("[data-vlevel]",box); if(!p||!info) return;
    var t="";
    if(info.level==="member") t="You have the whole Vault.";
    else if(!info.founding_open) t="Thinkr+ opens December 30. Then a free account can download one guide a week.";
    else if(!info.next_free_at) t="You can download 1 free guide this week.";
    else t="You've used this week's free guide. Your next one opens "+day(info.next_free_at)+".";
    if(info.level!=="member"&&(info.packs||[]).length) t="Your cram pack is open below. "+t;
    p.textContent=t;
  }
  /* once every guide in the Vault has been checked, the headline says so */
  function headline(){
    var h=$("#plusTitle"); if(!h||!info||!info.all_checked||h.dataset.checked) return;
    h.dataset.checked="1"; h.innerHTML='Made by Thinkr and checked by students who <span class="gold">aced your class.</span>';
    h.setAttribute("aria-label",h.textContent);
  }
  function load(){
    return sb.rpc("thinkr_vault").then(function(r){ if(r.error) throw r.error; info=r.data; level(); list(); headline(); })
      .catch(function(){ var ul=$("[data-vlist]",box); if(ul){ ul.innerHTML='<li class="muted">The Vault didn\'t load. Refresh the page to try again.</li>' } });
  }
  function take(it,btn){
    var err=$("[data-vdlerr]",box); show(err,false); busy(btn,true,"Opening");
    sb.rpc("thinkr_vault_take",{p_id:it.id}).then(function(r){
      if(r.error) throw r.error;
      var d=r.data||{};
      if(!d.ok){ if(d.error==="free_used") throw new Error("You've used this week's free guide. Your next one opens "+day(d.next_free_at)+".");
        if(d.error==="not_open") throw new Error("Free downloads start December 30.");
        throw new Error(d.error||"That didn't work. Try again."); }
      return sb.storage.from("study-bank").createSignedUrl(d.path,120,{download:d.file_name||true});
    }).then(function(s){
      if(s.error||!s.data) throw new Error("The file didn't open. Try again in a minute.");
      location.href=s.data.signedUrl; busy(btn,false); load();
    }).catch(function(e){ busy(btn,false); err.textContent=e&&e.message&&!/^(http|Failed)/.test(e.message)?e.message:"That didn't work. Try again."; show(err,true); });
  }

  /* someone who pressed a buy button logs in here and stays here to finish (plus-buy.js sets this) */
  function buying(){ try{ return Date.now()-Number(localStorage.getItem("thinkrBuy")||0)<864e5 }catch(e){ return false } }

  /* ---------- logged in or not ---------- */
  function signedIn(u){
    user=u||null;
    show($("[data-vout]",box),!user); show($("[data-vin-done]",box),!!user);
    $("[data-vh]",box).textContent=user?"Your Vault":"Log in to open your guides.";
    $("[data-vlede]",box).textContent=user?"Download guides here. Your portal is one tap away.":"Use the same login as the student portal. New here? Make a free account in a minute.";
    if(user) $("[data-vwho]",box).textContent="Logged in as "+(user.email||"");
    load();
    if(user) username();
    window.ThinkrPlus={sb:sb,user:user,reload:load};
    document.dispatchEvent(new CustomEvent("thinkr:plus"));
  }

  /* ---------- Thinkr username (Dec 21, 2026): everyone with an account picks one ---------- */
  function username(){
    var old=$("[data-vuser]",box); if(old) old.remove();
    sb.rpc("portal_my_username").then(function(r){
      if(r&&r.data){ $("[data-vwho]",box).textContent="Logged in as @"+r.data; return; }
      return sb.rpc("portal_username_needed").then(function(n){ if(n&&n.data===true) picker(); });
    });
  }
  function picker(){
    var f=document.createElement("form"); f.className="vform"; f.setAttribute("data-vuser",""); f.noValidate=true;
    f.innerHTML='<p class="q">Pick your Thinkr username</p><p class="fine">It\'s how you show up on Arena leaderboards and in Think Tanks. It never shows your real name or email. 3 to 20 letters, numbers, dots or underscores. Keep it school-friendly.</p>'+
      '<label for="vUser">Username</label><input id="vUser" maxlength="21" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="mathwhiz.22" required>'+
      '<p class="fine" data-vucheck aria-live="polite"></p><button class="btn primary" type="submit">Save my username</button><p class="err" role="alert" hidden></p><p class="ok" role="status" hidden></p>';
    var done=$("[data-vin-done]",box); done.insertBefore(f,done.firstChild);
    var inp=$("#vUser",f),out=$("[data-vucheck]",f),tm=null,seq=0;
    inp.addEventListener("input",function(){ inp.value=inp.value.replace(/\s/g,"").toLowerCase(); clearTimeout(tm); var v=inp.value; if(!v){out.textContent="";return}
      tm=setTimeout(function(){ var my=++seq; sb.rpc("portal_username_available",{p:v}).then(function(r){ if(my!==seq)return; var d=r&&r.data;
        out.textContent=d&&d.ok?"@"+d.username+" is available ✓":(d&&d.reason)||""; }); },300); });
    f.addEventListener("submit",function(e){ e.preventDefault(); var b=$("button[type=submit]",f); busy(b,true,"Saving");
      sb.rpc("portal_set_my_username",{p:inp.value}).then(function(r){ busy(b,false);
        if(r.error){ say(f,"err",r.error.message); return; }
        f.remove(); $("[data-vwho]",box).textContent="Logged in as @"+r.data; });
    });
  }

  function wire(){
    var tabsPlace=seg($("[data-vtabs]",box),"data-vtab",function(v){ show($("[data-vin]",box),v==="in"); show($("[data-vnew]",box),v==="new"); });
    var agePlace=seg($("[data-vage]",box),"data-age",function(v){ age=v;
      $("[data-vnewlabel]",box).textContent=v==="under"?"Parent's email":"Your email";
      $("[data-vagenote]",box).textContent=v==="under"?"Under 13, a parent makes the account with their own email and logs in for the student. We don't ask for a child's email.":"Students 13 and older make their own account."; });
    setTimeout(function(){tabsPlace();agePlace()},60);
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(function(){tabsPlace();agePlace()});
    addEventListener("resize",function(){tabsPlace();agePlace()},{passive:true});

    var fin=$("[data-vin]",box), fnew=$("[data-vnew]",box);
    fin.addEventListener("submit",function(e){ e.preventDefault(); say(fin);
      var em=fin.email.value.trim(), pw=fin.password.value, b=$("button[type=submit]",fin);
      if(!em||!pw){ say(fin,"err","Enter your email and password."); return; }
      busy(b,true,"Logging in");
      sb.auth.signInWithPassword({email:em,password:pw}).then(function(r){ busy(b,false);
        if(r.error){ say(fin,"err","That email and password don't match. Try again, or use Forgot your password."); return; }
        fin.password.value="";
        // people land where their account was made: a portal or tutor account goes to the portal
        var made=(r.data.user&&r.data.user.user_metadata||{}).made_in;
        if(made!=="vault"&&!buying()){ location.href="/portal/"; return; }
        signedIn(r.data.user);
      }).catch(function(){ busy(b,false); say(fin,"err","That didn't work. Check your connection and try again."); });
    });
    $("[data-vforgot]",box).addEventListener("click",function(){ say(fin);
      var em=fin.email.value.trim(); if(!/^\S+@\S+\.\S+$/.test(em)){ say(fin,"err","Type your email above first."); fin.email.focus(); return; }
      sb.functions.invoke("portal-login-help",{body:{email:em,for:"vault"}}).then(function(){
        say(fin,"ok","If that email has an account, a link to set a new password is on its way."); })
        .catch(function(){ say(fin,"err","That didn't send. Try again in a minute."); });
    });
    fnew.addEventListener("submit",function(e){ e.preventDefault(); say(fnew);
      var em=fnew.email.value.trim(), b=$("button[type=submit]",fnew);
      if(!/^\S+@\S+\.\S+$/.test(em)){ say(fnew,"err","Enter a real email address."); return; }
      busy(b,true,"Sending");
      sb.functions.invoke("portal-login-help",{body:{email:em,for:"vault"}}).then(function(r){ busy(b,false);
        if(r.error){ say(fnew,"err","That didn't send. Try again in a minute."); return; }
        say(fnew,"ok","Check "+em+" for a link to set your password. After that, you'll land right back in the Vault."); })
        .catch(function(){ busy(b,false); say(fnew,"err","That didn't send. Try again in a minute."); });
    });
    $("[data-vout-btn]",box).addEventListener("click",function(){ sb.auth.signOut().finally(function(){ signedIn(null) }); });
  }

  function start(){
    if(started) return; started=true;
    lib().then(function(){
      sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
      wire();
      return sb.auth.getSession();
    }).then(function(r){
      signedIn(r&&r.data&&r.data.session?r.data.session.user:null);
      if(/[?&]vault=1\b/.test(location.search)) setTimeout(function(){ box.scrollIntoView({behavior:"smooth",block:"start"}) },400);
    }).catch(function(){ var ul=$("[data-vlist]",box); if(ul) ul.innerHTML='<li class="muted">The Vault didn\'t load. Refresh the page to try again.</li>'; });
  }
  function check(){ if(onPlus()) start(); }
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",check); else check();
})();
