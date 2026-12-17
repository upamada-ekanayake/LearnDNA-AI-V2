import type { BadgeTone } from "@/components/kit/Badge";
import type { MappingStatus, MasteryState } from "@/lib/api/types";

export const MASTERY: Record<MasteryState, { label: string; icon: string }> = {
  not_assessed: { label: "Not assessed yet", icon: "\u25CB" },
  struggling: { label: "Struggling", icon: "\u25B2" },
  developing: { label: "Developing", icon: "\u25D0" },
  secure: { label: "Secure", icon: "\u2713" },
};

/** Colour reinforces the label and icon, it never replaces them. */
export const MASTERY_TONE: Record<MasteryState, BadgeTone> = {
  not_assessed: "neutral",
  struggling: "gap",
  developing: "uncertain",
  secure: "success",
};

export const MAPPING_TONE: Record<MappingStatus, BadgeTone> = {
  supported: "success",
  ambiguous: "uncertain",
  unsupported: "neutral",
};

export const BUTTON =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-4 py-2 font-semibold focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:opacity-60";
