/* Thinkr Arena players (Dec 24, 2026): levels, scores, leaderboards, how you compare, profiles, the avatar maker and score pictures to share.
   Numbers come from the database (arena_me, arena_result, arena_board, thinkr_profile). This file only shows them.
   Profiles show a username, never a name, school or email. Pictures come from avatars.js. */
window.ArenaPlayers=function(C){
  var A=window.ThinkrAvatar,FX=C.FX,esc=C.esc,me=null,seen=null,base=null,got=null,board="daily",range="today",owed=null,seq=0;
  var GAME={terminal:"Terminal",links:"Think Links",practice:"Thinkrillion",ranked:"Thinkrillion Ranked"},FIRST={kind:"pic",pic:"thinky"};
  function n(x){return Number(x||0).toLocaleString()}
  function s(x,w){return n(x)+" "+w+(Number(x)===1?"":"s")}
  function q(sel,r){return (r||document).querySelector(sel)}
  function qa(sel,r){return Array.prototype.slice.call((r||document).querySelectorAll(sel))}
  function pic(a,c){return '<span class="apic'+(c?" "+c:"")+'">'+(a?A.svg(a):"")+'</span>'}
  function hm(x){x=Math.floor((x||0)/60);return x<60?x+" min":Math.floor(x/60)+"h"+(x%60?" "+x%60+"m":"")}
  function lname(l){return A.levels[Math.max(1,l||1)-1]}
  function left(m){return m.next?n(m.next-m.xp)+" XP to "+lname(m.level+1):"Top level reached"}
  function bar(m){var p=m.next?Math.round(100*(m.xp-m.at)/(m.next-m.at)):100;return '<span class="axpb" role="img" aria-label="'+p+' percent of the way to the next level"><i style="width:'+Math.max(3,p)+'%"></i></span>'}

  /* ---------- the row with your picture and level ---------- */
  function paint(){
    var e=q("#aMe");if(!e||!me)return;
    e.innerHTML='<button type="button" class="amebtn" id="aMine">'+pic(me.card.avatar||FIRST)+'<span><strong>@'+esc(C.stats().username)+'</strong><small>'+A.mark(me.level)+'Level '+me.level+' · '+lname(me.level)+'</small></span></button>'+
      '<div class="axp">'+bar(me)+'<small>'+left(me)+(me.today_xp>=me.day_max?' · today\'s '+me.day_max+' XP is in':me.today_xp?' · '+n(me.today_xp)+' XP today':'')+'</small></div>';
    q("#aMine",e).onclick=function(){open(C.stats().username)};
  }
  function load(){
    var c=C.cls();
    return C.rpc("arena_me",{p_class:c}).then(function(m){
      if(!m||c!==C.cls())return;if(base===null)base=m.xp;var up=m.xp-base,was=seen;me=m;paint();scores();
      var x=q("#aGot");if(x&&up>0){x.textContent="+"+n(up)+" XP"+(m.today_xp>=m.day_max?". That's all "+m.day_max+" for today.":" · "+left(m));x.hidden=false}
      if(got){var add=m.badges.filter(function(b){return got.indexOf(b)<0&&A.badges[b]});if(add.length)setTimeout(function(){C.toast("New badge: "+add.map(function(b){return A.badges[b][0]}).join(", "));FX.react("cheer","New badge!",2600)},900)}
      got=m.badges;if(seen===null)seen=m.level;if(m.level>was&&was!==null){owed=[was,m.level];pay()}
    }).catch(function(){});
  }
  // The level-up scene waits for the game to be over, so it never covers a question.
  function pay(){if(!owed||C.playing())return;var o=owed;owed=null;seen=o[1];setTimeout(function(){
    var ask=PARTS?null:C.rpc("thinkr_profile",{p_username:C.stats().username}).then(function(p){if(p&&p.parts)PARTS=p.parts}).catch(function(){});
    FX.levelUp({level:o[1],name:lname(o[1]),color:A.colors[o[1]-1],mark:A.mark(o[1])}).then(function(){return ask}).then(function(){var u=opens(o[1]);C.toast("Level "+o[1]+": "+lname(o[1])+(u.length?". "+s(u.length,"new avatar piece")+" unlocked.":""));FX.burst(q("#aMine"),24)})},1500)}
  function settle(){base=me?me.xp:null}

  /* ---------- after a game ---------- */
  function own(r){
    var dive=r.game==="practice"||r.game==="ranked",u=function(v){return dive?s(v,"right answer"):n(v)+" points"},v=r.value,g=dive?"dive":GAME[r.game];
    if(!r.plays)return["First "+g+" done.","Now you have a score to beat: "+u(v)+"."];
    if(v>r.best)return["Your best "+g+" yet.","You went from "+u(r.best)+" to "+u(v)+"."];
    if(v===r.best)return["You matched your best.","That's "+u(v)+" again. One more and it's a record."];
    if(v>Number(r.avg))return["Better than your usual.","You average "+u(Number(r.avg))+" and got "+u(v)+"."];
    return["Your best is "+u(r.best)+".",dive?"Missed questions are in Mistake Review. Clear a few, then dive again.":"A new one opens tomorrow."];
  }
  function result(game,fresh,share){
    var e=q("#aRes"),my=++seq;if(!e)return;var c=C.cls();
    C.rpc("arena_result",{p_class:c,p_game:game}).then(function(r){
      e=q("#aRes");if(!r||!e||my!==seq)return;var t,sub;
      if(r.pct!=null){t=r.pct>=100?(r.scope==="today"?"You did better than everyone who has played today.":"You did better than every other player."):'You did better than <b id="aPc">'+r.pct+'%</b> of players.';
        sub=(r.scope==="today"?"Everyone who finished ":"Everyone's latest ")+GAME[r.game]+(r.scope==="today"?" in "+esc(C.cur().name)+" today.":" in "+esc(C.cur().name)+".");
        e.innerHTML='<canvas class="aclimb" id="aClimb" role="img" aria-label="'+r.pct+' of 100 stars lit"></canvas><strong>'+t+'</strong><small>'+sub+'</small>';FX.climb(q("#aClimb",e),r.pct,fresh,q("#aPc",e));
      }else{var o=own(r);e.innerHTML='<strong>'+o[0]+'</strong><small>'+o[1]+'</small>'}
      e.insertAdjacentHTML("beforeend",'<span class="agot" id="aGot" hidden></span>');e.hidden=false;
      if(share)share.pct=r.pct,share.scope=r.scope;
    }).catch(function(){});
  }

  /* ---------- your scores and the leaderboards ---------- */
  function scores(){
    var e=q("#aScores");if(!e||!me)return;var c=C.cur(),S=me.scores||{},rows=[["terminal",c.terminal],["links",c.links],["ranked",c.ladder],["practice",c.ladder&&S.practice]].filter(function(x){return x[1]});
    e.innerHTML='<p class="ey">Your scores · '+esc(c.name||"")+'</p><table class="ascore"><thead><tr><th></th><th>Today</th><th>High score</th></tr></thead><tbody>'+rows.map(function(x){var v=S[x[0]]||{},hit=v.today!=null&&v.today===v.best&&v.best>0;return '<tr><th>'+(x[0]==="practice"?"Thinkrillion Practice":GAME[x[0]])+'</th><td>'+(v.today==null?"–":n(v.today))+'</td><td'+(hit?' class="hit"':'')+'>'+(v.best==null?"–":n(v.best)+(hit?" ★":""))+'</td></tr>'}).join("")+
      '</tbody></table><div class="astk"><span><b>'+me.streak+'</b> day streak</span><span><b>'+me.best_streak+'</b> best streak</span></div>';
  }
  function boards(){
    var b=q("#aBoard");if(!b||C.hall)return;
    b.innerHTML='<div class="abcols"><section id="aScores" aria-label="Your scores"></section><section aria-label="Leaderboard"><p class="ey">Leaderboard · '+esc(C.cur().name||"")+'</p>'+
      '<div class="aseg" role="group" aria-label="Which game">'+[["daily","Daily Spark"],["thinkrillion","Thinkrillion"]].map(function(x){return '<button type="button" data-b="'+x[0]+'" aria-pressed="'+(board===x[0])+'">'+x[1]+'</button>'}).join("")+'</div> '+
      '<div class="aseg" role="group" aria-label="How far back">'+[["today","Today"],["week","This week"],["all","All time"]].map(function(x){return '<button type="button" data-r="'+x[0]+'" aria-pressed="'+(range===x[0])+'">'+x[1]+'</button>'}).join("")+'</div>'+
      '<ol class="alb" id="aLb"><li class="muted">Loading…</li></ol><p class="muted anext" id="aNextUp"></p><p class="muted" style="font-size:.85rem;margin:8px 0 0">'+(board==="daily"?"Terminal and Think Links points added together.":"Your best Ranked dive. Practice doesn't count.")+(range==="today"?" Starts over at midnight Miami time.":range==="week"?" Starts over every Monday.":"")+'</p></section></div>';
    scores();
    qa("[data-b]",b).forEach(function(x){x.onclick=function(){board=x.dataset.b;boards()}});qa("[data-r]",b).forEach(function(x){x.onclick=function(){range=x.dataset.r;boards()}});
    var key=C.cls()+board+range;
    C.rpc("arena_board",{p_class:C.cls(),p_board:board,p_range:range}).then(function(d){
      if(key!==C.cls()+board+range)return;var rows=(d&&d.rows)||[],m=d&&d.me,ol=q("#aLb"),nx=q("#aNextUp");if(!ol)return;
      ol.innerHTML=rows.length?rows.map(row).join(""):'<li class="muted">No scores yet. Be the first!</li>';
      if(m&&!rows.some(function(r){return r.me}))ol.insertAdjacentHTML("beforeend",'<li class="agap" aria-hidden="true">···</li>'+row(Object.assign({me:true},m)));
      if(nx)nx.textContent=!m?"":m.rank===1?"You're in first place.":m.ahead?n(m.ahead-m.score)+" more points and you catch the next player.":"";
      qa("[data-u]",ol).forEach(function(x){x.onclick=function(){open(x.dataset.u)}});
    }).catch(function(){var ol=q("#aLb");if(ol)ol.innerHTML='<li class="muted">The leaderboard didn\'t load. Try again in a minute.</li>'});
  }
  function row(r){
    var who=r.open?pic(r.avatar)+'<span class="aun">@'+esc(r.username)+'</span><span class="alv" title="Level '+r.level+': '+lname(r.level)+'">'+A.mark(r.level)+'<span class="sr">Level '+r.level+'</span></span>'+(r.streak>1?'<span class="asf" title="'+r.streak+' days in a row">🔥'+r.streak+'</span>':''):'<span class="apic off"></span><span class="aun">@'+esc(r.username)+'</span>';
    return '<li class="'+(r.me?"me":"")+(r.rank<=3?" top":"")+'"><b>'+r.rank+'</b>'+(r.open?'<button type="button" class="aplay" data-u="'+esc(r.username)+'">'+who+'</button>':'<span class="aplay">'+who+'</span>')+'<em>'+n(r.score)+'</em></li>';
  }

  /* ---------- the window for profiles, avatars and pictures to share ---------- */
  var dlg=null,back=null;
  function win(html,label){
    if(!dlg){dlg=document.createElement("dialog");dlg.className="aapp awin";dlg.addEventListener("click",function(e){if(e.target===dlg)shut()});dlg.addEventListener("cancel",function(){back=null});document.body.appendChild(dlg)}
    if(!dlg.open){back=document.activeElement;if(dlg.showModal)dlg.showModal();else dlg.setAttribute("open","")}
    dlg.setAttribute("aria-label",label);dlg.innerHTML='<button type="button" class="awx" aria-label="Close">✕</button><div class="awb">'+html+'</div>';q(".awx",dlg).onclick=shut;dlg.scrollTop=0;return q(".awb",dlg);
  }
  function shut(){if(!dlg)return;if(dlg.close)dlg.close();else dlg.removeAttribute("open");dlg.innerHTML="";if(back&&back.isConnected)back.focus();back=null}
  function need(p,part,id){var v=p.parts[part]&&p.parts[part][id];return v==null?"soon":typeof v==="number"?(v<=p.level?null:"Level "+v):(p.badges.indexOf(v)>-1?null:A.badges[v]?A.badges[v][0]:"Badge")}
  var PARTS=null;
  function opens(l){var o=[];if(PARTS)Object.keys(PARTS).forEach(function(k){Object.keys(PARTS[k]).forEach(function(i){if(PARTS[k][i]===l)o.push([k,i])})});return o}
  function piece(k,i){return k==="pic"?A.pics[i][0]:k==="hairc"?"hair color":A.parts[k][1]?A.parts[k][1][i].toLowerCase()+(k==="bg"?" background":""):A.parts[k][0]}

  function open(name){
    win('<p class="muted">Loading…</p>',"Player profile");
    C.rpc("thinkr_profile",{p_username:name}).then(function(p){
      if(!p){win('<p>That player isn\'t here anymore.</p>',"Player profile");return}
      if(p.parts)PARTS=p.parts;
      if(p.hidden&&!p.me){friend(win('<div class="aprof"><span class="apic off big"></span><h2>@'+esc(p.username)+'</h2><p class="muted">This player keeps their profile hidden.</p><div id="aFr"></div></div>',"@"+p.username),p);return}
      profile(p);
    }).catch(function(e){win('<p>'+esc(e.message||"That didn't load. Try again.")+'</p>',"Player profile")});
  }
  function profile(p){
    var keys=Object.keys(A.badges),b=win('<div class="aprof">'+pic(p.avatar,"big")+'<h2>@'+esc(p.username)+'</h2><p class="aplv">'+A.mark(p.level)+'Level '+p.level+' · '+lname(p.level)+'</p>'+
      (p.me?'<div class="axp">'+bar(p)+'<small>'+n(p.xp)+' XP · '+left(p)+'</small></div>':'')+
      '<div class="atiles"><div><b>🔥 '+p.streak+'</b><span>day streak</span></div><div><b>'+p.best_streak+'</b><span>best streak</span></div><div><b>'+p.badges.length+'</b><span>of '+keys.length+' badges</span></div>'+(p.study_week!=null?'<div><b>'+hm(p.study_week)+'</b><span>studied this week</span></div>':'')+'</div>'+
      (p.me?'<div class="arow" style="justify-content:center"><button class="abtn gold" type="button" id="aPic">Change my picture</button></div>':'<div id="aFr"></div>')+'</div>'+
      '<h3>Best scores</h3>'+(p.bests.length?'<table class="ascore"><thead><tr><th></th><th>Daily Spark</th><th>Ranked dive</th></tr></thead><tbody>'+p.bests.map(function(x){return '<tr><th>'+esc(x["class"])+'</th><td>'+(x.daily?n(x.daily):"–")+'</td><td>'+(x.dive?n(x.dive):"–")+'</td></tr>'}).join("")+'</tbody></table>':'<p class="muted">'+(p.me?"Finish a game and your best scores show up here.":"No scores yet.")+'</p>')+
      '<h3>Badges</h3><ul class="abadges">'+keys.filter(function(k){return p.me||p.badges.indexOf(k)>-1}).map(function(k){var on=p.badges.indexOf(k)>-1;return '<li class="'+(on?"on":"")+'"><i>'+A.badge(k)+'</i><strong>'+A.badges[k][0]+'</strong><span>'+A.badges[k][1]+(on?"":'<span class="sr"> (not earned yet)</span>')+'</span></li>'}).join("")+'</ul>'+(!p.me&&!p.badges.length?'<p class="muted">No badges yet.</p>':'')+
      (p.me?'<h3>Levels</h3><p class="muted" style="margin:0 0 10px">You earn XP by finishing games and getting questions right, up to 500 a day. A level is yours for good, even if your streak ends.</p><ol class="alevels">'+A.levels.map(function(x,k){var l=k+1,o=opens(l).filter(function(z){return l>1}).map(function(z){return piece(z[0],z[1])}).filter(function(z,i,a){return a.indexOf(z)===i});return '<li class="'+(l<=p.level?"on":"")+(l===p.level?" now":"")+'">'+A.mark(l)+'<div><strong>'+x+'</strong><span>'+(o.length?"Unlocks "+esc(o.join(", ")):l===1?"Where everyone starts":"")+'</span></div><em>'+n(XPS[k])+' XP</em></li>'}).join("")+'</ol>'+
        '<label class="ahide"><input type="checkbox" id="aHide"'+(p.hidden?" checked":"")+'><span><strong>Hide my profile</strong><small>Other players will only see your username and your leaderboard scores.</small></span></label><p class="amsg" id="aHideM" role="status"></p>':''),"@"+p.username);
    if(!p.me){friend(b,p);return}
    q("#aPic",b).onclick=function(){maker(p)};
    q("#aHide",b).onchange=function(){var t=this,m=q("#aHideM",b);t.disabled=true;C.rpc("thinkr_profile_save",{p_avatar:null,p_hidden:t.checked}).then(function(){t.disabled=false;p.hidden=t.checked;m.className="amsg ok";m.textContent=t.checked?"Hidden. Other players can't open it.":"Other players can see your profile again.";boards()}).catch(function(e){t.disabled=false;t.checked=!t.checked;m.className="amsg bad";m.textContent=e.message})};
  }
  // Friends (Study Hall): ask, answer, remove or block. Friends can see when you're studying and send kudos or a nudge, never a message.
  function friend(b,p){
    var e=q("#aFr",b);if(!e||!p.friends_on)return;var s=p.friend;
    e.innerHTML='<div class="arow" style="justify-content:center;margin-top:14px">'+(s==="friends"?'<span class="afr">✓ Friends</span><button class="abtn" type="button" data-f="remove">Remove friend</button>':s==="sent"?'<span class="afr">Friend request sent</span><button class="abtn" type="button" data-f="remove">Take it back</button>':s==="asked"?'<button class="abtn gold" type="button" data-f="add">Accept friend request</button><button class="abtn" type="button" data-f="remove">No thanks</button>':s==="blocked"?'<span class="afr">Blocked</span><button class="abtn" type="button" data-f="unblock">Unblock</button>':p.hidden?'':'<button class="abtn gold" type="button" data-f="add">Add friend</button>')+(s==="blocked"?'':'<button class="alink" type="button" data-f="block">Block</button>')+'</div><p class="amsg" id="aFrM" role="status"></p>';
    qa("[data-f]",e).forEach(function(x){x.onclick=function(){var d=x.dataset.f;if(d==="block"&&!x.dataset.sure){x.dataset.sure=1;x.textContent="Block them? They won't be told.";return}
      x.disabled=true;C.rpc("thinkr_friend",{p_username:p.username,p_do:d}).then(function(r){p.friend=r;friend(b,p);if(C.friends)C.friends()}).catch(function(y){x.disabled=false;var m=q("#aFrM",e);m.className="amsg bad";m.textContent=y.message})}});
  }
  var XPS=[0,150,500,1200,2500,5000,9000,15000,25000,40000];

  /* ---------- pick a picture or build one ---------- */
  function maker(p){
    var made=Object.assign({},A.start,p.avatar&&p.avatar.kind==="me"?p.avatar:{}),pick=p.avatar&&p.avatar.kind==="pic"?p.avatar.pic:"thinky",mode=p.avatar&&p.avatar.kind==="me"?"me":"pic",part="hair";
    var ORDER=["face","skin","hair","hairc","eyes","mouth","glass","extra","top","topc","bg"],COLOR={skin:["Skin tone 1","Skin tone 2","Skin tone 3","Skin tone 4","Skin tone 5","Skin tone 6","Skin tone 7","Skin tone 8","Skin tone 9","Skin tone 10"],hairc:["Black","Dark brown","Brown","Auburn","Ginger","Blonde","Gray","Blue","Pink","Purple"],topc:["Blue","Gold","Teal","Coral","Purple","Cream","Charcoal","Sky"]};
    var b=win('<button type="button" class="alink" id="aBk">← My profile</button><h2 style="margin-top:12px">Your picture</h2><p class="muted" style="margin:6px 0 14px">Other players see this next to your username. Some pieces unlock as you play.</p>'+
      '<div class="amk"><div class="amkv"><span class="apic huge" id="aNow"></span><button class="abtn" type="button" id="aRnd">Surprise me</button></div><div class="amkp"><div class="aseg" role="group" aria-label="Kind of picture"><button type="button" data-mk="pic">Thinkr pictures</button><button type="button" data-mk="me">Make my own</button></div><div id="aMk"></div></div></div>'+
      '<div class="amks"><button class="abtn gold" type="button" id="aSave">Use this picture</button><p class="amsg" id="aSaveM" role="status"></p></div>',"Your picture");
    function val(){return mode==="pic"?{kind:"pic",pic:pick}:made}
    function lock(k,i){return need(p,k,i)}
    function show(){q("#aNow",b).innerHTML=A.svg(val(),"Your picture");var bad=mode==="pic"?lock("pic",pick):null;q("#aSave",b).disabled=!!bad}
    function opt(k,i,label,inner,on){var L=lock(k,i);return '<button type="button" class="aop'+(on?" on":"")+(L?" lock":"")+'" data-i="'+i+'" aria-pressed="'+on+'" aria-label="'+esc(label)+(L?", unlocks with "+L:"")+'">'+inner+(L?'<span class="alk">'+esc(L)+'</span>':'')+'</button>'}
    function draw(){
      qa("[data-mk]",b).forEach(function(x){x.setAttribute("aria-pressed",x.dataset.mk===mode)});var e=q("#aMk",b);
      if(mode==="pic")e.innerHTML='<div class="aops pics">'+Object.keys(A.pics).map(function(i){return opt("pic",i,A.pics[i][0],pic({kind:"pic",pic:i}),i===pick)}).join("")+'</div>';
      else e.innerHTML='<div class="aptabs" role="group" aria-label="Part to change">'+ORDER.map(function(k){return '<button type="button" data-p="'+k+'" aria-pressed="'+(k===part)+'">'+A.parts[k][0]+'</button>'}).join("")+'</div><div class="aops'+(COLOR[part]?" cols":"")+'">'+
        (COLOR[part]?COLOR[part].map(function(c,i){return opt(part,String(i),c,'<span class="asw" style="background:'+A.swatch[part][i]+'"></span>',made[part]===String(i))}):Object.keys(A.parts[part][1]).map(function(i){var t=Object.assign({},made);t[part]=i;return opt(part,i,A.parts[part][1][i],pic(t),made[part]===i)})).join("")+'</div>'+
        (part==="hairc"&&made.hair==="hijab"?'<p class="muted" style="font-size:.88rem;margin:8px 0 0">The hijab follows your outfit color.</p>':'');
      qa("[data-p]",e).forEach(function(x){x.onclick=function(){part=x.dataset.p;draw();var y=q('[data-p="'+part+'"]',b);if(y)y.focus()}});
      qa(".aop",e).forEach(function(x){x.onclick=function(){var k=mode==="pic"?"pic":part,i=x.dataset.i,L=lock(k,i);if(L){var m=q("#aSaveM",b);m.className="amsg";m.textContent=/^Level/.test(L)?"Reach "+L+" ("+lname(+L.slice(6))+") to unlock this.":"Earn the "+L+" badge to unlock this.";return}
        q("#aSaveM",b).textContent="";if(mode==="pic")pick=i;else made[part]=i;show();draw();var y=q('.aop[data-i="'+i+'"]',b);if(y)y.focus()}});
    }
    qa("[data-mk]",b).forEach(function(x){x.onclick=function(){mode=x.dataset.mk;show();draw()}});
    q("#aRnd",b).onclick=function(){var one=function(k){var o=Object.keys(p.parts[k]).filter(function(i){return !lock(k,i)});return o[Math.floor(Math.random()*o.length)]};if(mode==="pic")pick=one("pic");else ORDER.forEach(function(k){made[k]=one(k)});show();draw()};
    q("#aBk",b).onclick=function(){profile(p)};
    q("#aSave",b).onclick=function(){var t=this,m=q("#aSaveM",b);t.disabled=true;C.rpc("thinkr_profile_save",{p_avatar:val(),p_hidden:null}).then(function(r){p.avatar=r.avatar;if(me)me.card.avatar=r.avatar;paint();boards();profile(p);C.toast("Looking good!")}).catch(function(e){t.disabled=false;m.className="amsg bad";m.textContent=e.message})};
    show();draw();
  }

  /* ---------- a picture of your score to share: the game, the class and the score. No username, no avatar, no school. ---------- */
  function card(d){
    var W=1080,H=1350,c=document.createElement("canvas");c.width=W;c.height=H;var x=c.getContext("2d"),g=x.createLinearGradient(0,0,0,H),i,HF="'Bricolage Grotesque', Figtree, sans-serif",BF="Figtree, sans-serif";g.addColorStop(0,"#0D1230");g.addColorStop(.6,"#23124A");g.addColorStop(1,"#3A1F2C");x.fillStyle=g;x.fillRect(0,0,W,H);
    var r=7;for(i=0;i<110;i++){r=r*16807%2147483647;var a=r%1080;r=r*16807%2147483647;x.globalAlpha=.25+(r%60)/100;x.fillStyle=i%5?"#CFD6FF":"#F5D98B";x.beginPath();x.arc(a,r%1350,1+(r%5)/1.6,0,7);x.fill()}x.globalAlpha=1;
    function text(t,y,size,col,w,f){x.fillStyle=col;x.textAlign="center";do{x.font=(w||800)+" "+size+"px "+(f||HF);size-=4}while(x.measureText(t).width>W-140&&size>24);x.fillText(t,W/2,y)}
    text("THINKR ARENA",110,34,"#E9C46A",800,BF);text(d.game,196,66,"#FFF8E1");text(d["class"],252,36,"#CFC8E8",600,BF);
    var y=330;
    if(d.grid){var cols=d.grid[0].length,gap=12,sz=Math.min(96,Math.floor(640/cols),Math.floor(500/d.grid.length)-gap);d.grid.forEach(function(l){l.forEach(function(k,j){x.fillStyle=k;x.beginPath();var px=W/2-(cols*(sz+gap)-gap)/2+j*(sz+gap);if(x.roundRect)x.roundRect(px,y,sz,sz,18);else x.rect(px,y,sz,sz);x.fill()});y+=sz+gap});y+=110}
    else y+=150;
    var gold=x.createLinearGradient(200,0,880,0);gold.addColorStop(0,"#C89B3C");gold.addColorStop(.5,"#FFF1C2");gold.addColorStop(1,"#C89B3C");text(d.big,y,d.grid?92:120,gold);y+=62;if(d.sub){text(d.sub,y,38,"#FFF8E1",600,BF);y+=30}
    if(d.pct!=null){y+=62;text(d.pct>=100?"Better than everyone else"+(d.scope==="today"?" today":""):"Better than "+d.pct+"% of players"+(d.scope==="today"?" today":""),y,52,"#6FE0CC");y+=20}
    if(d.streak>1){y+=64;text(d.streak+" days in a row",y,40,"#F5D98B",700,BF)}
    if(FX.thinky)FX.thinky(x,W/2,Math.max(y+150,1070),y>950?170:230,{mood:"cheer",armL:2.1,armR:-2.1,t:1});
    text("thinkr.social",H-52,38,"#FFF8E1",700,BF);return c;
  }
  function shareCard(d){
    d["class"]=C.cur().name;d.streak=me?me.streak:0;var c=card(d),url="";try{url=c.toDataURL("image/png")}catch(e){}
    var b=win('<h2>Share your score</h2><p class="muted" style="margin:6px 0 14px">The picture shows the game, the class and your score. Your username isn\'t on it.</p><img class="ashot" alt="'+esc(d.game+", "+d["class"]+", "+d.big)+'" src="'+url+'"><div class="arow" style="justify-content:center;margin-top:16px"><button class="abtn gold" type="button" id="aSend" hidden>Share</button><a class="abtn" id="aGet" download="thinkr-arena.png" href="'+url+'">Save picture</a>'+(d.text?'<button class="abtn" type="button" id="aTxt">Copy as text</button>':'')+'</div>',"Share your score");
    if(d.text)q("#aTxt",b).onclick=function(){C.copy(d.text)};
    if(c.toBlob&&navigator.canShare&&window.File)c.toBlob(function(o){if(!o)return;var f=new File([o],"thinkr-arena.png",{type:"image/png"}),y=q("#aSend",b);if(y&&navigator.canShare({files:[f]})){y.hidden=false;q("#aGet",b).classList.remove("gold");y.onclick=function(){navigator.share({files:[f]}).catch(function(){})}}});
  }
  return{row:'<div class="ame" id="aMe"></div>',paint:paint,load:load,result:result,boards:boards,open:open,share:shareCard,pay:pay,settle:settle,reset:function(){me=null;seen=null;base=null;got=null;owed=null}};
};
