import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { LabelLayer, LabelProjector, type SceneLabel } from "./SceneLabels";
import type { FacultyHeatmapRow } from "@/types/api";

interface Props {
  rows: FacultyHeatmapRow[];
  programs: string[];
}

export function bandColor(score: number | null | undefined): string {
  if (score === null || score === undefined) return "#39455A";
  if (score >= 72) return "#3FD8C2";
  if (score >= 52) return "#FFB547";
  return "#FF6B6B";
}

const STEP = 0.46;
const BAR = 0.34;
const DEPTH = 0.95;

const vertexShader = /* glsl */ `
attribute vec3 aColor; attribute float aHeight; attribute float aDelay; attribute float aIndex;
uniform float uGrow; uniform float uHover; varying vec3 vColor; varying float vY; varying vec3 vN; varying float vHot;
void main(){
  float g = clamp(uGrow * 1.7 - aDelay * 0.7, 0.0, 1.0); g = 1.0 - pow(1.0 - g, 3.0);
  vColor = aColor; vN = normal; vHot = 1.0 - step(0.5, abs(aIndex - uHover));
  vec3 p = position; vY = (p.y + 0.5); p.y = vY * max(aHeight * g, 0.03);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`;
const fragmentShader = /* glsl */ `
varying vec3 vColor; varying float vY; varying vec3 vN; varying float vHot;
void main(){
  float top = step(0.5, vN.y); float side = 0.55 + 0.45 * abs(vN.z);
  vec3 col = vColor * mix(0.05 + 0.85 * pow(vY, 1.7) * side, 1.25, top);
  col = mix(col, vColor * 0.5 + 0.55, vHot * 0.65);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

type Layout = ReturnType<typeof buildLayout>;

function buildLayout(rows: FacultyHeatmapRow[], programs: string[]) {
  const ordered = rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.category.localeCompare(b.row.category) || (b.row.cohort_avg ?? 0) - (a.row.cohort_avg ?? 0));
  const labels: { name: string; x: number }[] = [];
  const bars: { x: number; z: number; value: number | null; index: number }[] = [];
  let x = 0, start = 0;
  ordered.forEach(({ row, index }, i) => {
    if (i > 0 && row.category !== ordered[i - 1].row.category) {
      labels.push({ name: ordered[i - 1].row.category, x: (start + x - STEP) / 2 });
      x += 0.55;
      start = x;
    }
    programs.forEach((p, z) => bars.push({ x, z: (z - (programs.length - 1) / 2) * DEPTH, value: row.by_program[p] ?? null, index: index * programs.length + z }));
    x += STEP;
  });
  if (ordered.length) labels.push({ name: ordered[ordered.length - 1].row.category, x: (start + x - STEP) / 2 });
  return { bars, labels, width: x - STEP };
}

function Bars({ rows, programs, layout, labels, layer, onHover }: Props & {
  layout: Layout; labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null>; onHover: (index: number | null) => void;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const world = useRef<THREE.Group>(null);
  const count = rows.length * programs.length;


  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.BoxGeometry(BAR, 1, DEPTH * 0.78);
    const color = new Float32Array(count * 3), height = new Float32Array(count), delay = new Float32Array(count), index = new Float32Array(count);
    const c = new THREE.Color();
    layout.bars.forEach((b, i) => {
      c.set(bandColor(b.value)).toArray(color, i * 3);
      height[i] = b.value === null ? 0.05 : (b.value / 100) * 4.4;
      delay[i] = b.x / layout.width;
      index[i] = i;
    });
    geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(color, 3));
    geometry.setAttribute("aHeight", new THREE.InstancedBufferAttribute(height, 1));
    geometry.setAttribute("aDelay", new THREE.InstancedBufferAttribute(delay, 1));
    geometry.setAttribute("aIndex", new THREE.InstancedBufferAttribute(index, 1));
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { uGrow: { value: 0 }, uHover: { value: -1 } } });
    return { geometry, material };
  }, [layout, count]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);

  // Invisible full-height boxes make the pointer target match what is drawn.
  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const matrix = new THREE.Matrix4();
    layout.bars.forEach((b, i) => m.setMatrixAt(i, matrix.makeTranslation(b.x - layout.width / 2, 0, b.z)));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [layout]);

  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  useFrame(({ pointer }, delta) => {
    material.uniforms.uGrow.value = Math.min(1, material.uniforms.uGrow.value + delta / 1.8);
    if (world.current) world.current.rotation.y = THREE.MathUtils.lerp(world.current.rotation.y, -0.2 + pointer.x * 0.2, 0.05);
    const fit = Math.max(0.95, 2.5 / (size.width / size.height));
    camera.position.set(0, 22 * fit, 38 * fit);
    camera.lookAt(0, 0.9, 0);
  });

  const hover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId === undefined) return;
    material.uniforms.uHover.value = e.instanceId;
    onHover(layout.bars[e.instanceId].index);
  };

  return (
    <group ref={world} rotation={[0, -0.2, 0]}>
      <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} onPointerMove={hover}
        onPointerOut={() => { material.uniforms.uHover.value = -1; onHover(null); }} />
      <LabelProjector labels={labels} layer={layer} />
    </group>
  );
}

export default function CohortTerrain3D({ rows, programs }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => buildLayout(rows, programs), [rows, programs]);
  const labels = useMemo<SceneLabel[]>(() => layout.labels.map((l) => ({
    key: l.name,
    position: [l.x - layout.width / 2, 0, (programs.length / 2) * DEPTH + 0.55],
    content: <span className="block w-24 text-center text-xs leading-tight text-[#CFC8BA]">{l.name}</span>,
  })), [layout, programs.length]);
  const [seen, setSeen] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const row = hovered === null ? null : rows[Math.floor(hovered / programs.length)];
  const program = hovered === null ? null : programs[hovered % programs.length];
  const value = row && program ? row.by_program[program] : null;

  return (
    <figure>
      <div ref={box} className="relative h-[340px] w-full sm:h-[480px]">
        <Canvas dpr={[1, 1.5]} frameloop={seen ? "always" : "never"} camera={{ fov: 15, position: [0, 22, 38], near: 1, far: 140 }} aria-hidden="true">
          <Bars rows={rows} programs={programs} layout={layout} labels={labels} layer={layer} onHover={setHovered} />
        </Canvas>
        <LabelLayer labels={labels} layer={layer} />
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 text-sm text-[#9AA5B5]">
        <span aria-live="off" className="text-base text-[#F3EFE6]">
          {row && program
            ? <>{row.skill_name}, {program}: <strong style={{ color: bandColor(value) }}>{value === null ? "no data" : value.toFixed(1)}</strong></>
            : `Each bar is one skill in one program: ${rows.length} skills, ${programs.length} programs deep`}
        </span>
        <span className="flex flex-wrap gap-5">
          {([["72 and up", 80], ["52 to 71", 60], ["Below 52", 30], ["No data", null]] as const).map(([label, v]) => (
            <span key={label} className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-[3px]" style={{ background: bandColor(v) }} aria-hidden="true" />{label}
            </span>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}
