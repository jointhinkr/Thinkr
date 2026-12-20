// Family prices for thinkr.social (claim-then-pay).
//
// Displayed rates stay $50 / $65 / $75 an hour plus a $5 Thinkr fee per session.
// The family is charged the rate plus that fee: $55 / $70 / $80 for a one-hour session.
// The fee is once per session, not once per hour. A 2-hour high school session is $105.
// After 10 paid hours the $5 comes off, so those hours are $50 / $65 / $75.
// A package is the hourly rate times the sessions, plus one $5 fee. That $5 comes off after 10 paid hours.
// 30-minute homework help is $30 plus a $3 fee, so $33, matching the price shown on the site. The fee is never waived.
// "Any available tutor" is not a price. The family pays the claiming tutor's rate plus the fee.
//
// Tutor pay stays a percent of the $50 / $65 / $75 base. The $5 fee stays with Thinkr.
// Homework tutor pay is 70% of the $30, not of the $3 fee.

const HOURLY = { hs: 5000, college: 6500, grad: 7500 };
const LOYAL_HOURLY = HOURLY;
const SESSION_FEE = 500;
const HW_PRICE = 3000;
const HW_FEE = 300;
const PKG_FEE = 500;
const LOYAL_HOURS = 10;
const LEVEL_NAME = { hs: "high school", college: "college", grad: "graduate" };

const money = (cents) => {
  const n = Math.round(Number(cents) || 0);
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  return sign + "$" + (abs / 100).toFixed(abs % 100 ? 2 : 0);
};

const rateKeyFromLevel = (level) => {
  const s = String(level || "").toLowerCase();
  if (s.startsWith("high")) return "hs";
  if (s.startsWith("college")) return "college";
  if (s.startsWith("grad")) return "grad";
  return "";
};

const rateKeyFromPrice = (priceKey, level) => {
  if (priceKey === "hs" || priceKey === "college" || priceKey === "grad") return priceKey;
  return rateKeyFromLevel(level);
};

const levelPhrase = (key) => (LEVEL_NAME[key] ? `a ${LEVEL_NAME[key]} tutor` : "a Thinkr tutor");

// Machine list stored on the booking so the price and the emails can read every time.
// "S:" plus ISO instants (UTC) and a length in minutes. America/New_York is applied when we display them.
function encodeSlots(slots) {
  const parts = (slots || []).map((s) => {
    const iso = new Date(s.start).toISOString().replace(/\.\d{3}Z$/, "Z");
    const minutes = Number(s.minutes) || 60;
    return `${iso}/${minutes}`;
  });
  return parts.length ? `S:${parts.join(",")}` : "";
}

function parseSlots(raw) {
  const s = String(raw || "").trim();
  if (!s.startsWith("S:")) return [];
  const out = [];
  for (const part of s.slice(2).split(",")) {
    const [iso, mins] = part.split("/");
    const start = Date.parse(iso);
    const minutes = Number(mins);
    if (!Number.isFinite(start) || !Number.isFinite(minutes)) continue;
    out.push({ start: new Date(start).toISOString(), minutes });
  }
  return out;
}

function whenText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const tz = { timeZone: "America/New_York" };
  return d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "long", day: "numeric" })
    + " at " + d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" })
    + " Eastern time";
}

function humanSlots(slots) {
  return (slots || []).map((s) => whenText(s.start)).filter(Boolean).join("; ");
}

function lengthText(minutes) {
  const m = Number(minutes) || 60;
  if (m % 60) return `${m} minutes`;
  if (m === 60) return "1 hour";
  return `${m / 60} hours`;
}

function packageCount(text) {
  const m = String(text || "").match(/(\d+)\s+sessions/i);
  const n = m ? Number(m[1]) : 0;
  return n > 1 ? n : 0;
}

// Wall-clock date and time in America/New_York, as a UTC instant.
// dateStr "YYYY-MM-DD", timeStr "HH:MM" (24 hour).
function nyToUtc(dateStr, timeStr) {
  const [y, mo, d] = String(dateStr || "").split("-").map(Number);
  const [hh, mm] = String(timeStr || "").split(":").map(Number);
  if (![y, mo, d, hh, mm].every((n) => Number.isFinite(n))) return null;
  const want = Date.UTC(y, mo - 1, d, hh, mm);
  let utc = want;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  for (let i = 0; i < 4; i++) {
    const parts = {};
    for (const p of fmt.formatToParts(new Date(utc))) parts[p.type] = p.value;
    const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    const next = utc + (want - shown);
    if (next === utc) break;
    utc = next;
  }
  return new Date(utc).toISOString();
}

function quote(opts) {
  const homework = !!opts.homework;
  const rateKey = HOURLY[opts.rateKey] ? opts.rateKey : (homework ? "hs" : "");
  if (!homework && !HOURLY[rateKey]) return null;
  const familyHours = Number(opts.familyHours) || 0;
  const loyal = familyHours >= LOYAL_HOURS;
  const packageN = homework ? 0 : (Number(opts.packageN) || 0);
  const fallbackMinutes = Number(opts.minutes) || (homework ? 30 : 60);
  const list = (opts.slots && opts.slots.length)
    ? opts.slots.map((s) => ({ start: s.start || null, minutes: Number(s.minutes) || fallbackMinutes }))
    : [{ start: opts.start || null, minutes: fallbackMinutes }];

  let sessionCents = 0;
  let fee = 0;
  let count = list.length;
  const perHour = homework ? 0 : HOURLY[rateKey];

  if (homework) {
    sessionCents = HW_PRICE * list.length;
    fee = HW_FEE * list.length;
  } else if (packageN > 1) {
    count = packageN;
    const one = Math.round(HOURLY[rateKey] * list[0].minutes / 60);
    sessionCents = one * packageN;
    fee = loyal ? 0 : PKG_FEE;
  } else {
    sessionCents = list.reduce((sum, s) => sum + Math.round(perHour * s.minutes / 60), 0);
    fee = loyal ? 0 : SESSION_FEE * list.length;
  }

  const total = sessionCents + fee;
  const paid = Math.max(0, Math.round(Number(opts.paidCents) || 0));
  const due = Math.max(0, total - paid);
  return {
    rateKey,
    homework,
    loyal,
    packageN: packageN > 1 ? packageN : 0,
    perHour,
    sessionCents,
    fee,
    total,
    paid,
    due,
    count,
    minutes: list[0].minutes,
    slots: list,
    levelName: LEVEL_NAME[opts.rateKey] || "",
    levelPhrase: opts.rateKey && LEVEL_NAME[opts.rateKey] ? levelPhrase(opts.rateKey) : "a Thinkr tutor",
    when: humanSlots(list.filter((s) => s.start)) || (opts.start ? whenText(opts.start) : ""),
  };
}

function priceLines(q) {
  if (!q) return [];
  if (q.homework) {
    const line = q.count > 1
      ? `${q.count} homework help sessions at ${money(HW_PRICE + HW_FEE)} each (${money(HW_PRICE)} plus the ${money(HW_FEE)} fee)`
      : `30-minute homework help is ${money(HW_PRICE)} plus a ${money(HW_FEE)} fee, so ${money(q.total)}`;
    return [line];
  }
  if (q.packageN > 1) {
    const feeLine = q.fee
      ? `plus one ${money(PKG_FEE)} fee for the package`
      : "with no package fee, because your family has paid for 10 hours";
    return [`${q.count} sessions at ${money(q.perHour)} an hour, ${feeLine}, so ${money(q.total)}`];
  }
  const feeLine = q.loyal
    ? "The $5 Thinkr fee is off because your family has paid for 10 hours."
    : `Plus a ${money(SESSION_FEE)} Thinkr fee per session.`;
  return [
    `The price for ${q.levelPhrase} is ${money(q.perHour)} an hour. ${feeLine}`,
    `Amount to pay: ${money(q.total)} for ${lengthText(q.minutes)}${q.count > 1 ? `, ${q.count} sessions` : ""}.`,
  ];
}

function claimEmail(q, ctx) {
  const parent = ctx.parent || "";
  const student = ctx.student || "";
  const course = ctx.course || "tutoring";
  const who = student ? `${student}'s` : "Your";
  const hi = parent ? `Hi ${parent},` : "Hi,";
  const when = q.when || "the time you picked";
  const length = q.homework ? "30 minutes, homework help" : lengthText(q.minutes);
  const lines = priceLines(q);
  const payLine = ctx.payUrl
    ? "Nothing was charged when you booked. Pay with this link before the session:"
    : "Nothing was charged when you booked. Open your family page to pay before the session:";
  const link = ctx.payUrl || ctx.familyUrl;
  const total = money(q.due || q.total);
  const text = [
    hi,
    "",
    `${who} ${course} session is set.`,
    "",
    `Your tutor is ${q.levelPhrase}.`,
    ...lines,
    "",
    `When: ${when}`,
    `Length: ${length}${q.packageN > 1 ? `, package of ${q.packageN}` : ""}${q.count > 1 && !q.packageN ? `, ${q.count} times` : ""}`,
    "",
    payLine,
    link,
    "",
    "Once you have paid, the Google Meet link shows on your family page.",
    "If you need to cancel, tell us at least 24 hours ahead and we will refund it or move it.",
    "",
    "If you have a question, reply to this email or write to jointhinkr@gmail.com.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
  const esc = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${esc(hi)}</p>
<p>${esc(who)} ${esc(course)} session is set.</p>
<p><strong>Your tutor is ${esc(q.levelPhrase)}.</strong><br>${lines.map(esc).join("<br>")}</p>
<p><strong>When:</strong> ${esc(when)}<br><strong>Length:</strong> ${esc(length)}</p>
<p>${esc(payLine)}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#2B3FD6;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Pay ${esc(total)}</a></p>
<p>Once you have paid, the Google Meet link shows on your family page. If you need to cancel, tell us at least 24 hours ahead and we will refund it or move it.</p>
<p>If you have a question, reply to this email or write to <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
  const subject = student
    ? `${student}'s session is set. Pay ${total}`
    : `Your session is set. Pay ${total}`;
  return { subject, text, html };
}

function reminderEmail(q, ctx) {
  const hi = ctx.parent ? `Hi ${ctx.parent},` : "Hi,";
  const when = q.when || "the time you picked";
  const link = ctx.payUrl || ctx.familyUrl;
  const amount = money(q.due);
  const text = [
    hi,
    "",
    `This is a reminder that the session on ${when} is still unpaid.`,
    "",
    `Your tutor is ${q.levelPhrase}. Please pay ${amount}.`,
    link,
    "",
    "If it is still unpaid 12 hours before the session, we will open that time for another student and email you.",
    "",
    "Thank you,",
    "The Thinkr team",
  ].join("\n");
  return { subject: `Please pay ${amount} for your Thinkr session`, text };
}

module.exports = {
  HOURLY, LOYAL_HOURLY, SESSION_FEE, HW_PRICE, HW_FEE, PKG_FEE, LOYAL_HOURS, LEVEL_NAME,
  money, rateKeyFromLevel, rateKeyFromPrice, levelPhrase,
  encodeSlots, parseSlots, whenText, humanSlots, lengthText, packageCount, nyToUtc,
  quote, priceLines, claimEmail, reminderEmail,
};
