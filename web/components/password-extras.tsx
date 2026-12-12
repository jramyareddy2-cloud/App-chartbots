"use client";

import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/** Tracks Caps Lock from key events on a password field: spread `handlers` onto the input. */
export function useCapsLock() {
  const [on, setOn] = React.useState(false);
  const check = (e: React.KeyboardEvent | React.MouseEvent) => setOn(e.getModifierState?.("CapsLock") ?? false);
  return { on, handlers: { onKeyDown: check, onKeyUp: check, onMouseDown: check, onBlur: () => setOn(false) } };
}

export function CapsLockHint({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
      <TriangleAlert className="size-3.5" aria-hidden />Caps Lock is on
    </p>
  );
}

/** 0 = empty, 1 weak, 2 fair, 3 good, 4 strong. Length matters most; mixing character types helps. */
export function passwordScore(pw: string) {
  if (!pw) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (pw.length < 10) return 1;
  let s = 2;
  if (pw.length >= 12 && kinds >= 3) s = 3;
  if (pw.length >= 14 && kinds >= 3) s = 4;
  if (pw.length >= 16 && kinds >= 2) s = Math.max(s, 3);
  if (/^(.)\1+$/.test(pw) || /^(?:password|1234567890|qwertyuiop)/i.test(pw)) s = 1;
  return s;
}

const LABELS = ["", "Weak", "Fair", "Good", "Strong"];
const COLORS = ["", "bg-red-500", "bg-amber-500", "bg-sky-500", "bg-emerald-500"];
const TEXT = ["", "text-red-600 dark:text-red-400", "text-amber-700 dark:text-amber-300", "text-sky-700 dark:text-sky-300", "text-emerald-700 dark:text-emerald-300"];

export function StrengthMeter({ password, id }: { password: string; id?: string }) {
  const s = passwordScore(password);
  return (
    <div id={id} className="space-y-1">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-1.5 flex-1 rounded-full bg-muted transition-colors", s >= i && COLORS[s])} />
        ))}
      </div>
      <p className="flex justify-between text-xs text-muted-foreground">
        <span>At least 10 characters. Mix letters, numbers and symbols.</span>
        {s > 0 && <span className={cn("font-medium", TEXT[s])}>{LABELS[s]}</span>}
      </p>
    </div>
  );
}
