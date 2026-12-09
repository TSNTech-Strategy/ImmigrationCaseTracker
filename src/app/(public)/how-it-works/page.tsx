import type { Metadata } from "next";
import { isUscisLive, PENDING_STATEMENT } from "@/lib/launch";
import Link from "next/link";
import { Prose } from "@/components/public-chrome";
import { SITE } from "@/lib/site";

export const metadata: Metadata = { title: "How it works · CasePingo" };

export default function HowItWorks() {
  return (
    <Prose>
      <h1>How it works</h1>
      <h2>1. Add a receipt number you&apos;re authorized to track</h2>
      <p>
        Enter the 13-character receipt number from your USCIS notice (3 letters and 10 digits, such as EAC9999103402). You confirm
        it&apos;s your own case, or that the applicant has authorized you to track it. We record that consent with the date, and you
        can withdraw it at any time by removing the case.
      </p>
      <h2>2. We check the status with USCIS</h2>
      {!isUscisLive() && (
        <p>
          <strong>{PENDING_STATEMENT}</strong> Until then, checks go to USCIS&apos;s test system, which only answers for USCIS&apos;s sample receipts, so real
          cases can&apos;t be checked yet. This is how it will work:
        </p>
      )}
      <p>
        We use the official USCIS Case Status API from our own secure servers. USCIS doesn&apos;t send updates on its own, so we
        ask once when you add a case, and whenever you press &quot;Check now&quot; (at most once every 10 minutes per case; 3 times a day
        on Free). On Premium we also check automatically every day (twice a day while your case is moving) and email you when we see a change (you can turn this off in
        Settings). {isUscisLive() ? "New accounts get 7 days of Premium to try it." : "Once the live connection is approved, every account gets 7 days of Premium to try it."} A change appears here only after our next check.
      </p>
      <h2>3. See what changed and when</h2>
      <p>For every case we show:</p>
      <ul>
        <li>the current status, in English or Spanish, exactly as USCIS words it;</li>
        <li>
          a plain-language note on what the status usually means and what tends to happen next (see the{" "}
          <Link href="/status-guide">status guide</Link>);
        </li>
        <li>the form, the office that received it, and a link to USCIS&apos;s official processing times;</li>
        <li>
          <strong>last checked</strong>: when we last asked USCIS;
        </li>
        <li>
          <strong>last change seen</strong>: when we first noticed the status change;
        </li>
        <li>the history USCIS reports, kept separate from the changes we observed.</li>
      </ul>
      <h2>Your privacy</h2>
      <ul>
        <li>Receipt numbers are encrypted before they&apos;re stored, and never written to our logs.</li>
        <li>We send a receipt number only to USCIS, only to check its status.</li>
        <li>We never sell your information. Remove a case or delete your account, and the data is deleted.</li>
      </ul>
      <p>
        Read the <Link href="/privacy">Privacy Policy</Link> for details.
      </p>
      <h2>What we are not</h2>
      <p>
        {SITE.disclaimer} We show the status USCIS reports; we don&apos;t predict outcomes or processing times. For timing, we link to USCIS&apos;s own published processing times. For the official
        status, use{" "}
        <a href={SITE.uscisStatusUrl} target="_blank" rel="noopener noreferrer">
          USCIS Case Status Online
        </a>
        .
      </p>
    </Prose>
  );
}
