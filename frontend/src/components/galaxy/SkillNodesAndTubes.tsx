import { useEffect, useMemo, useRef, useState } from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ConstellationEdge, ConstellationNode, LearningPathStep } from "@/types/api";

interface SkillNodesAndTubesProps {
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  learningPath: LearningPathStep[];
  activeStepIndex: number;
  scrollProgress: number;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  onHoverNode: (node: ConstellationNode | null) => void;
  onSelectNode: (node: ConstellationNode) => void;
  paused: boolean;
  lowQuality: boolean;
  isCompact: boolean;
}

const PREREQ_TUBE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PREREQ_TUBE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAlpha;
  uniform float uPhase;
  uniform vec3 uBaseColor;
  uniform vec3 uPulseColor;
  varying vec2 vUv;

  void main() {
    float wave = fract(vUv.x * 1.2 - uTime * 0.38 + uPhase);
    float pulse = smoothstep(0.0, 0.14, wave) * (1.0 - smoothstep(0.14, 0.34, wave));
    vec3 col = mix(uBaseColor, uPulseColor, pulse * 0.85);
    float a = (0.14 + pulse * 0.42) * uAlpha;
    gl_FragColor = vec4(col, a);
  }
`;

const TRAIL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uAlpha;
  varying vec2 vUv;

  void main() {
    float edgeSoft = 0.035;
    float drawn = 1.0 - smoothstep(uProgress - edgeSoft, uProgress + 0.004, vUv.x);
    if (drawn <= 0.01) discard;

    // Elegant thin amber fiber-optic thread with a single crisp travelling pulse
    float travel = fract(vUv.x * 1.8 - uTime * 0.55);
    float pulse = smoothstep(0.0, 0.12, travel) * (1.0 - smoothstep(0.12, 0.28, travel));
    float headGlow = exp(-abs(vUv.x - uProgress) * 32.0);

    vec3 amber = vec3(0.95, 0.65, 0.24);
    vec3 warmGold = vec3(1.0, 0.84, 0.52);
    vec3 col = mix(amber, warmGold, clamp(pulse * 0.55 + headGlow * 0.8, 0.0, 1.0));

    // Only active pulse + frontier head push subtly past 1.0 for controlled low-strength bloom
    float hdr = 1.0 + (pulse * 0.22 + headGlow * 0.45);
    float alpha = drawn * (0.72 + headGlow * 0.28) * uAlpha;
    gl_FragColor = vec4(col * hdr, alpha);
  }
`;

const RIM_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RIM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  uniform float uOpacity;
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec3 n = normalize(vNormalView);
    vec3 v = normalize(vViewPos);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.3);
    gl_FragColor = vec4(uColor * uStrength, fresnel * uOpacity);
  }
`;

function getRimHex(node: ConstellationNode, isActiveStep: boolean, isCompletedInPath: boolean): string {
  if (isActiveStep) return "#FFB547";
  if (isCompletedInPath) return "#E6A546";
  if (node.status === "mastered") return "#3FD8C2";
  if (node.status === "gap") return "#FF6B6B";
  if (node.status === "no_data") return "#64748B";
  return "#8FA6C4";
}

function deterministicScatter(id: string, index: number): [number, number, number] {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const a = ((hash & 0xff) / 255) * Math.PI * 2;
  const b = (((hash >> 8) & 0xff) / 255 - 0.5) * Math.PI;
  const r = 10.5 + (index % 5) * 1.4;
  return [
    Math.cos(a) * Math.cos(b) * r,
    Math.sin(b) * r * 0.65,
    Math.sin(a) * Math.cos(b) * r,
  ];
}

function makeCurvedTube(a: THREE.Vector3, b: THREE.Vector3, radius: number, radialSegs: number): THREE.TubeGeometry {
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const len = b.distanceTo(a);
  const radialOut = mid.clone().normalize();
  if (radialOut.lengthSq() < 0.001) radialOut.set(0, 1, 0);
  mid.addScaledVector(radialOut, Math.min(0.85, len * 0.18));
  mid.y += Math.min(0.4, len * 0.1);
  const curve = new THREE.CatmullRomCurve3([a.clone(), mid, b.clone()]);
  return new THREE.TubeGeometry(curve, 24, radius, radialSegs, false);
}

export function SkillNodesAndTubes({
  nodes,
  edges,
  learningPath,
  activeStepIndex,
  scrollProgress,
  selectedNodeId,
  hoveredNodeId,
  onHoverNode,
  onSelectNode,
  paused,
  lowQuality,
  isCompact,
}: SkillNodesAndTubesProps) {
  const startTimeRef = useRef<number | null>(null);
  const [assembled, setAssembled] = useState(false);

  const targetPositions = useMemo(() => nodes.map((n) => new THREE.Vector3(...n.position)), [nodes]);
  const scatteredPositions = useMemo(
    () => nodes.map((n, idx) => deterministicScatter(n.id, idx)),
    [nodes]
  );

  const nodeGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const trailHeadRef = useRef<THREE.Mesh>(null);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const stepOrderIds = useMemo(() => learningPath.map((s) => s.skill_id), [learningPath]);
  const pathSet = useMemo(() => new Set(stepOrderIds), [stepOrderIds]);
  const headNodeId = stepOrderIds[Math.min(Math.max(0, activeStepIndex), Math.max(0, stepOrderIds.length - 1))] ?? null;
  const completedInPathSet = useMemo(
    () => new Set(stepOrderIds.slice(0, activeStepIndex + 1)),
    [stepOrderIds, activeStepIndex]
  );

  const targetTrailProgress = useMemo(() => {
    if (stepOrderIds.length <= 1) return 1;
    // Map scroll cleanly from first step (0.04) to current active step
    const base = activeStepIndex / (stepOrderIds.length - 1);
    const fine = Math.max(base, scrollProgress);
    return Math.min(1, Math.max(0.05, fine));
  }, [stepOrderIds.length, activeStepIndex, scrollProgress]);

  // Curved prerequisite tubes connecting path nodes (and subtle dim background connections)
  const tubeEntries = useMemo(() => {
    const radialSegs = lowQuality ? 5 : 6;
    return edges
      .map((e, idx) => {
        const src = nodeMap.get(e.source);
        const dst = nodeMap.get(e.target);
        if (!src || !dst) return null;
        const isPathConnected = pathSet.has(e.source) && pathSet.has(e.target);
        // Keep background non-path connections understated so the path stays clean
        if (!isPathConnected && idx % 2 === 1) return null;

        const a = new THREE.Vector3(...src.position);
        const b = new THREE.Vector3(...dst.position);
        const geometry = makeCurvedTube(a, b, isPathConnected ? 0.01 : 0.006, radialSegs);
        const material = new THREE.ShaderMaterial({
          vertexShader: PREREQ_TUBE_VERT,
          fragmentShader: PREREQ_TUBE_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uTime: { value: 0 },
            uAlpha: { value: 0 },
            uPhase: { value: (idx * 0.23) % 1.0 },
            uBaseColor: { value: new THREE.Color(isPathConnected ? "#1D4D5C" : "#112236") },
            uPulseColor: { value: new THREE.Color(isPathConnected ? "#3FD8C2" : "#35667A") },
          },
        });
        return { key: `${e.source}-${e.target}`, geometry, material, isPathConnected };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [edges, nodeMap, pathSet, lowQuality]);

  useEffect(() => {
    return () => {
      tubeEntries.forEach((t) => {
        t.geometry.dispose();
        t.material.dispose();
      });
    };
  }, [tubeEntries]);

  // Thin, elegant amber light trail connecting the topological learning path
  const trailData = useMemo(() => {
    const pts = stepOrderIds
      .map((id) => nodeMap.get(id))
      .filter((n): n is ConstellationNode => Boolean(n))
      .map((n) => new THREE.Vector3(...n.position));
    if (pts.length < 2) return null;

    const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.35);
    const geometry = new THREE.TubeGeometry(curve, 112, 0.0095, lowQuality ? 6 : 8, false);
    const material = new THREE.ShaderMaterial({
      vertexShader: PREREQ_TUBE_VERT,
      fragmentShader: TRAIL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0.05 },
        uAlpha: { value: 0 },
      },
    });
    return { curve, geometry, material };
  }, [stepOrderIds, nodeMap, lowQuality]);

  useEffect(() => {
    return () => {
      if (trailData) {
        trailData.geometry.dispose();
        trailData.material.dispose();
      }
    };
  }, [trailData]);

  // Reusable rim materials keyed by role/status so we keep shader count tiny
  const rimMaterials = useMemo(() => {
    const mk = (hex: string, strength: number, opacity: number) =>
      new THREE.ShaderMaterial({
        vertexShader: RIM_VERT,
        fragmentShader: RIM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(hex) },
          uStrength: { value: strength },
          uOpacity: { value: opacity },
        },
      });
    return {
      active: mk("#FFB547", 1.35, 0.95),
      path: mk("#E6A546", 1.05, 0.72),
      mastered: mk("#3FD8C2", 0.9, 0.58),
      gap: mk("#FF6B6B", 0.95, 0.65),
      developing: mk("#8FA6C4", 0.75, 0.48),
      no_data: mk("#64748B", 0.65, 0.42),
      dim: mk("#475E7B", 0.45, 0.25),
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(rimMaterials).forEach((m) => m.dispose());
    };
  }, [rimMaterials]);

  useFrame((state) => {
    if (startTimeRef.current === null) {
      startTimeRef.current = state.clock.elapsedTime;
    }
    const elapsed = state.clock.elapsedTime - startTimeRef.current;

    // 2.5s intro assembly
    const assembleRaw = Math.min(1, elapsed / 2.5);
    const assemble = 1 - Math.pow(1 - assembleRaw, 3);
    if (!assembled && assembleRaw >= 0.78) {
      setAssembled(true);
    }

    for (let i = 0; i < nodes.length; i++) {
      const target = targetPositions[i];
      const start = scatteredPositions[i];
      const isPath = pathSet.has(nodes[i].id);
      const amp = isPath ? 0.032 : 0.045;
      const driftX = paused ? 0 : Math.sin(elapsed * 0.36 + i * 0.7) * amp * assemble;
      const driftY = paused ? 0 : Math.cos(elapsed * 0.32 + i * 0.9) * amp * assemble;
      const driftZ = paused ? 0 : Math.sin(elapsed * 0.28 + i * 1.1) * amp * assemble;

      const x = THREE.MathUtils.lerp(start[0], target.x, assemble) + driftX;
      const y = THREE.MathUtils.lerp(start[1], target.y, assemble) + driftY;
      const z = THREE.MathUtils.lerp(start[2], target.z, assemble) + driftZ;

      const grp = nodeGroupRefs.current[i];
      if (grp) {
        grp.position.set(x, y, z);
        const isHovered = hoveredNodeId === nodes[i].id || selectedNodeId === nodes[i].id;
        const isHead = headNodeId === nodes[i].id;
        const targetScale = isHovered ? 1.22 : isHead ? 1.12 : 1.0;
        grp.scale.setScalar(THREE.MathUtils.lerp(grp.scale.x, targetScale, 0.14));
      }
    }

    const tubeAlpha = Math.max(0, (assembleRaw - 0.35) / 0.65);
    for (const entry of tubeEntries) {
      if (!paused) entry.material.uniforms.uTime.value = elapsed;
      entry.material.uniforms.uAlpha.value = tubeAlpha * (entry.isPathConnected ? 0.95 : 0.45);
    }

    if (trailData) {
      if (!paused) trailData.material.uniforms.uTime.value = elapsed;
      trailData.material.uniforms.uAlpha.value = tubeAlpha;
      const currProg = THREE.MathUtils.lerp(
        trailData.material.uniforms.uProgress.value,
        targetTrailProgress,
        0.12
      );
      trailData.material.uniforms.uProgress.value = currProg;

      if (trailHeadRef.current) {
        const pt = trailData.curve.getPointAt(Math.max(0.001, Math.min(0.999, currProg)));
        trailHeadRef.current.position.copy(pt);
        trailHeadRef.current.visible = tubeAlpha > 0.1;
      }
    }
  });

  const sphereSegments = lowQuality ? 16 : 26;

  return (
    <group>
      {/* Curved Prerequisite Tubes */}
      {tubeEntries.map((t) => (
        <mesh key={t.key} geometry={t.geometry} material={t.material} />
      ))}

      {/* Thin Elegant Amber Light Trail */}
      {trailData && (
        <>
          <mesh geometry={trailData.geometry} material={trailData.material} />
          <mesh ref={trailHeadRef}>
            <sphereGeometry args={[0.042, 12, 12]} />
            <meshBasicMaterial color="#FFE19E" toneMapped={false} />
          </mesh>
        </>
      )}

      {/* Skill Spheres: Path skills crisp & dark metal/glass with thin coloured rim; non-path skills small & dim */}
      {nodes.map((node, idx) => {
        const isPath = pathSet.has(node.id);
        const isHead = headNodeId === node.id;
        const isCompleted = completedInPathSet.has(node.id);
        const isFocused = hoveredNodeId === node.id || selectedNodeId === node.id;
        const rimColor = getRimHex(node, isHead, isCompleted);
        const importance = node.importance ?? 1.0;

        // Strict scale discipline: path spheres compact (0.095 - 0.145), background points tiny (0.048 - 0.068)
        const radius = isPath
          ? 0.088 + importance * 0.036
          : 0.042 + importance * 0.016;

        const rimMat = isHead || isFocused
          ? rimMaterials.active
          : isCompleted
          ? rimMaterials.path
          : !isPath
          ? rimMaterials.dim
          : node.status === "gap"
          ? rimMaterials.gap
          : node.status === "no_data"
          ? rimMaterials.no_data
          : rimMaterials.developing;

        // Numbered step + skill name labels on path nodes (only active + hovered on 360px mobile to stay clean)
        const showLabel =
          assembled &&
          ((isPath && (!isCompact || isHead || isFocused)) || (!isPath && isFocused));

        const stepNum = node.path_step ? String(node.path_step).padStart(2, "0") : null;
        const scoreLabel = node.has_data && node.proficiency !== null ? `${Math.round(node.proficiency)}` : "No data";

        return (
          <group
            key={node.id}
            ref={(el) => {
              nodeGroupRefs.current[idx] = el;
            }}
            position={node.position}
          >
            <mesh
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = "pointer";
                onHoverNode(node);
              }}
              onPointerOut={() => {
                document.body.style.cursor = "auto";
                onHoverNode(null);
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectNode(node);
              }}
            >
              <sphereGeometry args={[radius, sphereSegments, sphereSegments]} />
              {isPath || isFocused ? (
                <meshPhysicalMaterial
                  color="#0C1422"
                  emissive={rimColor}
                  emissiveIntensity={isHead || isFocused ? 0.32 : 0.1}
                  roughness={0.18}
                  metalness={0.82}
                  clearcoat={0.92}
                  clearcoatRoughness={0.12}
                  envMapIntensity={1.15}
                />
              ) : (
                <meshStandardMaterial
                  color="#0B1320"
                  emissive={rimColor}
                  emissiveIntensity={0.08}
                  roughness={0.35}
                  metalness={0.6}
                  transparent
                  opacity={0.5}
                />
              )}
            </mesh>

            {/* Thin Fresnel Coloured Rim */}
            <mesh material={rimMat}>
              <sphereGeometry args={[radius * 1.03, sphereSegments, sphereSegments]} />
            </mesh>

            {/* Subtle Orbital Selector Ring on Active / Focused Step */}
            {(isHead || isFocused) && (
              <mesh rotation={[Math.PI / 2.3, 0.25, 0]}>
                <torusGeometry args={[radius * 1.55, 0.0055, 8, 44]} />
                <meshBasicMaterial color={isHead ? "#FFB547" : "#F3EFE6"} transparent opacity={0.85} />
              </mesh>
            )}

            {/* Numbered Step Pill + Skill Name (or Hover/Selected Score) */}
            {showLabel && (
              <Html
                position={[0, radius + 0.2, 0]}
                center
                zIndexRange={[10, 0]}
                style={{ pointerEvents: "none" }}
              >
                <div
                  className="max-w-[230px] truncate rounded-md border px-2 py-0.5 shadow-lg backdrop-blur-md transition-opacity duration-200 sm:max-w-none"
                  style={{
                    backgroundColor: isHead || isFocused ? "rgba(8, 13, 24, 0.90)" : "rgba(6, 10, 19, 0.72)",
                    borderColor: isHead || isFocused ? "rgba(255, 181, 71, 0.55)" : "rgba(255, 255, 255, 0.12)",
                  }}
                >
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {stepNum && (
                      <span
                        className="font-mono-tabular shrink-0 font-semibold"
                        style={{ color: isHead ? "#FFB547" : "#9AA5B5" }}
                      >
                        {stepNum}
                      </span>
                    )}
                    <span className={`truncate ${isHead || isFocused ? "font-medium text-[#F3EFE6]" : "text-[#CBD5E1]"}`}>
                      {node.name}
                    </span>
                    {(isHead || isFocused) && !isCompact && (
                      <span className="font-mono-tabular ml-0.5 shrink-0 text-[10px] text-[#FFB547]">
                        · {scoreLabel}
                      </span>
                    )}
                  </div>
                </div>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}
