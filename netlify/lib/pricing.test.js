const assert = require("assert");
const P = require("./pricing");

const hs = P.quote({ rateKey: "hs", minutes: 60, slots: [{ start: "2026-12-16T21:00:00Z", minutes: 60 }] });
assert.strictEqual(hs.sessionCents, 5000);
assert.strictEqual(hs.fee, 500);
assert.strictEqual(hs.total, 5500);
assert.strictEqual(hs.due, 5500);
assert.strictEqual(hs.levelPhrase, "a high school tutor");

const college = P.quote({ rateKey: "college", minutes: 60, slots: [{ minutes: 60 }] });
assert.strictEqual(college.total, 7000);

const grad = P.quote({ rateKey: "grad", minutes: 60, slots: [{ minutes: 60 }] });
assert.strictEqual(grad.total, 8000);

const college2 = P.quote({ rateKey: "college", minutes: 120, slots: [{ start: "2026-12-16T21:00:00Z", minutes: 120 }] });
assert.strictEqual(college2.sessionCents, 13000);
assert.strictEqual(college2.fee, 500);
assert.strictEqual(college2.total, 13500);

const loyal = P.quote({ rateKey: "grad", minutes: 60, familyHours: 10, slots: [{ minutes: 60 }] });
assert.strictEqual(loyal.fee, 0);
assert.strictEqual(loyal.total, 7500);
assert.strictEqual(loyal.loyal, true);

const pkg = P.quote({ rateKey: "hs", minutes: 60, packageN: 5, slots: [{ minutes: 60 }] });
assert.strictEqual(pkg.total, 25500);
assert.strictEqual(pkg.fee, 500);

const pkgLoyal = P.quote({ rateKey: "college", minutes: 60, packageN: 10, familyHours: 12, slots: [{ minutes: 60 }] });
assert.strictEqual(pkgLoyal.fee, 0);
assert.strictEqual(pkgLoyal.total, 65000);

const hw = P.quote({ rateKey: "college", homework: true, minutes: 30, slots: [{ minutes: 30 }] });
assert.strictEqual(hw.sessionCents, 2500);
assert.strictEqual(hw.fee, 500);
assert.strictEqual(hw.total, 3000);

const hwGrad = P.quote({ rateKey: "grad", homework: true, minutes: 30, familyHours: 12 });
assert.strictEqual(hwGrad.total, 3000);
assert.strictEqual(hwGrad.fee, 500);

const short = P.quote({ rateKey: "college", minutes: 60, paidCents: 5500, slots: [{ minutes: 60 }] });
assert.strictEqual(short.due, 1500);
assert.strictEqual(short.paid, 5500);

assert.strictEqual(P.HOURLY.hs, 5000);
assert.strictEqual(P.HOURLY.grad, 7500);

const iso = P.nyToUtc("2026-07-15", "16:00");
const shown = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", hourCycle: "h23", minute: "2-digit",
}).format(new Date(iso));
assert.strictEqual(shown.replace(/\s/g, ""), "16:00");

const winter = P.nyToUtc("2026-01-15", "16:00");
const shownW = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "numeric", hourCycle: "h23", minute: "2-digit",
}).format(new Date(winter));
assert.strictEqual(shownW.replace(/\s/g, ""), "16:00");

const blob = P.encodeSlots([{ start: iso, minutes: 60 }]);
const back = P.parseSlots(blob);
assert.strictEqual(back.length, 1);
assert.strictEqual(back[0].minutes, 60);
assert.strictEqual(Date.parse(back[0].start), Date.parse(iso));

const mail = P.claimEmail(hs, { parent: "Ana", student: "Sam", course: "Algebra 1", familyUrl: "https://thinkr.social/family/#abc" });
assert.ok(mail.text.includes("Your tutor is a high school tutor."));
assert.ok(mail.text.includes("$50 an hour"));
assert.ok(mail.text.includes("$5 Thinkr fee"));
assert.ok(mail.text.includes("Amount to pay: $55"));
assert.ok(!mail.text.includes("\u2014"));
assert.ok(!/^love/im.test(mail.text));
assert.ok(!/Study Hall|Thinkr Arena/i.test(mail.text + mail.html));
assert.ok(mail.html.includes("Pay $55"));

const hwMail = P.claimEmail(hw, { parent: "Ana", student: "Sam", course: "Algebra 1", familyUrl: "https://thinkr.social/family/#abc" });
assert.ok(hwMail.text.includes("$25 plus a $5 fee, so $30"));
assert.ok(hwMail.html.includes("Pay $30"));

const past = P.nyToUtc("2020-01-01", "09:00");
assert.ok(Date.parse(past) < Date.now());

console.log("pricing tests ok");
