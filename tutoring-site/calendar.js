// Calendar and time picker for the booking form.
// Families pick one or more exact dates and a start time. Every time is Eastern
// (America/New_York), including on a phone set to another time zone. Past times are refused.
(function (root) {
  const P = root.ThinkrPricing;
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(y, m, d) { return y + "-" + pad(m) + "-" + pad(d); }
  function todayEt() {
    const p = P.etParts(new Date());
    return { y: +p.year, m: +p.month, d: +p.day };
  }

  function times() {
    const out = [];
    for (let h = 8; h <= 21; h++) {
      for (const mi of [0, 30]) {
        if (h === 21 && mi > 0) break;
        const labelH = ((h + 11) % 12) + 1;
        const ap = h < 12 ? "AM" : "PM";
        out.push({ value: pad(h) + ":" + pad(mi), label: labelH + ":" + pad(mi) + " " + ap });
      }
    }
    return out;
  }
  const TIMES = times();

  function mount(opts) {
    const host = opts.host;
    const slots = [];
    let view = todayEt();
    view.d = 1;
    let open = false;
    let picked = null;
    let timeVal = "16:00";

    host.innerHTML = `
      <div class="whenfield">
        <button type="button" class="whenopen" id="${opts.id}-open" aria-haspopup="dialog" aria-expanded="false">
          <span class="whenopen-k" id="${opts.id}-label">Choose dates and times</span>
          <span class="whenopen-v" id="${opts.id}-sum">Tap to open the calendar</span>
        </button>
        <ul class="whenlist" id="${opts.id}-list" hidden></ul>
        <p class="hint whenhint">Times are Eastern time. Add every day you can meet, with the start time for each.</p>
      </div>
      <div class="whendialog" id="${opts.id}-dialog" hidden role="dialog" aria-modal="true" aria-labelledby="${opts.id}-title">
        <div class="whenpanel">
          <div class="whenhead">
            <h3 id="${opts.id}-title">Choose a date and start time</h3>
            <button type="button" class="whenx" data-close aria-label="Close">Close</button>
          </div>
          <div class="whenmonth">
            <button type="button" class="whenstep" data-prev aria-label="Previous month">‹</button>
            <strong data-month></strong>
            <button type="button" class="whenstep" data-next aria-label="Next month">›</button>
          </div>
          <div class="whenweek">${WEEKDAYS.map((d) => `<span>${d}</span>`).join("")}</div>
          <div class="whendays" data-days></div>
          <label class="whentime">Start time, Eastern
            <select data-time>${TIMES.map((t) => `<option value="${t.value}" ${t.value === timeVal ? "selected" : ""}>${t.label}</option>`).join("")}</select>
          </label>
          <p class="whenerr" data-err hidden></p>
          <div class="whenactions">
            <button type="button" class="btn primary" data-add>Add this time</button>
            <button type="button" class="btn" data-done>Done</button>
          </div>
        </div>
      </div>`;

    const dialog = host.querySelector(".whendialog");
    const openBtn = host.querySelector(".whenopen");
    const sum = host.querySelector(".whenopen-v");
    const list = host.querySelector(".whenlist");
    const daysEl = host.querySelector("[data-days]");
    const monthEl = host.querySelector("[data-month]");
    const errEl = host.querySelector("[data-err]");
    const timeSel = host.querySelector("[data-time]");

    function showErr(msg) {
      errEl.hidden = !msg;
      errEl.textContent = msg || "";
    }

    function draw() {
      monthEl.textContent = MONTHS[view.m - 1] + " " + view.y;
      const first = new Date(view.y, view.m - 1, 1).getDay();
      const count = new Date(view.y, view.m, 0).getDate();
      const now = todayEt();
      let html = "";
      for (let i = 0; i < first; i++) html += `<span class="blank"></span>`;
      for (let d = 1; d <= count; d++) {
        const past = view.y < now.y || (view.y === now.y && view.m < now.m) || (view.y === now.y && view.m === now.m && d < now.d);
        const on = picked && picked.y === view.y && picked.m === view.m && picked.d === d;
        html += `<button type="button" class="day${on ? " on" : ""}" data-d="${d}" ${past ? "disabled" : ""}>${d}</button>`;
      }
      daysEl.innerHTML = html;
      daysEl.querySelectorAll(".day").forEach((b) => {
        b.onclick = () => { picked = { y: view.y, m: view.m, d: +b.dataset.d }; showErr(""); draw(); };
      });
    }

    function renderList() {
      if (!slots.length) {
        list.hidden = true;
        list.innerHTML = "";
        sum.textContent = "Tap to open the calendar";
        openBtn.setAttribute("aria-expanded", open ? "true" : "false");
        sync();
        return;
      }
      list.hidden = false;
      list.innerHTML = slots.map((s, i) => `<li><span>${P.formatEt(s.at)}</span><button type="button" data-rm="${i}">Remove</button></li>`).join("");
      sum.textContent = slots.length === 1 ? P.formatEt(slots[0].at) : slots.length + " times chosen";
      list.querySelectorAll("[data-rm]").forEach((b) => {
        b.onclick = () => { slots.splice(+b.dataset.rm, 1); renderList(); };
      });
      sync();
    }

    function sync() {
      const isos = slots.map((s) => s.at.toISOString());
      if (opts.onChange) opts.onChange({ slots: isos, text: P.slotsText(isos) });
    }

    function setOpen(v) {
      open = v;
      dialog.hidden = !v;
      openBtn.setAttribute("aria-expanded", v ? "true" : "false");
      if (v) {
        showErr("");
        draw();
        const close = dialog.querySelector("[data-close]");
        if (close) close.focus();
      }
    }

    openBtn.onclick = () => setOpen(true);
    dialog.querySelector("[data-close]").onclick = () => setOpen(false);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) setOpen(false); });
    dialog.querySelector("[data-prev]").onclick = () => {
      view.m -= 1;
      if (view.m < 1) { view.m = 12; view.y -= 1; }
      draw();
    };
    dialog.querySelector("[data-next]").onclick = () => {
      view.m += 1;
      if (view.m > 12) { view.m = 1; view.y += 1; }
      draw();
    };
    timeSel.onchange = () => { timeVal = timeSel.value; };
    dialog.querySelector("[data-add]").onclick = () => {
      if (!picked) { showErr("Choose a date on the calendar first."); return; }
      const at = P.wallToUtc(ymd(picked.y, picked.m, picked.d), timeSel.value);
      if (!at) { showErr("That time did not work. Please choose another."); return; }
      if (at.getTime() <= Date.now()) { showErr("That time has already passed. Choose a later time."); return; }
      if (slots.some((s) => s.at.getTime() === at.getTime())) { showErr("That date and time is already on your list."); return; }
      if (slots.length >= 8) { showErr("Eight times is the most we can take on one request."); return; }
      slots.push({ at });
      slots.sort((a, b) => a.at - b.at);
      showErr("");
      renderList();
    };
    dialog.querySelector("[data-done]").onclick = () => setOpen(false);
    document.addEventListener("keydown", (e) => { if (open && e.key === "Escape") setOpen(false); });

    draw();
    return {
      open: () => setOpen(true),
      count: () => slots.length,
      isos: () => slots.map((s) => s.at.toISOString()),
    };
  }

  root.ThinkrCalendar = { mount };
})(typeof self !== "undefined" ? self : this);
