/* Study Hall (Dec 28, 2026): study rooms on one shared timer, study videos, and livestreams only tutors can start. Solo sessions, the week, and friends are in hall-me.js. The database decides who gets in
   (hall_* functions) and netlify/functions/hall-live.js hands out the video passes. Students can watch and type, never go on camera or mic. */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var LK={src:"https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.js",sri:"sha384-g+JnYDMRw2v8aUuqGfwPsYxX6Zm+G0OyBebeLZJV60vNdvpbiNvrywpMOVpM5j0b"};
  var root=document.getElementById("hallApp"),soon=document.getElementById("hallSoon"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
  var sb=null,started=false,user=null,me=null,skew=0,cls="",inRoom=null,beatT=null,tickT=null,lobbyT=null,room=null,chatT=null,last=0,stream=null,role="",leftAt=null,joining=false,chatBad=0,pick="focus",doing="",tab="rooms",HM=null,PL=null;
  var FOCUS=25*60,ALL=30*60; // everyone is on the same clock: focus at :00 and :30, break at :25 and :55
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function rpc(fn,args){return sb.rpc(fn,args||{}).then(function(r){if(r.error)throw new Error(r.error.message||"Something went wrong.");return r.data})}
  function post(body){return sb.auth.getSession().then(function(r){var s=r&&r.data&&r.data.session;
    return fetch("/.netlify/functions/hall-live",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+(s?s.access_token:"")},body:JSON.stringify(body)})}).then(function(r){return r.json()})}
  function load(src,sri){return new Promise(function(ok,no){var s=document.createElement("script");s.src=src;s.async=true;if(sri){s.integrity=sri;s.crossOrigin="anonymous"}s.onload=ok;s.onerror=function(){no(new Error("That didn't load. Check your connection and try again."))};document.head.appendChild(s)})}
  function on(){return document.body.getAttribute("data-view")==="hall"}
  function now(){return Date.now()+skew}
  function clock(){var t=Math.floor(now()/1000)%ALL,f=t<FOCUS;return{focus:f,left:f?FOCUS-t:ALL-t,part:f?t/FOCUS:(t-FOCUS)/(ALL-FOCUS)}}
  function mmss(s){s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+":"+("0"+s%60).slice(-2)}
  function when(iso){return new Date(iso).toLocaleString([],{weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}
  function studying(){return !!inRoom&&!room&&!stream}
  var toastT;function toast(t){var e=document.getElementById("arenaToast");if(!e){e=document.createElement("div");e.id="arenaToast";e.className="atoast";e.setAttribute("role","status");document.body.appendChild(e)}e.textContent=t;e.classList.add("on");clearTimeout(toastT);toastT=setTimeout(function(){e.classList.remove("on")},2600)}
  function keep(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  function kept(k){try{return localStorage.getItem(k)||""}catch(e){return ""}}
  function setLeft(l){leftAt=l==null?null:now()+l*1000}

  function start(){
    if(started){if(sb)boot();return}started=true;
    (window.supabase&&window.supabase.createClient?Promise.resolve():load(LIB)).then(function(){sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      sb.auth.onAuthStateChange(function(ev,s){var u=s?s.user:null;if((u&&u.id)!==(user&&user.id)){user=u;out();boot()}});return sb.auth.getSession()})
    .then(function(r){user=r&&r.data&&r.data.session?r.data.session.user:null;return boot()}).catch(function(){});
  }
  function boot(){
    if(room||joining)return;
    return rpc("hall_me").then(function(m){me=m||{};if(soon)soon.hidden=!!me.open;root.hidden=!me.open;if(!me.open)return;
      skew=Date.parse(me.now)-Date.now();setLeft(me.left);cls=cls||kept("hallClass");if(me.classes.indexOf(cls)<0)cls="";doing=doing||kept("hallDoing");if((me.doings||[]).indexOf(doing)<0)doing="";
      if(!inRoom)pick=kept("hallRoom")||"focus";if(pick!=="focus"&&!(me.rooms||[]).some(function(r){return r.id===pick}))pick="focus";
      if(!HM&&window.HallMe){PL=window.ArenaPlayers&&window.ThinkrAvatar?window.ArenaPlayers({hall:true,FX:window.ArenaFX||{},esc:esc,rpc:rpc,toast:toast,copy:function(){},cls:function(){return ""},cur:function(){return{}},stats:function(){return{username:me.username}},playing:function(){return false},friends:function(){HM.load()}}):null;
        HM=window.HallMe({rpc:rpc,esc:esc,toast:toast,now:now,me:function(){return me},open:function(u){if(PL)PL.open(u)},go:enter,stop:out,inRoom:function(){return inRoom},doing:function(){return doing},cls:cls,classes:me.classes,keep:keep})}
      lobby();
    }).catch(function(e){if(soon&&!soon.hidden)return;root.innerHTML='<div class="apanel"><p>'+esc(e.message)+'</p></div>'});
  }

  /* ---------- the lobby and the focus room ---------- */
  function locked(){
    if(!me.user)return '<p class="muted">Log in to study with everyone. A free account gets '+me.free_minutes+' minutes a day.</p><a class="abtn gold" href="#arena">Log in or make a free account</a>';
    if(!me.username)return '<p class="muted">Pick a username first. It\'s the only name other students see.</p><a class="abtn gold" href="#arena">Pick a username</a>';
    if(me.left===0)return freeOver();
    return "";
  }
  function chips(){return '<div class="achips hldo" role="group" aria-label="What are you doing?">'+(me.doings||[]).map(function(d){return '<button type="button" data-do="'+esc(d)+'" aria-pressed="'+(d===doing)+'">'+esc(d)+'</button>'}).join("")+'</div>'}
  function gate(){
    return locked()||'<label for="hlCls">Pick a room</label><select id="hlCls"><option value="focus">Open room, any class ('+(me.open_n||0)+')</option>'+(me.rooms||[]).map(function(r){return '<option value="'+esc(r.id)+'"'+(r.id===pick?' selected':'')+'>'+esc(r.name)+(r.n?' ('+r.n+')':'')+'</option>'}).join("")+'</select><span class="hllab">What are you doing?</span>'+chips()+
      '<button class="abtn gold" type="button" id="hlGo">'+(studying()?"Leave the room":"Start studying")+'</button><p class="muted fine" id="hlLeft"></p>';
  }
  function freeOver(){return '<p>That\'s your '+me.free_minutes+' free minutes for today. Thinkr+ members stay as long as they want.</p><a class="abtn gold" href="#plus">See Thinkr+</a>'}
  function enter(where){inRoom=where;clearInterval(beatT);beatT=setInterval(beat,25000);if(doing)setTimeout(tellDoing,600);return beat()}
  function tellDoing(){if(inRoom&&!stream)rpc("hall_set_doing",{p:doing||null}).then(beat).catch(function(){})}
  function busy(){var e=$("#hlBusy");if(!e)return;var B=(me.rooms||[]).filter(function(r){return r.n>0}).sort(function(a,b){return b.n-a.n}).slice(0,8);
    e.innerHTML=B.length?'<p class="ey">Studying right now</p><div class="achips">'+B.map(function(r){return '<button type="button" data-room="'+esc(r.id)+'">'+esc(r.name)+' <b>'+r.n+'</b></button>'}).join("")+'</div>':'';e.hidden=!B.length||studying();
    $$("[data-room]",e).forEach(function(b){b.onclick=function(){if(locked()){var g=$("#hlGate a");if(g)g.focus();return}choose(b.dataset.room);var c=$("#hlCls");if(c)c.value=pick}})}
  function choose(id){pick=id;keep("hallRoom",id);if(studying()&&inRoom!=="solo"){inRoom=pick;beat()}else people(null)}
  function lobby(){
    var L=me.streams||[],V=me.videos||[];if(inRoom==="solo")tab="solo";
    root.innerHTML=(HM?'<div class="aseg hltabs" role="group" aria-label="How do you want to study?"><button type="button" data-way="rooms" aria-pressed="'+(tab==="rooms")+'">Study rooms</button><button type="button" data-way="solo" aria-pressed="'+(tab==="solo")+'">On your own</button></div>':'')+
      '<div id="hlRooms"'+(tab==="rooms"?'':' hidden')+'><div class="hlroom apanel"><div class="hltimer" id="hlTimer"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="54" id="hlArc" pathLength="100"/></svg><div><small id="hlMode"></small><strong id="hlTime" role="timer"></strong></div></div>'+
      '<div class="hlside"><p class="ey">Study rooms</p><h2>Study next to other students</h2><p class="muted">Every room is on the same timer: 25 minutes of focus, then a 5 minute break. No cameras, no mics, no chat.</p><div id="hlGate">'+gate()+'</div><p class="amsg bad" id="hlMsg" role="alert"></p></div>'+
      '<div class="hlbusy" id="hlBusy" hidden></div><div class="hlpeople" id="hlPeople" aria-live="off"></div></div></div>'+
      (HM?'<div id="hlSolo"'+(tab==="solo"?'':' hidden')+'></div>'+(me.user&&me.username?'<div id="hlMine" class="hlmine"></div>':''):'')+
      (me.live?'<h2 class="hlh">Live with tutors</h2><div class="hllist" id="hlStreams">'+streams(L)+'</div>':'')+
      (V.length?'<h2 class="hlh">Short study videos</h2><div class="hlvids">'+V.map(function(v){var sub=[v["class"],v.unit].filter(Boolean).map(esc).join(" · ");return v.yt?'<button type="button" data-yt="'+esc(v.yt)+'" aria-label="Play '+esc(v.title)+'"><span class="hlcov" aria-hidden="true">▶</span><strong>'+esc(v.title)+'</strong>'+(sub?'<small>'+sub+'</small>':'')+'</button>':'<div class="hlno"><span class="hlcov" aria-hidden="true">✦</span><strong>'+esc(v.title)+'</strong><small>'+(sub?sub+" · ":"")+'With <a href="/#plus">Thinkr+</a></small></div>'}).join("")+'</div>':'');
    $$("[data-way]").forEach(function(b){b.onclick=function(){if(inRoom&&b.dataset.way!==tab){toast(inRoom==="solo"?"Finish your session first.":"Leave the room first.");return}tab=b.dataset.way;$$("[data-way]").forEach(function(x){x.setAttribute("aria-pressed",x===b)});$("#hlRooms").hidden=tab!=="rooms";$("#hlSolo").hidden=tab!=="solo"}});
    people(null);busy();wire();tick();clearInterval(tickT);tickT=setInterval(tick,1000);clearInterval(lobbyT);lobbyT=setInterval(refresh,45000);
    if(HM){HM.solo($("#hlSolo"),locked,chips,doWire);if($("#hlMine"))HM.mine($("#hlMine"))}
  }
  function doWire(r){$$("[data-do]",r).forEach(function(b){b.onclick=function(){doing=doing===b.dataset.do?"":b.dataset.do;keep("hallDoing",doing);$$("[data-do]").forEach(function(x){x.setAttribute("aria-pressed",x.dataset.do===doing)});tellDoing()}})}
  function streams(L){
    if(!L.length)return '<div class="apanel"><p class="muted">No livestreams scheduled yet. When a tutor schedules one, it shows up here.</p></div>';
    return L.map(function(s){var live=s.status==="live",soonish=s.mine&&Date.parse(s.starts_at)-now()<15*60000;
      return '<article class="apanel hlst'+(live?" on":"")+'"><div><p class="ey">'+(live?'<span class="hllive">Live</span> '+s.watching+' watching':esc(when(s.starts_at)))+'</p><h3>'+esc(s.title)+'</h3><p class="muted">'+esc(s["class"])+' with '+esc(s.tutor)+' · '+s.minutes+' min</p></div>'+
        (s.mine?(live||soonish?'<button class="abtn gold" type="button" data-join="'+s.id+'">'+(live?"Go back in":"Set up and go live")+'</button>':'<span class="muted">Yours. Opens 15 minutes before.</span>'):live?(me.user&&me.username?'<button class="abtn gold" type="button" data-join="'+s.id+'">Join</button>':'<a class="abtn gold" href="#arena">Log in to join</a>'):'<span class="muted">Join here when it starts</span>')+'</article>'}).join("");
  }
  function wire(){
    var g=$("#hlGo"),c=$("#hlCls");if(c)c.onchange=function(){choose(c.value)};doWire($("#hlGate"));
    if(g)g.onclick=function(){if(inRoom){out();$("#hlGate").innerHTML=gate();wire();people(null);if(HM)setTimeout(HM.load,500)}else{g.textContent="Leave the room";enter(pick);busy()}};
    $$("[data-join]").forEach(function(b){b.onclick=function(){b.disabled=true;join(b.dataset.join).then(function(){b.disabled=false})}});
    $$("[data-yt]").forEach(function(b){b.onclick=function(){var f=document.createElement("iframe");f.src="https://www.youtube-nocookie.com/embed/"+b.dataset.yt+"?autoplay=1&rel=0&playsinline=1&iv_load_policy=3";f.title=b.querySelector("strong").textContent;f.allow="autoplay; encrypted-media; fullscreen";f.referrerPolicy="strict-origin-when-cross-origin";b.replaceWith(f)}});
  }
  function refresh(){if(!on()||room||joining||document.hidden)return;rpc("hall_me").then(function(m){if(!m||!m.open||room||joining)return;me.streams=m.streams;var e=$("#hlStreams");if(e){e.innerHTML=streams(m.streams||[]);wire()}me.rooms=m.rooms;me.open_n=m.open_n;me.studying=m.studying;if(!inRoom)people(null);busy();if(HM)HM.load();}).catch(function(){})}
  function tick(){
    var t=$("#hlTime");if(!t){clearInterval(tickT);return}var c=clock();t.textContent=mmss(c.left);$("#hlMode").textContent=c.focus?"Focus":"Break";$("#hlTimer").classList.toggle("brk",!c.focus);$("#hlArc").style.strokeDasharray=(100*(1-c.part)).toFixed(2)+" 100";
    var l=$("#hlLeft");if(l)l.textContent=leftAt==null?"":inRoom?mmss((leftAt-now())/1000)+" of free time left today":mmss(me.left)+" of free time left today";
    if(HM)HM.tick();if(studying()&&leftAt!=null&&now()>=leftAt)over();
  }
  function people(r){var e=$("#hlPeople");if(!e)return;var P=r&&r.people||[],n=r?r.count:me.studying||0,nm=r&&pick!=="focus"?((me.rooms||[]).filter(function(x){return x.id===pick})[0]||{}).name:"";
    e.innerHTML='<p class="ey">'+(n===0?"No one's here yet":n===1?(r?"Just you so far":"1 student studying now"):n+" students "+(r?"here now":"studying now"))+(nm?" · "+esc(nm):"")+'</p>'+P.map(function(p){var min=Math.max(0,Math.floor((now()-Date.parse(p.since))/6e4)),sub=[p.doing,pick==="focus"?p["class"]:"",min?min+" min in":"just got here"].filter(Boolean).join(" · ");
      return '<button type="button" class="hlp'+(p.me?" me":"")+'" data-u="'+esc(p.name)+'"><span class="apic'+(p.avatar?"":" off")+'">'+(p.avatar&&window.ThinkrAvatar?window.ThinkrAvatar.svg(p.avatar):"")+'</span><span><b>@'+esc(p.name)+'</b><small>'+esc(sub)+'</small></span></button>'}).join("");
    $$("[data-u]",e).forEach(function(b){b.onclick=function(){if(PL)PL.open(b.dataset.u)}})}
  function beat(){
    var where=inRoom;if(!where)return Promise.resolve();
    return rpc("hall_beat",{p_room:where,p_class:where==="solo"&&HM?HM.cls()||null:null}).then(function(r){if(inRoom!==where)return;
      if(r.ok){skew=Date.parse(r.now)-Date.now();setLeft(r.left);if(where!=="solo"&&!stream)people(r);return}
      if(stream)return close(r.why);
      if(r.why==="free")return over();if(HM)HM.cut();out();if(WHY[r.why]&&(r.why==="stopped"||r.why==="roomclosed")){var g=$("#hlGate");if(g){g.innerHTML=gate();wire()}people(null);return say(WHY[r.why])}boot();
    }).catch(function(){});
  }
  function over(){me.left=0;var s=stream;if(room)return close("free");if(HM)HM.cut("free");out();var g=$("#hlGate");if(g)g.innerHTML=freeOver();people(null);if(HM)setTimeout(HM.load,500)}
  function out(){clearInterval(beatT);beatT=null;if(inRoom&&sb&&user)rpc("hall_leave").catch(function(){});if(inRoom&&me&&leftAt!=null)me.left=Math.max(0,Math.round((leftAt-now())/1000));inRoom=null}

  /* ---------- a livestream ---------- */
  var WHY={stopped:"Your account can't use Study Hall right now. If you think that's a mistake, email jointhinkr@gmail.com.",roomclosed:"This room is closed right now. Pick another one.",login:"Log in to join.",closed:"Livestreams aren't open yet.",username:"Pick a username first, in the Arena.",ended:"That stream has ended.",notyet:"It hasn't started yet. The tutor will be on in a moment.",early:"You can go in 15 minutes before it starts.",nothost:"Livestreams are off for your account. Email jointhinkr@gmail.com.",
    full:"This stream is full. Try again in a few minutes.",resting:"Livestreams are resting until next month. The focus room is still open.",removed:"The tutor removed you from this stream.",free:"That's your free time in Study Hall for today. Thinkr+ members can watch the whole thing.",error:"The stream didn't open. Try again."};
  function waitChat(id,m){var n=0;m.textContent="Sending…";fetch("/.netlify/functions/moderate-now",{method:"POST"}).catch(function(){});
    (function look(){setTimeout(function(){rpc("mod_mine",{p_kind:"chat",p_ref:String(id)}).then(function(r){if(r.help){m.textContent="";return help()}if(r.state==="checking"&&++n<8)return look();
      m.textContent=r.state==="up"?"":r.state==="held"?"That one didn't go up. Someone at Thinkr will look at it.":"Still sending. It shows up once it's checked.";chat()}).catch(function(){m.textContent=""})},n?1500:1000)})()}
  function say(t){var m=$("#hlMsg");if(m){m.textContent=t;m.scrollIntoView&&m.scrollIntoView({block:"center"})}}
  function join(id){
    if(joining)return Promise.resolve();joining=true;if(HM)HM.cut();out();say("");
    return post({"do":"join",id:id}).then(function(r){
      if(!r.ok){joining=false;if(r.why==="free")me.left=0;say(WHY[r.why]||WHY.error);return}
      return (window.LivekitClient?Promise.resolve():load(LK.src,LK.sri)).then(function(){
        stream=r.stream;role=r.role;last=0;setLeft(r.left);inRoom=stream.id;stage(r);
        var K=window.LivekitClient;room=new K.Room({adaptiveStream:true,dynacast:true});events(K);
        return room.connect(r.url,r.token).then(function(){joining=false;beatT=setInterval(beat,25000);chatT=setInterval(chat,3000);chat();
          if(role==="host"){$("#hlMic").disabled=$("#hlCam").disabled=$("#hlScr").disabled=$("#hlStart").disabled=false}else{status(room.remoteParticipants.size?"":"Waiting for the tutor's video…");if(!room.canPlaybackAudio)sound()}})
      });
    }).catch(function(e){joining=false;console.warn("Study Hall",e&&e.message);if(room){try{room.disconnect()}catch(x){}room=null}inRoom=null;clearInterval(beatT);clearInterval(chatT);lobby();say(WHY.error)});
  }
  function stage(r){
    clearInterval(tickT);clearInterval(lobbyT);var h=role==="host";
    root.innerHTML='<div class="hlstage"><div class="hlview"><div class="hltop"><span class="hllive" id="hlBadge"'+(stream.status==="live"?'':' hidden')+'>Live</span><strong>'+esc(stream.title)+'</strong><small>'+esc(stream["class"])+' with '+esc(stream.tutor)+'</small><span id="hlWatch" class="muted"></span></div>'+
      '<div class="hlvideo" id="hlVideo"><div class="hlmain" id="hlMain"></div><div class="hlpip" id="hlPip"></div><p id="hlStatus">'+(h?"Share your screen or turn on your camera, then press Go live.":"Connecting…")+'</p></div>'+
      '<div class="hlbar">'+(h?'<button class="abtn" type="button" id="hlMic" disabled>Turn on mic</button><button class="abtn" type="button" id="hlCam" disabled>Turn on camera</button><button class="abtn" type="button" id="hlScr" disabled>Share screen</button><button class="abtn gold" type="button" id="hlStart" disabled'+(stream.status==="live"?' hidden':'')+'>Go live</button><button class="abtn hlend" type="button" id="hlEnd">'+(stream.status==="live"?"End stream":"Leave")+'</button>'
        :'<button class="abtn gold" type="button" id="hlSound" hidden>Turn on sound</button><button class="abtn" type="button" id="hlFull">Full screen</button><button class="abtn" type="button" id="hlEnd">Leave</button><button class="alink" type="button" id="hlRep">Report</button><span class="muted" id="hlLeft"></span>')+'<span class="amsg bad" id="hlMsg" role="alert"></span></div>'+
      (h?'<p class="muted fine">Only you can be seen and heard. Your camera can stay off the whole time. Before you share, close anything private, like messages or grades, and don\'t show other people\'s names.</p>':'')+'<div id="hlRepBox"></div></div>'+
      '<div class="hlchat"><h3>Chat</h3><div class="hlmsgs" id="hlMsgs" role="log" tabindex="0"></div>'+(r.muted?'<p class="muted">The tutor turned off chat for you in this stream.</p>':'<form id="hlForm"><label class="sr" for="hlIn">Message</label><input id="hlIn" maxlength="300" autocomplete="off" placeholder="'+(h?"Answer in the chat":"Ask a question")+'"><button class="abtn gold" type="submit">Send</button></form><p class="amsg bad" id="hlChatMsg" role="alert"></p>')+'</div></div>';
    $("#hlEnd").onclick=function(){if(h&&stream.status==="live"){if(!$("#hlEnd").dataset.sure){$("#hlEnd").dataset.sure=1;$("#hlEnd").textContent="End it for everyone?";return}var id=stream.id;$("#hlEnd").disabled=true;post({"do":"end",id:id}).then(function(x){if(!x.ok)throw 0;close("done")}).catch(function(){$("#hlEnd").disabled=false;say("It didn't end. Try again.")})}else close()};
    if(h){
      var flip=function(b,on_,off_,isOn,set){b.onclick=function(){b.disabled=true;set(!isOn()).then(function(){b.textContent=isOn()?off_:on_;b.classList.toggle("on",isOn())}).catch(function(e){say(e&&e.name==="NotAllowedError"?"Your browser blocked that. Allow it and try again.":"That didn't turn on. Try again.")}).then(function(){b.disabled=false;ready()})}};
      flip($("#hlMic"),"Turn on mic","Mute mic",function(){return room.localParticipant.isMicrophoneEnabled},function(x){return room.localParticipant.setMicrophoneEnabled(x)});
      flip($("#hlCam"),"Turn on camera","Turn off camera",function(){return room.localParticipant.isCameraEnabled},function(x){return room.localParticipant.setCameraEnabled(x)});
      flip($("#hlScr"),"Share screen","Stop sharing",function(){return room.localParticipant.isScreenShareEnabled},function(x){return room.localParticipant.setScreenShareEnabled(x,{audio:true})});
      $("#hlStart").onclick=function(){var p=room.localParticipant;if(!p.isCameraEnabled&&!p.isScreenShareEnabled)return say("Share your screen or turn on your camera first.");if(!p.isMicrophoneEnabled)return say("Turn on your mic first.");
        $("#hlStart").disabled=true;rpc("hall_start",{p_id:stream.id}).then(function(s){stream=s;say("");$("#hlBadge").hidden=false;$("#hlStart").hidden=true;$("#hlEnd").textContent="End stream"}).catch(function(e){$("#hlStart").disabled=false;say(e.message)})};
    }else{
      $("#hlFull").onclick=function(){var v=$("#hlVideo"),q=v.querySelector("video");if(v.requestFullscreen)v.requestFullscreen().catch(function(){});else if(q&&q.webkitEnterFullscreen)q.webkitEnterFullscreen()};
      $("#hlSound").onclick=function(){room.startAudio().then(sound).catch(function(){})};$("#hlRep").onclick=function(){report(null)};
      tickT=setInterval(function(){var l=$("#hlLeft");if(!l){clearInterval(tickT);return}if(leftAt==null)return;l.textContent=mmss((leftAt-now())/1000)+" free left today";if(now()>=leftAt)close("free")},1000);
    }
    var f=$("#hlForm");if(f)f.onsubmit=function(e){e.preventDefault();var i=$("#hlIn"),t=i.value.trim(),m=$("#hlChatMsg");if(!t)return;m.textContent="";
      rpc("hall_chat_send",{p_id:stream.id,p_text:t}).then(function(r){i.value="";if(r.help)return help();if(r.waiting)return waitChat(r.id,m);chat()}).catch(function(x){m.textContent=x.message})};
  }
  function ready(){status("")}
  function status(t){var s=$("#hlStatus");if(s){s.textContent=t;s.hidden=!t||!!$("#hlVideo video")}}
  function sound(){var b=$("#hlSound");if(b)b.hidden=room.canPlaybackAudio}
  function events(K){
    var put=function(track,src){var e=track.attach();if(track.kind==="audio"){e.hidden=true;$("#hlVideo").appendChild(e);return}e.playsInline=true;e.dataset.src=src;$("#hlVideo").appendChild(e);arrange()};
    var drop=function(track){track.detach().forEach(function(e){e.remove()});arrange()};
    var arrange=function(){var v=$("#hlVideo");if(!v)return;var s=v.querySelector('video[data-src="screen_share"]'),c=v.querySelector('video[data-src="camera"]');if(s)$("#hlMain").appendChild(s);if(c)$(s?"#hlPip":"#hlMain").appendChild(c);
      $$("video").forEach(function(x){var pl=x.play&&x.play();if(pl&&pl.catch)pl.catch(function(){})});if(s||c)$("#hlStatus").hidden=true;else status(role==="host"?"Share your screen or turn on your camera, then press Go live.":"The tutor's video is off right now.")};
    var E=K.RoomEvent,R=room;
    R.on(E.TrackSubscribed,function(t,p){put(t,p.source)}).on(E.TrackUnsubscribed,drop).on(E.TrackMuted,function(p,who){if(p.kind==="video"&&who!==R.localParticipant&&p.track)$$('video[data-src="'+p.source+'"]').forEach(function(v){v.hidden=true})}).on(E.TrackUnmuted,function(p){$$('video[data-src="'+p.source+'"]').forEach(function(v){v.hidden=false})})
     .on(E.LocalTrackPublished,function(p){if(p.track&&p.kind==="video"){put(p.track,p.source);p.track.on&&p.track.on("ended",function(){var b=$("#hlScr");if(b&&p.source==="screen_share"){b.textContent="Share screen";b.classList.remove("on")}})}}).on(E.LocalTrackUnpublished,function(p){if(p.track)drop(p.track);var b=$("#hlScr");if(b&&p.source==="screen_share"){b.textContent="Share screen";b.classList.remove("on")}})
     .on(E.AudioPlaybackStatusChanged,sound).on(E.Reconnecting,function(){say("Reconnecting…")}).on(E.Reconnected,function(){say("")}).on(E.Disconnected,function(){if(room===R)close("ended")});
  }
  function chat(){
    if(!stream||!inRoom||document.hidden)return;var id=stream.id;
    rpc("hall_chat_get",{p_id:id,p_after:last}).then(function(r){if(!stream||stream.id!==id||!inRoom)return;chatBad=0;
      if(r.status==="ended"||r.status==="cancelled")return close("ended");
      if(r.out){return beat()}
      if(r.status==="live"){$("#hlBadge").hidden=false}var w=$("#hlWatch"),n=Math.max(0,r.watching-1);if(w)w.textContent=role==="host"||n?n+" watching":"";
      var b=$("#hlMsgs");if(!b)return;var stick=b.scrollHeight-b.scrollTop-b.clientHeight<80;
      (r.messages||[]).forEach(function(m){if(m.id<=last||$('[data-m="'+m.id+'"]',b))return;last=Math.max(last,m.id);var d=document.createElement("div");d.dataset.m=m.id;d.className=m.host?"host":"";
        d.innerHTML='<b>'+esc(m.name||"student")+'</b>'+(m.host?'<small>Tutor</small>':'')+'<span>'+esc(m.body)+'</span>'+(m.me?'':r.boss&&!m.host?'<span class="hlacts"><button type="button" data-a="hide">Hide</button><button type="button" data-a="mute">Mute</button><button type="button" data-a="remove">Remove</button></span>':'<span class="hlacts"><button type="button" data-a="report">Report</button></span>');b.appendChild(d);
        $$("[data-a]",d).forEach(function(x){x.onclick=function(){if(x.dataset.a==="report")return report(m);if(x.dataset.a==="remove"&&!x.dataset.sure){x.dataset.sure=1;x.textContent="Remove them?";return}rpc("hall_chat_act",{p_msg:m.id,p_do:x.dataset.a}).then(function(){d.remove()}).catch(function(e){$("#hlChatMsg")&&($("#hlChatMsg").textContent=e.message)})}})});
      (r.gone||[]).forEach(function(i){var e=$('[data-m="'+i+'"]',b);if(e)e.remove()});if(stick)b.scrollTop=b.scrollHeight;
    }).catch(function(){if(++chatBad===4)say("The chat isn't loading. Check your connection.")});
  }
  function report(m){
    var b=$("#hlRepBox");b.innerHTML='<form class="apanel tkform" id="hlRf"><h3>Report '+(m?'this message':'this stream')+'</h3>'+(m?'<p class="muted">'+esc(m.body)+'</p>':'')+'<label><input type="checkbox" name="unsafe"> Someone could be unsafe</label><label>What happened?<input name="note" maxlength="300"></label><div class="arow"><button class="abtn gold" type="submit">Send to Thinkr</button><button class="abtn" type="button" id="hlRx">Cancel</button><span class="amsg bad"></span></div><p class="muted fine">If someone is in danger right now, call 911. In the US you can also call or text 988.</p></form>';
    b.scrollIntoView&&b.scrollIntoView({block:"center"});$("#hlRx").onclick=function(){b.innerHTML=""};
    $("#hlRf").onsubmit=function(e){e.preventDefault();var f=e.target;rpc("hall_report",{p_id:stream.id,p_msg:m?m.id:null,p_unsafe:f.querySelector('[name=unsafe]').checked,p_note:f.querySelector('[name=note]').value}).then(function(){b.innerHTML='<p class="amsg ok">Thank you. The Thinkr team will look at it.</p>'}).catch(function(x){f.querySelector(".amsg").textContent=x.message})};
  }
  function help(){
    $("#hlRepBox").innerHTML='<div class="tkhelp apanel" role="alert"><h3 tabindex="-1">It sounds like you\'re dealing with something really hard.</h3><p>Your message wasn\'t posted. You deserve a real person right now, and you can reach one any time of day.</p><ul>'+
      '<li><strong>In the US, call or text <a href="tel:988">988</a></strong>, the Suicide and Crisis Lifeline. Press 2 for Spanish.</li><li><strong>If you or someone else is in danger right now, call <a href="tel:911">911</a></strong> or your local emergency number.</li>'+
      '<li><strong>If someone is hurting you</strong>, call or text the Childhelp hotline at <a href="tel:18004224453">1-800-422-4453</a>.</li><li><strong>If you can, tell an adult you trust</strong>, like a parent, relative or school counselor.</li></ul><p class="muted">The Thinkr team has been told and may reach out to check on you. We\'re not an emergency service, so please use the numbers above if you need help now.</p></div>';
    $("#hlRepBox h3").focus();
  }
  function close(why){
    var R=room;room=null;joining=false;clearInterval(chatT);clearInterval(tickT);if(R)try{R.disconnect()}catch(e){}
    if(why==="free")me.left=0;out();if(why==="free")me.left=0;stream=null;role="";
    if(!on()&&!why)return;var msg=why==="done"?"":why?WHY[why]||WHY.ended:"";
    rpc("hall_me").then(function(m){if(m&&m.open){me=m;setLeft(m.left)}}).catch(function(){}).then(function(){if(room)return;lobby();if(msg)say(msg)});
  }
  function check(){if(on())start();else if(room&&role!=="host")close();else if(studying()&&inRoom!=="solo"){out()}}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  window.addEventListener("beforeunload",function(e){if(room&&role==="host"&&stream&&stream.status==="live"){e.preventDefault();e.returnValue=""}});
  check();
})();
