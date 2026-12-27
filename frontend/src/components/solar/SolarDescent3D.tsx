import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { stepStatus, STATUS_HEX } from "@/lib/status";
import type { LearningPathStep } from "@/types/api";
import { Reflections } from "./Reflections";
import { Atmosphere, GLOW, linear, LOOKS, planetUniforms, seeded, Sky, Sun, useShader, Warmup } from "./parts";
import { Astronaut, type AstronautMotion } from "./Astronaut";
import * as glsl from "./shaders";
import { clamp, FIRST_LEVEL_Y, getLevelY, LEVEL_SPACING, mix, smooth, SUN_Y } from "./solarTiming";

interface SceneProps {
  learningPath: LearningPathStep[];
  /** Position along the descent, written every frame by the page and only read here. */
  beat: RefObject<number>;
  paused: boolean;
}

const TARGET_RADIUS = 17;

function Pole({ time, bottomY }: { time: { value: number }; bottomY: number }) {
  const length = SUN_Y - 1.5 - bottomY;
  const uniforms = useMemo(() => ({ uTime: time, uLength: { value: length } }), [time, length]);
  const core = useShader(glsl.uvVertex, glsl.poleFragment, uniforms);
  const glass = useShader(glsl.surfaceVertex, glsl.glassFragment, uniforms, GLOW);
  return (
    <group position={[0, bottomY + length / 2, 0]}>
      <mesh material={core}>
        <cylinderGeometry args={[0.022, 0.022, length, 12, 1, true]} />
      </mesh>
      <mesh material={glass}>
        <cylinderGeometry args={[0.062, 0.062, length, 24, 1, true]} />
      </mesh>
    </group>
  );
}

function Level({ step, index, beat, time, paused }: { step: LearningPathStep; index: number; beat: RefObject<number>; time: { value: number }; paused: boolean }) {
  const ring = useRef<THREE.Group>(null);
  const planet = useRef<THREE.Group>(null);
  const orbit = useRef(index * 1.35 + 0.4);
  const look = LOOKS[index % LOOKS.length];
  const status = stepStatus(step);
  const score = step.has_data && step.current_proficiency !== null ? step.current_proficiency / 100 : 0;

  const gauge = useMemo(
    () => ({
      uColor: { value: linear(STATUS_HEX[status]) }, uFill: { value: 0 }, uTarget: { value: step.required_level / 100 },
      uReveal: { value: 0 }, uNoData: { value: step.has_data ? 0 : 1 }, uTime: time,
    }),
    [status, step.required_level, step.has_data, time],
  );
  const surface = useMemo(() => planetUniforms(look, index * 13.7 + 2), [look, index]);
  const gaugeMaterial = useShader(glsl.uvVertex, glsl.gaugeFragment, gauge, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const planetMaterial = useShader(glsl.surfaceVertex, glsl.planetFragment, surface);

  useFrame((_, delta) => {
    if (!ring.current || !planet.current) return;
    // Each ring leaves the sun as the student heads for its level, then flattens into a gauge on arrival.
    const drop = smooth(clamp((beat.current - index) / 0.88, 0, 1));
    const orbitScale = 0.94 + index * 0.1;
    ring.current.position.y = mix(SUN_Y, getLevelY(index), drop);
    ring.current.rotation.set(mix(0.2 + ((index * 0.17) % 0.34), 0, drop), 0, mix(((index % 3) - 1) * 0.16 - 0.2, 0, drop));
    ring.current.scale.setScalar(mix(orbitScale, 1, drop));

    if (!paused) orbit.current += delta * (0.24 - index * 0.018) * (1 - drop);
    const settled = -2.24 + Math.sin(time.value * 0.22 + index) * 0.05;
    const wrapped = Math.atan2(Math.sin(orbit.current), Math.cos(orbit.current));
    const theta = mix(wrapped, settled, drop);
    planet.current.position.set(Math.cos(theta) * 2.6, mix(0, 0.42, drop), Math.sin(theta) * 2.6);
    planet.current.scale.setScalar(mix(0.34, 1.45, drop));
    if (!paused) planet.current.rotation.y += delta * 0.12;

    gauge.uReveal.value = smooth(clamp((beat.current - index - 0.62) / 0.3, 0, 1));
    gauge.uFill.value = score * smooth(clamp((beat.current - index - 0.72) / 0.28, 0, 1));
  });

  return (
    <group ref={ring}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.6, 0.017, 12, 160]} />
        <meshStandardMaterial color="#D9B98A" metalness={1} roughness={0.24} envMapIntensity={1.3} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={gaugeMaterial}>
        <ringGeometry args={[0.3, 2.54, 160, 1]} />
      </mesh>
      <group ref={planet}>
        <mesh material={planetMaterial}>
          <sphereGeometry args={[0.6, 64, 64]} />
        </mesh>
        <Atmosphere radius={0.7} color={look.rim} power={2.4} gain={0.9} />
      </group>
    </group>
  );
}

function TargetWorld({ y, time, beat, finalBeat }: { y: number; time: { value: number }; beat: RefObject<number>; finalBeat: number }) {
  const uniforms = useMemo(
    () => planetUniforms({ a: "#04191C", b: "#0D4B4A", c: "#C9B98F", rim: "#0B3F3A", band: 0, scale: 17, bump: 0.16 }, 41, 0.42, 1.1),
    [],
  );
  const pad = useMemo(
    () => ({
      uColor: { value: linear(STATUS_HEX.mastered) }, uFill: { value: 0 }, uTarget: { value: 0 },
      uReveal: { value: 0 }, uNoData: { value: 0 }, uTime: time,
    }),
    [time],
  );
  const surface = useShader(glsl.surfaceVertex, glsl.planetFragment, uniforms);
  const padMaterial = useShader(glsl.uvVertex, glsl.gaugeFragment, pad, { transparent: true, depthWrite: false });
  const globe = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    const near = beat.current - (finalBeat - 1);
    pad.uReveal.value = smooth((near - 0.55) / 0.35);
    pad.uFill.value = smooth((near - 0.65) / 0.35);
    if (globe.current) globe.current.rotation.z += delta * 0.003;
  });
  return (
    <group position={[0, y, 0]}>
      <group position={[0, -TARGET_RADIUS, 0]}>
        <mesh ref={globe} rotation={[0.4, 0.2, 0]} material={surface}>
          <sphereGeometry args={[TARGET_RADIUS, 160, 160]} />
        </mesh>
        <Atmosphere radius={TARGET_RADIUS * 1.06} color="#3FD8C2" power={1.7} gain={2.6} segments={128} />
      </group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.16, 0]} material={padMaterial}>
        <ringGeometry args={[0.3, 2.54, 160, 1]} />
      </mesh>
    </group>
  );
}

function Dust({ bottomY, velocity }: { bottomY: number; velocity: { value: number } }) {
  const uniforms = useMemo(() => ({ uVelocity: velocity }), [velocity]);
  const data = useMemo(() => {
    const rnd = seeded(7);
    const n = 620, span = SUN_Y + 4 - bottomY;
    const pos = new Float32Array(n * 6), end = new Float32Array(n * 2), tone = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = 1.2 + rnd() * 7, y = bottomY + rnd() * span;
      const x = Math.cos(a) * r, z = Math.sin(a) * r, t = 0.1 + rnd() * 0.5;
      pos.set([x, y, z, x, y, z], i * 6);
      end.set([0, 1], i * 2);
      tone.set([t, t], i * 2);
    }
    return { pos, end, tone };
  }, [bottomY]);
  const material = useShader(glsl.dustVertex, glsl.dustFragment, uniforms, GLOW);
  return (
    <lineSegments frustumCulled={false} material={material}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
        <bufferAttribute attach="attributes-aEnd" args={[data.end, 1]} />
        <bufferAttribute attach="attributes-aTone" args={[data.tone, 1]} />
      </bufferGeometry>
    </lineSegments>
  );
}

function Rig({ learningPath, beat, paused, onBuilt }: SceneProps & { onBuilt: () => void }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const time = useMemo(() => ({ value: 0 }), []);
  const descent = useMemo(() => ({ value: 0 }), []);
  const velocity = useMemo(() => ({ value: 0 }), []);
  const steps = learningPath.length;
  const finalBeat = steps + 1;
  const groundY = getLevelY(steps) - 0.6;
  const astronaut = useRef<AstronautMotion>({ y: SUN_Y - 2.9, angle: 0, speed: 0, landed: 0 });
  const lastBeat = useRef(beat.current);
  const pointer = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX / window.innerWidth - 0.5, y: e.clientY / window.innerHeight - 0.5 };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  // Building the scene in one go froze the page, so each part gets its own turn.
  const [built, setBuilt] = useState(0);
  const parts = steps + 4;
  useEffect(() => {
    if (built >= parts) {
      onBuilt();
      return;
    }
    const next = setTimeout(() => setBuilt((n) => n + 1), 0);
    return () => clearTimeout(next);
  }, [built, parts, onBuilt]);

  const drift = useRef({ x: 0, y: 0 });
  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    if (!paused) time.value += delta;
    const b = beat.current;
    const speed = (b - lastBeat.current) / Math.max(delta, 0.001);
    lastBeat.current = b;

    const a = astronaut.current;
    a.speed = mix(a.speed, speed, 0.15);
    a.landed = smooth(clamp(b - finalBeat + 0.35, 0, 0.35) / 0.35);
    const start = SUN_Y - 2.95;
    const ride = b <= 1 ? mix(start, FIRST_LEVEL_Y + 0.95, b) : FIRST_LEVEL_Y - (b - 1) * LEVEL_SPACING + 0.95;
    a.y = b > finalBeat - 1 ? mix(getLevelY(steps - 1) + 0.95, groundY + 1.06, b - (finalBeat - 1)) : ride;
    // One full turn per level: the student always arrives facing the reader.
    a.angle = b * Math.PI * 2 + 0.1;
    descent.value = b / finalBeat;
    velocity.value = mix(velocity.value, clamp(Math.abs(speed) * 0.42, 0, 0.9), 0.12);

    const intro = 1 - smooth(b);
    const outro = smooth(b - (finalBeat - 1));
    drift.current.x = mix(drift.current.x, pointer.current.x, 0.04);
    drift.current.y = mix(drift.current.y, pointer.current.y, 0.04);

    const focusY = mix(a.y - 0.5, SUN_Y - 1.55, intro) + outro * 1.5;
    const dist = mix(mix(9.2, 10.6, intro), 10.6, outro);
    const lift = mix(mix(2.7, 0.3, intro), 0.8, outro);
    camera.position.set(drift.current.x * 1.1, focusY + lift - drift.current.y * 0.6, dist);
    camera.lookAt(0, focusY, 0);
    // Shifting the lens instead of the camera keeps the pole upright while it sits off-centre beside the text.
    const poleAt = mix(mix(0.29, 0.72, intro), 0.29, outro);
    (camera as THREE.PerspectiveCamera).setViewOffset(size.width, size.height, (0.5 - poleAt) * size.width, 0, size.width, size.height);
  });

  return (
    <>
      <Sky time={time} descent={descent} />
      <Dust bottomY={groundY} velocity={velocity} />
      <ambientLight intensity={0.18} color="#9FC4C8" />
      <directionalLight position={[3.4, 8.6, 5.5]} intensity={2.7} color="#FFE3BC" />
      <directionalLight position={[-6, -1, 2]} intensity={0.7} color="#3FD8C2" />

      {built > 0 && <group position={[0, SUN_Y, 0]}><Sun time={time} /></group>}
      {built > 1 && <Pole time={time} bottomY={groundY} />}
      {learningPath.slice(0, Math.max(0, built - 2)).map((step, i) => (
        <Level key={step.skill_id} step={step} index={i} beat={beat} time={time} paused={paused} />
      ))}
      {built > steps + 2 && <TargetWorld y={groundY} time={time} beat={beat} finalBeat={finalBeat} />}
      {built > steps + 3 && <Astronaut motion={astronaut} />}
    </>
  );
}

export default function SolarDescent3D({ active, onReady, ...scene }: SceneProps & { active: boolean; onReady?: () => void }) {
  const [warm, setWarm] = useState(false);
  const [lit, setLit] = useState(false);
  const [built, setBuilt] = useState(false);
  const finish = useCallback(() => setBuilt(true), []);
  const settle = useCallback(() => setLit(true), []);
  const start = useCallback(() => {
    setWarm(true);
    onReady?.();
    // onReady is recreated by the parent on every render; warming up must happen once.
  }, []);
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, 1.5));
  return (
    <Canvas
      dpr={dpr}
      frameloop={active && warm ? "always" : "never"}
      camera={{ position: [0, SUN_Y - 1.5, 10.6], fov: 40, near: 0.1, far: 140 }}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
      aria-hidden="true"
    >
      <PerformanceMonitor onDecline={() => setDpr((d) => Math.max(0.8, d - 0.25))} flipflops={2}>
        <Rig {...scene} onBuilt={finish} />
        <Reflections onSettled={settle} />
        {lit && built && <Warmup onWarm={start} />}
        {built && <EffectComposer multisampling={4} enableNormalPass={false}>
          <Bloom mipmapBlur intensity={0.75} luminanceThreshold={0.85} luminanceSmoothing={0.3} radius={0.72} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <Vignette eskil={false} offset={0.22} darkness={0.62} />
          <Noise premultiply opacity={0.1} />
        </EffectComposer>}
      </PerformanceMonitor>
    </Canvas>
  );
}
