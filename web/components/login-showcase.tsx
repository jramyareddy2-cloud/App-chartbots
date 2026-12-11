"use client";

import * as React from "react";

/* The login page headline: its last word changes every few seconds. */

const WORDS = ["operations.", "provisioning.", "troubleshooting.", "decisions."];

export function RotatingHeadline({ className }: { className?: string }) {
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % WORDS.length), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <h1 className={className}>
      One AI. Multiple clouds.{" "}
      <span className="whitespace-nowrap">
        Smarter{" "}
        <span key={WORDS[i]} className="rca-fade-up inline-block bg-gradient-to-r from-sky-300 to-cyan-300 bg-clip-text text-transparent">
          {WORDS[i]}
        </span>
      </span>
      <span className="sr-only"> Smarter operations.</span>
    </h1>
  );
}
