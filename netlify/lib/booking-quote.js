// Loads one booking and prices it at the claiming tutor's level.
// Reads with the service role key. The family token is the only id we accept from the browser.

const P = require("./pricing");

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";

const TOKEN_RE = /^[0-9a-f]{48}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function sbGet(path, bearer, fetchFn) {
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${bearer}` },
  });
  if (!res.ok) throw new Error("Supabase " + res.status + " " + path.split("?")[0]);
  return res.json();
}

function slotsOf(row) {
  if (Array.isArray(row.session_slots) && row.session_slots.length) {
    return row.session_slots.map((s) => ({ start: s.start, minutes: Number(s.minutes) || 60 })).filter((s) => s.start);
  }
  return P.parseSlots(row.availability);
}

function isHomework(row) {
  return row.price_key === "hw" || /^homework help/i.test(row.tutor_type || "");
}

async function quoteForRequest(row, bearer, fetchFn) {
  const homework = isHomework(row);
  let level = "";
  if (row.claimed_by) {
    const tutors = await sbGet(`portal_tutors?user_id=eq.${row.claimed_by}&select=level,first_name`, bearer, fetchFn);
    level = (tutors[0] && tutors[0].level) || "";
  }
  const rateKey = P.rateKeyFromPrice(homework ? "hw" : row.price_key, level);
  const contacts = await sbGet(`session_request_contacts?request_id=eq.${row.id}&select=email,parent_name,student_first_name`, bearer, fetchFn);
  const contact = contacts[0] || {};
  let familyHours = 0;
  if (contact.email) {
    const hoursRes = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/portal_family_paid_hours`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_email: contact.email }),
    });
    if (hoursRes.ok) {
      const n = await hoursRes.json();
      familyHours = Number(n) || 0;
    }
  }
  const pays = await sbGet(`session_payments?request_id=eq.${row.id}&select=amount_cents`, bearer, fetchFn);
  const paidCents = (pays || []).reduce((sum, p) => sum + (Number(p.amount_cents) || 0), 0);
  const slots = slotsOf(row);
  const q = rateKey ? P.quote({
    rateKey,
    homework,
    familyHours,
    packageN: P.packageCount(row.tutor_type),
    minutes: row.session_minutes || (homework ? 30 : (row.hours_requested || 1) * 60),
    slots,
    start: row.session_start || row.wanted_at,
    paidCents,
  }) : null;
  return { quote: q, contact, level, homework, slots, familyHours, paidCents };
}

async function quoteByToken(token, bearer, fetchFn = fetch) {
  if (!TOKEN_RE.test(String(token || ""))) return null;
  const rows = await sbGet(`session_requests?family_token=eq.${token}&select=*`, bearer, fetchFn);
  const row = rows[0];
  if (!row) return null;
  const loaded = await quoteForRequest(row, bearer, fetchFn);
  return { row, ...loaded };
}

async function quoteById(id, bearer, fetchFn = fetch) {
  if (!UUID_RE.test(String(id || ""))) return null;
  const rows = await sbGet(`session_requests?id=eq.${id}&select=*`, bearer, fetchFn);
  const row = rows[0];
  if (!row) return null;
  const loaded = await quoteForRequest(row, bearer, fetchFn);
  return { row, ...loaded };
}

module.exports = { quoteByToken, quoteById, slotsOf, isHomework, SUPABASE_URL, SUPABASE_ANON_KEY, TOKEN_RE };
