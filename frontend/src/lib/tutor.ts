import type { BehaviourId, Pathway } from "@/types/api";

/** The paper's three teaching pathways, in plain words. */
export const PATHWAYS: Record<Pathway, { label: string; plain: string; color: string }> = {
  remediation: { label: "Remediation", plain: "go back and strengthen the basics", color: "#FF8F8F" },
  scaffolding: { label: "Scaffolding", plain: "right level, keep going with hints", color: "#FFB547" },
  advancement: { label: "Advancement", plain: "ready for the next skill", color: "#3FD8C2" },
};

export const BEHAVIOURS: Record<BehaviourId, { label: string; plain: string; missing: string }> = {
  persistence: {
    label: "Persistence",
    plain: "Keeps trying after a wrong answer instead of giving up",
    missing: "Shows once a first try goes wrong",
  },
  decomposition: {
    label: "Problem breakdown",
    plain: "Fixes code in small steps instead of rewriting all of it",
    missing: "Shows once a coding answer is corrected",
  },
  velocity: {
    label: "Response speed",
    plain: "50 is the expected time, higher is faster",
    missing: "Shows after the first answer",
  },
};

export const percent = (chance: number) => `${Math.round(chance * 100)}%`;
