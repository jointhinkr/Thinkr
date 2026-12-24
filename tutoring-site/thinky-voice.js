/* Thinky's voice (Dec 30, 2026). Reads answers out loud with a voice that's already on the student's phone or computer, so it's free and nothing is sent anywhere.
   Only voices marked as on the device are used, because some browsers send the text of their other voices to a company's server. */
(function(){
  var S=window.speechSynthesis,U=window.SpeechSynthesisUtterance,queue=[],now=null,tick=0;
  var EN={"²":" squared","³":" cubed","=":" equals ","+":" plus ","−":" minus ","±":" plus or minus ","×":" times ","·":" times ","÷":" divided by ","≈":" is about ","≠":" is not equal to ","≤":" is less than or equal to ","≥":" is greater than or equal to ","<":" is less than ",">":" is greater than ",
    "∞":" infinity ","π":" pi ","θ":" theta ","Δ":" delta ","α":" alpha ","β":" beta ","λ":" lambda ","μ":" mu ","σ":" sigma ","Σ":" the sum of ","°":" degrees","∠":" angle ","△":" triangle ","≅":" is congruent to ","∼":" is similar to ","⊥":" is perpendicular to ","∥":" is parallel to ","⇒":" means ","→":" to ","√":" the square root of ","∛":" the cube root of ","∫":" the integral of ","%":" percent"};
  var ES={"²":" al cuadrado","³":" al cubo","=":" es igual a ","+":" más ","−":" menos ","±":" más o menos ","×":" por ","·":" por ","÷":" entre ","≈":" es aproximadamente ","≠":" no es igual a ","≤":" es menor o igual que ","≥":" es mayor o igual que ","<":" es menor que ",">":" es mayor que ",
    "∞":" infinito ","π":" pi ","θ":" theta ","Δ":" delta ","°":" grados","√":" la raíz cuadrada de ","∛":" la raíz cúbica de ","∫":" la integral de ","→":" a ","⇒":" significa ","%":" por ciento"};
  var SUP={"⁰":"0","¹":"1","²":"2","³":"3","⁴":"4","⁵":"5","⁶":"6","⁷":"7","⁸":"8","⁹":"9","⁻":" negative ","⁺":" plus ","ⁿ":"n","ˣ":"x"},SUB={"₀":"0","₁":"1","₂":"2","₃":"3","₄":"4","₅":"5","₆":"6","₇":"7","₈":"8","₉":"9","ₙ":"n","ₓ":"x","ₐ":"a"};
  function each(s,m){return s.split("").map(function(c){return m[c]||c}).join("")}
  function spanish(t){var w=(t.toLowerCase().match(/[a-záéíóúñü]+/g)||[]),n=w.filter(function(x){return /^(el|la|los|las|que|qué|para|una|un|es|de|del|en|y|cómo|con|por|tu|se|lo|al|está|muy|pero)$/.test(x)}).length;return w.length>3&&n/w.length>.22}
  // Math the way a person would read it.
  function words(t,es){
    var W=es?ES:EN,s=" "+String(t||"").replace(/\*\*/g,"").replace(/https?:\S+/g,"")+" ";
    s=s.replace(/^\s*[-•]\s+/gm,"").replace(/(\d)\s?[-–](\s?)(\d)/g,function(m,a,sp,b,i,all){return sp||/\s/.test(m)?a+" − "+b:a+(es?" a ":" to ")+b});
    s=s.replace(/([=(,<>≤≥]\s*)[-−](?=[\dA-Za-z(√π])/g,"$1"+(es?" menos ":" negative ")).replace(/([\d)²³⁴πθ]|\b[a-zA-Z])\s-\s(?=\d|[(√π]|[a-zA-Z]\b)/g,"$1 − ").replace(/\s[-–]\s/g,", ")
      .replace(/\band\/or\b/gi,"and or").replace(/\b(km|m|mi|ft|cm)\/(h|hr|s|sec|min)(²?)\b/g,"$1 per $2$3 ");
    if(!es){
      s=s.replace(/\blim\b(?:\s*\(([^()]{1,20})\)|_?\{([^}]+)\})?/g,function(m,a,b){a=a||b;return a?" the limit as "+a.replace("→"," approaches ")+" of ":" the limit "})
        .replace(/\bd\s?\/\s?d([a-z])\b/g," the derivative with respect to $1 of ").replace(/\bd([a-z])\s?\/\s?d([a-z])\b/g," d $1 d $2 ")
        .replace(/\b([a-zA-Z])([′'’]{1,3})\(/g,function(m,f,p){return " "+f+[""," prime"," double prime"," triple prime"][p.length]+" of ("}).replace(/\b([a-zA-Z])([′]{1,3})/g,function(m,f,p){return " "+f+["", " prime"," double prime"," triple prime"][p.length]+" "})
        .replace(/\b([fghFGHPuvs])\(([^()]{1,12})\)/g," $1 of $2 ").replace(/\bln\b/g," the natural log of ").replace(/\blog([₀-₉]+)/g,function(m,b){return " log base "+each(b,SUB)+" of "})
        .replace(/\bsin\b/g," sine ").replace(/\bcos\b/g," cosine ").replace(/\btan\b/g," tangent ").replace(/\bsec\b(?=\s*[²(xθ])/g," secant ").replace(/\|([^|]{1,30})\|/g," the absolute value of $1, ")
        .replace(/ 1\/2\b/g," one half ").replace(/ 1\/3\b/g," one third ").replace(/ 1\/4\b/g," one fourth ").replace(/ 3\/4\b/g," three fourths ");
    }
    s=s.replace(/\^\(([^()]{1,30})\)/g,(es?" elevado a ":" to the power of ")+"$1, ").replace(/\^(\w)/g,(es?" elevado a ":" to the ")+"$1 ")
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+/g,function(m){return m==="²"||m==="³"?W[m]:(es?" elevado a ":" to the ")+each(m.charAt(0)+m.slice(1).replace(/⁻/g," − "),SUP).trim()+" "})
      .replace(/[₀₁₂₃₄₅₆₇₈₉ₙₓₐ]+/g,function(m){return " "+each(m,SUB)+" "});
    s=s.replace(/([\w)²³])\s?\/\s?([\w(√π])/g,function(m,a,b){return /[A-Za-z]{1}/.test(a)&&/[A-Za-z]/.test(b)&&m.indexOf(" ")<0&&/[a-z]/i.test(a+b)&&!/[)(]/.test(a+b)&&new RegExp("[A-Za-z]{2}\\"+"/"+"[A-Za-z]{2}").test(s)?a+(es?" o ":" or ")+b:a+(es?" sobre ":" over ")+b});
    s=s.replace(/./g,function(c){return W[c]!==undefined?W[c]:c}).replace(/[()\[\]{}_^|~`]/g," ").replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/gu,"");
    return s.replace(/[ \t]+/g," ").replace(/\b(of|the) \1\b/g,"$1").replace(/ ([.,!?;:])/g,"$1").replace(/,\s*([.!?])/g,"$1").trim();
  }
  function pick(es){
    var L=S.getVoices().filter(function(v){return v.localService&&new RegExp("^"+(es?"es":"en"),"i").test(v.lang)});if(!L.length)return null;
    function sc(v){return (/enhanced|premium|natural|neural/i.test(v.name)?6:0)+(/samantha|ava|allison|zoe|joelle|nicky|jenny|aria|paulina|mónica|monica|angélica|sabina/i.test(v.name)?4:0)+(es?(/es[-_](us|mx|419)/i.test(v.lang)?3:0):(/en[-_]us/i.test(v.lang)?3:0))+(v["default"]?1:0)-(/eloquence|novelty|bells|boing|bad news|good news|zarvox|whisper|trinoids|cellos|organ|jester|superstar|bubbles|wobble|albert|fred|ralph|junior|kathy|grandma|grandpa|reed|rocko|sandy|shelley|flo|eddy/i.test(v.name)?9:0)}
    return L.sort(function(a,b){return sc(b)-sc(a)})[0];
  }
  function done(){clearInterval(tick);var n=now;now=null;queue=[];if(n&&n.end)n.end()}
  function next(){
    if(!now)return;var p=queue.shift();if(p===undefined)return done();var me=now,u=new U(p);u.voice=me.voice;u.lang=me.voice.lang;u.rate=me.rate;u.pitch=1.08;
    u.onend=function(){if(now===me)next()};u.onerror=function(){if(now===me)done()};now.u=u;S.speak(u);
  }
  var V={
    can:function(){return !!(S&&U)},
    // true once the device's voices have loaded and one fits
    ready:function(){if(!V.can())return Promise.resolve(false);if(S.getVoices().length)return Promise.resolve(!!(pick(false)||pick(true)));
      return new Promise(function(ok){var t=setTimeout(function(){ok(!!pick(false))},1500);try{S.addEventListener("voiceschanged",function f(){S.removeEventListener("voiceschanged",f);clearTimeout(t);ok(!!pick(false))})}catch(e){}})},
    say:function(text,o){
      V.stop();o=o||{};if(!V.can())return false;var es=spanish(String(text)),v=pick(es);if(!v)return false;
      // one sentence at a time, because some browsers stop in the middle of a long one
      queue=words(text,es).split(/\n+/).reduce(function(a,l){return a.concat(l.match(/[^.!?]+[.!?]*(?=\s|$)|\S[^.!?]*[.!?]+\S*/g)||[l])},[]).map(function(x){return x.trim()}).filter(function(x){return /[\p{L}\d]/u.test(x)});
      if(!queue.length)return false;now={voice:v,rate:o.rate||1,end:o.end};if(o.start)o.start();next();return true},
    stop:function(){if(!S)return;var had=now;queue=[];S.cancel();if(had)done()},
    talking:function(){return !!now},words:function(t){return words(t,spanish(String(t)))}
  };
  window.ThinkyVoice=V;
  addEventListener("pagehide",V.stop);document.addEventListener("visibilitychange",function(){if(document.hidden)V.stop()});
})();
