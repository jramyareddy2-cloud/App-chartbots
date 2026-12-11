import { cn } from "@/lib/utils";

/* R-Cloud-AI mark: a cloud (infrastructure) holding an AI spark
   (intelligence), on a blue-to-cyan tile. */
export function LogoMark({ className }: { className?: string }) {
  /* The tile is a CSS gradient, not an SVG <defs> gradient: an id-based gradient breaks
     when the first copy of the logo sits in a hidden panel (as on phones). */
  return (
    <span role="img" aria-label="R-Cloud-AI logo"
      className={cn("inline-grid size-9 shrink-0 place-items-center rounded-[25%] bg-gradient-to-br from-[#2563eb] to-[#06b6d4]", className)}>
      <svg viewBox="0 0 32 32" className="size-full" aria-hidden>
        <path d="M10.4 23.5h12.4a4.9 4.9 0 0 0 .9-9.7 7.1 7.1 0 0 0-13.5 1.2 4.25 4.25 0 0 0 .2 8.5z" fill="#fff" />
        <path d="M16.4 13.2c.45 2.85 1.35 3.75 4.2 4.2-2.85.45-3.75 1.35-4.2 4.2-.45-2.85-1.35-3.75-4.2-4.2 2.85-.45 3.75-1.35 4.2-4.2z" fill="#2563eb" />
        <path d="M24.9 6.3c.2 1.15.55 1.5 1.7 1.7-1.15.2-1.5.55-1.7 1.7-.2-1.15-.55-1.5-1.7-1.7 1.15-.2 1.5-.55 1.7-1.7z" fill="#fff" />
      </svg>
    </span>
  );
}

export function Logo({ tagline = true, className }: { tagline?: boolean; className?: string }) {
  return (
    <span className={cn("flex flex-col gap-2.5", className)}>
      <span className="flex items-center gap-3">
        <LogoMark />
        <span className="text-[19px] font-semibold tracking-tight text-white">R-Cloud-AI</span>
      </span>
      {tagline && (
        <span className="flex flex-col leading-snug">
          <span className="text-[12.5px] whitespace-nowrap text-slate-300">Intelligence meets infrastructure</span>
          <span className="text-[12.5px] whitespace-nowrap text-slate-400 italic">A vision by Ramya</span>
        </span>
      )}
    </span>
  );
}
