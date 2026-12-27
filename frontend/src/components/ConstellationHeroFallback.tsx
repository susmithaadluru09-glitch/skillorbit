import type { ConstellationEdge, ConstellationNode, LearningPathStep } from "@/types/api";

interface Props {
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  learningPath: LearningPathStep[];
  activeStepIndex: number;
  selectedNodeId: string | null;
  onSelectNode: (node: ConstellationNode) => void;
  reason: string;
}

function project2D(pos: [number, number, number]): [number, number] {
  const [x, y, z] = pos;
  const px = 320 + (x * 40 - z * 16);
  const py = 240 - (y * 48 - z * 12);
  return [Math.max(40, Math.min(600, px)), Math.max(40, Math.min(440, py))];
}

function nodeColor(node: ConstellationNode, isHead: boolean, isInPath: boolean): string {
  if (isHead) return "#FFB547";
  if (isInPath) return "#D69A42";
  if (node.status === "mastered") return "#3FD8C2";
  if (node.status === "gap") return "#FF6B6B";
  if (node.status === "no_data") return "#64748B";
  return "#8FA6C4";
}

export function ConstellationHeroFallback({
  nodes,
  edges,
  learningPath,
  activeStepIndex,
  selectedNodeId,
  onSelectNode,
  reason,
}: Props) {
  const posMap = new Map<string, [number, number]>();
  nodes.forEach((n) => posMap.set(n.id, project2D(n.position)));

  const pathIds = learningPath.map((s) => s.skill_id);
  const litSet = new Set(pathIds.slice(0, activeStepIndex + 1));
  const headId = pathIds[activeStepIndex];

  return (
    <div
      className="relative flex h-full w-full items-start justify-center overflow-hidden bg-[#04070E] md:items-center md:justify-end md:pr-8"
      aria-label={`2D skill galaxy diagram (${reason})`}
    >
      <div
        className="pointer-events-none absolute inset-0 z-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 52% 48% at 72% 46%, rgba(20, 78, 92, 0.22), transparent 65%), radial-gradient(ellipse 35% 32% at 78% 60%, rgba(255, 181, 71, 0.09), transparent 60%)",
        }}
      />

      <svg
        viewBox="0 0 640 480"
        className="relative z-10 h-[44vh] w-full max-w-[680px] select-none md:h-full md:max-h-[580px] md:w-[58%]"
        role="img"
        aria-label="Skill galaxy nodes and prerequisite paths"
      >
        {/* Central Core + 3 Thin Orbits */}
        <ellipse cx="320" cy="240" rx="88" ry="30" transform="rotate(-18 320 240)" fill="none" stroke="#3FD8C2" strokeOpacity="0.34" strokeWidth="0.9" />
        <ellipse cx="320" cy="240" rx="118" ry="40" transform="rotate(28 320 240)" fill="none" stroke="#FFB547" strokeOpacity="0.30" strokeWidth="0.9" />
        <ellipse cx="320" cy="240" rx="148" ry="50" transform="rotate(-8 320 240)" fill="none" stroke="#6D84A3" strokeOpacity="0.2" strokeWidth="0.8" />
        <circle cx="320" cy="240" r="11" fill="#0B1928" stroke="#3FD8C2" strokeWidth="1.2" />
        <circle cx="320" cy="240" r="4" fill="#FFB547" />

        {/* Curved Prerequisite Edges */}
        {edges.map((edge) => {
          const a = posMap.get(edge.source);
          const b = posMap.get(edge.target);
          if (!a || !b) return null;
          const isPathEdge = litSet.has(edge.source) && litSet.has(edge.target);
          const cx = (a[0] + b[0]) / 2;
          const cy = (a[1] + b[1]) / 2 - 16;
          return (
            <path
              key={`${edge.source}-${edge.target}`}
              d={`M ${a[0]} ${a[1]} Q ${cx} ${cy} ${b[0]} ${b[1]}`}
              fill="none"
              stroke={isPathEdge ? "#FFB547" : "#1C293B"}
              strokeWidth={isPathEdge ? 1.6 : 0.8}
              strokeOpacity={isPathEdge ? 0.9 : 0.6}
            />
          );
        })}

        {/* Active Learning Path Amber Trail */}
        {pathIds.length >= 2 && (
          <polyline
            fill="none"
            stroke="#FFB547"
            strokeWidth="1.5"
            strokeOpacity="0.85"
            points={pathIds
              .slice(0, activeStepIndex + 1)
              .map((id) => posMap.get(id))
              .filter((p): p is [number, number] => Boolean(p))
              .map((p) => `${p[0]},${p[1]}`)
              .join(" ")}
          />
        )}

        {/* Skill Nodes */}
        {nodes.map((node) => {
          const pt = posMap.get(node.id);
          if (!pt) return null;
          const isHead = headId === node.id;
          const isInPath = litSet.has(node.id);
          const isSelected = selectedNodeId === node.id;
          const rim = nodeColor(node, isHead, isInPath);
          const radius = node.in_recommended_path ? 6.2 : 3.4;

          return (
            <g
              key={node.id}
              transform={`translate(${pt[0]}, ${pt[1]})`}
              className="cursor-pointer"
              onClick={() => onSelectNode(node)}
              role="button"
              tabIndex={0}
              aria-label={`${node.name}, ${node.status}`}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectNode(node);
                }
              }}
            >
              <circle
                r={radius}
                fill="#0B121F"
                stroke={rim}
                strokeWidth={isHead || isSelected ? 2 : 1.3}
              />
              {(isHead || isSelected) ? (
                <text
                  x={radius + 6}
                  y="3"
                  fill="#F3EFE6"
                  fontSize="10.5"
                  fontWeight="600"
                  fontFamily="Geist, sans-serif"
                >
                  {node.path_step ? `${String(node.path_step).padStart(2, "0")} · ` : ""}
                  {node.name}
                </text>
              ) : node.path_step ? (
                <text
                  x={radius + 5}
                  y="3"
                  fill="#9AA5B5"
                  fontSize="9"
                  fontFamily="Geist Mono, monospace"
                >
                  {String(node.path_step).padStart(2, "0")}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
