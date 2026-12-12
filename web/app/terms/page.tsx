import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms · R-Cloud-AI" };

export default function Terms() {
  return (
    <LegalPage title="Terms of use" updated="December 2026" sections={[
      { h: "Access", p: "Accounts are approved by an administrator. Keep your password to yourself; you are responsible for what is done with your account." },
      { h: "Your cloud accounts", p: "Live runs act in your own Google Cloud or Azure account, using your own sign-in. Review every plan before you run it. Each workflow stops for review before anything is applied." },
      { h: "AI suggestions", p: "Plans, diagnoses and summaries written by Claude are suggestions. Check them before acting on them." },
      { h: "Fair use", p: "Don't try to get around sign-in, approvals or rate limits, and don't use the console to harm other systems." },
      { h: "Changes", p: "This is a demonstration product. Features and these terms may change, and accounts may be removed." },
    ]} />
  );
}
