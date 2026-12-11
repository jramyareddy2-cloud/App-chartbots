"use client";

import { useApp } from "@/components/app-provider";

/** The raw A2UI stream: what the server sent and the userActions this page sent back. */
export function A2Inspector() {
  const { a2log } = useApp();
  if (!a2log.length) return <p className="text-sm text-muted-foreground">No A2UI messages yet. Ask for something to see the stream.</p>;
  return (
    <ol className="max-h-[28rem] space-y-2 overflow-y-auto text-xs">
      {a2log.map((e) => {
        const kind = Object.keys(e.msg)[0];
        return (
          <li key={e.id} className="border bg-card">
            <details>
              <summary className="cursor-pointer px-3 py-2 font-mono">
                <span className={e.dir === "in" ? "text-muted-foreground" : "font-semibold"}>{e.dir === "in" ? "server → client" : "client → server"}</span>{" "}
                {kind}
              </summary>
              <pre className="overflow-x-auto bg-ink p-3 text-[#efebe4]">{JSON.stringify(e.msg, null, 2)}</pre>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
