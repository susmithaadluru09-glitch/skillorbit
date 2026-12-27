import { useState } from "react";
import { Check, CheckCircle2, FileText, Sparkles, Upload } from "lucide-react";
import {
  confirmResumeSkills,
  fetchSampleResumeText,
  parseStudentResume,
} from "@/lib/api";
import type { ResumeSkillSuggestion, RoleSkillEntry, StudentDashboardResponse } from "@/types/api";

interface ResumeSkillUploadProps {
  studentId: string;
  canEdit: boolean;
  roleName: string;
  requirements: RoleSkillEntry[];
  onDashboardUpdated: (updated: StudentDashboardResponse, message: string) => void;
}

export function ResumeSkillUpload({ studentId, canEdit, roleName, requirements, onDashboardUpdated }: ResumeSkillUploadProps) {
  const [resumeText, setResumeText] = useState("");
  const [suggestions, setSuggestions] = useState<ResumeSkillSuggestion[]>([]);
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const [scoreMap, setScoreMap] = useState<Record<string, number>>({});
  const [parsing, setParsing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [parsedSource, setParsedSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmSuccess, setConfirmSuccess] = useState<string | null>(null);

  const applyParsedSuggestions = (filename: string, items: ResumeSkillSuggestion[]) => {
    setParsedSource(filename);
    setSuggestions(items);
    const initSelected: Record<string, boolean> = {};
    const initScores: Record<string, number> = {};
    for (const s of items) {
      initSelected[s.skill_id] = !s.measured;
      initScores[s.skill_id] = s.suggested_proficiency;
    }
    setSelectedMap(initSelected);
    setScoreMap(initScores);
    setConfirmSuccess(null);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setError(null);
    try {
      const res = await parseStudentResume(studentId, { file });
      applyParsedSuggestions(res.filename, res.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not parse uploaded resume.");
    } finally {
      setParsing(false);
      e.target.value = "";
    }
  };

  const handleAnalyzeText = async () => {
    if (!resumeText.trim()) {
      setError("Paste resume text or upload a file first.");
      return;
    }
    setParsing(true);
    setError(null);
    try {
      const res = await parseStudentResume(studentId, { resumeText });
      applyParsedSuggestions("Pasted resume text", res.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze resume text.");
    } finally {
      setParsing(false);
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    try {
      const text = await fetchSampleResumeText();
      setResumeText(text);
      setParsing(true);
      const res = await parseStudentResume(studentId, { resumeText: text });
      applyParsedSuggestions("Sample portfolio resume", res.suggestions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sample resume.");
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmSelected = async () => {
    const chosen = suggestions
      .filter((s) => selectedMap[s.skill_id])
      .map((s) => ({
        skill_id: s.skill_id,
        proficiency: Math.max(0, Math.min(100, Number(scoreMap[s.skill_id] ?? s.suggested_proficiency))),
      }));

    if (chosen.length === 0) {
      setError("Select at least one suggested skill to confirm.");
      return;
    }

    setConfirming(true);
    setError(null);
    try {
      const updated = await confirmResumeSkills(studentId, chosen);
      const msg = `Confirmed ${chosen.length} resume ${chosen.length === 1 ? "skill" : "skills"}. Target role match is now ${updated.active_role_match.match_pct.toFixed(1)}%.`;
      setConfirmSuccess(msg);
      onDashboardUpdated(updated, msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm resume skills.");
    } finally {
      setConfirming(false);
    }
  };

  const selectedCount = suggestions.filter((s) => selectedMap[s.skill_id]).length;

  return (
    <section className="space-y-6">
      <div className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 border-b border-[#232C3A] pb-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#FFB547]">
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Evidence Extraction with Human Confirmation</span>
            </div>
            <h2 className="mt-1 font-display text-3xl text-[#F3EFE6]">
              Resume Skill Extractor
            </h2>
            <p className="mt-1 text-sm text-[#9AA5B5]">
              Upload a `.txt`, `.md`, `.pdf`, or `.docx` resume (or paste text) to detect skills.{" "}
              {canEdit ? "Nothing is saved until you confirm the suggested items." : "This is a check only: faculty decide what is saved to your record."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={parsing}
              className="inline-flex h-9 items-center gap-1.5 well px-3 text-xs font-medium text-[#3FD8C2] hover:border-[#3FD8C2]"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Try sample resume</span>
            </button>

            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 btn-primary px-4 text-xs focus-within:outline-none focus-within:ring-2 focus-within:ring-[#FFB547] focus-within:ring-offset-2 focus-within:ring-offset-[#0A0E14]">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{parsing ? "Parsing..." : "Upload resume"}</span>
              <input
                data-testid="resume-upload-input"
                type="file"
                accept=".txt,.md,.pdf,.docx"
                disabled={parsing}
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Paste Text Area */}
        <div className="mt-4">
          <label htmlFor="resume-paste-textarea" className="block text-xs font-medium text-[#9AA5B5]">
            Or paste resume / project summary text
          </label>
          <textarea
            id="resume-paste-textarea"
            rows={4}
            value={resumeText}
            onChange={(e) => setResumeText(e.target.value)}
            placeholder="Paste bullet points mentioning Python, FastAPI, Docker, PostgreSQL, React..."
            className="mt-1.5 w-full well p-3 text-xs text-[#F3EFE6] placeholder:text-[#9AA5B5]/60"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              disabled={parsing || !resumeText.trim()}
              onClick={handleAnalyzeText}
              className="inline-flex h-8 items-center well px-3 text-xs font-medium text-[#F3EFE6] hover:border-[#FFB547] disabled:opacity-40"
            >
              Extract skills from text
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-xs text-[#FF6B6B]">
            {error}
          </p>
        )}

        {confirmSuccess && (
          <div
            data-testid="resume-confirm-success"
            className="mt-4 flex items-center gap-2 rounded-lg border border-[#3FD8C2]/40 bg-[#3FD8C2]/10 px-4 py-2.5 text-xs text-[#F3EFE6]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3FD8C2]" aria-hidden="true" />
            <span>{confirmSuccess}</span>
          </div>
        )}

        {/* Suggestions Review List */}
        {parsedSource && (
          <div className="mt-6 border-t border-[#232C3A] pt-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#F3EFE6]">
                  Suggested skills from {parsedSource} ({suggestions.length} found)
                </h3>
                <p className="text-xs text-[#9AA5B5]">
                  {canEdit
                    ? "A resume shows that a skill was used, not how well. Set a level for each one; it counts as self-reported until the student is assessed."
                    : "A resume shows that a skill was used, not how well. Ask your faculty to add the ones you want on your record."}
                </p>
              </div>
              {canEdit && suggestions.length > 0 && (
                <button
                  type="button"
                  disabled={confirming || selectedCount === 0}
                  onClick={handleConfirmSelected}
                  data-testid="confirm-resume-skills-btn"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#3FD8C2] px-4 text-xs font-semibold text-[#0A0E14] hover:bg-[#5ee6d2] disabled:opacity-50"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {confirming ? "Saving..." : `Confirm ${selectedCount} selected ${selectedCount === 1 ? "skill" : "skills"}`}
                  </span>
                </button>
              )}
            </div>

            {suggestions.length === 0 ? (
              <p className="mt-4 text-xs text-[#9AA5B5]">
                No matching catalog skills were detected in that document.
              </p>
            ) : (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {suggestions.map((sug) => {
                  const isChecked = Boolean(selectedMap[sug.skill_id]);
                  return (
                    <div
                      key={sug.skill_id}
                      className={`rounded-lg border p-3.5 text-xs ${
                        isChecked || !canEdit
                          ? "border-[#3FD8C2]/50 bg-[#0A0E14]"
                          : "border-[#232C3A] bg-[#0A0E14]/60 opacity-75"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex cursor-pointer items-start gap-2.5">
                          {canEdit && <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={sug.measured}
                            onChange={(e) =>
                              setSelectedMap((prev) => ({
                                ...prev,
                                [sug.skill_id]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 accent-[#3FD8C2]"
                          />}
                          <div>
                            <div className="font-semibold text-[#F3EFE6]">{sug.skill_name}</div>
                            <div className="text-xs text-[#9AA5B5]">
                              {sug.measured
                                ? `Already measured at ${Math.round(sug.current_proficiency ?? 0)}/100, so it stays as it is`
                                : `Matched: ${sug.matched_terms.join(", ")}`}
                            </div>
                          </div>
                        </label>

                        {canEdit && <label className="flex shrink-0 items-center gap-1 text-xs text-[#9AA5B5]">
                          <span>Score</span>
                          <input
                            type="number"
                            min={10}
                            max={100}
                            disabled={sug.measured}
                            value={scoreMap[sug.skill_id] ?? sug.suggested_proficiency}
                            onChange={(e) =>
                              setScoreMap((prev) => ({
                                ...prev,
                                [sug.skill_id]: Number(e.target.value),
                              }))
                            }
                            className="h-7 w-14 rounded border border-[#232C3A] bg-[#121822] px-1.5 font-mono-tabular text-xs text-[#F3EFE6]"
                          />
                        </label>}
                      </div>

                      <p className="mt-2 rounded bg-[#121822] px-2.5 py-1.5 text-xs text-[#9AA5B5]">
                        {sug.snippet}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="panel p-5 sm:p-6">
        <h3 className="font-display text-3xl">What a {roleName} resume should show</h3>
        <p className="mt-1 text-sm text-muted">
          Name the skill and what you built with it. The ones without marks gain the most from a resume line.
        </p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[...requirements].sort((a, b) => b.weight - a.weight).map((r) => (
            <li key={r.skill_id} className="well flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 font-medium">{r.skill_name}</span>
              <span className={`shrink-0 ${r.confidence === "None" ? "text-[#FFB547]" : r.gap <= 0 ? "text-[#3FD8C2]" : "text-muted"}`}>
                {r.confidence === "None" ? "No marks yet" : r.gap <= 0 ? `Met at ${Math.round(r.proficiency)}` : `${Math.floor(r.proficiency)}, needs ${Math.round(r.required_level)}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
