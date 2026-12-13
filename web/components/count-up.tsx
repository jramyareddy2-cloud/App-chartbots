"use client";

import * as React from "react";

/* Counts a figure up to its value ("$1,482", "14", "64%"), and glides to new values.
   Text that isn't a number is shown as it is. No motion under prefers-reduced-motion. */
export function CountUp({ value, ms = 900 }: { value: React.ReactNode; ms?: number }) {
  const m = typeof value === "number" ? ["", "", String(value), ""] : typeof value === "string" ? value.match(/^(\D*?)([\d,]+(?:\.\d+)?)(.*)$/) : null;
  const target = m ? Number(m[2].replace(/,/g, "")) : NaN;
  const [v, setV] = React.useState(0);
  const from = React.useRef(0);
  React.useEffect(() => {
    if (!Number.isFinite(target)) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { from.current = target; setV(target); return; }
    const start = performance.now(), a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - start) / ms)), cur = a + (target - a) * (1 - Math.pow(1 - k, 3));
      setV(cur); from.current = cur;
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  if (!m || !Number.isFinite(target)) return <>{value}</>;
  const dec = (m[2].split(".")[1] ?? "").length;
  const shown = v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return <><span aria-hidden>{m[1]}{shown}{m[3]}</span><span className="sr-only">{String(value)}</span></>;
}
