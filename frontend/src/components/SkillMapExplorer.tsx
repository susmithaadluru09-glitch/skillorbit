import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { ArrowRight, Box, ListFilter, Network, Search } from "lucide-react";
import type { ConstellationEdge, ConstellationNode, LearningPathStep } from "@/types/api";
import { canUseWebGL, useMediaQuery } from "@/lib/environment";
import { NearViewport } from "./NearViewport";
import { StatusBadge, formatScore } from "./StatusBadge";

const SkillMap3D = lazy(() => import("./SkillMap3D"));

interface SkillMapExplorerProps {
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  categories: string[];
  learningPath: LearningPathStep[];
  title?: string;
  subtitle?: string;
  onStartStep?: (step: LearningPathStep) => void;
}

export function SkillMapExplorer({
  nodes,
  edges,
  categories,
  learningPath,
  title = "Interactive 3D Skill Graph",
  subtitle = "Click any skill node to inspect mastery, evidence confidence, prerequisites, and dependent skills.",
}: SkillMapExplorerProps) {
  const compact = useMediaQuery("(max-width: 767px)");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const webglSupported = useMemo(() => canUseWebGL(), []);
  // The list is easier to use on a phone; either view can still be chosen.
  const [viewMode, setViewMode] = useState<"3d" | "2d">(compact ? "2d" : "3d");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [showPathOnly, setShowPathOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => learningPath[0]?.skill_id ?? nodes[0]?.id ?? null,
  );
  useEffect(() => {
    if (!nodes.some((n) => n.id === selectedId)) {
      setSelectedId(learningPath[0]?.skill_id ?? nodes[0]?.id ?? null);
    }
  }, [nodes, learningPath, selectedId]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const pathBySkillId = useMemo(
    () => new Map(learningPath.map((s) => [s.skill_id, s])),
    [learningPath],
  );

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedPathStep = selectedId ? pathBySkillId.get(selectedId) ?? null : null;

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes
      .filter((n) => selectedCategory === "All" || n.category === selectedCategory)
      .filter((n) => !showPathOnly || n.in_recommended_path)
      .filter((n) => !q || n.name.toLowerCase().includes(q) || n.category.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.in_recommended_path !== b.in_recommended_path) {
          return a.in_recommended_path ? -1 : 1;
        }
        return (a.path_step ?? 999) - (b.path_step ?? 999) || a.depth - b.depth;
      });
  }, [nodes, selectedCategory, showPathOnly, searchQuery]);

  const effective3D = viewMode === "3d" && webglSupported && !reducedMotion;

  return (
    <div className="panel p-5 sm:p-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 border-b border-[#232C3A] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h3 className="font-display text-2xl tracking-tight text-[#F3EFE6] sm:text-3xl">
            {title}
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-[#9AA5B5]">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPathOnly((v) => !v)}
            aria-pressed={showPathOnly}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              showPathOnly
                ? "border-[#FFB547] bg-[#FFB547]/15 text-[#FFB547]"
                : "border-[#232C3A] bg-[#0A0E14] text-[#9AA5B5] hover:text-[#F3EFE6]"
            }`}
          >
            <ListFilter className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Learning path only</span>
          </button>

          <div
            role="group"
            aria-label="Skill map view mode"
            className="inline-flex well p-0.5"
          >
            <button
              type="button"
              disabled={!webglSupported || reducedMotion}
              onClick={() => setViewMode("3d")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                effective3D
                  ? "bg-[#1E2634] text-[#F3EFE6]"
                  : "text-[#9AA5B5] hover:text-[#F3EFE6]"
              }`}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              <span>3D Map</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("2d")}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                !effective3D
                  ? "bg-[#1E2634] text-[#F3EFE6]"
                  : "text-[#9AA5B5] hover:text-[#F3EFE6]"
              }`}
            >
              <Network className="h-3.5 w-3.5" aria-hidden="true" />
              <span>2D List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Category Filter Pills & Search */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {["All", ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                selectedCategory === cat
                  ? "border-[#FFB547] bg-[#FFB547]/15 text-[#FFB547]"
                  : "border-[#232C3A] bg-[#0A0E14] text-[#9AA5B5] hover:text-[#F3EFE6]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <label className="relative block w-full sm:w-56">
          <span className="sr-only">Filter skills by name</span>
          <Search
            className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#9AA5B5]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter skills..."
            className="h-8 w-full well pl-8 pr-3 text-xs text-[#F3EFE6] placeholder:text-[#9AA5B5]/60"
          />
        </label>
      </div>

      {/* Legend (Color + Icon + Meaning) */}
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[#9AA5B5]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#3FD8C2]" aria-hidden="true" />
          Mastered: target met
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#FFB547]" aria-hidden="true" />
          Developing, or on the path (amber ring)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#FF6B6B]" aria-hidden="true" />
          Priority gap
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#8391A7]" aria-hidden="true" />
          No data: hollow planet
        </span>
      </div>

      {/* Main Split: Interactive Canvas / 2D List + Detail Drawer */}
      <div className="mt-5 grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          {effective3D ? (
            <>
            <div className="relative h-[440px] w-full overflow-hidden lg:h-[600px] well">
              <NearViewport className="h-full w-full">
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-xs text-[#9AA5B5]">
                    Loading 3D skill graph...
                  </div>
                }
              >
                <SkillMap3D
                  nodes={nodes}
                  edges={edges}
                  selectedId={selectedId}
                  onSelect={(node) => setSelectedId(node.id)}
                  highlightedCategory={selectedCategory === "All" ? null : selectedCategory}
                  showPathOnly={showPathOnly}
                />
              </Suspense>
              </NearViewport>
            </div>
            <p className="mt-3 text-sm text-[#9AA5B5]">Drag to turn. Click a planet{learningPath.length > 0 ? ", or a numbered step here," : ""} for details.</p>
            {learningPath.length > 0 && (
              <ol className="mt-3 grid gap-x-5 gap-y-1 sm:grid-cols-2">
                {learningPath.map((step, i) => (
                  <li key={step.skill_id}>
                    <button
                      type="button" aria-pressed={selectedId === step.skill_id} onClick={() => setSelectedId(step.skill_id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-[#1A2230] ${selectedId === step.skill_id ? "bg-[#1A2230] font-semibold text-[#F3EFE6]" : "text-[#CFC8BA]"}`}
                    >
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-[#FFB547] text-xs font-bold tabular-nums text-[#FFB547]">{nodeById.get(step.skill_id)?.path_step ?? i + 1}</span>
                      {step.skill_name}
                    </button>
                  </li>
                ))}
              </ol>
            )}
            </>
          ) : (
            <div className="max-h-[440px] lg:max-h-[600px] space-y-2 overflow-y-auto well p-3">
              {(!webglSupported || reducedMotion) && (
                <p className="mb-2 rounded border border-[#232C3A] bg-[#121822] px-3 py-1.5 text-xs text-[#9AA5B5]">
                  Showing structured 2D list view ({reducedMotion ? "reduced motion enabled" : "WebGL fallback active"}).
                </p>
              )}
              {filteredNodes.length === 0 ? (
                <p className="py-12 text-center text-sm text-[#9AA5B5]">
                  No skills match the active filter.
                </p>
              ) : (
                filteredNodes.map((node) => {
                  const selected = node.id === selectedId;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedId(node.id)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        selected
                          ? "border-[#FFB547] bg-[#FFB547]/10"
                          : "border-[#232C3A] bg-[#121822] hover:border-[#3A4659]"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {node.path_step && (
                            <span className="rounded bg-[#FFB547]/20 px-1.5 py-0.5 font-mono-tabular text-xs font-semibold text-[#FFB547]">
                              Step {node.path_step}
                            </span>
                          )}
                          <span className="truncate text-sm font-medium text-[#F3EFE6]">
                            {node.name}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#9AA5B5]">
                          {node.category} · Tier {node.depth + 1} · {node.prerequisites.length} prereqs
                        </p>
                      </div>
                      <StatusBadge
                        status={node.status}
                        proficiency={node.proficiency}
                        hasData={node.has_data}
                      />
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right Detail Inspector */}
        <div className="min-w-0 lg:col-span-4">
          {selectedNode ? (
            <div className="flex h-full flex-col justify-between well p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#9AA5B5]">
                    {selectedNode.category}, orbit {selectedNode.depth + 1}
                  </span>
                  <StatusBadge
                    status={selectedNode.status}
                    proficiency={selectedNode.proficiency}
                    hasData={selectedNode.has_data}
                  />
                </div>

                <h4 className="mt-2 font-display text-2xl text-[#F3EFE6]">
                  {selectedNode.name}
                </h4>

                <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-[#232C3A] bg-[#121822] p-3">
                  <div>
                    <div className="text-xs text-[#9AA5B5]">Current proficiency</div>
                    <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-[#F3EFE6]">
                      {formatScore(selectedNode.proficiency, selectedNode.has_data)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9AA5B5]">Role target and confidence</div>
                    <div className="mt-0.5 font-mono-tabular text-sm font-medium text-[#F3EFE6]">
                      {selectedNode.required_level
                        ? `${Math.round(selectedNode.required_level)}`
                        : "Supporting skill"}
                      {selectedNode.has_data ? `, ${(selectedNode.confidence ?? "low").toLowerCase()} confidence` : ", not assessed yet"}
                    </div>
                  </div>
                </div>

                {/* Prerequisites */}
                <div className="mt-4">
                  <div className="text-xs font-medium text-[#9AA5B5]">
                    Prerequisites ({selectedNode.prerequisites.length})
                  </div>
                  {selectedNode.prerequisites.length === 0 ? (
                    <p className="mt-1 text-xs text-[#9AA5B5]/80">
                      None. You can start here.
                    </p>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {selectedNode.prerequisites.map((preId) => {
                        const preNode = nodeById.get(preId);
                        if (!preNode) return null;
                        return (
                          <button
                            key={preId}
                            type="button"
                            onClick={() => setSelectedId(preId)}
                            className="inline-flex items-center gap-1 rounded border border-[#232C3A] bg-[#121822] px-2 py-1 text-xs text-[#F3EFE6] hover:border-[#FFB547]"
                          >
                            <span>{preNode.name}</span>
                            <span className="font-mono-tabular text-[#9AA5B5]">
                              {preNode.has_data && preNode.proficiency !== null
                                ? `${Math.round(preNode.proficiency)}`
                                : "No data"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Dependents */}
                <div className="mt-4">
                  <div className="text-xs font-medium text-[#9AA5B5]">
                    Unlocks ({selectedNode.dependents.length})
                  </div>
                  {selectedNode.dependents.length === 0 ? (
                    <p className="mt-1 text-xs text-[#9AA5B5]/80">Nothing further depends on this skill.</p>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {selectedNode.dependents.map((depId) => {
                        const depNode = nodeById.get(depId);
                        if (!depNode) return null;
                        return (
                          <button
                            key={depId}
                            type="button"
                            onClick={() => setSelectedId(depId)}
                            className="inline-flex items-center gap-1 rounded border border-[#232C3A] bg-[#121822] px-2 py-1 text-xs text-[#9AA5B5] hover:border-[#3FD8C2] hover:text-[#F3EFE6]"
                          >
                            <span>{depNode.name}</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Recommendation Context if in Path */}
              {selectedPathStep && (
                <div className="mt-4 rounded-lg border border-[#FFB547]/35 bg-[#FFB547]/10 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#FFB547]">
                    <span>Learning Path Step {selectedPathStep.step}</span>
                    <span>{selectedPathStep.estimated_hours}h, {selectedPathStep.resource_level}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#F3EFE6]">
                    {selectedPathStep.reason}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center well p-6 text-sm text-[#9AA5B5]">
              Select a skill node to view proficiency evidence and prerequisite links.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
