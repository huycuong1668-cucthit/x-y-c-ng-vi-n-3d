import { BUILDING_MAP, GRID_SIZE } from './catalog.ts';
import type { PathNode, PlacedBuilding } from '../types/game.ts';

function starterUid(index: number): string {
  return `starter_b_${index}`;
}

function getStarterMaxQueue(capacity: number, category: string, defId: string, level = 1): number | undefined {
  if (capacity <= 0 || defId === 'park_bench' || defId === 'restroom') return undefined;
  if (category === 'services') {
    return Math.max(4, Math.min(16, Math.round(capacity * 0.55) + (level - 1) * 2));
  }
  return Math.max(4, Math.min(20, Math.round(capacity * 0.5) + (level - 1) * 2));
}

function makeStarterBuilding(
  index: number,
  defId: string,
  x: number,
  z: number,
  rotation = 0,
): PlacedBuilding {
  const def = BUILDING_MAP.get(defId)!;
  return {
    uid: starterUid(index),
    defId,
    x,
    z,
    rotation,
    scale: 1,
    primaryColor: def.defaultColor,
    accentColor: def.accentColor,
    materialFinish: 'standard',
    level: 1,
    ticketPrice: def.ticketPrice,
    condition: 100,
    totalRevenue: 0,
    visitorsServed: 0,
    queueCount: 0,
    maxQueueLimit: getStarterMaxQueue(def.capacity, def.category, defId, 1),
    openHour: 0,
    closeHour: 24,
    isOpen: true,
  };
}

function makeStarterPath(gx: number, gz: number, style: 'stone' | 'brick' | 'wood' = 'stone'): PathNode {
  return {
    key: `${gx},${gz}`,
    gx,
    gz,
    x: gx * GRID_SIZE,
    z: gz * GRID_SIZE,
    style,
  };
}

export function buildStarterParkLayout(): { buildings: PlacedBuilding[]; paths: PathNode[] } {
  const defs: [string, number, number, number][] = [
    ['main_gate', 0, 36, 0],
    ['parking_lot', 0, 46, 0],
    ['power_station', -32, 30, 0],
    ['water_tower', 32, 30, 0],
    ['carousel', -12, 14, 0],
    ['cafe', 10, 22, -Math.PI / 2],
    ['restroom', -10, 26, Math.PI / 2],
    ['fountain', 0, 12, 0],
    ['street_lamp', -4, 30, 0],
    ['street_lamp', 4, 30, 0],
    ['street_lamp', -4, 18, 0],
    ['street_lamp', 4, 18, 0],
    ['park_bench', -4, 10, Math.PI / 2],
    ['park_bench', 4, 10, -Math.PI / 2],
    ['flower_garden', -4, 24, 0],
    ['flower_garden', 4, 24, 0],
    ['park_tree', -20, 32, 0],
    ['park_tree', 20, 32, 0],
    ['park_tree', -22, 18, 0],
    ['park_tree', 22, 18, 0],
  ];

  const buildings = defs.map(([id, x, z, rot], idx) => makeStarterBuilding(idx + 1, id, x, z, rot));

  const paths: PathNode[] = [];
  for (let gz = 1; gz <= 8; gz++) {
    paths.push(makeStarterPath(0, gz, 'stone'));
  }
  for (let gx = -3; gx <= 3; gx++) {
    if (gx !== 0) paths.push(makeStarterPath(gx, 3, 'brick'));
  }
  paths.push(makeStarterPath(-1, 6, 'stone'));
  paths.push(makeStarterPath(1, 6, 'stone'));

  return { buildings, paths };
}
