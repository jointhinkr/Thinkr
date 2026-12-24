/* Study Hall (Dec 28, 2026): focus rooms on one shared timer, study videos, and livestreams only tutors can start. The database decides who gets in
   (hall_* functions) and netlify/functions/hall-live.js hands out the video passes. Students can watch and type, never go on camera or mic. */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var LK={src:"https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.js",sri:"sha384-g+JnYDMRw2v8aUuqGfwPsYxX6Zm+G0OyBebeLZJV60vNdvpbiNvrywpMOVpM5j0b"};
  var root=document.getElementById("hallApp"),soon=document.getElementById("hallSoon"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
  var sb=null,started=false,user=null,me=null,skew=0,cls="",inRoom=null,beatT=null,tickT=null,lobbyT=null,room=null,chatT=null,last=0,stream=null,role="",leftAt=null,joining=false,chatBad=0;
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
      skew=Date.parse(me.now)-Date.now();setLeft(me.left);try{cls=cls||localStorage.getItem("hallClass")||""}catch(e){}if(me.classes.indexOf(cls)<0)cls="";lobby();
    }).catch(function(e){if(soon&&!soon.hidden)return;root.innerHTML='<div class="apanel"><p>'+esc(e.message)+'</p></div>'});
  }

  /* ---------- the lobby and the focus room ---------- */
  function gate(){
    if(!me.user)return '<p class="muted">Log in to study with everyone. A free account gets '+me.free_minutes+' minutes a day.</p><a class="abtn gold" href="#arena">Log in or make a free account</a>';
    if(!me.username)return '<p class="muted">Pick a username first. It\'s the only name other students see.</p><a class="abtn gold" href="#arena">Pick a username</a>';
    if(me.left===0)return freeOver();
    return '<label for="hlCls">What are you studying?</label><select id="hlCls"><option value="">Pick a class (optional)</option>'+me.classes.map(function(c){return '<option'+(c===cls?' selected':'')+'>'+esc(c)+'</option>'}).join("")+'</select>'+
      '<button class="abtn gold" type="button" id="hlGo">'+(inRoom==="focus"?"Leave the room":"Start studying")+'</button><p class="muted fine" id="hlLeft"></p>';
  }
  function freeOver(){return '<p>That\'s your '+me.free_minutes+' free minutes for today. Thinkr+ members stay as long as they want.</p><a class="abtn gold" href="#plus">See Thinkr+</a>'}
  function lobby(){
    var L=me.streams||[],V=me.videos||[];
    root.innerHTML='<div class="hlroom apanel"><div class="hltimer" id="hlTimer"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="54" id="hlArc" pathLength="100"/></svg><div><small id="hlMode"></small><strong id="hlTime" role="timer"></strong></div></div>'+
      '<div class="hlside"><p class="ey">Focus room</p><h2>Study next to other students</h2><p class="muted">Everyone is on the same timer: 25 minutes of focus, then a 5 minute break. No cameras, no mics, no chat.</p><div id="hlGate">'+gate()+'</div><p class="amsg bad" id="hlMsg" role="alert"></p></div>'+
      '<div class="hlpeople" id="hlPeople" aria-live="off"></div></div>'+
      (me.live?'<h2 class="hlh">Live with tutors</h2><div class="hllist" id="hlStreams">'+streams(L)+'</div>':'')+
      (V.length?'<h2 class="hlh">Short study videos</h2><div class="hlvids">'+V.map(function(v){return '<button type="button" data-yt="'+esc(v.yt)+'" aria-label="Play '+esc(v.title)+'"><img src="https://i.ytimg.com/vi/'+esc(v.yt)+'/hqdefault.jpg" alt="" loading="lazy"><strong>'+esc(v.title)+'</strong>'+(v["class"]?'<small>'+esc(v["class"])+'</small>':'')+'</button>'}).join("")+'</div>':'');
    people(null);wire();tick();clearInterval(tickT);tickT=setInterval(tick,1000);clearInterval(lobbyT);lobbyT=setInterval(refresh,45000);
  }
  function streams(L){
    if(!L.length)return '<div class="apanel"><p class="muted">No livestreams scheduled yet. When a tutor schedules one, it shows up here.</p></div>';
    return L.map(function(s){var live=s.status==="live",soonish=s.mine&&Date.parse(s.starts_at)-now()<15*60000;
      return '<article class="apanel hlst'+(live?" on":"")+'"><div><p class="ey">'+(live?'<span class="hllive">Live</span> '+s.watching+' watching':esc(when(s.starts_at)))+'</p><h3>'+esc(s.title)+'</h3><p class="muted">'+esc(s["class"])+' with '+esc(s.tutor)+' · '+s.minutes+' min</p></div>'+
        (s.mine?(live||soonish?'<button class="abtn gold" type="button" data-join="'+s.id+'">'+(live?"Go back in":"Set up and go live")+'</button>':'<span class="muted">Yours. Opens 15 minutes before.</span>'):live?(me.user&&me.username?'<button class="abtn gold" type="button" data-join="'+s.id+'">Join</button>':'<a class="abtn gold" href="#arena">Log in to join</a>'):'<span class="muted">Join here when it starts</span>')+'</article>'}).join("");
  }
  function wire(){
    var g=$("#hlGo"),c=$("#hlCls");if(c)c.onchange=function(){cls=c.value;try{localStorage.setItem("hallClass",cls)}catch(e){}if(inRoom)beat()};
    if(g)g.onclick=function(){if(inRoom){out();$("#hlGate").innerHTML=gate();wire();people(null)}else{inRoom="focus";g.textContent="Leave the room";beat();clearInterval(beatT);beatT=setInterval(beat,25000)}};
    $$("[data-join]").forEach(function(b){b.onclick=function(){b.disabled=true;join(b.dataset.join).then(function(){b.disabled=false})}});
    $$("[data-yt]").forEach(function(b){b.onclick=function(){var f=document.createElement("iframe");f.src="https://www.youtube-nocookie.com/embed/"+b.dataset.yt+"?autoplay=1&rel=0";f.title=b.querySelector("strong").textContent;f.allow="autoplay; encrypted-media; fullscreen";f.referrerPolicy="strict-origin-when-cross-origin";b.replaceWith(f)}});
  }
  function refresh(){if(!on()||room||joining||document.hidden)return;rpc("hall_me").then(function(m){if(!m||!m.open||room||joining)return;me.streams=m.streams;var e=$("#hlStreams");if(e){e.innerHTML=streams(m.streams||[]);wire()}if(!inRoom){me.studying=m.studying;people(null)}}).catch(function(){})}
  function tick(){
    var t=$("#hlTime");if(!t){clearInterval(tickT);return}var c=clock();t.textContent=mmss(c.left);$("#hlMode").textContent=c.focus?"Focus":"Break";$("#hlTimer").classList.toggle("brk",!c.focus);$("#hlArc").style.strokeDasharray=(100*(1-c.part)).toFixed(2)+" 100";
    var l=$("#hlLeft");if(l)l.textContent=leftAt==null?"":inRoom?mmss((leftAt-now())/1000)+" of free time left today":mmss(me.left)+" of free time left today";
    if(inRoom==="focus"&&leftAt!=null&&now()>=leftAt)over();
  }
  function people(r){var e=$("#hlPeople");if(!e)return;var P=r&&r.people||[],n=r?r.count:me.studying||0;
    e.innerHTML='<p class="ey">'+(n===0?"No one's here yet":n===1?(r?"Just you so far":"1 student here now"):n+" students here now")+'</p>'+P.map(function(p){return '<span class="hlp'+(p.me?" me":"")+'"><i aria-hidden="true">✦</i><b>'+esc(p.name)+'</b>'+(p["class"]?'<small>'+esc(p["class"])+'</small>':'')+'</span>'}).join("")}
  function beat(){
    var where=inRoom;if(!where)return Promise.resolve();
    return rpc("hall_beat",{p_room:where,p_class:cls||null}).then(function(r){if(inRoom!==where)return;
      if(r.ok){skew=Date.parse(r.now)-Date.now();setLeft(r.left);if(where==="focus")people(r);return}
      if(where!=="focus")return close(r.why);
      if(r.why==="free")return over();out();boot();
    }).catch(function(){});
  }
  function over(){me.left=0;var s=stream;if(room)return close("free");out();var g=$("#hlGate");if(g)g.innerHTML=freeOver();people(null)}
  function out(){clearInterval(beatT);beatT=null;if(inRoom&&sb&&user)rpc("hall_leave").catch(function(){});if(inRoom&&me&&leftAt!=null)me.left=Math.max(0,Math.round((leftAt-now())/1000));inRoom=null}

  /* ---------- a livestream ---------- */
  var WHY={login:"Log in to join.",closed:"Livestreams aren't open yet.",username:"Pick a username first, in the Arena.",ended:"That stream has ended.",notyet:"It hasn't started yet. The tutor will be on in a moment.",early:"You can go in 15 minutes before it starts.",nothost:"Livestreams are off for your account. Email jointhinkr@gmail.com.",
    full:"This stream is full. Try again in a few minutes.",resting:"Livestreams are resting until next month. The focus room is still open.",removed:"The tutor removed you from this stream.",free:"That's your free time in Study Hall for today. Thinkr+ members can watch the whole thing.",error:"The stream didn't open. Try again."};
  function say(t){var m=$("#hlMsg");if(m){m.textContent=t;m.scrollIntoView&&m.scrollIntoView({block:"center"})}}
  function join(id){
    if(joining)return Promise.resolve();joining=true;out();say("");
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
      rpc("hall_chat_send",{p_id:stream.id,p_text:t}).then(function(r){i.value="";if(r.help)return help();chat()}).catch(function(x){m.textContent=x.message})};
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
  function check(){if(on())start();else if(room&&role!=="host")close();else if(inRoom==="focus"){out()}}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  window.addEventListener("beforeunload",function(e){if(room&&role==="host"&&stream&&stream.status==="live"){e.preventDefault();e.returnValue=""}});
  check();
})();
