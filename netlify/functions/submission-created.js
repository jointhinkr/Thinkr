// Runs automatically after a verified Netlify Forms submission.
// Sends a thank-you email to tutor applicants through Resend, and for
// applicants under 18, a separate note to the parent or guardian they listed.
// Needs RESEND_API_KEY in Netlify's environment variables. If the key is
// missing or the send fails, it logs a short note and does nothing else.

const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const SUBJECT = "Thank you for applying to Thinkr";

function firstName(name) {
  const n = String(name || "").trim().split(/\s+/)[0] || "";
  return n.replace(/[<>&"]/g, "").slice(0, 40);
}

function textBody(first) {
  return [
    first ? `Hi ${first},` : "Hi,",
    "",
    "Thank you for applying to tutor with Thinkr. We received your application and we read every one.",
    "",
    "You will hear back from us by email within 3 to 5 business days. If you have not heard from us by then, email us at jointhinkr@gmail.com.",
    "",
    "If you have a question or concern in the meantime, just reply to this email or write to jointhinkr@gmail.com. You can also follow us on Instagram at @jointhinkr (https://www.instagram.com/jointhinkr/).",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function htmlBody(first) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${first ? `Hi ${first},` : "Hi,"}</p>
<p>Thank you for applying to tutor with Thinkr. We received your application and we read every one.</p>
<p>You will hear back from us by email within 3 to 5 business days. If you have not heard from us by then, email us at <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>If you have a question or concern in the meantime, just reply to this email or write to <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>. You can also follow us on Instagram at <a href="https://www.instagram.com/jointhinkr/">@jointhinkr</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
}

function guardianText(gFirst, child) {
  return [
    gFirst ? `Hi ${gFirst},` : "Hi,",
    "",
    `${child || "Your child"} applied to tutor with Thinkr, and you are listed as their parent or guardian. Because they are under 18, we want you to know what happens next.`,
    "",
    "- We review the application within 3 to 5 business days.",
    "- If it looks like a good fit, we set up a short video interview.",
    "- Nothing starts without your consent. We will email you before the interview, and you sign the tutor agreement together with your child.",
    "",
    "If you have any questions, or you did not expect this email, reply to this email or write to us at jointhinkr@gmail.com.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function guardianHtml(gFirst, child) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${gFirst ? `Hi ${gFirst},` : "Hi,"}</p>
<p>${child || "Your child"} applied to tutor with Thinkr, and you are listed as their parent or guardian. Because they are under 18, we want you to know what happens next.</p>
<ul>
<li>We review the application within 3 to 5 business days.</li>
<li>If it looks like a good fit, we set up a short video interview.</li>
<li>Nothing starts without your consent. We will email you before the interview, and you sign the tutor agreement together with your child.</li>
</ul>
<p>If you have any questions, or you did not expect this email, reply to this email or write to us at <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

async function send(key, to, subject, text, html, label) {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, text, html }),
    });
    if (!res.ok) console.log(`${label} email not sent. Resend status:`, res.status);
  } catch (err) {
    console.log(`${label} email not sent:`, err && err.message);
  }
}

exports.handler = async (event) => {
  try {
    const payload = JSON.parse(event.body || "{}").payload || {};
    if (payload.form_name !== "tutor-application") return { statusCode: 200 };

    const data = payload.data || {};
    const to = String(data.email || "").trim();
    if (!EMAIL_RE.test(to)) return { statusCode: 200 };

    const key = process.env.RESEND_API_KEY;
    if (!key) {
      console.log("Thank-you email skipped: RESEND_API_KEY is not set.");
      return { statusCode: 200 };
    }

    const first = firstName(data.name);
    await send(key, to, SUBJECT, textBody(first), htmlBody(first), "Thank-you");

    // Applicants under 18: also tell the parent or guardian they listed.
    const under18 = String(data.age_group || "").trim() !== "18 or older";
    const gEmail = String(data.guardian_email || "").trim();
    if (under18 && EMAIL_RE.test(gEmail) && gEmail.toLowerCase() !== to.toLowerCase()) {
      const gFirst = firstName(data.guardian_name);
      await send(key, gEmail, `${first || "Your child"} applied to tutor with Thinkr`, guardianText(gFirst, first), guardianHtml(gFirst, first), "Guardian");
    }
  } catch (err) {
    console.log("Thank-you email not sent:", err && err.message);
  }
  return { statusCode: 200 };
};
