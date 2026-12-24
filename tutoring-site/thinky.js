/* Thinky, the AI study buddy (Dec 27, 2026). The chat page. Every message goes to netlify/functions/thinky.js, which checks the parent switch,
   daily limits and safety words in the database before the AI sees anything. Same login as the Arena, the Vault and the portal. */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var root=document.getElementById("thinkyApp"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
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
      '<ul class="muted tyrules"><li>Thinky is an AI, not a person, and it can make mistakes. Check important answers.</li><li>It helps with schoolwork. It won\'t write essays or do graded work.</li><li>Don\'t share private info, like your address, phone number or passwords.</li><li>What you type is sent to Anthropic, the company that makes the AI, without your name. The Thinkr team is told if a message sounds like someone could be in danger.</li></ul>'+
      '<div class="arow"><button class="abtn gold" type="submit">Start chatting</button><span class="amsg bad" id="tyErr" role="alert"></span></div></form></div>';
    $$("[name=who]").forEach(function(r){r.onchange=function(){$("#tyPar").hidden=r.value!=="teen";$("#tyOwn").hidden=r.value!=="parent"}});
    $("#tySet").onsubmit=function(e){e.preventDefault();var w=$("[name=who]:checked"),err=$("#tyErr"),b=$("button[type=submit]");
      if(!w){err.textContent="Pick who uses this account.";return}if(w.value==="teen"&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test($("#tyParE").value.trim())){err.textContent="Add your parent's email.";return}
      b.disabled=true;err.textContent="";post("thinky-setup",{who:w.value,parent:$("#tyParE").value.trim()}).then(function(r){b.disabled=false;if(!r.ok){err.textContent=r.error||"That didn't go through. Try again.";return}boot()}).catch(function(){b.disabled=false;err.textContent="That didn't go through. Try again."})};
  }

  /* ---------- the chat ---------- */
  function clsName(){var c=(me.classes||[]).filter(function(x){return x.id===cls})[0];return c?c.name:""}
  function draw(){
    var arena=/^(SAT prep|AP Calculus BC|AP US History|AP Biology)$/.test(clsName());
    root.innerHTML='<div class="tychat"><div class="tyhead">'+face("happy")+'<div><strong>Thinky</strong><small>AI study buddy, not a person</small></div>'+
      '<select id="tyCls" aria-label="Your class"><option value="">Pick your class</option>'+(me.classes||[]).map(function(c){return '<option value="'+esc(c.id)+'"'+(c.id===cls?' selected':'')+'>'+esc(c.name)+'</option>'}).join("")+'</select>'+
      '<span class="muted tyleft" id="tyLeft"></span></div>'+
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
    $("#tyNew").onclick=function(){chat=null;me.messages=[];draw();$("#tyIn").focus()};
    $("#tySetB").onclick=settings;
    if(ask&&cls){var q=ask;ask=null;send(q)}
  }
  function left(){var e=$("#tyLeft");if(e)e.textContent=me.left+(me.plus?" of "+me.limit+" left today":" free message"+(me.left===1?"":"s")+" left")}
  function chips(arena,fresh){
    var c=$("#tyChips");if(!c)return;var L=fresh&&cls?["Help me with a problem","Quiz me on this class"].concat(arena?["Quiz me on what I missed in the Arena"]:[]):[];
    c.innerHTML=L.map(function(x){return '<button type="button">'+esc(x)+'</button>'}).join("");c.hidden=!L.length;
    $$("button",c).forEach(function(b){b.onclick=function(){send(b.textContent)}});
  }
  function add(role,body,m){
    m=m||{};var box=$("#tyMsgs"),d=document.createElement("div");d.className="tyrow "+(role==="user"?"me":"th");
    d.innerHTML=role==="user"?'<div class="tym">'+esc(body).replace(/\n/g,"<br>")+'</div>':face(m.mood)+'<div class="tym">'+fmt(body)+(m.tutor?'<a class="abtn gold tytut" href="#find">Find a tutor who aced it</a>':'')+(m.id?'<button type="button" class="areport" data-rep="'+m.id+'">Report</button>':'')+'</div>';
    box.appendChild(d);var r=$("[data-rep]",d);if(r)r.onclick=function(){report(r,m.id)};box.scrollTop=box.scrollHeight;return d;
  }
  function report(b,id){
    var f=document.createElement("form");f.className="tyrep";f.innerHTML='<label>What\'s wrong with this answer?<input maxlength="200" placeholder="Like: the math is wrong"></label><button class="abtn" type="submit">Send</button>';
    b.replaceWith(f);f.querySelector("input").focus();
    f.onsubmit=function(e){e.preventDefault();rpc("thinky_report",{p_id:id,p_note:f.querySelector("input").value}).then(function(){f.outerHTML='<small class="muted">Thanks. The Thinkr team will look at it.</small>'}).catch(function(er){f.insertAdjacentHTML("beforeend",'<small class="amsg bad">'+esc(er.message)+'</small>')})};
  }
  function note(html){var d=document.createElement("div");d.className="tynote";d.innerHTML=html;$("#tyMsgs").appendChild(d);$("#tyMsgs").scrollTop=1e9;return d}
  function send(text){
    text=String(text||"").trim();if(!text||busy)return;var t=$("#tyIn");
    // the class can wait if someone needs help, so the server sees every message
    busy=true;$$(".tynote").forEach(function(n){n.remove()});var mine=add("user",text);t.value="";t.style.height="auto";chips(false,false);
    var wait=document.createElement("div");wait.className="tyrow th";wait.innerHTML=face("think")+'<div class="tym tydots" aria-label="Thinky is thinking"><i></i><i></i><i></i></div>';$("#tyMsgs").appendChild(wait);$("#tyMsgs").scrollTop=1e9;
    function back(msg){wait.remove();mine.remove();t.value=text;note(msg)}
    post("thinky",{chat:chat,"class":cls,text:text}).then(function(r){busy=false;
      if(r.ok){wait.remove();chat=r.chat;me.left=Math.max(0,me.left-1);left();var d=add("assistant",r.reply,r);if(r.solved)note("That one's off your Mistake Review list.");if(!RM&&r.mood==="cheer")d.classList.add("yay");t.focus();return}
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
  function help(){
    $$("#tyForm,#tyChips").forEach(function(x){x.hidden=true});
    var d=note('<div class="tkhelp" role="alert"><h3 tabindex="-1">It sounds like you\'re dealing with something really hard.</h3><p>Thinky is an AI, and you deserve a real person right now. You can reach one any time of day.</p><ul>'+
      '<li><strong>In the US, call or text <a href="tel:988">988</a></strong>, the Suicide and Crisis Lifeline. Press 2 for Spanish.</li><li><strong>If you or someone else is in danger right now, call <a href="tel:911">911</a></strong> or your local emergency number.</li>'+
      '<li><strong>If someone is hurting you</strong>, call or text the Childhelp hotline at <a href="tel:18004224453">1-800-422-4453</a>.</li><li><strong>If you can, tell an adult you trust</strong>, like a parent, relative or school counselor.</li></ul>'+
      '<p class="muted">The Thinkr team has been told and may reach out to check on you. We\'re not an emergency service, so please use the numbers above if you need help now.</p><button class="abtn" type="button" id="tyBack">Go back to studying</button></div>');
    $("h3",d).focus();$("#tyBack").onclick=function(){chat=null;me.messages=[];draw()};
  }

  /* ---------- settings ---------- */
  function settings(){
    var p=me.who!=="adult";
    root.innerHTML='<div class="apanel"><p class="ey">Thinky settings</p><h2>Your chats</h2><p class="muted">Chats are deleted after 30 days. You can delete them all now.</p><div class="arow" style="margin:10px 0 24px"><button class="abtn" type="button" id="tyDel">Delete my chats</button><span id="tyDelM" class="amsg ok"></span></div>'+
      '<h2>Turn Thinky off</h2><p class="muted">'+(p?"Parents can turn Thinky off here or with the link we emailed to "+esc(me.parent_email||"a parent")+". Turning it back on takes the link in that email.":"You can turn it back on any time.")+'</p>'+
      '<div class="arow" style="margin:10px 0 24px"><button class="abtn" type="button" id="tyOff">Turn Thinky off</button><span id="tyOffM" class="amsg bad"></span></div><button class="abtn gold" type="button" id="tyDone">Back to Thinky</button></div>';
    $("#tyDone").onclick=draw;
    $("#tyDel").onclick=function(){rpc("thinky_clear").then(function(){chat=null;me.messages=[];$("#tyDelM").textContent="Deleted."}).catch(function(e){$("#tyDelM").textContent=e.message})};
    var sure=false;$("#tyOff").onclick=function(){if(!sure&&p){sure=true;$("#tyOff").textContent="Yes, turn it off";$("#tyOffM").textContent="Only the emailed link can turn it back on.";return}
      rpc("thinky_set_off",{p_off:true}).then(function(m){me=m;offCard()}).catch(function(e){$("#tyOffM").textContent=e.message})};
  }

  // Other pages can hand Thinky a question, like Mistake Review in the Arena.
  window.askThinky=function(q,className){ask=q||null;want=className||null;location.hash="thinky"};
  function check(){if(on())start()}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  check();
})();
