import { useMemo, useRef, type RefObject } from "react";
import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

type V3 = [number, number, number];

export interface AstronautMotion {
  y: number;
  /** Rotation around the pole. */
  angle: number;
  /** Levels per second; positive while sliding down. */
  speed: number;
  /** 0 on the pole, 1 standing at the target role. */
  landed: number;
}

function useMaterials() {
  return useMemo(
    () => ({
      suit: new THREE.MeshPhysicalMaterial({
        color: "#EFE9DC", roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color("#FFD9A0"),
      }),
      shell: new THREE.MeshPhysicalMaterial({ color: "#F7F2E8", roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.12 }),
      visor: new THREE.MeshPhysicalMaterial({
        color: "#C9771A", metalness: 1, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.7,
      }),
      joint: new THREE.MeshStandardMaterial({ color: "#252D3B", roughness: 0.7 }),
      amber: new THREE.MeshPhysicalMaterial({ color: "#FFA62B", roughness: 0.4, clearcoat: 0.6 }),
      cap: new THREE.MeshStandardMaterial({ color: "#141A25", roughness: 0.55, metalness: 0.15 }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.6, 2.2) }),
    }),
    [],
  );
}

function Limb({ from, to, r, material }: { from: V3; to: V3; r: number; material: THREE.Material }) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    return {
      position: a.clone().add(b).multiplyScalar(0.5),
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()),
      length: dir.length(),
    };
  }, [from, to]);
  return (
    <mesh position={position} quaternion={quaternion} material={material}>
      <capsuleGeometry args={[r, length, 8, 20]} />
    </mesh>
  );
}

function Ball({ at, r, material, scale }: { at: V3; r: number; material: THREE.Material; scale?: V3 }) {
  return (
    <mesh position={at} material={material} scale={scale}>
      <sphereGeometry args={[r, 32, 24]} />
    </mesh>
  );
}

const SHOULDER: V3 = [-0.21, 0.13, 0];
const ELBOW: V3 = [-0.4, 0.3, 0.07];
const HAND: V3 = [-0.47, 0.54, 0.02];
const HIP_L: V3 = [-0.1, -0.24, 0];
const KNEE_L: V3 = [-0.31, -0.42, 0.13];
const FOOT_L: V3 = [-0.43, -0.64, 0.05];
const HIP_R: V3 = [0.1, -0.24, 0];
const KNEE_R: V3 = [0.19, -0.5, 0.1];
const FOOT_R: V3 = [0.15, -0.78, -0.03];

/** A student astronaut, built from primitives and gripping the pole that runs through the group origin. */
export function Astronaut({ motion }: { motion: RefObject<AstronautMotion> }) {
  const m = useMaterials();
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const wave = useRef<THREE.Group>(null);
  const legs = useRef<THREE.Group>(null);
  const tassel = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const s = motion.current;
    if (!s || !root.current || !body.current) return;
    const t = clock.elapsedTime;
    const fall = THREE.MathUtils.clamp(s.speed, -2.5, 2.5);
    root.current.position.y = s.y + Math.sin(t * 1.3) * 0.025 * (1 - s.landed);
    root.current.rotation.y = s.angle + Math.sin(t * 0.7) * 0.08;
    body.current.rotation.z = -0.16 - fall * 0.07 + s.landed * 0.16;
    if (legs.current) legs.current.rotation.x = fall * 0.16;
    if (wave.current) wave.current.rotation.z = Math.sin(t * 2.6) * 0.16 + 0.12 + fall * 0.22;
    if (tassel.current) tassel.current.rotation.z = Math.sin(t * 2.1) * 0.1 + fall * 0.5;
    if (head.current) head.current.rotation.set(0.04 + fall * 0.05, 0.16 + Math.sin(t * 0.55) * 0.14, 0);
  });

  return (
    <group ref={root}>
      <group ref={body} position={[0.52, 0, 0.04]} scale={1.12}>
        {/* Torso, life-support pack and chest controls */}
        <mesh material={m.suit} scale={[1, 1, 0.86]}>
          <capsuleGeometry args={[0.215, 0.17, 12, 32]} />
        </mesh>
        <mesh position={[0, -0.13, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 0.88, 1]} material={m.amber}>
          <torusGeometry args={[0.208, 0.022, 12, 40]} />
        </mesh>
        <RoundedBox args={[0.38, 0.48, 0.2]} radius={0.07} smoothness={5} position={[0, 0.03, -0.24]} material={m.shell} />
        <RoundedBox args={[0.2, 0.13, 0.05]} radius={0.022} smoothness={4} position={[0, 0.06, 0.185]} material={m.joint} />
        <Ball at={[-0.055, 0.075, 0.213]} r={0.013} material={m.lamp} />
        <Ball at={[0, 0.075, 0.213]} r={0.013} material={m.amber} />
        <Ball at={[0.055, 0.075, 0.213]} r={0.013} material={m.shell} />
        <mesh position={[0, 0.235, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.joint}>
          <torusGeometry args={[0.165, 0.035, 14, 40]} />
        </mesh>

        {/* Helmet with gold visor and graduation cap */}
        <group ref={head} position={[0, 0.46, 0]}>
          <Ball at={[0, 0, 0]} r={0.262} material={m.shell} />
          <mesh position={[0, -0.01, 0.075]} scale={[1, 0.8, 0.94]} material={m.visor}>
            <sphereGeometry args={[0.225, 48, 32]} />
          </mesh>
          <Ball at={[-0.262, -0.01, 0.01]} r={0.055} material={m.amber} scale={[0.6, 1, 1]} />
          <Ball at={[0.262, -0.01, 0.01]} r={0.055} material={m.amber} scale={[0.6, 1, 1]} />
          <group position={[0, 0.225, -0.02]} rotation={[-0.1, 0.3, -0.07]}>
            <mesh material={m.cap}>
              <cylinderGeometry args={[0.165, 0.19, 0.1, 32]} />
            </mesh>
            <RoundedBox args={[0.48, 0.026, 0.48]} radius={0.01} smoothness={3} position={[0, 0.06, 0]} rotation={[0, Math.PI / 4, 0]} material={m.cap} />
            <Ball at={[0, 0.08, 0]} r={0.022} material={m.amber} />
            <Limb from={[0, 0.079, 0]} to={[0.3, 0.076, 0.05]} r={0.006} material={m.amber} />
            <group ref={tassel} position={[0.31, 0.076, 0.05]}>
              <Limb from={[0, 0, 0]} to={[0, -0.13, 0]} r={0.006} material={m.amber} />
              <mesh position={[0, -0.18, 0]} material={m.amber}>
                <coneGeometry args={[0.027, 0.1, 14]} />
              </mesh>
            </group>
          </group>
        </group>

        {/* Arm on the pole */}
        <Ball at={SHOULDER} r={0.098} material={m.suit} />
        <Limb from={SHOULDER} to={ELBOW} r={0.078} material={m.suit} />
        <Ball at={ELBOW} r={0.075} material={m.joint} />
        <Limb from={ELBOW} to={HAND} r={0.068} material={m.suit} />
        <Ball at={HAND} r={0.088} material={m.amber} />

        {/* Free arm */}
        <group ref={wave} position={[0.21, 0.13, 0]}>
          <Ball at={[0, 0, 0]} r={0.098} material={m.suit} />
          <Limb from={[0, 0, 0]} to={[0.21, 0.02, 0.06]} r={0.078} material={m.suit} />
          <Ball at={[0.21, 0.02, 0.06]} r={0.075} material={m.joint} />
          <Limb from={[0.21, 0.02, 0.06]} to={[0.31, 0.26, 0.12]} r={0.068} material={m.suit} />
          <Ball at={[0.32, 0.31, 0.13]} r={0.088} material={m.amber} />
        </group>

        {/* Legs */}
        <group ref={legs}>
          <Limb from={HIP_L} to={KNEE_L} r={0.093} material={m.suit} />
          <Ball at={KNEE_L} r={0.088} material={m.joint} />
          <Limb from={KNEE_L} to={FOOT_L} r={0.083} material={m.suit} />
          <Ball at={[-0.43, -0.7, 0.09]} r={0.1} material={m.amber} scale={[0.9, 0.72, 1.35]} />
          <Limb from={HIP_R} to={KNEE_R} r={0.093} material={m.suit} />
          <Ball at={KNEE_R} r={0.088} material={m.joint} />
          <Limb from={KNEE_R} to={FOOT_R} r={0.083} material={m.suit} />
          <Ball at={[0.15, -0.85, 0.01]} r={0.1} material={m.amber} scale={[0.9, 0.72, 1.35]} />
        </group>
      </group>
    </group>
  );
}
