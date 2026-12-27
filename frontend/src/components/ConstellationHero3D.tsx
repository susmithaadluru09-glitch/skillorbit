import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { ConstellationEdge, ConstellationNode } from "@/types/api";

interface SceneProps {
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  highlightedPath: string[];
  scrollProgress: number;
  selectedNodeId: string | null;
  hoveredNodeId: string | null;
  onHoverNode: (node: ConstellationNode | null) => void;
  onSelectNode: (node: ConstellationNode) => void;
  paused: boolean;
}

function getNodeHex(node: ConstellationNode, isLit: boolean): string {
  if (isLit) return "#FFB547";
  if (node.status === "mastered") return "#3FD8C2";
  if (node.status === "gap") return "#FF6B6B";
  return "#9AA5B5";
}

function deterministicScatter(id: string, index: number): [number, number, number] {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const a = ((hash & 0xff) / 255) * Math.PI * 2;
  const b = (((hash >> 8) & 0xff) / 255 - 0.5) * Math.PI;
  const r = 8.2 + (index % 5) * 1.1;
  return [
    Math.cos(a) * Math.cos(b) * r,
    Math.sin(b) * r * 0.68,
    Math.sin(a) * Math.cos(b) * r,
  ];
}

function createGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(0.28, "rgba(255,255,255,0.38)");
    grad.addColorStop(0.65, "rgba(255,255,255,0.08)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function ConstellationGraph({
  nodes,
  edges,
  highlightedPath,
  scrollProgress,
  selectedNodeId,
  hoveredNodeId,
  onHoverNode,
  onSelectNode,
  paused,
}: SceneProps) {
  const groupRef = useRef<THREE.Group>(null);
  const activeRingRef = useRef<THREE.Mesh>(null);
  const startTimeRef = useRef<number | null>(null);
  const { camera, pointer, size } = useThree();
  const isCompact = size.width < 768;

  const glowTex = useMemo(() => createGlowTexture(), []);
  useEffect(() => () => glowTex.dispose(), [glowTex]);

  // Scale down spatial spread slightly so all 40 nodes fit gracefully in the constellation region
  const scaledTargets = useMemo(
    () =>
      nodes.map((n) => [
        n.position[0] * 0.72,
        n.position[1] * 0.72,
        n.position[2] * 0.72,
      ] as [number, number, number]),
    [nodes]
  );

  const scatteredPositions = useMemo(
    () => nodes.map((n, idx) => deterministicScatter(n.id, idx)),
    [nodes]
  );

  const currentPositions = useMemo(
    () => scaledTargets.map((pos) => new THREE.Vector3(...pos)),
    [scaledTargets]
  );

  const nodeMeshRefs = useRef<(THREE.Group | null)[]>([]);
  const lineGeoRef = useRef<THREE.BufferGeometry>(null);
  const pathLineGeoRef = useRef<THREE.BufferGeometry>(null);
  const lineMatRef = useRef<THREE.LineBasicMaterial>(null);

  const nodeIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    nodes.forEach((n, idx) => map.set(n.id, idx));
    return map;
  }, [nodes]);

  const activeStepIdx = Math.min(
    Math.max(0, highlightedPath.length - 1),
    Math.floor(scrollProgress * highlightedPath.length)
  );
  const activeStepCount = Math.min(highlightedPath.length, activeStepIdx + 1);
  const litSet = useMemo(
    () => new Set(highlightedPath.slice(0, activeStepCount)),
    [highlightedPath, activeStepCount]
  );
  const headNodeId = highlightedPath[activeStepIdx] ?? null;

  const { normalEdges, pathEdges } = useMemo(() => {
    const normal: Array<[number, number]> = [];
    const path: Array<[number, number]> = [];
    for (const e of edges) {
      const a = nodeIndexMap.get(e.source);
      const b = nodeIndexMap.get(e.target);
      if (a === undefined || b === undefined) continue;
      if (litSet.has(e.source) && litSet.has(e.target)) {
        path.push([a, b]);
      } else {
        normal.push([a, b]);
      }
    }
    return { normalEdges: normal, pathEdges: path };
  }, [edges, nodeIndexMap, litSet]);

  const normalPositionsBuffer = useMemo(
    () => new Float32Array(Math.max(1, normalEdges.length) * 6),
    [normalEdges.length]
  );
  const pathPositionsBuffer = useMemo(
    () => new Float32Array(Math.max(1, pathEdges.length) * 6),
    [pathEdges.length]
  );

  const starGeo = useMemo(() => {
    const count = 160;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = i * 2.399963;
      const rad = 4.5 + (i % 13) * 0.65;
      arr[i * 3] = Math.cos(angle) * rad;
      arr[i * 3 + 1] = ((i % 17) - 8) * 0.55;
      arr[i * 3 + 2] = Math.sin(angle) * rad;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    return geo;
  }, []);

  useEffect(() => () => starGeo.dispose(), [starGeo]);

  useFrame((state, delta) => {
    if (startTimeRef.current === null) {
      startTimeRef.current = state.clock.elapsedTime;
    }
    const elapsed = state.clock.elapsedTime - startTimeRef.current;

    // 2.0s scatter-to-graph assembly
    const assembleRaw = Math.min(1, elapsed / 2.0);
    const assemble = 1 - Math.pow(1 - assembleRaw, 3);

    for (let i = 0; i < nodes.length; i++) {
      const target = scaledTargets[i];
      const start = scatteredPositions[i];
      const driftX = paused ? 0 : Math.sin(elapsed * 0.42 + i * 0.7) * 0.055 * assemble;
      const driftY = paused ? 0 : Math.cos(elapsed * 0.36 + i * 0.9) * 0.065 * assemble;
      const driftZ = paused ? 0 : Math.sin(elapsed * 0.3 + i * 1.1) * 0.05 * assemble;

      const x = THREE.MathUtils.lerp(start[0], target[0], assemble) + driftX;
      const y = THREE.MathUtils.lerp(start[1], target[1], assemble) + driftY;
      const z = THREE.MathUtils.lerp(start[2], target[2], assemble) + driftZ;
      currentPositions[i].set(x, y, z);

      const nodeGroup = nodeMeshRefs.current[i];
      if (nodeGroup) {
        nodeGroup.position.copy(currentPositions[i]);
        const isHead = nodes[i].id === headNodeId;
        const pulse = isHead && !paused ? 1.15 + Math.sin(elapsed * 3.0) * 0.14 : 1;
        nodeGroup.scale.setScalar(pulse);
      }
    }

    // Position halo ring on currently illuminated path step
    if (activeRingRef.current && headNodeId) {
      const headIdx = nodeIndexMap.get(headNodeId);
      if (headIdx !== undefined) {
        activeRingRef.current.position.copy(currentPositions[headIdx]);
        activeRingRef.current.lookAt(camera.position);
      }
    }

    if (lineGeoRef.current && normalEdges.length > 0) {
      for (let i = 0; i < normalEdges.length; i++) {
        const [a, b] = normalEdges[i];
        const pa = currentPositions[a];
        const pb = currentPositions[b];
        const off = i * 6;
        normalPositionsBuffer[off] = pa.x;
        normalPositionsBuffer[off + 1] = pa.y;
        normalPositionsBuffer[off + 2] = pa.z;
        normalPositionsBuffer[off + 3] = pb.x;
        normalPositionsBuffer[off + 4] = pb.y;
        normalPositionsBuffer[off + 5] = pb.z;
      }
      const attr = lineGeoRef.current.getAttribute("position") as THREE.BufferAttribute;
      attr.needsUpdate = true;
    }

    if (pathLineGeoRef.current && pathEdges.length > 0) {
      for (let i = 0; i < pathEdges.length; i++) {
        const [a, b] = pathEdges[i];
        const pa = currentPositions[a];
        const pb = currentPositions[b];
        const off = i * 6;
        pathPositionsBuffer[off] = pa.x;
        pathPositionsBuffer[off + 1] = pa.y;
        pathPositionsBuffer[off + 2] = pa.z;
        pathPositionsBuffer[off + 3] = pb.x;
        pathPositionsBuffer[off + 4] = pb.y;
        pathPositionsBuffer[off + 5] = pb.z;
      }
      const attr = pathLineGeoRef.current.getAttribute("position") as THREE.BufferAttribute;
      attr.needsUpdate = true;
    }

    if (lineMatRef.current) {
      lineMatRef.current.opacity = Math.max(0, (assemble - 0.25) / 0.75) * 0.45;
    }

    if (groupRef.current && !paused) {
      groupRef.current.rotation.y += delta * 0.04;
    }

    // Frame graph cleanly on right side on desktop; tucked neatly behind/below copy on mobile
    const lookX = isCompact ? 0.0 : -1.95;
    const lookY = isCompact ? 0.45 : 0.05;
    const targetCamX = lookX + pointer.x * 0.55 + Math.sin(scrollProgress * Math.PI * 0.55) * 1.1;
    const targetCamY = (isCompact ? 0.6 : 0.35) + pointer.y * 0.35 + scrollProgress * 0.7;
    const targetCamZ = (isCompact ? 12.6 : 10.6) - scrollProgress * 3.1;

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetCamX, 0.06);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetCamY, 0.06);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetCamZ, 0.06);
    camera.lookAt(lookX * 0.65, lookY + scrollProgress * 0.35, 0);
  });

  return (
    <>
      <ambientLight intensity={0.48} />
      <pointLight position={[5, 6, 6]} intensity={1.15} color="#FFB547" />
      <pointLight position={[-5, -4, 4]} intensity={0.75} color="#3FD8C2" />

      <points geometry={starGeo}>
        <pointsMaterial size={0.032} color="#9AA5B5" transparent opacity={0.32} sizeAttenuation />
      </points>

      <group ref={groupRef}>
        {normalEdges.length > 0 && (
          <lineSegments>
            <bufferGeometry ref={lineGeoRef}>
              <bufferAttribute attach="attributes-position" args={[normalPositionsBuffer, 3]} />
            </bufferGeometry>
            <lineBasicMaterial ref={lineMatRef} color="#35445A" transparent opacity={0.45} />
          </lineSegments>
        )}

        {pathEdges.length > 0 && (
          <lineSegments>
            <bufferGeometry ref={pathLineGeoRef}>
              <bufferAttribute attach="attributes-position" args={[pathPositionsBuffer, 3]} />
            </bufferGeometry>
            <lineBasicMaterial color="#FFB547" transparent opacity={0.95} />
          </lineSegments>
        )}

        {headNodeId && (
          <mesh ref={activeRingRef}>
            <ringGeometry args={[0.21, 0.245, 32]} />
            <meshBasicMaterial color="#FFB547" transparent opacity={0.9} side={THREE.DoubleSide} />
          </mesh>
        )}

        {nodes.map((node, idx) => {
          const isLit = litSet.has(node.id);
          const isHead = node.id === headNodeId;
          const isFocused = selectedNodeId === node.id || hoveredNodeId === node.id;
          const color = getNodeHex(node, isLit);
          const radius = isHead ? 0.125 : isLit ? 0.105 : node.depth === 0 ? 0.09 : 0.075;

          return (
            <group
              key={node.id}
              ref={(el) => {
                nodeMeshRefs.current[idx] = el;
              }}
              position={scaledTargets[idx]}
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
                <sphereGeometry args={[radius, 18, 18]} />
                <meshStandardMaterial
                  color={color}
                  emissive={color}
                  emissiveIntensity={isHead || isFocused ? 1.55 : isLit ? 1.15 : 0.55}
                  roughness={0.22}
                  metalness={0.12}
                />
              </mesh>

              <sprite scale={[radius * 5.6, radius * 5.6, 1]}>
                <spriteMaterial
                  map={glowTex}
                  color={color}
                  transparent
                  opacity={isHead || isFocused ? 0.85 : isLit ? 0.58 : 0.26}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                />
              </sprite>
            </group>
          );
        })}
      </group>
    </>
  );
}

export default function ConstellationHero3D(props: SceneProps) {
  const [visible, setVisible] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.02,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  return (
    <div ref={containerRef} className="h-full w-full">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [-1.95, 0.35, 10.6], fov: 44, near: 0.1, far: 60 }}
        frameloop={visible && tabVisible ? "always" : "never"}
        gl={{ antialias: true, powerPreference: "high-performance", alpha: true }}
        onPointerMissed={() => props.onHoverNode(null)}
      >
        <ConstellationGraph {...props} />
      </Canvas>
    </div>
  );
}
