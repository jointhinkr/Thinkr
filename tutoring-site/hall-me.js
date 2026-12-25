/* Study Hall, the parts that are yours (Dec 25, 2026): solo sessions, an optional timelapse that never leaves the device, your week, and friends.
   The time you study is counted by the database (hall_beat), not by this page. Friends can send a kudos or a nudge, never a message. */
window.HallMe=function(C){
  var esc=C.esc,A=window.ThinkrAvatar,box=null,mine=null,data=null,lock=null,chips=null,wire=null,cls=C.cls||"";
  var mode="down",mins=25,run=null,done=null,wake=null,tl=null;
  function q(s,r){return (r||box||document).querySelector(s)}
  function qa(s,r){return Array.prototype.slice.call((r||box||document).querySelectorAll(s))}
  function two(x){return("0"+x).slice(-2)}
  function clock(s){s=Math.max(0,Math.floor(s));var h=Math.floor(s/3600);return (h?h+":"+two(Math.floor(s/60)%60):Math.floor(s/60))+":"+two(s%60)}
  function hm(s){var m=Math.floor((s||0)/60);return m<60?m+" min":Math.floor(m/60)+"h"+(m%60?" "+m%60+"m":"")}
  function pic(a){return '<span class="apic'+(a?"":" off")+'">'+(a&&A?A.svg(a):"")+'</span>'}

  /* ---------- a solo session ---------- */
  function spent(){return run?run.acc+(run.from?(Date.now()-run.from)/1000:0):0}
  function face(){ // what the clock shows
    var s=spent();if(!run)return{t:mode==="up"?"0:00":clock((mode==="pomo"?25:mins)*60),l:mode==="up"?"Stopwatch":mode==="pomo"?"25 and 5":"Timer",p:0};
    if(run.mode==="up")return{t:clock(s),l:run.from?"Studying":"Paused",p:s%3600/3600};
    if(run.mode==="down")return{t:clock(Math.ceil(run.mins*60-s)),l:run.from?"Studying":"Paused",p:s/(run.mins*60),end:s>=run.mins*60};
    var r=s%1800,f=r<1500;return{t:clock(Math.ceil(f?1500-r:1800-r)),l:!run.from?"Paused":f?"Focus, round "+(Math.floor(s/1800)+1):"Break",p:f?r/1500:(r-1500)/300,brk:!f};
  }
  function solo(el,l,ch,w){if(!el)return;box=el;lock=l;chips=ch;wire=w;draw()}
  function draw(){
    if(!box)return;var L=lock(),f=face();
    if(done){finished();return}
    box.innerHTML='<div class="hlroom apanel"><div class="hltimer" id="hsT"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54"/><circle cx="60" cy="60" r="54" id="hsArc" pathLength="100"/></svg><div><small id="hsL"></small><strong id="hsC" role="timer"></strong></div></div><div class="hlside"><p class="ey">On your own</p><h2>'+(run?"You're locked in":"Set your own timer")+'</h2>'+
      (L&&!run?L:run?'<p class="muted">Your time adds to your week, and your friends can see you\'re studying.</p><div class="hsact"><button class="abtn gold" type="button" id="hsP">'+(run.from?"Pause":"Keep going")+'</button><button class="abtn" type="button" id="hsE">Finish</button></div>'+chips()+'<div id="hsCam"></div>'
        :'<div class="aseg" role="group" aria-label="Kind of timer">'+[["down","Timer"],["pomo","25 and 5"],["up","Stopwatch"]].map(function(x){return '<button type="button" data-m="'+x[0]+'" aria-pressed="'+(mode===x[0])+'">'+x[1]+'</button>'}).join("")+'</div>'+
        (mode==="down"?'<div class="achips hsmin" role="group" aria-label="How long?">'+[15,25,45,60,90].map(function(m){return '<button type="button" data-n="'+m+'" aria-pressed="'+(m===mins)+'">'+m+' min</button>'}).join("")+'</div>':'<p class="muted fine">'+(mode==="pomo"?"25 minutes of focus, 5 minutes off, and around again until you finish.":"Counts up until you finish.")+'</p>')+
        '<label for="hsCls">Class (optional)</label><select id="hsCls"><option value="">No class</option>'+(C.classes||[]).map(function(c){return '<option'+(c===cls?" selected":"")+'>'+esc(c)+'</option>'}).join("")+'</select><span class="hllab">What are you doing?</span>'+chips()+
        (canLapse()?'<label class="hscheck"><input type="checkbox" id="hsTl"><span><strong>Make a timelapse</strong><small>Your camera films only on this device. We never get the video, and it\'s gone when you leave unless you save it.</small></span></label>':'')+
        '<button class="abtn gold" type="button" id="hsGo">Start studying</button>')+'<p class="amsg bad" id="hsM" role="alert"></p></div></div>';
    paint(f);wire(box);
    qa("[data-m]").forEach(function(b){b.onclick=function(){mode=b.dataset.m;draw();q('[data-m="'+mode+'"]').focus()}});qa("[data-n]").forEach(function(b){b.onclick=function(){mins=+b.dataset.n;draw();q('[data-n="'+mins+'"]').focus()}});
    var c=q("#hsCls"),g=q("#hsGo"),p=q("#hsP"),e=q("#hsE");if(c)c.onchange=function(){cls=c.value;C.keep("hallClass",cls)};
    if(g)g.onclick=function(){var t=q("#hsTl");if(t&&t.checked){g.disabled=true;openCam().then(begin).catch(function(x){g.disabled=false;q("#hsM").textContent=x&&x.name==="NotAllowedError"?"Your browser blocked the camera. Allow it, or untick the timelapse.":"The camera didn't turn on. Try again, or untick the timelapse."})}else begin()};
    if(p)p.onclick=function(){run.from?pause():resume()};if(e)e.onclick=function(){finish()};
    if(run&&tl)camBox();
  }
  function paint(f){var t=q("#hsC");if(!t)return;t.textContent=f.t;q("#hsL").textContent=f.l;q("#hsT").classList.toggle("brk",!!f.brk);q("#hsArc").style.strokeDasharray=(100*Math.min(1,Math.max(0,f.p))).toFixed(2)+" 100"}
  function begin(){run={mode:mode,mins:mins,acc:0,from:Date.now(),brk:false};stay();C.go("solo");draw()}
  function pause(){run.acc=spent();run.from=null;C.stop();rest();draw();setTimeout(load,500)}
  function resume(){if(lock()){finish();return}run.from=Date.now();stay();C.go("solo");draw()}
  function finish(why){if(!run)return;var s=spent();if(run.mode==="down")s=Math.min(s,run.mins*60);done={s:s,why:why,at:cls};run=null;rest();if(C.inRoom()==="solo")C.stop();if(tl)stopCam();draw();setTimeout(load,600)}
  function cut(why){if(run)finish(why||"cut")}
  function finished(){
    var s=done.s;box.innerHTML='<div class="apanel hsdone"><p class="ey">'+(done.why==="free"?"That's your free time for today":"Session finished")+'</p><h2>'+(s<60?"Under a minute this time.":"You studied for "+hm(s)+".")+'</h2><p class="muted">'+(done.why==="free"?"Thinkr+ members study as long as they want.":s<300?"A day counts toward your streak once you reach 5 minutes.":"That's in your week, and today counts toward your streak.")+'</p><div id="hsFilm"></div><div class="arow" style="justify-content:center">'+(done.why==="free"?'<a class="abtn gold" href="#plus">See Thinkr+</a>':'<button class="abtn gold" type="button" id="hsAgain">Start another</button>')+'</div></div>';
    var a=q("#hsAgain");if(a)a.onclick=function(){dropFilm();done=null;draw()};
    if(tl&&tl.shots.length)film();else dropFilm();
  }
  function tick(){
    if(!run||!run.from)return;var f=face();
    if(run.mode==="pomo"&&f.brk!==run.brk&&f.brk!==undefined){if(run.brk!==undefined)chime();run.brk=f.brk}
    if(f.end){chime();finish();return}paint(f);
  }
  function chime(){try{if(window.ArenaFX&&window.ArenaFX.beep)window.ArenaFX.beep("safe")}catch(e){}if(navigator.vibrate)try{navigator.vibrate(200)}catch(e){}}
  function stay(){try{if(navigator.wakeLock)navigator.wakeLock.request("screen").then(function(w){wake=w}).catch(function(){})}catch(e){}}
  function rest(){if(wake)try{wake.release()}catch(e){}wake=null}

  /* ---------- the timelapse: still pictures kept in this page's memory, turned into a short video here ---------- */
  var MAX=480;
  function kind(){if(!window.MediaRecorder||!MediaRecorder.isTypeSupported)return"";return["video/mp4;codecs=avc1.42E01E","video/mp4","video/webm;codecs=vp9","video/webm"].filter(function(t){return MediaRecorder.isTypeSupported(t)})[0]||""}
  function canLapse(){return !!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia&&window.HTMLCanvasElement&&HTMLCanvasElement.prototype.captureStream&&kind())}
  function openCam(side){
    return navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:side||"user",width:{ideal:1280},height:{ideal:720}}}).then(function(st){
      if(tl&&tl.stream)tl.stream.getTracks().forEach(function(t){t.stop()});
      var v=document.createElement("video");v.muted=true;v.playsInline=true;v.setAttribute("playsinline","");v.srcObject=st;
      tl=Object.assign(tl||{shots:[],gap:2000,c:document.createElement("canvas")},{stream:st,v:v,side:side||"user"});clearInterval(tl.t);tl.t=setInterval(snap,tl.gap);var p=v.play();if(p&&p.catch)p.catch(function(){})});
  }
  function camBox(){var e=q("#hsCam");if(!e||!tl||!tl.v)return;e.innerHTML='<div class="hscam"><div></div><p><span class="hsdot" aria-hidden="true"></span>Timelapse on. It stays on this device.</p><div class="arow"><button class="abtn" type="button" id="hsFlip">Flip camera</button><button class="abtn" type="button" id="hsOff">Turn camera off</button></div></div>';
    q(".hscam>div",e).appendChild(tl.v);tl.v.className=tl.side==="user"?"me":"";var p=tl.v.play();if(p&&p.catch)p.catch(function(){});
    q("#hsFlip",e).onclick=function(){openCam(tl.side==="user"?"environment":"user").then(camBox).catch(function(){C.toast("That camera didn't turn on.")})};q("#hsOff",e).onclick=function(){stopCam();e.innerHTML='<p class="muted fine">Camera off. The timelapse so far is waiting for you when you finish.</p>'}}
  function snap(){
    if(!tl||!tl.v||!run||!run.from||!tl.v.videoWidth)return;var w=tl.v.videoWidth,h=tl.v.videoHeight,k=Math.min(1,720/Math.max(w,h));w=Math.round(w*k/2)*2;h=Math.round(h*k/2)*2;
    if(!tl.w){tl.w=w;tl.h=h}var c=tl.c;c.width=tl.w;c.height=tl.h;var x=c.getContext("2d"),z=Math.max(tl.w/w,tl.h/h);x.drawImage(tl.v,(tl.w-w*z)/2,(tl.h-h*z)/2,w*z,h*z);
    var T=tl,at=clock(spent());c.toBlob(function(b){if(!b)return;T.shots.push({b:b,at:at});if(T.shots.length>MAX){T.shots=T.shots.filter(function(_,i){return i%2===0});T.gap*=2;if(T.t){clearInterval(T.t);T.t=setInterval(snap,T.gap)}}},"image/jpeg",.72);
  }
  function stopCam(){if(!tl)return;clearInterval(tl.t);tl.t=null;if(tl.stream)tl.stream.getTracks().forEach(function(t){t.stop()});tl.stream=null;if(tl.v){tl.v.srcObject=null;if(tl.v.remove)tl.v.remove()}tl.v=null}
  function dropFilm(){stopCam();if(tl&&tl.url)URL.revokeObjectURL(tl.url);tl=null}
  function film(){
    var e=q("#hsFilm"),T=tl;if(T.shots.length<12){e.innerHTML='<p class="muted">That was too short for a timelapse. Give it at least half a minute next time.</p>';return}
    e.innerHTML='<p class="muted" id="hsW" role="status">Putting your timelapse together…</p>';
    make(T).then(function(blob){if(tl!==T)return;T.shots=[];T.url=URL.createObjectURL(blob);var ext=/mp4/.test(blob.type)?"mp4":"webm",name="study-timelapse."+ext;
      e.innerHTML='<video class="hsfilm" controls playsinline muted loop src="'+T.url+'"></video><div class="arow" style="justify-content:center"><a class="abtn gold" id="hsSave" download="'+name+'" href="'+T.url+'">Save it</a><button class="abtn" type="button" id="hsShare" hidden>Share</button><button class="abtn" type="button" id="hsDel">Delete it</button></div><p class="muted fine">Save it before you leave. We don\'t have a copy.</p>';
      q("#hsDel",e).onclick=function(){dropFilm();e.innerHTML='<p class="muted">Deleted.</p>'};
      var F=window.File&&new File([blob],name,{type:blob.type.split(";")[0]}),s=q("#hsShare",e);if(F&&navigator.canShare&&navigator.canShare({files:[F]})){s.hidden=false;s.onclick=function(){navigator.share({files:[F]}).catch(function(){})}}
    }).catch(function(){if(tl===T)e.innerHTML='<p class="muted">The timelapse didn\'t come together in this browser. Nothing was saved or sent.</p>'});
  }
  function make(T){
    var c=document.createElement("canvas");c.width=T.w;c.height=T.h;var x=c.getContext("2d"),st=c.captureStream(24),type=kind(),R=new MediaRecorder(st,{mimeType:type,videoBitsPerSecond:3500000}),parts=[],i=0;
    function put(s){return createImageBitmap(s.b).then(function(b){x.drawImage(b,0,0,T.w,T.h);if(b.close)b.close();var f=Math.round(T.h/14);x.font="800 "+f+"px 'Bricolage Grotesque', sans-serif";x.textBaseline="alphabetic";x.shadowColor="rgba(0,0,0,.65)";x.shadowBlur=f/3;x.fillStyle="#fff";x.textAlign="left";x.fillText(s.at,f*.7,T.h-f*.7);x.textAlign="right";x.font="700 "+Math.round(f*.55)+"px Figtree, sans-serif";x.fillText("thinkr.social",T.w-f*.7,T.h-f*.75);x.shadowBlur=0})}
    return put(T.shots[0]).then(function(){return new Promise(function(ok,no){
      R.ondataavailable=function(e){if(e.data&&e.data.size)parts.push(e.data)};R.onerror=no;R.onstop=function(){st.getTracks().forEach(function(t){t.stop()});parts.length?ok(new Blob(parts,{type:type.split(";")[0]})):no()};R.start();
      var t0=performance.now();(function next(){if(i>=T.shots.length){setTimeout(function(){R.stop()},300);return}put(T.shots[i++]).then(function(){setTimeout(next,Math.max(0,t0+i*1000/24-performance.now()))}).catch(no)})();
    })});
  }

  /* ---------- your week, your calendar and your friends ---------- */
  function key(d){return d.getUTCFullYear()+"-"+two(d.getUTCMonth()+1)+"-"+two(d.getUTCDate())}
  function add(iso,n){var d=new Date(iso+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return key(d)}
  function say(iso,o){return new Date(iso+"T12:00:00Z").toLocaleDateString([],Object.assign({timeZone:"UTC"},o))}
  function load(){var e=mine;if(!e||!e.isConnected)return Promise.resolve();return C.rpc("hall_mine").then(function(d){if(!d||!e.isConnected||e!==mine)return;data=d;show()}).catch(function(){if(!data&&e.isConnected)e.innerHTML='<p class="muted">Your week didn\'t load. Refresh to try again.</p>'})}
  function show(){
    var d=data,W=[0,1,2,3,4,5,6].map(function(i){return add(d.monday,i)}),top=Math.max(3600,Math.max.apply(null,W.map(function(x){return d.days[x]||0}))),more=d.week-d.last_week,f=document.activeElement,typed=q("#hmU",mine)?q("#hmU",mine).value:"",was=f&&f.id==="hmU",open=q("#hmCal",mine)&&q("#hmCal",mine).open;
    var cal="";for(var i=-28;i<7;i++){var x=add(d.monday,i),s=d.days[x]||0,fut=x>d.today,on=d.counted.indexOf(x)>-1;cal+='<li class="l'+(s>=7200?4:s>=3600?3:s>=1200?2:s>0?1:0)+(on?" on":"")+(x===d.today?" now":"")+(fut?" fut":"")+'"><span aria-hidden="true">'+(+x.slice(8))+'</span><span class="sr">'+say(x,{month:"long",day:"numeric"})+": "+(fut?"still to come":s?hm(s):"no study time")+(on?", counts toward your streak":"")+'</span></li>'}
    mine.innerHTML=(d.inbox.length?'<div class="apanel hminbox" role="status"><div>'+d.inbox.slice(0,6).map(function(c){return '<p><b>@'+esc(c.from)+'</b> '+(c.kind==="kudos"?"sent you kudos 👏":"says come study 👋")+'</p>'}).join("")+(d.inbox.length>6?'<p class="muted">and '+(d.inbox.length-6)+' more</p>':'')+'</div><button class="abtn" type="button" id="hmSeen">Got it</button></div>':'')+
      '<section class="apanel" aria-label="Your week"><p class="ey">Your week</p><div class="hmtop"><strong>'+hm(d.week)+'</strong><span>'+(more>=60&&d.last_week?hm(more)+" more than last week":"studied since Monday")+'</span></div><ol class="hmbars">'+W.map(function(x){var s=d.days[x]||0;return '<li'+(x===d.today?' class="now"':'')+'><i style="height:'+(s?Math.max(6,Math.round(100*s/top)):0)+'%"></i><b aria-hidden="true">'+say(x,{weekday:"narrow"})+'</b><span class="sr">'+say(x,{weekday:"long"})+": "+hm(s)+'</span></li>'}).join("")+'</ol>'+
      '<div class="astk"><span><b>'+d.streak+'</b> day streak</span><span><b>'+d.best_streak+'</b> best streak</span></div><p class="muted fine">A day counts when you finish an Arena game or study for 5 minutes.</p><details id="hmCal"'+(open?" open":"")+'><summary>Last 5 weeks</summary><div class="hmwk" aria-hidden="true">'+W.map(function(x){return '<b>'+say(x,{weekday:"narrow"})+'</b>'}).join("")+'</div><ol class="hmcal">'+cal+'</ol></details></section>'+
      '<section class="apanel" aria-label="Friends"><p class="ey">Friends</p>'+d.asks.map(function(u){return '<div class="hmask"><button type="button" class="hmwho" data-u="'+esc(u)+'"><b>@'+esc(u)+'</b> wants to be friends</button><button class="abtn gold" type="button" data-yes="'+esc(u)+'">Accept</button><button class="abtn" type="button" data-no="'+esc(u)+'">No thanks</button></div>'}).join("")+
      (d.friends.length?'<ul class="hmfr">'+d.friends.map(row).join("")+'</ul>':'<p class="muted">Add a friend by username. You\'ll see when they\'re studying and how their week is going, and they\'ll see yours.</p>')+
      '<form id="hmAdd"><label class="sr" for="hmU">Friend\'s username</label><input id="hmU" maxlength="21" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Friend\'s username"><button class="abtn gold" type="submit">Add</button></form><p class="amsg" id="hmM" role="status"></p>'+
      (d.sent.length?'<p class="muted fine">Waiting on '+d.sent.slice(0,5).map(function(u){return "@"+esc(u)}).join(", ")+(d.sent.length>5?" and "+(d.sent.length-5)+" more":"")+'.</p>':'')+'<p class="muted fine">Friends can only send kudos and nudges. There\'s no messaging here.</p></section>';
    var m=q("#hmM",mine),u=q("#hmU",mine);u.value=typed;if(was)u.focus();
    function act(fn,args,ok,btn){if(btn)btn.disabled=true;return C.rpc(fn,args).then(function(r){return load().then(function(){var z=q("#hmM",mine);if(z&&ok){z.className="amsg ok";z.textContent=typeof ok==="function"?ok(r):ok}})}).catch(function(e){if(btn)btn.disabled=false;var z=q("#hmM",mine);if(z){z.className="amsg bad";z.textContent=e.message}})}
    var s=q("#hmSeen",mine);if(s)s.onclick=function(){act("hall_seen",{},"",s)};
    q("#hmAdd",mine).onsubmit=function(e){e.preventDefault();var v=u.value.trim();if(!v)return;m.textContent="";C.rpc("thinkr_friend",{p_username:v,p_do:"add"}).then(function(r){u.value="";return load().then(function(){var z=q("#hmM",mine);z.className="amsg ok";z.textContent=r==="friends"?"You're friends now.":"Request sent."})}).catch(function(x){m.className="amsg bad";m.textContent=x.message})};
    qa("[data-u]",mine).forEach(function(b){b.onclick=function(){C.open(b.dataset.u)}});
    qa("[data-yes]",mine).forEach(function(b){b.onclick=function(){act("thinkr_friend",{p_username:b.dataset.yes,p_do:"add"},"You're friends now.",b)}});qa("[data-no]",mine).forEach(function(b){b.onclick=function(){act("thinkr_friend",{p_username:b.dataset.no,p_do:"remove"},"",b)}});
    qa("[data-k]",mine).forEach(function(b){b.onclick=function(){act("hall_cheer",{p_username:b.dataset.to,p_kind:b.dataset.k},b.dataset.k==="kudos"?"Kudos sent.":"Nudge sent.",b)}});
  }
  function row(f){
    var k=f.sent.indexOf("kudos")>-1,n=f.sent.indexOf("nudge")>-1,t=f.hidden?"Profile hidden":f.now?["Studying now",f["class"],f.doing].filter(Boolean).join(" · "):f.week?hm(f.week)+" this week"+(f.streak>1?" · 🔥"+f.streak:""):"Nothing yet this week";
    return '<li class="'+(f.now?"now":"")+'"><button type="button" class="hmwho" data-u="'+esc(f.username)+'">'+pic(f.avatar)+'<span><b>@'+esc(f.username)+'</b><small>'+esc(t)+'</small></span></button>'+(f.now||f.week?'<button class="abtn" type="button" data-k="kudos" data-to="'+esc(f.username)+'"'+(k?" disabled":"")+'>'+(k?"Kudos sent":"Kudos 👏")+'</button>':'<button class="abtn" type="button" data-k="nudge" data-to="'+esc(f.username)+'"'+(n?" disabled":"")+'>'+(n?"Nudged":"Nudge 👋")+'</button>')+'</li>';
  }
  addEventListener("beforeunload",function(e){if((run&&tl)||(tl&&tl.shots.length)){e.preventDefault();e.returnValue=""}});
  document.addEventListener("visibilitychange",function(){if(!document.hidden&&run&&run.from)stay()});
  return{solo:solo,tick:tick,cut:cut,load:load,cls:function(){return cls},mine:function(e){mine=e;if(data)show();else e.innerHTML='<p class="muted">Loading your week…</p>';load()},reset:function(){dropFilm();run=done=data=null}};
};
