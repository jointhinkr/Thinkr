/* Think Tanks beta (Dec 22, 2026): class hubs for questions, tips and resources.
   All the safety rules live in the database (tank_* functions): log in to read, agree to the rules to post, no teacher
   names, no contact info or links, rate limits, Report on everything, auto-hide after reports, Admin moderation. */
(function(){
  var SB_URL="https://annjjvxxpfkxqzznwlcv.supabase.co",SB_KEY="sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  var LIB="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  var root=document.getElementById("tanksApp"); if(!root) return;
  var $=function(s,r){return (r||root).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||root).querySelectorAll(s))};
  var sb=null,started=false,user=null,me=null,hubs=[],hub=null,scope="all",feed=[],post=null;
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
  function para(s){return esc(s).replace(/\n{2,}/g,"</p><p>").replace(/\n/g,"<br>")}
  var toastT;function toast(t){var e=document.getElementById("arenaToast");if(!e){e=document.createElement("div");e.id="arenaToast";e.className="atoast";e.setAttribute("role","status");document.body.appendChild(e)}e.textContent=t;e.classList.add("on");clearTimeout(toastT);toastT=setTimeout(function(){e.classList.remove("on")},2600)}
  function rpc(fn,args){return sb.rpc(fn,args||{}).then(function(r){if(r.error)throw new Error(r.error.message||"Something went wrong.");return r.data})}
  function fail(e){toast((e&&e.message)||"That didn't go through. Try again.")}
  function ago(t){var s=(Date.now()-new Date(t).getTime())/1000;if(s<60)return "just now";if(s<3600)return Math.floor(s/60)+"m ago";if(s<86400)return Math.floor(s/3600)+"h ago";if(s<604800)return Math.floor(s/86400)+"d ago";return new Date(t).toLocaleDateString("en-US",{month:"short",day:"numeric"})}
  function lib(){if(window.supabase&&window.supabase.createClient)return Promise.resolve();return new Promise(function(ok,no){var s=document.createElement("script");s.src=LIB;s.async=true;s.onload=ok;s.onerror=function(){no(new Error("lib"))};document.head.appendChild(s)})}
  function onTanks(){return document.body.getAttribute("data-view")==="tanks"}
  var KIND={question:"Question",tip:"Tip",resource:"Resource"};

  function start(){
    if(started){if(user)boot();return}started=true;root.innerHTML='<p class="muted">Loading Think Tanks…</p>';
    lib().then(function(){sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
      sb.auth.onAuthStateChange(function(ev,s){var u=s?s.user:null;if((u&&u.id)!==(user&&user.id)){user=u;boot()}});return sb.auth.getSession()})
    .then(function(r){user=r&&r.data&&r.data.session?r.data.session.user:null;boot()})
    .catch(function(){root.innerHTML='<div class="apanel"><p>Think Tanks didn\'t load. Check your connection and refresh.</p></div>'});
  }
  function boot(){
    rpc("tank_hubs_list").then(function(h){hubs=h||[];
      if(!user)return loggedOut();
      return rpc("tank_me").then(function(m){me=m||{};
        if(!me.username)return needName();
        if(!hubs.length)return closed();
        list();
      });
    }).catch(fail);
  }
  function closed(){root.innerHTML='<div class="apanel" style="text-align:center"><p class="ey">Opening soon</p><h2>Think Tanks open December 30.</h2><p class="muted" style="max-width:520px;margin:10px auto 0">We\'re starting with SAT, AP Calculus, APUSH and AP Biology.</p></div>'}
  function loggedOut(){
    root.innerHTML='<div class="agrid2"><div class="apanel"><p class="ey">Members only</p><h2>Log in to join Think Tanks</h2><p class="muted" style="margin:8px 0 14px">Think Tanks are for Thinkr students, families and tutors, so you need to log in to read and post. It\'s free. Use the same login as the Arena and the student portal.</p>'+
      '<div class="arow"><a class="abtn gold" href="#arena" style="text-decoration:none">Log in or make a free account</a></div></div>'+
      '<div class="apanel"><p class="ey">What happens here</p><ul class="muted" style="margin:0;padding-left:18px"><li>Ask questions about a class and get answers from students and Thinkr tutors.</li><li>Share tips that helped you.</li><li>Filter to just your school.</li><li>Usernames only. No teacher names, ever.</li></ul></div></div>';
  }
  function needName(){root.innerHTML='<div class="apanel"><h2>Pick a username first</h2><p class="muted" style="margin:8px 0 14px">Everyone in Think Tanks shows up by username. Pick yours in the Arena, then come back.</p><a class="abtn gold" href="#arena" style="text-decoration:none">Pick my username</a></div>'}

  function head(){
    return '<div class="abar"><div class="achips" role="group" aria-label="Think Tanks">'+hubs.map(function(x){return '<button type="button" data-hub="'+esc(x.slug)+'" aria-pressed="'+(x.slug===hub)+'">'+esc(x.name)+(x.live?'':' (not open yet)')+'</button>'}).join("")+'</div>'+
      '<div class="astreak"><span class="muted">@'+esc(me.username)+'</span>'+(me.school?'<span class="pill">'+esc(me.school)+'</span>':'')+'<button class="alink" type="button" data-rules>Rules</button></div></div>';
  }
  function wireHead(){$$("[data-hub]").forEach(function(b){b.onclick=function(){openHub(b.dataset.hub)}});var r=$("[data-rules]");if(r)r.onclick=function(){rules(true)}}
  function list(){
    hub=null;
    root.innerHTML=head()+'<div class="tkhubs">'+hubs.map(function(x){return '<button type="button" class="tkhub" data-open="'+esc(x.slug)+'"><span class="ey">Think Tank</span><strong>'+esc(x.name)+'</strong><span class="muted">'+esc(x.blurb||"")+'</span><em>'+x.posts+' post'+(x.posts===1?'':'s')+' →</em></button>'}).join("")+'</div>';
    wireHead();$$("[data-open]").forEach(function(b){b.onclick=function(){openHub(b.dataset.open)}});
  }

  /* ---------- help: shown when someone writes that they might be in danger ---------- */
  function help(){
    root.innerHTML=head()+'<div class="apanel tkhelp" role="alert"><p class="ey">We\'re glad you said something</p><h2>It sounds like you\'re dealing with something really hard.</h2>'+
      '<p>You don\'t have to handle it alone. You can talk to a real person right now, any time of day.</p><ul>'+
      '<li><strong>In the US, call or text <a href="tel:988">988</a></strong>, the Suicide and Crisis Lifeline. Press 2 for Spanish.</li>'+
      '<li><strong>If you or someone else is in danger right now, call <a href="tel:911">911</a></strong> or your local emergency number.</li>'+
      '<li><strong>If someone is hurting you</strong>, call or text the Childhelp hotline at <a href="tel:18004224453">1-800-422-4453</a>.</li>'+
      '<li><strong>If you can, tell an adult you trust</strong>, like a parent, relative or school counselor.</li></ul>'+
      '<p class="muted">Other students can\'t see what you wrote. The Thinkr team will read it and may reach out to check on you. We\'re not an emergency service, so please use the numbers above if you need help now.</p>'+
      '<div class="arow" style="margin-top:14px"><button class="abtn" type="button" id="tkHelpBack">Back to Think Tanks</button></div></div>';
    wireHead();$("#tkHelpBack").onclick=function(){hub?openHub(hub):list()};$("h2").tabIndex=-1;$("h2").focus();
  }

  /* ---------- rules ---------- */
  function rules(view){
    var h=hubs.filter(function(x){return x.slug===hub})[0];
    root.innerHTML=(hub?head():'')+'<div class="apanel tkrules"><p class="ey">Think Tanks rules</p><h2>Keep it helpful, kind and about the class.</h2><ol>'+
      '<li><strong>No teacher names, ever.</strong> Say "my teacher." Posts that name a teacher get blocked.</li>'+
      '<li><strong>Be kind.</strong> No bullying, no rumors, nothing mean about students, teachers or schools.</li>'+
      '<li><strong>Keep personal info private.</strong> No phone numbers, emails, addresses, social media or links.</li>'+
      '<li><strong>No cheating.</strong> Don\'t share answers to graded work, tests or take-home exams. Ask how to solve it instead.</li>'+
      '<li><strong>Stay on the class.</strong> Questions, tips and study resources only.</li>'+
      '<li><strong>Report anything that breaks these rules.</strong> The Thinkr team reviews every report. Accounts that break the rules get paused.</li>'+
      '<li><strong>If you or someone else might not be safe,</strong> tell a trusted adult right away. In the US, call or text 988 any time, or 911 in an emergency.</li></ol>'+
      (view&&me.rules_ok?'<form id="tkSchF" class="tkform" novalidate><label for="tkSch">Your school'+(me.school?'':' (optional)')+'</label><input id="tkSch" maxlength="80" placeholder="Like Carrollton or Gulliver Prep" value="'+esc(me.school||"")+'"'+(me.school_locked_until?' disabled':'')+' style="max-width:420px">'+
         '<p class="muted" style="font-size:.85rem;margin:6px 0 0">'+(me.school_locked_until?'You can change your school again on '+new Date(me.school_locked_until).toLocaleDateString("en-US",{month:"long",day:"numeric"})+'.':'Only people from your school see posts marked for your school. You can change it once every 30 days.')+'</p>'+
         '<div class="arow" style="margin-top:14px">'+(me.school_locked_until?'':'<button class="abtn gold" type="submit">Save my school</button>')+'<button class="abtn" type="button" id="tkBack">Back</button><span class="amsg bad" id="tkErr"></span></div></form>':
       '<label for="tkSchool" style="display:block;font-weight:700;margin:16px 0 4px">Your school (optional)</label><input id="tkSchool" maxlength="80" placeholder="Like Carrollton or Gulliver Prep" value="'+esc(me.school||"")+'" style="width:100%;max-width:420px;padding:12px 14px;border-radius:12px;border:1px solid var(--a-line);background:#0d0e17;color:var(--a-ink);font:inherit">'+
       '<p class="muted" style="font-size:.85rem;margin:6px 0 0">Lets you post just for your school and see posts from it. Only people from your school see those.</p>'+
       '<label class="arow" style="margin-top:14px;gap:8px;font-weight:600"><input type="checkbox" id="tkOk" style="width:18px;height:18px"> I agree to the Think Tanks rules</label>'+
       '<div class="arow" style="margin-top:14px"><button class="abtn gold" type="button" id="tkAgree">Join Think Tanks</button><span class="amsg bad" id="tkErr"></span></div>')+'</div>';
    if(hub)wireHead();
    var b=$("#tkBack");if(b)b.onclick=function(){hub?openHub(hub):list()};
    var sf=$("#tkSchF");if(sf)sf.onsubmit=function(e){e.preventDefault();rpc("tank_set_school",{p_school:$("#tkSch").value}).then(function(m){me=m;toast("Saved.");hub?openHub(hub):list()}).catch(function(er){$("#tkErr").textContent=er.message})};
    var a=$("#tkAgree");if(a)a.onclick=function(){if(!$("#tkOk").checked){$("#tkErr").textContent="Tick the box to agree.";return}
      rpc("tank_accept_rules",{p_school:$("#tkSchool").value}).then(function(m){me=m;toast("Welcome to Think Tanks!");hub?openHub(hub):list()}).catch(function(e){$("#tkErr").textContent=e.message})};
  }

  /* ---------- a hub ---------- */
  function openHub(slug){
    hub=slug;post=null;window.scrollTo({top:root.getBoundingClientRect().top+window.scrollY-90});
    var h=hubs.filter(function(x){return x.slug===slug})[0]||{};
    root.innerHTML=head()+'<div class="agrid2"><div><div class="apanel" style="margin-bottom:14px"><div class="arow" style="justify-content:space-between"><div><p class="ey">Think Tank</p><h2>'+esc(h.name)+'</h2></div>'+
      '<button class="abtn gold" type="button" id="tkNew">New post</button></div><p class="muted" style="margin:6px 0 0">'+esc(h.blurb||"")+'</p>'+
      '<div class="aseg" role="group" style="margin-top:12px"><button type="button" data-sc="all" aria-pressed="'+(scope==="all")+'">Everyone</button><button type="button" data-sc="school" aria-pressed="'+(scope==="school")+'"'+(me.school?'':' title="Add your school in Rules"')+'>'+(me.school?esc(me.school):"My school")+'</button></div></div>'+
      '<div id="tkCompose"></div><div id="tkFeed"><p class="muted">Loading…</p></div></div>'+
      '<div class="apanel"><p class="ey">Quick rules</p><ul class="muted" style="margin:0;padding-left:18px"><li>No teacher names. Say "my teacher."</li><li>Be kind. No rumors or drama.</li><li>No phone numbers, emails, links or socials.</li><li>No answers to graded work.</li><li>Report anything that breaks the rules.</li></ul><button class="alink" style="margin-top:10px" type="button" data-rules>Read all the rules</button></div></div>';
    wireHead();
    $$("[data-sc]").forEach(function(b){b.onclick=function(){if(b.dataset.sc==="school"&&!me.school){toast("Add your school in Rules first.");return}scope=b.dataset.sc;openHub(hub)}});
    $("#tkNew").onclick=compose;
    loadFeed(null);
  }
  function loadFeed(before){
    rpc("tank_feed",{p_hub:hub,p_scope:scope,p_before:before}).then(function(rows){
      feed=before?feed.concat(rows):rows;var el=$("#tkFeed");if(!el)return;
      el.innerHTML=feed.length?feed.map(card).join("")+(rows.length===20?'<div class="arow" style="justify-content:center"><button class="abtn" id="tkMore">Load more</button></div>':''):
        '<div class="apanel" style="text-align:center"><h3>No posts yet</h3><p class="muted" style="margin:6px 0 0">Be the first to ask a question or share a tip.</p></div>';
      $$("[data-post]",el).forEach(function(c){c.onclick=function(e){if(e.target.closest("button"))return;openPost(+c.dataset.post)};c.onkeydown=function(e){if(e.key==="Enter"&&e.target===c)openPost(+c.dataset.post)}});
      $$("[data-like]",el).forEach(likeBtn);
      var m=$("#tkMore");if(m)m.onclick=function(){loadFeed(feed[feed.length-1].created_at)};
    }).catch(fail);
  }
  function card(p){
    return '<article class="apanel tkpost" data-post="'+p.id+'" tabindex="0"><div class="tkmeta"><span class="tkkind tk-'+p.kind+'">'+KIND[p.kind]+'</span><strong>@'+esc(p.username)+'</strong>'+(p.tutor?'<span class="tktutor">Thinkr tutor</span>':'')+'<span class="muted">· '+ago(p.created_at)+'</span>'+(p.school?'<span class="muted">· '+esc(p.school)+' only</span>':'')+(p.held?'<span class="tkheld">Only you can see this until it\'s checked</span>':'')+'</div>'+
      '<h3>'+esc(p.title)+'</h3><p class="muted tkclip">'+esc(p.body)+'</p><div class="tkacts"><button type="button" class="tklike'+(p.liked?' on':'')+'" data-like="'+p.id+'" aria-pressed="'+p.liked+'">✦ '+p.likes+'</button><span class="muted">💬 '+p.replies+' repl'+(p.replies===1?'y':'ies')+'</span></div></article>';
  }
  function likeBtn(b){b.onclick=function(e){e.stopPropagation();var isReply=b.hasAttribute("data-reply");rpc("tank_like",isReply?{p_post:null,p_reply:+b.dataset.like}:{p_post:+b.dataset.like,p_reply:null}).then(function(on){var n=parseInt(b.textContent.replace(/\D/g,""),10)||0;n+=on?1:-1;b.textContent="✦ "+Math.max(0,n);b.classList.toggle("on",on);b.setAttribute("aria-pressed",on)}).catch(fail)}}

  /* The AI moderator reads it before anyone else does. This asks how it went, for up to half a minute. */
  function checked(kind,id,redraw,done){
    var n=0;fetch("/.netlify/functions/moderate-now",{method:"POST"}).catch(function(){});
    (function look(){setTimeout(function(){rpc("mod_mine",{p_kind:kind,p_ref:String(id)}).then(function(m){
      if(m.state==="checking"&&++n<10)return look();
      if(m.help){redraw();return help()}
      if(m.state==="up"){toast(done);redraw()}else{toast(m.state==="held"?"Only you can see this one until someone at Thinkr looks at it.":"Still checking. It goes up as soon as that's done.")}
    }).catch(function(){})},n?2500:1500)})();
  }
  function compose(){
    if(!me.rules_ok)return rules(false);
    var box=$("#tkCompose");if(box.innerHTML){box.innerHTML="";return}
    box.innerHTML='<form class="apanel tkform" style="margin-bottom:14px" novalidate><div class="aseg" role="group" id="tkKind"><button type="button" data-k="question" aria-pressed="true">Question</button><button type="button" data-k="tip" aria-pressed="false">Tip</button><button type="button" data-k="resource" aria-pressed="false">Resource</button></div>'+
      '<label for="tkT">Title</label><input id="tkT" maxlength="120" placeholder="Like: How do I know when to use the chain rule?"><label for="tkB">Details</label><textarea id="tkB" rows="5" maxlength="2000" placeholder="What have you tried? Where are you stuck?"></textarea>'+
      (me.school?'<label class="arow" style="gap:8px;margin-top:10px;font-weight:600"><input type="checkbox" id="tkMine" style="width:18px;height:18px"> Just for '+esc(me.school)+'</label>':'')+
      '<p class="muted" style="font-size:.85rem;margin:8px 0 0">No teacher names, contact info or links. Don\'t post answers to graded work.</p><div class="arow" style="margin-top:12px"><button class="abtn gold" type="submit">Post</button><button class="alink" type="button" id="tkCancel">Cancel</button><span class="amsg bad" id="tkPErr"></span></div></form>';
    var kind="question";$$("#tkKind button",box).forEach(function(b){b.onclick=function(){kind=b.dataset.k;$$("#tkKind button",box).forEach(function(x){x.setAttribute("aria-pressed",x===b)})}});
    $("#tkCancel",box).onclick=function(){box.innerHTML=""};
    $("form",box).onsubmit=function(e){e.preventDefault();var btn=$("button[type=submit]",box);btn.disabled=true;
      rpc("tank_post_create",{p_hub:hub,p_kind:kind,p_title:$("#tkT",box).value,p_body:$("#tkB",box).value,p_school_only:!!($("#tkMine",box)&&$("#tkMine",box).checked)})
        .then(function(p){box.innerHTML="";if(p.help)return help();if(p.held){toast("Checking your post…");openPost(p.id);return checked("post",p.id,function(){openPost(p.id)},"Posted!")}toast("Posted!");openPost(p.id)}).catch(function(er){btn.disabled=false;$("#tkPErr",box).textContent=er.message})};
    $("#tkT",box).focus();
  }

  /* ---------- a post ---------- */
  function openPost(id){
    rpc("tank_post_get",{p_id:id}).then(function(p){post=p;drawPost()}).catch(function(e){fail(e);openHub(hub)});
  }
  function drawPost(){
    var p=post;
    root.innerHTML=head()+'<div class="apanel tkthread"><button class="alink" type="button" id="tkBackHub">← Back to '+esc((hubs.filter(function(x){return x.slug===hub})[0]||{}).name||"the Think Tank")+'</button>'+
      '<div class="tkmeta" style="margin-top:14px"><span class="tkkind tk-'+p.kind+'">'+KIND[p.kind]+'</span><strong>@'+esc(p.username)+'</strong>'+(p.tutor?'<span class="tktutor">Thinkr tutor</span>':'')+'<span class="muted">· '+ago(p.created_at)+'</span>'+(p.school?'<span class="muted">· '+esc(p.school)+' only</span>':'')+(p.held?'<span class="tkheld">Only you can see this until it\'s checked</span>':'')+'</div>'+
      '<h2 style="margin:8px 0 10px">'+esc(p.title)+'</h2><div class="tkbody"><p>'+para(p.body)+'</p></div>'+
      '<div class="tkacts"><button type="button" class="tklike'+(p.liked?' on':'')+'" data-like="'+p.id+'" aria-pressed="'+p.liked+'">✦ '+p.likes+'</button>'+(p.mine?'<button type="button" class="alink" data-del-post="'+p.id+'">Delete</button>':'<button type="button" class="alink" data-rep-post="'+p.id+'">Report</button>')+'</div>'+
      '<h3 style="margin:22px 0 8px">'+p.thread.length+' repl'+(p.thread.length===1?'y':'ies')+'</h3>'+
      p.thread.map(function(r){return '<div class="tkreply"><div class="tkmeta"><strong>@'+esc(r.username)+'</strong>'+(r.tutor?'<span class="tktutor">Thinkr tutor</span>':'')+'<span class="muted">· '+ago(r.created_at)+'</span>'+(r.held?'<span class="tkheld">Only you can see this until it\'s checked</span>':'')+'</div><p>'+para(r.body)+'</p>'+
        '<div class="tkacts"><button type="button" class="tklike'+(r.liked?' on':'')+'" data-like="'+r.id+'" data-reply aria-pressed="'+r.liked+'">✦ '+r.likes+'</button>'+(r.mine?'<button type="button" class="alink" data-del-reply="'+r.id+'">Delete</button>':'<button type="button" class="alink" data-rep-reply="'+r.id+'">Report</button>')+'</div></div>'}).join("")+
      (p.held?'':'<form class="tkform" id="tkRe" novalidate style="margin-top:16px"><label for="tkReB">Your reply</label><textarea id="tkReB" rows="3" maxlength="1500" placeholder="Explain how you\'d think about it. No answers to graded work."></textarea><div class="arow" style="margin-top:10px"><button class="abtn gold" type="submit">Reply</button><span class="amsg bad" id="tkReErr"></span></div></form>')+
      '<div id="tkRepBox"></div></div>';
    wireHead();
    $("#tkBackHub").onclick=function(){openHub(hub)};
    $$("[data-like]").forEach(likeBtn);
    var f=$("#tkRe");if(f)f.onsubmit=function(e){e.preventDefault();if(!me.rules_ok)return rules(false);var b=$("button[type=submit]",f);b.disabled=true;
      rpc("tank_reply_create",{p_post:p.id,p_body:$("#tkReB").value}).then(function(np){if(np.help)return help();post=np;drawPost();var mine=np.thread.filter(function(r){return r.mine&&r.held}).pop();if(mine){toast("Checking your reply…");return checked("reply",mine.id,function(){if(post&&post.id===np.id)openPost(np.id)},"Replied!")}toast("Replied!")}).catch(function(er){b.disabled=false;$("#tkReErr").textContent=er.message})};
    $$("[data-del-post]").forEach(function(b){b.onclick=function(){confirmBox("Delete your post?",function(){rpc("tank_delete_mine",{p_post:+b.dataset.delPost,p_reply:null}).then(function(){toast("Deleted.");openHub(hub)}).catch(fail)})}});
    $$("[data-del-reply]").forEach(function(b){b.onclick=function(){confirmBox("Delete your reply?",function(){rpc("tank_delete_mine",{p_post:null,p_reply:+b.dataset.delReply}).then(function(){openPost(p.id)}).catch(fail)})}});
    $$("[data-rep-post]").forEach(function(b){b.onclick=function(){reportBox(+b.dataset.repPost,null)}});
    $$("[data-rep-reply]").forEach(function(b){b.onclick=function(){reportBox(null,+b.dataset.repReply)}});
  }
  function confirmBox(q,yes){var box=$("#tkRepBox");box.innerHTML='<div class="abox ahint" style="margin-top:14px"><strong>'+esc(q)+'</strong><div class="arow" style="margin-top:8px"><button class="abtn gold" type="button" id="tkYes">Yes, delete</button><button class="alink" type="button" id="tkNo">Cancel</button></div></div>';$("#tkNo").onclick=function(){box.innerHTML=""};$("#tkYes").onclick=yes;box.scrollIntoView({block:"nearest"})}
  function reportBox(pid,rid){
    var box=$("#tkRepBox"),R=[["teacher","Names a teacher"],["mean","Mean or bullying"],["personal","Shares personal info"],["cheating","Answers to graded work"],["off_topic","Off topic or spam"],["unsafe","Someone might not be safe"],["other","Something else"]];
    box.innerHTML='<div class="abox ahint" style="margin-top:14px"><strong>What\'s wrong?</strong><div class="arow" style="margin-top:8px;flex-wrap:wrap">'+R.map(function(x){return '<label class="arow" style="gap:6px;margin-right:10px"><input type="radio" name="tkr" value="'+x[0]+'"> '+x[1]+'</label>'}).join("")+'</div>'+
      '<textarea id="tkRepN" rows="2" maxlength="500" placeholder="Anything else we should know? (optional)" style="width:100%;margin-top:8px;border-radius:10px;border:1px solid var(--a-line);background:#0d0e17;color:var(--a-ink);padding:8px;font:inherit"></textarea>'+
      '<p class="muted" style="font-size:.85rem;margin:6px 0 0">If someone might not be safe, also tell a trusted adult now. In the US, call or text 988.</p><div class="arow" style="margin-top:8px"><button class="abtn gold" type="button" id="tkRepGo">Send report</button><button class="alink" type="button" id="tkRepNo">Cancel</button></div></div>';
    box.scrollIntoView({block:"nearest"});
    $("#tkRepNo").onclick=function(){box.innerHTML=""};
    $("#tkRepGo").onclick=function(){var r=root.querySelector('input[name="tkr"]:checked');if(!r){toast("Pick a reason.");return}
      rpc("tank_report",{p_post:pid,p_reply:rid,p_reason:r.value,p_note:$("#tkRepN").value}).then(function(){box.innerHTML="";toast("Thanks. The Thinkr team will review it.");if(r.value==="unsafe"&&pid)openHub(hub)}).catch(fail)};
  }

  function check(){if(onTanks())start()}
  new MutationObserver(check).observe(document.body,{attributes:true,attributeFilter:["data-view"]});
  check();
})();
