// Family prices for Thinkr tutoring. One file for the site and for Netlify functions.
//
// What a family pays:
//   High school / college / graduate tutor: $55 / $70 / $80 per hour.
//   That hourly price includes a $5 Thinkr fee. After the family has paid for 10 hours,
//   the $5 drops off one-hour and longer sessions, so those hours are $50 / $65 / $75.
//   30-minute homework help: $25 / $32.50 / $37.50 plus a $2.50 fee. The $2.50 stays.
//   A package is the session price (without the per-hour fee) times the number of hours,
//   plus one $5 fee. That $5 drops after 10 paid hours.
//   "Any available tutor" is $55 to $80 an hour. The charge is the claiming tutor's rate.
//
// Tutor pay is still a share of the session price before the Thinkr fee ($50 / $65 / $75
// an hour, or the 30-minute base). The fee never comes out of tutor pay.
//
// Stripe: existing payment links are used when they charge this exact amount.
// New amounts (level-based 30-minute sessions, and hourly links where quantity is the
// number of hours at $55 / $70 / $80) come from environment variables. See pay-link.js.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ThinkrPricing = api;
})(typeof self !== "undefined" ? self : this, function () {
  const ZONE = "America/New_York";
  // Session price before the Thinkr fee. Tutor pay is a share of this.
  const BASE = { hs: 5000, college: 6500, grad: 7500, group: 3000, class: 3000 };
  // What a family pays per hour before the fee is waived. Includes the $5 fee.
  const HOURLY = { hs: 5500, college: 7000, grad: 8000 };
  // 30-minute homework help, before the $2.50 fee.
  const HALF = { hs: 2500, college: 3250, grad: 3750 };
  const HALF_FEE = 250;
  const HOUR_FEE = 500;
  const LEVELS = ["hs", "college", "grad"];
  const LEVEL_NAME = { hs: "High school", college: "College", grad: "Graduate" };
  const LEVEL_FROM_NAME = { "High school": "hs", College: "college", Graduate: "grad" };

  // Existing Stripe payment links. One hour with the fee is the current Pay link
  // ($50 + $5, $65 + $5, $75 + $5). After the fee drops, the no-fee links are $50 / $65 / $75
  // an hour and quantity is the number of hours. Packages are the session price times
  // the count, plus one $5 fee.
  const LINKS = {
    hourFee: {
      hs: "https://buy.stripe.com/eVq28r2bHapyfnebCl2cg0k",
      college: "https://buy.stripe.com/8x23cv8A5fJSejaeOx2cg0l",
      grad: "https://buy.stripe.com/fZu8wP03zeFO3Ew0XH2cg0m",
    },
    hourNoFee: {
      hs: "https://buy.stripe.com/4gM28rdUp1T27UM0XH2cg0I",
      college: "https://buy.stripe.com/8x2bJ17w1eFO5ME49T2cg0J",
      grad: "https://buy.stripe.com/00wbJ117D55e4IAgWF2cg0K",
    },
    class: "https://buy.stripe.com/3cI5kDeYt69ia2U5dX2cg05",
    pkg: {
      hs: { 5: "8x28wPg2x41afne35P2cg0z", 10: "7sYeVdeYt7dm4IAeOx2cg0A", 20: "eVq8wP03zapygri35P2cg0B" },
      college: { 5: "cNi9AT03zeFO2AsfSB2cg0C", 10: "8x29AT2bHapy3Ew35P2cg0D", 20: "6oUaEX17D41a4IAdKt2cg0E" },
      grad: { 5: "28E7sL5nT9lu1wodKt2cg0F", 10: "eVq4gz6rXeFOa2U21L2cg0G", 20: "00w4gzaId2X6eja49T2cg0H" },
    },
  };

  const money = (cents) => {
    const n = Math.round(Number(cents) || 0);
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    return sign + "$" + (abs / 100).toFixed(abs % 100 ? 2 : 0);
  };

  function levelKey(levelOrKey) {
    const s = String(levelOrKey || "");
    if (BASE[s] && s !== "group" && s !== "class") return s;
    if (LEVEL_FROM_NAME[s]) return LEVEL_FROM_NAME[s];
    const t = s.toLowerCase();
    if (t.startsWith("high school")) return "hs";
    if (t.startsWith("college")) return "college";
    if (t.startsWith("graduate")) return "grad";
    if (t.includes("class") || t.includes("group")) return "class";
    return "";
  }

  // Owed for one session (or one package of one-hour sessions).
  // minutes: 30, 60, 90, 120, 180. packageSize: 5, 10 or 20, or 0.
  // feeWaived: family has paid for 10 hours already.
  function owed({ key, minutes, feeWaived, packageSize }) {
    const k = levelKey(key);
    const mins = Number(minutes) || 60;
    const pkg = Number(packageSize) || 0;
    if (k === "class") return Math.round(BASE.class * mins / 60);
    if (!BASE[k]) return null;
    if (pkg === 5 || pkg === 10 || pkg === 20) return BASE[k] * pkg + (feeWaived ? 0 : HOUR_FEE);
    if (mins === 30) return HALF[k] + HALF_FEE;
    const rate = feeWaived ? BASE[k] : HOURLY[k];
    return Math.round(rate * mins / 60);
  }

  function priceLines(q) {
    const k = levelKey(q.key);
    const mins = Number(q.minutes) || 60;
    const total = owed(q);
    if (total == null) return { total: null, text: "" };
    if (k === "class") return { total, text: money(total) + " per student" };
    if (q.packageSize) {
      const fee = q.feeWaived ? 0 : HOUR_FEE;
      return {
        total,
        text: fee
          ? `${money(total)} for ${q.packageSize} sessions (${money(BASE[k])} an hour, plus one ${money(HOUR_FEE)} fee)`
          : `${money(total)} for ${q.packageSize} sessions (the $5 fee is off, because your family has paid for 10 hours)`,
      };
    }
    if (mins === 30) {
      return {
        total,
        text: `${money(total)} (${money(HALF[k])} for 30 minutes plus a ${money(HALF_FEE)} fee)`,
      };
    }
    const hours = mins / 60;
    if (q.feeWaived) {
      return { total, text: `${money(total)} (${money(BASE[k])} an hour, Thinkr fee off after 10 paid hours)` };
    }
    return {
      total,
      text: hours === 1
        ? `${money(total)} for 1 hour with a ${LEVEL_NAME[k].toLowerCase()} tutor`
        : `${money(total)} for ${hours} hours at ${money(HOURLY[k])} an hour`,
    };
  }

  // A payment link we already know charges this amount. Null when the owner still
  // needs to add one (see env overrides in pay-link.js).
  function knownLink(q) {
    const k = levelKey(q.key);
    const mins = Number(q.minutes) || 60;
    const pkg = Number(q.packageSize) || 0;
    if (k === "class" && mins % 60 === 0) return LINKS.class;
    if (pkg && LINKS.pkg[k] && LINKS.pkg[k][pkg] && !q.feeWaived) return "https://buy.stripe.com/" + LINKS.pkg[k][pkg];
    if (!LEVELS.includes(k)) return null;
    if (mins === 60 && !q.feeWaived && !pkg) return LINKS.hourFee[k];
    if (mins % 60 === 0 && mins >= 60 && q.feeWaived && !pkg) return LINKS.hourNoFee[k];
    return null;
  }

  function withRef(url, token) {
    if (!url) return "";
    const ref = encodeURIComponent(token || "");
    if (!ref) return url;
    return url + (url.includes("?") ? "&" : "?") + "client_reference_id=" + ref;
  }

  function etParts(date) {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    const o = {};
    fmt.formatToParts(date).forEach((p) => { o[p.type] = p.value; });
    return o;
  }

  // A wall-clock date and time in Eastern time, as a UTC Date.
  function wallToUtc(ymd, hm) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ""));
    const t = /^(\d{1,2}):(\d{2})$/.exec(String(hm || ""));
    if (!m || !t) return null;
    const Y = +m[1], M = +m[2], D = +m[3], h = +t[1], mi = +t[2];
    if (M < 1 || M > 12 || D < 1 || D > 31 || h > 23 || mi > 59) return null;
    let utc = Date.UTC(Y, M - 1, D, h, mi);
    for (let i = 0; i < 4; i++) {
      const p = etParts(new Date(utc));
      const got = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
      const want = Date.UTC(Y, M - 1, D, h, mi);
      if (got === want) break;
      utc += want - got;
    }
    const out = new Date(utc);
    const check = etParts(out);
    if (+check.year !== Y || +check.month !== M || +check.day !== D || +check.hour !== h || +check.minute !== mi) return null;
    return out;
  }

  function formatEt(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d)) return "";
    const day = d.toLocaleDateString("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric" });
    const time = d.toLocaleTimeString("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
    return day + ", " + time + " ET";
  }

  function formatEtLong(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d)) return "";
    const day = d.toLocaleDateString("en-US", { timeZone: ZONE, weekday: "long", month: "long", day: "numeric" });
    const time = d.toLocaleTimeString("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });
    return day + " at " + time + " Eastern time";
  }

  function slotsText(isos) {
    return (isos || []).map(formatEt).filter(Boolean).join("; ");
  }

  // Common gaps when someone paid a lower level than the tutor who claimed.
  const DIFF_CENTS = [1500, 2500, 1000, 500, 1500];

  return {
    ZONE, BASE, HOURLY, HALF, HALF_FEE, HOUR_FEE, LEVELS, LEVEL_NAME, LINKS, DIFF_CENTS,
    money, levelKey, owed, priceLines, knownLink, withRef, wallToUtc, formatEt, formatEtLong, slotsText, etParts,
  };
});
