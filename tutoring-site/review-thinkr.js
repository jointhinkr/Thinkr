// "Like Thinkr?" (Dec 15, 2026, Cami): a smiley rating Thinkr saves on its own site, plus a button to
// review Thinkr on Google. Used two ways:
//   ThinkrReview.popup()                      the website pop-up: once a week at most, never again after a rating
//   ThinkrReview.mount(el, { sb, role })      the "Review Thinkr" tab in the tutor and ambassador portals
(function () {
  const SB_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
  const SB_KEY = "sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
  // Thinkr's Google review link (from the Business Profile). Empty: the Google button stays hidden.
  const GOOGLE_REVIEW = "https://g.page/r/CRr1alS5YFR2EBI/review";
  const GOOGLE_RE = /^https:\/\/(g\.page\/r\/[A-Za-z0-9_-]+(\/review)?|search\.google\.com\/local\/writereview\?placeid=[A-Za-z0-9_-]+)$/;
  const DONE = "thinkr-like-done", LAST = "thinkr-like-last", WEEK = 7 * 24 * 3600 * 1000;
  const FACES = [["😞", "Not great"], ["😕", "Could be better"], ["😐", "Okay"], ["🙂", "Good"], ["😄", "Love it"]];
  const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const css = `
.tr-card{font:inherit;color:var(--ink,#15161C)}
.tr-card h3{margin:0 0 4px;font-size:1.25rem}
.tr-card .tr-sub{margin:0 0 14px;color:var(--ink-2,#555)}
.tr-faces{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}
.tr-faces button{font-size:1.9rem;line-height:1;padding:8px 10px;border-radius:14px;border:1.5px solid var(--rule,#ddd);background:var(--paper,#fff);cursor:pointer;transition:transform .15s}
.tr-faces button:hover{transform:translateY(-2px)}
.tr-faces button[aria-checked="true"]{border-color:var(--pen,#2B3FD6);background:var(--paper-2,#f3f4fb);transform:scale(1.08)}
.tr-card textarea{width:100%;box-sizing:border-box;min-height:70px;border:1.5px solid var(--rule,#ddd);border-radius:12px;padding:10px;font:inherit;background:var(--paper,#fff);color:inherit}
.tr-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px}
.tr-btn{display:inline-block;border-radius:999px;padding:10px 18px;font-weight:600;border:1.5px solid var(--pen,#2B3FD6);background:var(--paper,#fff);color:var(--pen,#2B3FD6);cursor:pointer;text-decoration:none;font:inherit}
.tr-btn.primary{background:var(--pen,#2B3FD6);color:var(--pen-ink,#fff)}
.tr-btn[disabled]{opacity:.5;cursor:default}
.tr-link{background:none;border:0;color:var(--ink-2,#555);text-decoration:underline;cursor:pointer;font:inherit;padding:6px}
.tr-err{color:#b42318;margin:8px 0 0}
.tr-pop{position:fixed;right:max(16px,env(safe-area-inset-right,0px));bottom:max(16px,env(safe-area-inset-bottom,0px));z-index:60;width:min(360px,calc(100vw - 32px));background:var(--paper,#fff);border:1.5px solid var(--rule,#ddd);border-radius:20px;box-shadow:0 18px 50px rgba(20,20,40,.18);padding:18px 18px 14px;animation:trIn .35s ease}
.tr-x{position:absolute;top:8px;right:10px;background:none;border:0;font-size:1.3rem;cursor:pointer;color:var(--ink-2,#555)}
@keyframes trIn{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.tr-pop{animation:none}.tr-faces button{transition:none}}`;
  function addCss() { if (document.getElementById("tr-css")) return; const s = document.createElement("style"); s.id = "tr-css"; s.textContent = css; document.head.appendChild(s); }

  async function token(sb) {
    try { const s = sb && (await sb.auth.getSession()); return (s && s.data && s.data.session && s.data.session.access_token) || ""; } catch (_) { return ""; }
  }
  async function save(rating, note, opts) {
    const t = await token(opts.sb);
    const res = await fetch(SB_URL + "/rest/v1/rpc/site_review_add", {
      method: "POST",
      headers: { apikey: SB_KEY, Authorization: "Bearer " + (t || SB_KEY), "Content-Type": "application/json" },
      body: JSON.stringify({ p_rating: rating, p_note: note || null, p_role: opts.role || null, p_page: (location.pathname || "/").slice(0, 120) }),
    });
    if (!res.ok) throw new Error("save");
    return res.json();
  }

  function formHTML(opts) {
    return `<div class="tr-card">
      <h3>${esc(opts.title || "Like Thinkr?")}</h3>
      <p class="tr-sub">${esc(opts.sub || "Help us out with a quick rating. It takes a few seconds!")}</p>
      <div class="tr-faces" role="radiogroup" aria-label="Your rating">${FACES.map(([f, l], i) => `<button type="button" role="radio" aria-checked="false" data-face="${i + 1}" aria-label="${l}" title="${l}">${f}</button>`).join("")}</div>
      <label style="display:block"><span style="display:block;margin:0 0 6px;font-weight:600">Anything you'd tell us? (optional)</span>
        <textarea maxlength="600" data-note placeholder="What you like, or what we could do better"></textarea></label>
      <div class="tr-row"><button type="button" class="tr-btn primary" data-send disabled>Send</button>${opts.popup ? `<button type="button" class="tr-link" data-later>Maybe later</button>` : ""}</div>
      <p class="tr-err" data-err hidden></p>
    </div>`;
  }
  function thanksHTML() {
    return `<div class="tr-card"><h3>Thank you! 💛</h3>
      <p class="tr-sub">${GOOGLE_RE.test(GOOGLE_REVIEW) ? "One more minute? A Google review helps more students find Thinkr." : "It really helps us make Thinkr better."}</p>
      ${GOOGLE_RE.test(GOOGLE_REVIEW) ? `<div class="tr-row"><a class="tr-btn primary" href="${esc(GOOGLE_REVIEW)}" target="_blank" rel="noopener">Review us on Google</a></div>` : ""}</div>`;
  }
  function wire(box, opts, done) {
    let rating = 0;
    const send = box.querySelector("[data-send]"), err = box.querySelector("[data-err]");
    box.querySelectorAll("[data-face]").forEach((b) => b.onclick = () => {
      rating = +b.dataset.face; send.disabled = false;
      box.querySelectorAll("[data-face]").forEach((x) => x.setAttribute("aria-checked", x === b ? "true" : "false"));
    });
    send.onclick = async () => {
      if (!rating) return;
      send.disabled = true; err.hidden = true;
      try {
        await save(rating, box.querySelector("[data-note]").value.trim().slice(0, 600), opts);
        set(DONE, "1");
        done();
      } catch (_) { err.textContent = "That didn't send. Please try again in a minute."; err.hidden = false; send.disabled = false; }
    };
  }

  // Portal tab. A login that already rated this week sees the thank-you instead.
  async function mount(el, opts = {}) {
    addCss();
    let mine = false;
    try { if (opts.sb) { const { data } = await opts.sb.rpc("site_review_mine"); mine = data === true; } } catch (_) {}
    const show = (thanks) => {
      el.innerHTML = thanks ? thanksHTML() + `<div class="tr-row"><button type="button" class="tr-link" data-again>Rate again</button></div>` : formHTML(opts);
      if (thanks) el.querySelector("[data-again]").onclick = () => show(false);
      else wire(el, opts, () => show(true));
    };
    show(mine);
  }

  // Website pop-up: after 40 seconds on the page, at most once a week, never after a rating.
  function popup(opts = {}) {
    if (get(DONE) === "1") return;
    const last = +get(LAST) || 0;
    if (Date.now() - last < WEEK) return;
    setTimeout(() => {
      if (document.querySelector(".tr-pop") || document.querySelector("dialog[open]")) return;
      addCss();
      set(LAST, String(Date.now()));
      const box = document.createElement("div");
      box.className = "tr-pop"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Rate Thinkr");
      const close = () => box.remove();
      const draw = (thanks) => {
        box.innerHTML = `<button type="button" class="tr-x" aria-label="Close">×</button>` + (thanks ? thanksHTML() : formHTML({ popup: true }));
        box.querySelector(".tr-x").onclick = close;
        if (!thanks) { box.querySelector("[data-later]").onclick = close; wire(box, { role: "visitor" }, () => draw(true)); }
      };
      draw(false);
      document.body.appendChild(box);
    }, opts.delay == null ? 40000 : opts.delay);
  }

  window.ThinkrReview = { mount, popup };
})();
