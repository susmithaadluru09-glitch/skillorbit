import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

/**
 * The studio lights mirrored in the visor and metal: a warm disc above, a cream strip right, a teal strip left.
 * They never change, so they were filtered once and saved. Doing it live froze the page for most of a second.
 *
 * The image is a cube map: six faces side by side, one row per mip level, sharpest first.
 * Colour is shared-exponent: RGB in the top half, the exponent (offset by 128) in the bottom half.
 */
async function loadReflections(): Promise<THREE.CubeTexture> {
  const image = new Image();
  image.src = "/reflections.webp";
  await image.decode();
  const { width, height } = image;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("2D canvas is unavailable");
  context.drawImage(image, 0, 0);
  const bytes = context.getImageData(0, 0, width, height).data;
  const exponents = (width * height * 4) / 2;
  const one = THREE.DataUtils.toHalfFloat(1);

  const readFace = (left: number, top: number, size: number) => {
    const data = new Uint16Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const from = ((top + y) * width + left + x) * 4;
        const to = (y * size + x) * 4;
        const scale = 2 ** (bytes[from + exponents] - 128) / 255;
        for (let k = 0; k < 3; k++) data[to + k] = THREE.DataUtils.toHalfFloat(bytes[from + k] * scale);
        data[to + 3] = one;
      }
    }
    return new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  };

  const levels: THREE.DataTexture[][] = [];
  for (let size = width / 6, top = 0; top < height / 2; top += size, size /= 2) {
    if (!Number.isInteger(size) || size < 1) throw new Error("reflections.webp has an unexpected size");
    levels.push([0, 1, 2, 3, 4, 5].map((face) => readFace(face * size, top, size)));
  }

  const texture = new THREE.CubeTexture(levels[0]);
  // three.js reads smaller data-cube levels as { image: faces }, which its types don't describe.
  texture.mipmaps = levels.slice(1).map((image) => ({ image })) as unknown as THREE.CubeTexture["mipmaps"];
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.HalfFloatType;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  // Already filtered for roughness, so three.js must not do it again.
  (texture as THREE.CubeTexture & { isPMREMTexture: boolean }).isPMREMTexture = true;
  texture.needsUpdate = true;
  return texture;
}

/** Lights the scene, then reports back; the scene still works, only less shiny, if the image is missing. */
export function Reflections({ onSettled }: { onSettled: () => void }) {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    let cancelled = false;
    let texture: THREE.CubeTexture | null = null;
    loadReflections()
      .then((t) => {
        if (cancelled) return t.dispose();
        texture = t;
        scene.environment = t;
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) onSettled(); });
    return () => {
      cancelled = true;
      scene.environment = null;
      texture?.dispose();
    };
  }, [scene, onSettled]);
  return null;
}
