const assert = require("assert");
const P = require("../../tutoring-site/pricing");

function eq(actual, expected, label) {
  assert.strictEqual(actual, expected, label + " expected " + expected + " got " + actual);
}

eq(P.owed({ key: "hs", minutes: 60 }), 5500, "hs hour");
eq(P.owed({ key: "college", minutes: 60 }), 7000, "college hour");
eq(P.owed({ key: "grad", minutes: 60 }), 8000, "grad hour");
eq(P.owed({ key: "hs", minutes: 120 }), 11000, "hs two hours");
eq(P.owed({ key: "hs", minutes: 60, feeWaived: true }), 5000, "hs hour after 10 hours");
eq(P.owed({ key: "college", minutes: 120, feeWaived: true }), 13000, "college two hours, fee off");
eq(P.owed({ key: "hs", minutes: 30 }), 2750, "hs 30 min");
eq(P.owed({ key: "college", minutes: 30 }), 3500, "college 30 min");
eq(P.owed({ key: "grad", minutes: 30 }), 4000, "grad 30 min");
eq(P.owed({ key: "hs", minutes: 30, feeWaived: true }), 2750, "30 min fee stays");
eq(P.owed({ key: "hs", packageSize: 5 }), 25500, "hs package of 5");
eq(P.owed({ key: "college", packageSize: 10 }), 65500, "college package of 10");
eq(P.owed({ key: "grad", packageSize: 20 }), 150500, "grad package of 20");
eq(P.owed({ key: "hs", packageSize: 5, feeWaived: true }), 25000, "package fee drops");
eq(P.owed({ key: "High school", minutes: 60 }), 5500, "level name");
eq(P.levelKey("Any available tutor"), "", "any has no level yet");

eq(P.knownLink({ key: "hs", minutes: 60 }), P.LINKS.hourFee.hs, "existing one-hour link");
eq(P.knownLink({ key: "college", minutes: 30 }), null, "30 min needs a new link");
eq(P.knownLink({ key: "hs", minutes: 120 }), null, "two hours at $55 needs the hourly link");
eq(P.knownLink({ key: "grad", minutes: 60, feeWaived: true }), P.LINKS.hourNoFee.grad, "no-fee link");

const summer = P.wallToUtc("2026-07-15", "16:00");
eq(summer.toISOString(), "2026-07-15T20:00:00.000Z", "EDT");
const winter = P.wallToUtc("2026-12-15", "16:00");
eq(winter.toISOString(), "2026-12-15T21:00:00.000Z", "EST");
eq(P.wallToUtc("2026-12-15", "16:00").getTime() > Date.parse("2020-01-01"), true, "parses");
eq(P.formatEtLong(winter).includes("Eastern"), true, "eastern label");
assert.ok(P.slotsText([winter.toISOString()]).includes("ET"), "slot list");

const { quoteFor } = require("../functions/pay-link");
const q = quoteFor({ price_key: "college", session_minutes: 60, tutor_type: "Any available tutor" }, 5500, {});
eq(q.owed_cents, 7000, "claim price");
eq(q.due_cents, 1500, "short by $15");
eq(q.level, "College", "claim level");

console.log("pricing tests passed");
