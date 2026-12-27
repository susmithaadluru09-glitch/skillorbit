import { useEffect, useRef, useState } from "react";
import type { SkillProficiencyItem } from "@/types/api";

const SOURCES = [
  { key: "courses", field: "course_avg", label: "Courses", color: ["#3FD8C2", "#1E8E80", "#136358"] },
  { key: "projects", field: "project_avg", label: "Projects", color: ["#F3EFE6", "#B7AE9C", "#857D6E"] },
  { key: "assessments", field: "assessment_avg", label: "Assessments", color: ["#FFB547", "#C67A17", "#8F540B"] },
] as const;

const HALF = 118;
const iso = (x: number, y: number, z: number) => `${(x - y) * 0.866},${(x + y) * 0.5 - z}`;

function Slab({ height, color }: { height: number; color: readonly string[] }) {
  const a = -HALF, b = HALF;
  return (
    <>
      <polygon points={[iso(a, b, 0), iso(b, b, 0), iso(b, b, height), iso(a, b, height)].join(" ")} fill={color[1]} />
      <polygon points={[iso(b, a, 0), iso(b, b, 0), iso(b, b, height), iso(b, a, height)].join(" ")} fill={color[2]} />
      <polygon points={[iso(a, a, height), iso(b, a, height), iso(b, b, height), iso(a, b, height)].join(" ")} fill={color[0]} />
      <polyline points={[iso(a, b, height), iso(b, b, height), iso(b, a, height)].join(" ")} fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.5" />
    </>
  );
}

/** One real score taken apart: each slab is a source, and its thickness is the weight that source carried. */
export function EvidenceStack({ skill }: { skill: SkillProficiencyItem }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setOpen(true), { threshold: 0.45 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const parts = SOURCES.flatMap((s) => {
    const score = skill[s.field];
    const weight = skill.weights_used[s.key] ?? 0;
    return score === null || weight === 0 ? [] : [{ ...s, score, weight }];
  });
  let base = 0;
  const slabs = parts.map((p) => {
    const height = 14 + p.weight * 130;
    const slab = { ...p, height, base };
    base += height;
    return slab;
  });

  return (
    <div ref={ref} className="grid items-center gap-8 sm:grid-cols-[1.15fr_1fr]">
      <svg viewBox="-215 -395 430 525" className="w-full max-w-[430px]" aria-hidden="true">
        <ellipse cx="0" cy="8" rx="196" ry="104" fill="#000" opacity="0.45" style={{ filter: "blur(16px)" }} />
        {slabs.map((s, i) => (
          <g key={s.key} style={{ transform: `translateY(${-s.base - (open ? i * 40 : 0)}px)`, transition: "transform 900ms cubic-bezier(0.16,1,0.3,1)" }}>
            <Slab height={s.height} color={s.color} />
          </g>
        ))}
      </svg>
      <div>
        <p className="font-display text-8xl leading-[0.8] text-accent">{Math.round(skill.proficiency)}</p>
        <p className="mt-3 text-base text-[#CFC8BA]">{skill.skill_name}, from {skill.evidence_count} records</p>
        <dl className="mt-6 space-y-3">
          {[...slabs].reverse().map((s) => (
            <div key={s.key} className="flex items-center gap-3 text-base">
              <span className="h-4 w-4 shrink-0 rounded-[4px]" style={{ background: s.color[0] }} aria-hidden="true" />
              <dt className="flex-1 text-[#F3EFE6]">{s.label}</dt>
              <dd className="tabular-nums text-[#9AA5B5]">
                <span className="font-semibold text-[#F3EFE6]">{s.score.toFixed(1)}</span> at {Math.round(s.weight * 100)}%
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
