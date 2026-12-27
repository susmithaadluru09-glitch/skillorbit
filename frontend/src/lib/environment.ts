import { useCallback, useSyncExternalStore } from "react";

let webgl: boolean | undefined;

/** WebGL support, checked once. Adding ?fallback=1 to the address shows the version without 3D. */
export function canUseWebGL(): boolean {
  if (new URLSearchParams(window.location.search).get("fallback") === "1") return false;
  if (webgl === undefined) {
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      webgl = Boolean(gl);
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", notify);
      return () => mq.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}
