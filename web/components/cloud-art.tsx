/* Cloud illustration: one large cloud (the platform) holding the AI spark, linked to
   two smaller clouds (Google Cloud and Azure). Drawn shapes only, no vendor logos.
   With animated, the clouds float, the links flow and data packets travel between them. */
// id must differ between copies on one page: a gradient defined inside a hidden copy can't paint a visible one.
export function CloudArt({ className, animated = false, id = "la" }: { className?: string; animated?: boolean; id?: string }) {
  const a = (cls: string) => (animated ? cls : undefined);
  const links = ["M118 182 C 90 200, 80 210, 70 214", "M282 182 C 310 200, 320 210, 330 214"];
  const cloud = "M10.4 23.5h12.4a4.9 4.9 0 0 0 .9-9.7 7.1 7.1 0 0 0-13.5 1.2 4.25 4.25 0 0 0 .2 8.5z";
  return (
    <svg viewBox="0 0 400 260" className={className ?? "h-auto w-full max-w-[420px]"} role="img" aria-label="A central cloud with an AI spark, connected to two smaller clouds">
      <defs>
        <linearGradient id={`${id}-main`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#dbeafe" /></linearGradient>
        <linearGradient id={`${id}-side`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7dd3fc" /><stop offset="1" stopColor="#3b82f6" /></linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#38bdf8" stopOpacity="0.35" /><stop offset="1" stopColor="#38bdf8" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="200" cy="120" r="125" fill={`url(#${id}-glow)`} />
      <g stroke="#7dd3fc" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" fill="none" opacity="0.9">
        {links.map((d) => <path key={d} d={d} className={a("rca-flow")} />)}
      </g>
      {animated && (
        <g className="rca-packets">
          {links.flatMap((d, i) => [0, 1].map((k) => (
            <circle key={`${i}-${k}`} r="3.2" fill={k ? "#a5f3fc" : "#38bdf8"} opacity="0">
              <animateMotion dur="2.8s" begin={`${i * 0.7 + k * 1.4}s`} repeatCount="indefinite" path={d} keyPoints={k ? "1;0" : "0;1"} keyTimes="0;1" calcMode="linear" />
              <animate attributeName="opacity" dur="2.8s" begin={`${i * 0.7 + k * 1.4}s`} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;0.15;0.85;1" />
            </circle>
          )))}
        </g>
      )}
      <g className={a("rca-float")}><g transform="translate(78 8) scale(7.6)">
        <path d={cloud} fill="#0b1220" opacity="0.35" transform="translate(0.5 0.9)" />
        <path d={cloud} fill={`url(#${id}-main)`} />
        <path d="M16.4 13.2c.45 2.85 1.35 3.75 4.2 4.2-2.85.45-3.75 1.35-4.2 4.2-.45-2.85-1.35-3.75-4.2-4.2 2.85-.45 3.75-1.35 4.2-4.2z" fill="#2563eb" />
      </g></g>
      <g className={a("rca-bob")}><g transform="translate(6 160) scale(3.4)"><path d={cloud} fill={`url(#${id}-side)`} /></g></g>
      <g className={a("rca-bob-late")}><g transform="translate(286 160) scale(3.4)"><path d={cloud} fill={`url(#${id}-side)`} /></g></g>
      <text x="62" y="252" textAnchor="middle" className="fill-slate-300 text-[13px] font-medium">Google Cloud</text>
      <text x="342" y="252" textAnchor="middle" className="fill-slate-300 text-[13px] font-medium">Azure</text>
      <path d="M320 34c.5 3.2 1.5 4.2 4.7 4.7-3.2.5-4.2 1.5-4.7 4.7-.5-3.2-1.5-4.2-4.7-4.7 3.2-.5 4.2-1.5 4.7-4.7z" fill="#e0f2fe" className={a("rca-twinkle")} />
      <path d="M84 56c.35 2.2 1 2.9 3.2 3.2-2.2.35-2.9 1-3.2 3.2-.35-2.2-1-2.9-3.2-3.2 2.2-.35 2.9-1 3.2-3.2z" fill="#bae6fd" className={a("rca-twinkle-late")} />
    </svg>
  );
}
