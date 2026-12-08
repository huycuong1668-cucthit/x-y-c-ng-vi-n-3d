import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  AgeGroup,
  BodyBuildType,
  CharacterAnimAction,
  GenderType,
  HeldItemType,
  OutfitStyle,
  StaffRole,
  WearableAccessoryId,
} from '../types/game';
import { BODY_BUILD_PRESETS, BodyBuildPreset } from '../data/cosmetics';
import { STAFF_ROLE_INFO } from '../data/catalog';
import { getProceduralTextures } from './textures';

export interface CharacterVariantPreset {
  id: number;
  ageGroup: AgeGroup;
  gender: GenderType;
  heightScale: number;
  shoulderWidth: number;
  hipWidth: number;
  headScale: number;
  hairStyle: 'short' | 'bob' | 'ponytail' | 'bun' | 'curly' | 'bald_sides';
  bottomStyle: 'pants' | 'skirt' | 'shorts';
  hasJacket: boolean;
  hasBackpack: boolean;
  hasGlasses: boolean;
  hasSunhat: boolean;
  hasCane?: boolean;
  hasPropellerCap?: boolean;
  hasBeret?: boolean;
}

export const CHARACTER_PRESETS: CharacterVariantPreset[] = [
  // 0-6: Children
  { id: 0, ageGroup: 'child', gender: 'male', heightScale: 0.65, shoulderWidth: 0.86, hipWidth: 0.86, headScale: 0.84, hairStyle: 'short', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: false, hasSunhat: false, hasPropellerCap: true },
  { id: 1, ageGroup: 'child', gender: 'female', heightScale: 0.67, shoulderWidth: 0.84, hipWidth: 0.90, headScale: 0.83, hairStyle: 'ponytail', bottomStyle: 'skirt', hasJacket: false, hasBackpack: false, hasGlasses: false, hasSunhat: true },
  { id: 2, ageGroup: 'child', gender: 'male', heightScale: 0.70, shoulderWidth: 0.88, hipWidth: 0.88, headScale: 0.83, hairStyle: 'curly', bottomStyle: 'shorts', hasJacket: true, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  { id: 3, ageGroup: 'child', gender: 'female', heightScale: 0.63, shoulderWidth: 0.83, hipWidth: 0.85, headScale: 0.85, hairStyle: 'bun', bottomStyle: 'skirt', hasJacket: false, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  { id: 4, ageGroup: 'child', gender: 'male', heightScale: 0.69, shoulderWidth: 0.87, hipWidth: 0.87, headScale: 0.82, hairStyle: 'short', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: true, hasSunhat: false },
  { id: 5, ageGroup: 'child', gender: 'female', heightScale: 0.66, shoulderWidth: 0.85, hipWidth: 0.88, headScale: 0.84, hairStyle: 'bob', bottomStyle: 'shorts', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: true },
  { id: 6, ageGroup: 'child', gender: 'male', heightScale: 0.71, shoulderWidth: 0.89, hipWidth: 0.89, headScale: 0.82, hairStyle: 'curly', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: false, hasPropellerCap: true, hasSunhat: false },
  // 7-11: Teens
  { id: 7, ageGroup: 'teen', gender: 'male', heightScale: 0.90, shoulderWidth: 0.94, hipWidth: 0.92, headScale: 0.95, hairStyle: 'short', bottomStyle: 'pants', hasJacket: true, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  { id: 8, ageGroup: 'teen', gender: 'female', heightScale: 0.88, shoulderWidth: 0.90, hipWidth: 0.96, headScale: 0.94, hairStyle: 'ponytail', bottomStyle: 'skirt', hasJacket: false, hasBackpack: true, hasGlasses: true, hasSunhat: false },
  { id: 9, ageGroup: 'teen', gender: 'male', heightScale: 0.92, shoulderWidth: 0.96, hipWidth: 0.92, headScale: 0.95, hairStyle: 'curly', bottomStyle: 'shorts', hasJacket: false, hasBackpack: false, hasGlasses: true, hasSunhat: false },
  { id: 10, ageGroup: 'teen', gender: 'female', heightScale: 0.89, shoulderWidth: 0.91, hipWidth: 0.95, headScale: 0.94, hairStyle: 'bob', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  { id: 11, ageGroup: 'teen', gender: 'female', heightScale: 0.91, shoulderWidth: 0.95, hipWidth: 0.93, headScale: 0.95, hairStyle: 'ponytail', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: false, hasSunhat: true },
  // 12-16: Adults
  { id: 12, ageGroup: 'adult', gender: 'male', heightScale: 1.02, shoulderWidth: 1.05, hipWidth: 0.96, headScale: 1.0, hairStyle: 'short', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  { id: 13, ageGroup: 'adult', gender: 'female', heightScale: 0.97, shoulderWidth: 0.94, hipWidth: 1.04, headScale: 0.98, hairStyle: 'bob', bottomStyle: 'skirt', hasJacket: false, hasBackpack: false, hasGlasses: true, hasSunhat: true },
  { id: 14, ageGroup: 'adult', gender: 'male', heightScale: 1.04, shoulderWidth: 1.08, hipWidth: 0.98, headScale: 1.0, hairStyle: 'short', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: true, hasSunhat: false },
  { id: 15, ageGroup: 'adult', gender: 'female', heightScale: 0.98, shoulderWidth: 0.95, hipWidth: 1.03, headScale: 0.98, hairStyle: 'bun', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  { id: 16, ageGroup: 'adult', gender: 'female', heightScale: 1.01, shoulderWidth: 1.02, hipWidth: 1.0, headScale: 1.0, hairStyle: 'ponytail', bottomStyle: 'pants', hasJacket: false, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  // 17-23: Seniors / Elderly
  { id: 17, ageGroup: 'senior', gender: 'male', heightScale: 0.94, shoulderWidth: 0.95, hipWidth: 1.0, headScale: 0.99, hairStyle: 'bald_sides', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: false, hasCane: true, hasBeret: true },
  { id: 18, ageGroup: 'senior', gender: 'female', heightScale: 0.91, shoulderWidth: 0.90, hipWidth: 1.02, headScale: 0.98, hairStyle: 'bun', bottomStyle: 'skirt', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: false, hasCane: true },
  { id: 19, ageGroup: 'senior', gender: 'male', heightScale: 0.95, shoulderWidth: 0.97, hipWidth: 1.0, headScale: 0.99, hairStyle: 'short', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: true },
  { id: 20, ageGroup: 'senior', gender: 'female', heightScale: 0.92, shoulderWidth: 0.91, hipWidth: 1.01, headScale: 0.98, hairStyle: 'bob', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: true, hasCane: true },
  { id: 21, ageGroup: 'senior', gender: 'male', heightScale: 0.96, shoulderWidth: 0.98, hipWidth: 1.02, headScale: 0.99, hairStyle: 'bald_sides', bottomStyle: 'pants', hasJacket: false, hasBackpack: false, hasGlasses: true, hasSunhat: true },
  { id: 22, ageGroup: 'senior', gender: 'female', heightScale: 0.90, shoulderWidth: 0.89, hipWidth: 1.03, headScale: 0.98, hairStyle: 'bun', bottomStyle: 'skirt', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false, hasBeret: true },
  { id: 23, ageGroup: 'senior', gender: 'male', heightScale: 0.93, shoulderWidth: 0.94, hipWidth: 1.0, headScale: 0.99, hairStyle: 'short', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: false, hasCane: true },
];

export function pickCharacterPresetId(gender: GenderType, ageGroup: AgeGroup, seed = 0): number {
  const matches = CHARACTER_PRESETS.filter((p) => p.ageGroup === ageGroup && p.gender === gender);
  if (matches.length > 0) {
    return matches[Math.abs(seed) % matches.length].id;
  }
  const byAge = CHARACTER_PRESETS.filter((p) => p.ageGroup === ageGroup);
  return byAge.length > 0 ? byAge[Math.abs(seed) % byAge.length].id : 12;
}

const BONE_NAMES = [
  'root',     // 0: pelvis
  'spine',    // 1: chest/torso
  'head',     // 2: neck + head
  'armL',     // 3: left upper arm
  'forearmL', // 4: left forearm + hand
  'armR',     // 5: right upper arm
  'forearmR', // 6: right forearm + hand
  'thighL',   // 7: left thigh
  'calfL',    // 8: left shin + shoe
  'thighR',   // 9: right thigh
  'calfR',    // 10: right shin + shoe
] as const;

type BoneName = (typeof BONE_NAMES)[number];

export const BONE_INDEX: Record<BoneName, number> = {
  root: 0,
  spine: 1,
  head: 2,
  armL: 3,
  forearmL: 4,
  armR: 5,
  forearmR: 6,
  thighL: 7,
  calfL: 8,
  thighR: 9,
  calfR: 10,
};

function createCharacterSkeleton(
  preset: CharacterVariantPreset,
  buildCfg: BodyBuildPreset,
): {
  rootBone: THREE.Bone;
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
} {
  const sw = preset.shoulderWidth * buildCfg.shoulderScale;
  const hw = preset.hipWidth * buildCfg.hipScale;

  const root = new THREE.Bone();
  root.name = 'root';
  root.position.set(0, 0.86, 0);

  const spine = new THREE.Bone();
  spine.name = 'spine';
  spine.position.set(0, 0.16, 0);
  root.add(spine);

  const head = new THREE.Bone();
  head.name = 'head';
  head.position.set(0, 0.44, 0);
  spine.add(head);

  const armL = new THREE.Bone();
  armL.name = 'armL';
  armL.position.set(-0.21 * sw, 0.36, 0);
  spine.add(armL);

  const forearmL = new THREE.Bone();
  forearmL.name = 'forearmL';
  forearmL.position.set(0, -0.25, 0);
  armL.add(forearmL);

  const armR = new THREE.Bone();
  armR.name = 'armR';
  armR.position.set(0.21 * sw, 0.36, 0);
  spine.add(armR);

  const forearmR = new THREE.Bone();
  forearmR.name = 'forearmR';
  forearmR.position.set(0, -0.25, 0);
  armR.add(forearmR);

  const thighL = new THREE.Bone();
  thighL.name = 'thighL';
  thighL.position.set(-0.095 * hw, -0.02, 0);
  root.add(thighL);

  const calfL = new THREE.Bone();
  calfL.name = 'calfL';
  calfL.position.set(0, -0.41, 0);
  thighL.add(calfL);

  const thighR = new THREE.Bone();
  thighR.name = 'thighR';
  thighR.position.set(0.095 * hw, -0.02, 0);
  root.add(thighR);

  const calfR = new THREE.Bone();
  calfR.name = 'calfR';
  calfR.position.set(0, -0.41, 0);
  thighR.add(calfR);

  const bones = [root, spine, head, armL, forearmL, armR, forearmR, thighL, calfL, thighR, calfR];
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  return { rootBone: root, bones, skeleton };
}

function tagSkinAndColor(
  geo: THREE.BufferGeometry,
  colorHex: number,
  primaryBone: BoneName,
  secondaryBone?: BoneName,
  secondaryWeight = 0,
  blendAxisY?: { minY: number; maxY: number },
): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  const pos = nonIdx.getAttribute('position');
  const count = pos.count;

  const colors = new Float32Array(count * 3);
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const c = new THREE.Color(colorHex);
  const b1 = BONE_INDEX[primaryBone];
  const b2 = secondaryBone ? BONE_INDEX[secondaryBone] : b1;

  for (let i = 0; i < count; i++) {
    // Subtle micro-shading variation per vertex height for rich fabric depth
    const y = pos.getY(i);
    const shade = 0.94 + Math.min(0.12, Math.max(-0.06, y * 0.04));
    colors[i * 3] = Math.min(1, c.r * shade);
    colors[i * 3 + 1] = Math.min(1, c.g * shade);
    colors[i * 3 + 2] = Math.min(1, c.b * shade);

    let w2 = secondaryWeight;
    if (blendAxisY && secondaryBone) {
      const t = THREE.MathUtils.clamp((y - blendAxisY.minY) / Math.max(0.001, blendAxisY.maxY - blendAxisY.minY), 0, 1);
      w2 = t;
    }
    const w1 = 1 - w2;
    skinIndices[i * 4] = b1;
    skinIndices[i * 4 + 1] = b2;
    skinIndices[i * 4 + 2] = 0;
    skinIndices[i * 4 + 3] = 0;

    skinWeights[i * 4] = w1;
    skinWeights[i * 4 + 1] = w2;
    skinWeights[i * 4 + 2] = 0;
    skinWeights[i * 4 + 3] = 0;
  }

  nonIdx.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  nonIdx.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  nonIdx.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  if (!nonIdx.getAttribute('uv')) {
    nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return nonIdx;
}

export interface CharacterColors {
  skin: number;
  shirt: number;
  pants: number;
  hair: number;
  hat?: number;
  shoes?: number;
  jacket?: number;
  explicitAppearance?: boolean;
  bodyBuild?: BodyBuildType;
  outfitStyle?: OutfitStyle;
  wearableAccessories?: WearableAccessoryId[];
}

function buildSculptedBodyGeometry(
  preset: CharacterVariantPreset,
  colors: CharacterColors,
  buildCfg: BodyBuildPreset,
  role?: StaffRole,
): THREE.BufferGeometry {
  const sw = preset.shoulderWidth * buildCfg.shoulderScale;
  const hw = preset.hipWidth * buildCfg.hipScale;
  const wz = buildCfg.widthZ;
  const limbThick = 0.84 + 0.16 * buildCfg.widthX;
  const headBuildBoost =
    buildCfg.id === 'chubby_short' ? 1.07 : buildCfg.id === 'tall_muscular' ? 0.96 : 1.0;
  const hs = preset.headScale * headBuildBoost;
  const parts: THREE.BufferGeometry[] = [];

  const outfit: OutfitStyle = role ? 'casual' : colors.outfitStyle ?? 'casual';
  const accessories = new Set<WearableAccessoryId>(role ? [] : colors.wearableAccessories ?? []);

  const jacketColor = colors.jacket ?? new THREE.Color(colors.shirt).multiplyScalar(0.68).getHex();
  const darkSkinColor = new THREE.Color(colors.skin).multiplyScalar(0.86).getHex();
  const isFormalShoe = outfit === 'male_vest' || outfit === 'female_office' || outfit === 'female_dress';
  const shoeColor =
    colors.shoes ??
    (outfit === 'male_vest' || outfit === 'female_office'
      ? 0x0f172a
      : outfit === 'female_dress'
        ? 0x9d174d
        : 0x1e293b);

  const isSkirtOutfit =
    outfit === 'female_dress' ||
    outfit === 'female_office' ||
    outfit === 'female_sport' ||
    (outfit === 'casual' && preset.bottomStyle === 'skirt');

  const isShortsOutfit =
    outfit === 'male_sport' ||
    (outfit === 'casual' && preset.bottomStyle === 'shorts');

  const pelvisColor =
    outfit === 'female_dress'
      ? colors.shirt
      : colors.pants;

  // 1. Sculpted Lathe Torso + Pelvis (deeply overlapped & smoothly blended between root & spine)
  const pelvisGeo = new THREE.CylinderGeometry(0.148 * hw, 0.156 * hw, 0.24, 14);
  pelvisGeo.scale(1.15, 1.0, 0.80 * (wz / Math.max(0.75, buildCfg.hipScale)));
  pelvisGeo.translate(0, 0.88, 0);
  parts.push(tagSkinAndColor(pelvisGeo, pelvisColor, 'root', 'spine', 0.28, { minY: 0.82, maxY: 1.00 }));

  if (isSkirtOutfit) {
    if (outfit === 'female_dress') {
      const dressSkirt = new THREE.CylinderGeometry(0.14 * hw, 0.31 * hw, 0.43, 16);
      dressSkirt.scale(1.12, 1.0, 0.92 * wz);
      dressSkirt.translate(0, 0.68, 0);
      parts.push(tagSkinAndColor(dressSkirt, colors.shirt, 'root'));
    } else if (outfit === 'female_office') {
      const pencilSkirt = new THREE.CylinderGeometry(0.152 * hw, 0.172 * hw, 0.34, 14);
      pencilSkirt.scale(1.12, 1.0, 0.86 * wz);
      pencilSkirt.translate(0, 0.70, 0);
      parts.push(tagSkinAndColor(pencilSkirt, colors.pants, 'root'));
    } else {
      const skirt = new THREE.CylinderGeometry(0.155 * hw, 0.25 * hw, 0.26, 14);
      skirt.scale(1.12, 1.0, 0.88 * wz);
      skirt.translate(0, 0.74, 0);
      parts.push(tagSkinAndColor(skirt, colors.pants, 'root'));
    }
  }

  // Torso main color depends on outfit
  const torsoMainCol =
    outfit === 'male_shirtless_tattoo'
      ? colors.skin
      : outfit === 'male_vest' || outfit === 'female_office'
        ? 0xf8fafc
        : colors.shirt;

  // Sculpted tapered waist -> ribcage -> shoulders via LatheGeometry (overlaps down into pelvis y=0.89)
  const torsoProfile = [
    new THREE.Vector2(0.01, -0.07),
    new THREE.Vector2(0.136 * hw, -0.03),
    new THREE.Vector2(0.135 * hw, 0.04),
    new THREE.Vector2(0.132 * sw, 0.16),
    new THREE.Vector2(0.166 * sw, 0.34),
    new THREE.Vector2(0.145 * sw, 0.44),
    new THREE.Vector2(0.068, 0.48),
    new THREE.Vector2(0.01, 0.50),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 14);
  torsoGeo.scale(1.15, 1.0, 0.74 * (wz / Math.max(0.75, buildCfg.shoulderScale)));
  torsoGeo.translate(0, 0.96, 0);
  parts.push(tagSkinAndColor(torsoGeo, torsoMainCol, 'root', 'spine', 0.85, { minY: 0.89, maxY: 1.12 }));

  // Outfit-specific torso tailoring & detailing
  if (role === 'vendor') {
    const apron = new THREE.BoxGeometry(0.28 * sw, 0.34, 0.04);
    apron.translate(0, 1.12, 0.12 * wz);
    parts.push(tagSkinAndColor(apron, 0xfef9c3, 'spine'));
  } else if (outfit === 'male_shirtless_tattoo') {
    // Sculpted chest pecs + abs + dark ink dragon/tribal tattoos
    const zChest = 0.105 * wz;
    const pecL = new THREE.BoxGeometry(0.125 * sw, 0.11, 0.045 * wz);
    pecL.translate(-0.08 * sw, 1.27, zChest);
    const pecR = new THREE.BoxGeometry(0.125 * sw, 0.11, 0.045 * wz);
    pecR.translate(0.08 * sw, 1.27, zChest);
    parts.push(tagSkinAndColor(pecL, darkSkinColor, 'spine'), tagSkinAndColor(pecR, darkSkinColor, 'spine'));

    for (let row = 0; row < 3; row++) {
      const ab = new THREE.BoxGeometry(0.13 * sw, 0.038, 0.032 * wz);
      ab.translate(0, 1.05 + row * 0.052, zChest * 0.95);
      parts.push(tagSkinAndColor(ab, darkSkinColor, 'spine'));
    }

    // Crisp 3D ink tattoos (chest tribal arcs, chest dragon crest, back wing emblem)
    const ink = 0x0f172a;
    const chestTatL = new THREE.BoxGeometry(0.105 * sw, 0.028, 0.02);
    chestTatL.rotateZ(0.28);
    chestTatL.translate(-0.082 * sw, 1.29, zChest + 0.018 * wz);
    const chestTatR = new THREE.BoxGeometry(0.105 * sw, 0.028, 0.02);
    chestTatR.rotateZ(-0.28);
    chestTatR.translate(0.082 * sw, 1.29, zChest + 0.018 * wz);
    const chestTatMid = new THREE.OctahedronGeometry(0.042, 0);
    chestTatMid.scale(1.1, 1.4, 0.35);
    chestTatMid.translate(0, 1.24, zChest + 0.022 * wz);
    const backTatL = new THREE.BoxGeometry(0.12 * sw, 0.09, 0.02);
    backTatL.rotateZ(-0.35);
    backTatL.translate(-0.07 * sw, 1.25, -0.112 * wz);
    const backTatR = new THREE.BoxGeometry(0.12 * sw, 0.09, 0.02);
    backTatR.rotateZ(0.35);
    backTatR.translate(0.07 * sw, 1.25, -0.112 * wz);
    parts.push(
      tagSkinAndColor(chestTatL, ink, 'spine'),
      tagSkinAndColor(chestTatR, ink, 'spine'),
      tagSkinAndColor(chestTatMid, ink, 'spine'),
      tagSkinAndColor(backTatL, ink, 'spine'),
      tagSkinAndColor(backTatR, ink, 'spine'),
    );
  } else if (outfit === 'male_vest' || outfit === 'female_office') {
    // Tailored suit / office blazer + collar lapels
    const zFront = 0.11 * wz;
    const vestL = new THREE.BoxGeometry(0.10 * sw, 0.38, 0.21 * wz);
    vestL.translate(-0.105 * sw, 1.19, 0.005);
    const vestR = new THREE.BoxGeometry(0.10 * sw, 0.38, 0.21 * wz);
    vestR.translate(0.105 * sw, 1.19, 0.005);
    const vestBack = new THREE.BoxGeometry(0.33 * sw, 0.38, 0.065 * wz);
    vestBack.translate(0, 1.19, -0.095 * wz);
    parts.push(
      tagSkinAndColor(vestL, colors.shirt, 'spine'),
      tagSkinAndColor(vestR, colors.shirt, 'spine'),
      tagSkinAndColor(vestBack, colors.shirt, 'spine'),
    );
    if (outfit === 'male_vest') {
      const tie = new THREE.BoxGeometry(0.036, 0.24, 0.022);
      tie.translate(0, 1.22, zFront + 0.01);
      const lapelPin = new THREE.SphereGeometry(0.016, 6, 6);
      lapelPin.translate(-0.075 * sw, 1.28, zFront + 0.015);
      parts.push(tagSkinAndColor(tie, 0xdc2626, 'spine'), tagSkinAndColor(lapelPin, 0xfacc15, 'spine'));
    } else {
      const necklace = new THREE.TorusGeometry(0.06, 0.01, 6, 12, Math.PI);
      necklace.rotateX(0.5);
      necklace.translate(0, 1.37, zFront * 0.78);
      parts.push(tagSkinAndColor(necklace, 0xfacc15, 'spine'));
    }
  } else if (outfit === 'male_sport' || outfit === 'female_sport') {
    const stripe = new THREE.BoxGeometry(0.32 * sw, 0.055, 0.23 * wz);
    stripe.translate(0, 1.24, 0.005);
    parts.push(tagSkinAndColor(stripe, 0xf8fafc, 'spine'));
    if (outfit === 'female_sport') {
      // Sporty waist midriff reveal
      const midriff = new THREE.CylinderGeometry(0.132 * sw, 0.138 * hw, 0.07, 12);
      midriff.scale(1.14, 1.0, 0.74 * wz);
      midriff.translate(0, 0.99, 0);
      parts.push(tagSkinAndColor(midriff, colors.skin, 'root', 'spine', 0.4));
    }
  } else if (outfit === 'female_dress') {
    const belt = new THREE.CylinderGeometry(0.145 * sw, 0.148 * hw, 0.055, 14);
    belt.scale(1.15, 1.0, 0.76 * wz);
    belt.translate(0, 0.99, 0);
    parts.push(tagSkinAndColor(belt, 0xfde68a, 'root', 'spine', 0.45));
  } else if (preset.hasJacket && !role && !colors.explicitAppearance) {
    const vestL = new THREE.BoxGeometry(0.085 * sw, 0.36, 0.21 * wz);
    vestL.translate(-0.11 * sw, 1.19, 0.01);
    parts.push(tagSkinAndColor(vestL, jacketColor, 'spine'));
    const vestR = new THREE.BoxGeometry(0.085 * sw, 0.36, 0.21 * wz);
    vestR.translate(0.11 * sw, 1.19, 0.01);
    parts.push(tagSkinAndColor(vestR, jacketColor, 'spine'));
    const vestBack = new THREE.BoxGeometry(0.32 * sw, 0.36, 0.06 * wz);
    vestBack.translate(0, 1.19, -0.09 * wz);
    parts.push(tagSkinAndColor(vestBack, jacketColor, 'spine'));
  }

  // Neck + Collar (overlaps cleanly from upper chest to inside head)
  const neck = new THREE.CylinderGeometry(0.054, 0.068, 0.15, 10);
  neck.translate(0, 1.445, 0);
  parts.push(tagSkinAndColor(neck, colors.skin, 'spine', 'head', 0.55, { minY: 1.38, maxY: 1.50 }));

  // Backpack (purchased wearable accessory OR default preset backpack)
  const showBackpack = accessories.has('backpack') || (preset.hasBackpack && !role && !colors.explicitAppearance);
  if (showBackpack && !role) {
    const zBack = -0.15 * wz;
    const pack = new THREE.BoxGeometry(0.24 * sw, 0.30, 0.13);
    pack.translate(0, 1.21, zBack);
    const packPocket = new THREE.BoxGeometry(0.17 * sw, 0.14, 0.045);
    packPocket.translate(0, 1.15, zBack - 0.07);
    const strapL = new THREE.BoxGeometry(0.04, 0.31, 0.23 * wz);
    strapL.translate(-0.105 * sw, 1.23, -0.01);
    const strapR = new THREE.BoxGeometry(0.04, 0.31, 0.23 * wz);
    strapR.translate(0.105 * sw, 1.23, -0.01);
    const zipTrim = new THREE.BoxGeometry(0.16 * sw, 0.022, 0.02);
    zipTrim.translate(0, 1.23, zBack - 0.075);
    parts.push(
      tagSkinAndColor(pack, 0x334155, 'spine'),
      tagSkinAndColor(packPocket, 0x475569, 'spine'),
      tagSkinAndColor(strapL, 0x1e293b, 'spine'),
      tagSkinAndColor(strapR, 0x1e293b, 'spine'),
      tagSkinAndColor(zipTrim, 0xfacc15, 'spine'),
    );
  }

  // 2. Head Details (Ears, Nose, Hair, Glasses, Hat) attached cleanly to 'head' bone
  const headY = 1.46 + 0.16 * hs;
  const earL = new THREE.SphereGeometry(0.032 * hs, 8, 8);
  earL.scale(0.55, 1.15, 0.85);
  earL.translate(-0.165 * hs, headY - 0.01, 0);
  parts.push(tagSkinAndColor(earL, colors.skin, 'head'));

  const earR = new THREE.SphereGeometry(0.032 * hs, 8, 8);
  earR.scale(0.55, 1.15, 0.85);
  earR.translate(0.165 * hs, headY - 0.01, 0);
  parts.push(tagSkinAndColor(earR, colors.skin, 'head'));

  const isAnyClown = role === 'clown' || role === 'circus_clown';
  const nose = new THREE.SphereGeometry(isAnyClown ? 0.044 * hs : 0.028 * hs, 8, 8);
  nose.scale(isAnyClown ? 1.0 : 0.85, isAnyClown ? 1.0 : 0.9, isAnyClown ? 1.1 : 1.25);
  nose.translate(0, headY - 0.015, 0.165 * hs);
  parts.push(tagSkinAndColor(nose, isAnyClown ? 0xef4444 : colors.skin, 'head'));

  // Hair variations
  const hairCap = new THREE.SphereGeometry(0.178 * hs, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  hairCap.rotateX(-0.34);
  hairCap.translate(0, headY + 0.018 * hs, -0.01 * hs);
  if (preset.hairStyle !== 'bald_sides') {
    parts.push(tagSkinAndColor(hairCap, colors.hair, 'head'));
  } else {
    const sideRing = new THREE.TorusGeometry(0.155 * hs, 0.028 * hs, 6, 14, Math.PI * 1.25);
    sideRing.rotateX(Math.PI / 2);
    sideRing.rotateZ(-0.2);
    sideRing.translate(0, headY + 0.02 * hs, -0.02 * hs);
    parts.push(tagSkinAndColor(sideRing, colors.hair, 'head'));
  }

  if (preset.hairStyle === 'ponytail' || preset.hairStyle === 'bun') {
    const tail = preset.hairStyle === 'ponytail'
      ? new THREE.ConeGeometry(0.06 * hs, 0.22 * hs, 8)
      : new THREE.SphereGeometry(0.075 * hs, 10, 10);
    if (preset.hairStyle === 'ponytail') tail.rotateX(-0.45);
    tail.translate(0, headY + (preset.hairStyle === 'bun' ? 0.12 : 0.02) * hs, -0.18 * hs);
    parts.push(tagSkinAndColor(tail, colors.hair, 'head'));
  } else if (preset.hairStyle === 'bob') {
    const bobBack = new THREE.CylinderGeometry(0.175 * hs, 0.185 * hs, 0.16 * hs, 12, 1, false, Math.PI * 0.6, Math.PI * 0.8);
    bobBack.translate(0, headY - 0.04 * hs, -0.02 * hs);
    parts.push(tagSkinAndColor(bobBack, colors.hair, 'head'));
  } else if (preset.hairStyle === 'curly') {
    const puff = new THREE.DodecahedronGeometry(0.182 * hs, 1);
    puff.scale(1.04, 0.72, 1.04);
    puff.translate(0, headY + 0.08 * hs, -0.015 * hs);
    parts.push(tagSkinAndColor(puff, colors.hair, 'head'));
  }

  // Optional Glasses / Sunglasses
  if (preset.hasGlasses && !role) {
    const gL = new THREE.BoxGeometry(0.058 * hs, 0.036 * hs, 0.025);
    gL.translate(-0.052 * hs, headY + 0.015 * hs, 0.162 * hs);
    const gR = new THREE.BoxGeometry(0.058 * hs, 0.036 * hs, 0.025);
    gR.translate(0.052 * hs, headY + 0.015 * hs, 0.162 * hs);
    const gBridge = new THREE.BoxGeometry(0.048 * hs, 0.012 * hs, 0.02);
    gBridge.translate(0, headY + 0.02 * hs, 0.164 * hs);
    parts.push(
      tagSkinAndColor(gL, 0x0f172a, 'head'),
      tagSkinAndColor(gR, 0x0f172a, 'head'),
      tagSkinAndColor(gBridge, 0x0f172a, 'head'),
    );
  }

  // Headgear (Staff role helmet/cap/toque OR visitor sunhat/cap)
  if (role) {
    const info = STAFF_ROLE_INFO[role];
    const roleColor = new THREE.Color(info.color).getHex();
    const roleAccent = new THREE.Color(info.accentColor).getHex();
    if (role === 'restaurant_staff') {
      const toqueBase = new THREE.CylinderGeometry(0.15, 0.16, 0.13, 12);
      toqueBase.translate(0, headY + 0.15, 0);
      const toquePuff = new THREE.SphereGeometry(0.18, 12, 10);
      toquePuff.translate(0, headY + 0.27, 0);
      parts.push(tagSkinAndColor(toqueBase, 0xffffff, 'head'), tagSkinAndColor(toquePuff, 0xffffff, 'head'));
    } else if (role === 'lifeguard') {
      const brim = new THREE.CylinderGeometry(0.24, 0.28, 0.04, 14);
      brim.translate(0, headY + 0.11, 0);
      const crown = new THREE.CylinderGeometry(0.15, 0.17, 0.09, 12);
      crown.translate(0, headY + 0.16, 0);
      parts.push(tagSkinAndColor(brim, 0xfef08a, 'head'), tagSkinAndColor(crown, 0xfef08a, 'head'));
    } else if (role === 'technician') {
      const helmet = new THREE.SphereGeometry(0.195, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54);
      helmet.translate(0, headY + 0.05, 0);
      const visor = new THREE.BoxGeometry(0.19, 0.026, 0.12);
      visor.translate(0, headY + 0.08, 0.15);
      parts.push(tagSkinAndColor(helmet, 0xfacc15, 'head'), tagSkinAndColor(visor, 0xfacc15, 'head'));
    } else if (role === 'clown' || role === 'circus_clown') {
      const isCircus = role === 'circus_clown';
      const ruff = new THREE.CylinderGeometry(0.18, 0.23, 0.055, 14);
      ruff.translate(0, 1.43, 0);
      const puffL = new THREE.SphereGeometry(0.11, 10, 8);
      puffL.translate(-0.18, headY + 0.03, -0.02);
      const puffR = new THREE.SphereGeometry(0.11, 10, 8);
      puffR.translate(0.18, headY + 0.03, -0.02);
      const coneHat = new THREE.ConeGeometry(0.125, 0.28, 12);
      coneHat.rotateZ(isCircus ? 0.14 : -0.14);
      coneHat.translate(isCircus ? -0.03 : 0.03, headY + 0.25, 0);
      const pom = new THREE.SphereGeometry(0.045, 8, 8);
      pom.translate(isCircus ? -0.07 : 0.07, headY + 0.39, 0);
      parts.push(
        tagSkinAndColor(ruff, isCircus ? 0xf8fafc : 0xfef08a, 'spine'),
        tagSkinAndColor(puffL, isCircus ? 0xec4899 : 0x06b6d4, 'head'),
        tagSkinAndColor(puffR, isCircus ? 0x38bdf8 : 0xfacc15, 'head'),
        tagSkinAndColor(coneHat, isCircus ? 0xf59e0b : 0x3b82f6, 'head'),
        tagSkinAndColor(pom, 0xef4444, 'head'),
      );
    } else if (role === 'police') {
      const cap = new THREE.CylinderGeometry(0.185, 0.165, 0.105, 12);
      cap.translate(0, headY + 0.135, 0);
      const visor = new THREE.BoxGeometry(0.19, 0.025, 0.14);
      visor.translate(0, headY + 0.09, 0.14);
      const badge = new THREE.OctahedronGeometry(0.038, 0);
      badge.translate(0, headY + 0.14, 0.175);
      parts.push(
        tagSkinAndColor(cap, 0x1e3a8a, 'head'),
        tagSkinAndColor(visor, 0x0f172a, 'head'),
        tagSkinAndColor(badge, 0xfacc15, 'head'),
      );
    } else if (role === 'vendor') {
      const brim = new THREE.CylinderGeometry(0.24, 0.25, 0.028, 14);
      brim.translate(0, headY + 0.10, 0);
      const crown = new THREE.CylinderGeometry(0.15, 0.16, 0.09, 14);
      crown.translate(0, headY + 0.15, 0);
      const band = new THREE.CylinderGeometry(0.162, 0.162, 0.03, 14);
      band.translate(0, headY + 0.13, 0);
      parts.push(
        tagSkinAndColor(brim, 0xfde68a, 'head'),
        tagSkinAndColor(crown, 0xfde68a, 'head'),
        tagSkinAndColor(band, 0xec4899, 'head'),
      );
    } else if (role !== 'manager') {
      const cap = new THREE.CylinderGeometry(0.16, 0.175, 0.10, 12);
      cap.translate(0, headY + 0.13, 0);
      const visor = new THREE.BoxGeometry(0.19, 0.025, 0.14);
      visor.translate(0, headY + 0.09, 0.14);
      const capCol = role === 'security' ? 0x1e3a8a : roleColor;
      parts.push(tagSkinAndColor(cap, capCol, 'head'), tagSkinAndColor(visor, roleAccent, 'head'));
    }
  } else if (colors.explicitAppearance) {
    if (colors.hat !== undefined) {
      const hCol = colors.hat;
      const cap = new THREE.CylinderGeometry(0.158 * hs, 0.172 * hs, 0.095 * hs, 12);
      cap.translate(0, headY + 0.12 * hs, 0);
      const visor = new THREE.BoxGeometry(0.185 * hs, 0.024 * hs, 0.145 * hs);
      visor.translate(0, headY + 0.09 * hs, 0.13 * hs);
      parts.push(tagSkinAndColor(cap, hCol, 'head'), tagSkinAndColor(visor, hCol, 'head'));
    }
  } else if (preset.hasPropellerCap) {
    const hCol = colors.hat ?? 0x3b82f6;
    const cap = new THREE.SphereGeometry(0.165 * hs, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    cap.translate(0, headY + 0.05 * hs, 0);
    const visor = new THREE.BoxGeometry(0.17 * hs, 0.022 * hs, 0.12 * hs);
    visor.translate(0, headY + 0.07 * hs, 0.13 * hs);
    const pin = new THREE.CylinderGeometry(0.015 * hs, 0.015 * hs, 0.06 * hs, 6);
    pin.translate(0, headY + 0.22 * hs, 0);
    const blade = new THREE.BoxGeometry(0.18 * hs, 0.012 * hs, 0.032 * hs);
    blade.translate(0, headY + 0.25 * hs, 0);
    parts.push(
      tagSkinAndColor(cap, hCol, 'head'),
      tagSkinAndColor(visor, 0xfacc15, 'head'),
      tagSkinAndColor(pin, 0xf8fafc, 'head'),
      tagSkinAndColor(blade, 0xef4444, 'head'),
    );
  } else if (preset.hasBeret) {
    const beretCol = colors.hat ?? 0x7c2d12;
    const beret = new THREE.CylinderGeometry(0.19 * hs, 0.15 * hs, 0.075 * hs, 14);
    beret.rotateZ(-0.14);
    beret.translate(0.02 * hs, headY + 0.14 * hs, -0.01 * hs);
    parts.push(tagSkinAndColor(beret, beretCol, 'head'));
  } else if (preset.hasSunhat || colors.hat !== undefined) {
    const hCol = colors.hat ?? 0xf59e0b;
    if (preset.hasSunhat) {
      const brim = new THREE.CylinderGeometry(0.25 * hs, 0.28 * hs, 0.03, 14);
      brim.translate(0, headY + 0.10 * hs, 0);
      const crown = new THREE.CylinderGeometry(0.14 * hs, 0.165 * hs, 0.09 * hs, 12);
      crown.translate(0, headY + 0.15 * hs, 0);
      parts.push(tagSkinAndColor(brim, hCol, 'head'), tagSkinAndColor(crown, hCol, 'head'));
    } else {
      const cap = new THREE.CylinderGeometry(0.155 * hs, 0.17 * hs, 0.095 * hs, 12);
      cap.translate(0, headY + 0.12 * hs, 0);
      const visor = new THREE.BoxGeometry(0.18 * hs, 0.024 * hs, 0.14 * hs);
      visor.translate(0, headY + 0.09 * hs, 0.13 * hs);
      parts.push(tagSkinAndColor(cap, hCol, 'head'), tagSkinAndColor(visor, hCol, 'head'));
    }
  }

  // 3. Arms + Forearms + Hands (Left & Right) + Sleeves + Watch/Handbag/Tote
  const armBaseY = 1.38;
  [-1, 1].forEach((side) => {
    const xOff = side * 0.21 * sw;
    const uBone: BoneName = side < 0 ? 'armL' : 'armR';
    const fBone: BoneName = side < 0 ? 'forearmL' : 'forearmR';
    const isBareUpperArm =
      outfit === 'male_shirtless_tattoo' ||
      outfit === 'female_dress' ||
      outfit === 'female_sport';
    const isLongSleeve = outfit === 'male_vest' || outfit === 'female_office';
    const sleeveCol = isBareUpperArm
      ? colors.skin
      : preset.hasJacket && !role && !colors.explicitAppearance
        ? jacketColor
        : colors.shirt;

    const shoulderCap = new THREE.SphereGeometry(0.062 * limbThick, 12, 10);
    shoulderCap.translate(xOff, armBaseY, 0);
    parts.push(tagSkinAndColor(shoulderCap, sleeveCol, uBone, 'spine', 0.25));

    const upperArm = new THREE.CylinderGeometry(0.055 * limbThick, 0.047 * limbThick, 0.29, 12);
    upperArm.translate(xOff, armBaseY - 0.13, 0);
    parts.push(tagSkinAndColor(upperArm, sleeveCol, uBone, fBone, 0.15, { minY: armBaseY - 0.275, maxY: armBaseY - 0.21 }));

    const elbowCap = new THREE.SphereGeometry(0.048 * limbThick, 10, 8);
    elbowCap.translate(xOff, armBaseY - 0.25, 0);
    parts.push(tagSkinAndColor(elbowCap, isLongSleeve ? sleeveCol : colors.skin, uBone, fBone, 0.5));

    const forearm = new THREE.CylinderGeometry(0.045 * limbThick, 0.036 * limbThick, 0.28, 12);
    forearm.translate(xOff, armBaseY - 0.37, 0);
    parts.push(tagSkinAndColor(forearm, isLongSleeve ? sleeveCol : colors.skin, uBone, fBone, 0.85, { minY: armBaseY - 0.29, maxY: armBaseY - 0.23 }));

    if (outfit === 'male_shirtless_tattoo') {
      // Arm tattoo sleeve bands
      const bandTop = new THREE.CylinderGeometry(0.056 * limbThick, 0.054 * limbThick, 0.045, 10);
      bandTop.translate(xOff, armBaseY - 0.11, 0);
      const bandLow = new THREE.CylinderGeometry(0.045 * limbThick, 0.042 * limbThick, 0.045, 10);
      bandLow.translate(xOff, armBaseY - 0.35, 0);
      parts.push(tagSkinAndColor(bandTop, 0x0f172a, uBone), tagSkinAndColor(bandLow, 0x0f172a, fBone));
    }

    const wristCap = new THREE.SphereGeometry(0.037 * limbThick, 8, 8);
    wristCap.translate(xOff, armBaseY - 0.48, 0.004);
    parts.push(tagSkinAndColor(wristCap, colors.skin, fBone));

    const hand = new THREE.SphereGeometry(0.046 * limbThick, 10, 8);
    hand.scale(0.86, 1.24, 0.74);
    hand.translate(xOff, armBaseY - 0.51, 0.01);
    parts.push(tagSkinAndColor(hand, colors.skin, fBone));

    // Wearable Wristwatch on left wrist
    if (side < 0 && accessories.has('watch')) {
      const strap = new THREE.CylinderGeometry(0.044 * limbThick, 0.044 * limbThick, 0.026, 12);
      strap.translate(xOff, armBaseY - 0.43, 0);
      const dial = new THREE.CylinderGeometry(0.026, 0.026, 0.018, 12);
      dial.rotateZ(Math.PI / 2);
      dial.translate(xOff - 0.038 * limbThick, armBaseY - 0.43, 0.005);
      const face = new THREE.CylinderGeometry(0.019, 0.019, 0.02, 10);
      face.rotateZ(Math.PI / 2);
      face.translate(xOff - 0.041 * limbThick, armBaseY - 0.43, 0.005);
      parts.push(
        tagSkinAndColor(strap, 0xcbd5e1, fBone),
        tagSkinAndColor(dial, 0xfacc15, fBone),
        tagSkinAndColor(face, 0x0f172a, fBone),
      );
    }

    // Wearable Handbag (left hand)
    if (side < 0 && accessories.has('handbag')) {
      const bagX = xOff - 0.045 * limbThick;
      const bagY = armBaseY - 0.57;
      const bagZ = accessories.has('tote_bag') ? 0.07 : 0.02;
      const body = new THREE.BoxGeometry(0.09, 0.17, 0.21);
      body.translate(bagX, bagY - 0.08, bagZ);
      const flap = new THREE.BoxGeometry(0.095, 0.07, 0.215);
      flap.translate(bagX, bagY - 0.03, bagZ);
      const clasp = new THREE.BoxGeometry(0.024, 0.03, 0.04);
      clasp.translate(bagX - 0.048, bagY - 0.06, bagZ);
      const handle = new THREE.TorusGeometry(0.065, 0.012, 6, 12, Math.PI);
      handle.rotateY(Math.PI / 2);
      handle.translate(bagX, bagY + 0.01, bagZ);
      parts.push(
        tagSkinAndColor(body, 0x9d174d, fBone),
        tagSkinAndColor(flap, 0xbe185d, fBone),
        tagSkinAndColor(clasp, 0xfacc15, fBone),
        tagSkinAndColor(handle, 0x500724, fBone),
      );
    }

    // Wearable Tote Bag / Giỏ xách (left or right side if handbag also worn)
    const toteOnRight = accessories.has('handbag');
    if (((side < 0 && !toteOnRight) || (side > 0 && toteOnRight)) && accessories.has('tote_bag')) {
      const toteX = xOff + (toteOnRight ? 0.055 : -0.055) * limbThick;
      const toteY = armBaseY - 0.58;
      const toteBody = new THREE.CylinderGeometry(0.115, 0.085, 0.20, 10);
      toteBody.scale(0.75, 1.0, 1.2);
      toteBody.translate(toteX, toteY - 0.09, 0.01);
      const toteRim = new THREE.CylinderGeometry(0.122, 0.118, 0.032, 10);
      toteRim.scale(0.75, 1.0, 1.2);
      toteRim.translate(toteX, toteY + 0.015, 0.01);
      const toteHandle = new THREE.TorusGeometry(0.078, 0.013, 6, 12, Math.PI);
      toteHandle.rotateY(Math.PI / 2);
      toteHandle.translate(toteX, toteY + 0.03, 0.01);
      parts.push(
        tagSkinAndColor(toteBody, 0xd97706, fBone),
        tagSkinAndColor(toteRim, 0xfef3c7, fBone),
        tagSkinAndColor(toteHandle, 0x78350f, fBone),
      );
    }
  });

  // Walking cane for elderly senior presets
  if (preset.hasCane && !role) {
    const xCane = 0.21 * sw;
    const shaft = new THREE.CylinderGeometry(0.016, 0.013, 0.84, 8);
    shaft.translate(xCane, 0.44, 0.06);
    const handle = new THREE.BoxGeometry(0.036, 0.032, 0.13);
    handle.translate(xCane, 0.86, 0.09);
    const tip = new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8);
    tip.translate(xCane, 0.025, 0.06);
    parts.push(
      tagSkinAndColor(shaft, 0x78350f, 'forearmR'),
      tagSkinAndColor(handle, 0xfacc15, 'forearmR'),
      tagSkinAndColor(tip, 0x0f172a, 'forearmR'),
    );
  }

  // 4. Thighs + Calves + Sculpted Shoes (Left & Right)
  const hipBaseY = 0.84;
  [-1, 1].forEach((side) => {
    const xOff = side * 0.095 * hw;
    const tBone: BoneName = side < 0 ? 'thighL' : 'thighR';
    const cBone: BoneName = side < 0 ? 'calfL' : 'calfR';
    const thighCol = isSkirtOutfit && outfit !== 'female_dress' ? colors.skin : outfit === 'female_dress' ? colors.skin : colors.pants;
    const calfCol =
      isShortsOutfit || isSkirtOutfit
        ? colors.skin
        : colors.pants;

    const hipCap = new THREE.SphereGeometry(0.074 * limbThick, 10, 8);
    hipCap.translate(xOff, hipBaseY, 0);
    parts.push(tagSkinAndColor(hipCap, thighCol, 'root', tBone, 0.5));

    const thigh = new THREE.CylinderGeometry(0.073 * limbThick, 0.059 * limbThick, 0.46, 12);
    thigh.translate(xOff, hipBaseY - 0.205, 0);
    parts.push(tagSkinAndColor(thigh, thighCol, tBone, cBone, 0.1, { minY: hipBaseY - 0.435, maxY: hipBaseY - 0.37 }));

    const kneeCap = new THREE.SphereGeometry(0.059 * limbThick, 10, 8);
    kneeCap.translate(xOff, hipBaseY - 0.41, 0);
    parts.push(tagSkinAndColor(kneeCap, calfCol, tBone, cBone, 0.5));

    const calf = new THREE.CylinderGeometry(0.057 * limbThick, 0.043 * limbThick, 0.43, 12);
    calf.translate(xOff, hipBaseY - 0.595, 0);
    parts.push(tagSkinAndColor(calf, calfCol, tBone, cBone, 0.9, { minY: hipBaseY - 0.45, maxY: hipBaseY - 0.39 }));

    const ankleCap = new THREE.SphereGeometry(0.045 * limbThick, 8, 8);
    ankleCap.translate(xOff, 0.072, 0.004);
    parts.push(tagSkinAndColor(ankleCap, calfCol, cBone));

    if (outfit === 'male_sport' || outfit === 'female_sport') {
      const sock = new THREE.CylinderGeometry(0.047 * limbThick, 0.044 * limbThick, 0.12, 10);
      sock.translate(xOff, 0.14, 0);
      parts.push(tagSkinAndColor(sock, 0xf8fafc, cBone));
    }

    // Sculpted Shoe (Sneaker vs Dress Shoe / Heel)
    const sole = new THREE.BoxGeometry(0.098 * limbThick, 0.032, 0.185);
    sole.translate(xOff, 0.016, 0.036);
    const shoeUpper = new THREE.BoxGeometry(0.094 * limbThick, 0.056, 0.17);
    shoeUpper.translate(xOff, 0.054, 0.032);
    const toeCap = new THREE.SphereGeometry(0.048 * limbThick, 8, 6);
    toeCap.scale(0.95, 0.62, 1.15);
    toeCap.translate(xOff, 0.048, 0.108);
    parts.push(
      tagSkinAndColor(sole, isFormalShoe ? shoeColor : 0xf8fafc, cBone),
      tagSkinAndColor(shoeUpper, shoeColor, cBone),
      tagSkinAndColor(toeCap, shoeColor, cBone),
    );
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeBoundingSphere();
  return merged;
}

// --- PROCEDURAL 12-ACTION ANIMATION CLIP LIBRARY ---

function eulerTrack(
  boneName: BoneName,
  times: number[],
  eulers: [number, number, number][],
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [rx, ry, rz] of eulers) {
    e.set(rx, ry, rz, 'YXZ');
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function posTrack(
  boneName: BoneName,
  times: number[],
  positions: [number, number, number][],
): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (const [x, y, z] of positions) values.push(x, y, z);
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
}

let cachedClips: Record<CharacterAnimAction, THREE.AnimationClip> | null = null;

export function getCharacterAnimationClips(): Record<CharacterAnimAction, THREE.AnimationClip> {
  if (cachedClips) return cachedClips;

  // 1. WALK (natural stride with knee bend & counter-swing, zero sliding)
  const walk = new THREE.AnimationClip('walk', 0.8, [
    posTrack('root', [0, 0.2, 0.4, 0.6, 0.8], [[0, 0.86, 0], [0, 0.895, 0], [0, 0.86, 0], [0, 0.895, 0], [0, 0.86, 0]]),
    eulerTrack('spine', [0, 0.2, 0.4, 0.6, 0.8], [[0.04, -0.08, 0], [0.02, 0, 0], [0.04, 0.08, 0], [0.02, 0, 0], [0.04, -0.08, 0]]),
    eulerTrack('thighL', [0, 0.2, 0.4, 0.6, 0.8], [[0.48, 0, 0], [0.02, 0, 0], [-0.48, 0, 0], [-0.08, 0, 0], [0.48, 0, 0]]),
    eulerTrack('calfL', [0, 0.2, 0.4, 0.6, 0.8], [[0.42, 0, 0], [0.62, 0, 0], [0.08, 0, 0], [0.1, 0, 0], [0.42, 0, 0]]),
    eulerTrack('thighR', [0, 0.2, 0.4, 0.6, 0.8], [[-0.48, 0, 0], [-0.08, 0, 0], [0.48, 0, 0], [0.02, 0, 0], [-0.48, 0, 0]]),
    eulerTrack('calfR', [0, 0.2, 0.4, 0.6, 0.8], [[0.08, 0, 0], [0.1, 0, 0], [0.42, 0, 0], [0.62, 0, 0], [0.08, 0, 0]]),
    eulerTrack('armL', [0, 0.4, 0.8], [[-0.4, 0, -0.07], [0.4, 0, -0.07], [-0.4, 0, -0.07]]),
    eulerTrack('forearmL', [0, 0.4, 0.8], [[-0.42, 0, 0], [-0.18, 0, 0], [-0.42, 0, 0]]),
    eulerTrack('armR', [0, 0.4, 0.8], [[0.4, 0, 0.07], [-0.4, 0, 0.07], [0.4, 0, 0.07]]),
    eulerTrack('forearmR', [0, 0.4, 0.8], [[-0.18, 0, 0], [-0.42, 0, 0], [-0.18, 0, 0]]),
  ]);

  // 2. RUN (energetic sprint with forward torso lean & high knee tuck)
  const run = new THREE.AnimationClip('run', 0.52, [
    posTrack('root', [0, 0.13, 0.26, 0.39, 0.52], [[0, 0.83, 0], [0, 0.92, 0], [0, 0.83, 0], [0, 0.92, 0], [0, 0.83, 0]]),
    eulerTrack('spine', [0, 0.26, 0.52], [[0.22, -0.14, 0], [0.22, 0.14, 0], [0.22, -0.14, 0]]),
    eulerTrack('thighL', [0, 0.13, 0.26, 0.39, 0.52], [[0.85, 0, 0], [0.1, 0, 0], [-0.72, 0, 0], [-0.1, 0, 0], [0.85, 0, 0]]),
    eulerTrack('calfL', [0, 0.13, 0.26, 0.39, 0.52], [[0.75, 0, 0], [1.15, 0, 0], [0.18, 0, 0], [0.28, 0, 0], [0.75, 0, 0]]),
    eulerTrack('thighR', [0, 0.13, 0.26, 0.39, 0.52], [[-0.72, 0, 0], [-0.1, 0, 0], [0.85, 0, 0], [0.1, 0, 0], [-0.72, 0, 0]]),
    eulerTrack('calfR', [0, 0.13, 0.26, 0.39, 0.52], [[0.18, 0, 0], [0.28, 0, 0], [0.75, 0, 0], [1.15, 0, 0], [0.18, 0, 0]]),
    eulerTrack('armL', [0, 0.26, 0.52], [[-0.78, 0, -0.1], [0.82, 0, -0.1], [-0.78, 0, -0.1]]),
    eulerTrack('forearmL', [0, 0.52], [[-1.25, 0, 0], [-1.25, 0, 0]]),
    eulerTrack('armR', [0, 0.26, 0.52], [[0.82, 0, 0.1], [-0.78, 0, 0.1], [0.82, 0, 0.1]]),
    eulerTrack('forearmR', [0, 0.52], [[-1.25, 0, 0], [-1.25, 0, 0]]),
  ]);

  // 3. IDLE (relaxed breathing & subtle look-around)
  const idle = new THREE.AnimationClip('idle', 2.4, [
    posTrack('root', [0, 1.2, 2.4], [[0, 0.86, 0], [0, 0.87, 0], [0, 0.86, 0]]),
    eulerTrack('spine', [0, 1.2, 2.4], [[0.02, -0.04, 0], [-0.01, 0.04, 0], [0.02, -0.04, 0]]),
    eulerTrack('head', [0, 0.8, 1.6, 2.4], [[0, 0, 0], [0.04, 0.16, 0], [-0.02, -0.14, 0], [0, 0, 0]]),
    eulerTrack('armL', [0, 1.2, 2.4], [[-0.04, 0, -0.08], [0.02, 0, -0.09], [-0.04, 0, -0.08]]),
    eulerTrack('armR', [0, 1.2, 2.4], [[0.02, 0, 0.08], [-0.04, 0, 0.09], [0.02, 0, 0.08]]),
  ]);

  // 4. TALK (expressive hand gestures & head nods)
  const talk = new THREE.AnimationClip('talk', 1.6, [
    eulerTrack('spine', [0, 0.5, 1.0, 1.6], [[0.04, 0.08, 0], [0.02, -0.06, 0], [0.05, 0.05, 0], [0.04, 0.08, 0]]),
    eulerTrack('head', [0, 0.4, 0.8, 1.2, 1.6], [[0.08, 0.12, 0], [-0.04, -0.1, 0.04], [0.1, 0.08, 0], [-0.02, 0.02, -0.04], [0.08, 0.12, 0]]),
    eulerTrack('armL', [0, 0.5, 1.1, 1.6], [[-0.35, 0.15, -0.14], [-0.55, 0.2, -0.22], [-0.22, 0.1, -0.12], [-0.35, 0.15, -0.14]]),
    eulerTrack('forearmL', [0, 0.5, 1.1, 1.6], [[-0.85, 0, 0], [-1.15, 0, 0], [-0.65, 0, 0], [-0.85, 0, 0]]),
    eulerTrack('armR', [0, 0.4, 0.9, 1.6], [[-0.52, -0.18, 0.18], [-0.28, -0.1, 0.12], [-0.68, -0.22, 0.24], [-0.52, -0.18, 0.18]]),
    eulerTrack('forearmR', [0, 0.4, 0.9, 1.6], [[-1.05, 0, 0], [-0.75, 0, 0], [-1.25, 0, 0], [-1.05, 0, 0]]),
  ]);

  // 5. LAUGH (joyful chest bounce & leaning back)
  const laugh = new THREE.AnimationClip('laugh', 1.0, [
    posTrack('root', [0, 0.25, 0.5, 0.75, 1.0], [[0, 0.86, 0], [0, 0.90, 0], [0, 0.86, 0], [0, 0.90, 0], [0, 0.86, 0]]),
    eulerTrack('spine', [0, 0.25, 0.5, 0.75, 1.0], [[-0.12, 0, 0], [-0.22, 0, 0], [-0.12, 0, 0], [-0.2, 0, 0], [-0.12, 0, 0]]),
    eulerTrack('head', [0, 0.25, 0.5, 1.0], [[-0.14, 0, 0], [-0.26, 0.08, 0], [-0.12, -0.06, 0], [-0.14, 0, 0]]),
    eulerTrack('armL', [0, 0.5, 1.0], [[-0.45, 0, -0.22], [-0.65, 0, -0.28], [-0.45, 0, -0.22]]),
    eulerTrack('forearmL', [0, 1.0], [[-1.1, 0, 0], [-1.1, 0, 0]]),
    eulerTrack('armR', [0, 0.5, 1.0], [[-0.65, 0, 0.28], [-0.45, 0, 0.22], [-0.65, 0, 0.28]]),
    eulerTrack('forearmR', [0, 1.0], [[-1.15, 0, 0], [-1.15, 0, 0]]),
  ]);

  // 6. SIT (seated cleanly on park benches/tables)
  const sit = new THREE.AnimationClip('sit', 2.0, [
    posTrack('root', [0, 2.0], [[0, 0.54, -0.04], [0, 0.54, -0.04]]),
    eulerTrack('spine', [0, 1.0, 2.0], [[-0.08, 0, 0], [-0.04, 0.05, 0], [-0.08, 0, 0]]),
    eulerTrack('thighL', [0, 2.0], [[-1.42, 0.06, 0], [-1.42, 0.06, 0]]),
    eulerTrack('calfL', [0, 2.0], [[1.38, 0, 0], [1.38, 0, 0]]),
    eulerTrack('thighR', [0, 2.0], [[-1.42, -0.06, 0], [-1.42, -0.06, 0]]),
    eulerTrack('calfR', [0, 2.0], [[1.38, 0, 0], [1.38, 0, 0]]),
    eulerTrack('armL', [0, 2.0], [[-0.32, 0, -0.08], [-0.32, 0, -0.08]]),
    eulerTrack('forearmL', [0, 2.0], [[-0.75, 0, 0], [-0.75, 0, 0]]),
    eulerTrack('armR', [0, 2.0], [[-0.32, 0, 0.08], [-0.32, 0, 0.08]]),
    eulerTrack('forearmR', [0, 2.0], [[-0.75, 0, 0], [-0.75, 0, 0]]),
  ]);

  // 7. EAT (raising right hand to mouth rhythmically)
  const eat = new THREE.AnimationClip('eat', 1.4, [
    eulerTrack('head', [0, 0.5, 1.0, 1.4], [[0.06, 0, 0], [0.16, 0, 0], [0.04, 0, 0], [0.06, 0, 0]]),
    eulerTrack('armR', [0, 0.5, 1.0, 1.4], [[-0.55, -0.15, 0.1], [-0.98, -0.25, 0.15], [-0.48, -0.12, 0.1], [-0.55, -0.15, 0.1]]),
    eulerTrack('forearmR', [0, 0.5, 1.0, 1.4], [[-0.95, 0, 0], [-1.55, 0, 0], [-0.85, 0, 0], [-0.95, 0, 0]]),
    eulerTrack('armL', [0, 1.4], [[-0.25, 0, -0.1], [-0.25, 0, -0.1]]),
    eulerTrack('forearmL', [0, 1.4], [[-0.65, 0, 0], [-0.65, 0, 0]]),
  ]);

  // 8. TAKE PHOTO (holding camera/phone up toward scenic rides)
  const take_photo = new THREE.AnimationClip('take_photo', 1.8, [
    eulerTrack('spine', [0, 0.9, 1.8], [[-0.05, 0, 0], [-0.08, 0.08, 0], [-0.05, 0, 0]]),
    eulerTrack('head', [0, 0.9, 1.8], [[-0.12, 0, 0], [-0.16, 0.08, 0], [-0.12, 0, 0]]),
    eulerTrack('armL', [0, 1.8], [[-1.15, 0.25, -0.1], [-1.15, 0.25, -0.1]]),
    eulerTrack('forearmL', [0, 1.8], [[-1.05, 0, 0], [-1.05, 0, 0]]),
    eulerTrack('armR', [0, 1.8], [[-1.15, -0.25, 0.1], [-1.15, -0.25, 0.1]]),
    eulerTrack('forearmR', [0, 1.8], [[-1.05, 0, 0], [-1.05, 0, 0]]),
  ]);

  // 9. QUEUE (patient weight shift & checking ahead)
  const queue = new THREE.AnimationClip('queue', 2.2, [
    posTrack('root', [0, 1.1, 2.2], [[-0.02, 0.86, 0], [0.02, 0.865, 0], [-0.02, 0.86, 0]]),
    eulerTrack('spine', [0, 1.1, 2.2], [[0.03, 0.04, 0.02], [0.03, -0.05, -0.02], [0.03, 0.04, 0.02]]),
    eulerTrack('head', [0, 0.8, 1.5, 2.2], [[0.02, 0, 0], [-0.08, 0.22, 0], [-0.05, -0.18, 0], [0.02, 0, 0]]),
    eulerTrack('armL', [0, 2.2], [[-0.22, 0.18, -0.08], [-0.22, 0.18, -0.08]]),
    eulerTrack('forearmL', [0, 2.2], [[-0.92, 0, 0], [-0.92, 0, 0]]),
    eulerTrack('armR', [0, 2.2], [[-0.24, -0.18, 0.08], [-0.24, -0.18, 0.08]]),
    eulerTrack('forearmR', [0, 2.2], [[-0.85, 0, 0], [-0.85, 0, 0]]),
  ]);

  // 10. RIDE (seated gripping restraint bar excitedly)
  const ride = new THREE.AnimationClip('ride', 1.2, [
    posTrack('root', [0, 1.2], [[0, 0.54, 0], [0, 0.54, 0]]),
    eulerTrack('spine', [0, 0.6, 1.2], [[-0.1, 0, 0], [-0.16, 0, 0], [-0.1, 0, 0]]),
    eulerTrack('thighL', [0, 1.2], [[-1.38, 0, 0], [-1.38, 0, 0]]),
    eulerTrack('calfL', [0, 1.2], [[1.35, 0, 0], [1.35, 0, 0]]),
    eulerTrack('thighR', [0, 1.2], [[-1.38, 0, 0], [-1.38, 0, 0]]),
    eulerTrack('calfR', [0, 1.2], [[1.35, 0, 0], [1.35, 0, 0]]),
    eulerTrack('armL', [0, 0.6, 1.2], [[-1.4, 0, -0.18], [-1.9, 0, -0.25], [-1.4, 0, -0.18]]),
    eulerTrack('forearmL', [0, 1.2], [[-0.45, 0, 0], [-0.45, 0, 0]]),
    eulerTrack('armR', [0, 0.6, 1.2], [[-1.4, 0, 0.18], [-1.9, 0, 0.25], [-1.4, 0, 0.18]]),
    eulerTrack('forearmR', [0, 1.2], [[-0.45, 0, 0], [-0.45, 0, 0]]),
  ]);

  // 11. CELEBRATE (both arms cheering upward + happy jump)
  const celebrate = new THREE.AnimationClip('celebrate', 1.0, [
    posTrack('root', [0, 0.25, 0.5, 0.75, 1.0], [[0, 0.86, 0], [0, 1.02, 0], [0, 0.86, 0], [0, 0.98, 0], [0, 0.86, 0]]),
    eulerTrack('spine', [0, 0.5, 1.0], [[-0.1, 0, 0], [-0.16, 0, 0], [-0.1, 0, 0]]),
    eulerTrack('head', [0, 0.5, 1.0], [[-0.15, 0, 0], [-0.25, 0, 0], [-0.15, 0, 0]]),
    eulerTrack('armL', [0, 0.25, 0.5, 0.75, 1.0], [[-2.45, 0, -0.32], [-2.75, 0, -0.4], [-2.35, 0, -0.28], [-2.75, 0, -0.4], [-2.45, 0, -0.32]]),
    eulerTrack('armR', [0, 0.25, 0.5, 0.75, 1.0], [[-2.45, 0, 0.32], [-2.75, 0, 0.4], [-2.35, 0, 0.28], [-2.75, 0, 0.4], [-2.45, 0, 0.32]]),
    eulerTrack('calfL', [0, 0.25, 0.5, 1.0], [[0, 0, 0], [0.38, 0, 0], [0, 0, 0], [0, 0, 0]]),
    eulerTrack('calfR', [0, 0.25, 0.5, 1.0], [[0, 0, 0], [0.38, 0, 0], [0, 0, 0], [0, 0, 0]]),
  ]);

  // 12. DISAPPOINTED (slumped posture, head shake)
  const disappointed = new THREE.AnimationClip('disappointed', 1.8, [
    posTrack('root', [0, 1.8], [[0, 0.84, 0], [0, 0.84, 0]]),
    eulerTrack('spine', [0, 0.9, 1.8], [[0.24, 0, 0], [0.28, 0, 0], [0.24, 0, 0]]),
    eulerTrack('head', [0, 0.45, 0.9, 1.35, 1.8], [[0.28, 0, 0], [0.3, 0.2, 0], [0.32, -0.2, 0], [0.3, 0.14, 0], [0.28, 0, 0]]),
    eulerTrack('armL', [0, 0.9, 1.8], [[-0.08, 0, -0.05], [-0.14, 0, -0.06], [-0.08, 0, -0.05]]),
    eulerTrack('armR', [0, 0.9, 1.8], [[-0.08, 0, 0.05], [-0.14, 0, 0.06], [-0.08, 0, 0.05]]),
  ]);

  // 13. SWIM (prone horizontal freestyle strokes, body roll & flutter kicks)
  const swim = new THREE.AnimationClip('swim', 1.0, [
    posTrack('root', [0, 0.25, 0.5, 0.75, 1.0], [[0, 0.03, 0], [0, 0.06, 0], [0, 0.03, 0], [0, 0.06, 0], [0, 0.03, 0]]),
    eulerTrack('root', [0, 0.25, 0.5, 0.75, 1.0], [[1.36, 0, 0.14], [1.34, 0, 0], [1.36, 0, -0.14], [1.34, 0, 0], [1.36, 0, 0.14]]),
    eulerTrack('spine', [0, 0.5, 1.0], [[0.06, 0.08, 0], [0.06, -0.08, 0], [0.06, 0.08, 0]]),
    eulerTrack('head', [0, 0.25, 0.5, 0.75, 1.0], [[-1.08, 0.22, 0], [-1.02, 0, 0], [-1.08, -0.22, 0], [-1.02, 0, 0], [-1.08, 0.22, 0]]),
    eulerTrack('armL', [0, 0.25, 0.5, 0.75, 1.0], [[-2.75, 0, -0.2], [-1.15, 0, -0.28], [0.35, 0, -0.18], [-1.75, 0, -0.45], [-2.75, 0, -0.2]]),
    eulerTrack('forearmL', [0, 0.5, 0.75, 1.0], [[-0.2, 0, 0], [-0.55, 0, 0], [-1.05, 0, 0], [-0.2, 0, 0]]),
    eulerTrack('armR', [0, 0.25, 0.5, 0.75, 1.0], [[0.35, 0, 0.18], [-1.75, 0, 0.45], [-2.75, 0, 0.2], [-1.15, 0, 0.28], [0.35, 0, 0.18]]),
    eulerTrack('forearmR', [0, 0.25, 0.5, 1.0], [[-0.55, 0, 0], [-1.05, 0, 0], [-0.2, 0, 0], [-0.55, 0, 0]]),
    eulerTrack('thighL', [0, 0.25, 0.5, 0.75, 1.0], [[0.28, 0, 0], [-0.26, 0, 0], [0.28, 0, 0], [-0.26, 0, 0], [0.28, 0, 0]]),
    eulerTrack('calfL', [0, 0.25, 0.5, 0.75, 1.0], [[0.18, 0, 0], [0.42, 0, 0], [0.18, 0, 0], [0.42, 0, 0], [0.18, 0, 0]]),
    eulerTrack('thighR', [0, 0.25, 0.5, 0.75, 1.0], [[-0.26, 0, 0], [0.28, 0, 0], [-0.26, 0, 0], [0.28, 0, 0], [-0.26, 0, 0]]),
    eulerTrack('calfR', [0, 0.25, 0.5, 0.75, 1.0], [[0.42, 0, 0], [0.18, 0, 0], [0.42, 0, 0], [0.18, 0, 0], [0.42, 0, 0]]),
  ]);

  // 14. JUMP (anticipation crouch -> energetic vertical leap with knees tucked & arms lifted -> soft landing)
  const jump = new THREE.AnimationClip('jump', 0.9, [
    posTrack(
      'root',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0.86, 0],
        [0, 0.68, 0],
        [0, 1.36, 0],
        [0, 0.72, 0],
        [0, 0.86, 0],
      ],
    ),
    eulerTrack(
      'spine',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0.02, 0, 0],
        [0.2, 0, 0],
        [-0.14, 0, 0],
        [0.14, 0, 0],
        [0.02, 0, 0],
      ],
    ),
    eulerTrack(
      'head',
      [0, 0.16, 0.45, 0.9],
      [
        [0, 0, 0],
        [-0.1, 0, 0],
        [-0.18, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'thighL',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0, 0],
        [-0.58, 0, 0],
        [-0.78, 0, 0],
        [-0.42, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'calfL',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0, 0],
        [0.85, 0, 0],
        [1.15, 0, 0],
        [0.65, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'thighR',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0, 0],
        [-0.58, 0, 0],
        [-0.78, 0, 0],
        [-0.42, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'calfR',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0, 0],
        [0.85, 0, 0],
        [1.15, 0, 0],
        [0.65, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'armL',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0, -0.1],
        [0.35, 0, -0.16],
        [-2.55, 0, -0.34],
        [-0.4, 0, -0.15],
        [0, 0, -0.1],
      ],
    ),
    eulerTrack(
      'armR',
      [0, 0.16, 0.45, 0.74, 0.9],
      [
        [0, 0, 0.1],
        [0.35, 0, 0.16],
        [-2.55, 0, 0.34],
        [-0.4, 0, 0.15],
        [0, 0, 0.1],
      ],
    ),
  ]);

  // 15. PICKUP (deep knee crouch + torso lean + right hand reaching ground to grab item)
  const pickup = new THREE.AnimationClip('pickup', 1.15, [
    posTrack(
      'root',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0.86, 0],
        [0, 0.48, 0.04],
        [0, 0.50, 0.04],
        [0, 0.86, 0],
      ],
    ),
    eulerTrack(
      'spine',
      [0, 0.38, 0.65, 1.15],
      [
        [0.04, 0, 0],
        [0.78, -0.1, 0],
        [0.72, -0.06, 0],
        [0.04, 0, 0],
      ],
    ),
    eulerTrack(
      'head',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, 0],
        [0.24, 0, 0],
        [0.18, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'thighL',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, 0],
        [-1.08, 0.12, 0],
        [-1.02, 0.12, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'calfL',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, 0],
        [1.45, 0, 0],
        [1.38, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'thighR',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, 0],
        [-0.95, -0.1, 0],
        [-0.9, -0.1, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'calfR',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, 0],
        [1.32, 0, 0],
        [1.26, 0, 0],
        [0, 0, 0],
      ],
    ),
    eulerTrack(
      'armL',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, -0.1],
        [0.32, 0, -0.22],
        [0.28, 0, -0.2],
        [0, 0, -0.1],
      ],
    ),
    eulerTrack(
      'armR',
      [0, 0.38, 0.65, 1.15],
      [
        [0, 0, 0.1],
        [-1.12, -0.08, 0.06],
        [-0.96, -0.08, 0.06],
        [0, 0, 0.1],
      ],
    ),
    eulerTrack(
      'forearmR',
      [0, 0.38, 0.65, 1.15],
      [
        [-0.1, 0, 0],
        [-0.18, 0, 0],
        [-0.55, 0, 0],
        [-0.1, 0, 0],
      ],
    ),
  ]);

  // 16. LIE (supine relaxing on back with gentle breathing & slightly bent knees)
  const lie = new THREE.AnimationClip('lie', 2.8, [
    posTrack('root', [0, 1.4, 2.8], [[0, 0.15, 0.22], [0, 0.156, 0.22], [0, 0.15, 0.22]]),
    eulerTrack('root', [0, 2.8], [[-1.52, 0, 0], [-1.52, 0, 0]]),
    eulerTrack('spine', [0, 1.4, 2.8], [[0.08, 0, 0], [0.11, 0, 0], [0.08, 0, 0]]),
    eulerTrack('head', [0, 1.4, 2.8], [[0.18, -0.06, 0], [0.21, 0.08, 0], [0.18, -0.06, 0]]),
    eulerTrack('thighL', [0, 2.8], [[-0.32, 0.06, 0], [-0.32, 0.06, 0]]),
    eulerTrack('calfL', [0, 2.8], [[0.52, 0, 0], [0.52, 0, 0]]),
    eulerTrack('thighR', [0, 2.8], [[-0.22, -0.06, 0], [-0.22, -0.06, 0]]),
    eulerTrack('calfR', [0, 2.8], [[0.36, 0, 0], [0.36, 0, 0]]),
    eulerTrack('armL', [0, 1.4, 2.8], [[-0.14, 0, -0.26], [-0.12, 0, -0.28], [-0.14, 0, -0.26]]),
    eulerTrack('forearmL', [0, 2.8], [[-0.35, 0, 0], [-0.35, 0, 0]]),
    eulerTrack('armR', [0, 1.4, 2.8], [[-0.14, 0, 0.26], [-0.12, 0, 0.28], [-0.14, 0, 0.26]]),
    eulerTrack('forearmR', [0, 2.8], [[-0.35, 0, 0], [-0.35, 0, 0]]),
  ]);

  // 17. SLEEP (curled cozy side-resting posture with deep slow breathing)
  const sleep = new THREE.AnimationClip('sleep', 3.2, [
    posTrack('root', [0, 1.6, 3.2], [[0, 0.14, 0.18], [0, 0.15, 0.18], [0, 0.14, 0.18]]),
    eulerTrack('root', [0, 3.2], [[-1.48, 0.12, 0.44], [-1.48, 0.12, 0.44]]),
    eulerTrack('spine', [0, 1.6, 3.2], [[0.22, 0, 0], [0.26, 0, 0], [0.22, 0, 0]]),
    eulerTrack('head', [0, 1.6, 3.2], [[0.22, 0.18, 0.14], [0.25, 0.18, 0.14], [0.22, 0.18, 0.14]]),
    eulerTrack('thighL', [0, 3.2], [[-0.78, 0.08, 0], [-0.78, 0.08, 0]]),
    eulerTrack('calfL', [0, 3.2], [[1.22, 0, 0], [1.22, 0, 0]]),
    eulerTrack('thighR', [0, 3.2], [[-0.64, -0.06, 0], [-0.64, -0.06, 0]]),
    eulerTrack('calfR', [0, 3.2], [[1.08, 0, 0], [1.08, 0, 0]]),
    eulerTrack('armL', [0, 3.2], [[-1.35, 0.22, -0.18], [-1.35, 0.22, -0.18]]),
    eulerTrack('forearmL', [0, 3.2], [[-1.55, 0, 0], [-1.55, 0, 0]]),
    eulerTrack('armR', [0, 1.6, 3.2], [[-0.72, -0.25, 0.18], [-0.68, -0.25, 0.18], [-0.72, -0.25, 0.18]]),
    eulerTrack('forearmR', [0, 3.2], [[-1.22, 0, 0], [-1.22, 0, 0]]),
  ]);

  // 18. EXHAUSTED (hunched shoulders, heavy panting, drooping head & buckled knees)
  const exhausted = new THREE.AnimationClip('exhausted', 1.6, [
    posTrack('root', [0, 0.8, 1.6], [[0, 0.81, 0], [0, 0.79, 0], [0, 0.81, 0]]),
    eulerTrack('spine', [0, 0.8, 1.6], [[0.34, 0, 0], [0.42, 0, 0], [0.34, 0, 0]]),
    eulerTrack('head', [0, 0.8, 1.6], [[0.34, -0.08, 0], [0.42, 0.08, 0], [0.34, -0.08, 0]]),
    eulerTrack('thighL', [0, 0.8, 1.6], [[-0.2, 0, 0], [-0.24, 0, 0], [-0.2, 0, 0]]),
    eulerTrack('calfL', [0, 0.8, 1.6], [[0.32, 0, 0], [0.38, 0, 0], [0.32, 0, 0]]),
    eulerTrack('thighR', [0, 0.8, 1.6], [[-0.2, 0, 0], [-0.24, 0, 0], [-0.2, 0, 0]]),
    eulerTrack('calfR', [0, 0.8, 1.6], [[0.32, 0, 0], [0.38, 0, 0], [0.32, 0, 0]]),
    eulerTrack('armL', [0, 0.8, 1.6], [[-0.22, 0, -0.06], [-0.28, 0, -0.08], [-0.22, 0, -0.06]]),
    eulerTrack('forearmL', [0, 1.6], [[-0.25, 0, 0], [-0.25, 0, 0]]),
    eulerTrack('armR', [0, 0.8, 1.6], [[-0.22, 0, 0.06], [-0.28, 0, 0.08], [-0.22, 0, 0.06]]),
    eulerTrack('forearmR', [0, 1.6], [[-0.25, 0, 0], [-0.25, 0, 0]]),
  ]);

  // 19. PAIN (clutching stomach/chest in discomfort, hunched swaying)
  const pain = new THREE.AnimationClip('pain', 1.4, [
    posTrack('root', [0, 0.7, 1.4], [[0, 0.79, 0], [0, 0.765, 0.02], [0, 0.79, 0]]),
    eulerTrack('spine', [0, 0.35, 0.7, 1.05, 1.4], [[0.42, 0, 0.04], [0.46, 0.06, -0.04], [0.48, 0, 0], [0.45, -0.06, 0.04], [0.42, 0, 0.04]]),
    eulerTrack('head', [0, 0.7, 1.4], [[0.24, -0.14, 0.08], [0.28, 0.14, -0.08], [0.24, -0.14, 0.08]]),
    eulerTrack('thighL', [0, 1.4], [[-0.28, 0.05, 0], [-0.28, 0.05, 0]]),
    eulerTrack('calfL', [0, 1.4], [[0.44, 0, 0], [0.44, 0, 0]]),
    eulerTrack('thighR', [0, 1.4], [[-0.28, -0.05, 0], [-0.28, -0.05, 0]]),
    eulerTrack('calfR', [0, 1.4], [[0.44, 0, 0], [0.44, 0, 0]]),
    eulerTrack('armL', [0, 0.7, 1.4], [[-0.64, 0.45, -0.08], [-0.72, 0.48, -0.08], [-0.64, 0.45, -0.08]]),
    eulerTrack('forearmL', [0, 1.4], [[-1.38, 0, 0], [-1.38, 0, 0]]),
    eulerTrack('armR', [0, 0.7, 1.4], [[-0.64, -0.45, 0.08], [-0.72, -0.48, 0.08], [-0.64, -0.45, 0.08]]),
    eulerTrack('forearmR', [0, 1.4], [[-1.38, 0, 0], [-1.38, 0, 0]]),
  ]);

  // 20. FAINT (collapsed flat on ground with limp arms & tilted unconscious head)
  const faint = new THREE.AnimationClip('faint', 2.4, [
    posTrack('root', [0, 1.2, 2.4], [[0, 0.11, 0.2], [0, 0.114, 0.2], [0, 0.11, 0.2]]),
    eulerTrack('root', [0, 2.4], [[-1.54, 0.06, 0.22], [-1.54, 0.06, 0.22]]),
    eulerTrack('spine', [0, 1.2, 2.4], [[0.04, 0.05, 0.06], [0.06, 0.05, 0.06], [0.04, 0.05, 0.06]]),
    eulerTrack('head', [0, 2.4], [[0.14, 0.36, 0.26], [0.14, 0.36, 0.26]]),
    eulerTrack('thighL', [0, 2.4], [[-0.08, 0.14, 0], [-0.08, 0.14, 0]]),
    eulerTrack('calfL', [0, 2.4], [[0.18, 0, 0], [0.18, 0, 0]]),
    eulerTrack('thighR', [0, 2.4], [[-0.14, -0.18, 0], [-0.14, -0.18, 0]]),
    eulerTrack('calfR', [0, 2.4], [[0.28, 0, 0], [0.28, 0, 0]]),
    eulerTrack('armL', [0, 2.4], [[-0.12, 0, -0.78], [-0.12, 0, -0.78]]),
    eulerTrack('forearmL', [0, 2.4], [[-0.22, 0, 0], [-0.22, 0, 0]]),
    eulerTrack('armR', [0, 2.4], [[-0.1, 0, 0.85], [-0.1, 0, 0.85]]),
    eulerTrack('forearmR', [0, 2.4], [[-0.28, 0, 0], [-0.28, 0, 0]]),
  ]);

  // 21. BOW (polite welcome/thank-you forward bow with respectful arms)
  const bow = new THREE.AnimationClip('bow', 2.0, [
    posTrack('root', [0, 0.55, 1.45, 2.0], [[0, 0.85, 0], [0, 0.82, 0], [0, 0.82, 0], [0, 0.85, 0]]),
    eulerTrack('spine', [0, 0.55, 1.45, 2.0], [[0.03, 0, 0], [0.48, 0, 0], [0.48, 0, 0], [0.03, 0, 0]]),
    eulerTrack('head', [0, 0.55, 1.45, 2.0], [[0.02, 0, 0], [0.24, 0, 0], [0.24, 0, 0], [0.02, 0, 0]]),
    eulerTrack('armL', [0, 0.55, 1.45, 2.0], [[-0.14, 0.12, -0.05], [-0.42, 0.36, -0.04], [-0.42, 0.36, -0.04], [-0.14, 0.12, -0.05]]),
    eulerTrack('forearmL', [0, 0.55, 1.45, 2.0], [[-0.26, 0, 0], [-0.62, 0, 0], [-0.62, 0, 0], [-0.26, 0, 0]]),
    eulerTrack('armR', [0, 0.55, 1.45, 2.0], [[-0.14, -0.12, 0.05], [-0.42, -0.36, 0.04], [-0.42, -0.36, 0.04], [-0.14, -0.12, 0.05]]),
    eulerTrack('forearmR', [0, 0.55, 1.45, 2.0], [[-0.26, 0, 0], [-0.62, 0, 0], [-0.62, 0, 0], [-0.26, 0, 0]]),
  ]);

  cachedClips = {
    walk,
    run,
    idle,
    talk,
    bow,
    laugh,
    sit,
    lie,
    sleep,
    exhausted,
    pain,
    faint,
    eat,
    take_photo,
    queue,
    ride,
    swim,
    celebrate,
    disappointed,
    jump,
    pickup,
  };
  return cachedClips;
}

export type FaceExpression = 'normal' | 'tired' | 'pain' | 'faint';

export interface SkinnedCharacterHandle {
  group: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  headMesh: THREE.Mesh;
  mixer: THREE.AnimationMixer;
  actions: Record<CharacterAnimAction, THREE.AnimationAction>;
  currentAction: CharacterAnimAction;
  setAction: (action: CharacterAnimAction, speedMultiplier?: number) => void;
  setExpression?: (expression: FaceExpression) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

let sharedSkinClothMat: THREE.MeshStandardMaterial | null = null;
const sharedFaceMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getSkinClothMat(): THREE.MeshStandardMaterial {
  if (!sharedSkinClothMat) {
    const tex = getProceduralTextures();
    sharedSkinClothMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap: tex.npcClothNormalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.4,
    });
  }
  return sharedSkinClothMat;
}

function getFaceMatForSkin(skinHex: number, expression: FaceExpression = 'normal'): THREE.MeshStandardMaterial {
  const key = `${skinHex}_${expression}`;
  const existing = sharedFaceMatCache.get(key);
  if (existing) return existing;
  const tex = getProceduralTextures();
  const faceTex =
    expression === 'faint'
      ? tex.npcFaceFaintMap
      : expression === 'pain'
        ? tex.npcFacePainMap
        : expression === 'tired'
          ? tex.npcFaceTiredMap
          : tex.npcFaceMap;
  const mat = new THREE.MeshStandardMaterial({
    map: faceTex,
    color: skinHex,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  sharedFaceMatCache.set(key, mat);
  return mat;
}

export function createSkinnedCharacter(
  presetIndex: number,
  colors: CharacterColors,
  castShadow = true,
  staffRole?: StaffRole,
): SkinnedCharacterHandle {
  const preset = CHARACTER_PRESETS[Math.abs(presetIndex) % CHARACTER_PRESETS.length];
  const buildCfg = BODY_BUILD_PRESETS[colors.bodyBuild ?? 'normal'] ?? BODY_BUILD_PRESETS.normal;
  const { rootBone, skeleton } = createCharacterSkeleton(preset, buildCfg);
  const bodyGeo = buildSculptedBodyGeometry(preset, colors, buildCfg, staffRole);

  const skinnedMesh = new THREE.SkinnedMesh(bodyGeo, getSkinClothMat());
  skinnedMesh.add(rootBone);
  skinnedMesh.bind(skeleton);
  skinnedMesh.castShadow = castShadow;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.frustumCulled = false;

  // Textured facial head sphere attached directly to the `head` bone so facial expressions track head animation cleanly!
  const headBuildBoost =
    buildCfg.id === 'chubby_short' ? 1.07 : buildCfg.id === 'tall_muscular' ? 0.96 : 1.0;
  const hs = preset.headScale * headBuildBoost;
  const headGeo = new THREE.SphereGeometry(0.162 * hs, 16, 14);
  headGeo.rotateY(-Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeo, getFaceMatForSkin(colors.skin));
  headMesh.position.set(0, 0.16 * hs, 0);
  headMesh.castShadow = castShadow;
  skeleton.bones[BONE_INDEX.head].add(headMesh);

  const group = new THREE.Group();
  group.add(skinnedMesh);
  group.scale.setScalar(preset.heightScale * (staffRole ? 1.0 : buildCfg.heightScale));

  const mixer = new THREE.AnimationMixer(skinnedMesh);
  const clips = getCharacterAnimationClips();
  const actions = {} as Record<CharacterAnimAction, THREE.AnimationAction>;
  (Object.keys(clips) as CharacterAnimAction[]).forEach((key) => {
    const act = mixer.clipAction(clips[key]);
    actions[key] = act;
  });

  let currentAction: CharacterAnimAction = 'idle';
  let currentExpr: FaceExpression = 'normal';
  actions.idle.play();

  const setAction = (next: CharacterAnimAction, speedMultiplier = 1) => {
    const targetAct = actions[next];
    if (!targetAct) return;
    targetAct.timeScale = speedMultiplier;
    if (next !== currentAction) {
      const prevAct = actions[currentAction];
      targetAct.reset().setEffectiveWeight(1).play();
      prevAct.crossFadeTo(targetAct, 0.24, true);
      currentAction = next;
    }
  };

  const setExpression = (nextExpr: FaceExpression) => {
    if (nextExpr === currentExpr) return;
    currentExpr = nextExpr;
    headMesh.material = getFaceMatForSkin(colors.skin, nextExpr);
  };

  const update = (dt: number) => {
    mixer.update(dt);
  };

  const dispose = () => {
    mixer.stopAllAction();
    bodyGeo.dispose();
    headGeo.dispose();
    skeleton.dispose();
  };

  return {
    group,
    skinnedMesh,
    headMesh,
    mixer,
    actions,
    currentAction,
    setAction,
    setExpression,
    update,
    dispose,
  };
}

const _carryArmEuler = new THREE.Euler();
const _carryArmQuat = new THREE.Quaternion();
const _carryForeEuler = new THREE.Euler();
const _carryForeQuat = new THREE.Quaternion();
const _gripLocalOffset = new THREE.Vector3();
const _gripLocalQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.48, 0, 0));

/**
 * Bends right upper arm & forearm subtly into a natural carrying posture when holding an item,
 * then locks the held 3D prop directly inside the right palm socket.
 */
export function applyHeldItemToCharacter(
  handle: SkinnedCharacterHandle,
  propGroup: THREE.Group,
  action: CharacterAnimAction,
  heldItem: HeldItemType,
  mountScale = 1,
): void {
  const bones = handle.skinnedMesh?.skeleton?.bones;
  const armR = bones?.[BONE_INDEX.armR];
  const forearmR = bones?.[BONE_INDEX.forearmR];

  if (armR && forearmR) {
    const canCarryBend =
      action === 'idle' ||
      action === 'walk' ||
      action === 'queue' ||
      action === 'talk' ||
      action === 'exhausted' ||
      action === 'sit';
    if (canCarryBend) {
      const targetArmX = heldItem === 'camera' ? -0.52 : -0.34;
      const targetForeX = heldItem === 'camera' ? -1.25 : -1.16;
      _carryArmEuler.set(targetArmX, -0.08, 0.08, 'YXZ');
      _carryArmQuat.setFromEuler(_carryArmEuler);
      armR.quaternion.slerp(_carryArmQuat, 0.72);
      _carryForeEuler.set(targetForeX, 0, 0, 'YXZ');
      _carryForeQuat.setFromEuler(_carryForeEuler);
      forearmR.quaternion.slerp(_carryForeQuat, 0.86);
    }

    handle.group.updateMatrixWorld(true);
    _gripLocalOffset.set(0, -0.255, 0.014).applyMatrix4(forearmR.matrixWorld);
    forearmR.getWorldQuaternion(propGroup.quaternion);
    propGroup.quaternion.multiply(_gripLocalQuat);
    propGroup.position.copy(_gripLocalOffset);
    propGroup.scale.setScalar(handle.group.scale.x * mountScale);
    return;
  }

  // Fallback for custom GLB rigs without matching named forearm bone
  _gripLocalOffset
    .set(0.26, 0.96, 0.22)
    .applyQuaternion(handle.group.quaternion)
    .add(handle.group.position);
  propGroup.position.copy(_gripLocalOffset);
  propGroup.quaternion.copy(handle.group.quaternion);
  propGroup.scale.setScalar(handle.group.scale.x * mountScale);
}

export function createHeldPropGroup(itemType: Exclude<HeldItemType, 'none'>): THREE.Group {
  const group = new THREE.Group();

  if (itemType === 'ice_cream') {
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xe6a15c, roughness: 0.78 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.15, 10), coneMat);
    cone.rotation.x = Math.PI;
    cone.position.set(0, 0.015, 0);
    group.add(cone);

    const scoop1 = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.52 }),
    );
    scoop1.position.set(0, 0.105, 0);
    group.add(scoop1);

    const scoop2 = new THREE.Mesh(
      new THREE.SphereGeometry(0.044, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.48 }),
    );
    scoop2.position.set(0, 0.16, 0);
    group.add(scoop2);

    const cherry = new THREE.Mesh(
      new THREE.SphereGeometry(0.017, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.28 }),
    );
    cherry.position.set(0, 0.205, 0);
    group.add(cherry);
  } else if (itemType === 'drink') {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.038, 0.145, 12),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.08 }),
    );
    cup.position.set(0, 0.02, 0);
    group.add(cup);

    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
    );
    lid.position.set(0, 0.092, 0);
    group.add(lid);

    const straw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.105, 8),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.35 }),
    );
    straw.position.set(0.012, 0.155, 0);
    straw.rotation.z = -0.22;
    group.add(straw);
  } else if (itemType === 'camera') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.135, 0.085, 0.068),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.3 }),
    );
    body.position.set(0, 0.015, 0.01);
    group.add(body);

    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.034, 0.05, 12),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.75 }),
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 0.015, 0.055);
    group.add(lens);

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.021, 0.021, 0.012, 10),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.1, metalness: 0.9 }),
    );
    glass.rotation.x = Math.PI / 2;
    glass.position.set(0, 0.015, 0.08);
    group.add(glass);

    const shutter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.018, 8),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 }),
    );
    shutter.position.set(-0.04, 0.064, 0.01);
    group.add(shutter);
  } else if (itemType === 'coffee') {
    const saucer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.054, 0.014, 14),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 }),
    );
    saucer.position.set(0, -0.01, 0.01);
    group.add(saucer);

    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.04, 0.092, 14),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.28 }),
    );
    mug.position.set(0, 0.04, 0.01);
    group.add(mug);

    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.024, 0.008, 6, 12, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.28 }),
    );
    handle.rotation.z = -Math.PI / 2;
    handle.position.set(0.05, 0.04, 0.01);
    group.add(handle);

    const foam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.012, 12),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.65 }),
    );
    foam.position.set(0, 0.085, 0.01);
    group.add(foam);
  } else if (itemType === 'food_tray') {
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(0.21, 0.016, 0.15),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 }),
    );
    tray.position.set(0, 0.022, 0.04);
    group.add(tray);

    const plate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.048, 0.014, 12),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
    );
    plate.position.set(-0.032, 0.036, 0.04);
    group.add(plate);

    const burger = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 }),
    );
    burger.scale.set(1, 0.68, 1);
    burger.position.set(-0.032, 0.058, 0.04);
    group.add(burger);

    const drinkCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.021, 0.085, 10),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35 }),
    );
    drinkCup.position.set(0.058, 0.07, 0.04);
    group.add(drinkCup);
  } else if (itemType === 'popcorn') {
    const tub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.064, 0.046, 0.14, 12),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.55 }),
    );
    tub.position.set(0, 0.025, 0.01);
    group.add(tub);

    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.066, 0.05, 0.052, 12),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 }),
    );
    stripe.position.set(0, 0.03, 0.01);
    group.add(stripe);

    const popMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.78 });
    [
      [0, 0.105, 0.01],
      [-0.024, 0.1, -0.004],
      [0.024, 0.1, 0.022],
      [0.01, 0.118, 0.0],
    ].forEach(([px, py, pz]) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.027, 8, 8), popMat);
      puff.position.set(px, py, pz);
      group.add(puff);
    });
  } else if (itemType === 'laser_gun') {
    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 0.092, 0.046),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.4 }),
    );
    grip.position.set(0, 0.0, 0.0);
    grip.rotation.x = 0.22;
    group.add(grip);

    const barrel = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.052, 0.21),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.65 }),
    );
    barrel.position.set(0, 0.056, 0.062);
    group.add(barrel);

    const neonStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.018, 0.15),
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      }),
    );
    neonStrip.position.set(0, 0.08, 0.072);
    group.add(neonStrip);
  } else {
    // gift_box
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.135, 0.125, 0.135),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.5 }),
    );
    box.position.set(0, 0.045, 0.02);
    group.add(box);

    const ribbonMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.25 });
    const bandA = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.132, 0.026), ribbonMat);
    bandA.position.set(0, 0.045, 0.02);
    const bandB = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.132, 0.142), ribbonMat);
    bandB.position.set(0, 0.045, 0.02);
    const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.008, 6, 12), ribbonMat);
    bowL.position.set(-0.02, 0.122, 0.02);
    bowL.rotation.y = 0.5;
    const bowR = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.008, 6, 12), ribbonMat);
    bowR.position.set(0.02, 0.122, 0.02);
    bowR.rotation.y = -0.5;
    group.add(bandA, bandB, bowL, bowR);
  }

  return group;
}
