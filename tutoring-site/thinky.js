/* Thinky, the AI study buddy (Dec 27, 2026). The chat page. Every message goes to netlify/functions/thinky.js, which checks the parent switch,
   daily limits and safety words in the database before the AI sees anything. Same login as the Arena, the Vault and the portal. */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var root=document.getElementById("thinkyApp"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
  var V=window.ThinkyVoice||{can:function(){return false},ready:function(){return Promise.resolve(false)},say:function(){return false},stop:function(){},talking:function(){return false}};
  var aloud=false;try{aloud=localStorage.getItem("thinkyVoice")==="on"}catch(e){}
  var sb=null,started=false,user=null,me=null,chat=null,cls="",busy=false,ask=null,want=null;
  var RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function fmt(s){ // plain text with **bold** and "- " lists
    var out="",list=false;esc(s).replace(/\*\*([^*\n]+)\*\*/g,"<strong>$1</strong>").split("\n").forEach(function(l){var li=/^\s*[-•]\s+(.*)/.exec(l);
      if(li){if(!list){out+="<ul>";list=true}out+="<li>"+li[1]+"</li>"}else{if(list){out+="</ul>";list=false}if(l.trim())out+="<p>"+l+"</p>"}});return out+(list?"</ul>":"")}
  function rpc(fn,args){return sb.rpc(fn,args||{}).then(function(r){if(r.error)throw new Error(r.error.message||"Something went wrong.");return r.data})}
  function post(fn,body){return sb.auth.getSession().then(function(r){var s=r&&r.data&&r.data.session;
    return fetch("/.netlify/functions/"+fn,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+(s?s.access_token:"")},body:JSON.stringify(body)})}).then(function(r){return r.json()})}
  function lib(){if(window.supabase&&window.supabase.createClient)return Promise.resolve();return new Promise(function(ok,no){var s=document.createElement("script");s.src=LIB;s.async=true;s.onload=ok;s.onerror=function(){no(new Error("lib"))};document.head.appendChild(s)})}
  function on(){return document.body.getAttribute("data-view")==="thinky"}
  function face(m){return '<img class="tyface" src="/thinky/face-'+({happy:"happy",think:"think",cheer:"cheer",nudge:"shy",hello:"wave"}[m]||"happy")+'.jpg" alt="" width="40" height="40">'}
  function clip(k,alt){return RM?'<img class="tyclip" src="/thinky/'+k+'.jpg" alt="'+alt+'">':'<video class="tyclip" src="/thinky/'+k+'.mp4" poster="/thinky/'+k+'.jpg" autoplay muted loop playsinline aria-label="'+alt+'"></video>'}

  function start(){
    if(started){if(sb)boot();return}started=true;root.innerHTML='<p class="muted">Waking Thinky up…</p>';
    lib().then(function(){sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      sb.auth.onAuthStateChange(function(ev,s){var u=s?s.user:null;if((u&&u.id)!==(user&&user.id)){user=u;boot()}});return sb.auth.getSession()})
    .then(function(r){user=r&&r.data&&r.data.session?r.data.session.user:null;return boot()})
    .catch(function(){root.innerHTML='<div class="apanel"><p>Thinky didn\'t load. Check your connection and refresh the page.</p></div>'});
  }
  function boot(){
    if(busy)return;
    return rpc("thinky_me").then(function(m){me=m||{};
      if(!me.open)return card("chill","Opening soon","Thinky opens December 30.","Thinky is an AI study buddy that gives you the next hint instead of the whole answer. It comes with Thinkr+, and free accounts can try 5 messages.",'<a class="abtn gold" href="#plus">See Thinkr+</a>');
      if(!me.user)return card("wave","AI study buddy","Log in to meet Thinky.","Use the same login as the Arena and the student portal. A free account gets 5 messages to try it.",'<a class="abtn gold" href="#arena">Log in or make a free account</a>');
      if(me.off)return offCard();
      if(!me.who)return setup();
      chat=me.chat||null;if(!cls){var c=(me.classes||[]).filter(function(x){return x.name===me["class"]})[0];cls=c?c.id:"";try{cls=cls||localStorage.getItem("thinkyClass")||""}catch(e){}if(!(me.classes||[]).some(function(x){return x.id===cls}))cls=""}
      V.ready().then(function(y){voiceOk=y;var b=$("#tyVoice");if(b)b.hidden=!y;$$(".tysay").forEach(function(x){x.hidden=!y})});
      if(want){var w=me.classes.filter(function(x){return x.name===want})[0];want=null;if(w){cls=w.id;chat=null;me.messages=[]}}
      draw();
    }).catch(function(e){root.innerHTML='<div class="apanel"><p>'+esc(e.message)+'</p></div>'});
  }
  function card(k,ey,h,p,btn){root.innerHTML='<div class="apanel tycard">'+clip(k,"Thinky, a small glowing yellow star")+'<div><p class="ey">'+ey+'</p><h2>'+h+'</h2><p class="muted">'+p+'</p>'+(btn?'<div class="arow" style="margin-top:16px">'+btn+'</div>':'')+'</div></div>'}
  function offCard(){
    card("calm","Thinky is off","Thinky is turned off for this account.",me.off_by==="parent"||me.who!=="adult"?"A parent can turn it back on with the link in their email, or by writing to jointhinkr@gmail.com.":"You turned it off. Turn it back on any time.",
      (me.who==="adult"&&me.off_by==="account"?'<button class="abtn gold" type="button" id="tyOn">Turn Thinky on</button>':'')+'<a class="abtn" href="#find">Find a tutor</a>');
    var b=$("#tyOn");if(b)b.onclick=function(){rpc("thinky_set_off",{p_off:false}).then(boot).catch(function(){})};
  }

  /* ---------- first time: who uses the account ---------- */
  function setup(){
    root.innerHTML='<div class="apanel tycard">'+clip("hello","Thinky waving hello")+'<form id="tySet" class="tkform" novalidate><p class="ey">Before you start</p><h2>Who uses this account?</h2>'+
      '<div class="tyopts" role="radiogroup" aria-label="Who uses this account?">'+[["teen","A student, 13 to 17"],["adult","A student, 18 or older"],["parent","I\'m a parent, and my child uses it"]].map(function(o){return '<label><input type="radio" name="who" value="'+o[0]+'"> '+o[1]+'</label>'}).join("")+'</div>'+
      '<div id="tyPar" hidden><label for="tyParE">A parent\'s email</label><input id="tyParE" type="email" autocomplete="off" inputmode="email" maxlength="160"><p class="muted fine">We\'ll email them what Thinky is and a link to turn it off. We won\'t send them your chats.</p></div>'+
      '<p class="muted fine" id="tyOwn" hidden>We\'ll email you a link to turn Thinky off any time.</p>'+
      '<ul class="muted tyrules"><li>Thinky is an AI, not a person, and it can make mistakes. Check important answers.</li><li>It helps with schoolwork. It won\'t write essays or do graded work.</li><li>Don\'t share private info, like your address, phone number or passwords.</li><li>What you type is sent to Anthropic, the company that makes the AI, without your name. The Thinkr team is told if a message sounds like someone could be in danger. We also read some questions, without names, to make Thinky better.</li></ul>'+
      '<div class="arow"><button class="abtn gold" type="submit">Start chatting</button><span class="amsg bad" id="tyErr" role="alert"></span></div></form></div>';
    $$("[name=who]").forEach(function(r){r.onchange=function(){$("#tyPar").hidden=r.value!=="teen";$("#tyOwn").hidden=r.value!=="parent"}});
    $("#tySet").onsubmit=function(e){e.preventDefault();var w=$("[name=who]:checked"),err=$("#tyErr"),b=$("button[type=submit]");
      if(!w){err.textContent="Pick who uses this account.";return}if(w.value==="teen"&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($("#tyParE").value.trim())){err.textContent="Add your parent's email.";return}
      b.disabled=true;err.textContent="";post("thinky-setup",{who:w.value,parent:$("#tyParE").value.trim()}).then(function(r){b.disabled=false;if(!r.ok){err.textContent=r.error||"That didn't go through. Try again.";return}boot()}).catch(function(){b.disabled=false;err.textContent="That didn't go through. Try again."})};
  }

  /* ---------- Thinkr's guides ---------- */
  var voiceOk=false;
  // Opens a guide the way the Vault does, in a new tab. The free worksheet has its own page, so it never uses up the week's free guide.
  function openGuide(id,b){
    if((me.free||[]).indexOf(id)>=0){window.open("/free-worksheet","_blank","noopener");return}
    var w=window.open("","_blank");function no(m){if(w)w.close();b.insertAdjacentHTML("afterend",' <small class="amsg bad">'+esc(m)+'</small>')}
    rpc("thinkr_vault_take",{p_id:id}).then(function(d){if(!d||!d.ok)throw new Error(d&&d.error==="free_used"?"This one opens with next week's free guide or Thinkr+.":"That guide didn't open.");return sb.storage.from("study-bank").createSignedUrl(d.path,300)})
      .then(function(u){if(u.error||!u.data)throw new Error("That guide didn't open.");if(w){w.opener=null;w.location=u.data.signedUrl}else location.href=u.data.signedUrl}).catch(function(e){no(e.message||"That guide didn't open.")});
  }
  function srcs(L){return (L||[]).length?'<div class="tysrc"><span>From our guides:</span>'+L.map(function(x){return '<button type="button" data-guide="'+esc(x.id)+'">'+esc(x.title)+'</button>'}).join("")+'</div>':""}
  function wireG(r){$$("[data-guide]",r).forEach(function(b){b.onclick=function(){openGuide(b.getAttribute("data-guide"),b)}})}

  /* ---------- study plan ---------- */
  var KIND={read:"Read",cards:"Flashcards",practice:"Practice",arena:"Arena",thinky:"With Thinky",review:"Review"};
  function dday(d){return new Date(d+"T12:00:00")}
  function dname(d){return d===me.today?"Today":dday(d).toLocaleDateString("en-US",{weekday:"long",month:"short",day:"numeric"})}
  function plan(making){
    V.stop();var P=(me.plans||[]).filter(function(p){return p.class_id===cls})[0],other=(me.plans||[]).filter(function(p){return p.class_id!==cls});
    if(!P&&other.length&&!making){cls=other[0].class_id;return plan()}
    if(P&&!making)return showPlan(P,other);
    var min=me.today,W=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    root.innerHTML='<div class="apanel typlan"><button class="alink" type="button" id="tyBackC">Back to the chat</button><form id="tyPlanF" class="tkform" novalidate><p class="ey">Study plan</p><h2>When\'s your test?</h2><p class="muted">Thinky splits up what to study using our guides for your class. It counts as one message.</p>'+
      '<label for="tyPC">Class</label><select id="tyPC"><option value="">Pick your class</option>'+me.classes.map(function(c){return '<option value="'+esc(c.id)+'"'+(c.id===cls?" selected":"")+'>'+esc(c.name)+'</option>'}).join("")+'</select>'+
      '<label for="tyPD">Test date</label><input id="tyPD" type="date" min="'+esc(min)+'" required>'+
      '<fieldset><legend>Days you can study</legend><div class="tydays">'+W.map(function(w,i){return '<label><input type="checkbox" value="'+i+'" checked><span>'+w+'</span></label>'}).join("")+'</div></fieldset>'+
      '<label for="tyPM">Time a day</label><select id="tyPM">'+[15,30,45,60,90].map(function(m){return '<option value="'+m+'"'+(m===30?" selected":"")+'>'+m+' minutes</option>'}).join("")+'</select>'+
      '<label for="tyPN">What feels shaky? <span class="muted">(optional)</span></label><textarea id="tyPN" rows="2" maxlength="400" placeholder="Like: related rates, and anything with graphs"></textarea>'+
      '<div class="arow" style="margin-top:16px"><button class="abtn gold" type="submit">Make my plan</button><span class="amsg bad" id="tyPE" role="alert"></span></div></form></div>';
    $("#tyBackC").onclick=draw;
    $("#tyPlanF").onsubmit=function(e){e.preventDefault();var E=$("#tyPE"),b=$("#tyPlanF button[type=submit]"),c=$("#tyPC").value;E.textContent="";if(busy)return;
      if(!c){E.textContent="Pick your class.";return}if(!$("#tyPD").value){E.textContent="Pick your test date.";return}
      busy=true;b.disabled=true;b.textContent="Thinky is planning…";function back(m){busy=false;b.disabled=false;b.textContent="Make my plan";E.innerHTML=m}
      post("thinky",{"class":c,plan:{test:$("#tyPD").value,days:$$(".tydays input:checked").map(function(x){return +x.value}),minutes:+$("#tyPM").value,note:$("#tyPN").value.trim()}}).then(function(r){
        if(r.ok){busy=false;cls=c;try{localStorage.setItem("thinkyClass",c)}catch(x){}return rpc("thinky_me").then(function(m){me=m;chat=m.chat;plan()})}
        if(r.why==="help"){busy=false;draw();return help()}
        back({date:"Pick a date from today up to 6 months out.",days:"There's no day to study before the test. Pick more days.",limit:"You've used your "+me.limit+" messages for today. They reset at midnight Miami time.",free:'You\'ve used your free messages. <a href="#plus">See Thinkr+</a>',resting:"Thinky is resting until next month."}[r.why]||esc(r.error||"That didn't go through. Try again."));
      }).catch(function(){back("That didn't go through. Check your connection and try again.")})};
  }
  function showPlan(P,other){
    var all=0,n=0,late=[],days=P.days.map(function(d,i){return{date:d.date,tasks:d.tasks.map(function(t,j){var k=i+"."+j,ok=P.done.indexOf(k)>=0;all++;if(ok)n++;var x={t:t,k:k,ok:ok};if(d.date<me.today&&!ok)late.push(x);return x})}});
    var left=Math.round((dday(P.test_date)-dday(me.today))/864e5),now=days.filter(function(d){return d.date===me.today})[0],next=days.filter(function(d){return d.date>me.today}),old=days.filter(function(d){return d.date<me.today});
    function task(x){return '<li class="'+(x.ok?"did":"")+'"><label><input type="checkbox" data-tick="'+x.k+'"'+(x.ok?" checked":"")+'><span><em>'+KIND[x.t.kind]+' · '+x.t.minutes+' min</em>'+esc(x.t.what)+'</span></label><div class="tydo">'+
      (x.t.item?'<button type="button" data-guide="'+esc(x.t.item)+'">Open '+esc(x.t.title)+'</button>':"")+(x.t.kind==="arena"?'<a href="#arena">Open the Arena</a>':'<button type="button" data-with="'+x.k+'">Do it with Thinky</button>')+'</div></li>'}
    function day(d,h){return '<section class="tyday'+(d.date===me.today?" now":"")+'"><h3>'+(h||esc(dname(d.date)))+'</h3><ul>'+d.tasks.map(task).join("")+'</ul></section>'}
    root.innerHTML='<div class="apanel typlan"><button class="alink" type="button" id="tyBackC">Back to the chat</button><div class="typh"><div><p class="ey">Study plan</p><h2>'+esc(P["class"])+'</h2><p class="muted">Test on '+dday(P.test_date).toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"})+(left>1?", "+left+" days away":left===1?", tomorrow":left===0?", today. Good luck!":"")+'</p></div>'+face(all&&n===all?"cheer":"happy")+'</div>'+
      '<div class="tybar" role="progressbar" aria-valuemin="0" aria-valuemax="'+all+'" aria-valuenow="'+n+'" aria-label="Steps done"><i style="width:'+(all?n/all*100:0)+'%"></i></div><p class="muted fine">'+n+' of '+all+' done</p>'+
      (now?day(now,"Today"):next.length?'<p class="muted tyfree">Nothing planned for today.</p>':"")+
      (late.length?'<section class="tyday"><h3>Still open from earlier</h3><ul>'+late.map(task).join("")+'</ul></section>':"")+
      next.map(function(d){return day(d)}).join("")+
      (old.length?'<details class="tyold"><summary>Earlier days</summary>'+old.map(function(d){return day(d)}).join("")+'</details>':"")+
      '<div class="arow" style="margin-top:20px"><button class="abtn" type="button" id="tyPNew">Make a new plan</button><button class="alink" type="button" id="tyPDel">Delete this plan</button>'+(other.length?'<select id="tyPO" aria-label="Your other plans"><option value="">Your other plans</option>'+other.map(function(o){return '<option value="'+esc(o.class_id)+'">'+esc(o["class"])+'</option>'}).join("")+'</select>':"")+'<span class="amsg bad" id="tyPE" role="alert"></span></div></div>';
    $("#tyBackC").onclick=draw;$("#tyPNew").onclick=function(){plan(true)};wireG(root);
    var sure=false;$("#tyPDel").onclick=function(){if(!sure){sure=true;$("#tyPDel").textContent="Yes, delete it";return}rpc("thinky_plan_drop",{p_id:P.id}).then(function(L){me.plans=L;draw()}).catch(function(e){$("#tyPE").textContent=e.message})};
    var o=$("#tyPO");if(o)o.onchange=function(){if(o.value){cls=o.value;plan()}};
    $$("[data-tick]").forEach(function(c){c.onchange=function(){var y=scrollY;rpc("thinky_plan_tick",{p_id:P.id,p_task:c.getAttribute("data-tick"),p_on:c.checked}).then(function(L){me.plans=L;plan();scrollTo(0,y);var b=$('[data-tick="'+c.getAttribute("data-tick")+'"]');if(b)b.focus({preventScroll:true})}).catch(function(e){c.checked=!c.checked;$("#tyPE").textContent=e.message})}});
    $$("[data-with]").forEach(function(b){b.onclick=function(){var q=b.getAttribute("data-with").split("."),t=P.days[q[0]].tasks[q[1]];cls=P.class_id;chat=null;me.messages=[];ask="Let's do this step of my plan: "+t.what+(t.title?" (from "+t.title+")":"");draw()}});
  }

  /* ---------- the chat ---------- */
  function clsName(){var c=(me.classes||[]).filter(function(x){return x.id===cls})[0];return c?c.name:""}
  function draw(){
    V.stop();var arena=/^(SAT prep|AP Calculus BC|AP US History|AP Biology)$/.test(clsName());
    root.innerHTML='<div class="tychat"><div class="tyhead">'+face("happy")+'<div><strong>Thinky</strong><small>AI study buddy, not a person</small></div>'+
      '<select id="tyCls" aria-label="Your class"><option value="">Pick your class</option>'+(me.classes||[]).map(function(c){return '<option value="'+esc(c.id)+'"'+(c.id===cls?' selected':'')+'>'+esc(c.name)+'</option>'}).join("")+'</select>'+
      '<div class="tytools"><button type="button" id="tyPlan">'+((me.plans||[]).length?"My plan":"Study plan")+'</button><button type="button" id="tyVoice" aria-pressed="'+aloud+'"'+(voiceOk?"":" hidden")+'></button></div><span class="muted tyleft" id="tyLeft"></span></div>'+
      '<div class="tymsgs" id="tyMsgs" role="log" aria-live="polite" tabindex="0"></div>'+
      '<div class="tychips" id="tyChips"></div>'+
      '<form class="tyform" id="tyForm"><label class="sr" for="tyIn">Message Thinky</label><textarea id="tyIn" rows="1" maxlength="2000" placeholder="Ask about your class"></textarea><button class="abtn gold" type="submit">Send</button></form>'+
      '<div class="tyfoot"><span>Thinky can make mistakes. Check important answers with your notes or a tutor.</span><button class="alink" type="button" id="tyNew">New chat</button><button class="alink" type="button" id="tySetB">Settings</button></div></div>';
    var msgs=me.messages||[];
    if(!msgs.length)add("assistant","Hi! I'm **Thinky**, an AI study buddy. "+(cls?"What are we working on in "+clsName()+"?":"Pick your class up top and tell me what you're working on."),{mood:"hello"});
    msgs.forEach(function(m){add(m.role,m.body,m)});
    left();chips(arena,!msgs.length);
    $("#tyCls").onchange=function(e){cls=e.target.value;try{localStorage.setItem("thinkyClass",cls)}catch(x){}chat=null;me.messages=[];draw()};
    var t=$("#tyIn");t.oninput=function(){t.style.height="auto";t.style.height=Math.min(160,t.scrollHeight)+"px"};
    t.onkeydown=function(e){if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();send(t.value)}};
    $("#tyForm").onsubmit=function(e){e.preventDefault();send(t.value)};
    $("#tyPlan").onclick=function(){plan()};voiceB();
    $("#tyVoice").onclick=function(){aloud=!aloud;try{localStorage.setItem("thinkyVoice",aloud?"on":"off")}catch(e){}voiceB();if(aloud)V.say("Okay, I'll read my answers out loud.");else V.stop()};
    $("#tyNew").onclick=function(){chat=null;me.messages=[];draw();$("#tyIn").focus()};
    $("#tySetB").onclick=settings;
    if(ask&&cls){var q=ask;ask=null;send(q)}
  }
  var SPK='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/>';
  function voiceB(){var b=$("#tyVoice");if(!b)return;b.setAttribute("aria-pressed",aloud);b.innerHTML=SPK+(aloud?'<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a9 9 0 0 1 0 12"/>':'<path d="M17 9.5l5 5M22 9.5l-5 5"/>')+'</svg>'+(aloud?"Voice on":"Voice off")}
  function speak(d,text){var b=$(".tysay",d),f=$(".tyface",d);V.say(text,{start:function(){if(f)f.classList.add("talk");if(b)b.textContent="Stop"},end:function(){if(f)f.classList.remove("talk");if(b)b.textContent="Listen"}})}
  function left(){var e=$("#tyLeft");if(e)e.textContent=me.left+(me.plus?" of "+me.limit+" left today":" free message"+(me.left===1?"":"s")+" left")}
  function chips(arena,fresh){
    var c=$("#tyChips");if(!c)return;var L=fresh&&cls?["Teach me a topic","Help me with a problem","Quiz me on this class"].concat((me.plans||[]).some(function(p){return p.class_id===cls})?["What should I study today?"]:["Make a study plan"]).concat(arena?["Quiz me on what I missed in the Arena"]:[]):[];
    c.innerHTML=L.map(function(x){return '<button type="button">'+esc(x)+'</button>'}).join("");c.hidden=!L.length;
    $$("button",c).forEach(function(b){b.onclick=function(){if(b.textContent==="Make a study plan")return plan(true);send(b.textContent)}});
  }
  function add(role,body,m){
    m=m||{};var box=$("#tyMsgs"),d=document.createElement("div");d.className="tyrow "+(role==="user"?"me":"th");
    d.innerHTML=role==="user"?'<div class="tym">'+esc(body).replace(/\n/g,"<br>")+'</div>':face(m.mood)+'<div class="tym">'+fmt(body)+srcs(m.sources)+(m.tutor?'<a class="abtn gold tytut" href="#find">Find a tutor who aced it</a>':'')+(m.id?'<div class="tyact"><button type="button" class="areport tysay"'+(voiceOk?"":" hidden")+'>Listen</button><button type="button" class="areport" data-rep="'+m.id+'">Report</button></div>':'')+'</div>';
    box.appendChild(d);var r=$("[data-rep]",d);if(r)r.onclick=function(){report(r,m.id)};wireG(d);var sy=$(".tysay",d);if(sy)sy.onclick=function(){if(sy.textContent==="Stop")V.stop();else speak(d,body)};box.scrollTop=box.scrollHeight;return d;
  }
  function report(b,id){
    var f=document.createElement("form");f.className="tyrep";f.innerHTML='<label>What\'s wrong with this answer?<input maxlength="200" placeholder="Like: the math is wrong"></label><button class="abtn" type="submit">Send</button>';
    b.replaceWith(f);f.querySelector("input").focus();
    f.onsubmit=function(e){e.preventDefault();rpc("thinky_report",{p_id:id,p_note:f.querySelector("input").value}).then(function(){f.outerHTML='<small class="muted">Thanks. The Thinkr team will look at it.</small>'}).catch(function(er){f.insertAdjacentHTML("beforeend",'<small class="amsg bad">'+esc(er.message)+'</small>')})};
  }
  function note(html){var d=document.createElement("div");d.className="tynote";d.innerHTML=html;$("#tyMsgs").appendChild(d);$("#tyMsgs").scrollTop=1e9;return d}
  function send(text){
    text=String(text||"").trim();if(!text||busy)return;V.stop();var t=$("#tyIn");
    // the class can wait if someone needs help, so the server sees every message
    busy=true;$$(".tynote").forEach(function(n){n.remove()});var mine=add("user",text);t.value="";t.style.height="auto";chips(false,false);
    var wait=document.createElement("div");wait.className="tyrow th";wait.innerHTML=face("think")+'<div class="tym tydots" aria-label="Thinky is thinking"><i></i><i></i><i></i></div>';$("#tyMsgs").appendChild(wait);$("#tyMsgs").scrollTop=1e9;
    function back(msg){wait.remove();mine.remove();t.value=text;note(msg)}
    post("thinky",{chat:chat,"class":cls,text:text}).then(function(r){busy=false;
      if(r.ok){wait.remove();chat=r.chat;me.left=Math.max(0,me.left-1);left();var d=add("assistant",r.reply,r);if(r.solved)note("That one's off your Mistake Review list.");if(!RM&&r.mood==="cheer")d.classList.add("yay");if(aloud&&on())speak(d,r.reply);t.focus();return}
      if(r.why==="help"){wait.remove();return help()}
      if(r.why==="class")return back("Pick your class at the top first, so Thinky stays on it.");
      if(r.why==="setup"||r.why==="off"||r.why==="login"||r.why==="closed")return boot();
      if(r.why==="limit"){back("You've used your "+me.limit+" messages for today. They reset at midnight Miami time.");me.left=0;return left()}
      if(r.why==="free"){back('You\'ve used your '+me.limit+' free messages. Thinkr+ members get 40 a day. <a href="#plus">See Thinkr+</a>');me.left=0;return left()}
      if(r.why==="resting")return back('Thinky is resting until next month. The Vault and the Arena are still open, and you can always <a href="#find">find a tutor</a>.');
      if(r.why==="long")return back("That's a lot of text. Send up to 2,000 characters at a time.");
      if(r.why==="wait")return back("Thinky is still working on your last message. Give it a few seconds.");
      back(esc(r.error||"That didn't go through. Try again."));
    }).catch(function(){busy=false;back("That didn't go through. Check your connection and try again.")});
  }
  // The help screen never starts talking by itself, because someone nearby could hear it.
  function help(){
    V.stop();
    $$("#tyForm,#tyChips").forEach(function(x){x.hidden=true});
    var d=note('<div class="tkhelp" role="alert"><h3 tabindex="-1">It sounds like you\'re dealing with something really hard.</h3><p>Thinky is an AI, and you deserve a real person right now. You can reach one any time of day.</p><ul>'+
      '<li><strong>In the US, call or text <a href="tel:988">988</a></strong>, the Suicide and Crisis Lifeline. Press 2 for Spanish.</li><li><strong>If you or someone else is in danger right now, call <a href="tel:911">911</a></strong> or your local emergency number.</li>'+
      '<li><strong>If someone is hurting you</strong>, call or text the Childhelp hotline at <a href="tel:18004224453">1-800-422-4453</a>.</li><li><strong>If you can, tell an adult you trust</strong>, like a parent, relative or school counselor.</li></ul>'+
      '<p class="muted">The Thinkr team has been told and may reach out to check on you. We\'re not an emergency service, so please use the numbers above if you need help now.</p><div class="arow"><button class="abtn" type="button" id="tyBack">Go back to studying</button><button class="alink" type="button" id="tyHear"'+(voiceOk?"":" hidden")+'>Read this out loud</button></div></div>');
    $("#tyHear").onclick=function(){if(V.talking())return V.stop();V.say("Thinky is an AI, and you deserve a real person right now. In the US, call or text 9 8 8, any time of day. If you or someone else is in danger right now, call 9 1 1. If someone is hurting you, call or text Childhelp at 1, 800, 4 2 2, 4 4 5 3. If you can, tell an adult you trust.",{rate:.95})};
    $("h3",d).focus();$("#tyBack").onclick=function(){chat=null;me.messages=[];draw()};
  }

  /* ---------- settings ---------- */
  function settings(){
    V.stop();
    var p=me.who!=="adult";
    root.innerHTML='<div class="apanel"><p class="ey">Thinky settings</p><h2>Your chats</h2><p class="muted">Chats are deleted after 30 days. You can delete them all now, with your study plans.</p><div class="arow" style="margin:10px 0 24px"><button class="abtn" type="button" id="tyDel">Delete my chats</button><span id="tyDelM" class="amsg ok"></span></div>'+
      '<h2>Turn Thinky off</h2><p class="muted">'+(p?"Parents can turn Thinky off here or with the link we emailed to "+esc(me.parent_email||"a parent")+". Turning it back on takes the link in that email.":"You can turn it back on any time.")+'</p>'+
      '<div class="arow" style="margin:10px 0 24px"><button class="abtn" type="button" id="tyOff">Turn Thinky off</button><span id="tyOffM" class="amsg bad"></span></div><button class="abtn gold" type="button" id="tyDone">Back to Thinky</button></div>';
    $("#tyDone").onclick=draw;
    $("#tyDel").onclick=function(){rpc("thinky_clear").then(function(){chat=null;me.messages=[];me.plans=[];$("#tyDelM").textContent="Deleted."}).catch(function(e){$("#tyDelM").textContent=e.message})};
    var sure=false;$("#tyOff").onclick=function(){if(!sure&&p){sure=true;$("#tyOff").textContent="Yes, turn it off";$("#tyOffM").textContent="Only the emailed link can turn it back on.";return}
      rpc("thinky_set_off",{p_off:true}).then(function(m){me=m;offCard()}).catch(function(e){$("#tyOffM").textContent=e.message})};
  }

  // Other pages can hand Thinky a question, like Mistake Review in the Arena.
  window.askThinky=function(q,className){ask=q||null;want=className||null;location.hash="thinky"};
  function check(){if(on())start();else V.stop()}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  check();
})();
