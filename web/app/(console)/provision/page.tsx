"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Boxes, FolderPlus, Rocket } from "lucide-react";
import { AddResource } from "@/components/add-resource";
import { NewProject } from "@/components/new-project";
import { useApp } from "@/components/app-provider";
import { PageBanner } from "@/components/page-banner";
import { money } from "@/lib/estate";
import { cn } from "@/lib/utils";

type Mode = "project" | "resource";

const OPTIONS: { id: Mode; icon: React.ComponentType<{ className?: string }>; title: string; text: string; tag: string }[] = [
  {
    id: "project",
    icon: FolderPlus,
    title: "New project",
    text: "A blank Google Cloud project or Azure resource group, reviewed and ready. Scripted steps, then STOP.",
    tag: "Real cloud · scripted steps",
  },
  {
    id: "resource",
    icon: Boxes,
    title: "Maintenance request",
    text: "Ask for a VM, cluster, database or app in an existing project. The built-in planner, or the Advanced planner if you choose, drafts an editable plan: deployed on the sample estate, or written as Terraform for your real project.",
    tag: "Guided plan · sample or real project",
  },
];

function Provision() {
  const params = useSearchParams();
  const router = useRouter();
  const mode: Mode = params.get("mode") === "resource" ? "resource" : "project";
  const choose = (m: Mode) => router.replace(`/provision?mode=${m}`, { scroll: false });
  const { resources, health } = useApp();
  const regions = new Set(resources.map((r) => r.region)).size;
  const spend = resources.reduce((a, r) => a + r.cost, 0);

  return (
    <div className="space-y-8">
      <PageBanner eyebrow="Provision" icon={Rocket} title="What do you want to create?"
        text="Start a new Google Cloud project or Azure resource group, or ask for a change to one you already have. Every plan stops for your review."
        stats={[
          { label: "Resources", value: resources.length },
          { label: "Regions in use", value: regions },
          { label: "Monthly run-rate", value: money(spend) },
          { label: "AI planner", value: health?.claude ? "Advanced ready" : "Local", tone: health?.claude ? "ok" : "warn" },
        ]} />

      <div role="radiogroup" aria-label="What to create" className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((o) => {
          const on = mode === o.id;
          return (
            <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => choose(o.id)}
              className={cn("flex gap-4 border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                on && "border-primary ring-1 ring-primary")}>
              <span className={cn("grid size-10 shrink-0 place-items-center rounded-md border", on ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
                <o.icon className="size-5" />
              </span>
              <span className="space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold">{o.title}</span>
                  <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{o.tag}</span>
                </span>
                <span className="block text-sm text-muted-foreground">{o.text}</span>
              </span>
            </button>
          );
        })}
      </div>

      {mode === "project" ? <NewProject /> : <AddResource />}
    </div>
  );
}

export default function ProvisionPage() {
  return (
    <React.Suspense fallback={null}>
      <Provision />
    </React.Suspense>
  );
}
