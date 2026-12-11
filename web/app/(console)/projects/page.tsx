import { redirect } from "next/navigation";

// The New project workflow now lives on the Provision page.
export default function ProjectsPage() {
  redirect("/provision?mode=project");
}
