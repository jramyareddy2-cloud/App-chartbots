import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy · R-Cloud-AI" };

export default function Privacy() {
  return (
    <LegalPage title="Privacy" updated="December 2026" sections={[
      { h: "What we store", p: "Your name, your email address and a one-way hash of your password. We never store your password itself. We also keep an activity log of the changes you make in the console, such as projects you create and deletions you request." },
      { h: "Cloud sign-ins", p: "When you connect Google Cloud or Azure for a Live run, the sign-in is kept encrypted in your browser for about an hour and is used only to make the cloud calls you ask for. R-Cloud-AI does not keep your cloud passwords." },
      { h: "AI features", p: "When you ask the Advanced planner to plan a change or look at an incident, the details of that request are sent to Anthropic's API to produce the answer. When the help chat can't answer a question from its built-in list, your question and the last few chat lines are sent to Google's Gemini API; your name, email and project details are not included. Don't type passwords or other secrets into the chat." },
      { h: "Sessions", p: "Signing in sets a secure, encrypted cookie. You are signed out after 3 minutes without activity, and at the latest after 12 hours." },
      { h: "Your account", p: "Ask an administrator to correct your details or delete your account at any time. You can change your name and password yourself on My profile." },
    ]} />
  );
}
