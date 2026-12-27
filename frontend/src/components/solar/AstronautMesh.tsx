import { useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export interface AstroMotionState {
  y: number;
  angle: number;
  spinSpeed: number;
}

interface AstronautProps {
  motionRef: MutableRefObject<AstroMotionState>;
}

/**
 * Stylised student astronaut built in code from geometric primitives (rough grey maquette for Step 1).
 * Right hand reaches inward to grip the central pole while the body banks outward into the spiral spin.
 */
export function AstronautMesh({ motionRef }: AstronautProps) {
  const groupRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    if (!groupRef.current || !bodyRef.current) return;
    const { y, angle, spinSpeed } = motionRef.current;

    const orbitRadius = 0.44;
    const tx = Math.cos(angle) * orbitRadius;
    const tz = Math.sin(angle) * orbitRadius;

    groupRef.current.position.x = THREE.MathUtils.lerp(groupRef.current.position.x, tx, 0.28);
    groupRef.current.position.y = THREE.MathUtils.lerp(groupRef.current.position.y, y, 0.28);
    groupRef.current.position.z = THREE.MathUtils.lerp(groupRef.current.position.z, tz, 0.28);

    // Local -X points directly inward toward the pole at [0, y, 0]
    groupRef.current.rotation.y = -angle;

    // Bank outward proportionally to spiral angular velocity (positive or negative on scroll-up!)
    const targetBank = THREE.MathUtils.clamp(spinSpeed * 0.32, -0.38, 0.38);
    bodyRef.current.rotation.x = THREE.MathUtils.lerp(
      bodyRef.current.rotation.x,
      targetBank,
      Math.min(1, delta * 9)
    );
  });

  return (
    <group ref={groupRef} position={[0.44, 6.85, 0]}>
      <group ref={bodyRef}>
        {/* Torso */}
        <mesh position={[0, 0, 0]}>
          <capsuleGeometry args={[0.14, 0.26, 8, 14]} />
          <meshStandardMaterial color="#B8BEC7" roughness={0.78} metalness={0.08} />
        </mesh>

        {/* Life-support Backpack */}
        <mesh position={[0.14, 0.04, 0]}>
          <boxGeometry args={[0.13, 0.28, 0.22]} />
          <meshStandardMaterial color="#7C8490" roughness={0.82} metalness={0.1} />
        </mesh>

        {/* Helmet + Dark Visor */}
        <mesh position={[0, 0.33, 0]}>
          <sphereGeometry args={[0.155, 18, 18]} />
          <meshStandardMaterial color="#D1D5DB" roughness={0.65} metalness={0.12} />
        </mesh>
        <mesh position={[-0.08, 0.34, 0]} scale={[0.75, 0.72, 0.92]}>
          <sphereGeometry args={[0.12, 16, 16]} />
          <meshStandardMaterial color="#272C35" roughness={0.35} metalness={0.3} />
        </mesh>

        {/* Gripping Arm reaching inward to hold the pole */}
        <group position={[-0.1, 0.14, -0.08]} rotation={[0, 0, Math.PI / 2 - 0.18]}>
          <mesh position={[0, 0.18, 0]}>
            <capsuleGeometry args={[0.045, 0.28, 6, 10]} />
            <meshStandardMaterial color="#9CA3AF" roughness={0.75} />
          </mesh>
          <mesh position={[0, 0.36, 0]}>
            <sphereGeometry args={[0.055, 10, 10]} />
            <meshStandardMaterial color="#4B5563" roughness={0.7} />
          </mesh>
        </group>

        {/* Trailing Free Arm */}
        <group position={[0.04, 0.1, 0.16]} rotation={[0.55, 0.2, -0.45]}>
          <mesh position={[0, -0.14, 0]}>
            <capsuleGeometry args={[0.042, 0.24, 6, 10]} />
            <meshStandardMaterial color="#9CA3AF" roughness={0.75} />
          </mesh>
        </group>

        {/* Bent Dynamic Legs */}
        <group position={[-0.02, -0.22, -0.07]} rotation={[0.18, 0, -0.32]}>
          <mesh position={[0, -0.15, 0]}>
            <capsuleGeometry args={[0.052, 0.26, 6, 10]} />
            <meshStandardMaterial color="#8E96A3" roughness={0.78} />
          </mesh>
        </group>
        <group position={[0.04, -0.22, 0.08]} rotation={[-0.22, 0, -0.52]}>
          <mesh position={[0, -0.15, 0]}>
            <capsuleGeometry args={[0.052, 0.26, 6, 10]} />
            <meshStandardMaterial color="#8E96A3" roughness={0.78} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
