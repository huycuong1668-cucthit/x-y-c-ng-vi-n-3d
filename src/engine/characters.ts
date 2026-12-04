import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AgeGroup, CharacterAnimAction, StaffRole } from '../types/game';
import { STAFF_ROLE_INFO } from '../data/catalog';
import { getProceduralTextures } from './textures';

export interface CharacterVariantPreset {
  id: number;
  ageGroup: AgeGroup;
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
}

export const CHARACTER_PRESETS: CharacterVariantPreset[] = [
  // 0-2: Children
  { id: 0, ageGroup: 'child', heightScale: 0.66, shoulderWidth: 0.86, hipWidth: 0.86, headScale: 0.82, hairStyle: 'short', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  { id: 1, ageGroup: 'child', heightScale: 0.68, shoulderWidth: 0.85, hipWidth: 0.90, headScale: 0.82, hairStyle: 'ponytail', bottomStyle: 'skirt', hasJacket: false, hasBackpack: false, hasGlasses: false, hasSunhat: true },
  { id: 2, ageGroup: 'child', heightScale: 0.70, shoulderWidth: 0.88, hipWidth: 0.88, headScale: 0.83, hairStyle: 'curly', bottomStyle: 'shorts', hasJacket: true, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  // 3-6: Teens
  { id: 3, ageGroup: 'teen', heightScale: 0.90, shoulderWidth: 0.94, hipWidth: 0.92, headScale: 0.95, hairStyle: 'short', bottomStyle: 'pants', hasJacket: true, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  { id: 4, ageGroup: 'teen', heightScale: 0.88, shoulderWidth: 0.90, hipWidth: 0.96, headScale: 0.94, hairStyle: 'ponytail', bottomStyle: 'skirt', hasJacket: false, hasBackpack: true, hasGlasses: true, hasSunhat: false },
  { id: 5, ageGroup: 'teen', heightScale: 0.92, shoulderWidth: 0.96, hipWidth: 0.92, headScale: 0.95, hairStyle: 'curly', bottomStyle: 'shorts', hasJacket: false, hasBackpack: false, hasGlasses: true, hasSunhat: false },
  { id: 6, ageGroup: 'teen', heightScale: 0.89, shoulderWidth: 0.91, hipWidth: 0.95, headScale: 0.94, hairStyle: 'bob', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  // 7-12: Adults
  { id: 7, ageGroup: 'adult', heightScale: 1.02, shoulderWidth: 1.05, hipWidth: 0.96, headScale: 1.0, hairStyle: 'short', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  { id: 8, ageGroup: 'adult', heightScale: 0.97, shoulderWidth: 0.94, hipWidth: 1.04, headScale: 0.98, hairStyle: 'bob', bottomStyle: 'skirt', hasJacket: false, hasBackpack: false, hasGlasses: true, hasSunhat: true },
  { id: 9, ageGroup: 'adult', heightScale: 1.04, shoulderWidth: 1.08, hipWidth: 0.98, headScale: 1.0, hairStyle: 'short', bottomStyle: 'shorts', hasJacket: false, hasBackpack: true, hasGlasses: true, hasSunhat: false },
  { id: 10, ageGroup: 'adult', heightScale: 0.98, shoulderWidth: 0.95, hipWidth: 1.03, headScale: 0.98, hairStyle: 'bun', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  { id: 11, ageGroup: 'adult', heightScale: 1.0, shoulderWidth: 1.0, hipWidth: 1.0, headScale: 1.0, hairStyle: 'ponytail', bottomStyle: 'pants', hasJacket: false, hasBackpack: true, hasGlasses: false, hasSunhat: false },
  { id: 12, ageGroup: 'adult', heightScale: 1.05, shoulderWidth: 1.06, hipWidth: 1.0, headScale: 1.01, hairStyle: 'curly', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: false, hasSunhat: false },
  // 13-15: Seniors
  { id: 13, ageGroup: 'senior', heightScale: 0.95, shoulderWidth: 0.96, hipWidth: 1.0, headScale: 0.99, hairStyle: 'bald_sides', bottomStyle: 'pants', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: true },
  { id: 14, ageGroup: 'senior', heightScale: 0.93, shoulderWidth: 0.92, hipWidth: 1.02, headScale: 0.98, hairStyle: 'bun', bottomStyle: 'skirt', hasJacket: true, hasBackpack: false, hasGlasses: true, hasSunhat: false },
  { id: 15, ageGroup: 'senior', heightScale: 0.96, shoulderWidth: 0.98, hipWidth: 1.0, headScale: 0.99, hairStyle: 'short', bottomStyle: 'pants', hasJacket: false, hasBackpack: false, hasGlasses: true, hasSunhat: true },
];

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

const BONE_INDEX: Record<BoneName, number> = {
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

function createCharacterSkeleton(preset: CharacterVariantPreset): {
  rootBone: THREE.Bone;
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
} {
  const sw = preset.shoulderWidth;
  const hw = preset.hipWidth;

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
}

function buildSculptedBodyGeometry(
  preset: CharacterVariantPreset,
  colors: CharacterColors,
  role?: StaffRole,
): THREE.BufferGeometry {
  const sw = preset.shoulderWidth;
  const hw = preset.hipWidth;
  const hs = preset.headScale;
  const parts: THREE.BufferGeometry[] = [];

  const jacketColor = colors.jacket ?? new THREE.Color(colors.shirt).multiplyScalar(0.68).getHex();
  const shoeColor = colors.shoes ?? 0x1e293b;

  // 1. Sculpted Lathe Torso + Pelvis (blended between root & spine)
  const pelvisGeo = new THREE.CylinderGeometry(0.145 * hw, 0.155 * hw, 0.18, 12);
  pelvisGeo.scale(1.15, 1.0, 0.78);
  pelvisGeo.translate(0, 0.88, 0);
  parts.push(tagSkinAndColor(pelvisGeo, preset.bottomStyle === 'skirt' ? colors.pants : colors.pants, 'root', 'spine', 0.2));

  if (preset.bottomStyle === 'skirt') {
    const skirt = new THREE.CylinderGeometry(0.155 * hw, 0.25 * hw, 0.26, 14);
    skirt.scale(1.12, 1.0, 0.88);
    skirt.translate(0, 0.74, 0);
    parts.push(tagSkinAndColor(skirt, colors.pants, 'root'));
  }

  // Sculpted tapered waist -> ribcage -> shoulders via LatheGeometry
  const torsoProfile = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.135 * hw, 0.02),
    new THREE.Vector2(0.132 * sw, 0.15),
    new THREE.Vector2(0.165 * sw, 0.34),
    new THREE.Vector2(0.145 * sw, 0.44),
    new THREE.Vector2(0.065, 0.47),
    new THREE.Vector2(0.01, 0.48),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 14);
  torsoGeo.scale(1.15, 1.0, 0.72);
  torsoGeo.translate(0, 0.96, 0);
  parts.push(tagSkinAndColor(torsoGeo, colors.shirt, 'root', 'spine', 0.85, { minY: 0.94, maxY: 1.15 }));

  // Optional tailored open jacket lapels / vest + collar
  if (preset.hasJacket && !role) {
    const vestL = new THREE.BoxGeometry(0.085 * sw, 0.36, 0.21);
    vestL.translate(-0.11 * sw, 1.19, 0.01);
    parts.push(tagSkinAndColor(vestL, jacketColor, 'spine'));
    const vestR = new THREE.BoxGeometry(0.085 * sw, 0.36, 0.21);
    vestR.translate(0.11 * sw, 1.19, 0.01);
    parts.push(tagSkinAndColor(vestR, jacketColor, 'spine'));
    const vestBack = new THREE.BoxGeometry(0.32 * sw, 0.36, 0.06);
    vestBack.translate(0, 1.19, -0.09);
    parts.push(tagSkinAndColor(vestBack, jacketColor, 'spine'));
  }

  // Neck + Collar
  const neck = new THREE.CylinderGeometry(0.052, 0.064, 0.11, 10);
  neck.translate(0, 1.46, 0);
  parts.push(tagSkinAndColor(neck, colors.skin, 'spine', 'head', 0.65));

  // Optional Backpack
  if (preset.hasBackpack && !role) {
    const pack = new THREE.BoxGeometry(0.22 * sw, 0.28, 0.12);
    pack.translate(0, 1.21, -0.15);
    parts.push(tagSkinAndColor(pack, 0x334155, 'spine'));
    const packPocket = new THREE.BoxGeometry(0.16 * sw, 0.14, 0.04);
    packPocket.translate(0, 1.15, -0.22);
    parts.push(tagSkinAndColor(packPocket, 0x475569, 'spine'));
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

  const nose = new THREE.SphereGeometry(role === 'clown' ? 0.044 * hs : 0.028 * hs, 8, 8);
  nose.scale(role === 'clown' ? 1.0 : 0.85, role === 'clown' ? 1.0 : 0.9, role === 'clown' ? 1.1 : 1.25);
  nose.translate(0, headY - 0.015, 0.165 * hs);
  parts.push(tagSkinAndColor(nose, role === 'clown' ? 0xef4444 : colors.skin, 'head'));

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
    } else if (role === 'clown') {
      const ruff = new THREE.CylinderGeometry(0.18, 0.23, 0.055, 14);
      ruff.translate(0, 1.43, 0);
      const puffL = new THREE.SphereGeometry(0.11, 10, 8);
      puffL.translate(-0.18, headY + 0.03, -0.02);
      const puffR = new THREE.SphereGeometry(0.11, 10, 8);
      puffR.translate(0.18, headY + 0.03, -0.02);
      const coneHat = new THREE.ConeGeometry(0.125, 0.28, 12);
      coneHat.rotateZ(-0.14);
      coneHat.translate(0.03, headY + 0.25, 0);
      const pom = new THREE.SphereGeometry(0.045, 8, 8);
      pom.translate(0.07, headY + 0.39, 0);
      parts.push(
        tagSkinAndColor(ruff, 0xfef08a, 'spine'),
        tagSkinAndColor(puffL, 0x06b6d4, 'head'),
        tagSkinAndColor(puffR, 0xfacc15, 'head'),
        tagSkinAndColor(coneHat, 0x3b82f6, 'head'),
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
    } else if (role !== 'manager') {
      const cap = new THREE.CylinderGeometry(0.16, 0.175, 0.10, 12);
      cap.translate(0, headY + 0.13, 0);
      const visor = new THREE.BoxGeometry(0.19, 0.025, 0.14);
      visor.translate(0, headY + 0.09, 0.14);
      const capCol = role === 'security' ? 0x1e3a8a : roleColor;
      parts.push(tagSkinAndColor(cap, capCol, 'head'), tagSkinAndColor(visor, roleAccent, 'head'));
    }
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

  // 3. Arms + Forearms + Hands (Left & Right)
  const armBaseY = 1.38;
  [-1, 1].forEach((side) => {
    const xOff = side * 0.21 * sw;
    const uBone: BoneName = side < 0 ? 'armL' : 'armR';
    const fBone: BoneName = side < 0 ? 'forearmL' : 'forearmR';
    const sleeveCol = preset.hasJacket && !role ? jacketColor : colors.shirt;

    const shoulderCap = new THREE.SphereGeometry(0.058, 10, 8);
    shoulderCap.translate(xOff, armBaseY, 0);
    parts.push(tagSkinAndColor(shoulderCap, sleeveCol, uBone, 'spine', 0.2));

    const upperArm = new THREE.CylinderGeometry(0.054, 0.046, 0.25, 10);
    upperArm.translate(xOff, armBaseY - 0.125, 0);
    parts.push(tagSkinAndColor(upperArm, sleeveCol, uBone, fBone, 0.15, { minY: armBaseY - 0.25, maxY: armBaseY }));

    const forearm = new THREE.CylinderGeometry(0.043, 0.035, 0.24, 10);
    forearm.translate(xOff, armBaseY - 0.37, 0);
    parts.push(tagSkinAndColor(forearm, colors.skin, fBone));

    const hand = new THREE.SphereGeometry(0.044, 8, 8);
    hand.scale(0.85, 1.25, 0.72);
    hand.translate(xOff, armBaseY - 0.50, 0.01);
    parts.push(tagSkinAndColor(hand, colors.skin, fBone));
  });

  // 4. Thighs + Calves + Sculpted Shoes (Left & Right)
  const hipBaseY = 0.84;
  [-1, 1].forEach((side) => {
    const xOff = side * 0.095 * hw;
    const tBone: BoneName = side < 0 ? 'thighL' : 'thighR';
    const cBone: BoneName = side < 0 ? 'calfL' : 'calfR';
    const calfCol = preset.bottomStyle === 'shorts' && !role ? colors.skin : colors.pants;

    const thigh = new THREE.CylinderGeometry(0.072, 0.058, 0.41, 10);
    thigh.translate(xOff, hipBaseY - 0.205, 0);
    parts.push(tagSkinAndColor(thigh, colors.pants, tBone, cBone, 0.1, { minY: hipBaseY - 0.41, maxY: hipBaseY }));

    const calf = new THREE.CylinderGeometry(0.056, 0.042, 0.37, 10);
    calf.translate(xOff, hipBaseY - 0.595, 0);
    parts.push(tagSkinAndColor(calf, calfCol, cBone));

    // Sculpted Sneaker (sole + rounded toe box + heel)
    const sole = new THREE.BoxGeometry(0.098, 0.032, 0.185);
    sole.translate(xOff, 0.016, 0.036);
    const shoeUpper = new THREE.BoxGeometry(0.094, 0.056, 0.17);
    shoeUpper.translate(xOff, 0.054, 0.032);
    const toeCap = new THREE.SphereGeometry(0.048, 8, 6);
    toeCap.scale(0.95, 0.62, 1.15);
    toeCap.translate(xOff, 0.048, 0.108);
    parts.push(
      tagSkinAndColor(sole, 0xf8fafc, cBone),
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

  cachedClips = {
    walk,
    run,
    idle,
    talk,
    laugh,
    sit,
    eat,
    take_photo,
    queue,
    ride,
    celebrate,
    disappointed,
  };
  return cachedClips;
}

export interface SkinnedCharacterHandle {
  group: THREE.Group;
  skinnedMesh: THREE.SkinnedMesh;
  headMesh: THREE.Mesh;
  mixer: THREE.AnimationMixer;
  actions: Record<CharacterAnimAction, THREE.AnimationAction>;
  currentAction: CharacterAnimAction;
  setAction: (action: CharacterAnimAction, speedMultiplier?: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

let sharedSkinClothMat: THREE.MeshStandardMaterial | null = null;
let sharedFaceMatCache = new Map<number, THREE.MeshStandardMaterial>();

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

function getFaceMatForSkin(skinHex: number): THREE.MeshStandardMaterial {
  const existing = sharedFaceMatCache.get(skinHex);
  if (existing) return existing;
  const tex = getProceduralTextures();
  const mat = new THREE.MeshStandardMaterial({
    map: tex.npcFaceMap,
    color: skinHex,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 0.35,
  });
  sharedFaceMatCache.set(skinHex, mat);
  return mat;
}

export function createSkinnedCharacter(
  presetIndex: number,
  colors: CharacterColors,
  castShadow = true,
  staffRole?: StaffRole,
): SkinnedCharacterHandle {
  const preset = CHARACTER_PRESETS[Math.abs(presetIndex) % CHARACTER_PRESETS.length];
  const { rootBone, skeleton } = createCharacterSkeleton(preset);
  const bodyGeo = buildSculptedBodyGeometry(preset, colors, staffRole);

  const skinnedMesh = new THREE.SkinnedMesh(bodyGeo, getSkinClothMat());
  skinnedMesh.add(rootBone);
  skinnedMesh.bind(skeleton);
  skinnedMesh.castShadow = castShadow;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.frustumCulled = false;

  // Textured facial head sphere attached directly to the `head` bone so facial expressions track head animation cleanly!
  const hs = preset.headScale;
  const headGeo = new THREE.SphereGeometry(0.162 * hs, 16, 14);
  headGeo.rotateY(-Math.PI / 2);
  const headMesh = new THREE.Mesh(headGeo, getFaceMatForSkin(colors.skin));
  headMesh.position.set(0, 0.16 * hs, 0);
  headMesh.castShadow = castShadow;
  skeleton.bones[BONE_INDEX.head].add(headMesh);

  const group = new THREE.Group();
  group.add(skinnedMesh);
  group.scale.setScalar(preset.heightScale);

  const mixer = new THREE.AnimationMixer(skinnedMesh);
  const clips = getCharacterAnimationClips();
  const actions = {} as Record<CharacterAnimAction, THREE.AnimationAction>;
  (Object.keys(clips) as CharacterAnimAction[]).forEach((key) => {
    const act = mixer.clipAction(clips[key]);
    actions[key] = act;
  });

  let currentAction: CharacterAnimAction = 'idle';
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
    update,
    dispose,
  };
}
