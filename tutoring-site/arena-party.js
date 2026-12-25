/* Arena games with friends (Dec 25, 2026): Star Race and Crew Dive, 2 to 8 players in a private room with a code.
   The database keeps the time, the questions and the scores (arena_party_* functions). This page asks for the state every second or two and draws it.
   Players can't type to each other. They pick from set reactions. */
(function(){
  window.ArenaParty=function(C){
    var A=window.ThinkrAvatar,FX=C.FX,esc=C.esc,root=C.root,home=null,s=null,code=null,shown=null,cards={},endAt=0,pollT=null,tickT=null,bad=0,sent=null,seenReact={},was={},make={mode:"race",pace:"quick"},asked=0;
    var MODE={race:["Star Race","Everyone answers the same 10 questions. Right answers move your ship, and the one that gets furthest wins."],crew:["Crew Dive","You're all in one ship with 3 shields. When fewer than half of you get a question right, you lose one. Make it through 10."]};
    var PACE={quick:["Quick","20 seconds a question"],calm:["Calm","40 seconds a question, and speed doesn't count"]};
    var SAY={nice:"Nice one!",gg:"Good game!",wow:"Wow!",close:"So close!",hurry:"Hurry!",thanks:"Thanks!",ready:"I'm ready!",oops:"Oops!"};
    var q=function(x,r){return(r||root).querySelector(x)},qa=function(x,r){return Array.prototype.slice.call((r||root).querySelectorAll(x))};
    var here=function(){return document.body.getAttribute("data-view")==="arena"};

    /* ---------- the way in, above the other games ---------- */
    function load(){return C.rpc("arena_party_home").then(function(h){home=h||{open:false};paint();return home}).catch(function(){home={open:false}})}
    function paint(){
      var e=q("#aParty");if(!e||!home||!home.open)return;var c=C.cur();
      e.innerHTML='<div class="apty"><div class="aptyt"><strong>Play with friends</strong><span>2 to 8 players, same questions, live.</span></div>'+
        '<div class="arow">'+(home.mine?'<button class="abtn gold" type="button" data-go="'+esc(home.mine)+'">Back to your game</button>':(c.ladder?'<button class="abtn gold" type="button" id="aPMake">Make a game</button>':''))+
        '<form id="aPJoin" class="apjoin" novalidate><label class="avh" for="aPCode">Game code</label><input id="aPCode" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Game code"><button class="abtn" type="submit">Join</button></form></div>'+
        home.invites.map(function(i){return '<p class="apinv"><span><b>@'+esc(i.from)+'</b> invited you to '+MODE[i.mode][0]+' in '+esc(i.class_name)+'.</span><button class="abtn" type="button" data-go="'+esc(i.code)+'">Join</button></p>'}).join("")+'<p class="amsg bad" id="aPMsg" role="alert"></p></div>';
      qa("[data-go]",e).forEach(function(b){b.onclick=function(){join(b.dataset.go)}});
      var m=q("#aPMake",e);if(m)m.onclick=setup;
      q("#aPJoin",e).onsubmit=function(ev){ev.preventDefault();join(q("#aPCode").value)};
    }
    function msg(t){var m=q("#aPMsg");if(m)m.textContent=t;else C.toast(t)}
    function enter(r){s=null;shown=null;cards={};was={};seenReact={};sent=null;code=r.code;C.busy(true);take(r)}
    function join(c){if(!c||!String(c).trim())return msg("Type the code your friend sent you.");return C.rpc("arena_party_join",{p_code:String(c)}).then(enter).catch(function(e){if(C.busy())out();msg(e.message)})}
    function out(){stop();s=null;code=null;C.busy(false);C.home()}
    function leave(){var c=code;stop();C.rpc("arena_party_leave",{p_code:c}).catch(function(){}).then(out)}

    /* ---------- pick a game ---------- */
    function setup(){
      C.busy(true);var c=C.cur();
      root.innerHTML='<div class="apanel apset"><button class="alink" type="button" id="aPBack">← Back to the Arena</button><h2 style="margin-top:12px">Make a game</h2><p class="muted" style="margin:6px 0 0">'+esc(c.name)+'. Pick another class in the Arena first if you want a different one.</p>'+
        '<div class="amodes" role="group" aria-label="Game">'+Object.keys(MODE).map(function(k){return '<button class="amode" type="button" data-m="'+k+'" aria-pressed="'+(make.mode===k)+'"><strong>'+MODE[k][0]+'</strong><span>'+MODE[k][1]+'</span></button>'}).join("")+'</div>'+
        '<div class="aseg" role="group" aria-label="Speed" style="margin-top:14px">'+Object.keys(PACE).map(function(k){return '<button type="button" data-p="'+k+'" aria-pressed="'+(make.pace===k)+'">'+PACE[k][0]+'</button>'}).join("")+'</div><p class="muted" id="aPPace" style="margin:8px 0 0;font-size:.92rem">'+PACE[make.pace][1]+'.</p>'+
        '<p class="muted" style="margin:14px 0 0;font-size:.92rem">'+(C.free()?"This is your free game for today, and your friends' too. If a friend has Thinkr+, let them make the game: then it's free for everyone they invite.":"Your friends play free in games you make, up to 3 a day each.")+'</p>'+
        '<div class="arow" style="margin-top:16px"><button class="abtn gold" type="button" id="aPGo">Get a code</button></div><p class="amsg bad" id="aPMsg" role="alert"></p></div>';
      q("#aPBack").onclick=out;
      qa("[data-m]").forEach(function(b){b.onclick=function(){make.mode=b.dataset.m;qa("[data-m]").forEach(function(x){x.setAttribute("aria-pressed",x===b)})}});
      qa("[data-p]").forEach(function(b){b.onclick=function(){make.pace=b.dataset.p;q("#aPPace").textContent=PACE[make.pace][1]+".";qa("[data-p]").forEach(function(x){x.setAttribute("aria-pressed",x===b)})}});
      q("#aPGo").onclick=function(){var b=this;b.disabled=true;C.rpc("arena_party_create",{p_class:c.slug,p_mode:make.mode,p_pace:make.pace,p_from:null}).then(enter).catch(function(e){b.disabled=false;msg(e.message)})};
    }

    /* ---------- staying in step ---------- */
    function stop(){clearTimeout(pollT);clearInterval(tickT);pollT=tickT=null}
    function next(ms){clearTimeout(pollT);pollT=setTimeout(poll,ms)}
    function poll(){
      if(!code)return;if(!here())return next(4000);var c=code,my=++asked;
      C.rpc("arena_party_state",{p_code:c}).then(function(r){bad=0;if(c===code&&my===asked)take(r)}).catch(function(){bad++;if(bad===3)C.toast("Trying to reconnect…");if(c===code)next(Math.min(8000,1500*bad))});
    }
    function take(r){
      if(!code)return;
      if(r.status==="out"||r.status==="kicked"||r.status==="stopped"){var t=r.status==="kicked"?"The host took you out of this game.":r.status==="stopped"?r.why:"You aren't in that game anymore.";out();return C.toast(t)}
      if(r.status==="gone"){out();return C.toast("That game closed.")}
      s=r;endAt=Date.now()+(r.left_ms||0);
      r.players.forEach(function(p){if(p.avatar||p.level)cards[p.name]={avatar:p.avatar,level:p.level}});
      var key=[r.status,r.phase,r.n].join("|"),fresh=key!==shown;shown=key;
      if(r.status==="lobby")lobby(fresh);else if(r.status==="done")over(fresh);else if(r.phase==="count")count(fresh);else play(fresh);
      reacts();
      if(r.status==="done")return next(r.next?6000:2500);
      // ask again right when the time runs out, and otherwise every second or two
      next(r.status==="playing"?Math.max(150,Math.min(1500,(r.left_ms||0)+(r.phase==="ask"?1080:120))):1800);
    }
    function me(){return s.players.filter(function(p){return p.me})[0]||{}}
    function pic(p,big){var c=cards[p.name];return '<span class="apic'+(big?" mid":"")+(c&&c.avatar?"":" off")+'">'+(c&&c.avatar&&A?A.svg(c.avatar,""):"")+'</span>'}
    function reacts(){s.players.forEach(function(p){var r=p.react,e=q('[data-pl="'+p.name+'"]');if(!r||!e||seenReact[p.name]===r.at)return;seenReact[p.name]=r.at;var b=document.createElement("i");b.className="apsay";b.textContent=SAY[r.k]||"";e.appendChild(b);setTimeout(function(){b.remove()},2600)})}
    function sayRow(){return '<div class="apsays" role="group" aria-label="Send a reaction">'+Object.keys(SAY).map(function(k){return '<button type="button" data-say="'+k+'">'+SAY[k]+'</button>'}).join("")+'</div>'}
    function wire(){
      qa("[data-say]").forEach(function(b){b.onclick=function(){qa("[data-say]").forEach(function(x){x.disabled=true});setTimeout(function(){qa("[data-say]").forEach(function(x){x.disabled=false})},2100);C.rpc("arena_party_react",{p_code:code,p_kind:b.dataset.say}).then(function(){next(100)}).catch(function(e){C.toast(e.message)})}});
      var l=q("#aPLeave");if(l)l.onclick=function(){if(s.status==="playing"&&!l.dataset.sure){l.dataset.sure=1;l.textContent="Leave for good?";return}leave()};
    }

    /* ---------- the lobby ---------- */
    function link(){return location.origin.replace(/^null$/,"https://thinkr.social")+"/?party="+code+"#arena"}
    function lobby(fresh){
      if(fresh){
        root.innerHTML='<div class="apanel aplob"><div class="aphead"><div><p class="ey">'+MODE[s.mode][0]+' · '+esc(s.class_name)+' · '+PACE[s.pace][0]+'</p><h2>Bring your friends in</h2></div><button class="alink" type="button" id="aPLeave">Leave</button></div>'+
          '<div class="apcode"><span>Game code</span><b id="aPBig">'+esc(code)+'</b><div class="arow"><button class="abtn gold" type="button" id="aPLink">Copy the link</button><button class="abtn" type="button" id="aPCopy">Copy the code</button></div></div>'+
          '<p class="muted" style="margin:0 0 14px">'+MODE[s.mode][1]+(s.free_game?" This counts as everyone's free game for today.":"")+'</p><ul class="appl" id="aPPl"></ul><div id="aPFr"></div>'+
          '<div class="arow" id="aPAct" style="margin-top:16px"></div><p class="amsg bad" id="aPMsg" role="alert"></p>'+sayRow()+'<p class="anote">Only people with this link or code can come in. Players see your username and picture, never your name or email.</p></div>';
        q("#aPLink").onclick=function(){C.copy(link())};q("#aPCopy").onclick=function(){C.copy(code)};wire();
        if(!home||!home.friends)load().then(friends);
      }
      var pl=s.players,html=pl.map(function(p){return '<li data-pl="'+esc(p.name)+'" class="'+(p.here?"":"away")+'">'+pic(p,true)+'<strong>@'+esc(p.name)+(p.me?" (you)":"")+'</strong><small>'+(p.host?"Host":p.here?"Ready":"Reconnecting…")+(cards[p.name]&&cards[p.name].level?" · Level "+cards[p.name].level:"")+'</small>'+(s.host&&!p.me?'<button type="button" class="alink" data-kick="'+esc(p.name)+'">Remove</button>':'')+'</li>'}).join("")+(pl.length<8?'<li class="empty"><span class="apic mid off"></span><small>'+(pl.length<2?"Waiting for a friend":"Room for "+(8-pl.length)+" more")+'</small></li>':'');
      if(was.pl!==html){was.pl=html;q("#aPPl").innerHTML=html;if(was.n&&pl.length>was.n)FX.beep("tap");was.n=pl.length;friends();
        qa("[data-kick]").forEach(function(b){b.onclick=function(){if(!b.dataset.sure){b.dataset.sure=1;b.textContent="Remove them?";return}C.rpc("arena_party_kick",{p_code:code,p_username:b.dataset.kick}).then(take).catch(function(e){msg(e.message)})}})}
      var ready=pl.filter(function(p){return p.here}).length>1,host=(pl.filter(function(p){return p.host})[0]||{}).name,act=s.host?'<button class="abtn gold" type="button" id="aPStart"'+(ready?"":" disabled")+'>Start the game</button>'+(ready?"":'<span class="muted">You need at least one friend here.</span>'):'<span class="muted">Waiting for @'+esc(host||"the host")+' to start.</span>';
      if(was.act!==act){was.act=act;q("#aPAct").innerHTML=act;var b=q("#aPStart");if(b)b.onclick=function(){b.disabled=true;C.rpc("arena_party_start",{p_code:code}).then(take).catch(function(e){b.disabled=false;msg(e.message)})}}
    }
    function friends(){
      var e=q("#aPFr");if(!e||!home||!home.friends)return;var inn=s.players.map(function(p){return p.name}),f=home.friends.filter(function(x){return inn.indexOf(x.username)<0});
      e.innerHTML=f.length?'<h3 style="margin:18px 0 8px;font-size:1.05rem">Your friends</h3><div class="apfr">'+f.map(function(x){var y=(was.asked||{})[x.username];return '<button type="button" class="abtn" data-inv="'+esc(x.username)+'"'+(y?" disabled":"")+'>'+(y?"Invited @":"Invite @")+esc(x.username)+'</button>'}).join("")+'</div>':'';
      qa("[data-inv]",e).forEach(function(b){b.onclick=function(){b.disabled=true;C.rpc("arena_party_invite",{p_code:code,p_username:b.dataset.inv}).then(function(){(was.asked=was.asked||{})[b.dataset.inv]=1;b.textContent="Invited @"+b.dataset.inv}).catch(function(x){b.disabled=false;msg(x.message)})}});
    }

    /* ---------- 3, 2, 1 ---------- */
    function count(fresh){
      if(!fresh)return;clearInterval(tickT);var last=null;
      root.innerHTML='<div class="apanel apgo"><p class="ey">'+MODE[s.mode][0]+' · '+esc(s.class_name)+'</p><b id="aPNum" aria-live="assertive"></b><p class="muted">Get ready. Question 1 is for everyone at the same time.</p></div>';
      var f=function(){var n=Math.ceil((endAt-Date.now())/1000),t=n>3?"3":n>0?String(n):"Go!",e=q("#aPNum");if(!e)return clearInterval(tickT);if(t!==last){last=t;e.textContent=t;e.classList.remove("pop");void e.offsetWidth;e.classList.add("pop");FX.beep(t==="Go!"?"safe":"key")}};f();tickT=setInterval(f,120);
    }

    /* ---------- a question, then the answer ---------- */
    function lanes(){
      // Star Race: how far each ship has gone out of the most anyone could have by now
      var top=Math.max(150*s.total,Math.max.apply(null,s.players.map(function(p){return p.score}))*1.02);
      return '<ol class="aplanes" aria-label="The race">'+s.players.map(function(p,i){var w=Math.max(3,Math.round(p.score/top*100)),from=was.w&&was.w[p.name]!=null?was.w[p.name]:3;
        return '<li data-pl="'+esc(p.name)+'" class="'+(p.me?"me ":"")+(p.left||!p.here?"away":"")+'"><i class="aplane" style="--from:'+from+'%;--to:'+w+'%" data-w="'+w+'"><span class="apship">'+pic(p)+'</span></i><span class="apwho">'+(i+1)+'. @'+esc(p.name)+(p.left?" (left)":"")+'</span><em>'+p.score.toLocaleString("en-US")+(p.plus?'<u>+'+p.plus+'</u>':'')+'</em></li>'}).join("")+'</ol>';
    }
    function crew(){return '<div class="apdepth" role="img" aria-label="'+s.shields+' of 3 shields left, question '+s.n+' of '+s.total+'"><div class="apsh">'+[0,1,2].map(function(i){return '<i class="'+(i<s.shields?"":"off")+(was.sh!=null&&i>=s.shields&&i<was.sh?" lost":"")+'">◆</i>'}).join("")+'<span>'+s.shields+(s.shields===1?" shield":" shields")+' left</span></div><div class="apdive"><i style="width:'+Math.round((s.n-(s.reveal?0:1))/s.total*100)+'%"></i></div></div>'}
    function strip(){return s.players.filter(function(p){return !p.left}).map(function(p){return '<li data-pl="'+esc(p.name)+'" class="'+(s.reveal?(p.ok?"yes":"no"):p.answered?"in":"")+(p.here?"":" away")+'" title="@'+esc(p.name)+'">'+pic(p)+'<small>@'+esc(p.name)+'</small><span class="avh">'+(s.reveal?(p.ok?"got it":"missed it"):p.answered?"answered":"thinking")+'</span></li>'}).join("")}
    function play(fresh){
      var r=s.reveal,Q=s.question||{options:[]},mine=me();
      if(fresh){
        if(!r)sent=null;clearInterval(tickT);
        root.innerHTML='<div class="apanel apq'+(r?" shown":"")+'"><div class="aphead"><p class="aqn"><span>Question '+s.n+' of '+s.total+'</span><span class="atimer" id="aPTime" role="timer"></span>'+(mine.streak>1?'<span style="color:#B795FF">🔥 '+mine.streak+' in a row</span>':'')+'</p><button class="alink" type="button" id="aPLeave">Leave</button></div>'+(r?'':'<i class="atbar" id="aPBar"></i>')+
          (s.mode==="crew"?crew():'')+'<canvas class="aq" id="aPQ"></canvas><div class="aopts">'+Q.options.map(function(o,k){var c="aopt";if(r){if(k===r.answer)c+=" right";else if(k===s.chose&&!r.out)c+=" wrong"}else if(k===s.chose)c+=" pick";
            return '<button type="button" class="'+c+'" data-k="'+k+'"'+(r||s.chose!=null?" disabled":"")+'><b>'+"ABCD"[k]+'</b><span>'+esc(o)+'</span></button>'}).join("")+'</div>'+
          '<div id="aPNote" aria-live="polite">'+(r?'<div class="abox awhy"><strong>'+(r.out?"We took this question out, so everyone gets it.":r.ok?"Correct!"+(r.points?" +"+r.points:""):s.chose==null?"Time's up.":"Not quite.")+'</strong> '+esc(r.why||"")+'<p class="muted" style="margin:8px 0 0;font-size:.9rem">'+r.right+' of '+s.players.filter(function(p){return !p.left}).length+' got it.</p></div>':s.chose!=null?'<p class="muted apwait">Locked in. Waiting for the others.</p>':'')+'</div>'+
          (r&&s.mode==="race"?lanes():'<ul class="apstrip" id="aPStrip">'+strip()+'</ul>')+(r?sayRow()+(Q.checked&&!r.out?'<p class="ackd">✓ Checked by a Thinkr tutor</p>':'')+(r.out?'':'<button class="areport" id="aPRep">Report this question</button>'):'')+'</div>';
        C.drawQ(q("#aPQ"),Q.q||"");wire();
        qa(".aopt").forEach(function(b){b.onclick=function(){answer(+b.dataset.k)}});
        var rp=q("#aPRep");if(rp)rp.onclick=function(){rp.disabled=true;C.rpc("arena_report",{p_kind:"question",p_item:Q.id,p_note:"Reported in a game with friends"}).then(function(){rp.textContent="Thanks! The Thinkr team will check it."}).catch(function(e){rp.disabled=false;C.toast(e.message)})};
        if(r){
          if(r.ok)FX.right(q(".aopt.right")||q(".awhy"),mine.streak||1);else FX.wrong(q(".aopt.wrong")||q(".awhy"));
          if(s.mode==="race"){was.w=was.w||{};qa(".aplane").forEach(function(e){was.w[e.parentNode.getAttribute("data-pl")]=+e.dataset.w})}
          else{if(was.sh!=null&&s.shields<was.sh)C.toast("The crew lost a shield.");was.sh=s.shields}
        }else if(was.sh==null)was.sh=s.shields;
        var bar=q("#aPBar");if(bar){bar.style.transform="scaleX("+Math.min(1,(s.left_ms||0)/(s.len_ms||1))+")";void bar.offsetWidth;bar.style.transition="transform "+(s.left_ms/1000)+"s linear";bar.style.transform="scaleX(0)"}
        var f=function(){var e=q("#aPTime");if(!e)return clearInterval(tickT);var n=Math.max(0,Math.ceil((endAt-Date.now())/1000));e.textContent=r?(s.n<s.total&&!(s.mode==="crew"&&!s.shields)?"Next in "+n+"s":"Results in "+n+"s"):"⏱ "+n+"s";e.classList.toggle("low",!r&&n<=5)};f();tickT=setInterval(f,250);
      }else{
        var e=q("#aPStrip");if(e){var h=strip();if(was.strip!==h){was.strip=h;e.innerHTML=h}}
        if(!r&&s.chose!=null)locked(s.chose);
      }
    }
    function locked(k){qa(".aopt").forEach(function(b){b.disabled=true;b.classList.toggle("pick",+b.dataset.k===k)});var n=q("#aPNote");if(n&&!n.firstChild)n.innerHTML='<p class="muted apwait">Locked in. Waiting for the others.</p>'}
    function answer(k){
      if(!s||s.phase!=="ask"||s.chose!=null||sent===s.n)return;var n=s.n;sent=n;locked(k);FX.beep("key");asked++;
      C.rpc("arena_party_answer",{p_code:code,p_n:n,p_choice:k}).then(function(r){if(r.late&&r.n===n&&r.chose==null)C.toast("Time ran out on that one.");if(s&&n===s.n)take(r)}).catch(function(e){sent=null;var o=q("#aPNote");if(o)o.innerHTML="";qa(".aopt").forEach(function(b){b.disabled=false;b.classList.remove("pick")});C.toast(e.message)});
    }
    document.addEventListener("keydown",function(e){if(!code||!s||s.status!=="playing"||s.phase!=="ask"||!here()||e.metaKey||e.ctrlKey||e.altKey)return;var k="1234".indexOf(e.key);if(k<0)k="abcd".indexOf(String(e.key).toLowerCase());if(k>=0){e.preventDefault();answer(k)}});

    /* ---------- the end ---------- */
    function over(fresh){
      var pl=s.players,mine=me(),won=s.mode==="crew"?s.won:pl[0]&&pl[0].me,tie=s.mode==="race"&&pl.length>1&&pl[0].score===pl[1].score;
      if(fresh){
        clearInterval(tickT);C.refresh();
        root.innerHTML='<div class="apanel apend"><p class="ey">'+MODE[s.mode][0]+' · '+esc(s.class_name)+'</p><h2>'+(s.mode==="crew"?(s.won?"Your crew made it!":"Out of shields on question "+s.n):tie?"It's a tie!":pl[0]?(pl[0].me?"You won!":"@"+esc(pl[0].name)+" wins!"):"Game over")+'</h2>'+
          '<p class="muted">You got '+(mine.right||0)+' right, for '+10*(mine.right||0)+' XP.'+(mine.right<s.n?" The ones you missed are in Mistake Review.":"")+'</p>'+
          '<ol class="appod">'+pl.map(function(p,i){return '<li data-pl="'+esc(p.name)+'" class="'+(p.me?"me ":"")+(s.mode==="race"&&!i?"top":"")+'">'+(s.mode==="race"?'<b>'+(i+1)+'</b>':'')+pic(p,true)+'<strong>@'+esc(p.name)+'</strong><small>'+(p.right||0)+' right</small>'+(s.mode==="race"?'<em>'+p.score.toLocaleString("en-US")+'</em>':'')+'</li>'}).join("")+'</ol>'+
          '<div class="arow" id="aPAct" style="justify-content:center;margin-top:18px"></div><p class="amsg bad" id="aPMsg" role="alert"></p>'+sayRow()+'</div>';
        was.act=null;wire();if(won)FX.burst(q(".apend h2"),44,null,1.5);FX.react(won?"cheer":"think",won?"What a game!":"Go again?",2600);
      }
      var act=(s.next&&!s.host?'<button class="abtn gold" type="button" data-next="1">Join the next game</button>':s.host?'<button class="abtn gold" type="button" id="aPAgain">Play again</button>':'<span class="muted">Waiting to see if @'+esc((pl.filter(function(p){return p.host})[0]||{}).name||"the host")+' wants another.</span>')+'<button class="abtn" type="button" id="aPDone">Back to the Arena</button>';
      if(was.act!==act){was.act=act;q("#aPAct").innerHTML=act;q("#aPDone").onclick=out;var a=q("#aPAgain"),n=q("[data-next]");
        if(a)a.onclick=function(){a.disabled=true;C.rpc("arena_party_create",{p_class:s["class"],p_mode:s.mode,p_pace:s.pace,p_from:code}).then(enter).catch(function(e){a.disabled=false;msg(e.message)})};
        if(n)n.onclick=function(){join(s.next)}}
    }
    return {load:load,paint:paint,join:join,on:function(){return !!code},off:function(){stop();code=null;s=null;home=null;C.busy(false)}};
  };
})();
