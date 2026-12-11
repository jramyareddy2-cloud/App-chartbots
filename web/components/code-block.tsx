"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";

export function CodeBlock({ code, className }: { code: string; className?: string }) {
  const [label, setLabel] = React.useState("Copy");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setLabel("Copied");
    } catch {
      setLabel("Select and copy");
    }
    setTimeout(() => setLabel("Copy"), 1600);
  };
  return (
    <div className={"relative " + (className ?? "")}>
      <Button size="sm" variant="ghost" onClick={copy}
        className="absolute top-2 right-2 border border-white/25 bg-white/10 text-[#efebe4] hover:bg-white/20 hover:text-white">
        {label}
      </Button>
      <pre className="overflow-x-auto rounded-md bg-ink p-4 pr-24 font-mono text-[13px] leading-relaxed whitespace-pre text-[#e9e4da]"><code>{code}</code></pre>
    </div>
  );
}
