import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** The fixed "No organization" parent is stored as "no-org"; show it by its name everywhere. */
export const NO_ORG = "no-org";
export const orgLabel = (org: string) => (org === NO_ORG ? "No organization" : org);
