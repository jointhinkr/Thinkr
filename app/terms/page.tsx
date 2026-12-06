import type { Metadata } from "next";
import { LegalShell, LegalSection, LegalList, LegalCallout } from "@/components/legal-shell";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The rules of the Thinkr community and the terms governing your use of the platform.",
};

export default function TermsPage() {
  return (
    <LegalShell
      title="Terms of Service"
      updated="October 18, 2026"
      intro={
        <>
          Welcome to Thinkr. These Terms of Service (&ldquo;Terms&rdquo;) are a binding agreement between you and Thinkr
          and govern your access to and use of the Thinkr website, apps, and services (together, the
          &ldquo;Platform&rdquo;). By creating an account, checking the acceptance box, or using the Platform, you confirm
          that you have read, understood, and agree to these Terms and our{" "}
          <a href="/privacy" style={{ color: "var(--flame)", fontWeight: 600 }}>Privacy Policy</a> and{" "}
          <a href="/cookies" style={{ color: "var(--flame)", fontWeight: 600 }}>Cookie Policy</a>. If you do not agree, do
          not use the Platform.
        </>
      }
    >
      <LegalCallout title="Your Express Agreement — Please Read">
        <p>
          By creating an account, checking any acceptance box, or otherwise accessing or
          using the Platform, <b>you expressly acknowledge, understand, and agree that:</b>
        </p>
        <LegalList
          items={[
            <>
              You agree that you are <b>13 years of age or older</b>, that the date of birth you provide is accurate,
              and, if you are under 18, that a parent or guardian knows you are using Thinkr.
            </>,
            <>
              You agree that you have <b>read, understood, and accept</b> these Terms, the{" "}
              <a href="/privacy" style={{ color: "var(--flame)", fontWeight: 600 }}>Privacy Policy</a>, and the{" "}
              <a href="/cookies" style={{ color: "var(--flame)", fontWeight: 600 }}>Cookie Policy</a>, and that they form
              a binding legal agreement between you and Thinkr.
            </>,
            <>
              You agree that you use Thinkr <b>entirely at your own risk</b>, and you knowingly and voluntarily{" "}
              <b>assume all risk</b> arising from your interactions with other users and from attending any gathering,
              book club, meetup, or event, whether online or in person.
            </>,
            <>
              You agree and acknowledge that Thinkr <b>does not vet, supervise, chaperone, or endorse</b> users, content,
              or events, and that Thinkr is <b>not responsible or liable</b> for the conduct of any user or for any
              injury, loss, damage, or harm of any kind arising from your use of the Platform.
            </>,
            <>
              You agree that you <b>will not</b> post, send, or share harmful, threatening, self-harm or suicidal,
              explicit, sexual, or otherwise inappropriate content anywhere on Thinkr, and you acknowledge that{" "}
              <b>Thinkr is not a dating platform</b>.
            </>,
            <>
              To the fullest extent permitted by law, you agree to <b>release, waive, and hold harmless</b> Thinkr and its
              founders, operators, and affiliates from any and all claims, and you agree to the limitation of liability
              and indemnification provisions in Sections 11 and 12 below.
            </>,
            <>
              You agree that Thinkr may <b>suspend, restrict, or permanently remove</b> your access at any time, without
              notice, for any violation of these Terms.
            </>,
          ]}
        />
        <p style={{ fontWeight: 600 }}>
          If you do not agree to all of the above, do not create an account and do not use the Platform.
        </p>
      </LegalCallout>

      <LegalSection n="1" title="Eligibility & Age Requirement">
        <p>
          Anyone may browse Thinkr without an account. To create an account you must be at least thirteen (13) years of
          age. You are responsible for the accuracy of the date of birth you provide. Providing false information to get
          around our age requirement is a material breach of these Terms and may result in immediate removal.
        </p>
      </LegalSection>

      <LegalSection n="2" title="Readers Under 18">
        <p>
          Readers aged 13 to 17 may use Thinkr with the knowledge of a parent or guardian. Accounts for readers under 18
          receive safer defaults: posts that discuss mature themes are hidden behind a warning, and Thinkr offers no private
          messaging between users. A parent or guardian may contact us at any time to ask about or delete a minor&apos;s
          account.
        </p>
      </LegalSection>

      <LegalSection n="3" title="Your Account">
        <p>
          You are responsible for safeguarding your login credentials and for all activity that occurs under your
          account. Do not share your password. Notify us immediately if you suspect unauthorized
          use. You may delete your account and associated data at any time.
        </p>
      </LegalSection>

      <LegalSection n="4" title="Book Clubs, Meetups & Events">
        <p>
          Thinkr lets readers create and join book clubs. Clubs are run by their members, not by Thinkr. Thinkr does not
          organize, host, supervise, vet, chaperone, or endorse clubs, their meetings, or the people who attend them,
          whether they take place online or in person. Readers under 18 should attend in-person meetings only with a
          parent or guardian&apos;s permission.
        </p>
        <p>
          <b>You attend any gathering entirely at your own risk.</b> If you do not want to assume that risk, do not
          attend. To the fullest extent permitted by law, Thinkr is not responsible or liable for any injury, loss,
          damage, or harm of any kind arising before, during, or after any gathering, meetup, or event, including the
          conduct of other attendees. Use common sense: meet in public, tell someone where you are going, and do not share
          sensitive personal information.
        </p>
      </LegalSection>

      <LegalSection n="5" title="Community Conduct & Prohibited Content">
        <p>
          Thinkr is a place to talk about books of every kind, including books with difficult themes. You may discuss
          those themes thoughtfully. To keep Thinkr safe for readers 13 and up, the following are strictly prohibited
          anywhere on the Platform, including posts, quotes, profiles, and club pages:
        </p>
        <LegalList
          items={[
            <>
              <b>Harmful, threatening, or violent content.</b> No threats, harassment, bullying, hate speech, or
              encouragement of violence toward yourself or others.
            </>,
            <>
              <b>Self-harm & suicidal content.</b> No messages or posts that promote, encourage, or graphically describe
              self-harm or suicidal ideation. Violations may result in loss of access to your account.
            </>,
            <>
              <b>Explicit, sexual, or inappropriate content.</b> Thinkr is not a dating platform. No explicit, sexual, or
              otherwise inappropriate messages, imagery, or concepts may be written, posted, or shared anywhere on Thinkr.
            </>,
            <>
              <b>Illegal activity</b> or content that infringes the rights of others, including links to pirated books.
              Quote only short passages from books you discuss.
            </>,
          ]}
        />
        <p>
          Violating these rules may result in content removal, suspension, or permanent loss of access to your account,
          at Thinkr&apos;s sole discretion and without notice.
        </p>
        <p style={{ fontSize: "14px", color: "var(--ink-40)" }}>
          If you are struggling or in crisis, please reach out for help. In the U.S. you can call or text{" "}
          <b>988</b> (Suicide &amp; Crisis Lifeline), available 24/7. If you or someone else is in immediate danger, call
          911 or your local emergency number.
        </p>
      </LegalSection>

      <LegalSection n="6" title="Mature Themes, Spoilers & Reporting">
        <p>
          Mark posts that discuss mature themes or reveal plot points so other readers can choose whether to read them.
          Thinkr may automatically review posts before they appear and may add a mature-themes label or decline a post that
          breaks these rules. Any signed-in reader can report a post. Reported posts may be hidden while Thinkr reviews
          them.
        </p>
      </LegalSection>

      <LegalSection n="7" title="Links to Other Sites">
        <p>
          Book pages link to other websites, such as Open Library, Project Gutenberg, Standard Ebooks, and library
          catalogs, where books may be read or borrowed. Thinkr does not control those sites and is not responsible for
          their content or availability. Book details and covers come from Open Library.
        </p>
      </LegalSection>

      <LegalSection n="8" title="Your Content">
        <p>
          You retain ownership of the content you create. By posting, you grant Thinkr a limited, non-exclusive license to
          host, store, and display your content for the purpose of operating the Platform. You are responsible for your
          content and confirm you have the right to share it. Thinkr may remove content that violates these Terms.
        </p>
      </LegalSection>

      <LegalSection n="9" title="Termination">
        <p>
          Thinkr may suspend or terminate your access at any time, with or without notice, for any violation of these
          Terms or to protect the community. You may stop using the Platform and delete your account at any time.
        </p>
      </LegalSection>

      <LegalSection n="10" title="Disclaimers">
        <p>
          The Platform is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis, without warranties of
          any kind, express or implied, to the fullest extent permitted by law. Thinkr does not warrant that the Platform
          will be uninterrupted, secure, or error-free, and does not endorse or vet other users or the content they post.
        </p>
      </LegalSection>

      <LegalSection n="11" title="Limitation of Liability">
        <p>
          To the fullest extent permitted by law, Thinkr and its founders, operators, and affiliates will not be liable
          for any indirect, incidental, special, consequential, or punitive damages, or for any loss or harm arising out
          of your use of the Platform, your interactions with other users, or your attendance at any book club, meetup,
          or event. Your sole remedy if you are dissatisfied is to stop using the Platform.
        </p>
      </LegalSection>

      <LegalSection n="12" title="Indemnification">
        <p>
          You agree to indemnify and hold harmless Thinkr and its founders, operators, and affiliates from any claims,
          damages, losses, or expenses arising out of your use of the Platform, your content, your conduct, or your
          violation of these Terms or the rights of others.
        </p>
      </LegalSection>

      <LegalSection n="13" title="Changes to These Terms">
        <p>
          Thinkr may update these Terms from time to time. Material changes will be reflected by updating the &ldquo;Last
          updated&rdquo; date above. Your continued use of the Platform after changes take effect constitutes acceptance
          of the revised Terms.
        </p>
      </LegalSection>

      <LegalSection n="14" title="Contact">
        <p>
          Questions about these Terms can be sent to{" "}
          <a href="mailto:jointhinkr@gmail.com" style={{ color: "var(--flame)", fontWeight: 600 }}>jointhinkr@gmail.com</a>.
        </p>
      </LegalSection>
    </LegalShell>
  );
}
