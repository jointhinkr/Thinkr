// Builds a Stripe payment URL for a quote from pricing.js.
// Uses payment links and price IDs the owner creates. This file does not create Stripe products.
// A leftover balance (the family already paid less than the claiming tutor's rate) can open a
// one-time Checkout for that exact difference, and only when STRIPE_SECRET_KEY is set.
// See the comment block in pay-link.js for every env var.

const { HOURLY, LOYAL_HOURLY, HW_BASE, HW_FEE, money } = require("./pricing");

// Existing package links: n one-hour sessions at $50 / $65 / $75 plus one $5 fee.
const PKG_LINKS = {
  hs: {
    5: "https://buy.stripe.com/8x28wPg2x41afne35P2cg0z",
    10: "https://buy.stripe.com/7sYeVdeYt7dm4IAeOx2cg0A",
    20: "https://buy.stripe.com/eVq8wP03zapygri35P2cg0B",
  },
  college: {
    5: "https://buy.stripe.com/cNi9AT03zeFO2AsfSB2cg0C",
    10: "https://buy.stripe.com/8x29AT2bHapy3Ew35P2cg0D",
    20: "https://buy.stripe.com/6oUaEX17D41a4IAdKt2cg0E",
  },
  grad: {
    5: "https://buy.stripe.com/28E7sL5nT9lu1wodKt2cg0F",
    10: "https://buy.stripe.com/eVq4gz6rXeFOa2U21L2cg0G",
    20: "https://buy.stripe.com/00w4gzaId2X6eja49T2cg0H",
  },
};

// Existing no-fee hourly links: $50 / $65 / $75 per hour. Used after 10 paid hours.
const LOYAL_LINKS = {
  hs: "https://buy.stripe.com/4gM28rdUp1T27UM0XH2cg0I",
  college: "https://buy.stripe.com/8x2bJ17w1eFO5ME49T2cg0J",
  grad: "https://buy.stripe.com/00wbJ117D55e4IAgWF2cg0K",
};

const ENV_KEY = { hs: "HS", college: "COLLEGE", grad: "GRAD" };

function withRef(url, token) {
  try {
    const u = new URL(url);
    u.searchParams.set("client_reference_id", token);
    return u.toString();
  } catch (_) {
    return "";
  }
}

function hoursOf(q) {
  if (q.homework) return q.count;
  const unit = (q.packageN > 1 || q.loyal) ? LOYAL_HOURLY[q.rateKey] : HOURLY[q.rateKey];
  if (!unit) return 0;
  return q.sessionCents / unit;
}

async function stripeForm(env, body) {
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("Stripe checkout " + res.status + " " + t.slice(0, 180));
  }
  const data = await res.json();
  return data.url || "";
}

function formBody(fields) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v != null && v !== "") p.set(k, String(v));
  return p;
}

async function checkoutPrice(env, priceId, quantity, token, familyUrl) {
  const qty = Math.round(quantity);
  if (!qty || qty < 1 || qty > 40) return "";
  return stripeForm(env, formBody({
    mode: "payment",
    success_url: familyUrl,
    cancel_url: familyUrl,
    client_reference_id: token,
    "line_items[0][price]": priceId,
    "line_items[0][quantity]": qty,
  }));
}

// One-time Checkout for a leftover balance. Stripe stores this as a one-off amount on the
// session. It is not one of the catalog prices, and we only do it when the secret key is set.
async function checkoutBalance(env, cents, token, familyUrl, description) {
  return stripeForm(env, formBody({
    mode: "payment",
    success_url: familyUrl,
    cancel_url: familyUrl,
    client_reference_id: token,
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": Math.round(cents),
    "line_items[0][price_data][product_data][name]": description.slice(0, 120),
  }));
}

async function paymentUrl(env, q, token) {
  const familyUrl = "https://thinkr.social/family/#" + token;
  if (!q || q.due <= 0) return { url: "", familyUrl, note: "" };
  const full = q.paid <= 0;
  const key = ENV_KEY[q.rateKey];

  if (!full) {
    if (env.STRIPE_SECRET_KEY) {
      const url = await checkoutBalance(env, q.due, token, familyUrl, `Thinkr session balance ${money(q.due)}`);
      return { url, familyUrl, note: "" };
    }
    return { url: "", familyUrl, note: `You paid ${money(q.paid)}. Please pay the remaining ${money(q.due)}. Reply to our email if the payment button is not on your family page yet.` };
  }

  if (q.homework) {
    const price = env[`STRIPE_PRICE_HW_${key}`];
    const link = env[`STRIPE_LINK_HW_${key}`];
    if (price && env.STRIPE_SECRET_KEY) {
      return { url: await checkoutPrice(env, price, q.count, token, familyUrl), familyUrl, note: "" };
    }
    if (link) return { url: withRef(link, token), familyUrl, note: q.count > 1 ? `On the payment page, set the quantity to ${q.count}. The total should be ${money(q.total)}.` : "" };
    return { url: "", familyUrl, note: `Homework help with ${q.levelPhrase} is ${money(HW_BASE[q.rateKey] + HW_FEE)}.` };
  }

  if (q.packageN > 1 && !q.loyal && q.minutes === 60 && PKG_LINKS[q.rateKey] && PKG_LINKS[q.rateKey][q.packageN]) {
    const override = env[`STRIPE_LINK_PKG_${key}_${q.packageN}`];
    return { url: withRef(override || PKG_LINKS[q.rateKey][q.packageN], token), familyUrl, note: "" };
  }

  const hours = hoursOf(q);
  const whole = Number.isInteger(hours) && hours >= 1 && hours <= 40;
  if (q.loyal && q.packageN <= 1) {
    const price = env[`STRIPE_PRICE_LOYAL_${key}`];
    const link = env[`STRIPE_LINK_LOYAL_${key}`] || LOYAL_LINKS[q.rateKey];
    if (price && env.STRIPE_SECRET_KEY && whole) return { url: await checkoutPrice(env, price, hours, token, familyUrl), familyUrl, note: "" };
    if (link && hours === 1) return { url: withRef(link, token), familyUrl, note: "" };
    if (link && whole) return { url: withRef(link, token), familyUrl, note: `On the payment page, set the quantity to ${hours}. The total should be ${money(q.total)}.` };
  }

  const price = env[`STRIPE_PRICE_${key}`];
  const link = env[`STRIPE_LINK_${key}`];
  if (price && env.STRIPE_SECRET_KEY && whole) return { url: await checkoutPrice(env, price, hours, token, familyUrl), familyUrl, note: "" };
  if (link && hours === 1) return { url: withRef(link, token), familyUrl, note: "" };
  if (link && whole) return { url: withRef(link, token), familyUrl, note: `On the payment page, set the quantity to ${hours}. The total should be ${money(q.total)}.` };
  return { url: "", familyUrl, note: `The amount to pay is ${money(q.total)}. The payment button on your family page turns on once the Stripe price for this tutor level is connected.` };
}

module.exports = { paymentUrl, PKG_LINKS, LOYAL_LINKS, withRef };
