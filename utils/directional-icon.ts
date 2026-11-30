import { ChevronLeftIcon, ChevronRightIcon } from "@app/components/KubaiIcon";

/** Navigation glyphs mirror; logos, media controls and trend arrows do not. */
const directionalIcons: ReadonlySet<unknown> = new Set([
  ChevronLeftIcon,
  ChevronRightIcon,
]);

export function directionalIconClass(icon: unknown): string | undefined {
  return directionalIcons.has(icon) ? "rtl:rotate-180" : undefined;
}
