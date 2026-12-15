// Parent copies (Dec 15, 2026, Cami: teens log in with their own email, parents keep their own login).
// When a student under 18 books, the parent or guardian they listed gets a copy of every booking,
// payment, reminder and chat email. Their address is read here with the service key, so it never
// passes through a page or a tutor. The family page already lets them log in with that email.
const { SUPABASE_URL } = require("./offer-mail");
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const UUID_RE = /^[0-9a-f-]{36}$/i;

// One read for a whole run: request id -> the guardian's email.
async function guardianEmails(ids, key, fetchFn = fetch) {
  const out = new Map();
  const list = [...new Set((ids || []).map(String).filter((id) => UUID_RE.test(id)))];
  if (!key || !list.length) return out;
  try {
    const res = await fetchFn(`${SUPABASE_URL}/rest/v1/session_request_contacts?request_id=in.(${list.join(",")})&select=request_id,guardian_email`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const rows = res.ok ? await res.json() : [];
    for (const r of Array.isArray(rows) ? rows : []) {
      const e = String(r.guardian_email || "").trim();
      if (EMAIL_RE.test(e)) out.set(String(r.request_id), e);
    }
  } catch (err) {
    console.log("Guardian emails not read:", err && err.message);
  }
  return out;
}

// The family's addresses, each once, lower case.
function familyList(...addresses) {
  return [...new Set(addresses.flat().map((a) => String(a || "").trim().toLowerCase()).filter((a) => EMAIL_RE.test(a)))];
}

module.exports = { guardianEmails, familyList };
