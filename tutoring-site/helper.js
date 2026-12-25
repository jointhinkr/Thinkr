/* Thinkr guided help bubble. No AI, no outside services, nothing collected or stored. */
(function(){
  if(window.__thinkrHelper) return; window.__thinkrHelper=true;
  var onSite=!!document.querySelector(".view");      // the main one-page site
  function href(h){ return h.charAt(0)==="/"?h:(onSite?"":"/")+h; }

  var A={book:["Book now","#book"],apply:["Apply to tutor","#apply"],contact:["Get in touch","#contact"],pricing:["See pricing","#pricing"],classes:["How classes work","#classes"],safety:["How we keep sessions safe","#parents"],amb:["Become an ambassador","#ambassadors"],amblogin:["Ambassador login","/portal/?for=ambassador"]};
  var QA=[
    {q:"How much does tutoring cost?",a:"One-on-one sessions are $50 an hour with a high school tutor, $65 with a college tutor and $75 with a graduate tutor, plus a $5 Thinkr fee per session. The fee helps run Thinkr, match tutors, handle scheduling, payments and support, and pay our student ambassadors. Classes, for 3 to 30 students, are $30 per student per hour with no fee. You pay per session, or buy a package of 5 to 20 one-on-one sessions that pays just one $5 Thinkr fee, and the first 10-minute call is free.",go:["pricing","book"]},
    {q:"What grades do you tutor?",a:"We tutor students in 5th through 12th grade, along with college students.",go:["book"]},
    {q:"How do you choose a tutor?",a:"Many students and families start with a free 10-minute call. We get to know the student, find out what they need and how they learn, and choose a tutor who earned a top grade in that exact course and whose teaching style is a good fit. If you already know what you need, you can book a tutor directly, and the first tutor at that level to claim your booking is your tutor.",go:["book"]},
    {q:"Is the first call really free?",a:"Yes. The 10-minute call on Google Meet is free, with no commitment. If you already know what you need, you can skip it and book a tutor directly.",go:["book"]},
    {q:"Where do sessions happen?",a:"Sessions are on Google Meet, using links Thinkr sends. Every tutoring session is recorded with your consent, and your family can watch each recording on your family page.",go:["safety"]},
    {q:"How do you check your tutors?",a:"Before anyone tutors, we check their grades with a transcript or score report and search the public sex offender registry. Most tutors also meet us on a short video call where they show ID. Tutors can only teach courses they have shown proof for.",go:["safety"]},
    {q:"When do I pay, and can I cancel?",a:"Once a tutor claims your booking and sets the time, we email you a link to your family page. You pay there by card through Stripe before the session, and the Google Meet link shows up as soon as it is paid. Let us know at least 24 hours before the session and we will refund it or move it to another time. Later cancellations cannot be refunded.",go:["pricing"]},
    {q:"What is 30-minute homework help?",a:"A last-minute half-hour session for one assignment, with whichever tutor is free. There is no grade level to pick. It is $30 plus a $3 Thinkr fee, so $33 in all. Pick 30 minutes, homework help as the session length when you book.",go:["book"]},
    {q:"What languages do you offer?",a:"Sessions are available in English, Spanish and other languages, depending on the tutors who join. Tell us your family's language when you book.",go:["book"]},
    {q:"What are classes?",a:"Classes are live online lessons on one unit of a course, taught by a student lecturer to 3 to 30 students, at $30 per student per hour. They help when a game, a tournament or a trip means missing part of a unit at school.",go:["classes"]},
    {q:"How do I become a tutor?",a:"We welcome high school, college and graduate students. Apply with proof of your grade, complete a short video interview and choose the hours that work for you.",go:["apply"]},
    {q:"How do Thinkr ambassadors work?",a:"Ambassadors are students who tell friends, classmates and families about Thinkr. When someone books a session or applies to tutor, they can write their ambassador's name on the form so the ambassador gets credit. To become one, apply on our Ambassadors page. We pick 1 or 2 students per school. Once you are approved, our founder adds you to the ambassador group chat.",go:["amb"]},
    {q:"How do ambassadors get paid?",a:"Ambassadors get $15 for every 10 families who name them and book a session. When a tutor they brought in finishes their first paid session, they get 10% of that tutor's share of the session, which comes out of the tutor's pay. A new tutor makes $35 on a $50 session, so that comes to $3.50. Every ambassador can log in to the ambassador portal to see who they brought in, their monthly goal and what they have earned.",go:["amblogin","contact"]},
    {q:"How do tutors get paid?",a:"One-on-one sessions follow the Loyalty Ladder. Tutors keep 70% of the session price for their first 3 paid hours with Thinkr, 75% for hours 4 to 9 and 80% from hour 10 on, so a $50 high school hour pays $35, then $37.50, then $40. Stripe's card fee (2.9% plus 30 cents of what the family pays) comes out of the tutor's share, so the tutor takes home $33.10, then $35.60, then $38.10. A 30-minute session always pays the tutor $21 ($19.74 after the card fee) and counts as half an hour. For classes the tutor gets $50 for 3 students plus $8 for each extra student, minus the card fee on each student's payment. A package pays the $5 Thinkr fee once for the whole package. Thinkr's share and the $5 Thinkr fee families pay per one-on-one session cover the website, software, matching, scheduling, payments, support and our student ambassadors. The fee never comes out of tutor pay. Tutors keep 100% of every tip! Only the card fee comes out. Pay goes out by Zelle, Venmo or PayPal once the family pays.",go:["apply"]},
    {q:"What is the Loyalty Ladder?",a:"It is how Thinkr pays tutors for one-on-one sessions: the more you teach, the more you keep. Thinkr keeps 30% of a tutor's first 3 paid hours, 25% of hours 4 to 9 and 20% from hour 10 on. Every paid hour of one-on-one tutoring counts, packages included, and a 30-minute session counts as half. For tutors we pick to check study guides or Arena questions, every 25 they check count as one hour too. 30-minute sessions always pay the tutor 70% of their $30 price. Stripe's card fee on each payment comes out of the tutor's share. The $5 Thinkr fee families pay is separate and never comes out of tutor pay, and tutors keep 100% of every tip.",go:["apply"]}
  ];

  var css=
  ".th-help{--th-pen:var(--pen,#2B3FD6);--th-pen-ink:var(--pen-ink,#fff);--th-paper:var(--paper,#fff);--th-paper-2:var(--paper-2,#F3F4F8);--th-ink:var(--ink,#15161C);--th-ink-2:var(--ink-2,#555866);--th-rule:var(--rule,#E2E4EC);font-family:var(--font-body,system-ui,sans-serif);color:var(--th-ink)}"+
  ".th-help *{box-sizing:border-box}"+
  ".th-bubble{position:fixed;z-index:30;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));display:inline-flex;align-items:center;gap:8px;height:52px;padding:0 20px 0 16px;border:0;border-radius:999px;background:var(--th-pen);color:var(--th-pen-ink);font:600 1rem var(--font-body,system-ui,sans-serif);cursor:pointer;box-shadow:0 6px 20px rgba(20,24,60,.22);transition:transform .15s ease}"+
  ".th-bubble:hover{transform:translateY(-2px)}"+
  ".th-bubble:focus-visible,.th-help button:focus-visible,.th-help a:focus-visible{outline:3px solid var(--hl,#FBE46A);outline-offset:2px}"+
  ".th-bubble svg{width:22px;height:22px;flex:none}"+
  ".th-help.open .th-bubble{display:none}"+
  ".th-panel{position:fixed;z-index:31;right:max(16px,env(safe-area-inset-right,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));width:380px;max-width:calc(100vw - 32px);height:min(600px,calc(100dvh - 110px));display:none;flex-direction:column;background:var(--th-paper);border:1px solid var(--th-rule);border-radius:18px;box-shadow:0 18px 50px rgba(20,24,60,.25);overflow:hidden}"+
  ".th-help.open .th-panel{display:flex}"+
  ".th-head{display:flex;align-items:center;gap:12px;padding:14px 14px 14px 18px;background:var(--th-pen);color:var(--th-pen-ink)}"+
  ".th-head strong{display:block;font:800 1.15rem var(--font-display,system-ui,sans-serif);letter-spacing:-.01em}"+
  ".th-head span{display:block;font-size:.85rem;opacity:.85}"+
  ".th-close{margin-left:auto;width:40px;height:40px;flex:none;display:grid;place-items:center;border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer}"+
  ".th-close:hover{background:rgba(255,255,255,.15)}"+
  ".th-close svg{width:20px;height:20px}"+
  ".th-log{position:relative;flex:1;min-height:0;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;background:var(--th-paper-2);overscroll-behavior:contain}"+
  ".th-msg{max-width:88%;padding:10px 14px;border-radius:14px;font-size:.95rem;line-height:1.5}"+
  ".th-msg.them{align-self:flex-start;background:var(--th-paper);border:1px solid var(--th-rule);border-bottom-left-radius:4px}"+
  ".th-msg.me{align-self:flex-end;background:var(--th-pen);color:var(--th-pen-ink);border-bottom-right-radius:4px}"+
  ".th-go{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}"+
  ".th-go a{font-weight:600;color:var(--th-pen);text-decoration:none;font-size:.9rem}"+
  ".th-go a:hover{text-decoration:underline}"+
  ".th-label{font-family:var(--font-mono,ui-monospace,monospace);font-size:.72rem;letter-spacing:.08em;text-transform:uppercase;color:var(--th-ink-2);margin-top:4px}"+
  ".th-qs{display:flex;flex-direction:column;gap:6px}"+
  ".th-q{text-align:left;padding:9px 14px;border:1.5px solid var(--th-pen);border-radius:12px;background:var(--th-paper);color:var(--th-pen);font:500 .92rem var(--font-body,system-ui,sans-serif);cursor:pointer;min-height:44px}"+
  ".th-q:hover{background:var(--tint,rgba(43,63,214,.08))}"+
  ".th-foot{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:10px;border-top:1px solid var(--th-rule);background:var(--th-paper);padding-bottom:max(10px,env(safe-area-inset-bottom,0px))}"+
  ".th-foot a{display:flex;align-items:center;justify-content:center;text-align:center;min-height:44px;padding:6px 8px;border-radius:10px;font:600 .88rem var(--font-body,system-ui,sans-serif);text-decoration:none;border:1.5px solid var(--th-pen);color:var(--th-pen);line-height:1.2}"+
  ".th-foot a.primary{background:var(--th-pen);color:var(--th-pen-ink)}"+
  "body.menu-open .th-help{display:none}"+
  "@media (max-width:640px){"+
    ".th-bubble{width:52px;padding:0;justify-content:center}.th-bubble .th-txt{display:none}"+
    ".th-panel{right:0;left:0;bottom:0;width:auto;max-width:none;height:min(78dvh,640px);border-radius:18px 18px 0 0;border-bottom:0}"+
    "body{padding-bottom:76px}"+
    "body.th-typing .th-bubble{display:none}"+
  "}"+
  "@media (prefers-reduced-motion:reduce){.th-bubble{transition:none}}";

  var st=document.createElement("style"); st.textContent=css; document.head.appendChild(st);

  var chat='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 2-2.3 3.2M12 16.5h.01"/></svg>';
  var x='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  var root=document.createElement("div"); root.className="th-help";
  root.innerHTML=
    '<button type="button" class="th-bubble" aria-expanded="false" aria-controls="th-panel" aria-label="Questions? Get help">'+chat+'<span class="th-txt">Questions?</span></button>'+
    '<div class="th-panel" id="th-panel" role="dialog" aria-modal="false" aria-labelledby="th-title">'+
      '<div class="th-head"><div><strong id="th-title">Questions about Thinkr?</strong><span>Quick answers for families and tutors</span></div><button type="button" class="th-close" aria-label="Close help">'+x+'</button></div>'+
      '<div class="th-log" aria-live="polite"></div>'+
      '<div class="th-foot">'+
        '<a class="primary" href="'+href("#book")+'">Book now</a>'+
        '<a href="'+href("#apply")+'">Apply to tutor</a>'+
        '<a href="'+href("#contact")+'">Get in touch</a>'+
      '</div>'+
    '</div>';
  document.body.appendChild(root);

  var bubble=root.querySelector(".th-bubble"), panel=root.querySelector(".th-panel"), log=root.querySelector(".th-log"), closeBtn=root.querySelector(".th-close");
  var asked={};

  function el(tag,cls,text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
  function link(key){ var a=el("a",null,A[key][0]+" →"); a.href=href(A[key][1]); return a; }

  function questions(label){
    var old=log.querySelector(".th-qwrap"); if(old) old.remove();
    var left=QA.filter(function(_,i){return !asked[i]});
    if(!left.length) left=QA;
    var wrap=el("div","th-qwrap");
    wrap.appendChild(el("div","th-label",label));
    var qs=el("div","th-qs");
    QA.forEach(function(item,i){
      if(left.indexOf(item)<0) return;
      var b=el("button","th-q",item.q); b.type="button";
      b.addEventListener("click",function(){ answer(i); });
      qs.appendChild(b);
    });
    wrap.appendChild(qs); log.appendChild(wrap);
  }
  function answer(i){
    var item=QA[i]; asked[i]=true;
    var old=log.querySelector(".th-qwrap"); if(old) old.remove();
    log.appendChild(el("div","th-msg me",item.q));
    var m=el("div","th-msg them",item.a);
    var go=el("div","th-go"); item.go.forEach(function(k){ go.appendChild(link(k)); }); m.appendChild(go);
    log.appendChild(m);
    questions("Anything else?");
    log.scrollTo({top:Math.max(0,m.offsetTop-12),behavior:"smooth"});
  }
  function start(){
    log.innerHTML="";
    log.appendChild(el("div","th-msg them","Hi there. Pick a question below for a quick answer, or use the buttons to book a tutor, apply to tutor or reach our team."));
    questions("Common questions");
  }

  function open(){ if(!log.children.length) start(); root.classList.add("open"); bubble.setAttribute("aria-expanded","true"); setTimeout(function(){ var f=log.querySelector(".th-q"); (f||closeBtn).focus({preventScroll:true}); },30); }
  function close(focus){ root.classList.remove("open"); bubble.setAttribute("aria-expanded","false"); if(focus) bubble.focus({preventScroll:true}); }
  bubble.addEventListener("click",open);
  closeBtn.addEventListener("click",function(){ close(true); });
  document.addEventListener("keydown",function(e){ if(e.key==="Escape"&&root.classList.contains("open")) close(true); });

  // Links inside the helper: close it, and scroll even when the page is already on that address
  root.addEventListener("click",function(e){
    var a=e.target.closest("a"); if(!a||!root.contains(a)) return;
    close(false);
    if(onSite){
      var h=a.getAttribute("href");
      if(h===location.hash){ e.preventDefault(); window.dispatchEvent(new HashChangeEvent("hashchange")); }
    }
  });

  // On phones, keep the bubble out of the way while someone is typing in a form
  document.addEventListener("focusin",function(e){ if(e.target.matches&&e.target.matches("input,textarea,select")&&!root.contains(e.target)) document.body.classList.add("th-typing"); });
  document.addEventListener("focusout",function(){ document.body.classList.remove("th-typing"); });
})();
