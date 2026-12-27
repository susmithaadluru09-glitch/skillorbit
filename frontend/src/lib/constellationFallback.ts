import type { ConstellationResponse } from "@/types/api";
import snapshot from "./constellationSnapshot.json";

// Engine output for STU-0001 on the seeded data, shown until /api/constellation answers.
export const HERO_LOCAL_CONSTELLATION = snapshot as unknown as ConstellationResponse;
