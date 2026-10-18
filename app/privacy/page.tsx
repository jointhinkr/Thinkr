import type { Metadata } from "next";
import { LegalShell, LegalSection, LegalList } from "@/components/legal-shell";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What data Thinkr collects, how it is used, and the controls you have over it.",
};

export default function PrivacyPage() {
  return (
    <LegalShell
      title="Privacy Policy"
      updated="October 18, 2026"
      intro={
        <>
          This Privacy Policy explains what information Thinkr collects, how we use it, and the choices you have. Thinkr is
          a social network for readers. There are no likes or follower counts, and we never sell your information.
        </>
      }
    >
      <LegalSection n="1" title="Information We Collect">
        <LegalList
          items={[
            <>
              <b>Account information:</b> your email address, password (stored only in hashed form by our authentication
              provider; we never see it), username, and display name.
            </>,
            <>
              <b>Date of birth:</b> we ask for it to confirm you are 13 or older and to apply safer settings for readers
              under 18. It is stored with your account and never shown to other users.
            </>,
            <>
              <b>What you share:</b> your thoughts on books, quotes, shelves (To Be Read, Reading, Read), the clubs you
              create or join, and reports you file. Thoughts, shelves, and club membership are public.
            </>,
            <>
              <b>Basic usage data:</b> information needed to operate and secure the service.
            </>,
          ]}
        />
      </LegalSection>

      <LegalSection n="2" title="How We Use Your Information">
        <LegalList
          items={[
            "To create and operate your account.",
            "To confirm you are 13 or older and apply safer defaults for readers under 18.",
            "To show your thoughts, shelves, and clubs to other readers.",
            "To keep the community safe: posts may be checked by an automated system, including an AI model, before they appear, and reported posts are reviewed.",
            "To communicate important account and service information.",
          ]}
        />
      </LegalSection>

      <LegalSection n="3" title="What We Never Do">
        <LegalList
          items={[
            "We never sell your personal data.",
            "We never show your email, password, or date of birth to other users.",
            "We never show likes or follower counts.",
            "We never offer private messaging between strangers.",
          ]}
        />
      </LegalSection>

      <LegalSection n="4" title="How Your Information Is Shared">
        <p>
          We share data only with the service providers that help us run Thinkr (for example, our hosting, database,
          and authentication providers, and an AI provider that checks posts for safety), and only as needed to operate the
          Platform. When you search for a book, your search words are sent to Open Library to find it. We may disclose information if required by
          law or to protect the safety of our users.
        </p>
      </LegalSection>

      <LegalSection n="5" title="Security">
        <p>
          We use industry-standard measures to protect your data, including encryption in transit, hashed passwords, and
          row-level security so that private data is accessible only to you. No system is perfectly secure, but we work to
          protect your information and limit access to it.
        </p>
      </LegalSection>

      <LegalSection n="6" title="Your Rights & Choices">
        <LegalList
          items={[
            "You can delete your thoughts and change your shelves at any time.",
            "You can leave any club at any time.",
            "You can delete your account and associated data at any time.",
            "You can manage cookies as described in our Cookie Policy.",
          ]}
        />
      </LegalSection>

      <LegalSection n="7" title="Readers Under 18">
        <p>
          Thinkr accounts are for readers 13 and up; we do not knowingly collect personal information from children under
          13. If we learn that a child under 13 has created an account, we will delete it. Readers aged 13 to 17 get safer
          defaults. A parent or guardian can ask us what information a minor&apos;s account holds, or ask us to delete it,
          by emailing the address below.
        </p>
      </LegalSection>

      <LegalSection n="8" title="Cookies">
        <p>
          Thinkr uses cookies and similar technologies to keep you signed in and to operate the service. See our{" "}
          <a href="/cookies" style={{ color: "var(--flame)", fontWeight: 600 }}>Cookie Policy</a> for details.
        </p>
      </LegalSection>

      <LegalSection n="9" title="Changes to This Policy">
        <p>
          We may update this Privacy Policy from time to time. Material changes will be reflected by updating the
          &ldquo;Last updated&rdquo; date above.
        </p>
      </LegalSection>

      <LegalSection n="10" title="Contact">
        <p>
          Privacy questions can be sent to{" "}
          <a href="mailto:jointhinkr@gmail.com" style={{ color: "var(--flame)", fontWeight: 600 }}>jointhinkr@gmail.com</a>.
        </p>
      </LegalSection>
    </LegalShell>
  );
}
