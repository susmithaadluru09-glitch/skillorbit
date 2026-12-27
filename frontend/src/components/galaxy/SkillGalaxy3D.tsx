import { useEffect, useMemo, useRef, useState } from "react";
import { Environment, Lightformer } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, DepthOfField, EffectComposer, Vignette } from "@react-three/postprocessing";
import * as THREE from "three";
import type { ConstellationEdge, ConstellationNode, LearningPathStep } from "@/types/api";
import { HorizonFloor } from "./HorizonFloor";
import { NebulaBackdrop } from "./NebulaBackdrop";
import { SkillNodesAndTubes } from "./SkillNodesAndTubes";
import { StudentCore } from "./StudentCore";

export type GalaxyQuality = "high" | "low";

interface GalaxyProps {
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
  quality: GalaxyQuality;
  onAutoDowngrade: () => void;
}

function GalaxyRig({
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
  quality,
  onAutoDowngrade,
}: GalaxyProps) {
  const { camera, pointer, size } = useThree();
  const isCompact = size.width < 768;
  const lowQuality = quality === "low";
  const introStartRef = useRef<number | null>(null);
  const fpsMonitorRef = useRef({ frames: 0, slowAccum: 0, downgraded: false });

  // Build exterior camera spline & lookAt spline per learning path step so camera NEVER passes through any node or core
  const stepPositions = useMemo(() => {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const pts = learningPath
      .map((s) => nodeMap.get(s.skill_id))
      .filter((n): n is ConstellationNode => Boolean(n))
      .map((n) => new THREE.Vector3(...n.position));
    return pts.length > 0 ? pts : [new THREE.Vector3(2.2, 0.2, 0.5)];
  }, [nodes, learningPath]);

  const activeTarget = stepPositions[Math.min(activeStepIndex, stepPositions.length - 1)];

  // Safe exterior camera orbit positioned well outside all nodes (z >= 7.8) and framing active node in right half on desktop / upper half on mobile
  const desiredCam = useMemo(() => {
    const n = activeTarget;
    if (isCompact) {
      // Mobile: center active step horizontally in the upper 42% area so its pill never clips
      return {
        cam: new THREE.Vector3(n.x, n.y * 0.4 + 1.25, Math.max(9.4, n.z + 8.4)),
        look: new THREE.Vector3(n.x, n.y * 0.4 - 1.55, n.z * 0.25),
      };
    }
    // Desktop: keep all 7 path nodes comfortably inside the right half away from top-right buttons and right edge
    const lateralOffset = 1.68;
    const isStart = activeStepIndex === 0;
    return {
      cam: new THREE.Vector3(
        n.x - lateralOffset * 0.65,
        n.y * 0.4 + (isStart ? 1.15 : 0.95),
        Math.max(isStart ? 9.4 : 8.2, n.z + (isStart ? 8.1 : 7.1))
      ),
      look: new THREE.Vector3(
        n.x - lateralOffset + (isStart ? 0.35 : 0),
        n.y * 0.55 + (isStart ? 0.35 : -0.05),
        n.z * 0.4
      ),
    };
  }, [activeTarget, activeStepIndex, isCompact]);

  const currentLookRef = useRef(new THREE.Vector3(-1.6, 0, 0));
  const initializedLookRef = useRef(false);

  useFrame((state, delta) => {
    if (introStartRef.current === null) {
      introStartRef.current = state.clock.elapsedTime;
    }
    const elapsed = state.clock.elapsedTime - introStartRef.current;

    if (!lowQuality && !fpsMonitorRef.current.downgraded && elapsed > 3.2) {
      const mon = fpsMonitorRef.current;
      mon.frames += 1;
      if (delta > 0.056) mon.slowAccum += 1;
      if (mon.frames >= 60) {
        if (mon.slowAccum >= 38) {
          mon.downgraded = true;
          onAutoDowngrade();
        }
        mon.frames = 0;
        mon.slowAccum = 0;
      }
    }

    // 2.5s intro fly-in from outer observatory
    const introRaw = Math.min(1, elapsed / 2.5);
    const introEase = 1 - Math.pow(1 - introRaw, 3);

    const flyStartZ = desiredCam.cam.z + 7.5;
    const flyStartY = desiredCam.cam.y + 2.4;

    const targetX = desiredCam.cam.x + pointer.x * (isCompact ? 0.25 : 0.48);
    const targetY = THREE.MathUtils.lerp(flyStartY, desiredCam.cam.y, introEase) + pointer.y * 0.3;
    const targetZ = THREE.MathUtils.lerp(flyStartZ, desiredCam.cam.z, introEase);

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetX, 0.065);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetY, 0.065);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetZ, 0.065);

    if (!initializedLookRef.current) {
      currentLookRef.current.copy(desiredCam.look);
      initializedLookRef.current = true;
    } else {
      currentLookRef.current.lerp(desiredCam.look, 0.065);
    }
    camera.lookAt(currentLookRef.current);
  });

  return (
    <>
      <color attach="background" args={["#04070E"]} />
      <fogExp2 attach="fog" args={["#04070E", 0.015]} />

      {/* Subtle architectural rim reflections */}
      <Environment resolution={lowQuality ? 64 : 128}>
        <Lightformer form="ring" intensity={1.6} color="#3FD8C2" position={[5, 6, 4]} scale={5} />
        <Lightformer form="rect" intensity={1.8} color="#FFB547" position={[-5, 3, -4]} scale={[7, 1.5, 1]} />
        <Lightformer form="rect" intensity={1.1} color="#B8CBE0" position={[0, 8, 2]} scale={[8, 3, 1]} />
      </Environment>

      <ambientLight intensity={0.28} color="#6C89AB" />
      <pointLight position={[0, 0.3, 0]} intensity={2.1} distance={11} color="#FFB547" />
      <directionalLight position={[6, 8, 5]} intensity={1.35} color="#E6ECF5" />
      <directionalLight position={[-6, 3, -5]} intensity={1.35} color="#3FD8C2" />

      <NebulaBackdrop paused={paused} lowQuality={lowQuality} />
      <StudentCore paused={paused} lowQuality={lowQuality} />

      <SkillNodesAndTubes
        nodes={nodes}
        edges={edges}
        learningPath={learningPath}
        activeStepIndex={activeStepIndex}
        scrollProgress={scrollProgress}
        selectedNodeId={selectedNodeId}
        hoveredNodeId={hoveredNodeId}
        onHoverNode={onHoverNode}
        onSelectNode={onSelectNode}
        paused={paused}
        lowQuality={lowQuality}
        isCompact={isCompact}
      />

      <HorizonFloor />

      {/* Bloom ONLY triggers above luminanceThreshold=1.06 (active path pulse + core ember) at low strength */}
      <EffectComposer multisampling={0}>
        <Bloom
          mipmapBlur
          luminanceThreshold={1.06}
          luminanceSmoothing={0.22}
          intensity={lowQuality ? 0.24 : 0.36}
        />
        <DepthOfField
          focusDistance={lowQuality || isCompact ? 0 : 0.025}
          focalLength={0.018}
          bokehScale={lowQuality || isCompact ? 0 : 0.55}
        />
        <Vignette eskil={false} offset={0.28} darkness={0.42} />
      </EffectComposer>
    </>
  );
}

export default function SkillGalaxy3D(props: GalaxyProps) {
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

  const maxDpr = props.quality === "low" ? 1 : 1.5;

  return (
    <div ref={containerRef} className="h-full w-full">
      <Canvas
        dpr={[1, maxDpr]}
        camera={{ position: [-1.5, 3.4, 15.5], fov: 42, near: 0.2, far: 85 }}
        frameloop={visible && tabVisible ? "always" : "never"}
        gl={{ antialias: true, powerPreference: "high-performance", alpha: false }}
        onPointerMissed={() => props.onHoverNode(null)}
      >
        <GalaxyRig {...props} />
      </Canvas>
    </div>
  );
}
