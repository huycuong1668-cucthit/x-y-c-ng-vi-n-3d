import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BUILDING_CATALOG, BUILDING_MAP, STAFF_ROLE_INFO } from '../data/catalog';
import { PlacedBuilding, StaffRole } from '../types/game';
import { buildProceduralBuilding } from './models';
import { getProceduralTextures } from './textures';

const buildingThumbCache = new Map<string, string>();
const staffThumbCache = new Map<StaffRole, string>();
const listeners = new Set<() => void>();

let queueStarted = false;

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

function detectSoftwareGlFast(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildPathwayPreviewGroup(): { group: THREE.Group; dispose: () => void } {
  const tex = getProceduralTextures();
  const group = new THREE.Group();
  const curbGeo = new THREE.BoxGeometry(4.0, 0.14, 4.0);
  const curbMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.9 });
  const slabGeo = new THREE.BoxGeometry(3.65, 0.12, 3.65);
  const slabMat = new THREE.MeshStandardMaterial({
    map: tex.stonePathMap,
    color: '#cbd5e1',
    roughness: 0.85,
  });

  const curb1 = new THREE.Mesh(curbGeo, curbMat);
  curb1.position.set(0, 0.07, 0);
  const slab1 = new THREE.Mesh(slabGeo, slabMat);
  slab1.position.set(0, 0.13, 0);

  const curb2 = new THREE.Mesh(curbGeo, curbMat);
  curb2.position.set(4.0, 0.07, 0);
  const slab2 = new THREE.Mesh(slabGeo, slabMat);
  slab2.position.set(4.0, 0.13, 0);

  const lampPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.11, 2.4, 8),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.6 }),
  );
  lampPost.position.set(-1.5, 1.2, -1.5);
  const lampHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 10),
    new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fde047', emissiveIntensity: 0.7 }),
  );
  lampHead.position.set(-1.5, 2.5, -1.5);

  group.add(curb1, slab1, curb2, slab2, lampPost, lampHead);

  return {
    group,
    dispose: () => {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });
    },
  };
}

function buildStaffPortraitGroup(role: StaffRole): { group: THREE.Group; dispose: () => void } {
  const info = STAFF_ROLE_INFO[role];
  const tex = getProceduralTextures();
  const group = new THREE.Group();

  const torsoMat = new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.72, metalness: 0.05 });
  const accentMat = new THREE.MeshStandardMaterial({ color: info.accentColor, roughness: 0.55, metalness: 0.15 });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: role === 'lifeguard' ? '#dc2626' : role === 'manager' ? '#312e81' : '#1e293b',
    roughness: 0.85,
  });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#f1c27d', roughness: 0.8 });
  const faceMat = new THREE.MeshStandardMaterial({ map: tex.npcFaceMap, color: '#f1c27d', roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: '#1c1917', roughness: 0.9 });

  // Torso & Collar/Badge
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.20, 0.34, 6, 12), torsoMat);
  torso.scale.set(1.15, 1.0, 0.76);
  torso.position.y = 0.92;
  group.add(torso);

  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.04), accentMat);
  badge.position.set(-0.09, 1.02, 0.16);
  group.add(badge);

  // Hips & Legs
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.22), pantsMat);
  hips.position.y = 0.62;
  group.add(hips);

  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.48, 8), pantsMat);
  legL.position.set(-0.1, 0.34, 0);
  const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.48, 8), pantsMat);
  legR.position.set(0.1, 0.34, 0);
  group.add(legL, legR);

  // Head & Face & Hair
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 14), faceMat);
  head.rotation.y = -Math.PI / 2;
  head.position.y = 1.38;
  group.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.20, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat,
  );
  hair.rotation.x = -0.35;
  hair.position.y = 1.40;
  group.add(hair);

  // Arms
  const armL = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.42, 8), torsoMat);
  armL.position.set(-0.27, 0.92, 0);
  armL.rotation.z = 0.12;
  const armR = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.42, 8), torsoMat);
  armR.position.set(0.27, 0.96, 0.08);
  armR.rotation.x = -0.55;
  armR.rotation.z = -0.1;
  const handR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), skinMat);
  handR.position.set(0.29, 0.82, 0.23);
  group.add(armL, armR, handR);

  // Role-specific Uniform Headgear & Accessory Tool
  if (role === 'technician') {
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.215, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      accentMat,
    );
    helmet.position.y = 1.44;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.14), accentMat);
    visor.position.set(0, 1.46, 0.18);
    // Wrench
    const wrench = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.05), new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.8, roughness: 0.25 }));
    wrench.position.set(0.32, 0.96, 0.34);
    wrench.rotation.x = 0.4;
    group.add(helmet, visor, wrench);
  } else if (role === 'janitor') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.12, 12), torsoMat);
    cap.position.y = 1.54;
    const capVisor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.16), accentMat);
    capVisor.position.set(0, 1.50, 0.16);
    // Broom
    const broomStick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.05, 8), new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.8 }));
    broomStick.position.set(0.33, 0.72, 0.26);
    broomStick.rotation.x = 0.2;
    const broomHead = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.10, 0.09), accentMat);
    broomHead.position.set(0.33, 0.20, 0.16);
    group.add(cap, capVisor, broomStick, broomHead);
  } else if (role === 'restaurant_staff') {
    const toqueBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.16, 12), torsoMat);
    toqueBase.position.y = 1.57;
    const toquePuff = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), torsoMat);
    toquePuff.position.y = 1.70;
    // Serving tray
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 14), accentMat);
    tray.position.set(0.26, 0.90, 0.28);
    group.add(toqueBase, toquePuff, tray);
  } else if (role === 'lifeguard') {
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.31, 0.06, 14), accentMat);
    visor.position.y = 1.52;
    // Rescue buoy
    const buoy = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 6, 10), torsoMat);
    buoy.rotation.z = 0.45;
    buoy.position.set(0.34, 0.78, 0.24);
    group.add(visor, buoy);
  } else if (role === 'police') {
    const kepi = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.12, 12), new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.55 }));
    kepi.position.y = 1.55;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.15), new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 }));
    visor.position.set(0, 1.50, 0.16);
    const badgeGold = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.78, roughness: 0.2 }));
    badgeGold.position.set(0, 1.56, 0.20);
    // Patrol sidearm pistol in right hand
    const gunMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.75, roughness: 0.28 });
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.075), gunMat);
    grip.position.set(0.30, 0.84, 0.28);
    grip.rotation.x = 0.2;
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.075, 0.26), gunMat);
    slide.position.set(0.30, 0.92, 0.36);
    group.add(kepi, visor, badgeGold, grip, slide);
  } else if (role === 'clown') {
    // Ruffled circus collar, red clown nose, colorful hair tufts, cone hat & pom-pom
    const ruff = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.27, 0.06, 14), accentMat);
    ruff.position.y = 1.18;
    const redNose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.3 }));
    redNose.position.set(0, 1.37, 0.20);
    const puffL = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshStandardMaterial({ color: '#06b6d4', roughness: 0.85 }));
    puffL.position.set(-0.20, 1.42, -0.02);
    const puffR = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), accentMat);
    puffR.position.set(0.20, 1.42, -0.02);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 12), new THREE.MeshStandardMaterial({ color: '#3b82f6', roughness: 0.55 }));
    hat.position.set(0.03, 1.66, 0);
    hat.rotation.z = -0.14;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.6 }));
    pom.position.set(0.07, 1.82, 0);
    // Mini unicycle wheel beside pedestal
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.04, 8, 16), new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.9 }));
    tire.rotation.y = Math.PI / 2;
    tire.position.set(-0.34, 0.24, 0.08);
    // 5 colorful balloons on strings
    const bColors = ['#ef4444', '#facc15', '#38bdf8', '#ec4899', '#22c55e'];
    bColors.forEach((hex, bi) => {
      const ang = (bi / bColors.length) * Math.PI * 2;
      const bx = 0.34 + Math.cos(ang) * 0.13;
      const by = 1.42 + (bi % 2) * 0.12;
      const bz = 0.26 + Math.sin(ang) * 0.11;
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, by - 0.86, 4), new THREE.MeshStandardMaterial({ color: '#f8fafc' }));
      string.position.set((bx + 0.30) * 0.5, (by + 0.86) * 0.5, (bz + 0.24) * 0.5);
      const balloon = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.25, metalness: 0.08 }));
      balloon.scale.set(0.95, 1.18, 0.95);
      balloon.position.set(bx, by, bz);
      group.add(string, balloon);
    });
    group.add(ruff, redNose, puffL, puffR, hat, pom, tire);
  } else if (role === 'vendor') {
    // Straw boater hat, striped apron, mini ice-cream cone & floating balloons beside cart wheel
    const strawMat = new THREE.MeshStandardMaterial({ color: '#fde68a', roughness: 0.78 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.28, 0.03, 14), strawMat);
    brim.position.y = 1.50;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.10, 14), strawMat);
    crown.position.y = 1.56;
    const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.035, 14), new THREE.MeshStandardMaterial({ color: '#ec4899', roughness: 0.5 }));
    ribbon.position.y = 1.53;
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.34, 0.05), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }));
    apron.position.set(0, 0.88, 0.14);
    // Waffle ice cream cone in right hand
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 10), new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.75 }));
    cone.rotation.x = Math.PI;
    cone.position.set(0.30, 0.84, 0.25);
    const scoop = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), new THREE.MeshStandardMaterial({ color: '#f472b6', roughness: 0.35 }));
    scoop.position.set(0.30, 0.94, 0.25);
    // Mini pushcart wheel + twin balloons on left
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.03, 8, 14), new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.8 }));
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(-0.34, 0.22, 0.12);
    const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.25 }));
    b1.scale.set(0.95, 1.15, 0.95);
    b1.position.set(-0.32, 1.48, 0.18);
    const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.10, 10, 10), new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.25 }));
    b2.scale.set(0.95, 1.15, 0.95);
    b2.position.set(-0.22, 1.58, 0.14);
    group.add(brim, crown, ribbon, apron, cone, scoop, wheel, b1, b2);
  } else if (role === 'circus_clown') {
    const ruff = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.06, 14), accentMat);
    ruff.position.y = 1.18;
    const redNose = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 10), new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.28 }));
    redNose.position.set(0, 1.37, 0.20);
    const jesterHat = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 12), new THREE.MeshStandardMaterial({ color: '#ec4899', roughness: 0.45 }));
    jesterHat.position.set(-0.04, 1.66, 0);
    jesterHat.rotation.z = 0.16;
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.5 }));
    pom.position.set(-0.09, 1.83, 0);
    // 3 juggling balls orbiting mid-air
    const jColors = ['#ef4444', '#facc15', '#38bdf8'];
    [
      [-0.24, 1.44, 0.24],
      [0.0, 1.88, 0.20],
      [0.26, 1.38, 0.24],
    ].forEach(([jx, jy, jz], ji) => {
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.075, 10, 10),
        new THREE.MeshStandardMaterial({ color: jColors[ji], roughness: 0.25, metalness: 0.1 }),
      );
      ball.position.set(jx, jy, jz);
      group.add(ball);
    });
    // Gift balloon cluster on right
    ['#22c55e', '#f43f5e', '#a855f7'].forEach((hex, bi) => {
      const bx = 0.36 + (bi - 1) * 0.08;
      const by = 1.52 + (bi % 2) * 0.12;
      const balloon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.25 }));
      balloon.scale.set(0.95, 1.18, 0.95);
      balloon.position.set(bx, by, 0.18);
      group.add(balloon);
    });
    group.add(ruff, redNose, jesterHat, pom);
  } else if (role === 'promoter') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.12, 12), torsoMat);
    cap.position.y = 1.54;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.14), accentMat);
    visor.position.set(0, 1.49, 0.16);
    const megaphoneCone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.24, 12), accentMat);
    megaphoneCone.rotation.x = Math.PI / 2;
    megaphoneCone.position.set(0.30, 1.06, 0.30);
    const flyerStack = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.05), new THREE.MeshStandardMaterial({ color: '#fef08a', roughness: 0.5 }));
    flyerStack.position.set(-0.28, 0.92, 0.24);
    flyerStack.rotation.z = 0.22;
    group.add(cap, visor, megaphoneCone, flyerStack);
  } else if (role === 'security') {
    const kepi = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.12, 12), torsoMat);
    kepi.position.y = 1.55;
    const badgeGold = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.7, roughness: 0.25 }));
    badgeGold.position.set(0, 1.55, 0.20);
    // Baton / radio
    const radio = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.20, 0.05), accentMat);
    radio.position.set(0.30, 0.90, 0.26);
    group.add(kepi, badgeGold, radio);
  } else if (role === 'ticket_seller') {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.12, 12), torsoMat);
    cap.position.y = 1.54;
    const ticketPad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.04), accentMat);
    ticketPad.position.set(0.28, 0.88, 0.26);
    ticketPad.rotation.x = -0.35;
    group.add(cap, ticketPad);
  } else {
    // Manager: tie + tablet
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.04), new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.4 }));
    tie.position.set(0, 0.96, 0.16);
    const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.03), new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.35 }));
    tablet.position.set(0.26, 0.88, 0.28);
    tablet.rotation.x = -0.4;
    group.add(tie, tablet);
  }

  // Ground pedestal disk
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.62, 0.08, 18),
    new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.7 }),
  );
  base.position.y = 0.04;
  group.add(base);

  return {
    group,
    dispose: () => {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });
    },
  };
}

function frameAndRender(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  targetGroup: THREE.Group,
  isPortrait = false,
): string {
  scene.add(targetGroup);
  targetGroup.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(targetGroup);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 1);
  const fovRad = (camera.fov * Math.PI) / 180;
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * (isPortrait ? 1.25 : 1.38);

  if (isPortrait) {
    camera.position.set(center.x + dist * 0.32, center.y + size.y * 0.15, center.z + dist * 0.92);
    camera.lookAt(center.x, center.y + size.y * 0.05, center.z);
  } else {
    camera.position.set(center.x + dist * 0.78, center.y + dist * 0.56, center.z + dist * 0.78);
    camera.lookAt(center);
  }

  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');
  scene.remove(targetGroup);
  return dataUrl;
}

export function ensureThumbnailsStarted() {
  if (queueStarted || typeof document === 'undefined') return;
  queueStarted = true;

  const isSoftwareGl = detectSoftwareGlFast();
  const width = 208;
  const height = 156;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
  } catch {
    return;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#e0f2fe', '#334155', 0.95);
  const key = new THREE.DirectionalLight('#fff4e0', 1.9);
  key.position.set(22, 32, 20);
  const rim = new THREE.DirectionalLight('#93c5fd', 0.75);
  rim.position.set(-18, 12, -16);
  scene.add(hemi, key, rim);

  const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 400);

  type Task = { kind: 'building'; id: string } | { kind: 'staff'; role: StaffRole };
  const tasks: Task[] = [
    ...BUILDING_CATALOG.map((b) => ({ kind: 'building' as const, id: b.id })),
    ...(Object.keys(STAFF_ROLE_INFO) as StaffRole[]).map((role) => ({ kind: 'staff' as const, role })),
  ];

  let idx = 0;
  const batchSize = isSoftwareGl ? 2 : 4;
  const delayMs = isSoftwareGl ? 55 : 16;

  const processBatch = () => {
    let processed = 0;
    while (idx < tasks.length && processed < batchSize) {
      const task = tasks[idx++];
      processed++;
      try {
        if (task.kind === 'building') {
          if (task.id === 'pathway') {
            const p = buildPathwayPreviewGroup();
            buildingThumbCache.set(task.id, frameAndRender(renderer, scene, camera, p.group, false));
            p.dispose();
          } else {
            const def = BUILDING_MAP.get(task.id);
            if (def) {
              const dummy: PlacedBuilding = {
                uid: `thumb_${def.id}`,
                defId: def.id,
                x: 0,
                z: 0,
                rotation: 0,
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
                isOpen: true,
              };
              const handle = buildProceduralBuilding(dummy, true);
              // Give animated rides an appealing mid-action pose for the thumbnail
              handle.animate(1.4, 0.05, false, false);
              buildingThumbCache.set(task.id, frameAndRender(renderer, scene, camera, handle.group, false));
              handle.dispose();
            }
          }
        } else {
          const portrait = buildStaffPortraitGroup(task.role);
          staffThumbCache.set(task.role, frameAndRender(renderer, scene, camera, portrait.group, true));
          portrait.dispose();
        }
      } catch {
        // Ignore individual render error gracefully
      }
    }

    notifyListeners();

    if (idx < tasks.length) {
      window.setTimeout(processBatch, delayMs);
    } else {
      envTex.dispose();
      renderer.dispose();
    }
  };

  // Start shortly after main scene mounts so initial frame draws immediately
  window.setTimeout(processBatch, 180);
}

export function useBuildingThumbnail(defId: string | null | undefined): string | null {
  const [, setTick] = useState(0);

  useEffect(() => {
    ensureThumbnailsStarted();
    const onUpdate = () => setTick((t) => t + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  if (!defId) return null;
  return buildingThumbCache.get(defId) ?? null;
}

export function useStaffThumbnail(role: StaffRole | null | undefined): string | null {
  const [, setTick] = useState(0);

  useEffect(() => {
    ensureThumbnailsStarted();
    const onUpdate = () => setTick((t) => t + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  if (!role) return null;
  return staffThumbCache.get(role) ?? null;
}
