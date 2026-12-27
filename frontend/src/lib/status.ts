import type { LearningPathStep, SkillStatus } from "@/types/api";

export const STATUS_HEX: Record<SkillStatus, string> = {
  mastered: "#3FD8C2",
  developing: "#FFB547",
  gap: "#FF6B6B",
  no_data: "#8391A7",
  neutral: "#8391A7",
};

/** Same bands everywhere a learning-path step is drawn. */
export function stepStatus(step: Pick<LearningPathStep, "has_data" | "current_proficiency">): SkillStatus {
  if (!step.has_data || step.current_proficiency === null) return "no_data";
  return step.current_proficiency >= 55 ? "developing" : "gap";
}
