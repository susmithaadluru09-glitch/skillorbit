import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Minus, Plus } from "lucide-react";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { Bloom, EffectComposer, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { LabelLayer, LabelProjector, type SceneLabel } from "./SceneLabels";
import { STATUS_HEX } from "@/lib/status";
import type { ConstellationEdge, ConstellationNode } from "@/types/api";

interface SkillMap3DProps {
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  selectedId: string | null;
  onSelect: (node: ConstellationNode) => void;
  highlightedCategory: string | null;
  showPathOnly: boolean;
}

const radiusOf = (node: ConstellationNode) => THREE.MathUtils.clamp(0.27 + ((node.importance ?? 1) - 0.7) * 0.16, 0.24, 0.46);

function Planet({ node, selected, hovered, dimmed, onHover, onSelect }: {
  node: ConstellationNode; selected: boolean; hovered: boolean; dimmed: boolean;
  onHover: (id: string | null) => void; onSelect: (node: ConstellationNode) => void;
}) {
  const body = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const known = node.has_data;
  const color = STATUS_HEX[known ? node.status : "no_data"];
  const r = radiusOf(node);
  const onPath = node.in_recommended_path;
  const glow = useMemo(() => new THREE.Color(onPath ? "#FFB547" : color).multiplyScalar(selected ? 2.2 : 1.3), [onPath, color, selected]);

  useFrame((_, delta) => {
    if (body.current) body.current.scale.setScalar(THREE.MathUtils.lerp(body.current.scale.x, selected ? 1.5 : hovered ? 1.28 : 1, 0.15));
    if (ring.current) ring.current.rotation.z += delta * 0.5;
  });

  return (
    <group position={node.position}>
      <group ref={body}>
        {known ? (
          <mesh>
            <sphereGeometry args={[r, 40, 32]} />
            <meshPhysicalMaterial color={color} emissive={color} emissiveIntensity={dimmed ? 0.02 : 0.13} roughness={0.42} clearcoat={0.7} clearcoatRoughness={0.3}
              transparent={dimmed} opacity={dimmed ? 0.16 : 1} />
          </mesh>
        ) : (
          /* Hollow shell: nothing has been measured here yet. */
          <mesh>
            <icosahedronGeometry args={[r, 1]} />
            <meshBasicMaterial color={color} wireframe transparent opacity={dimmed ? 0.08 : 0.34} />
          </mesh>
        )}
        {(onPath || selected) && !dimmed && (
          <mesh ref={ring} rotation={[Math.PI / 2.25, 0.15, 0]}>
            <torusGeometry args={[r * 1.65, 0.022, 8, 56]} />
            <meshBasicMaterial color={glow} toneMapped={false} />
          </mesh>
        )}
        {/* Larger invisible target, so small planets are easy to pick. */}
        <mesh
          onPointerOver={(e) => { e.stopPropagation(); onHover(node.id); }}
          onPointerOut={() => onHover(null)}
          onClick={(e) => { e.stopPropagation(); onSelect(node); }}
        >
          <sphereGeometry args={[r * 1.7, 12, 10]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      </group>
    </group>
  );
}

function Links({ nodes, edges, selectedId, showPathOnly }: Pick<SkillMap3DProps, "nodes" | "edges" | "selectedId" | "showPathOnly">) {
  const material = useRef<THREE.ShaderMaterial[]>([]);
  const links = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const route = nodes.filter((n) => n.path_step).sort((a, b) => (a.path_step ?? 0) - (b.path_step ?? 0));
    const tube = (a: ConstellationNode, b: ConstellationNode, lift: number, width: number) => {
      const p0 = new THREE.Vector3(...a.position), p1 = new THREE.Vector3(...b.position);
      const mid = p0.clone().add(p1).multiplyScalar(0.5).setY((p0.y + p1.y) / 2 + lift + p0.distanceTo(p1) * 0.12);
      return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(p0, mid, p1), 36, width, 6);
    };
    const needs = edges.flatMap((e) => {
      const a = byId.get(e.source), b = byId.get(e.target);
      const near = a && b && (a.id === selectedId || b.id === selectedId);
      if (!a || !b || (showPathOnly && !near)) return [];
      return [{ key: `${a.id}>${b.id}`, geometry: tube(a, b, 0.3, near ? 0.02 : 0.007), near }];
    });
    const path = route.slice(1).map((b, i) => ({ key: `path-${b.id}`, geometry: tube(route[i], b, 0.7, 0.032) }));
    return { needs, path };
  }, [nodes, edges, selectedId, showPathOnly]);
  useEffect(() => () => [...links.needs, ...links.path].forEach((l) => l.geometry.dispose()), [links]);

  useFrame(({ clock }) => material.current.forEach((m) => { if (m) m.uniforms.uTime.value = clock.elapsedTime; }));

  return (
    <>
      {links.needs.map((l) => (
        <mesh key={l.key} geometry={l.geometry}>
          <meshBasicMaterial color={l.near ? "#F3EFE6" : "#5B6B84"} transparent opacity={l.near ? 0.85 : 0.35} depthWrite={false} />
        </mesh>
      ))}
      {links.path.map((l, i) => (
        <mesh key={l.key} geometry={l.geometry}>
          <shaderMaterial ref={(m) => { if (m) material.current[i] = m; }} transparent depthWrite={false} uniforms={{ uTime: { value: 0 } }}
            vertexShader="varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
            fragmentShader="varying vec2 vUv; uniform float uTime; void main(){ float p = pow(1.0 - fract(vUv.x - uTime * 0.35), 5.0); gl_FragColor = vec4(vec3(1.0, 0.46, 0.063) * (0.75 + p * 2.6), 0.55 + p * 0.45); }" />
        </mesh>
      ))}
    </>
  );
}

function Core() {
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => mesh.current?.scale.setScalar(1 + Math.sin(clock.elapsedTime * 1.4) * 0.03));
  return (
    <mesh ref={mesh}>
      <sphereGeometry args={[0.85, 48, 48]} />
      <meshBasicMaterial color={new THREE.Color(2.4, 1.05, 0.2)} toneMapped={false} />
    </mesh>
  );
}

export default function SkillMap3D({ nodes, edges, selectedId, onSelect, highlightedCategory, showPathOnly }: SkillMap3DProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [spinning, setSpinning] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const orbits = useMemo(() => [...new Set(nodes.map((n) => n.depth))].map((d) => 2.5 + d * 1.55), [nodes]);
  const reach = Math.max(...orbits, 6);

  const isDimmed = (node: ConstellationNode) =>
    node.id !== selectedId && ((highlightedCategory !== null && node.category !== highlightedCategory) || (showPathOnly && !node.in_recommended_path));
  const labels: SceneLabel[] = nodes
    .filter((n) => n.id === hoveredId || n.id === selectedId || (n.in_recommended_path && !isDimmed(n)))
    .map((n) => ({
      // A new key when the name appears, so the layer measures its new width.
      key: n.id === selectedId || n.id === hoveredId ? `${n.id}-name` : n.id,
      position: [n.position[0], n.position[1] + radiusOf(n) * 1.5 + 0.3, n.position[2]],
      content: (
        // Only the planet in question shows its name. The rest of the path shows step numbers, listed by name under the map.
        n.id === selectedId || n.id === hoveredId ? (
          <span className="block whitespace-nowrap rounded-full bg-[#F3EFE6] px-3 py-1 text-sm font-semibold text-[#0A0E14]">{n.path_step ? `${n.path_step}. ` : ""}{n.name}</span>
        ) : (
          <span className="grid h-6 w-6 place-items-center rounded-full border border-[#FFB547] bg-[#0A0E14] text-xs font-bold tabular-nums text-[#FFB547]">{n.path_step}</span>
        )
      ),
    }));

  // Buttons instead of the scroll wheel, so the map never traps the page's own scrolling.
  const zoom = (factor: number) => {
    const c = controls.current;
    if (!c) return;
    const offset = c.object.position.clone().sub(c.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, 7, 30));
    c.object.position.copy(c.target).add(offset);
    c.update();
  };

  return (
    <div ref={box} data-map className={`relative h-full w-full ${hoveredId ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}>
      <Canvas dpr={[1, 1.5]} camera={{ position: [0, reach * 0.95, reach * 1.55], fov: 40, near: 0.2, far: 90 }} frameloop={visible ? "always" : "never"}
        gl={{ antialias: false, powerPreference: "high-performance" }} aria-hidden="true">
        <color attach="background" args={["#070A0F"]} />
        <ambientLight intensity={0.55} color="#A9BBD0" />
        <pointLight position={[0, 0.6, 0]} intensity={95} decay={1.7} color="#FFD49A" />
        <directionalLight position={[4, 9, 7]} intensity={1.1} color="#FFF1DA" />
        <Core />
        {orbits.map((r) => (
          <mesh key={r} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[r, 0.009, 6, 180]} />
            <meshBasicMaterial color="#8A7450" transparent opacity={0.55} />
          </mesh>
        ))}
        <Links nodes={nodes} edges={edges} selectedId={selectedId} showPathOnly={showPathOnly} />
        {nodes.map((node) => (
          <Planet key={node.id} node={node} selected={selectedId === node.id} hovered={hoveredId === node.id}
            dimmed={isDimmed(node)}
            onHover={setHoveredId} onSelect={onSelect} />
        ))}
        <LabelProjector labels={labels} layer={layer} />
        <OrbitControls ref={controls} enableZoom={false} enablePan={false} enableDamping minPolarAngle={0.25} maxPolarAngle={1.5}
          autoRotate={spinning && !hoveredId} autoRotateSpeed={0.35} onStart={() => setSpinning(false)} />
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur intensity={0.9} luminanceThreshold={0.95} radius={0.7} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <SMAA />
        </EffectComposer>
      </Canvas>
      <LabelLayer labels={labels} layer={layer} />
      <div className="absolute bottom-3 right-3 flex gap-2">
        {([[1.2, "Zoom out", Minus], [0.82, "Zoom in", Plus]] as const).map(([factor, label, Icon]) => (
          <button key={label} type="button" aria-label={label} onClick={() => zoom(factor)} className="btn-ghost h-9 w-9">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
