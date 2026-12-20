// Thinkr chat between a student (or parent) and their tutor, for one paid session (Dec 5, 2026).
// Used by the family page (with the family page link) and the portal's Messages tab (signed in).
// Shows the session's Google Meet link pinned at the top, messages and shared files, a read-only view for
// parents of under-18 students who sign in with their own email, and Admin moderation (hide or show a
// message, confirm or dismiss an AI flag, pause or close the chat). The database decides who sees what.
(function () {
  const FILE_FN = "/.netlify/functions/chat-file";
  const MOD_FN = "/.netlify/functions/chat-moderate-now";
  const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.docx,.pptx";
  const MAX = 4 * 1024 * 1024;
  // Thinkr's Google review link (Cami pastes it from the Business Profile). Empty: the Google button stays hidden.
  const GOOGLE_REVIEW = "https://g.page/r/CRr1alS5YFR2EBI/review";
  const GOOGLE_RE = /^https:\/\/(g\.page\/r\/[A-Za-z0-9_-]+(\/review)?|search\.google\.com\/local\/writereview\?placeid=[A-Za-z0-9_-]+)$/;

  const css = `
.tc-pin{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;border:1.5px solid var(--pen);border-radius:14px;background:var(--paper-2);margin:0 0 12px}
.tc-pin strong{display:block}
.tc-when{font-size:.88rem;color:var(--ink-2)}
.tc-note{font-size:.92rem;padding:10px 12px;border-radius:12px;background:var(--paper-2);border:1px solid var(--rule);margin:0 0 12px}
.tc-rec{border-color:var(--warn,#c2410c)}
.tc-review{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.tc-state{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 12px;font-size:.92rem}
.cmsg.held{border-style:dashed;border-color:var(--warn)}
.cmsg.hid{opacity:.72;border-style:dashed}
.tc-file{all:unset;cursor:pointer;display:grid;gap:2px;margin-top:6px;padding:8px 10px;border:1px solid var(--rule);border-radius:10px;background:var(--paper);max-width:100%;box-sizing:border-box}
.tc-file:focus-visible{outline:3px solid var(--pen)}
.tc-fname{font-weight:600;overflow-wrap:anywhere}
.tc-fmeta{font-size:.8rem;color:var(--ink-2)}
.tc-warn{font-size:.85rem;color:var(--warn);margin-top:4px}
.tc-mail{font-size:.8rem;color:var(--ink-2);margin-top:4px}
.tc-adm{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.tc-adm .btn{font-size:.8rem;padding:4px 10px}
.tc-form{flex-wrap:wrap}
.tc-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tc-attach{cursor:pointer}
.tc-chosen{margin:8px 0 0;font-size:.9rem;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tc-chosen button{all:unset;cursor:pointer;color:var(--pen);text-decoration:underline;font-size:.88rem}
.tc-foot{margin:8px 0 0;font-size:.85rem}`;
  function addCss() {
    if (document.getElementById("tc-css")) return;
    const s = document.createElement("style"); s.id = "tc-css"; s.textContent = css; document.head.appendChild(s);
  }
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const when = (iso) => { const d = new Date(iso); return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + ", " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
  const sessionWhen = (iso) => { const d = new Date(iso); return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) + " at " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); };
  const size = (n) => !n ? "" : n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1024 / 1024).toFixed(1) + " MB";
  const kindText = (k) => /pdf/.test(k || "") ? "PDF" : /^image\//.test(k || "") ? "Photo" : /word/.test(k || "") ? "Word" : /presentation/.test(k || "") ? "PowerPoint" : /text/.test(k || "") ? "Text" : "File";

  function nameOf(c, m) {
    if (m.mine) return "You";
    if (m.sender === "admin") return "Thinkr team";
    if (m.sender === "tutor") return c.tutor_name || "Tutor";
    if (m.who === "student") return c.student_name || "Student";
    return c.student_name ? c.student_name + "'s parent" : "Parent";
  }

  function msgHTML(c, m, admin, tok) {
    const showBody = !(m.file && m.body === m.file.name);
    const notes = [];
    if (m.blocked) notes.push(`<div class="cnote">${admin && !m.mine ? "Blocked" : "Not sent"}: it looked like ${esc(m.reason || "contact info")}. Thinkr chat doesn't allow contact info, links or outside payment apps.</div>`);
    if (m.held) notes.push(admin ? `<div class="tc-warn">AI flag: ${esc(m.ai_flag || "flagged")}. Hidden until you decide.</div>` : `<div class="tc-warn">The Thinkr team is checking this message before it's delivered.</div>`);
    else if (m.hidden) notes.push(admin ? `<div class="tc-warn">Hidden from the chat${m.ai_flag ? `. AI flag: ${esc(m.ai_flag)}` : ""}.</div>` : `<div class="tc-warn">Removed by the Thinkr team.</div>`);
    else if (admin && m.flag_status === "dismissed") notes.push(`<div class="tc-fmeta">AI flag dismissed${m.ai_flag ? `: ${esc(m.ai_flag)}` : ""}.</div>`);
    // Dec 14 (Cami, "Add the tag"): the tutor sees whether Thinkr is emailing their message. Only a status, never an address.
    if (m.email) notes.push(`<div class="tc-mail">${m.email === "sent" ? "Emailed ✓" : m.email === "stopped" ? "Not emailed" : "Email going out"}</div>`);
    let ctl = "";
    if (admin && !m.blocked) {
      ctl = m.held ? `<button type="button" class="btn small" data-mod="confirm">Confirm flag</button><button type="button" class="btn small" data-mod="dismiss">Dismiss flag</button>`
        : m.hidden ? `<button type="button" class="btn small" data-mod="show">Show again</button>`
        : `<button type="button" class="btn small" data-mod="hide">Hide</button>`;
      ctl = `<div class="tc-adm">${ctl}</div>`;
    }
    // Dec 15 (Cami): the review nudge Thinkr posts after a session. Only the family's own chat gets the buttons.
    if (m.kind === "review" && m.sender === "admin" && !admin && /^[0-9a-f]{48}$/.test(tok || "")) {
      const rate = "/family/#" + tok;
      notes.push(`<div class="tc-review"><a class="btn primary small" href="${esc(rate)}" data-rate>Rate your session</a>${GOOGLE_RE.test(GOOGLE_REVIEW) ? `<a class="btn small" href="${esc(GOOGLE_REVIEW)}" target="_blank" rel="noopener">Review us on Google</a>` : ""}</div>`);
    }
    return `<div class="cmsg ${m.mine ? "mine" : ""} ${m.blocked ? "blocked" : ""} ${m.sender === "admin" ? "team" : ""} ${m.held ? "held" : ""} ${m.hidden ? "hid" : ""}" data-id="${esc(m.id)}">
      <div class="cmeta">${esc(nameOf(c, m))} · ${esc(when(m.at))}</div>
      ${showBody ? `<div class="cbody">${esc(m.body)}</div>` : ""}
      ${m.file ? `<button type="button" class="tc-file" data-file="${esc(m.id)}"><span class="tc-fname">${esc(m.file.name || "File")}</span><span class="tc-fmeta">${esc(kindText(m.file.kind))}${m.file.size ? " · " + esc(size(m.file.size)) : ""} · Open</span></button>` : ""}
      ${notes.join("")}${ctl}
    </div>`;
  }

  // Tutors always see a reminder to record (Dec 7, 2026, Cami: "always in the chat ... to record the session").
  const RECORD_TIP = `<div class="tc-note tc-rec"><strong>Record every session.</strong> Once you're in Meet, check for the red recording dot at the top. If it isn't there, start it yourself: on a computer, click Activities (or Meeting tools) at the bottom right, then Recording, then Start recording. If you can't find it, call or text Thinkr at (786) 828-4283 before you start teaching.</div>`;

  function pinHTML(c) {
    return (c.side === "tutor" ? RECORD_TIP : "") + pinOnly(c);
  }

  function pinOnly(c) {
    const future = c.session_start && new Date(c.session_start) > new Date(Date.now() - 3 * 3600000);
    if (c.meet_link) return `<div class="tc-pin"><div><strong>Google Meet for your session</strong>${future ? `<span class="tc-when">${esc(sessionWhen(c.session_start))}</span>` : `<span class="tc-when">Same link for this session</span>`}</div>
      <a class="btn primary small" href="${esc(c.meet_link)}" target="_blank" rel="noopener">Join Google Meet</a></div>`;
    if (c.needs === "payment") return `<p class="tc-note">The chat and the Google Meet link open once the family pays for the session.</p>`;
    return `<p class="tc-note">Thinkr makes the Google Meet link and pins it here before the session.</p>`;
  }

  function threadHTML(c, admin, tok) {
    const other = c.side === "tutor" ? (c.student_name || "your student") : (c.tutor_name || "your tutor");
    const msgs = (c.messages || []).map((m) => msgHTML(c, m, admin, tok)).join("");
    const notes = [];
    if (admin) {
      const st = c.state || "open";
      notes.push(`<div class="tc-state"><span>This chat is <strong>${st}</strong>.</span>
        ${st !== "open" ? `<button type="button" class="btn small" data-state="open">Reopen</button>` : ""}
        ${st !== "paused" ? `<button type="button" class="btn small" data-state="paused">Pause</button>` : ""}
        ${st !== "closed" ? `<button type="button" class="btn small" data-state="closed">Close</button>` : ""}</div>`);
    } else if (c.state === "paused") notes.push(`<p class="tc-note">The Thinkr team paused this chat for now. You can still read it.</p>`);
    else if (c.state === "closed") notes.push(`<p class="tc-note">The Thinkr team closed this chat. You can still read it.</p>`);
    else if (c.needs === "agreement") notes.push(`<p class="tc-note">Sign the family agreement on this page to send messages.</p>`);
    else if (!c.can_write && c.side === "family" && c.paid) notes.push(`<p class="tc-note">You can read this chat. ${esc(c.student_name || "Your student")} and ${esc(c.tutor_name || "the tutor")} send the messages here.</p>`);
    const form = c.can_write ? `<form class="chatform tc-form" autocomplete="off">
        <label class="sr" for="chatIn">Message</label>
        <textarea id="chatIn" name="body" rows="2" maxlength="2000" placeholder="${admin ? "Write as the Thinkr team" : "Write a message"}"></textarea>
        <div class="tc-actions">
          <label class="btn small tc-attach">Add a file<input type="file" accept="${ACCEPT}" hidden></label>
          ${c.role === "tutor" ? `<label class="tc-email" style="display:inline-flex;gap:6px;align-items:center;font-size:.88rem"><input type="checkbox" name="alsoemail"> Also email it to ${esc(other)}</label>` : ""}
          <button class="btn primary small" type="submit">Send</button>
        </div>
      </form>
      <p class="tc-chosen" hidden><span></span><button type="button">Remove</button></p>
      <p class="msg bad chaterr" hidden style="margin:8px 0 0"></p>` : `<p class="msg bad chaterr" hidden style="margin:8px 0 0"></p>`;
    return `${pinHTML(c)}${notes.join("")}
      <div class="chatlog" aria-live="polite">${msgs || `<p class="muted" style="margin:0">No messages yet.${c.can_write ? ` Say hi to ${esc(other)}!` : ""}</p>`}</div>
      ${form}
      <p class="muted tc-foot">${c.side === "family" && c.can_write ? "Share notes, practice tests or homework here so your tutor can get ready. " : c.side === "tutor" ? "Share notes or practice problems here. " : ""}Files can be PDFs, photos, Word, PowerPoint or text, up to 4 MB. Messages and files stay in Thinkr. Phone numbers, emails, links and social media handles are blocked, and the Thinkr team can read every chat.</p>`;
  }

  function readBase64(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  }

  const emailPick = new Map(); // chat -> "Also email it" ticked, kept while the page is open
  // opts: { sb, request, token, admin, isActive(), header(c) -> html, onData(c) }
  function mount(box, opts) {
    addCss();
    let timer = null, sig = "", dead = false, file = null;
    let keepErr = "";
    const chatKey = opts.token || opts.request || "";
    const target = { p_request: opts.token ? null : opts.request, p_token: opts.token || null };
    async function authHeader() {
      try { const s = await opts.sb.auth.getSession(); const t = s && s.data && s.data.session && s.data.session.access_token; return t ? { Authorization: "Bearer " + t } : {}; } catch (_) { return {}; }
    }
    const ping = () => { try { fetch(MOD_FN, { method: "POST", keepalive: true }).catch(() => {}); } catch (_) {} };
    async function post(body) {
      const res = await fetch(FILE_FN, { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeader()) }, body: JSON.stringify({ ...body, token: target.p_token, request_id: target.p_request }) });
      try { return await res.json(); } catch (_) { return null; }
    }
    const active = () => !dead && (!opts.isActive || opts.isActive()) && document.body.contains(box);

    async function load() {
      clearTimeout(timer);
      if (!active()) return;
      const { data, error } = await opts.sb.rpc("portal_chat_messages2", target);
      if (!active()) return;
      if (!error && !data && opts.onClosed) { sig = ""; opts.onClosed(); schedule(); return; }
      if (error || !data) { if (!sig) box.innerHTML = `<p class="muted" style="margin:0">This chat didn't load. Reload the page in a minute.</p>`; schedule(); return; }
      if (opts.onData) opts.onData(data);
      const s = JSON.stringify([data.state, data.can_write, data.meet_link, data.needs, (data.messages || []).map((m) => [m.id, m.blocked, m.held, m.hidden, m.flag_status, m.email])]);
      if (s !== sig) draw(data, s);
      schedule();
    }
    function schedule() { timer = setTimeout(() => { if (!active()) return; if (document.hidden) { timer = setTimeout(load, 15000); } else load(); }, 15000); }

    function draw(c, s) {
      const old = box.querySelector("textarea"), draft = old ? old.value : "";
      const focused = document.activeElement && document.activeElement.id === "chatIn";
      const oldLog = box.querySelector(".chatlog");
      const atBottom = !oldLog || oldLog.scrollHeight - oldLog.scrollTop - oldLog.clientHeight < 60;
      box.innerHTML = (opts.header ? opts.header(c) : "") + threadHTML(c, !!opts.admin && c.role === "admin", opts.token);
      sig = s;
      const log = box.querySelector(".chatlog"); if (atBottom) log.scrollTop = log.scrollHeight;
      const err = box.querySelector(".chaterr");
      const fail = (m) => { err.textContent = m; err.hidden = false; };
      // On the family page itself, the rate button scrolls to the rating box instead of reloading.
      box.querySelectorAll("[data-rate]").forEach((a) => a.onclick = (e) => {
        const r = document.getElementById("rate");
        if (location.pathname.startsWith("/family") && r && !r.hidden) { e.preventDefault(); r.scrollIntoView({ behavior: "smooth", block: "start" }); }
      });
      box.querySelectorAll("[data-file]").forEach((b) => b.onclick = async () => {
        err.hidden = true;
        const w = window.open("", "_blank");
        const out = await post({ action: "open", id: +b.dataset.file });
        if (out && out.ok && out.url) { if (w) w.location = out.url; else location.href = out.url; }
        else { if (w) w.close(); fail((out && out.error) || "That file didn't open. Try again."); }
      });
      box.querySelectorAll("[data-mod]").forEach((b) => b.onclick = async () => {
        b.disabled = true;
        const id = +b.closest("[data-id]").dataset.id;
        const { error } = await opts.sb.rpc("portal_chat_moderate", { p_id: id, p_action: b.dataset.mod });
        if (error) { b.disabled = false; return fail(error.message || "That didn't save."); }
        sig = ""; load();
      });
      box.querySelectorAll("[data-state]").forEach((b) => b.onclick = async () => {
        b.disabled = true;
        const { error } = await opts.sb.rpc("portal_chat_set_state", { p_request: c.request_id, p_state: b.dataset.state });
        if (error) { b.disabled = false; return fail(error.message || "That didn't save."); }
        sig = ""; load();
      });
      const f = box.querySelector(".chatform"); if (!f) return;
      const ta = f.querySelector("textarea"); ta.value = draft; if (focused) ta.focus();
      // Dec 14: the "Also email it" tick used to drop whenever the chat refreshed, so a message went without the email.
      const em = f.querySelector('input[name="alsoemail"]');
      if (em) { em.checked = !!emailPick.get(chatKey); em.onchange = () => emailPick.set(chatKey, em.checked); }
      if (keepErr) { fail(keepErr); keepErr = ""; }
      const input = f.querySelector('input[type="file"]'), chosen = box.querySelector(".tc-chosen");
      const showChosen = () => { chosen.hidden = !file; if (file) chosen.querySelector("span").textContent = "File: " + file.name + " (" + size(file.size) + ")"; };
      showChosen();
      input.onchange = () => {
        err.hidden = true;
        const fl = input.files && input.files[0]; input.value = "";
        if (!fl) return;
        if (fl.size > MAX) { file = null; showChosen(); return fail("Files can be up to 4 MB."); }
        if (!/\.(pdf|png|jpe?g|webp|gif|txt|docx|pptx)$/i.test(fl.name)) { file = null; showChosen(); return fail("Send a PDF, a photo (JPG, PNG, WebP or GIF), a Word or PowerPoint file, or a text file."); }
        file = fl; showChosen();
      };
      chosen.querySelector("button").onclick = () => { file = null; showChosen(); };
      f.onsubmit = async (ev) => {
        ev.preventDefault(); err.hidden = true;
        const body = ta.value.trim(); if (!body && !file) return;
        const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = file ? "Sending file…" : "Sending…";
        // Dec 14 (Cami, "Build the fix"): the email choice goes with the message in one step.
        const wantEmail = !!(em && (em.checked || emailPick.get(chatKey)));
        let out = null;
        try {
          if (file) out = await post({ action: "upload", name: file.name, data: await readBase64(file), body, email: wantEmail });
          else { const r = await opts.sb.rpc("portal_chat_send3", { ...target, p_body: body, p_file: null, p_email: wantEmail }); out = r.error ? null : r.data; }
        } catch (_) { out = null; }
        btn.disabled = false; btn.textContent = "Send";
        if (!out) return fail("That didn't send. Try again in a minute.");
        if (out.error) return fail(out.error);
        emailPick.set(chatKey, false);
        // Thinkr emails it to the student and family once the chat check passes. The tutor never sees their address.
        if (wantEmail && !out.blocked && out.email !== true) keepErr = "Your message is in the chat, but the email didn't get set up. Send it again with the box ticked.";
        ta.value = ""; file = null; showChosen();
        if (!out.blocked) ping();
        sig = ""; load();
      };
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) f.requestSubmit(); });
    }

    load();
    return { stop() { dead = true; clearTimeout(timer); }, reload() { sig = ""; load(); } };
  }

  window.ThinkrChat = { mount, threadHTML, esc };
})();
