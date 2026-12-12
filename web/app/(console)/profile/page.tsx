import { Suspense } from "react";
import { ProfilePage } from "@/components/profile-page";

export const metadata = { title: "My profile · R-Cloud-AI" };

export default function Page() {
  return <Suspense fallback={null}><ProfilePage /></Suspense>;
}
