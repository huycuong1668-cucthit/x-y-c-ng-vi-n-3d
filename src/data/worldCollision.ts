import { BUILDING_MAP } from './catalog';

export const PARKING_BUILDING_IDS = new Set([
  'parking_lot',
  'parking_honda',
  'parking_moto',
  'parking_bus',
  'parking_tour_bus',
]);

export interface CollidableBuilding {
  uid: string;
  defId: string;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  isOpen?: boolean;
  ticketPrice?: number;
}

export function isPointBlockedByBuildings(
  wx: number,
  wz: number,
  buildings: CollidableBuilding[],
  margin = 0.52,
  ignoreBuildingUid?: string,
  activeCordonUids?: Set<string>,
): boolean {
  if (wx < -78 || wx > 78 || wz < -78 || wz > 56) return true;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const hasCordon = Boolean(activeCordonUids?.has(b.uid));
    if (b.uid === ignoreBuildingUid && !hasCordon) continue;
    if (!hasCordon && (b.defId === 'pathway' || PARKING_BUILDING_IDS.has(b.defId))) continue;
    const def = BUILDING_MAP.get(b.defId);
    if (!def) continue;
    const dx = wx - b.x;
    const dz = wz - b.z;
    const cosR = Math.cos(-b.rotation);
    const sinR = Math.sin(-b.rotation);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;
    const extraMargin = hasCordon ? 2.65 : b.defId === 'park_bench' ? 0.25 : margin;
    const hw = def.size[0] * b.scale * 0.5 + extraMargin;
    const hd = def.size[1] * b.scale * 0.5 + extraMargin;
    if (b.defId === 'main_gate' && !hasCordon) {
      if (Math.abs(lz) < hd && Math.abs(lx) < hw && Math.abs(lx) > 2.15) {
        return true;
      }
      continue;
    }
    if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
      return true;
    }
  }
  return false;
}

export function resolveBuildingSlideMove(
  curX: number,
  curZ: number,
  dx: number,
  dz: number,
  buildings: CollidableBuilding[],
  margin = 0.48,
): { x: number; z: number } {
  const targetX = Math.max(-77, Math.min(77, curX + dx));
  const targetZ = Math.max(-77, Math.min(55, curZ + dz));

  if (!isPointBlockedByBuildings(targetX, targetZ, buildings, margin)) {
    return { x: targetX, z: targetZ };
  }
  if (Math.abs(dx) > 0.0001 && !isPointBlockedByBuildings(targetX, curZ, buildings, margin)) {
    return { x: targetX, z: curZ };
  }
  if (Math.abs(dz) > 0.0001 && !isPointBlockedByBuildings(curX, targetZ, buildings, margin)) {
    return { x: curX, z: targetZ };
  }
  return { x: curX, z: curZ };
}

export function getWorldBuildingEntrancePos(b: CollidableBuilding): { x: number; z: number } {
  const def = BUILDING_MAP.get(b.defId);
  const depth = (def?.size[1] ?? 4) * (b.scale || 1);
  const dist = depth * 0.5 + 1.4;
  return {
    x: b.x + Math.sin(b.rotation) * dist,
    z: b.z + Math.cos(b.rotation) * dist,
  };
}

export function findNearbyInteractableBuilding<T extends CollidableBuilding>(
  wx: number,
  wz: number,
  buildings: T[],
  maxDist = 4.6,
): T | null {
  let best: T | null = null;
  let bestD2 = maxDist * maxDist;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.defId === 'pathway' || b.defId === 'main_gate' || PARKING_BUILDING_IDS.has(b.defId)) continue;
    const def = BUILDING_MAP.get(b.defId);
    if (!def || def.category === 'infrastructure' || def.category === 'decor') continue;
    const ep = getWorldBuildingEntrancePos(b);
    const d2Center = (b.x - wx) * (b.x - wx) + (b.z - wz) * (b.z - wz);
    const d2Entrance = (ep.x - wx) * (ep.x - wx) + (ep.z - wz) * (ep.z - wz);
    const edgeBonus = Math.max(def.size[0], def.size[1]) * (b.scale || 1) * 0.35;
    const effDist = Math.min(Math.sqrt(d2Entrance), Math.max(0, Math.sqrt(d2Center) - edgeBonus));
    const effD2 = effDist * effDist;
    if (effD2 < bestD2) {
      bestD2 = effD2;
      best = b;
    }
  }
  return best;
}
