import { useMemo } from "react";
import * as THREE from "three";

const FLOOR_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FLOOR_FRAG = /* glsl */ `
  varying vec3 vWorldPos;

  void main() {
    vec2 coord = vWorldPos.xz * 0.65;
    vec2 grid = abs(fract(coord - 0.5) - 0.5) / fwidth(coord);
    float line = min(grid.x, grid.y);
    float gridMask = 1.0 - min(line, 1.0);

    vec2 coordSub = vWorldPos.xz * 0.1625;
    vec2 gridSub = abs(fract(coordSub - 0.5) - 0.5) / fwidth(coordSub);
    float majorLine = 1.0 - min(min(gridSub.x, gridSub.y), 1.0);

    float dist = length(vWorldPos.xz);
    float radialFade = exp(-dist * 0.16) * smoothstep(20.0, 2.0, dist);
    float corePool = exp(-dot(vWorldPos.xz, vWorldPos.xz) * 0.11);

    vec3 tealLine = vec3(0.18, 0.64, 0.60);
    vec3 amberAccent = vec3(0.85, 0.58, 0.22);

    float alpha = (gridMask * 0.09 + majorLine * 0.20) * radialFade + corePool * 0.07;
    vec3 col = mix(tealLine, amberAccent, majorLine * 0.28 + corePool * 0.55);

    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function HorizonFloor() {
  const floorMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FLOOR_VERT,
        fragmentShader: FLOOR_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    []
  );

  return (
    <group position={[0, -3.2, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={floorMat}>
        <planeGeometry args={[48, 48]} />
      </mesh>
    </group>
  );
}
