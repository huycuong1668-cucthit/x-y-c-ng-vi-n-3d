export type OutfitStyle =
  | 'casual'
  | 'male_shirtless_tattoo'
  | 'male_vest'
  | 'male_sport'
  | 'female_dress'
  | 'female_office'
  | 'female_sport';

export type WearableAccessoryId =
  | 'watch'
  | 'backpack'
  | 'handbag'
  | 'tote_bag';

export type BodyBuildType =
  | 'chubby_short'
  | 'petite'
  | 'normal'
  | 'slim_tall'
  | 'tall_muscular';

export type CosmeticItemId = OutfitStyle | WearableAccessoryId;

export interface SkinTonePreset {
  id: string;
  label: string;
  color: number;
  hex: string;
}

export const SKIN_TONE_PRESETS: SkinTonePreset[] = [
  { id: 'fair', label: 'Da trắng', color: 0xfde2d0, hex: '#fde2d0' },
  { id: 'yellow', label: 'Da vàng', color: 0xf1c27d, hex: '#f1c27d' },
  { id: 'tan', label: 'Da ngăm', color: 0xd99b66, hex: '#d99b66' },
  { id: 'brown', label: 'Da nâu', color: 0x8d5524, hex: '#8d5524' },
  { id: 'black', label: 'Da đen', color: 0x4a2c18, hex: '#4a2c18' },
];

export interface BodyBuildPreset {
  id: BodyBuildType;
  label: string;
  heightScale: number;
  widthX: number;
  widthZ: number;
  hipScale: number;
  shoulderScale: number;
  collisionRadius: number;
}

export const BODY_BUILD_PRESETS: Record<BodyBuildType, BodyBuildPreset> = {
  chubby_short: {
    id: 'chubby_short',
    label: 'Mập lùn',
    heightScale: 0.86,
    widthX: 1.26,
    widthZ: 1.24,
    hipScale: 1.28,
    shoulderScale: 1.15,
    collisionRadius: 0.66,
  },
  petite: {
    id: 'petite',
    label: 'Nhỏ nhắn',
    heightScale: 0.91,
    widthX: 0.90,
    widthZ: 0.90,
    hipScale: 0.92,
    shoulderScale: 0.90,
    collisionRadius: 0.52,
  },
  normal: {
    id: 'normal',
    label: 'Cân đối',
    heightScale: 1.0,
    widthX: 1.0,
    widthZ: 1.0,
    hipScale: 1.0,
    shoulderScale: 1.0,
    collisionRadius: 0.58,
  },
  slim_tall: {
    id: 'slim_tall',
    label: 'Cao gầy',
    heightScale: 1.10,
    widthX: 0.91,
    widthZ: 0.91,
    hipScale: 0.92,
    shoulderScale: 0.96,
    collisionRadius: 0.56,
  },
  tall_muscular: {
    id: 'tall_muscular',
    label: 'Cao to',
    heightScale: 1.13,
    widthX: 1.18,
    widthZ: 1.12,
    hipScale: 1.06,
    shoulderScale: 1.26,
    collisionRadius: 0.66,
  },
};

export interface CosmeticCatalogItem {
  id: CosmeticItemId;
  kind: 'outfit' | 'accessory';
  label: string;
  genderTag: 'all' | 'male' | 'female';
  defaultPrice: number;
}

export const OUTFIT_CATALOG: CosmeticCatalogItem[] = [
  { id: 'casual', kind: 'outfit', label: 'Mặc định', genderTag: 'all', defaultPrice: 0 },
  { id: 'male_sport', kind: 'outfit', label: 'Nam thể thao', genderTag: 'male', defaultPrice: 80 },
  { id: 'male_vest', kind: 'outfit', label: 'Nam bộ vest', genderTag: 'male', defaultPrice: 180 },
  { id: 'male_shirtless_tattoo', kind: 'outfit', label: 'Nam cởi trần xăm mình', genderTag: 'male', defaultPrice: 250 },
  { id: 'female_sport', kind: 'outfit', label: 'Nữ thể thao', genderTag: 'female', defaultPrice: 80 },
  { id: 'female_dress', kind: 'outfit', label: 'Nữ váy đầm', genderTag: 'female', defaultPrice: 150 },
  { id: 'female_office', kind: 'outfit', label: 'Nữ công sở', genderTag: 'female', defaultPrice: 180 },
];

export const ACCESSORY_CATALOG: CosmeticCatalogItem[] = [
  { id: 'watch', kind: 'accessory', label: 'Đồng hồ', genderTag: 'all', defaultPrice: 60 },
  { id: 'backpack', kind: 'accessory', label: 'Balo', genderTag: 'all', defaultPrice: 90 },
  { id: 'handbag', kind: 'accessory', label: 'Túi xách', genderTag: 'all', defaultPrice: 140 },
  { id: 'tote_bag', kind: 'accessory', label: 'Giỏ xách', genderTag: 'all', defaultPrice: 110 },
];

export const ALL_COSMETIC_ITEMS: CosmeticCatalogItem[] = [
  ...OUTFIT_CATALOG,
  ...ACCESSORY_CATALOG,
];

export const DEFAULT_COSMETIC_PRICES: Record<string, number> = Object.fromEntries(
  ALL_COSMETIC_ITEMS.map((item) => [item.id, item.defaultPrice]),
);

export function normalizeCosmeticPrices(
  input?: Record<string, unknown> | null,
): Record<string, number> {
  const result: Record<string, number> = { ...DEFAULT_COSMETIC_PRICES };
  if (!input || typeof input !== 'object') return result;
  for (const item of ALL_COSMETIC_ITEMS) {
    const raw = input[item.id];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      result[item.id] = Math.max(0, Math.min(100000, Math.round(raw)));
    }
  }
  return result;
}
