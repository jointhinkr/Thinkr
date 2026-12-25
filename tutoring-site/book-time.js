/* Exact session times for Book a tutor. All times are America/New_York.
   The family picks one or more days and a start time. Nothing here charges a card. */
(function () {
  var TZ = "America/New_York";
  var SLOTS = [];
  var view = null;
  var picked = null;

  function pad(n) { return String(n).padStart(2, "0"); }

  function nyParts(date) {
    var fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
    var p = {};
    fmt.formatToParts(date).forEach(function (x) { p[x.type] = x.value; });
    return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute };
  }

  function nyToUtc(dateStr, timeStr) {
    var a = dateStr.split("-").map(Number), b = timeStr.split(":").map(Number);
    var y = a[0], mo = a[1], d = a[2], hh = b[0], mm = b[1];
    if ([y, mo, d, hh, mm].some(function (n) { return !isFinite(n); })) return null;
    var want = Date.UTC(y, mo - 1, d, hh, mm);
    var utc = want;
    for (var i = 0; i < 4; i++) {
      var shownP = nyParts(new Date(utc));
      var shown = Date.UTC(shownP.y, shownP.m - 1, shownP.d, shownP.hh, shownP.mm);
      var next = utc + (want - shown);
      if (next === utc) break;
      utc = next;
    }
    return new Date(utc).toISOString();
  }

  function todayNY() {
    var p = nyParts(new Date());
    return p.y + "-" + pad(p.m) + "-" + pad(p.d);
  }

  function addMonths(y, m, delta) {
    var dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1 };
  }

  function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  // Sunday = 0, for the calendar grid, using the NY calendar date.
  function weekday(y, m, d) {
    var iso = nyToUtc(y + "-" + pad(m) + "-" + pad(d), "12:00");
    var name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(new Date(iso));
    return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[name];
  }

  function whenText(iso) {
    var d = new Date(iso);
    var tz = { timeZone: TZ };
    return d.toLocaleDateString("en-US", Object.assign({ weekday: "short", month: "short", day: "numeric" }, tz))
      + ", " + d.toLocaleTimeString("en-US", Object.assign({ hour: "numeric", minute: "2-digit" }, tz))
      + " ET";
  }

  function selectedKey() { return picked ? picked.y + "-" + pad(picked.m) + "-" + pad(picked.d) : ""; }

  function render() {
    var grid = document.getElementById("bk-cal-grid");
    var label = document.getElementById("bk-cal-label");
    if (!grid || !view) return;
    var names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    label.textContent = names[view.m - 1] + " " + view.y;
    var today = todayNY();
    var have = {};
    SLOTS.forEach(function (s) {
      var p = nyParts(new Date(s.start));
      have[p.y + "-" + pad(p.m) + "-" + pad(p.d)] = 1;
    });
    var html = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(function (n) {
      return '<span class="bkcal-dow">' + n + "</span>";
    }).join("");
    var lead = weekday(view.y, view.m, 1);
    for (var i = 0; i < lead; i++) html += '<span class="bkcal-empty"></span>';
    var n = daysInMonth(view.y, view.m);
    for (var day = 1; day <= n; day++) {
      var key = view.y + "-" + pad(view.m) + "-" + pad(day);
      var past = key < today;
      var cls = "bkcal-day" + (past ? " is-past" : "") + (key === selectedKey() ? " is-on" : "") + (have[key] ? " has" : "");
      html += '<button type="button" class="' + cls + '" data-day="' + key + '"' + (past ? " disabled" : "") + ">" + day + "</button>";
    }
    grid.innerHTML = html;
    grid.querySelectorAll("[data-day]").forEach(function (b) {
      b.addEventListener("click", function () {
        var bits = b.dataset.day.split("-").map(Number);
        picked = { y: bits[0], m: bits[1], d: bits[2] };
        render();
      });
    });
    renderList();
  }

  function renderList() {
    var ul = document.getElementById("bk-cal-list");
    var err = document.getElementById("bk-cal-err");
    if (!ul) return;
    if (!SLOTS.length) {
      ul.innerHTML = '<li class="muted">No times yet. Pick a day and a start time, then tap Add this time.</li>';
      return;
    }
    ul.innerHTML = SLOTS.map(function (s, i) {
      return '<li><span>' + whenText(s.start) + "</span> <button type=\"button\" data-rm=\"" + i + "\">Remove</button></li>";
    }).join("");
    ul.querySelectorAll("[data-rm]").forEach(function (b) {
      b.addEventListener("click", function () {
        SLOTS.splice(+b.dataset.rm, 1);
        if (err) err.hidden = true;
        render();
      });
    });
  }

  function minutes() {
    var h = document.getElementById("bk-hours");
    if (!h) return 60;
    if (h.value === "0.5") return 30;
    var n = parseInt(h.value, 10);
    return n > 0 ? n * 60 : 60;
  }

  function showErr(msg) {
    var err = document.getElementById("bk-cal-err");
    if (!err) return;
    err.textContent = msg;
    err.hidden = !msg;
  }

  function addSlot() {
    if (!picked) { showErr("Pick a day on the calendar first."); return; }
    var time = document.getElementById("bk-cal-time").value;
    var key = picked.y + "-" + pad(picked.m) + "-" + pad(picked.d);
    var iso = nyToUtc(key, time);
    if (!iso) { showErr("Pick a start time."); return; }
    if (new Date(iso).getTime() <= Date.now()) { showErr("That time has already passed. Pick a later time. Times are Eastern time."); return; }
    if (new Date(iso).getTime() > Date.now() + 120 * 86400000) { showErr("Pick a time in the next 4 months."); return; }
    if (SLOTS.some(function (s) { return s.start === iso; })) { showErr("That time is already on your list."); return; }
    if (SLOTS.length >= 6) { showErr("You can add up to 6 times. Remove one to add another."); return; }
    var test = document.getElementById("bk-test");
    if (test && test.value && key > test.value) { showErr("Pick a session on or before the test date."); return; }
    SLOTS.push({ start: iso, minutes: minutes() });
    SLOTS.sort(function (a, b) { return a.start < b.start ? -1 : 1; });
    showErr("");
    render();
  }

  function fillTimes() {
    var sel = document.getElementById("bk-cal-time");
    if (!sel || sel.options.length) return;
    for (var h = 7; h <= 21; h++) {
      for (var m = 0; m < 60; m += 15) {
        if (h === 21 && m > 0) break;
        var v = pad(h) + ":" + pad(m);
        var label = new Date(nyToUtc("2026-06-15", v)).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
        var o = document.createElement("option");
        o.value = v;
        o.textContent = label;
        if (v === "16:00") o.selected = true;
        sel.appendChild(o);
      }
    }
  }

  function init() {
    var wrap = document.getElementById("bk-cal");
    if (!wrap) return;
    fillTimes();
    var now = nyParts(new Date());
    view = { y: now.y, m: now.m };
    document.getElementById("bk-cal-prev").addEventListener("click", function () {
      view = addMonths(view.y, view.m, -1);
      render();
    });
    document.getElementById("bk-cal-next").addEventListener("click", function () {
      view = addMonths(view.y, view.m, 1);
      render();
    });
    document.getElementById("bk-cal-add").addEventListener("click", addSlot);
    var hours = document.getElementById("bk-hours");
    if (hours) hours.addEventListener("change", function () {
      var m = minutes();
      SLOTS.forEach(function (s) { s.minutes = m; });
    });
    render();
    if (/[?&]preview=book/.test(location.search)) {
      var ahead = new Date(Date.now() + 3 * 86400000);
      var p = nyParts(ahead);
      picked = { y: p.y, m: p.m, d: p.d };
      view = { y: p.y, m: p.m };
      var time = document.getElementById("bk-cal-time");
      if (time) time.value = "16:00";
      addSlot();
    }
  }

  window.ThinkrBookTime = {
    slots: function () { return SLOTS.slice(); },
    error: function (direct) {
      if (direct && !SLOTS.length) return "Add the day and start time you need. Times are Eastern time.";
      for (var i = 0; i < SLOTS.length; i++) {
        if (new Date(SLOTS[i].start).getTime() <= Date.now()) return "One of the times has already passed. Remove it and add a later time.";
      }
      return "";
    },
    fill: function () {
      var avail = document.getElementById("rq-avail");
      var pref = document.getElementById("bk-ptime");
      var want = document.getElementById("bk-wantat");
      var hidden = document.getElementById("bk-slots");
      var blob = SLOTS.length ? "S:" + SLOTS.map(function (s) {
        return s.start.replace(/\.\d{3}Z$/, "Z") + "/" + s.minutes;
      }).join(",") : "";
      if (avail && blob) avail.value = blob;
      if (pref) pref.value = SLOTS.map(function (s) { return whenText(s.start); }).join("; ").slice(0, 500);
      if (want) want.value = SLOTS.length ? SLOTS[0].start : "";
      if (hidden) hidden.value = JSON.stringify(SLOTS);
      var slotsField = document.getElementById("bk-slotsv");
      if (slotsField) {
        slotsField.value = SLOTS.length > 1 ? JSON.stringify(SLOTS.map(function (s) {
          return { at: s.start, label: whenText(s.start) };
        })) : "";
      }
      var wantTime = document.getElementById("bk-want");
      if (wantTime && SLOTS.length) wantTime.value = SLOTS[0].start;
    },
    human: function () { return SLOTS.map(function (s) { return whenText(s.start); }).join("; "); }
  };

  if (document.getElementById("bk-cal")) init();
  else document.addEventListener("DOMContentLoaded", init);
})();
