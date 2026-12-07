import * as THREE from 'three';
import { MaterialFinish, PlacedBuilding } from '../types/game';
import { BUILDING_MAP } from '../data/catalog';
import { getProceduralTextures } from './textures';
import {
  applyWindSwayShader,
  createBeveledArchGeometry,
  createBeveledGableGeometry,
  createRealisticWaterMaterial,
  ensureUv2,
} from './assetPipeline';

export type RideSeatPose = 'ride' | 'sit' | 'stand' | 'swim' | 'celebrate';

export interface AnimatedBuildingHandle {
  group: THREE.Group;
  hitBox: THREE.Mesh;
  animate: (time: number, dt: number, isNight: boolean, isBroken: boolean, isAfterHours?: boolean) => void;
  getRideCameraTransform?: (outPos: THREE.Vector3, outLook: THREE.Vector3) => boolean;
  rideSeatCount: number;
  getRideSeatWorldTransform?: (seatIndex: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion) => RideSeatPose | null;
  nightMaterials: THREE.MeshStandardMaterial[];
  pointLights: THREE.PointLight[];
  primaryMeshes: THREE.Mesh[];
  accentMeshes: THREE.Mesh[];
  level: number;
  materialFinish: MaterialFinish;
  dispose: () => void;
}

export function getFinishProps(finish: MaterialFinish): { roughness: number; metalness: number; clearcoat: number } {
  switch (finish) {
    case 'metallic':
      return { roughness: 0.36, metalness: 0.78, clearcoat: 0.1 };
    case 'glossy':
      return { roughness: 0.26, metalness: 0.08, clearcoat: 0.55 };
    case 'matte':
      return { roughness: 0.94, metalness: 0.0, clearcoat: 0.0 };
    default:
      return { roughness: 0.78, metalness: 0.04, clearcoat: 0.0 };
  }
}

function createMat(
  color: string | number,
  opts: Partial<THREE.MeshPhysicalMaterialParameters> = {},
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.82,
    metalness: 0.03,
    ...opts,
  });
}

let cachedWaterMistMap: THREE.CanvasTexture | null = null;
function getWaterMistTexture(): THREE.CanvasTexture {
  if (cachedWaterMistMap) return cachedWaterMistMap;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(240, 249, 255, 0.92)');
  grad.addColorStop(0.45, 'rgba(186, 230, 253, 0.45)');
  grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  cachedWaterMistMap = new THREE.CanvasTexture(canvas);
  return cachedWaterMistMap;
}

function createSubdividedPolarWaterDisc(radius: number, radialSegs = 22, angularSegs = 48): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= radialSegs; r++) {
    const t = r / radialSegs;
    const rad = t * radius;
    for (let a = 0; a <= angularSegs; a++) {
      const ang = (a / angularSegs) * Math.PI * 2;
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      positions.push(x, 0.11, z);
      normals.push(0, 1, 0);
      uvs.push(0.5 + (x / (radius * 2)), 0.5 + (z / (radius * 2)));
    }
  }

  const stride = angularSegs + 1;
  for (let r = 0; r < radialSegs; r++) {
    for (let a = 0; a < angularSegs; a++) {
      const i0 = r * stride + a;
      const i1 = i0 + 1;
      const i2 = (r + 1) * stride + a;
      const i3 = i2 + 1;
      indices.push(i0, i1, i2);
      indices.push(i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createWaterSurface(width: number, depth: number, radius?: number): THREE.Mesh {
  const geo = radius
    ? createSubdividedPolarWaterDisc(radius, 22, 48)
    : (() => {
        const g = new THREE.PlaneGeometry(width, depth, 32, 32);
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0.11, 0);
        return g;
      })();
  ensureUv2(geo);

  const mat = createRealisticWaterMaterial('#0369a1');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.isWater = true;

  // Deep underwater basin bed so transparent water shows authentic depth
  const bedGeo = radius
    ? new THREE.CylinderGeometry(radius * 0.99, radius * 0.99, 0.08, 32)
    : new THREE.BoxGeometry(width, 0.08, depth);
  const bedMat = new THREE.MeshStandardMaterial({
    color: '#082f49',
    roughness: 0.9,
    metalness: 0.05,
  });
  const bed = new THREE.Mesh(bedGeo, bedMat);
  bed.position.y = -0.05;
  bed.receiveShadow = true;
  mesh.add(bed);

  return mesh;
}

function addBasePlinth(
  group: THREE.Group,
  w: number,
  d: number,
  color = '#475569',
  height = 0.28,
) {
  const tex = getProceduralTextures();
  const baseGeo = ensureUv2(new THREE.BoxGeometry(w, height * 0.65, d));
  const topGeo = ensureUv2(new THREE.BoxGeometry(w - 0.16, height * 0.42, d - 0.16));
  const mat = createMat(color, {
    map: tex.facadeStuccoMap,
    normalMap: tex.stoneNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tex.stoneRoughnessMap,
    roughness: 0.88,
    metalness: 0.02,
  });
  const baseMesh = new THREE.Mesh(baseGeo, mat);
  baseMesh.position.y = (height * 0.65) / 2;
  baseMesh.receiveShadow = true;
  baseMesh.castShadow = true;

  const topMesh = new THREE.Mesh(topGeo, mat);
  topMesh.position.y = height * 0.65 + (height * 0.42) / 2 - 0.02;
  topMesh.receiveShadow = true;
  topMesh.castShadow = true;

  group.add(baseMesh, topMesh);
  return topMesh;
}

function addSignBanner(
  group: THREE.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  color: string,
  nightMats: THREE.MeshStandardMaterial[],
) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.18,
    roughness: 0.52,
    metalness: 0.1,
  });
  nightMats.push(mat);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.22), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

function addSafetyRailing(
  group: THREE.Group,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  yBase: number,
  mat: THREE.Material,
  height = 0.72,
) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) return;
  const angle = Math.atan2(dx, dz);
  const posts = Math.max(2, Math.round(len / 1.4) + 1);
  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, height, 6), mat);
    post.position.set(x1 + dx * t, yBase + height / 2, z1 + dz * t);
    group.add(post);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len), mat);
  rail.position.set((x1 + x2) / 2, yBase + height - 0.05, (z1 + z2) / 2);
  rail.rotation.y = angle;
  group.add(rail);
  const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, len), mat);
  midRail.position.set((x1 + x2) / 2, yBase + height * 0.5, (z1 + z2) / 2);
  midRail.rotation.y = angle;
  group.add(midRail);
}

function addPottedShrub(group: THREE.Group, x: number, y: number, z: number, potMat: THREE.Material, leafMat: THREE.Material) {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.34, 8), potMat);
  pot.position.set(x, y + 0.17, z);
  pot.castShadow = true;
  const shrub = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), leafMat);
  shrub.position.set(x, y + 0.52, z);
  shrub.castShadow = true;
  group.add(pot, shrub);
}

interface ArticulatedActor {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

function createArticulatedActor(opts: {
  shirt: string;
  pants: string;
  skin?: string;
  hair?: string;
  hat?: 'tophat' | 'cap' | 'sunhat' | 'none';
  hatColor?: string;
  swimsuit?: boolean;
}): ArticulatedActor {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skinMat = createMat(opts.skin ?? '#f1c27d', { roughness: 0.74 });
  const shirtMat = createMat(opts.shirt, { roughness: 0.72 });
  const pantsMat = createMat(opts.pants, { roughness: 0.78 });
  const hairMat = createMat(opts.hair ?? '#1e293b', { roughness: 0.85 });
  const shoeMat = createMat(opts.swimsuit ? (opts.skin ?? '#f1c27d') : '#0f172a', { roughness: 0.78 });

  // Hips & Torso
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.17, 0.20), pantsMat);
  hips.position.y = 0.58;
  hips.castShadow = true;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.44, 10), shirtMat);
  torso.scale.set(1.08, 1.0, 0.74);
  torso.position.y = 0.88;
  torso.castShadow = true;
  bodyGroup.add(hips, torso);

  // Head pivot
  const head = new THREE.Group();
  head.position.set(0, 1.24, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.155, 12, 10), skinMat);
  skull.castShadow = true;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), skinMat);
  nose.position.set(0, -0.01, 0.155);
  const eyeMat = createMat('#0f172a', { roughness: 0.4 });
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), eyeMat);
  eyeL.position.set(-0.052, 0.025, 0.142);
  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 6), eyeMat);
  eyeR.position.set(0.052, 0.025, 0.142);
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.165, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat,
  );
  hairCap.rotation.x = -0.25;
  hairCap.position.y = 0.015;
  head.add(skull, nose, eyeL, eyeR, hairCap);

  if (opts.hat === 'tophat') {
    const hatM = createMat(opts.hatColor ?? '#111827', { roughness: 0.55 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.03, 12), hatM);
    brim.position.y = 0.13;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.22, 12), hatM);
    crown.position.y = 0.24;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.04, 12), createMat('#facc15', { roughness: 0.4 }));
    band.position.y = 0.16;
    head.add(brim, crown, band);
  } else if (opts.hat === 'sunhat') {
    const hatM = createMat(opts.hatColor ?? '#fef08a', { roughness: 0.72 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.035, 14), hatM);
    brim.position.y = 0.12;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.10, 12), hatM);
    crown.position.y = 0.17;
    head.add(brim, crown);
  } else if (opts.hat === 'cap') {
    const hatM = createMat(opts.hatColor ?? '#ef4444', { roughness: 0.68 });
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.168, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.48), hatM);
    cap.position.y = 0.03;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.13), hatM);
    visor.position.set(0, 0.075, 0.13);
    head.add(cap, visor);
  }
  bodyGroup.add(head);

  // Arms
  const makeArm = (side: -1 | 1) => {
    const piv = new THREE.Group();
    piv.position.set(side * 0.215, 1.05, 0);
    const sleeveMat = opts.swimsuit ? skinMat : shirtMat;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.044, 0.24, 8), sleeveMat);
    upper.position.y = -0.11;
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.22, 8), skinMat);
    fore.position.y = -0.31;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 7, 7), skinMat);
    hand.position.y = -0.43;
    piv.add(upper, fore, hand);
    bodyGroup.add(piv);
    return piv;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Legs
  const makeLeg = (side: -1 | 1) => {
    const piv = new THREE.Group();
    piv.position.set(side * 0.09, 0.50, 0);
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.054, 0.26, 8), pantsMat);
    thigh.position.y = -0.13;
    const shinMat = opts.swimsuit ? skinMat : pantsMat;
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.24, 8), shinMat);
    shin.position.y = -0.35;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.15), shoeMat);
    foot.position.set(0, -0.47, 0.03);
    piv.add(thigh, shin, foot);
    bodyGroup.add(piv);
    return piv;
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  return { root, bodyGroup, head, armL, armR, legL, legR };
}

export function buildProceduralBuilding(
  building: PlacedBuilding,
  isSoftwareGl: boolean,
): AnimatedBuildingHandle {
  const def = BUILDING_MAP.get(building.defId)!;
  const tex = getProceduralTextures();
  const group = new THREE.Group();
  const finish = getFinishProps(building.materialFinish);

  const primaryMat = createMat(building.primaryColor, {
    map: tex.facadeStuccoMap,
    normalMap: tex.facadeStuccoNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tex.facadeStuccoRoughnessMap,
    roughness: finish.roughness,
    metalness: finish.metalness,
    clearcoat: finish.clearcoat,
  });
  const accentMat = createMat(building.accentColor, {
    map: tex.terracottaRoofMap,
    normalMap: tex.terracottaRoofNormalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: tex.terracottaRoofRoughnessMap,
    roughness: Math.max(0.42, finish.roughness - 0.08),
    metalness: Math.min(0.65, finish.metalness + 0.12),
    clearcoat: finish.clearcoat * 0.5,
  });
  const steelMat = createMat('#cbd5e1', {
    map: tex.brushedMetalMap,
    normalMap: tex.brushedMetalNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tex.brushedMetalRoughnessMap,
    roughness: 0.34,
    metalness: 0.84,
    envMapIntensity: 1.25,
  });
  const darkSteelMat = createMat('#334155', {
    normalMap: tex.brushedMetalNormalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: tex.brushedMetalRoughnessMap,
    roughness: 0.46,
    metalness: 0.72,
    envMapIntensity: 0.95,
  });
  const woodMat = createMat('#b45309', {
    map: tex.woodPathMap,
    normalMap: tex.woodNormalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: tex.woodRoughnessMap,
    aoMap: tex.woodAoMap,
    aoMapIntensity: 0.55,
    roughness: 0.84,
    metalness: 0.0,
  });
  const stoneMat = createMat('#e2e8f0', {
    map: tex.facadeStuccoMap,
    normalMap: tex.stoneNormalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: tex.stoneRoughnessMap,
    roughness: 0.82,
    metalness: 0.02,
  });
  const leafMat = createMat('#2f855a', {
    map: tex.foliageLeafMap,
    alphaMap: tex.foliageLeafAlphaMap,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });
  applyWindSwayShader(leafMat, 0.045);

  const awningMat = createMat('#ffffff', {
    map: tex.stripeAwningMap,
    normalMap: tex.fabricNormalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughnessMap: tex.fabricRoughnessMap,
    roughness: 0.86,
    metalness: 0.0,
  });
  const glassMat = createMat('#bae6fd', {
    roughness: 0.08,
    metalness: 0.02,
    transmission: isSoftwareGl ? 0 : 0.68,
    ior: 1.5,
    thickness: 0.35,
    transparent: true,
    opacity: isSoftwareGl ? 0.54 : 0.92,
    clearcoat: 0.85,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.35,
  });

  const nightMaterials: THREE.MeshStandardMaterial[] = [];
  const pointLights: THREE.PointLight[] = [];
  const primaryMeshes: THREE.Mesh[] = [];
  const accentMeshes: THREE.Mesh[] = [];
  const waterMeshes: THREE.Mesh[] = [];

  const registerPrimary = (m: THREE.Mesh) => {
    m.castShadow = true;
    m.receiveShadow = true;
    primaryMeshes.push(m);
    return m;
  };
  const registerAccent = (m: THREE.Mesh) => {
    m.castShadow = true;
    m.receiveShadow = true;
    accentMeshes.push(m);
    return m;
  };

  let customAnimate: (t: number, dt: number, isNight: boolean, broken: boolean) => void = () => {};
  let getRideCameraTransform: ((outPos: THREE.Vector3, outLook: THREE.Vector3) => boolean) | undefined;
  const seatAnchors: { obj: THREE.Object3D; pose: RideSeatPose }[] = [];
  const addSeatAnchor = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    ry = 0,
    pose: RideSeatPose = 'ride',
  ): THREE.Object3D => {
    const anchor = new THREE.Object3D();
    anchor.position.set(x, y, z);
    anchor.rotation.y = ry;
    parent.add(anchor);
    seatAnchors.push({ obj: anchor, pose });
    return anchor;
  };

  const [bw, bd] = def.size;

  // Soft contact shadow grounding beneath building
  if (!def.isWater) {
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(bw * 1.12, bd * 1.12),
      new THREE.MeshBasicMaterial({
        map: tex.contactShadowMap,
        transparent: true,
        depthWrite: false,
        opacity: 0.36,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.015;
    group.add(shadowPlane);
  }

  switch (def.id) {
    case 'roller_coaster': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#334155', 0.3);
      // Beveled arched boarding station pavilion + wooden deck + stairs + safety queue rails
      const stationFacade = registerPrimary(
        new THREE.Mesh(createBeveledArchGeometry(7.2, 2.8, 4.2, 0.44, 0.72, 0.08), primaryMat),
      );
      stationFacade.position.set(0, 0.35, bd / 2 - 2.6);
      group.add(stationFacade);
      const stationInterior = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 2.4, 3.6),
        createMat('#1e293b', { roughness: 0.9 }),
      );
      stationInterior.position.set(0, 1.55, bd / 2 - 2.6);
      group.add(stationInterior);
      const stationDeck = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(8.6, 0.36, 5.4)), woodMat);
      stationDeck.position.set(0, 0.45, bd / 2 - 2.6);
      stationDeck.receiveShadow = true;
      group.add(stationDeck);
      for (let st = 0; st < 3; st++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.45), woodMat);
        step.position.set(0, 0.3 + st * 0.12, bd / 2 - 0.2 - st * 0.35);
        group.add(step);
      }
      addSafetyRailing(group, -4.1, bd / 2 - 0.3, -1.6, bd / 2 - 0.3, 0.6, steelMat);
      addSafetyRailing(group, 1.6, bd / 2 - 0.3, 4.1, bd / 2 - 0.3, 0.6, steelMat);

      const roof = registerAccent(new THREE.Mesh(createBeveledGableGeometry(7.8, 2.1, 4.7, 0.08), accentMat));
      roof.position.set(0, 3.15, bd / 2 - 2.6);
      group.add(roof);

      // Coaster closed 3D CatmullRomCurve3 spline
      const pts = [
        new THREE.Vector3(-4, 1.4, bd / 2 - 2.6),
        new THREE.Vector3(-7.5, 4.5, 2),
        new THREE.Vector3(-8.2, 11.5, -3.5),
        new THREE.Vector3(-2.5, 14.5, -6.2),
        new THREE.Vector3(3.5, 6.2, -5.0),
        new THREE.Vector3(7.8, 10.5, -1.0),
        new THREE.Vector3(7.2, 4.8, 3.8),
        new THREE.Vector3(2.5, 1.4, bd / 2 - 2.6),
      ];
      const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
      const trackGeo = new THREE.TubeGeometry(curve, 128, 0.24, 10, true);
      const trackMesh = registerPrimary(new THREE.Mesh(trackGeo, primaryMat));
      group.add(trackMesh);

      // Dual steel running rails & structural crossties
      const railGeo = new THREE.TubeGeometry(curve, 100, 0.09, 6, true);
      const railMesh = new THREE.Mesh(railGeo, steelMat);
      railMesh.position.y = 0.28;
      group.add(railMesh);

      const tieTmp = new THREE.Vector3();
      const tieLook = new THREE.Vector3();
      const tieMat = new THREE.Matrix4();
      const tieGroup = new THREE.Group();
      for (let i = 0; i < 28; i++) {
        const u = i / 28;
        curve.getPointAt(u, tieTmp);
        curve.getPointAt((u + 0.01) % 1, tieLook);
        tieTmp.y += 0.14;
        tieLook.y += 0.14;
        const tie = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.1, 0.18), accentMat);
        tie.position.copy(tieTmp);
        tieMat.lookAt(tieLook, tieTmp, tie.up);
        tie.quaternion.setFromRotationMatrix(tieMat);
        tieGroup.add(tie);
      }
      group.add(tieGroup);

      // Lift crest chain sprocket wheel
      const sprocket = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.1, 8, 16), accentMat);
      sprocket.position.set(-2.5, 14.1, -6.2);
      group.add(sprocket);

      // Support pylons + cross-brace collars
      const pylonSampleCount = 16;
      for (let i = 0; i < pylonSampleCount; i++) {
        const p = curve.getPointAt(i / pylonSampleCount);
        if (p.y > 1.2) {
          const h = p.y;
          const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, h, 8), steelMat);
          pylon.position.set(p.x, h / 2, p.z);
          pylon.castShadow = true;
          group.add(pylon);
          const footer = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.4, 8), darkSteelMat);
          footer.position.set(p.x, 0.4, p.z);
          group.add(footer);
        }
      }

      const headlightMat = new THREE.MeshStandardMaterial({
        color: '#fef9c3',
        emissive: '#fde047',
        emissiveIntensity: 0.75,
        roughness: 0.25,
      });
      nightMaterials.push(headlightMat);

      const brassMat = createMat('#d97706', { roughness: 0.35, metalness: 0.75 });
      const coasterSeatMat = createMat('#1e293b', { roughness: 0.78, metalness: 0.05 });

      // Sculpted aerodynamic coaster car profile
      const carShape = new THREE.Shape();
      carShape.moveTo(-0.68, 0);
      carShape.lineTo(0.68, 0);
      carShape.quadraticCurveTo(0.84, 0.25, 0.66, 0.52);
      carShape.lineTo(-0.48, 0.52);
      carShape.lineTo(-0.72, 0.22);
      carShape.closePath();
      const sculptedCarGeo = new THREE.ExtrudeGeometry(carShape, {
        depth: 0.92,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.06,
        bevelSegments: 2,
      });
      sculptedCarGeo.translate(0, 0, -0.46);
      sculptedCarGeo.rotateY(-Math.PI / 2);

      // Moving coaster train (sculpted lead locomotive + 5 aerodynamic cars with real guest seat anchors)
      const cars: THREE.Group[] = [];
      for (let c = 0; c < 6; c++) {
        const carGroup = new THREE.Group();
        const body = registerAccent(
          new THREE.Mesh(sculptedCarGeo, c === 0 ? darkSteelMat : accentMat),
        );
        body.position.y = 0.16;
        carGroup.add(body);

        if (c === 0) {
          // Lathe brass turbine nose cone + twin glowing headlights
          const nosePts = [
            new THREE.Vector2(0.01, 0),
            new THREE.Vector2(0.32, 0.05),
            new THREE.Vector2(0.28, 0.26),
            new THREE.Vector2(0.14, 0.42),
            new THREE.Vector2(0.01, 0.46),
          ];
          const turbine = new THREE.Mesh(new THREE.LatheGeometry(nosePts, 16), brassMat);
          turbine.rotation.x = Math.PI / 2;
          turbine.position.set(0, 0.42, 0.72);
          carGroup.add(turbine);
          const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.18, 0.55), brassMat);
          cowl.position.set(0, 0.64, 0.42);
          carGroup.add(cowl);
          [-0.32, 0.32].forEach((hx) => {
            const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 12), headlightMat);
            lamp.rotation.x = Math.PI / 2;
            lamp.position.set(hx, 0.46, 0.76);
            carGroup.add(lamp);
          });
        }

        // Running bogie wheels gripping the track
        [-0.42, 0.42].forEach((wx) => {
          [-0.45, 0.45].forEach((wz) => {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 10), steelMat);
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(wx, 0.14, wz);
            carGroup.add(wheel);
          });
        });

        const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.52), coasterSeatMat);
        seatCushion.position.set(0, 0.28, -0.18);
        carGroup.add(seatCushion);

        const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.45, 0.16), primaryMat);
        seatBack.position.set(0, 0.68, -0.45);
        carGroup.add(seatBack);
        const lapBar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.68, 6), steelMat);
        lapBar.rotation.z = Math.PI / 2;
        lapBar.position.set(0, 0.74, 0.05);
        carGroup.add(lapBar);

        // Two real park guest seat anchors per coaster car
        [-0.21, 0.21].forEach((rx) => {
          addSeatAnchor(carGroup, rx, -0.06, -0.16, 0, 'ride');
        });

        group.add(carGroup);
        cars.push(carGroup);
      }

      // Station boarding platform waiting/cheering slots for overflow coaster riders
      for (let ps = -3; ps <= 2; ps++) {
        addSeatAnchor(group, ps * 0.95 + 0.45, 0.63, bd / 2 - 1.4, Math.PI, 'celebrate');
      }

      const ledMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.35,
        roughness: 0.45,
      });
      nightMaterials.push(ledMat);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.9, 0.28), ledMat);
      sign.position.set(0, 3.25, bd / 2 - 0.35);
      group.add(sign);

      const pLight = new THREE.PointLight('#fbbf24', 0, 22);
      pLight.position.set(0, 8, 0);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      let progress = 0;
      const tmpPos = new THREE.Vector3();
      const tmpLook = new THREE.Vector3();
      const tmpCarMat = new THREE.Matrix4();
      const camLocalPos = new THREE.Vector3();
      const camLocalLook = new THREE.Vector3();

      customAnimate = (_t, dt, _night, broken) => {
        if (!broken) {
          progress = (progress + dt * 0.14) % 1;
          sprocket.rotation.z -= dt * 2.4;
        }
        for (let c = 0; c < cars.length; c++) {
          const u = (progress - c * 0.028 + 1) % 1;
          curve.getPointAt(u, tmpPos);
          curve.getPointAt((u + 0.01) % 1, tmpLook);
          cars[c].position.copy(tmpPos);
          tmpCarMat.lookAt(tmpLook, tmpPos, cars[c].up);
          cars[c].quaternion.setFromRotationMatrix(tmpCarMat);
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        curve.getPointAt(progress, camLocalPos);
        curve.getPointAt((progress + 0.035) % 1, camLocalLook);
        outPos.copy(camLocalPos).add(new THREE.Vector3(0, 1.5, 0));
        outLook.copy(camLocalLook).add(new THREE.Vector3(0, 1.0, 0));
        group.localToWorld(outPos);
        group.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'ferris_wheel': {
      addBasePlinth(group, bw - 0.8, bd - 0.8, '#334155', 0.35);
      // Boarding deck, stairs & queue railings
      const deck = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.45, 4.6), woodMat);
      deck.position.set(0, 0.55, 1.4);
      deck.receiveShadow = true;
      group.add(deck);
      addSafetyRailing(group, -3.2, 3.6, -1.0, 3.6, 0.78, steelMat);
      addSafetyRailing(group, 1.0, 3.6, 3.2, 3.6, 0.78, steelMat);
      // Operator booth
      const booth = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.0, 1.4), primaryMat));
      booth.position.set(-4.2, 1.35, 2.8);
      group.add(booth);
      const boothCap = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.7, 4), accentMat));
      boothCap.rotation.y = Math.PI / 4;
      boothCap.position.set(-4.2, 2.7, 2.8);
      group.add(boothCap);

      // A-frame support legs + horizontal tie beams
      const legOffsets: [number, number, number][] = [
        [-2.8, -2.2, -0.28],
        [2.8, -2.2, 0.28],
        [-2.8, 2.2, -0.28],
        [2.8, 2.2, 0.28],
      ];
      legOffsets.forEach(([lx, lz, rz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 10.6, 10), steelMat);
        leg.position.set(lx * 0.55, 5.1, lz);
        leg.rotation.set(0, 0, rz);
        leg.castShadow = true;
        group.add(leg);
      });
      [-2.2, 2.2].forEach((lz) => {
        const tieBar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.4, 8), darkSteelMat);
        tieBar.rotation.z = Math.PI / 2;
        tieBar.position.set(0, 4.6, lz);
        group.add(tieBar);
      });

      // Axle & glowing center hub medallion
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 5.2, 14), darkSteelMat);
      axle.rotation.x = Math.PI / 2;
      axle.position.set(0, 9.6, 0);
      group.add(axle);

      const hubMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: building.primaryColor,
        emissiveIntensity: 0.4,
        roughness: 0.4,
      });
      nightMaterials.push(hubMat);
      [-2.65, 2.65].forEach((hz) => {
        const med = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.2, 16), hubMat);
        med.rotation.x = Math.PI / 2;
        med.position.set(0, 9.6, hz);
        group.add(med);
      });

      // Rotating Wheel Group
      const wheelGroup = new THREE.Group();
      wheelGroup.position.set(0, 9.6, 0);
      group.add(wheelGroup);

      const rimMat = new THREE.MeshStandardMaterial({
        color: building.primaryColor,
        emissive: building.primaryColor,
        emissiveIntensity: 0.18,
        roughness: 0.55,
        metalness: 0.35,
      });
      nightMaterials.push(rimMat);

      [-1.3, 1.3].forEach((zOff) => {
        const rim = registerPrimary(new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.18, 10, 40), rimMat));
        rim.position.z = zOff;
        wheelGroup.add(rim);
        const innerRim = new THREE.Mesh(new THREE.TorusGeometry(4.0, 0.12, 8, 32), steelMat);
        innerRim.position.z = zOff;
        wheelGroup.add(innerRim);
      });

      const neonColors = ['#ec4899', '#a855f7', '#06b6d4'];
      const neonSpokeMats = neonColors.map((col) => {
        const m = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.25,
          roughness: 0.35,
        });
        nightMaterials.push(m);
        return m;
      });

      const gondolaGlassMat = createMat('#bae6fd', {
        roughness: 0.08,
        metalness: 0.05,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        clearcoat: 0.85,
        envMapIntensity: 1.2,
      });

      const gondolas: THREE.Group[] = [];
      const gondolaCount = 12;
      for (let i = 0; i < gondolaCount; i++) {
        const ang = (i / gondolaCount) * Math.PI * 2;
        const cx = Math.cos(ang) * 6.6;
        const cy = Math.sin(ang) * 6.6;

        [-1.3, 1.3].forEach((zOff) => {
          const spoke = new THREE.Mesh(
            new THREE.CylinderGeometry(0.065, 0.065, 6.6, 6),
            neonSpokeMats[i % neonSpokeMats.length],
          );
          spoke.position.set(cx * 0.5, cy * 0.5, zOff);
          spoke.rotation.z = ang - Math.PI / 2;
          wheelGroup.add(spoke);
        });

        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.7, 6), steelMat);
        bar.rotation.x = Math.PI / 2;
        bar.position.set(cx, cy, 0);
        wheelGroup.add(bar);

        const cabGroup = new THREE.Group();
        cabGroup.position.set(cx, cy, 0);
        const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.05, 6), darkSteelMat);
        hanger.position.y = -0.52;
        cabGroup.add(hanger);
        const pod = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 1.48), accentMat));
        pod.position.y = -1.52;
        cabGroup.add(pod);
        const glassWin = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.76, 1.38), gondolaGlassMat);
        glassWin.position.y = -0.78;
        cabGroup.add(glassWin);
        const cap = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(0.98, 0.45, 4), primaryMat));
        cap.rotation.y = Math.PI / 4;
        cap.position.y = -0.22;
        cabGroup.add(cap);

        // Two seated passengers facing each other inside each Ferris wheel gondola
        addSeatAnchor(cabGroup, -0.22, -1.72, -0.34, 0, 'ride');
        addSeatAnchor(cabGroup, 0.22, -1.72, 0.34, Math.PI, 'ride');

        wheelGroup.add(cabGroup);
        gondolas.push(cabGroup);
      }

      const pLight = new THREE.PointLight('#e879f9', 0, 26);
      pLight.position.set(0, 9.6, 2.5);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      customAnimate = (_t, dt, _night, broken) => {
        if (!broken) {
          wheelGroup.rotation.z += dt * 0.32;
        }
        for (const g of gondolas) {
          g.rotation.z = -wheelGroup.rotation.z;
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        const cab = gondolas[0];
        if (!cab) return false;
        outPos.set(0, -0.78, 0.12);
        cab.localToWorld(outPos);
        outLook.set(0, -1.6, 14);
        cab.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'pirate_ship': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#475569', 0.35);
      // Boarding station deck & queue fence
      const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.4, 2.2), woodMat);
      deck.position.set(0, 0.55, bd / 2 - 1.3);
      group.add(deck);
      addSafetyRailing(group, -2.7, bd / 2 - 0.25, 2.7, bd / 2 - 0.25, 0.75, steelMat);

      // A-frame towers
      [-2.5, 2.5].forEach((zOff) => {
        [-1, 1].forEach((dir) => {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 8.8, 8), steelMat);
          leg.position.set(dir * 1.8, 4.3, zOff);
          leg.rotation.z = dir * 0.42;
          leg.castShadow = true;
          group.add(leg);
        });
      });

      const pivot = new THREE.Group();
      pivot.position.set(0, 8.2, 0);
      group.add(pivot);

      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 5.8, 8), darkSteelMat);
      arm.rotation.x = Math.PI / 2;
      pivot.add(arm);

      [-1.5, 1.5].forEach((xOff) => {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 6.2, 8), steelMat);
        strut.position.set(xOff, -3.1, 0);
        strut.rotation.z = xOff > 0 ? -0.22 : 0.22;
        pivot.add(strut);
      });

      // Sculpted curved wooden galleon hull + gunwale trim + portholes + seating benches
      const hullProfile = new THREE.Shape();
      hullProfile.moveTo(-2.6, -0.75);
      hullProfile.lineTo(2.6, -0.75);
      hullProfile.quadraticCurveTo(4.2, -0.35, 4.5, 0.95);
      hullProfile.lineTo(2.8, 0.65);
      hullProfile.lineTo(-2.8, 0.65);
      hullProfile.lineTo(-4.4, 0.95);
      hullProfile.quadraticCurveTo(-4.1, -0.35, -2.6, -0.75);
      const hullGeo = ensureUv2(
        new THREE.ExtrudeGeometry(hullProfile, {
          depth: 2.2,
          bevelEnabled: true,
          bevelThickness: 0.14,
          bevelSize: 0.12,
          bevelSegments: 2,
          curveSegments: 12,
        }),
      );
      hullGeo.translate(0, 0, -1.1);
      const hull = registerPrimary(new THREE.Mesh(hullGeo, primaryMat));
      hull.position.y = -5.95;
      pivot.add(hull);
      const trim = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.22, 2.52), accentMat));
      trim.position.y = -5.22;
      pivot.add(trim);
      for (let p = -2; p <= 2; p++) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 2.0), darkSteelMat);
        seat.position.set(p * 1.15, -5.05, 0);
        pivot.add(seat);
        // 3 riders across each bench inside the swinging pirate ship
        const ry = p > 0 ? -Math.PI / 2 : Math.PI / 2;
        [-0.6, 0, 0.6].forEach((sz) => {
          addSeatAnchor(pivot, p * 1.15, -5.24, sz, ry, 'ride');
        });
        [-1.24, 1.24].forEach((pz) => {
          const port = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 12), accentMat);
          port.rotation.x = Math.PI / 2;
          port.position.set(p * 1.25, -5.85, pz);
          pivot.add(port);
        });
      }

      // Mast, crow's nest, sail & pirate pennant
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 4.6, 8), woodMat);
      mast.position.set(0, -3.7, 0);
      pivot.add(mast);
      const nest = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.36, 0.38, 10), woodMat);
      nest.position.set(0, -2.0, 0);
      pivot.add(nest);
      const sail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 2.5), createMat('#f8fafc', { roughness: 0.85 }));
      sail.position.set(0, -3.5, 0);
      pivot.add(sail);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.45, 0.06), darkSteelMat);
      flag.position.set(0.42, -1.55, 0);
      pivot.add(flag);

      customAnimate = (t, _dt, _night, broken) => {
        if (!broken) {
          pivot.rotation.z = Math.sin(t * 1.45) * 0.95;
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        outPos.set(-2.3, -4.02, 1.05);
        pivot.localToWorld(outPos);
        outLook.set(4.0, -4.4, 2.2);
        pivot.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'carousel': {
      addBasePlinth(group, bw - 1, bd - 1, '#cbd5e1', 0.45);
      // Boarding step ring & ornamental center mirror column
      const stepRing = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 4.85, 0.22, 24), stoneMat);
      stepRing.position.y = 0.45;
      stepRing.receiveShadow = true;
      group.add(stepRing);

      // Ornate Lathe central mirror column + tiered scalloped carnival dome
      const colPts = [
        new THREE.Vector2(1.28, 0),
        new THREE.Vector2(1.05, 0.45),
        new THREE.Vector2(0.88, 1.5),
        new THREE.Vector2(1.02, 2.6),
        new THREE.Vector2(0.86, 3.8),
        new THREE.Vector2(1.12, 4.8),
      ];
      const col = new THREE.Mesh(ensureUv2(new THREE.LatheGeometry(colPts, 20)), accentMat);
      col.position.y = 0.5;
      col.castShadow = true;
      group.add(col);

      const spinGroup = new THREE.Group();
      group.add(spinGroup);

      // Rotating veined hardwood deck
      const deck = registerAccent(new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(4.3, 4.4, 0.35, 28)), woodMat));
      deck.position.y = 0.65;
      spinGroup.add(deck);

      // Curved Lathe carnival canopy + crown finial
      const canopyPts = [
        new THREE.Vector2(4.78, 0.0),
        new THREE.Vector2(4.52, 0.45),
        new THREE.Vector2(3.15, 1.35),
        new THREE.Vector2(1.45, 2.15),
        new THREE.Vector2(0.32, 2.75),
      ];
      const canopy = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.LatheGeometry(canopyPts, 28)), awningMat));
      canopy.position.y = 4.82;
      spinGroup.add(canopy);
      const finial = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 12), accentMat));
      finial.position.y = 7.75;
      spinGroup.add(finial);
      const spireNeedle = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.9, 10), accentMat));
      spireNeedle.position.y = 8.25;
      spinGroup.add(spireNeedle);

      const rimRing = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(4.58, 0.24, 10, 32), accentMat));
      rimRing.rotation.x = Math.PI / 2;
      rimRing.position.y = 4.82;
      spinGroup.add(rimRing);

      const lanternMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#facc15',
        emissiveIntensity: 0.35,
        roughness: 0.45,
      });
      nightMaterials.push(lanternMat);

      // Sculpted ExtrudeGeometry carousel horse silhouette
      const horseShape = new THREE.Shape();
      horseShape.moveTo(-0.55, -0.2);
      horseShape.quadraticCurveTo(-0.15, -0.26, 0.45, -0.18);
      horseShape.quadraticCurveTo(0.62, 0.1, 0.48, 0.32);
      horseShape.lineTo(0.36, 0.62);
      horseShape.lineTo(0.62, 0.56);
      horseShape.lineTo(0.56, 0.72);
      horseShape.lineTo(0.24, 0.82);
      horseShape.quadraticCurveTo(0.08, 0.42, 0.12, 0.22);
      horseShape.quadraticCurveTo(-0.22, 0.24, -0.58, 0.16);
      horseShape.closePath();
      const sculptedHorseGeo = new THREE.ExtrudeGeometry(horseShape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.05,
        bevelSegments: 2,
      });
      sculptedHorseGeo.translate(0, 0, -0.14);
      sculptedHorseGeo.rotateY(-Math.PI / 2);

      const horses: THREE.Group[] = [];
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const rx = Math.cos(ang) * 3.1;
        const rz = Math.sin(ang) * 3.1;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 4.2, 8), steelMat);
        pole.position.set(rx, 2.75, rz);
        spinGroup.add(pole);

        const horseMat = i % 2 === 0 ? primaryMat : stoneMat;
        const horseGroup = new THREE.Group();
        horseGroup.position.set(rx, 1.7, rz);
        horseGroup.rotation.y = -ang;
        const hBody = registerPrimary(new THREE.Mesh(sculptedHorseGeo, horseMat));
        horseGroup.add(hBody);
        const hSaddle = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.42), accentMat));
        hSaddle.position.set(0, 0.24, -0.04);
        horseGroup.add(hSaddle);
        const hTail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.52, 8), accentMat);
        hTail.position.set(0, -0.05, -0.64);
        hTail.rotation.x = -0.55;
        horseGroup.add(hTail);
        [
          [-0.14, 0.38],
          [0.14, 0.38],
          [-0.14, -0.38],
          [0.14, -0.38],
        ].forEach(([lx, lz]) => {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.48, 8), horseMat);
          leg.position.set(lx, -0.36, lz);
          leg.rotation.x = lz > 0 ? -0.32 : 0.32;
          horseGroup.add(leg);
        });
        spinGroup.add(horseGroup);
        horses.push(horseGroup);
        // Rider seated on carousel horse saddle
        addSeatAnchor(horseGroup, 0, -0.12, -0.04, 0, 'ride');

        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), lanternMat);
        bulb.position.set(Math.cos(ang) * 4.5, 4.82, Math.sin(ang) * 4.5);
        spinGroup.add(bulb);
      }

      // Standing/cheering companions beside carousel horses on the rotating deck
      for (let i = 0; i < 8; i++) {
        const ang = ((i + 0.5) / 8) * Math.PI * 2;
        addSeatAnchor(spinGroup, Math.cos(ang) * 2.25, 0.825, Math.sin(ang) * 2.25, -ang, 'celebrate');
      }

      const pLight = new THREE.PointLight('#fde047', 0, 16);
      pLight.position.set(0, 4.4, 0);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      customAnimate = (t, dt, _night, broken) => {
        if (!broken) {
          spinGroup.rotation.y -= dt * 0.75;
          horses.forEach((h, i) => {
            h.position.y = 1.65 + Math.sin(t * 3.2 + i * 0.9) * 0.38;
          });
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        const horse = horses[0];
        if (!horse) return false;
        outPos.set(0, 1.08, 0.18);
        horse.localToWorld(outPos);
        outLook.set(0, 0.95, 6.0);
        horse.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'drop_tower': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#334155', 0.4);
      // Boarding railings & hydraulic magnetic brake fins at base
      addSafetyRailing(group, -3.2, bd / 2 - 0.5, 3.2, bd / 2 - 0.5, 0.4, steelMat);
      for (let b = 0; b < 4; b++) {
        const a = (b / 4) * Math.PI * 2;
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.8, 0.65), accentMat);
        fin.position.set(Math.cos(a) * 1.45, 1.8, Math.sin(a) * 1.45);
        fin.rotation.y = -a;
        group.add(fin);
      }

      const mast = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.8, 20.5, 1.8), primaryMat));
      mast.position.y = 10.6;
      group.add(mast);

      // Corner structural rails & horizontal truss rings every 3.5m
      [
        [-0.95, -0.95],
        [0.95, -0.95],
        [-0.95, 0.95],
        [0.95, 0.95],
      ].forEach(([cx, cz]) => {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 21, 8), steelMat);
        rail.position.set(cx, 10.7, cz);
        group.add(rail);
      });
      for (let hy = 3.5; hy <= 19.5; hy += 3.2) {
        const collar = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.18, 2.18), darkSteelMat);
        collar.position.y = hy;
        group.add(collar);
      }

      // Crown pulley headframe & beacon
      const crown = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.65, 1.8, 8), accentMat));
      crown.position.y = 21.6;
      group.add(crown);
      const pulley = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.12, 8, 16), steelMat);
      pulley.position.set(0, 21.6, 1.0);
      group.add(pulley);

      const beaconMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.6,
        roughness: 0.4,
      });
      nightMaterials.push(beaconMat);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 12), beaconMat);
      beacon.position.y = 22.8;
      group.add(beacon);

      // Vertical neon LED strips along the tower mast (glowing crimson/magenta at night)
      const towerNeonMat = new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#fb7185',
        emissiveIntensity: 0.4,
        roughness: 0.3,
      });
      nightMaterials.push(towerNeonMat);
      [-0.92, 0.92].forEach((nz) => {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 19.6, 0.08), towerNeonMat);
        strip.position.set(0, 10.6, nz);
        group.add(strip);
      });
      const ringNeonMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#22d3ee',
        emissiveIntensity: 0.45,
        roughness: 0.3,
      });
      nightMaterials.push(ringNeonMat);

      // Gondola ring with 12 outward-facing seats + shoulder restraints
      const gondola = new THREE.Group();
      const ring = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.35, 10, 24), accentMat));
      ring.rotation.x = Math.PI / 2;
      gondola.add(ring);
      const neonRing = new THREE.Mesh(new THREE.TorusGeometry(2.38, 0.09, 8, 24), ringNeonMat);
      neonRing.rotation.x = Math.PI / 2;
      neonRing.position.y = -0.15;
      gondola.add(neonRing);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const ry = Math.PI / 2 - a;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.85, 0.52), darkSteelMat);
        seat.position.set(Math.cos(a) * 2.35, 0.1, Math.sin(a) * 2.35);
        seat.rotation.y = ry;
        gondola.add(seat);
        const harness = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 6, 10, Math.PI), accentMat);
        harness.position.set(Math.cos(a) * 2.48, 0.48, Math.sin(a) * 2.48);
        harness.rotation.y = ry;
        gondola.add(harness);
        addSeatAnchor(gondola, Math.cos(a) * 2.52, -0.42, Math.sin(a) * 2.52, ry, 'ride');
      }
      gondola.position.y = 2.0;
      group.add(gondola);

      const towerLight = new THREE.PointLight('#fb7185', 0, 22);
      towerLight.position.set(0, 14, 2.2);
      if (!isSoftwareGl) group.add(towerLight);
      pointLights.push(towerLight);

      let cycle = 0;
      customAnimate = (_t, dt, _night, broken) => {
        if (broken) return;
        cycle = (cycle + dt * 0.15) % 1;
        let h = 2.0;
        if (cycle < 0.65) {
          h = 2.0 + (cycle / 0.65) * 16.5;
        } else if (cycle < 0.78) {
          h = 18.5;
        } else if (cycle < 0.9) {
          const dropT = (cycle - 0.78) / 0.12;
          h = 18.5 - dropT * dropT * 16.5;
        } else {
          h = 2.0;
        }
        gondola.position.y = h;
      };

      getRideCameraTransform = (outPos, outLook) => {
        outPos.set(0, 0.86, 2.85);
        gondola.localToWorld(outPos);
        outLook.set(0, -3.0, 16);
        gondola.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'sky_propeller': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#94a3b8', 0.35);
      // Perimeter queue rails & operator ticket booth in plaza corner
      addSafetyRailing(group, -5.2, bd / 2 - 0.4, -1.6, bd / 2 - 0.4, 0.6, steelMat);
      addSafetyRailing(group, 1.6, bd / 2 - 0.4, 5.2, bd / 2 - 0.4, 0.6, steelMat);
      const opBooth = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 1.5), createMat('#16a34a', { roughness: 0.8 })));
      opBooth.position.set(4.1, 1.45, bd / 2 - 1.6);
      group.add(opBooth);
      const opRoof = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, 1.9), accentMat));
      opRoof.position.set(4.1, 2.65, bd / 2 - 1.6);
      group.add(opRoof);

      // Ornate central fluted tower pedestal with golden crown & winged crest
      const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.7, 1.4, 10), stoneMat);
      pedBase.position.y = 1.05;
      pedBase.castShadow = true;
      group.add(pedBase);

      const towerCol = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 8.6, 12), primaryMat));
      towerCol.position.y = 5.8;
      group.add(towerCol);

      const goldCollar = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.2, 8, 18), accentMat));
      goldCollar.rotation.x = Math.PI / 2;
      goldCollar.position.y = 10.2;
      group.add(goldCollar);

      const crestCrown = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 10), stoneMat));
      crestCrown.position.y = 11.4;
      group.add(crestCrown);
      [-1, 1].forEach((dir) => {
        const wing = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 0.22), stoneMat));
        wing.position.set(dir * 1.15, 11.8, 0);
        wing.rotation.z = dir * 0.35;
        group.add(wing);
      });

      // Cantilever axle & 4-arm rotating propeller hub
      const axleTube = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 3.2, 12), darkSteelMat);
      axleTube.rotation.x = Math.PI / 2;
      axleTube.position.set(0, 8.2, 1.2);
      group.add(axleTube);

      const propHub = new THREE.Group();
      propHub.position.set(0, 8.2, 2.4);
      group.add(propHub);

      const hubCap = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.7, 12), accentMat));
      hubCap.rotation.x = Math.PI / 2;
      propHub.add(hubCap);

      const neonArmMat = new THREE.MeshStandardMaterial({
        color: '#a3e635',
        emissive: '#84cc16',
        emissiveIntensity: 0.22,
        roughness: 0.4,
      });
      nightMaterials.push(neonArmMat);

      const pods: THREE.Group[] = [];
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        const armGroup = new THREE.Group();
        armGroup.rotation.z = ang;

        const armBeam = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.2, 0.52), neonArmMat);
        armBeam.position.set(0, 3.1, 0);
        armBeam.castShadow = true;
        armGroup.add(armBeam);

        // Decorative cloud-wing motif along the arm
        const wingAccent = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.0, 0.62), stoneMat);
        wingAccent.position.set(0, 4.7, 0);
        armGroup.add(wingAccent);

        // Suspended 4-seat gondola pod at tip
        const podGroup = new THREE.Group();
        podGroup.position.set(0, 6.2, 0.55);
        const podBar = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.48, 0.9), accentMat));
        podGroup.add(podBar);
        for (let s = -1.5; s <= 1.5; s += 1) {
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.48), darkSteelMat);
          seat.position.set(s * 0.54, 0.25, 0.12);
          podGroup.add(seat);
          const bar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 6, 10, Math.PI), accentMat);
          bar.position.set(s * 0.54, 0.52, 0.22);
          podGroup.add(bar);
          addSeatAnchor(podGroup, s * 0.54, -0.18, 0.20, 0, 'ride');
        }
        armGroup.add(podGroup);
        pods.push(podGroup);
        propHub.add(armGroup);
      }

      const pLight = new THREE.PointLight('#60a5fa', 0, 22);
      pLight.position.set(0, 9.5, 3.2);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      customAnimate = (t, dt, _night, broken) => {
        if (!broken) {
          propHub.rotation.z += dt * 1.15;
          pods.forEach((pod, idx) => {
            const armAng = propHub.rotation.z + (idx / 4) * Math.PI * 2;
            pod.rotation.z = -armAng + Math.sin(t * 2.2 + idx) * 0.25;
          });
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        const pod = pods[0];
        if (!pod) return false;
        outPos.set(0, 1.08, 0.45);
        pod.localToWorld(outPos);
        outLook.set(0, 0.4, 12);
        pod.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'swing_wave': {
      addBasePlinth(group, bw - 0.8, bd - 0.8, '#334155', 0.34);
      const deckRing = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 0.38, 24), stoneMat);
      deckRing.position.y = 0.52;
      deckRing.receiveShadow = true;
      deckRing.castShadow = true;
      group.add(deckRing);

      // Perimeter safety fence around circular deck
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const aNext = ((i + 1) / 16) * Math.PI * 2;
        if (i !== 4 && i !== 3) {
          addSafetyRailing(
            group,
            Math.cos(a) * 4.55,
            Math.sin(a) * 4.55,
            Math.cos(aNext) * 4.55,
            Math.sin(aNext) * 4.55,
            0.7,
            steelMat,
            0.72,
          );
        }
      }

      // Fluted central support column with gilded collar
      const towerBase = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.65, 3.6, 16), primaryMat));
      towerBase.position.y = 2.4;
      const towerUpper = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.82, 1.12, 4.6, 16), accentMat));
      towerUpper.position.y = 6.2;
      const collarRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.14, 10, 24), steelMat);
      collarRing.rotation.x = Math.PI / 2;
      collarRing.position.y = 4.2;
      group.add(towerBase, towerUpper, collarRing);

      // Tilted rotating umbrella crown
      const tiltHead = new THREE.Group();
      tiltHead.position.y = 8.85;
      group.add(tiltHead);

      const crownPivot = new THREE.Group();
      tiltHead.add(crownPivot);

      const crownHub = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(3.55, 3.85, 0.65, 16), primaryMat));
      crownHub.position.y = 0.2;
      const canopyCone = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(4.1, 2.2, 16), accentMat));
      canopyCone.position.y = 1.6;
      const crownFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), steelMat);
      crownFinial.position.y = 2.95;
      crownPivot.add(crownHub, canopyCone, crownFinial);

      const ledRingMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#facc15',
        emissiveIntensity: 0.25,
      });
      nightMaterials.push(ledRingMat);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), ledRingMat);
        bulb.position.set(Math.cos(a) * 3.88, -0.05, Math.sin(a) * 3.88);
        crownPivot.add(bulb);
      }

      const swingPivots: THREE.Group[] = [];
      const swingChairs: THREE.Group[] = [];
      const chainLen = 4.9;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const armMount = new THREE.Group();
        armMount.position.set(Math.cos(a) * 3.65, -0.1, Math.sin(a) * 3.65);
        armMount.rotation.y = -a;
        crownPivot.add(armMount);

        const swingPivot = new THREE.Group();
        armMount.add(swingPivot);
        swingPivots.push(swingPivot);

        const chainL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, chainLen, 6), steelMat);
        chainL.position.set(0, -chainLen / 2, -0.24);
        const chainR = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, chainLen, 6), steelMat);
        chainR.position.set(0, -chainLen / 2, 0.24);
        swingPivot.add(chainL, chainR);

        const chair = new THREE.Group();
        chair.position.set(0, -chainLen, 0);
        swingPivot.add(chair);
        swingChairs.push(chair);

        const seatPad = (i % 2 === 0 ? registerPrimary : registerAccent)(
          new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.56), i % 2 === 0 ? primaryMat : accentMat),
        );
        const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.52, 0.1), darkSteelMat);
        seatBack.position.set(0, 0.28, 0.24);
        const safetyBar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.06), steelMat);
        safetyBar.position.set(0, 0.26, -0.22);
        chair.add(seatPad, seatBack, safetyBar);

        addSeatAnchor(chair, 0, -0.34, 0.02, Math.PI, 'ride');
      }

      addSignBanner(group, 0, 1.9, bd / 2 - 0.9, 3.8, 0.72, building.accentColor, nightMaterials);
      const swLight = new THREE.PointLight('#fbbf24', 0, 18);
      swLight.position.set(0, 8.2, 0);
      if (!isSoftwareGl) group.add(swLight);
      pointLights.push(swLight);

      customAnimate = (t, dt, _n, broken) => {
        if (broken) return;
        crownPivot.rotation.y += dt * 1.45;
        tiltHead.rotation.z = Math.sin(t * 0.7) * 0.14;
        tiltHead.rotation.x = Math.cos(t * 0.7) * 0.14;
        for (let i = 0; i < swingPivots.length; i++) {
          swingPivots[i].rotation.z = 0.52 + Math.sin(t * 2.2 + i * 0.4) * 0.08;
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        const chair = swingChairs[0];
        if (!chair) return false;
        outPos.set(0, 0.82, 0.05);
        chair.localToWorld(outPos);
        outLook.set(0, 0.55, -8.5);
        chair.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'bumper_cars': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#1e293b', 0.35);
      // Conductive polished steel arena floor
      const arenaFloor = new THREE.Mesh(
        new THREE.BoxGeometry(bw - 1.6, 0.12, bd - 1.6),
        createMat('#475569', { roughness: 0.24, metalness: 0.76, envMapIntensity: 1.15 }),
      );
      arenaFloor.position.y = 0.38;
      arenaFloor.receiveShadow = true;
      group.add(arenaFloor);

      // Cushioned safety bumper wall
      const wallMat = createMat('#0f172a', { roughness: 0.78 });
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.2, 0.65, 0.35), wallMat);
      backWall.position.set(0, 0.65, -bd / 2 + 0.75);
      const frontWallL = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.36, 0.65, 0.35), wallMat);
      frontWallL.position.set(-bw * 0.28, 0.65, bd / 2 - 0.75);
      const frontWallR = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.36, 0.65, 0.35), wallMat);
      frontWallR.position.set(bw * 0.28, 0.65, bd / 2 - 0.75);
      const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.65, bd - 1.5), wallMat);
      sideWallL.position.set(-bw / 2 + 0.75, 0.65, 0);
      const sideWallR = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.65, bd - 1.5), wallMat);
      sideWallR.position.set(bw / 2 - 0.75, 0.65, 0);
      group.add(backWall, frontWallL, frontWallR, sideWallL, sideWallR);

      // 4 truss columns & open neon marquee canopy so riders stay clearly visible
      [
        [-bw / 2 + 1.0, -bd / 2 + 1.0],
        [bw / 2 - 1.0, -bd / 2 + 1.0],
        [-bw / 2 + 1.0, bd / 2 - 1.0],
        [bw / 2 - 1.0, bd / 2 - 1.0],
      ].forEach(([px, pz]) => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 4.1, 8), steelMat);
        col.position.set(px, 2.4, pz);
        col.castShadow = true;
        group.add(col);
      });

      const roofFrame = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 0.8, 0.55, bd - 0.8), primaryMat));
      roofFrame.position.y = 4.65;
      const roofTop = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.8, 0.35, bd - 1.8), accentMat));
      roofTop.position.y = 5.05;
      group.add(roofFrame, roofTop);

      const neonMat = new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#06b6d4',
        emissiveIntensity: 0.4,
      });
      nightMaterials.push(neonMat);
      const neonRim = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.65, 0.14, bd - 0.65), neonMat);
      neonRim.position.y = 4.42;
      group.add(neonRim);
      addSignBanner(group, 0, 4.72, bd / 2 - 0.32, 5.4, 0.75, building.accentColor, nightMaterials);

      // 8 bumper cars gliding inside arena with 2 riders per car (16 seats)
      const carPalette = ['#ef4444', '#3b82f6', '#eab308', '#10b981', '#ec4899', '#f97316', '#a855f7', '#06b6d4'];
      const bumperCars: THREE.Group[] = [];
      for (let i = 0; i < 8; i++) {
        const car = new THREE.Group();
        const cMat = createMat(carPalette[i], { roughness: 0.25, metalness: 0.18, clearcoat: 0.6 });
        const bumperRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.15, 8, 18), wallMat);
        bumperRing.rotation.x = Math.PI / 2;
        bumperRing.scale.set(1.0, 1.25, 1.0);
        bumperRing.position.y = 0.2;
        const hull = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.42, 1.56), cMat);
        hull.position.y = 0.36;
        hull.castShadow = true;
        const hood = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.5), cMat);
        hood.position.set(0, 0.56, 0.44);
        const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.45, 0.14), darkSteelMat);
        seatBack.position.set(0, 0.66, -0.45);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 3.6, 6), steelMat);
        pole.position.set(0, 2.15, -0.68);
        const headL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), neonMat);
        headL.position.set(-0.32, 0.44, 0.8);
        const headR = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), neonMat);
        headR.position.set(0.32, 0.44, 0.8);
        car.add(bumperRing, hull, hood, seatBack, pole, headL, headR);
        group.add(car);
        bumperCars.push(car);

        addSeatAnchor(car, -0.24, 0.06, -0.05, 0, 'ride');
        addSeatAnchor(car, 0.24, 0.06, -0.05, 0, 'ride');
      }

      const bcLight = new THREE.PointLight('#38bdf8', 0, 18);
      bcLight.position.set(0, 4.1, 0);
      if (!isSoftwareGl) group.add(bcLight);
      pointLights.push(bcLight);

      customAnimate = (t, _dt, _n, broken) => {
        for (let i = 0; i < bumperCars.length; i++) {
          const tt = (broken ? 0.5 : t) * (0.78 + (i % 3) * 0.16) + i * 1.45;
          const x = Math.sin(tt * 1.1 + i) * (bw * 0.32);
          const z = Math.cos(tt * 1.45 + i * 0.7) * (bd * 0.28);
          const vx = Math.cos(tt * 1.1 + i) * 1.1 * (bw * 0.32);
          const vz = -Math.sin(tt * 1.45 + i * 0.7) * 1.45 * (bd * 0.28);
          bumperCars[i].position.set(x, 0.44, z);
          bumperCars[i].rotation.y = Math.atan2(vx, vz);
        }
      };
      break;
    }

    case 'viking_pendulum': {
      addBasePlinth(group, bw - 0.8, bd - 0.8, '#334155', 0.38);
      // Heavy twin A-frame support towers
      [-3.4, 3.4].forEach((sx) => {
        const legF = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 15.2, 10), darkSteelMat);
        legF.position.set(sx * 0.72, 7.6, 2.2);
        legF.rotation.x = 0.28;
        legF.rotation.z = sx > 0 ? 0.14 : -0.14;
        legF.castShadow = true;
        const legB = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 15.2, 10), darkSteelMat);
        legB.position.set(sx * 0.72, 7.6, -2.2);
        legB.rotation.x = -0.28;
        legB.rotation.z = sx > 0 ? 0.14 : -0.14;
        legB.castShadow = true;
        group.add(legF, legB);
      });

      const axleHousing = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 4.6, 14), primaryMat));
      axleHousing.rotation.z = Math.PI / 2;
      axleHousing.position.y = 14.4;
      group.add(axleHousing);

      const pendulumPivot = new THREE.Group();
      pendulumPivot.position.y = 14.4;
      group.add(pendulumPivot);

      // Counterweight & main boom arm
      const counterweight = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(1.15, 14, 12), accentMat));
      counterweight.position.y = 2.6;
      const counterArm = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 2.6, 10), steelMat);
      counterArm.position.y = 1.3;
      const mainArm = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 11.4, 12), primaryMat));
      mainArm.position.y = -5.7;
      mainArm.castShadow = true;
      pendulumPivot.add(counterweight, counterArm, mainArm);

      // Spinning outward-facing 16-seat gondola ring
      const gondolaRing = new THREE.Group();
      gondolaRing.position.y = -11.4;
      pendulumPivot.add(gondolaRing);

      const ringTorus = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.26, 12, 24), accentMat));
      ringTorus.rotation.x = Math.PI / 2;
      const ringHub = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.7, 14), primaryMat));
      gondolaRing.add(ringTorus, ringHub);

      const ringGlowMat = new THREE.MeshStandardMaterial({
        color: '#a855f7',
        emissive: '#a855f7',
        emissiveIntensity: 0.35,
      });
      nightMaterials.push(ringGlowMat);
      const glowRim = new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.08, 8, 24), ringGlowMat);
      glowRim.rotation.x = Math.PI / 2;
      glowRim.position.y = -0.25;
      gondolaRing.add(glowRim);

      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const sx = Math.cos(a) * 2.55;
        const sz = Math.sin(a) * 2.55;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.72, 0.5), darkSteelMat);
        seat.position.set(sx, -0.35, sz);
        seat.rotation.y = Math.PI / 2 - a;
        const harness = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.14), primaryMat));
        harness.position.set(Math.cos(a) * 2.74, -0.2, Math.sin(a) * 2.74);
        harness.rotation.y = Math.PI / 2 - a;
        gondolaRing.add(seat, harness);
        addSeatAnchor(gondolaRing, Math.cos(a) * 2.58, -0.68, Math.sin(a) * 2.58, Math.PI / 2 - a, 'ride');
      }

      addSignBanner(group, 0, 1.95, bd / 2 - 0.65, 3.8, 0.75, building.accentColor, nightMaterials);
      const vpLight = new THREE.PointLight('#c084fc', 0, 20);
      vpLight.position.set(0, 12, 2);
      if (!isSoftwareGl) group.add(vpLight);
      pointLights.push(vpLight);

      customAnimate = (t, dt, _n, broken) => {
        if (broken) return;
        pendulumPivot.rotation.x = Math.sin(t * 1.18) * 1.65;
        gondolaRing.rotation.y += dt * 1.95;
      };

      getRideCameraTransform = (outPos, outLook) => {
        outPos.set(2.85, 0.55, 0);
        gondolaRing.localToWorld(outPos);
        outLook.set(9.5, 0.15, 0);
        gondolaRing.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'splash_flume': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#475569', 0.3);
      // Lower splash pool basin
      const poolBorder = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.2, 0.45, 5.2), stoneMat);
      poolBorder.position.set(0, 0.5, 1.8);
      poolBorder.receiveShadow = true;
      const poolWater = createWaterSurface(bw - 1.8, 4.6);
      poolWater.position.set(0, 0.58, 1.8);
      group.add(poolBorder, poolWater);

      // Closed smooth log-flume circuit curve with climb hill & steep splash drop
      const trackPts = [
        new THREE.Vector3(-4.6, 0.95, 2.2),
        new THREE.Vector3(-5.2, 2.2, -1.8),
        new THREE.Vector3(-3.2, 6.2, -3.2),
        new THREE.Vector3(0.4, 8.2, -2.8),
        new THREE.Vector3(3.4, 5.2, -0.4),
        new THREE.Vector3(4.4, 1.15, 2.2),
        new THREE.Vector3(0.0, 0.95, 2.6),
      ];
      const flumeCurve = new THREE.CatmullRomCurve3(trackPts, true, 'catmullrom', 0.45);
      const chuteGeo = new THREE.TubeGeometry(flumeCurve, 72, 0.56, 8, true);
      const chuteMesh = registerPrimary(new THREE.Mesh(chuteGeo, primaryMat));
      chuteMesh.castShadow = true;
      group.add(chuteMesh);

      const railGeo = new THREE.TubeGeometry(flumeCurve, 72, 0.64, 6, true);
      const railMesh = registerAccent(
        new THREE.Mesh(railGeo, createMat(building.accentColor, { wireframe: false, roughness: 0.75 })),
      );
      railMesh.position.y = -0.16;
      group.add(railMesh);

      // Timber support trestles under elevated hill
      [-4.4, -2.4, 0.2, 2.8].forEach((tx, idx) => {
        const h = idx === 2 ? 7.9 : idx === 1 ? 5.9 : 4.2;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, h, 0.35), woodMat);
        post.position.set(tx, h * 0.5 + 0.3, -2.4 + (idx === 3 ? 1.8 : 0));
        post.castShadow = true;
        group.add(post);
      });

      // Log boats gliding along the chute
      const boats: { mesh: THREE.Group; offset: number }[] = [];
      for (let i = 0; i < 3; i++) {
        const boat = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.35, 6, 10), woodMat);
        hull.rotation.x = Math.PI / 2;
        const trim = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 1.4), accentMat));
        trim.position.y = 0.22;
        boat.add(hull, trim);
        boat.castShadow = true;
        addSeatAnchor(boat, 0, 0.26, 0.28, 0, 'ride');
        addSeatAnchor(boat, 0, 0.26, -0.35, 0, 'ride');
        group.add(boat);
        boats.push({ mesh: boat, offset: i / 3 });
      }

      // Splash mist orbs at bottom of drop
      const splashMat = new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: '#7dd3fc',
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.72,
      });
      const splashes: THREE.Mesh[] = [];
      for (let s = 0; s < 8; s++) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), splashMat);
        sp.position.set(4.1, 1.1, 2.2);
        group.add(sp);
        splashes.push(sp);
      }

      addSignBanner(group, 0, 2.1, bd / 2 - 0.35, 4.4, 0.78, building.accentColor, nightMaterials);
      const _tmpPt = new THREE.Vector3();
      const _tmpNext = new THREE.Vector3();

      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        for (const b of boats) {
          const u = (t * 0.11 + b.offset) % 1;
          flumeCurve.getPointAt(u, _tmpPt);
          flumeCurve.getPointAt((u + 0.015) % 1, _tmpNext);
          const dx = _tmpNext.x - _tmpPt.x;
          const dy = _tmpNext.y - _tmpPt.y;
          const dz = _tmpNext.z - _tmpPt.z;
          const horiz = Math.hypot(dx, dz) || 1;
          b.mesh.position.set(_tmpPt.x, _tmpPt.y + 0.32, _tmpPt.z);
          b.mesh.rotation.set(-Math.atan2(dy, horiz), Math.atan2(dx, dz), 0, 'YXZ');
        }
        for (let s = 0; s < splashes.length; s++) {
          const ph = (t * 2.2 + s * 0.27) % 1;
          const ang = (s / splashes.length) * Math.PI * 2;
          splashes[s].position.set(
            4.1 + Math.cos(ang) * ph * 1.4,
            0.95 + Math.sin(ph * Math.PI) * 1.65,
            2.1 + Math.sin(ang) * ph * 1.4,
          );
          splashes[s].scale.setScalar(0.35 + (1 - ph) * 0.95);
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        const lead = boats[0].mesh;
        outPos.set(0, 0.95, 0.15);
        lead.localToWorld(outPos);
        outLook.set(0, 0.75, 5.5);
        lead.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'top_spin': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#1e293b', 0.32);
      const basin = createWaterSurface(bw - 2.6, bd - 2.6);
      basin.position.set(0, 0.34, 0);
      group.add(basin);

      // Twin heavy hydraulic A-towers
      [-4.2, 4.2].forEach((tx) => {
        const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 9.2, 10), darkSteelMat);
        leg1.position.set(tx, 4.8, 1.3);
        leg1.rotation.x = 0.25;
        leg1.castShadow = true;
        const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 9.2, 10), darkSteelMat);
        leg2.position.set(tx, 4.8, -1.3);
        leg2.rotation.x = -0.25;
        leg2.castShadow = true;
        const hubCap = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.55, 14), accentMat));
        hubCap.rotation.z = Math.PI / 2;
        hubCap.position.set(tx, 9.0, 0);
        group.add(leg1, leg2, hubCap);
      });

      const armPivot = new THREE.Group();
      armPivot.position.set(0, 9.0, 0);
      group.add(armPivot);

      [-3.85, 3.85].forEach((ax) => {
        const arm = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(0.48, 6.2, 0.68), primaryMat));
        arm.position.set(ax, -2.5, 0);
        arm.castShadow = true;
        const cw = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.15, 0.95), accentMat));
        cw.position.set(ax, 1.35, 0);
        armPivot.add(arm, cw);
      });

      const gondolaPivot = new THREE.Group();
      gondolaPivot.position.set(0, -5.4, 0);
      armPivot.add(gondolaPivot);

      const beam = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 7.6, 12), primaryMat));
      beam.rotation.z = Math.PI / 2;
      gondolaPivot.add(beam);

      const deck = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.24, 1.9), accentMat));
      deck.position.y = -0.35;
      gondolaPivot.add(deck);

      for (let i = 0; i < 9; i++) {
        const sx = -2.8 + i * 0.7;
        const seatF = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.45), darkSteelMat);
        seatF.position.set(sx, 0.12, 0.52);
        const seatB = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.45), darkSteelMat);
        seatB.position.set(sx, 0.12, -0.52);
        gondolaPivot.add(seatF, seatB);
        addSeatAnchor(gondolaPivot, sx, -0.1, 0.56, 0, 'ride');
        addSeatAnchor(gondolaPivot, sx, -0.1, -0.56, Math.PI, 'ride');
      }

      // Fountain jets underneath gondola
      const jetMat = new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        emissive: '#38bdf8',
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.78,
      });
      nightMaterials.push(jetMat);
      const jets: THREE.Mesh[] = [];
      for (let j = -2; j <= 2; j++) {
        const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 2.2, 8), jetMat);
        jet.position.set(j * 1.45, 1.35, 0);
        group.add(jet);
        jets.push(jet);
      }

      addSignBanner(group, 0, 1.85, bd / 2 - 0.3, 3.8, 0.72, building.accentColor, nightMaterials);

      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        armPivot.rotation.x = Math.sin(t * 0.95) * 1.38;
        gondolaPivot.rotation.x = t * 1.65 + Math.sin(t * 2.2) * 0.85;
        for (let j = 0; j < jets.length; j++) {
          const s = 0.65 + Math.abs(Math.sin(t * 4.5 + j * 0.8)) * 0.95;
          jets[j].scale.y = s;
          jets[j].position.y = 0.4 + s * 1.05;
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        outPos.set(0, 0.65, 0.85);
        gondolaPivot.localToWorld(outPos);
        outLook.set(0, 0.45, 6.5);
        gondolaPivot.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'space_shuttle': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#0f172a', 0.34);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(4.1, 4.4, 0.28, 16), darkSteelMat);
      pad.position.y = 0.46;
      const spire = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.05, 8.2, 14), primaryMat));
      spire.position.y = 4.6;
      spire.castShadow = true;
      group.add(pad, spire);

      const plasmaMat = new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#06b6d4',
        emissiveIntensity: 0.65,
      });
      nightMaterials.push(plasmaMat);
      const coreOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 1), plasmaMat);
      coreOrb.position.y = 9.4;
      group.add(coreOrb);

      const tiltHub = new THREE.Group();
      tiltHub.position.y = 6.2;
      group.add(tiltHub);

      const spinWheel = new THREE.Group();
      tiltHub.add(spinWheel);
      const outerRing = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(3.75, 0.18, 10, 28), accentMat));
      outerRing.rotation.x = Math.PI / 2;
      const glowRing = new THREE.Mesh(new THREE.TorusGeometry(3.75, 0.08, 8, 28), plasmaMat);
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.y = -0.15;
      spinWheel.add(outerRing, glowRing);

      const pods: THREE.Group[] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.7, 6), steelMat);
        spoke.rotation.z = Math.PI / 2;
        spoke.rotation.y = -a;
        spoke.position.set(Math.cos(a) * 1.85, 0, Math.sin(a) * 1.85);
        spinWheel.add(spoke);

        const pod = new THREE.Group();
        pod.position.set(Math.cos(a) * 3.75, 0, Math.sin(a) * 3.75);
        pod.rotation.y = -a;
        const body = registerPrimary(new THREE.Mesh(new THREE.CapsuleGeometry(0.44, 1.05, 6, 12), primaryMat));
        body.rotation.x = Math.PI / 2;
        const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), glassMat);
        canopy.position.set(0, 0.25, 0.2);
        const thruster = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.48, 8), plasmaMat);
        thruster.rotation.x = -Math.PI / 2;
        thruster.position.z = -0.95;
        pod.add(body, canopy, thruster);
        spinWheel.add(pod);
        pods.push(pod);
        addSeatAnchor(pod, 0, 0.05, 0.15, 0, 'ride');
        addSeatAnchor(pod, 0, 0.05, -0.25, 0, 'ride');
      }

      addSignBanner(group, 0, 1.9, bd / 2 - 0.35, 3.6, 0.72, building.accentColor, nightMaterials);
      const spLight = new THREE.PointLight('#22d3ee', 0, 20);
      spLight.position.set(0, 9.6, 0);
      if (!isSoftwareGl) group.add(spLight);
      pointLights.push(spLight);

      customAnimate = (t, dt, _n, broken) => {
        if (broken) return;
        tiltHub.rotation.z = Math.sin(t * 0.72) * 0.46;
        tiltHub.rotation.x = Math.cos(t * 0.58) * 0.22;
        spinWheel.rotation.y += dt * 1.65;
        coreOrb.rotation.y -= dt * 1.4;
        for (let i = 0; i < pods.length; i++) {
          pods[i].rotation.z = Math.sin(t * 2.1 + i) * 0.28;
        }
      };

      getRideCameraTransform = (outPos, outLook) => {
        const p = pods[0];
        outPos.set(0, 0.65, 0.1);
        p.localToWorld(outPos);
        outLook.set(0, 0.45, 5.5);
        p.localToWorld(outLook);
        return true;
      };
      break;
    }

    case 'haunted_house': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#1e293b', 0.45);
      const body = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.8, 6.4), primaryMat));
      body.position.set(0, 2.85, -0.3);
      group.add(body);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.4, 3.2, 4), darkSteelMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.set(0, 6.85, -0.3);
      roof.castShadow = true;
      group.add(roof);

      // Gothic bell tower & stone chimney
      const tower = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 7.2, 8), primaryMat));
      tower.position.set(-3.2, 3.8, 1.8);
      group.add(tower);
      const spire = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.2, 8), accentMat));
      spire.position.set(-3.2, 8.9, 1.8);
      group.add(spire);
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.8, 0.95), stoneMat);
      chimney.position.set(2.8, 6.6, -1.6);
      group.add(chimney);

      // Porch portico + double doors + wrought iron fence + tombstones + pumpkins
      const portico = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.32, 1.8), darkSteelMat);
      portico.position.set(0, 3.1, 3.5);
      group.add(portico);
      [-1.3, 1.3].forEach((px) => {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.7, 8), stoneMat);
        col.position.set(px, 1.75, 4.1);
        group.add(col);
      });
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.5, 0.2), woodMat);
      door.position.set(0, 1.7, 2.95);
      group.add(door);

      addSafetyRailing(group, -5.2, 4.4, -1.5, 4.4, 0.45, darkSteelMat, 0.95);
      addSafetyRailing(group, 1.5, 4.4, 5.2, 4.4, 0.45, darkSteelMat, 0.95);

      // Crooked tombstones & glowing jack-o-lanterns
      [
        [3.6, 3.5, 0.14],
        [4.5, 2.8, -0.18],
      ].forEach(([tx, tz, tilt]) => {
        const tomb = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.05, 0.22), stoneMat);
        tomb.position.set(tx, 0.95, tz);
        tomb.rotation.z = tilt;
        group.add(tomb);
      });

      const winMat = new THREE.MeshStandardMaterial({
        color: '#c084fc',
        emissive: '#a855f7',
        emissiveIntensity: 0.5,
        roughness: 0.45,
      });
      nightMaterials.push(winMat);
      [-2.2, 0, 2.2].forEach((wx) => {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.3, 0.2), winMat);
        win.position.set(wx, 3.5, 2.95);
        group.add(win);
      });
      const pumpkinMat = new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#ea580c', emissiveIntensity: 0.4 });
      nightMaterials.push(pumpkinMat);
      [-1.1, 1.1].forEach((jx) => {
        const pump = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), pumpkinMat);
        pump.position.set(jx, 0.72, 4.1);
        group.add(pump);
      });

      // Ghost-Train Porch Track & Haunted 4-Seat Mine Cart so ticket holders visibly ride around the manor!
      const trackMat = createMat('#475569', { roughness: 0.55, metalness: 0.65 });
      const trackCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-4.5, 0.52, 3.65),
          new THREE.Vector3(-1.8, 0.52, 4.35),
          new THREE.Vector3(1.8, 0.52, 4.35),
          new THREE.Vector3(4.5, 0.52, 3.65),
          new THREE.Vector3(4.8, 0.52, 1.8),
          new THREE.Vector3(3.4, 0.52, 0.2),
          new THREE.Vector3(0, 0.52, 3.35),
          new THREE.Vector3(-3.4, 0.52, 0.2),
          new THREE.Vector3(-4.8, 0.52, 1.8),
        ],
        true,
      );
      const ghostTrack = new THREE.Mesh(new THREE.TubeGeometry(trackCurve, 44, 0.09, 6, true), trackMat);
      group.add(ghostTrack);

      const ghostCart = new THREE.Group();
      const cartHull = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.56, 2.05), primaryMat));
      cartHull.position.y = 0.34;
      cartHull.castShadow = true;
      const cartTrim = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.14, 2.12), accentMat));
      cartTrim.position.y = 0.62;
      const cartLantern = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        createMat('#a855f7', { emissive: '#c084fc', emissiveIntensity: 0.9 }),
      );
      cartLantern.position.set(0, 0.85, 0.98);
      ghostCart.add(cartHull, cartTrim, cartLantern);
      [
        [-0.26, 0.36],
        [0.26, 0.36],
        [-0.26, -0.36],
        [0.26, -0.36],
      ].forEach(([sx, sz]) => {
        addSeatAnchor(ghostCart, sx, 0.18, sz, 0, 'ride');
      });
      group.add(ghostCart);

      // Floating spooky ghost hovering above the porch
      const ghostMat = createMat('#e2e8f0', { emissive: '#a855f7', emissiveIntensity: 0.35, roughness: 0.4 });
      const spookyGhost = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.05, 10), ghostMat);
      spookyGhost.position.set(2.4, 2.6, 3.6);
      group.add(spookyGhost);

      const pLight = new THREE.PointLight('#a855f7', 0, 14);
      pLight.position.set(0, 4, 4.5);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      const ghostPos = new THREE.Vector3();
      const ghostNext = new THREE.Vector3();
      customAnimate = (t, _dt, isNight, broken) => {
        winMat.emissiveIntensity = (isNight ? 1.3 : 0.35) + Math.sin(t * 7.5) * 0.2;
        if (broken) return;
        const u = (t * 0.085) % 1;
        trackCurve.getPointAt(u, ghostPos);
        trackCurve.getPointAt((u + 0.015) % 1, ghostNext);
        ghostCart.position.copy(ghostPos);
        ghostCart.lookAt(ghostNext.x + group.position.x, ghostNext.y, ghostNext.z + group.position.z);
        // Compute local yaw safely relative to track curve tangent
        const dx = ghostNext.x - ghostPos.x;
        const dz = ghostNext.z - ghostPos.z;
        ghostCart.rotation.set(0, Math.atan2(dx, dz), 0);
        spookyGhost.position.y = 2.65 + Math.sin(t * 2.4) * 0.35;
        spookyGhost.rotation.y = t * 1.1;
      };
      break;
    }

    case 'kids_zone': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#fde68a', 0.3);
      // 4 pastel castle towers + crenellated castle walls + colorful slide + spinning cups
      const towerCoords: [number, number, string][] = [
        [-3.8, -2.8, '#ec4899'],
        [3.8, -2.8, '#3b82f6'],
        [-3.8, 2.8, '#f59e0b'],
        [3.8, 2.8, '#10b981'],
      ];
      towerCoords.forEach(([tx, tz, col]) => {
        const tMesh = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 3.4, 12), primaryMat));
        tMesh.position.set(tx, 1.9, tz);
        group.add(tMesh);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(1.35, 1.8, 12), createMat(col, { roughness: 0.68 }));
        cap.position.set(tx, 4.5, tz);
        cap.castShadow = true;
        group.add(cap);
        const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8, 6), steelMat);
        flagPole.position.set(tx, 5.7, tz);
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.3, 0.04), createMat(col, { roughness: 0.7 }));
        flag.position.set(tx + 0.28, 5.9, tz);
        group.add(flagPole, flag);
      });
      // Connecting castle walls
      const backWall = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(6.8, 2.2, 0.6), primaryMat));
      backWall.position.set(0, 1.4, -2.8);
      group.add(backWall);

      // Center bouncy dome
      const dome = registerAccent(
        new THREE.Mesh(new THREE.SphereGeometry(2.5, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), accentMat),
      );
      dome.position.set(0, 0.3, -0.4);
      group.add(dome);

      // Curved playground slide descending from left tower
      const slideChute = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.16, 3.2),
        createMat('#f43f5e', { roughness: 0.5 }),
      );
      slideChute.position.set(-2.2, 1.35, 0.4);
      slideChute.rotation.set(0.55, 0.5, 0);
      slideChute.castShadow = true;
      group.add(slideChute);

      // Mini spinning teacups
      const spinner = new THREE.Group();
      spinner.position.set(0.6, 0.45, 2.7);
      group.add(spinner);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.1, 0.18, 18), stoneMat);
      spinner.add(pad);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const cx = Math.cos(a) * 1.25;
        const cz = Math.sin(a) * 1.25;
        const cup = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.45, 0.6, 12), accentMat));
        cup.position.set(cx, 0.35, cz);
        spinner.add(cup);
        addSeatAnchor(spinner, cx - 0.18, -0.04, cz, Math.PI / 2, 'sit');
        addSeatAnchor(spinner, cx + 0.18, -0.04, cz, -Math.PI / 2, 'sit');
      }
      // Playground castle & dome play spots
      addSeatAnchor(group, -2.2, 0.32, 2.2, 0, 'celebrate');
      addSeatAnchor(group, -1.6, 0.32, 3.1, Math.PI * 0.2, 'celebrate');
      addSeatAnchor(group, 2.4, 0.32, 1.4, -Math.PI * 0.3, 'celebrate');
      addSeatAnchor(group, 2.6, 0.32, -1.0, Math.PI * 0.5, 'stand');
      addSeatAnchor(group, 0, 2.65, -0.4, 0, 'celebrate');
      customAnimate = (_t, dt, _n, broken) => {
        if (!broken) spinner.rotation.y += dt * 1.6;
      };
      break;
    }

    case 'water_park': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#e2e8f0', 0.35);

      // Deep recessed tiled wave-pool basin + lane stripes + coping curb
      const basinFloorMat = createMat('#0ea5e9', { roughness: 0.45 });
      const basinWallMat = createMat('#0369a1', { roughness: 0.5 });
      const basinFloor = new THREE.Mesh(new THREE.BoxGeometry(bw - 2.4, 0.08, bd - 2.4), basinFloorMat);
      basinFloor.position.y = 0.08;
      basinFloor.receiveShadow = true;
      group.add(basinFloor);
      [
        [0, -(bd - 2.4) / 2, bw - 2.3, 0.18],
        [0, (bd - 2.4) / 2, bw - 2.3, 0.18],
        [-(bw - 2.4) / 2, 0, 0.18, bd - 2.3],
        [(bw - 2.4) / 2, 0, 0.18, bd - 2.3],
      ].forEach(([cx, cz, w, d]) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(w, 0.36, d), basinWallMat);
        curb.position.set(cx, 0.26, cz);
        group.add(curb);
      });

      const pool = createWaterSurface(bw - 2.5, bd - 2.5);
      pool.position.y = 0.31; // world water surface ~0.42
      group.add(pool);
      waterMeshes.push(pool);

      // Animated wave-pool crest foam bands rolling smoothly toward front shore
      const waveFoamMat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const waveBars: THREE.Mesh[] = [];
      for (let wi = 0; wi < 3; wi++) {
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(bw - 3.6, 0.42), waveFoamMat);
        bar.rotation.x = -Math.PI / 2;
        bar.position.set(0, 0.435, -3 + wi * 3.2);
        group.add(bar);
        waveBars.push(bar);
      }

      // Multi-story slide launch tower with external stairway & railings
      const tower = new THREE.Mesh(new THREE.BoxGeometry(3.2, 10.2, 3.2), stoneMat);
      tower.position.set(-4.5, 5.2, -3.2);
      tower.castShadow = true;
      group.add(tower);
      const towerRoof = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(2.8, 2.2, 4), accentMat));
      towerRoof.rotation.y = Math.PI / 4;
      towerRoof.position.set(-4.5, 11.4, -3.2);
      group.add(towerRoof);
      addSafetyRailing(group, -6.2, -1.5, -2.8, -1.5, 4.0, steelMat);

      // Spiral water slide tube
      const slidePts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        const angle = u * Math.PI * 2.2;
        const r = 2.0 + u * 3.8;
        slidePts.push(new THREE.Vector3(-1.5 + Math.cos(angle) * r * 0.7, 9.2 * (1 - u) + 0.8, Math.sin(angle) * r * 0.7));
      }
      const slideCurve = new THREE.CatmullRomCurve3(slidePts);
      const slideMesh = registerPrimary(
        new THREE.Mesh(new THREE.TubeGeometry(slideCurve, 48, 0.62, 10, false), primaryMat),
      );
      group.add(slideMesh);

      // Dual high-speed kamikaze straight racing slide lane
      const speedPts = [
        new THREE.Vector3(-3.0, 9.0, -3.2),
        new THREE.Vector3(0.5, 5.4, -2.4),
        new THREE.Vector3(3.6, 2.4, -1.6),
        new THREE.Vector3(5.6, 0.75, -1.0),
      ];
      const speedCurve = new THREE.CatmullRomCurve3(speedPts);
      const speedSlide = registerAccent(
        new THREE.Mesh(new THREE.TubeGeometry(speedCurve, 28, 0.52, 8, false), accentMat),
      );
      group.add(speedSlide);

      // Fine splashdown spray droplets & expanding ripple rings at both slide exits
      const spiralEnd = slideCurve.getPointAt(1);
      const speedEnd = speedCurve.getPointAt(1);
      const wpDropCount = 56;
      const wpDropGeo = new THREE.SphereGeometry(0.055, 6, 5);
      const wpDropMat = new THREE.MeshPhysicalMaterial({
        color: '#f0f9ff',
        roughness: 0.08,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
      });
      const wpDrops = new THREE.InstancedMesh(wpDropGeo, wpDropMat, wpDropCount);
      wpDrops.frustumCulled = false;
      group.add(wpDrops);

      const wpRippleMat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const wpSplashRings: THREE.Mesh[] = [];
      [spiralEnd, speedEnd].forEach((ep) => {
        for (let r = 0; r < 2; r++) {
          const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 24), wpRippleMat.clone());
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(ep.x, 0.43, ep.z);
          group.add(ring);
          wpSplashRings.push(ring);
        }
      });

      // Tropical poolside cabana hut, lifeguard chair & animated Lifeguard
      const cabanaRoof = new THREE.Mesh(new THREE.ConeGeometry(1.9, 1.2, 6), woodMat);
      cabanaRoof.position.set(5.4, 2.6, 4.4);
      cabanaRoof.castShadow = true;
      group.add(cabanaRoof);
      [-0.9, 0.9].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.1, 6), woodMat);
        post.position.set(5.4 + px, 1.35, 4.4);
        group.add(post);
      });
      const lgChair = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.9, 0.8), createMat('#f8fafc', { roughness: 0.75 }));
      lgChair.position.set(-5.8, 1.3, 4.6);
      const buoy = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 6, 12), createMat('#ef4444', { roughness: 0.55 }));
      buoy.position.set(-5.3, 1.7, 4.6);
      buoy.rotation.y = Math.PI / 2;
      group.add(lgChair, buoy);

      const wpLifeguard = createArticulatedActor({
        shirt: '#ef4444',
        pants: '#fbbf24',
        hat: 'sunhat',
        hatColor: '#fef08a',
        swimsuit: true,
      });
      wpLifeguard.root.position.set(-5.8, 1.82, 4.6);
      wpLifeguard.root.rotation.y = Math.PI * 0.72;
      wpLifeguard.legL.rotation.x = -1.2;
      wpLifeguard.legR.rotation.x = -1.2;
      group.add(wpLifeguard.root);

      // Permanent animated wave-pool swimmers + float-ring swimmer so the pool is always vibrant
      const wpPermanentSwimmers = [
        {
          actor: createArticulatedActor({ shirt: '#06b6d4', pants: '#0e7490', swimsuit: true }),
          cx: -0.6,
          cz: 2.8,
          rx: 2.2,
          rz: 1.0,
          speed: 0.75,
          phase: 0,
        },
        {
          actor: createArticulatedActor({ shirt: '#f43f5e', pants: '#be123c', swimsuit: true }),
          cx: 2.4,
          cz: 1.2,
          rx: 1.8,
          rz: 1.1,
          speed: -0.68,
          phase: 2.1,
        },
      ];
      wpPermanentSwimmers.forEach((sw) => {
        sw.actor.bodyGroup.rotation.x = 1.36;
        sw.actor.head.rotation.x = -1.04;
        group.add(sw.actor.root);
      });

      const wpFloatRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.46, 0.16, 10, 18),
        createMat('#facc15', { roughness: 0.45 }),
      );
      wpFloatRing.rotation.x = Math.PI / 2;
      wpFloatRing.position.set(1.6, 0.45, -3.4);
      const wpFloater = createArticulatedActor({ shirt: '#ec4899', pants: '#9d174d', swimsuit: true });
      wpFloater.root.position.set(1.6, -0.05, -3.4);
      wpFloater.legL.rotation.x = -1.1;
      wpFloater.legR.rotation.x = -1.1;
      group.add(wpFloatRing, wpFloater.root);

      // Animated waterslide rider anchors + wave-pool NPC swimmers (at water surface y ~ 0.38!)
      const spiralSliderAnchor = addSeatAnchor(group, -1.5, 9.2, 0, 0, 'sit');
      const speedSliderAnchor = addSeatAnchor(group, -3.0, 9.0, -3.2, 0, 'sit');
      const waterSwimmerSpecs = [
        { cx: -3.2, cz: 2.4, rx: 1.4, rz: 0.7, spd: 0.7, ph: 0.2 },
        { cx: -1.4, cz: 3.9, rx: 1.6, rz: 0.6, spd: -0.65, ph: 1.1 },
        { cx: 0.6, cz: 3.1, rx: 1.5, rz: 0.7, spd: 0.72, ph: 2.0 },
        { cx: 2.5, cz: 3.8, rx: 1.3, rz: 0.6, spd: -0.6, ph: 2.9 },
        { cx: 3.8, cz: 2.1, rx: 1.1, rz: 0.8, spd: 0.68, ph: 3.6 },
        { cx: 1.1, cz: 0.7, rx: 1.4, rz: 0.7, spd: -0.74, ph: 4.3 },
        { cx: -0.9, cz: 1.7, rx: 1.2, rz: 0.7, spd: 0.62, ph: 5.0 },
        { cx: 3.1, cz: -3.2, rx: 1.2, rz: 0.6, spd: -0.66, ph: 5.8 },
        { cx: -2.4, cz: -0.4, rx: 1.1, rz: 0.7, spd: 0.7, ph: 1.7 },
        { cx: 0.2, cz: -2.6, rx: 1.5, rz: 0.6, spd: -0.64, ph: 3.2 },
      ];
      const waterSwimmers = waterSwimmerSpecs.map((ws) =>
        addSeatAnchor(group, ws.cx, 0.37, ws.cz, ws.ph, 'swim'),
      );

      const slidePosTmp = new THREE.Vector3();
      const slideLookTmp = new THREE.Vector3();
      const slideUp = new THREE.Vector3(0, 1, 0);
      const slideMatTmp = new THREE.Matrix4();
      const wpDropMatTmp = new THREE.Matrix4();
      const wpDropQuatTmp = new THREE.Quaternion();
      const wpDropPosTmp = new THREE.Vector3();
      const wpDropScaleTmp = new THREE.Vector3();

      customAnimate = (t, _dt, _night, broken) => {
        if (broken) return;
        const u1 = (t * 0.22) % 1;
        slideCurve.getPointAt(u1, slidePosTmp);
        slideCurve.getPointAt(Math.min(1, u1 + 0.04), slideLookTmp);
        slidePosTmp.y += 0.24;
        slideLookTmp.y += 0.24;
        spiralSliderAnchor.position.copy(slidePosTmp);
        slideMatTmp.lookAt(slideLookTmp, slidePosTmp, slideUp);
        spiralSliderAnchor.quaternion.setFromRotationMatrix(slideMatTmp);

        const u2 = (t * 0.34 + 0.45) % 1;
        speedCurve.getPointAt(u2, slidePosTmp);
        speedCurve.getPointAt(Math.min(1, u2 + 0.05), slideLookTmp);
        slidePosTmp.y += 0.22;
        slideLookTmp.y += 0.22;
        speedSliderAnchor.position.copy(slidePosTmp);
        slideMatTmp.lookAt(slideLookTmp, slidePosTmp, slideUp);
        speedSliderAnchor.quaternion.setFromRotationMatrix(slideMatTmp);

        // Moving wave-pool foam crests
        for (let wi = 0; wi < waveBars.length; wi++) {
          const prog = ((t * 0.28 + wi / waveBars.length) % 1);
          waveBars[wi].position.z = -5.2 + prog * 10.2;
          waveBars[wi].position.y = 0.435 + Math.sin(t * 2.5 + wi) * 0.015;
        }

        // Slide splashdown droplets + expanding ripple rings
        for (let i = 0; i < wpDropCount; i++) {
          const ep = i % 2 === 0 ? spiralEnd : speedEnd;
          const phase = ((t * 1.4 + i * 0.13) % 1);
          const ang = (i * 2.39996) % (Math.PI * 2);
          const spread = 0.2 + phase * 1.15;
          const arcY = 0.42 + phase * (1 - phase) * 2.6;
          wpDropPosTmp.set(ep.x + Math.cos(ang) * spread, arcY, ep.z + Math.sin(ang) * spread);
          wpDropScaleTmp.setScalar(1.0 - phase * 0.5);
          wpDropMatTmp.compose(wpDropPosTmp, wpDropQuatTmp, wpDropScaleTmp);
          wpDrops.setMatrixAt(i, wpDropMatTmp);
        }
        wpDrops.instanceMatrix.needsUpdate = true;

        for (let ri = 0; ri < wpSplashRings.length; ri++) {
          const ph = (t * 0.9 + (ri % 2) * 0.5) % 1;
          const sc = 0.8 + ph * 3.0;
          wpSplashRings[ri].scale.setScalar(sc);
          (wpSplashRings[ri].material as THREE.MeshBasicMaterial).opacity = (1 - ph) * 0.52;
        }

        // Lifeguard scans the wave pool
        wpLifeguard.head.rotation.y = Math.sin(t * 0.8) * 0.48;
        wpLifeguard.armR.rotation.x = -0.35 + Math.sin(t * 1.6) * 0.12;

        // Animate permanent wave-pool swimmers
        for (let i = 0; i < wpPermanentSwimmers.length; i++) {
          const sw = wpPermanentSwimmers[i];
          const a = t * sw.speed + sw.phase;
          const x = sw.cx + Math.cos(a) * sw.rx;
          const z = sw.cz + Math.sin(a) * sw.rz;
          const vx = -Math.sin(a) * sw.rx * sw.speed;
          const vz = Math.cos(a) * sw.rz * sw.speed;
          sw.actor.root.position.set(x, 0.25 + Math.sin(t * 2.4 + i) * 0.035, z);
          sw.actor.root.rotation.y = Math.atan2(vx, vz);
          const stroke = t * 5.8 + i * 2.1;
          sw.actor.bodyGroup.rotation.z = Math.sin(stroke) * 0.14;
          sw.actor.head.rotation.y = Math.sin(stroke * 0.5) * 0.25;
          sw.actor.armL.rotation.x = -stroke;
          sw.actor.armR.rotation.x = -stroke - Math.PI;
          sw.actor.legL.rotation.x = Math.sin(t * 12.5 + i) * 0.34;
          sw.actor.legR.rotation.x = -Math.sin(t * 12.5 + i) * 0.34;
        }

        // Floating ring bobs gently
        const floatY = Math.sin(t * 2.2) * 0.04;
        wpFloatRing.position.y = 0.45 + floatY;
        wpFloater.root.position.y = -0.05 + floatY;
        wpFloater.head.rotation.y = Math.sin(t * 0.9) * 0.3;

        // Real NPC swim anchors glide & bob smoothly along waves
        for (let si = 0; si < waterSwimmers.length; si++) {
          const spec = waterSwimmerSpecs[si];
          const a = t * spec.spd + spec.ph;
          const nx = spec.cx + Math.cos(a) * spec.rx;
          const nz = spec.cz + Math.sin(a) * spec.rz;
          const vx = -Math.sin(a) * spec.rx * spec.spd;
          const vz = Math.cos(a) * spec.rz * spec.spd;
          waterSwimmers[si].position.set(nx, 0.37 + Math.sin(t * 2.4 + si * 1.1) * 0.035, nz);
          waterSwimmers[si].rotation.y = Math.atan2(vx, vz);
        }
      };
      break;
    }

    case 'swimming_pool': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#f1f5f9', 0.35);

      const poolW = bw - 3.0;
      const poolD = bd - 3.0;

      // Recessed tiled pool basin + painted dark-blue lane lines + coping walls
      const floorMat = createMat('#38bdf8', { roughness: 0.42 });
      const tileWallMat = createMat('#0369a1', { roughness: 0.48 });
      const laneStripeMat = createMat('#0c4a6e', { roughness: 0.55 });
      const basinFloor = new THREE.Mesh(new THREE.BoxGeometry(poolW, 0.08, poolD), floorMat);
      basinFloor.position.y = 0.08;
      basinFloor.receiveShadow = true;
      group.add(basinFloor);

      [-2.1, 0, 2.1].forEach((lz) => {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(poolW - 1.4, 0.02, 0.24), laneStripeMat);
        stripe.position.set(0, 0.125, lz);
        group.add(stripe);
      });

      [
        [0, -poolD / 2, poolW + 0.24, 0.2],
        [0, poolD / 2, poolW + 0.24, 0.2],
        [-poolW / 2, 0, 0.2, poolD + 0.24],
        [poolW / 2, 0, 0.2, poolD + 0.24],
      ].forEach(([cx, cz, w, d]) => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.38, d), tileWallMat);
        wall.position.set(cx, 0.27, cz);
        group.add(wall);
      });

      // Underwater cyan resort pool lights glowing softly at night
      const poolGlowMat = new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.65,
        roughness: 0.2,
      });
      nightMaterials.push(poolGlowMat);
      [-3.0, 0, 3.0].forEach((lx) => {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12), poolGlowMat);
        lamp.position.set(lx, 0.125, -poolD / 2 + 0.35);
        group.add(lamp);
      });

      const pool = createWaterSurface(poolW, poolD);
      pool.position.y = 0.30; // water plane at world y = 0.41
      group.add(pool);
      waterMeshes.push(pool);

      // Floating swim lane ropes dividing swim lanes
      [-1.05, 1.05].forEach((laneZ) => {
        for (let f = -4.2; f <= 4.2; f += 0.75) {
          const floatBall = new THREE.Mesh(
            new THREE.SphereGeometry(0.11, 8, 8),
            createMat(Math.round(f * 2) % 2 === 0 ? '#ef4444' : '#f8fafc', { roughness: 0.55 }),
          );
          floatBall.position.set(f, 0.43, laneZ);
          group.add(floatBall);
        }
      });

      // Floating inflatable swim rings
      const swimRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.45, 0.16, 10, 18),
        createMat('#f97316', { roughness: 0.45 }),
      );
      swimRing.rotation.x = Math.PI / 2;
      swimRing.position.set(2.4, 0.44, -2.1);
      group.add(swimRing);

      // Diving board + steel pool entry ladders
      const board = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.7), accentMat));
      board.position.set(-bw / 2 + 2.0, 1.3, 0);
      group.add(board);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.0, 0.5), steelMat);
      stand.position.set(-bw / 2 + 1.2, 0.8, 0);
      group.add(stand);
      [-2.2, 2.2].forEach((lx) => {
        const rail = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.04, 6, 12, Math.PI), steelMat);
        rail.position.set(lx, 0.65, -bd / 2 + 1.45);
        rail.rotation.y = Math.PI / 2;
        group.add(rail);
      });

      // Elevated Lifeguard Chair + Live Lifeguard watching the pool
      const lgStand = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.45, 0.75), createMat('#f8fafc', { roughness: 0.7 }));
      lgStand.position.set(bw / 2 - 0.9, 1.05, -bd / 2 + 1.1);
      group.add(lgStand);
      const poolLifeguard = createArticulatedActor({
        shirt: '#ef4444',
        pants: '#facc15',
        hat: 'sunhat',
        hatColor: '#fef08a',
        swimsuit: true,
      });
      poolLifeguard.root.position.set(bw / 2 - 0.9, 1.38, -bd / 2 + 1.1);
      poolLifeguard.root.rotation.y = -Math.PI * 0.72;
      poolLifeguard.legL.rotation.x = -1.25;
      poolLifeguard.legR.rotation.x = -1.25;
      group.add(poolLifeguard.root);

      // Resort umbrellas + reclining sun loungers + seated guests (seats 0..2)
      [-3.5, 0, 3.5].forEach((ux) => {
        const lounger = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.24, 1.8), stoneMat);
        lounger.position.set(ux, 0.52, bd / 2 - 1.1);
        group.add(lounger);
        addSeatAnchor(group, ux, 0.22, bd / 2 - 1.05, Math.PI, 'sit');
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), woodMat);
        pole.position.set(ux + 0.6, 1.5, bd / 2 - 0.9);
        group.add(pole);
        const top = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(1.2, 0.55, 8), primaryMat));
        top.position.set(ux + 0.6, 2.65, bd / 2 - 0.9);
        group.add(top);
      });

      // 4 Permanent Active Swimmers (3 swimming laps horizontally + 1 floating in orange ring!) + expanding splash rings
      const poolActors = [
        {
          actor: createArticulatedActor({ shirt: '#0284c7', pants: '#0f172a', swimsuit: true }),
          laneZ: -2.15,
          minX: -3.8,
          maxX: 1.2,
          speed: 0.42,
          phase: 0.1,
        },
        {
          actor: createArticulatedActor({ shirt: '#10b981', pants: '#065f46', swimsuit: true }),
          laneZ: 0.0,
          minX: -3.4,
          maxX: 3.8,
          speed: 0.36,
          phase: 1.9,
        },
        {
          actor: createArticulatedActor({ shirt: '#f43f5e', pants: '#881337', swimsuit: true }),
          laneZ: 2.15,
          minX: -3.6,
          maxX: 3.6,
          speed: 0.44,
          phase: 3.7,
        },
      ];
      const splashRingMat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.46,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const poolSplashRings: THREE.Mesh[] = [];
      poolActors.forEach((sw) => {
        sw.actor.bodyGroup.rotation.x = 1.36;
        sw.actor.head.rotation.x = -1.04;
        group.add(sw.actor.root);

        const sRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.38, 20), splashRingMat.clone());
        sRing.rotation.x = -Math.PI / 2;
        sRing.position.set(0, 0.425, sw.laneZ);
        group.add(sRing);
        poolSplashRings.push(sRing);
      });

      const ringSwimmer = createArticulatedActor({ shirt: '#f59e0b', pants: '#b45309', swimsuit: true });
      ringSwimmer.root.position.set(2.4, -0.05, -2.1);
      ringSwimmer.legL.rotation.x = -1.1;
      ringSwimmer.legR.rotation.x = -1.1;
      group.add(ringSwimmer.root);

      // 10 Real NPC Swimmers swimming back & forth along pool lanes (at surface y = 0.37!)
      const npcLaneSpecs = [
        { laneZ: -2.55, minX: -4.0, maxX: 0.8, spd: 0.34, ph: 0.6 },
        { laneZ: -1.65, minX: -4.0, maxX: 3.8, spd: 0.38, ph: 2.2 },
        { laneZ: -0.45, minX: -3.6, maxX: 3.8, spd: 0.32, ph: 1.1 },
        { laneZ: 0.48, minX: -3.8, maxX: 3.6, spd: 0.36, ph: 3.9 },
        { laneZ: 1.65, minX: -3.9, maxX: 3.8, spd: 0.35, ph: 0.3 },
        { laneZ: 2.55, minX: -3.8, maxX: 3.9, spd: 0.39, ph: 2.8 },
        { laneZ: -2.1, minX: -3.8, maxX: 0.9, spd: 0.3, ph: 4.5 },
        { laneZ: 0.0, minX: -3.5, maxX: 3.5, spd: 0.33, ph: 5.1 },
        { laneZ: 2.1, minX: -3.5, maxX: 3.5, spd: 0.37, ph: 1.6 },
        { laneZ: 1.25, minX: -3.6, maxX: 3.6, spd: 0.31, ph: 4.0 },
      ];
      const poolSwimmers = npcLaneSpecs.map((ls) =>
        addSeatAnchor(group, (ls.minX + ls.maxX) * 0.5, 0.37, ls.laneZ, Math.PI / 2, 'swim'),
      );

      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;

        // Lifeguard scans across pool lanes
        poolLifeguard.head.rotation.y = Math.sin(t * 0.85) * 0.45;
        poolLifeguard.armL.rotation.x = -0.3 + Math.sin(t * 1.4) * 0.1;

        // Permanent lap swimmers swimming horizontally with strokes, kicks & expanding splash ripples
        for (let i = 0; i < poolActors.length; i++) {
          const sw = poolActors[i];
          const mid = (sw.minX + sw.maxX) * 0.5;
          const amp = (sw.maxX - sw.minX) * 0.5;
          const phase = t * sw.speed + sw.phase;
          const x = mid + Math.sin(phase) * amp;
          const vx = Math.cos(phase);
          sw.actor.root.position.set(x, 0.24 + Math.sin(t * 2.5 + i) * 0.03, sw.laneZ);
          sw.actor.root.rotation.y = vx >= 0 ? Math.PI / 2 : -Math.PI / 2;

          const stroke = t * 6.0 + i * 2.0;
          sw.actor.bodyGroup.rotation.z = Math.sin(stroke) * 0.16;
          sw.actor.head.rotation.y = Math.sin(stroke * 0.5) * 0.24;
          sw.actor.armL.rotation.x = -stroke;
          sw.actor.armR.rotation.x = -stroke - Math.PI;
          sw.actor.legL.rotation.x = Math.sin(t * 13.0 + i) * 0.35;
          sw.actor.legR.rotation.x = -Math.sin(t * 13.0 + i) * 0.35;

          const ripPh = (t * 1.15 + i * 0.33) % 1;
          poolSplashRings[i].position.set(x, 0.425, sw.laneZ);
          poolSplashRings[i].scale.setScalar(0.8 + ripPh * 2.4);
          (poolSplashRings[i].material as THREE.MeshBasicMaterial).opacity = (1 - ripPh) * 0.48;
        }

        // Swim ring floater bobs peacefully
        const bobRing = Math.sin(t * 2.1) * 0.04;
        swimRing.position.y = 0.44 + bobRing;
        ringSwimmer.root.position.y = -0.05 + bobRing;
        ringSwimmer.armL.rotation.z = -0.35 + Math.sin(t * 2.2) * 0.1;
        ringSwimmer.armR.rotation.z = 0.35 - Math.sin(t * 2.2) * 0.1;

        // Real visiting NPC swimmers swim smooth laps along their assigned lanes!
        for (let si = 0; si < poolSwimmers.length; si++) {
          const spec = npcLaneSpecs[si];
          const mid = (spec.minX + spec.maxX) * 0.5;
          const amp = (spec.maxX - spec.minX) * 0.5;
          const ph = t * spec.spd + spec.ph;
          const nx = mid + Math.sin(ph) * amp;
          const dir = Math.cos(ph) >= 0 ? Math.PI / 2 : -Math.PI / 2;
          poolSwimmers[si].position.set(nx, 0.37 + Math.sin(t * 2.3 + si * 0.95) * 0.03, spec.laneZ);
          poolSwimmers[si].rotation.y = dir;
        }
      };
      break;
    }

    case 'show_arena': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#475569', 0.4);
      // Curved amphitheater tiers wrapping behind (-Z) and ascending outward facing the stage (+Z)
      const makeArcTierGeo = (rIn: number, rOut: number, depth: number, aStart: number, aEnd: number) => {
        const s = new THREE.Shape();
        s.absarc(0, 0, rOut, aStart, aEnd, false);
        s.absarc(0, 0, rIn, aEnd, aStart, true);
        s.closePath();
        const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 22 });
        geo.rotateX(-Math.PI / 2);
        return ensureUv2(geo);
      };
      for (let r = 0; r < 3; r++) {
        const rIn = 3.6 + r * 0.78;
        const rOut = rIn + 0.78;
        const tierH = 0.75 + r * 0.72;
        const tier = registerPrimary(
          new THREE.Mesh(makeArcTierGeo(rIn, rOut, tierH, Math.PI * 0.08, Math.PI * 0.92), primaryMat),
        );
        tier.position.set(0, 0.4, 1.5);
        tier.castShadow = true;
        tier.receiveShadow = true;
        group.add(tier);

        const seatStrip = registerAccent(
          new THREE.Mesh(
            makeArcTierGeo(rIn + 0.14, rOut - 0.14, 0.18, Math.PI * 0.11, Math.PI * 0.89),
            accentMat,
          ),
        );
        seatStrip.position.set(0, 0.4 + tierH, 1.5);
        group.add(seatStrip);

        // 5 spectators seated along each curved bleacher tier facing the center stage
        const rMid = (rIn + rOut) * 0.5;
        const seatTopY = 0.4 + tierH + 0.18;
        for (let sIdx = 0; sIdx < 5; sIdx++) {
          const ang = Math.PI * (0.18 + (sIdx / 4) * 0.64);
          const sx = Math.cos(ang) * rMid;
          const sz = 1.5 - Math.sin(ang) * rMid;
          const ry = Math.atan2(0 - sx, 2.2 - sz);
          addSeatAnchor(group, sx, seatTopY - 0.42, sz, ry, 'sit');
        }
      }
      // Circular stage + performance hoop & pedestals + dual spotlight towers
      const stage = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 0.6, 24), woodMat);
      stage.position.set(0, 0.65, 2.2);
      stage.receiveShadow = true;
      group.add(stage);
      const arch = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.35, 10, 24, Math.PI), accentMat));
      arch.position.set(0, 3.5, 2.2);
      group.add(arch);
      const circusHoop = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.08, 8, 18),
        createMat('#facc15', { emissive: '#f59e0b', emissiveIntensity: 0.28, roughness: 0.35 }),
      );
      circusHoop.position.set(1.35, 2.05, 2.25);
      circusHoop.rotation.y = Math.PI * 0.38;
      const hoopStand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.1, 8), steelMat);
      hoopStand.position.set(1.35, 1.4, 2.25);
      group.add(circusHoop, hoopStand);

      [-4.2, 4.2].forEach((tx) => {
        const spotPole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 5.2, 8), steelMat);
        spotPole.position.set(tx, 2.8, 3.6);
        const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.55), darkSteelMat);
        lampHead.position.set(tx, 5.4, 3.6);
        group.add(spotPole, lampHead);
      });

      // Stage Sweeping Spotlight Cones & PointLight
      const stageBeamMat = new THREE.MeshBasicMaterial({
        color: '#fef08a',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const stageBeams: THREE.Mesh[] = [];
      [-2.8, 2.8].forEach((bx) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 5.2, 12, 1, true), stageBeamMat);
        cone.position.set(bx, 3.4, 2.6);
        group.add(cone);
        stageBeams.push(cone);
      });
      const arenaLight = new THREE.PointLight('#fde68a', 0, 16);
      arenaLight.position.set(0, 4.8, 2.2);
      if (!isSoftwareGl) group.add(arenaLight);
      pointLights.push(arenaLight);

      // --- LIVE STAGE PERFORMERS (always performing on stage facing the bleachers!) ---
      // 1. Center Stage Magician / MC with Magic Wand & Levitating Magic Orb
      const magician = createArticulatedActor({
        shirt: '#dc2626',
        pants: '#0f172a',
        hat: 'tophat',
        hatColor: '#1e1b4b',
      });
      magician.root.position.set(-0.15, 0.95, 2.05);
      magician.root.rotation.y = Math.PI; // Faces audience in -Z bleachers
      const wand = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 6), createMat('#0f172a'));
      wand.position.set(0, -0.45, 0.18);
      wand.rotation.x = Math.PI / 2;
      const wandTip = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 8),
        createMat('#fef08a', { emissive: '#facc15', emissiveIntensity: 0.8 }),
      );
      wandTip.position.set(0, -0.45, 0.44);
      magician.armR.add(wand, wandTip);
      const magicOrb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        createMat('#38bdf8', { emissive: '#06b6d4', emissiveIntensity: 0.75, roughness: 0.18 }),
      );
      magicOrb.position.set(-0.15, 2.35, 1.55);
      group.add(magician.root, magicOrb);

      // 2. Stage-Left Juggler / Acrobat tossing 3 colorful balls in parabolic arcs
      const juggler = createArticulatedActor({
        shirt: '#7c3aed',
        pants: '#facc15',
        hat: 'cap',
        hatColor: '#ec4899',
      });
      juggler.root.position.set(-1.75, 0.95, 2.3);
      juggler.root.rotation.y = Math.PI * 0.9;
      group.add(juggler.root);
      const juggleBalls = ['#ef4444', '#22c55e', '#facc15'].map((c) => {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), createMat(c, { roughness: 0.35 }));
        group.add(b);
        return b;
      });

      // 3. Stage-Right Performing Acrobat jumping cleanly through the Golden Hoop
      const acrobat = createArticulatedActor({
        shirt: '#ec4899',
        pants: '#f8fafc',
        hat: 'none',
      });
      acrobat.root.position.set(1.35, 0.95, 2.25);
      acrobat.root.rotation.order = 'YXZ';
      group.add(acrobat.root);

      const hoopYaw = Math.PI * 0.38;
      const hoopAxisX = Math.sin(hoopYaw);
      const hoopAxisZ = Math.cos(hoopYaw);

      customAnimate = (t, _dt, isNight, broken) => {
        stageBeamMat.opacity = isNight && !broken ? 0.22 : 0.06;
        if (broken) return;

        stageBeams[0].rotation.z = Math.sin(t * 1.9) * 0.35;
        stageBeams[1].rotation.z = -Math.sin(t * 1.9) * 0.35;

        // Magician gestures & levitates glowing orb
        magician.bodyGroup.position.y = Math.sin(t * 3.0) * 0.03;
        magician.armR.rotation.x = -1.35 + Math.sin(t * 3.6) * 0.45;
        magician.armL.rotation.x = -0.65 + Math.cos(t * 2.8) * 0.3;
        magician.armL.rotation.z = -0.35;
        magician.head.rotation.y = Math.sin(t * 1.6) * 0.32;
        magicOrb.position.set(-0.15 + Math.cos(t * 2.2) * 0.32, 2.42 + Math.sin(t * 3.4) * 0.22, 1.55);
        magicOrb.rotation.y = t * 2.4;
        magicOrb.rotation.x = t * 1.5;

        // Juggler arms & 3 parabolic juggling balls
        juggler.armL.rotation.x = -1.05 + Math.sin(t * 5.2) * 0.35;
        juggler.armR.rotation.x = -1.05 - Math.sin(t * 5.2) * 0.35;
        juggler.head.rotation.x = -0.22;
        for (let bi = 0; bi < juggleBalls.length; bi++) {
          const ph = ((t * 1.15 + bi / 3) % 1);
          const side = Math.sin(ph * Math.PI * 2) * 0.36;
          const arcH = Math.sin(ph * Math.PI) * 0.95;
          juggleBalls[bi].position.set(-1.75 + side, 2.05 + arcH, 1.95);
        }

        // Acrobat dives/jumps forward cleanly through the golden hoop!
        const acCycle = (t * 0.72) % 1;
        const arc = Math.sin(acCycle * Math.PI);
        const travel = (acCycle - 0.5) * 2.2;
        acrobat.root.position.set(1.35 + hoopAxisX * travel, 0.98 + arc * 1.25, 2.25 + hoopAxisZ * travel);
        acrobat.root.rotation.y = Math.atan2(hoopAxisX, hoopAxisZ);
        acrobat.root.rotation.x = 0.55 - Math.cos(acCycle * Math.PI) * 0.35;
        acrobat.armL.rotation.x = -2.6;
        acrobat.armR.rotation.x = -2.6;
        acrobat.legL.rotation.x = 0.35;
        acrobat.legR.rotation.x = -0.25;
      };
      break;
    }

    case 'animal_circus': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#334155', 0.36);

      const makeCircusArcGeo = (rIn: number, rOut: number, depth: number, aStart: number, aEnd: number) => {
        const s = new THREE.Shape();
        s.absarc(0, 0, rOut, aStart, aEnd, false);
        s.absarc(0, 0, rIn, aEnd, aStart, true);
        s.closePath();
        const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 26 });
        geo.rotateX(-Math.PI / 2);
        return ensureUv2(geo);
      };

      // Sawdust circus arena floor + red/gold raised performance curb
      const sawdustMat = createMat('#fde68a', { roughness: 0.92 });
      const arenaFloor = new THREE.Mesh(new THREE.CylinderGeometry(3.85, 3.95, 0.24, 32), sawdustMat);
      arenaFloor.position.set(0, 0.44, 0.25);
      arenaFloor.receiveShadow = true;
      group.add(arenaFloor);

      const ringCurb = registerPrimary(
        new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.22, 10, 36), primaryMat),
      );
      ringCurb.rotation.x = Math.PI / 2;
      ringCurb.position.set(0, 0.56, 0.25);
      group.add(ringCurb);

      const goldRingTrim = registerAccent(
        new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.08, 8, 36), accentMat),
      );
      goldRingTrim.rotation.x = Math.PI / 2;
      goldRingTrim.position.set(0, 0.74, 0.25);
      group.add(goldRingTrim);

      // Curved open-air spectator bleachers wrapping around sides & back (facing ring center)
      for (let tierIdx = 0; tierIdx < 3; tierIdx++) {
        const rIn = 4.2 + tierIdx * 0.78;
        const rOut = rIn + 0.76;
        const tierH = 0.65 + tierIdx * 0.65;
        const tierMesh = registerPrimary(
          new THREE.Mesh(makeCircusArcGeo(rIn, rOut, tierH, -Math.PI * 0.14, Math.PI * 1.14), primaryMat),
        );
        tierMesh.position.set(0, 0.36, 0.25);
        tierMesh.castShadow = true;
        tierMesh.receiveShadow = true;
        group.add(tierMesh);

        const cushion = registerAccent(
          new THREE.Mesh(makeCircusArcGeo(rIn + 0.12, rOut - 0.12, 0.16, -Math.PI * 0.11, Math.PI * 1.11), accentMat),
        );
        cushion.position.set(0, 0.36 + tierH, 0.25);
        group.add(cushion);

        // Seated cheering guests watching the animal circus!
        const seatCount = tierIdx === 0 ? 5 : tierIdx === 1 ? 5 : 6;
        const rMid = (rIn + rOut) * 0.5;
        const seatTopY = 0.36 + tierH + 0.16;
        for (let sIdx = 0; sIdx < seatCount; sIdx++) {
          const ang = -Math.PI * 0.04 + (sIdx / (seatCount - 1)) * (Math.PI * 1.08);
          const sx = Math.cos(ang) * rMid;
          const sz = 0.25 - Math.sin(ang) * rMid;
          const ry = Math.atan2(0 - sx, 0.25 - sz);
          addSeatAnchor(group, sx, seatTopY - 0.42, sz, ry, tierIdx === 2 && sIdx % 2 === 0 ? 'celebrate' : 'sit');
        }
      }

      // Open-air perimeter carnival awning valance & festive flags (leaves center sky completely open)
      const rimCanopy = new THREE.Mesh(
        new THREE.CylinderGeometry(6.35, 6.65, 0.65, 24, 1, true),
        awningMat,
      );
      rimCanopy.position.set(0, 4.95, 0.25);
      group.add(rimCanopy);

      const postCount = 8;
      const flagColors = ['#ef4444', '#facc15', '#38bdf8', '#22c55e', '#ec4899'];
      for (let i = 0; i < postCount; i++) {
        const ang = (i / postCount) * Math.PI * 2;
        if (Math.sin(ang) < -0.78) continue; // Keep front entrance clear
        const px = Math.cos(ang) * 6.42;
        const pz = 0.25 - Math.sin(ang) * 6.42;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 5.1, 8), steelMat);
        pole.position.set(px, 2.75, pz);
        pole.castShadow = true;
        const finial = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.65, 8), accentMat));
        finial.position.set(px, 5.55, pz);
        const flag = new THREE.Mesh(
          new THREE.BoxGeometry(0.68, 0.34, 0.04),
          createMat(flagColors[i % flagColors.length], { roughness: 0.6 }),
        );
        flag.position.set(px + Math.cos(ang) * 0.25, 5.25, pz - Math.sin(ang) * 0.25);
        flag.rotation.y = ang;
        group.add(pole, finial, flag);
      }

      // Crossed overhead spotlight truss arches + warm night stage lamps
      const trussArch = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.16, 8, 28, Math.PI), darkSteelMat);
      trussArch.position.set(0, 3.2, 0.25);
      trussArch.castShadow = true;
      group.add(trussArch);

      const spotGlowMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#fbbf24',
        emissiveIntensity: 0.45,
        roughness: 0.25,
      });
      nightMaterials.push(spotGlowMat);
      [-2.2, 0, 2.2].forEach((lx) => {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.42, 8), darkSteelMat);
        can.position.set(lx, 7.2 - Math.abs(lx) * 0.22, 0.25);
        can.rotation.x = 0.22;
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), spotGlowMat);
        lens.position.set(lx, 7.02 - Math.abs(lx) * 0.22, 0.32);
        group.add(can, lens);
      });
      const circusLight = new THREE.PointLight('#fde68a', 0, 18);
      circusLight.position.set(0, 6.2, 0.35);
      group.add(circusLight);
      pointLights.push(circusLight);

      // --- Live Circus Ringmaster / Animal Trainer directing the show ---
      const ringmaster = createArticulatedActor({
        shirt: '#b91c1c',
        pants: '#f8fafc',
        hat: 'tophat',
        hatColor: '#0f172a',
      });
      ringmaster.root.position.set(0, 0.56, 1.6);
      ringmaster.root.rotation.y = Math.PI * 0.85;
      const baton = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.012, 0.72, 6),
        createMat('#facc15', { roughness: 0.35 }),
      );
      baton.position.set(0, -0.45, 0.24);
      baton.rotation.x = Math.PI * 0.42;
      ringmaster.armR.add(baton);
      group.add(ringmaster.root);

      // --- Performing Animal Act 1: Circus Elephant on striped pedestal ---
      const elePedestal = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.96, 0.72, 14), primaryMat));
      elePedestal.position.set(0, 0.92, -0.85);
      const eleRim = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.14, 14), accentMat));
      eleRim.position.set(0, 1.24, -0.85);
      group.add(elePedestal, eleRim);

      const elephantGroup = new THREE.Group();
      elephantGroup.position.set(0, 1.32, -0.85);
      const eleSkinMat = createMat('#94a3b8', { roughness: 0.85 });
      const tuskMat = createMat('#fef9c3', { roughness: 0.4 });
      const eleBlanket = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.56, 0.9), primaryMat));
      eleBlanket.position.set(0, 0.84, -0.05);
      const eleBody = new THREE.Mesh(new THREE.SphereGeometry(0.58, 12, 10), eleSkinMat);
      eleBody.scale.set(0.92, 0.9, 1.18);
      eleBody.position.set(0, 0.78, -0.05);
      eleBody.castShadow = true;
      elephantGroup.add(eleBody, eleBlanket);
      [
        [-0.25, 0.35],
        [0.25, 0.35],
        [-0.25, -0.4],
        [0.25, -0.4],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.62, 8), eleSkinMat);
        leg.position.set(lx, 0.31, lz);
        elephantGroup.add(leg);
      });
      const eleHead = new THREE.Group();
      eleHead.position.set(0, 1.05, 0.58);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), eleSkinMat);
      const crown = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 8), accentMat));
      crown.position.set(0, 0.44, 0);
      const earL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.48, 0.38), eleSkinMat);
      earL.position.set(-0.38, 0.04, -0.08);
      earL.rotation.y = 0.35;
      const earR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.48, 0.38), eleSkinMat);
      earR.position.set(0.38, 0.04, -0.08);
      earR.rotation.y = -0.35;
      [-0.14, 0.14].forEach((tx) => {
        const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.36, 6), tuskMat);
        tusk.rotation.x = Math.PI * 0.42;
        tusk.position.set(tx, -0.14, 0.34);
        eleHead.add(tusk);
      });
      const eleTrunk = new THREE.Group();
      eleTrunk.position.set(0, -0.06, 0.32);
      const trunkUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.075, 0.48, 8), eleSkinMat);
      trunkUpper.rotation.x = Math.PI * 0.36;
      trunkUpper.position.set(0, -0.12, 0.18);
      const trunkTip = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.045, 0.32, 8), eleSkinMat);
      trunkTip.rotation.x = -0.45;
      trunkTip.position.set(0, -0.2, 0.44);
      eleTrunk.add(trunkUpper, trunkTip);
      eleHead.add(skull, crown, earL, earR, eleTrunk);
      elephantGroup.add(eleHead);
      group.add(elephantGroup);

      // --- Performing Animal Act 2: Balancing Sea Lion + Spinning Beach Ball ---
      const sealPedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.65, 0.62, 12),
        createMat('#0284c7', { roughness: 0.45 }),
      );
      sealPedestal.position.set(-1.95, 0.87, 0.45);
      group.add(sealPedestal);
      const sealGroup = new THREE.Group();
      sealGroup.position.set(-1.95, 1.18, 0.45);
      const sealMat = createMat('#334155', { roughness: 0.32, clearcoat: 0.45 });
      const sealBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.42, 6, 10), sealMat);
      sealBody.position.set(0, 0.32, 0);
      sealBody.rotation.x = 0.25;
      const sealHead = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 10), sealMat);
      sealHead.position.set(0, 0.68, 0.12);
      const sealBall = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 12, 10),
        createMat('#f43f5e', { roughness: 0.25, clearcoat: 0.55 }),
      );
      sealBall.position.set(0, 1.08, 0.16);
      const ballBand = new THREE.Mesh(
        new THREE.TorusGeometry(0.255, 0.025, 6, 16),
        createMat('#facc15', { roughness: 0.3 }),
      );
      sealBall.add(ballBand);
      sealGroup.add(sealBody, sealHead, sealBall);
      group.add(sealGroup);

      // --- Performing Animal Act 3: Glowing Golden Hoop & Articulated Leaping Tiger ---
      const hoopStand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.25, 8), steelMat);
      hoopStand.position.set(1.85, 1.18, 0.35);
      const hoopYawCircus = Math.PI * 0.42;
      const hoopRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.74, 0.07, 8, 22),
        createMat('#fbbf24', { emissive: '#f59e0b', emissiveIntensity: 0.35, roughness: 0.3 }),
      );
      hoopRing.position.set(1.85, 2.48, 0.35);
      hoopRing.rotation.y = hoopYawCircus;
      group.add(hoopStand, hoopRing);

      const tigerGroup = new THREE.Group();
      tigerGroup.rotation.order = 'YXZ';
      const tigerMat = createMat('#f97316', { roughness: 0.72 });
      const tigerBelly = createMat('#fef3c7', { roughness: 0.8 });
      const stripeMat = createMat('#0f172a', { roughness: 0.85 });
      const tBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.52, 6, 10), tigerMat);
      tBody.rotation.x = Math.PI / 2;
      const tHead = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 10), tigerMat);
      tHead.position.set(0, 0.12, 0.42);
      const tMuzzle = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), tigerBelly);
      tMuzzle.position.set(0, 0.05, 0.58);
      const tTail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.52, 6), tigerMat);
      tTail.rotation.x = Math.PI * 0.35;
      tTail.position.set(0, 0.16, -0.48);
      const tLegs: THREE.Mesh[] = [];
      [
        [-0.14, 0.25],
        [0.14, 0.25],
        [-0.14, -0.25],
        [0.14, -0.25],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.38, 6), tigerMat);
        leg.position.set(lx, -0.2, lz);
        tigerGroup.add(leg);
        tLegs.push(leg);
      });
      for (let st = -1; st <= 1; st++) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.06, 10), stripeMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(0, 0, st * 0.18);
        tigerGroup.add(band);
      }
      tigerGroup.add(tBody, tHead, tMuzzle, tTail);
      tigerGroup.position.set(1.85, 1.4, 0.35);
      group.add(tigerGroup);

      // --- Performing Animal Act 4: Trotting Circus Pony circling FORWARD around the Ring ---
      const ponyPivot = new THREE.Group();
      ponyPivot.position.set(0, 0.56, 0.25);
      const ponyGroup = new THREE.Group();
      ponyGroup.position.set(2.95, 0, 0);
      const ponyMat = createMat('#f8fafc', { roughness: 0.65 });
      const saddleMat = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.22, 0.46), primaryMat));
      saddleMat.position.set(0, 0.68, 0);
      const ponyBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.56, 6, 10), ponyMat);
      ponyBody.rotation.x = Math.PI / 2;
      ponyBody.position.set(0, 0.58, 0);
      ponyBody.castShadow = true;
      const ponyNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.44, 8), ponyMat);
      ponyNeck.position.set(0, 0.86, 0.34);
      ponyNeck.rotation.x = 0.45;
      const ponyHead = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.36), ponyMat);
      ponyHead.position.set(0, 1.04, 0.52);
      const plume = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.34, 6), accentMat));
      plume.position.set(0, 1.24, 0.44);
      const ponyTail = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 6), createMat('#e2e8f0', { roughness: 0.7 }));
      ponyTail.position.set(0, 0.56, -0.44);
      ponyTail.rotation.x = -0.6;
      ponyGroup.add(ponyBody, saddleMat, ponyNeck, ponyHead, plume, ponyTail);

      const ponyLegs: THREE.Group[] = [];
      [-0.13, 0.13].forEach((lx) => {
        [0.22, -0.22].forEach((lz) => {
          const legPiv = new THREE.Group();
          legPiv.position.set(lx, 0.48, lz);
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.48, 6), ponyMat);
          leg.position.y = -0.24;
          legPiv.add(leg);
          ponyGroup.add(legPiv);
          ponyLegs.push(legPiv);
        });
      });
      ponyPivot.add(ponyGroup);
      group.add(ponyPivot);

      // --- Full Circus Props, Juggling Clown & Ringside VIP Spectator Seats ---
      const circusClown = createArticulatedActor({
        shirt: '#facc15',
        pants: '#ef4444',
        hat: 'tophat',
        hatColor: '#38bdf8',
      });
      circusClown.root.position.set(-1.35, 0.56, 1.95);
      circusClown.root.rotation.y = Math.PI * 0.15;
      group.add(circusClown.root);

      // Juggling balls animated above clown's hands
      const jugBalls = ['#ef4444', '#22c55e', '#38bdf8'].map((col) => {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), createMat(col, { roughness: 0.3 }));
        group.add(b);
        return b;
      });

      // Circus Equipment Props: Striped Bass Drum, Seesaw Springboard, Unicycle & Safety Velvet Barrier Posts
      const bassDrum = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.42, 14), primaryMat));
      bassDrum.rotation.z = Math.PI / 2;
      bassDrum.position.set(1.25, 1.0, 1.95);
      const drumHead = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 0.44, 14),
        createMat('#fef9c3', { roughness: 0.65 }),
      );
      drumHead.rotation.z = Math.PI / 2;
      drumHead.position.set(1.25, 1.0, 1.95);
      group.add(bassDrum, drumHead);

      const springboard = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.42), accentMat);
      springboard.position.set(-2.3, 0.78, -1.6);
      springboard.rotation.z = 0.22;
      const fulcrum = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.28, 8), primaryMat);
      fulcrum.rotation.x = Math.PI / 2;
      fulcrum.position.set(-2.3, 0.66, -1.6);
      group.add(springboard, fulcrum);

      // Popcorn & Balloon Cart right beside Circus Front Entrance
      const popCart = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.85, 0.72), createMat('#dc2626', { roughness: 0.55 }));
      popCart.position.set(-4.35, 0.78, 5.2);
      const popGlass = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.65, 0.58), glassMat);
      popGlass.position.set(-4.35, 1.52, 5.2);
      const popRoof = new THREE.Mesh(new THREE.ConeGeometry(0.88, 0.45, 4), createMat('#facc15', { roughness: 0.45 }));
      popRoof.rotation.y = Math.PI / 4;
      popRoof.position.set(-4.35, 2.08, 5.2);
      group.add(popCart, popGlass, popRoof);

      // 4 Ringside VIP Cushioned Seats near the front curve (so total 20 seats!)
      [
        [-2.8, 4.75, 0.5],
        [-1.3, 5.05, 0.22],
        [1.3, 5.05, -0.22],
        [2.8, 4.75, -0.5],
      ].forEach(([vx, vz, vry]) => {
        const vipChair = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.58), accentMat));
        vipChair.position.set(vx, 0.58, vz);
        vipChair.rotation.y = vry + Math.PI;
        group.add(vipChair);
        addSeatAnchor(group, vx, 0.42, vz, vry + Math.PI, 'celebrate');
      });

      const tigerAxisX = Math.sin(hoopYawCircus);
      const tigerAxisZ = Math.cos(hoopYawCircus);

      customAnimate = (t, dt, _isNight, broken) => {
        if (broken) return;
        // Ringmaster directs show & cues animals
        ringmaster.root.rotation.y = Math.PI * 0.92 + Math.sin(t * 0.9) * 0.38;
        ringmaster.armR.rotation.x = -1.1 + Math.sin(t * 4.2) * 0.45;
        ringmaster.armL.rotation.x = -0.5 + Math.cos(t * 3.1) * 0.25;
        ringmaster.head.rotation.y = Math.sin(t * 1.4) * 0.3;

        // Clown juggles colorful circus balls!
        circusClown.armL.rotation.x = -1.25 + Math.sin(t * 6.4) * 0.42;
        circusClown.armR.rotation.x = -1.25 + Math.cos(t * 6.4) * 0.42;
        for (let bIdx = 0; bIdx < jugBalls.length; bIdx++) {
          const ph = t * 4.8 + (bIdx * Math.PI * 2) / 3;
          jugBalls[bIdx].position.set(
            -1.35 + Math.cos(ph) * 0.34,
            1.75 + Math.abs(Math.sin(ph)) * 0.85,
            2.25,
          );
        }

        // Elephant nods & raises trunk proudly
        eleHead.rotation.x = Math.sin(t * 2.1) * 0.14;
        eleTrunk.rotation.x = -0.55 + Math.sin(t * 3.0) * 0.48;
        earL.rotation.y = 0.35 + Math.sin(t * 4.2) * 0.18;
        earR.rotation.y = -0.35 - Math.sin(t * 4.2) * 0.18;

        // Sea lion claps & balances spinning ball
        sealBall.rotation.y += dt * 4.2;
        sealBall.rotation.z = Math.sin(t * 2.8) * 0.18;
        sealBall.position.y = 1.08 + Math.abs(Math.sin(t * 3.6)) * 0.14;
        sealHead.rotation.z = Math.sin(t * 2.8) * 0.12;

        // Tiger leaps FORWARD cleanly through the golden hoop!
        const jumpCycle = (t * 0.85) % 1;
        const arc = Math.sin(jumpCycle * Math.PI);
        const travel = (jumpCycle - 0.5) * 2.3;
        tigerGroup.position.set(
          1.85 + tigerAxisX * travel,
          1.15 + arc * 1.45,
          0.35 + tigerAxisZ * travel,
        );
        tigerGroup.rotation.y = Math.atan2(tigerAxisX, tigerAxisZ);
        tigerGroup.rotation.x = -Math.cos(jumpCycle * Math.PI) * 0.42;
        const frontStride = Math.sin(jumpCycle * Math.PI) * 0.65;
        tLegs[0].rotation.x = -frontStride;
        tLegs[1].rotation.x = -frontStride;
        tLegs[2].rotation.x = frontStride;
        tLegs[3].rotation.x = frontStride;

        // Circus pony trots FORWARD head-first around the outer sawdust track!
        // Because pony faces +Z at +X, negative Y rotation moves (+2.95, 0, 0) toward +Z!
        ponyPivot.rotation.y -= dt * 1.15;
        ponyGroup.position.y = Math.abs(Math.sin(t * 7.5)) * 0.12;
        const gallop = Math.sin(t * 9.0) * 0.55;
        ponyLegs[0].rotation.x = gallop;
        ponyLegs[1].rotation.x = -gallop;
        ponyLegs[2].rotation.x = -gallop;
        ponyLegs[3].rotation.x = gallop;
        ponyTail.rotation.x = -0.6 + Math.sin(t * 6.5) * 0.25;
      };
      break;
    }

    case 'music_stage': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#1e293b', 0.4);
      const stage = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(9.4, 1.1, 6.2), primaryMat));
      stage.position.set(0, 0.85, -1.0);
      group.add(stage);

      // Front stage stairs & barricade fence
      addSafetyRailing(group, -4.8, 3.8, 4.8, 3.8, 0.4, steelMat, 0.85);

      // Full Drum Kit on Stage (kick drum, snare, twin toms, twin brass cymbals) + mic stand & monitors
      const drumBass = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 12), accentMat);
      drumBass.rotation.x = Math.PI / 2;
      drumBass.position.set(0, 1.85, -1.7);
      const snare = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 10), stoneMat);
      snare.position.set(-0.42, 2.02, -1.55);
      const cymbalL = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.03, 12), createMat('#facc15', { metalness: 0.75, roughness: 0.28 }));
      cymbalL.position.set(-0.68, 2.48, -1.65);
      const cymbalR = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.03, 12), createMat('#facc15', { metalness: 0.75, roughness: 0.28 }));
      cymbalR.position.set(0.68, 2.48, -1.65);
      const micStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 1.35, 6), steelMat);
      micStand.position.set(0, 2.05, 0.85);
      const micHead = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), darkSteelMat);
      micHead.position.set(0, 2.75, 0.82);
      group.add(drumBass, snare, cymbalL, cymbalR, micStand, micHead);

      // Keyboard stand on stage-right
      const kbStand = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.85, 0.5), darkSteelMat);
      kbStand.position.set(2.15, 1.82, -0.2);
      const kbKeys = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.42), createMat('#f8fafc', { roughness: 0.35 }));
      kbKeys.position.set(2.15, 2.28, -0.18);
      group.add(kbStand, kbKeys);

      [-2.2, 0, 2.2].forEach((mx) => {
        const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.32, 0.45), darkSteelMat);
        wedge.position.set(mx, 1.55, 1.6);
        group.add(wedge);
      });

      // --- LIVE 4-PIECE BAND ALWAYS PERFORMING ON STAGE ---
      // 1. Lead Vocalist center front behind mic
      const vocalist = createArticulatedActor({ shirt: '#f43f5e', pants: '#0f172a', hat: 'none' });
      vocalist.root.position.set(0, 1.40, 0.35);
      group.add(vocalist.root);

      // 2. Electric Guitarist stage-left holding sculpted electric guitar
      const guitarist = createArticulatedActor({ shirt: '#6366f1', pants: '#1e293b', hat: 'cap', hatColor: '#facc15' });
      guitarist.root.position.set(-2.15, 1.40, -0.25);
      guitarist.root.rotation.y = 0.25;
      const guitarBody = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.5, 0.08), createMat('#ef4444', { roughness: 0.35, clearcoat: 0.4 }));
      guitarBody.rotation.z = 0.72;
      guitarBody.position.set(0.08, 0.85, 0.16);
      const guitarNeck = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.05), woodMat);
      guitarNeck.rotation.z = 0.72;
      guitarNeck.position.set(-0.22, 1.12, 0.16);
      guitarist.bodyGroup.add(guitarBody, guitarNeck);
      group.add(guitarist.root);

      // 3. Keyboardist stage-right behind synth
      const keyboardist = createArticulatedActor({ shirt: '#0ea5e9', pants: '#0f172a', hat: 'none' });
      keyboardist.root.position.set(2.15, 1.40, -0.68);
      keyboardist.root.rotation.y = -0.18;
      group.add(keyboardist.root);

      // 4. Drummer seated behind drum kit with drumsticks
      const drummer = createArticulatedActor({ shirt: '#facc15', pants: '#1e293b', hat: 'cap', hatColor: '#0f172a' });
      drummer.root.position.set(0, 1.24, -2.25);
      drummer.legL.rotation.x = -1.3;
      drummer.legR.rotation.x = -1.3;
      const stickL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, 0.42, 6), woodMat);
      stickL.position.set(0, -0.45, 0.18);
      stickL.rotation.x = Math.PI * 0.42;
      const stickR = stickL.clone();
      drummer.armL.add(stickL);
      drummer.armR.add(stickR);
      group.add(drummer.root);

      // Truss pillars & overhead rig + hanging stage spot cans
      [
        [-4.2, -3.5],
        [4.2, -3.5],
        [-4.2, 1.5],
        [4.2, 1.5],
      ].forEach(([tx, tz]) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.8, 0.4), steelMat);
        pillar.position.set(tx, 4.4, tz);
        pillar.castShadow = true;
        group.add(pillar);
      });
      const roof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.42, 5.8), darkSteelMat);
      roof.position.set(0, 7.8, -1.0);
      group.add(roof);

      // Giant speaker stacks with woofer cones
      [-3.6, 3.6].forEach((sx) => {
        const spk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.9, 1.2), darkSteelMat);
        spk.position.set(sx, 2.7, 1.0);
        group.add(spk);
        [2.0, 3.2].forEach((wy) => {
          const woofer = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 12), stoneMat);
          woofer.rotation.x = Math.PI / 2;
          woofer.position.set(sx, wy, 1.62);
          group.add(woofer);
        });
      });

      // Stage screen & pulsing LED equalizer bars
      const screenMat = new THREE.MeshStandardMaterial({
        color: building.accentColor,
        emissive: building.accentColor,
        emissiveIntensity: 0.55,
        roughness: 0.45,
      });
      nightMaterials.push(screenMat);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.8, 0.2), screenMat);
      screen.position.set(0, 3.4, -3.3);
      group.add(screen);

      const eqBarGeo = new THREE.BoxGeometry(0.36, 1.0, 0.12);
      const eqColors = ['#38bdf8', '#22d3ee', '#a855f7', '#ec4899', '#f43f5e', '#f43f5e', '#ec4899', '#a855f7', '#22d3ee', '#38bdf8'];
      const eqBars: THREE.Mesh[] = [];
      for (let ei = 0; ei < 10; ei++) {
        const barMat = new THREE.MeshStandardMaterial({
          color: eqColors[ei],
          emissive: eqColors[ei],
          emissiveIntensity: 0.9,
          roughness: 0.3,
        });
        nightMaterials.push(barMat);
        const bar = new THREE.Mesh(eqBarGeo, barMat);
        bar.position.set(-2.25 + ei * 0.5, 2.35, -3.14);
        group.add(bar);
        eqBars.push(bar);
      }

      const beamMat = new THREE.MeshBasicMaterial({
        color: building.accentColor,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const beamMat2 = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const beams: THREE.Mesh[] = [];
      [-2.4, -0.8, 0.8, 2.4].forEach((bx, bIdx) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.15, 7.6, 10, 1, true), bIdx % 2 === 0 ? beamMat : beamMat2);
        cone.position.set(bx, 4.4, -0.4);
        group.add(cone);
        beams.push(cone);
      });

      // Floating glowing 3D Musical Notes (♪ & ♫) rising from vocalist mic & giant speakers
      const noteHeadGeo = new THREE.SphereGeometry(0.11, 8, 8);
      const noteStemGeo = new THREE.BoxGeometry(0.036, 0.38, 0.036);
      const noteFlagGeo = new THREE.BoxGeometry(0.16, 0.06, 0.036);
      const noteBeamGeo = new THREE.BoxGeometry(0.24, 0.065, 0.036);
      const notePalette = ['#f43f5e', '#38bdf8', '#facc15', '#c084fc', '#4ade80', '#fb7185'];
      const noteMaterials = notePalette.map(
        (col) =>
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 1.15,
            roughness: 0.25,
          }),
      );
      interface StageNoteUnit {
        group: THREE.Group;
        originX: number;
        originY: number;
        originZ: number;
        phase: number;
        speed: number;
        driftX: number;
        driftZ: number;
      }
      const stageNotes: StageNoteUnit[] = [];
      const noteOrigins: [number, number, number][] = [
        [0, 2.85, 0.82],
        [-0.35, 2.95, 0.65],
        [0.35, 2.9, 0.72],
        [-3.45, 3.0, 1.55],
        [3.45, 3.0, 1.55],
      ];
      for (let ni = 0; ni < 14; ni++) {
        const ng = new THREE.Group();
        const mat = noteMaterials[ni % noteMaterials.length];
        const isDouble = ni % 3 === 0;
        const head1 = new THREE.Mesh(noteHeadGeo, mat);
        head1.scale.set(1.18, 0.85, 0.9);
        const stem1 = new THREE.Mesh(noteStemGeo, mat);
        stem1.position.set(0.09, 0.19, 0);
        ng.add(head1, stem1);
        if (isDouble) {
          const head2 = new THREE.Mesh(noteHeadGeo, mat);
          head2.scale.set(1.18, 0.85, 0.9);
          head2.position.set(0.22, 0.05, 0);
          const stem2 = new THREE.Mesh(noteStemGeo, mat);
          stem2.position.set(0.31, 0.24, 0);
          const beam = new THREE.Mesh(noteBeamGeo, mat);
          beam.position.set(0.20, 0.39, 0);
          beam.rotation.z = 0.22;
          ng.add(head2, stem2, beam);
        } else {
          const flag = new THREE.Mesh(noteFlagGeo, mat);
          flag.position.set(0.16, 0.35, 0);
          flag.rotation.z = -0.35;
          ng.add(flag);
        }
        const orig = noteOrigins[ni % noteOrigins.length];
        group.add(ng);
        stageNotes.push({
          group: ng,
          originX: orig[0],
          originY: orig[1],
          originZ: orig[2],
          phase: ni / 14,
          speed: 0.26 + (ni % 4) * 0.045,
          driftX: ((ni % 5) - 2) * 0.32,
          driftZ: 0.45 + (ni % 3) * 0.28,
        });
      }

      // Soft stage mist puffs along the stage edge
      const mistMat = new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const mistGeo = new THREE.SphereGeometry(0.62, 8, 6);
      const mistPuffs: THREE.Mesh[] = [];
      for (let mi = 0; mi < 6; mi++) {
        const puff = new THREE.Mesh(mistGeo, mistMat);
        puff.scale.set(1.5, 0.45, 1.1);
        puff.position.set(-3.0 + mi * 1.2, 1.48, 1.9);
        group.add(puff);
        mistPuffs.push(puff);
      }

      // Concert crowd cheering in front of stage (13 seats in audience area)
      for (let cIdx = -6; cIdx <= 6; cIdx++) {
        addSeatAnchor(group, cIdx * 0.68, 0.4, 4.25 + (Math.abs(cIdx) % 2) * 0.45, Math.PI, 'celebrate');
      }

      const pLight = new THREE.PointLight(building.accentColor, 0, 18);
      pLight.position.set(0, 5.5, 0);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      customAnimate = (t, _dt, isNight, broken) => {
        beamMat.opacity = isNight && !broken ? 0.26 : 0.07;
        beamMat2.opacity = isNight && !broken ? 0.22 : 0.05;
        mistMat.opacity = broken ? 0.0 : isNight ? 0.2 : 0.12;

        if (!broken) {
          beams[0].rotation.z = Math.sin(t * 2.2) * 0.48;
          beams[1].rotation.z = Math.cos(t * 2.6) * 0.36;
          beams[2].rotation.z = -Math.cos(t * 2.6) * 0.36;
          beams[3].rotation.z = -Math.sin(t * 2.2) * 0.48;

          // Equalizer bars dance to the beat
          for (let ei = 0; ei < eqBars.length; ei++) {
            const h = 0.35 + Math.abs(Math.sin(t * 6.8 + ei * 0.75) * Math.cos(t * 3.1 - ei * 0.4)) * 1.95;
            eqBars[ei].scale.y = h;
            eqBars[ei].position.y = 2.08 + h * 0.5;
          }

          // Floating musical notes spiral upward smoothly from singer & speakers
          for (let ni = 0; ni < stageNotes.length; ni++) {
            const n = stageNotes[ni];
            const u = (n.phase + t * n.speed) % 1;
            const sway = Math.sin(t * 3.4 + ni * 1.1) * 0.42;
            const s = u < 0.14 ? u / 0.14 : u > 0.78 ? Math.max(0.01, (1 - u) / 0.22) : 1.0;
            const noteScale = s * (isNight ? 1.15 : 0.96);
            n.group.visible = true;
            n.group.position.set(
              n.originX + n.driftX * u + sway,
              n.originY + u * 3.85,
              n.originZ + n.driftZ * u,
            );
            n.group.rotation.y = t * 1.3 + ni * 0.7;
            n.group.rotation.z = Math.sin(t * 2.8 + ni) * 0.24;
            n.group.scale.setScalar(noteScale);
          }

          // Stage edge haze drifts softly
          for (let mi = 0; mi < mistPuffs.length; mi++) {
            mistPuffs[mi].visible = true;
            mistPuffs[mi].position.x = -3.0 + mi * 1.2 + Math.sin(t * 1.1 + mi * 1.3) * 0.45;
            mistPuffs[mi].position.y = 1.46 + Math.sin(t * 1.8 + mi) * 0.08;
          }

          // Band jams dynamically on stage!
          vocalist.bodyGroup.position.y = Math.abs(Math.sin(t * 4.4)) * 0.06;
          vocalist.armR.rotation.x = -1.6 + Math.sin(t * 5.0) * 0.45;
          vocalist.armL.rotation.x = -0.95;
          vocalist.head.rotation.x = Math.sin(t * 4.4) * 0.12;

          guitarist.bodyGroup.rotation.z = Math.sin(t * 3.8) * 0.07;
          guitarist.armR.rotation.x = -0.85 + Math.sin(t * 11.0) * 0.28;
          guitarist.armL.rotation.x = -0.95;

          keyboardist.bodyGroup.position.y = Math.sin(t * 4.4) * 0.03;
          keyboardist.armL.rotation.x = -1.05 + Math.sin(t * 9.5) * 0.18;
          keyboardist.armR.rotation.x = -1.05 - Math.sin(t * 9.5) * 0.18;

          drummer.armL.rotation.x = -0.9 + Math.sin(t * 14.0) * 0.35;
          drummer.armR.rotation.x = -0.9 - Math.sin(t * 14.0) * 0.35;
          drummer.head.rotation.x = Math.sin(t * 7.0) * 0.14;
        } else {
          for (let ni = 0; ni < stageNotes.length; ni++) stageNotes[ni].group.visible = false;
          for (let mi = 0; mi < mistPuffs.length; mi++) mistPuffs[mi].visible = false;
        }
      };
      break;
    }

    case 'cinema_4d': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#334155', 0.4);
      const hall = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(9.6, 5.2, 7.0)), primaryMat));
      hall.position.set(0, 2.95, -0.5);
      group.add(hall);
      // Beveled Art-Deco arched entrance facade + warm theater lobby interior behind glass
      const frontArch = registerPrimary(
        new THREE.Mesh(createBeveledArchGeometry(9.4, 4.9, 0.75, 0.34, 0.68, 0.08), primaryMat),
      );
      frontArch.position.set(0, 0.4, 3.1);
      group.add(frontArch);
      const lobbyGlowMat = new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#f59e0b',
        emissiveIntensity: 0.4,
        roughness: 0.5,
      });
      nightMaterials.push(lobbyGlowMat);
      const lobbyBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.1), lobbyGlowMat);
      lobbyBackdrop.position.set(0, 1.95, 2.74);
      group.add(lobbyBackdrop);

      const dome = registerAccent(
        new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(3.8, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2)), accentMat),
      );
      dome.position.set(0, 5.4, -0.4);
      group.add(dome);
      // Red carpet, glass entrance doors & beveled marquee canopy + poster frames
      const carpet = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(2.6, 0.08, 2.4)), createMat('#dc2626', { roughness: 0.9 }));
      carpet.position.set(0, 0.42, 4.15);
      group.add(carpet);
      const doors = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.7, 0.16), glassMat);
      doors.position.set(0, 1.75, 3.45);
      group.add(doors);
      const marquee = registerAccent(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(6.4, 0.46, 1.7)), accentMat));
      marquee.position.set(0, 3.35, 4.1);
      group.add(marquee);
      [-3.15, 3.15].forEach((px) => {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.8, 0.16), darkSteelMat);
        frame.position.set(px, 2.05, 3.5);
        const poster = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.56, 0.18), lobbyGlowMat);
        poster.position.set(px, 2.05, 3.52);
        group.add(frame, poster);
      });
      // Open-Air 4D Motion Preview Terrace & Hydraulic Cinema Chairs + Animated 4D Screen + Popcorn Bar!
      const screenGlowMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.65,
        roughness: 0.25,
      });
      nightMaterials.push(screenGlowMat);
      const cinemaScreen = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.9, 0.12), screenGlowMat);
      cinemaScreen.position.set(-2.35, 1.55, 3.48);
      group.add(cinemaScreen);

      const motionRows: THREE.Group[] = [];
      [
        [-3.4, 4.25],
        [-2.35, 4.25],
        [-1.3, 4.25],
        [1.55, 4.25],
        [2.65, 4.25],
        [3.75, 4.25],
      ].forEach(([sx, sz]) => {
        const seatGrp = new THREE.Group();
        seatGrp.position.set(sx, 0.56, sz);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.28, 8), darkSteelMat);
        base.position.y = -0.05;
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.54), createMat('#dc2626', { roughness: 0.55 }));
        cushion.position.y = 0.12;
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.65, 0.12), createMat('#b91c1c', { roughness: 0.55 }));
        back.position.set(0, 0.45, 0.22);
        seatGrp.add(base, cushion, back);
        addSeatAnchor(seatGrp, 0, 0.05, 0, Math.PI, 'ride');
        group.add(seatGrp);
        motionRows.push(seatGrp);
      });

      // Popcorn & 3D Glasses Counter beside entrance
      const snackCounter = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.92, 0.62), accentMat);
      snackCounter.position.set(4.5, 0.86, 3.85);
      const popMaker = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.65, 0.48), glassMat);
      popMaker.position.set(4.5, 1.62, 3.85);
      group.add(snackCounter, popMaker);

      // Sculpted Lathe 3D projector lens housing + giant rooftop film reel
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.42, 20), darkSteelMat);
      reel.rotation.z = Math.PI / 2;
      reel.position.set(3.8, 6.2, 2.5);
      const reelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.48, 14), steelMat);
      reelHub.rotation.z = Math.PI / 2;
      reelHub.position.set(3.8, 6.2, 2.5);
      group.add(reel, reelHub);
      addSignBanner(group, 0, 4.45, 3.65, 5.8, 1.2, building.accentColor, nightMaterials);

      customAnimate = (t, dt, isNight, broken) => {
        if (broken) return;
        reel.rotation.x += dt * 1.4;
        screenGlowMat.emissiveIntensity = (isNight ? 1.15 : 0.65) + Math.sin(t * 4.5) * 0.22;
        for (let idx = 0; idx < motionRows.length; idx++) {
          motionRows[idx].rotation.x = Math.sin(t * 3.1 + idx * 0.45) * 0.14;
          motionRows[idx].position.y = 0.56 + Math.sin(t * 4.2 + idx * 0.4) * 0.06;
        }
      };
      break;
    }

    case 'vr_dome': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#0f172a', 0.42);
      const baseRing = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(4.35, 4.65, 2.2, 20), primaryMat));
      baseRing.position.y = 1.5;
      const dome = registerPrimary(
        new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), primaryMat),
      );
      dome.position.y = 2.55;
      group.add(baseRing, dome);

      const cyberGlowMat = new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#06b6d4',
        emissiveIntensity: 0.45,
      });
      nightMaterials.push(cyberGlowMat);

      for (let i = 0; i < 6; i++) {
        const rib = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(4.32, 0.12, 8, 28, Math.PI), accentMat));
        rib.rotation.y = (i / 6) * Math.PI;
        rib.position.y = 2.55;
        group.add(rib);
      }

      const portalArch = registerAccent(
        new THREE.Mesh(createBeveledArchGeometry(3.4, 2.4, 1.8, 0.35, 0.6, 0.06), accentMat),
      );
      portalArch.position.set(0, 0.42, bd / 2 - 1.2);
      const portalGlass = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 0.25), glassMat);
      portalGlass.position.set(0, 1.52, bd / 2 - 0.9);
      group.add(portalArch, portalGlass);

      // 6 Futuristic VR Motion Pods with glowing rings & handlebars on deck
      const vrPods: THREE.Group[] = [];
      [
        [-3.4, 3.55, 0.3],
        [-2.0, 3.85, 0.15],
        [2.0, 3.85, -0.15],
        [3.4, 3.55, -0.3],
        [-3.95, 1.65, 0.9],
        [3.95, 1.65, -0.9],
      ].forEach(([vx, vz, vry]) => {
        const pod = new THREE.Group();
        pod.position.set(vx, 0.56, vz);
        pod.rotation.y = vry;
        const ringBase = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.06, 8, 16), cyberGlowMat);
        ringBase.rotation.x = Math.PI / 2;
        const chair = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.65, 0.52), darkSteelMat);
        chair.position.set(0, 0.34, -0.08);
        const visorArm = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.36), cyberGlowMat);
        visorArm.position.set(0, 0.62, 0.28);
        pod.add(ringBase, chair, visorArm);
        addSeatAnchor(pod, 0, 0.06, 0, 0, 'ride');
        group.add(pod);
        vrPods.push(pod);
      });

      const holoGroup = new THREE.Group();
      holoGroup.position.y = 7.45;
      group.add(holoGroup);
      const holoRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.08, 8, 28), cyberGlowMat);
      const holoRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.07, 8, 24), cyberGlowMat);
      const holoCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), cyberGlowMat);
      holoGroup.add(holoRing1, holoRing2, holoCore);

      addSignBanner(group, 0, 3.6, bd / 2 - 0.45, 4.4, 0.78, building.accentColor, nightMaterials);
      const vrLight = new THREE.PointLight('#22d3ee', 0, 18);
      vrLight.position.set(0, 7.2, 2);
      if (!isSoftwareGl) group.add(vrLight);
      pointLights.push(vrLight);

      customAnimate = (t, dt, _n, broken) => {
        if (broken) return;
        holoRing1.rotation.y += dt * 1.4;
        holoRing1.rotation.x += dt * 0.6;
        holoRing2.rotation.z -= dt * 1.8;
        holoCore.rotation.y -= dt * 2.2;
        for (let idx = 0; idx < vrPods.length; idx++) {
          vrPods[idx].rotation.x = Math.sin(t * 2.6 + idx * 0.8) * 0.16;
          vrPods[idx].rotation.z = Math.cos(t * 2.2 + idx * 0.7) * 0.12;
        }
      };
      break;
    }

    case 'maze_garden': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#64748b', 0.28);
      const plaza = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.8, 0.08, bd - 0.8), stoneMat);
      plaza.position.y = 0.32;
      plaza.receiveShadow = true;
      group.add(plaza);

      const addHedge = (hx: number, hz: number, hw: number, hd: number) => {
        const hedge = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(hw, 1.55, hd), primaryMat));
        hedge.position.set(hx, 1.1, hz);
        group.add(hedge);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(hw + 0.08, 0.14, hd + 0.08), leafMat);
        cap.position.set(hx, 1.86, hz);
        group.add(cap);
      };
      addHedge(0, -bd / 2 + 0.9, bw - 1.4, 0.72);
      addHedge(-bw / 2 + 0.9, 0, 0.72, bd - 1.4);
      addHedge(bw / 2 - 0.9, 0, 0.72, bd - 1.4);
      addHedge(-bw * 0.29, bd / 2 - 0.9, bw * 0.34, 0.72);
      addHedge(bw * 0.29, bd / 2 - 0.9, bw * 0.34, 0.72);
      addHedge(-2.8, -1.8, 0.65, 5.4);
      addHedge(2.8, 1.2, 0.65, 5.4);
      addHedge(0, -3.2, 4.6, 0.65);
      addHedge(-0.6, 3.2, 4.4, 0.65);

      const arch = registerAccent(new THREE.Mesh(createBeveledArchGeometry(2.8, 2.3, 0.7, 0.25, 0.45, 0.05), accentMat));
      arch.position.set(0, 0.35, bd / 2 - 0.9);
      group.add(arch);

      const gemMat = new THREE.MeshStandardMaterial({
        color: '#fde047',
        emissive: '#f59e0b',
        emissiveIntensity: 0.35,
      });
      nightMaterials.push(gemMat);
      const centerPed = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.2, 1.1, 8), stoneMat);
      centerPed.position.y = 0.88;
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), gemMat);
      crystal.position.y = 2.6;
      group.add(centerPed, crystal);

      [
        [0, 1.4, Math.PI],
        [-1.5, 0, Math.PI / 2],
        [1.5, -0.4, -Math.PI / 2],
        [-4.2, -2.5, 0],
        [4.2, 2.4, Math.PI],
        [-4.2, 2.6, Math.PI / 2],
        [4.2, -2.6, -Math.PI / 2],
        [0, -1.8, 0],
        [-1.6, 4.3, 0],
        [1.6, -4.3, Math.PI],
      ].forEach(([mx, mz, ry], idx) => {
        addSeatAnchor(group, mx, 0.36, mz, ry, idx < 2 ? 'celebrate' : 'stand');
      });

      customAnimate = (_t, dt) => {
        crystal.rotation.y += dt * 1.2;
      };
      break;
    }

    case 'dolphin_bay': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#0369a1', 0.32);
      const poolRim = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.4, 0.55, 6.8), stoneMat);
      poolRim.position.set(0, 0.58, 1.4);
      poolRim.receiveShadow = true;
      const water = createWaterSurface(bw - 2.1, 6.1);
      water.position.set(0, 0.72, 1.4);
      group.add(poolRim, water);

      // Curved grandstands at rear
      for (let tier = 0; tier < 3; tier++) {
        const bench = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 2.2, 0.65, 1.15), primaryMat));
        bench.position.set(0, 0.65 + tier * 0.7, -2.5 - tier * 1.15);
        bench.castShadow = true;
        group.add(bench);
        for (let s = -4.2; s <= 4.2; s += 2.1) {
          addSeatAnchor(group, s, 0.98 + tier * 0.7, -2.5 - tier * 1.15, 0, 'sit');
        }
      }
      const canopy = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.6, 0.22, 3.8), accentMat));
      canopy.position.set(0, 5.2, -3.6);
      canopy.rotation.x = 0.14;
      [-5.2, 0, 5.2].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.9, 8), steelMat);
        post.position.set(px, 2.7, -5.0);
        group.add(post);
      });
      group.add(canopy);

      // Illuminated jumping hoop over center pool
      const hoopMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.45,
      });
      nightMaterials.push(hoopMat);
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.11, 10, 26), hoopMat);
      hoop.position.set(0, 2.55, 1.4);
      group.add(hoop);

      // Sculpted animated jumping dolphins
      const dolMat = createMat('#38bdf8', { roughness: 0.25, metalness: 0.15, clearcoat: 0.65 });
      const dolBellyMat = createMat('#f8fafc', { roughness: 0.35 });
      const buildDolphin = () => {
        const dg = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.1, 6, 12), dolMat);
        body.rotation.x = Math.PI / 2;
        const snout = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.48, 8), dolMat);
        snout.rotation.x = Math.PI / 2;
        snout.position.z = 0.88;
        const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.9, 6, 10), dolBellyMat);
        belly.rotation.x = Math.PI / 2;
        belly.position.y = -0.09;
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.44, 4), dolMat);
        fin.position.set(0, 0.36, -0.05);
        fin.rotation.x = -0.4;
        const fluke = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.32), dolMat);
        fluke.position.set(0, 0, -0.82);
        dg.add(body, snout, belly, fin, fluke);
        return dg;
      };
      const dolphin1 = buildDolphin();
      const dolphin2 = buildDolphin();
      group.add(dolphin1, dolphin2);

      addSignBanner(group, 0, 5.45, -1.7, 4.6, 0.78, building.accentColor, nightMaterials);

      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        const p1 = (t * 0.42) % 1;
        const a1 = p1 * Math.PI * 2;
        dolphin1.position.set(-Math.cos(a1) * 2.4, 0.55 + Math.sin(a1) * 2.35, 1.4);
        dolphin1.rotation.z = Math.cos(a1) * 1.15;
        dolphin1.rotation.y = Math.PI / 2;

        const p2 = (t * 0.42 + 0.5) % 1;
        const a2 = p2 * Math.PI * 2;
        dolphin2.position.set(Math.cos(a2) * 2.4, 0.55 + Math.sin(a2) * 2.2, 2.3);
        dolphin2.rotation.z = -Math.cos(a2) * 1.15;
        dolphin2.rotation.y = -Math.PI / 2;
      };
      break;
    }

    case 'laser_tag': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#0f172a', 0.34);
      const hull = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 3.8, 8), primaryMat));
      hull.position.set(0, 2.25, -0.2);
      hull.castShadow = true;
      const dome = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.4, 1.4, 8), accentMat));
      dome.position.set(0, 4.85, -0.2);
      group.add(hull, dome);

      const laserMat = new THREE.MeshStandardMaterial({
        color: '#c084fc',
        emissive: '#a855f7',
        emissiveIntensity: 0.7,
      });
      const cyanLaserMat = new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#06b6d4',
        emissiveIntensity: 0.7,
      });
      nightMaterials.push(laserMat, cyanLaserMat);

      const neonRing = new THREE.Mesh(new THREE.TorusGeometry(4.55, 0.1, 8, 24), laserMat);
      neonRing.rotation.x = Math.PI / 2;
      neonRing.position.set(0, 4.15, -0.2);
      group.add(neonRing);

      const turret = new THREE.Group();
      turret.position.set(0, 5.65, -0.2);
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 0.55, 10), darkSteelMat);
      const beam1 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6), cyanLaserMat);
      beam1.rotation.z = Math.PI / 3;
      beam1.position.set(1.6, 1.1, 0);
      const beam2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6), laserMat);
      beam2.rotation.z = -Math.PI / 3;
      beam2.position.set(-1.6, 1.1, 0);
      turret.add(dish, beam1, beam2);
      group.add(turret);

      // Open Neon Tactical Cover Barriers, Target Pylons & 8 Player Laser Stations
      [
        [-3.8, 3.85, 0],
        [-1.8, 4.15, 0],
        [1.8, 4.15, 0],
        [3.8, 3.85, 0],
      ].forEach(([bx, bz, bry]) => {
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 0.24), darkSteelMat);
        barrier.position.set(bx, 0.75, bz);
        barrier.rotation.y = bry;
        const trim = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.1, 0.26), cyanLaserMat);
        trim.position.set(bx, 1.15, bz);
        group.add(barrier, trim);
      });

      [
        [-4.2, 3.35, Math.PI],
        [-2.2, 3.65, Math.PI],
        [2.2, 3.65, Math.PI],
        [4.2, 3.35, Math.PI],
        [-4.9, 1.2, Math.PI / 2],
        [4.9, 1.2, -Math.PI / 2],
        [-4.9, -1.6, Math.PI / 2],
        [4.9, -1.6, -Math.PI / 2],
      ].forEach(([lx, lz, lry], idx) => {
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.42, 0.46, 0.08, 12),
          idx % 2 === 0 ? cyanLaserMat : laserMat,
        );
        pad.position.set(lx, 0.36, lz);
        group.add(pad);
        addSeatAnchor(group, lx, 0.38, lz, lry, idx % 2 === 0 ? 'celebrate' : 'stand');
      });

      addSignBanner(group, 0, 3.2, bd / 2 - 0.65, 4.8, 0.85, building.accentColor, nightMaterials);
      const ltLight = new THREE.PointLight('#a855f7', 0, 18);
      ltLight.position.set(0, 5.5, 1.5);
      if (!isSoftwareGl) group.add(ltLight);
      pointLights.push(ltLight);

      customAnimate = (_t, dt, _n, broken) => {
        if (broken) return;
        turret.rotation.y += dt * 1.45;
      };
      break;
    }

    case 'magic_theater': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#3b0764', 0.34);
      const hall = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.4, 4.4, bd - 1.8), primaryMat));
      hall.position.set(0, 2.55, -0.35);
      hall.castShadow = true;
      const arch = registerAccent(
        new THREE.Mesh(createBeveledArchGeometry(5.6, 3.5, 0.85, 0.45, 0.75, 0.06), accentMat),
      );
      arch.position.set(0, 0.35, bd / 2 - 1.1);
      group.add(hall, arch);

      // Giant Magician Top Hat & Floating Gold Stars on Roof
      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, 5.65, -0.35);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.22, 18), darkSteelMat);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.32, 2.25, 18), darkSteelMat);
      crown.position.y = 1.15;
      const ribbon = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.35, 0.36, 18), accentMat));
      ribbon.position.y = 0.32;
      hatGroup.add(brim, crown, ribbon);
      group.add(hatGroup);

      const starMat = new THREE.MeshStandardMaterial({
        color: '#fde047',
        emissive: '#facc15',
        emissiveIntensity: 0.65,
      });
      nightMaterials.push(starMat);
      const stars: THREE.Mesh[] = [];
      for (let i = 0; i < 4; i++) {
        const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), starMat);
        stars.push(st);
        group.add(st);
      }

      // Open-Air Red Velvet Magic Apron Stage + Animated Magician + Magic Orb Table + 8 Spectator Seats
      const apronStage = registerPrimary(
        new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.45, 2.2), createMat('#7f1d1d', { roughness: 0.7 })),
      );
      apronStage.position.set(0, 0.56, 3.45);
      group.add(apronStage);

      const magician = createArticulatedActor({
        shirt: '#1e1b4b',
        pants: '#0f172a',
        hat: 'tophat',
        hatColor: '#111827',
      });
      magician.root.position.set(-0.65, 0.78, 3.35);
      const wand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.52, 6),
        createMat('#f8fafc', { roughness: 0.3 }),
      );
      wand.rotation.x = Math.PI * 0.45;
      wand.position.set(0, -0.42, 0.2);
      magician.armR.add(wand);
      group.add(magician.root);

      // Levitating Magic Orb & Rabbit-in-Hat Table on Stage
      const magicTable = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.18, 0.72, 12), accentMat);
      magicTable.position.set(0.65, 1.12, 3.35);
      const magicOrb = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        createMat('#38bdf8', { emissive: '#0ea5e9', emissiveIntensity: 0.8 }),
      );
      magicOrb.position.set(0.65, 1.72, 3.35);
      group.add(magicTable, magicOrb);

      // 8 Velvet Spectator Chairs facing the Magic Stage!
      [
        [-3.6, 4.45],
        [-2.4, 4.45],
        [-1.2, 4.45],
        [0.0, 4.45],
        [1.2, 4.45],
        [2.4, 4.45],
        [3.6, 4.45],
        [4.6, 4.25],
      ].forEach(([sx, sz], idx) => {
        const chair = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.5), createMat('#9f1239', { roughness: 0.6 }));
        chair.position.set(sx, 0.56, sz);
        group.add(chair);
        addSeatAnchor(group, sx, 0.36, sz, Math.PI, idx % 3 === 0 ? 'celebrate' : 'sit');
      });

      addSignBanner(group, 0, 4.15, bd / 2 - 0.85, 4.8, 0.82, building.accentColor, nightMaterials);
      customAnimate = (t, dt, _n, broken) => {
        if (broken) return;
        hatGroup.position.y = 5.65 + Math.sin(t * 1.6) * 0.25;
        hatGroup.rotation.y += dt * 0.45;
        magician.armR.rotation.x = -1.15 + Math.sin(t * 3.8) * 0.35;
        magician.armL.rotation.x = -0.6 + Math.cos(t * 2.5) * 0.25;
        magicOrb.position.y = 1.75 + Math.sin(t * 3.2) * 0.16;
        for (let i = 0; i < stars.length; i++) {
          const a = t * 1.8 + (i * Math.PI) / 2;
          stars[i].position.set(Math.cos(a) * 2.5, 6.8 + Math.sin(t * 2.5 + i) * 0.45, Math.sin(a) * 2.5 - 0.35);
          stars[i].rotation.y += dt * 2.2;
        }
      };
      break;
    }

    case 'restaurant': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#cbd5e1', 0.34);
      const w = bw - 2.4;
      const d = bd - 2.8;
      const body = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w, 3.35, d)), primaryMat));
      body.position.set(0, 2.0, -0.8);
      group.add(body);

      // Beveled arched front portico + warm interior dining glow behind glass
      const portico = registerPrimary(
        new THREE.Mesh(createBeveledArchGeometry(w * 0.92, 3.15, 0.55, 0.52, 0.72, 0.06), primaryMat),
      );
      portico.position.set(0, 0.34, d / 2 - 0.75);
      group.add(portico);
      const diningGlowMat = new THREE.MeshStandardMaterial({
        color: '#ffedd5',
        emissive: '#fb923c',
        emissiveIntensity: 0.38,
        roughness: 0.55,
      });
      nightMaterials.push(diningGlowMat);
      const diningInterior = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.74, 2.1), diningGlowMat);
      diningInterior.position.set(0, 1.45, d / 2 - 0.95);
      group.add(diningInterior);

      // Pitched beveled gable roof + terracotta eaves
      const roofPeak = registerAccent(
        new THREE.Mesh(createBeveledGableGeometry(w + 0.8, 2.05, d + 0.7, 0.07), accentMat),
      );
      roofPeak.position.set(0, 3.66, -0.8);
      group.add(roofPeak);

      // Terracotta brick chimney
      const chimney = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.85, 2.3, 0.85)),
        createMat('#9a3412', {
          map: tex.brickPathMap,
          normalMap: tex.brickNormalMap,
          normalScale: new THREE.Vector2(0.5, 0.5),
          roughness: 0.9,
        }),
      );
      chimney.position.set(-w / 2 + 0.85, 5.05, -1.6);
      chimney.castShadow = true;
      group.add(chimney);

      // Panoramic glass dining windows & wooden pergola patio terrace
      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.64, 1.9, 0.14), glassMat);
      win.position.set(0, 1.5, d / 2 - 0.55);
      group.add(win);
      const pergola = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w * 0.95, 0.16, 2.1)), woodMat);
      pergola.position.set(0, 2.85, d / 2 + 0.5);
      pergola.castShadow = true;
      group.add(pergola);
      [-w * 0.4, w * 0.4].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 2.6, 8), woodMat);
        post.position.set(px, 1.6, d / 2 + 1.4);
        group.add(post);
        addPottedShrub(group, px + (px > 0 ? 0.55 : -0.55), 0.34, d / 2 + 1.4, stoneMat, leafMat);
      });

      // Chef & Glowing Kitchen Grill Counter visible behind panoramic dining glass
      const chef = createArticulatedActor({
        shirt: '#f8fafc',
        pants: '#1e293b',
        hat: 'tophat',
        hatColor: '#ffffff',
      });
      chef.root.position.set(0, 0.34, d / 2 - 0.82);
      group.add(chef.root);

      // Outdoor dining sets with umbrellas, chairs, tableware (plates, drinks, candles) & 6 seat anchors!
      const plateMat = createMat('#f8fafc', { roughness: 0.25 });
      const foodMat = createMat('#ea580c', { roughness: 0.6 });
      const drinkMat = createMat('#38bdf8', { roughness: 0.2 });
      [-1.8, 1.8].forEach((tx) => {
        const tz = bd / 2 - 0.95;
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 14), woodMat);
        tbl.position.set(tx, 0.9, tz);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), darkSteelMat);
        leg.position.set(tx, 0.6, tz);
        const umb = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.45, 10), awningMat));
        umb.position.set(tx, 2.35, tz);
        const uPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 6), woodMat);
        uPole.position.set(tx, 1.5, tz);

        // Candle lantern & menu stand on table center
        const candle = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.055, 0.14, 8),
          createMat('#fef08a', { emissive: '#f59e0b', emissiveIntensity: 0.6 }),
        );
        candle.position.set(tx, 1.01, tz);
        group.add(tbl, leg, umb, uPole, candle);

        [-0.78, 0.78].forEach((cx) => {
          const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.42), woodMat);
          chairSeat.position.set(tx + cx, 0.68, tz);
          const chairLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.34, 8), darkSteelMat);
          chairLeg.position.set(tx + cx, 0.49, tz);
          const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.4), woodMat);
          chairBack.position.set(tx + cx + (cx > 0 ? 0.17 : -0.17), 0.9, tz);
          group.add(chairSeat, chairLeg, chairBack);
          // Seat anchor facing table center
          addSeatAnchor(group, tx + cx, 0.36, tz, cx > 0 ? -Math.PI / 2 : Math.PI / 2, 'sit');

          // Dinner plate + dish + drink glass in front of each seat
          const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.025, 12), plateMat);
          plate.position.set(tx + cx * 0.46, 0.95, tz);
          const dish = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), foodMat);
          dish.scale.set(1, 0.45, 1);
          dish.position.set(tx + cx * 0.46, 0.98, tz);
          const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.11, 8), drinkMat);
          glass.position.set(tx + cx * 0.32, 1.0, tz + 0.16);
          group.add(plate, dish, glass);
        });
      });

      // 2 Front Terrace Counter Booth Seats beside entrance
      [-0.75, 0.75].forEach((bx) => {
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.48, 10), woodMat);
        stool.position.set(bx, 0.58, bd / 2 - 1.55);
        group.add(stool);
        addSeatAnchor(group, bx, 0.44, bd / 2 - 1.55, Math.PI, 'sit');
      });

      addSignBanner(group, 0, 3.65, d / 2 - 0.4, w * 0.65, 0.65, building.accentColor, nightMaterials);
      break;
    }

    case 'cafe': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#e2e8f0', 0.28);
      const w = bw - 2.0;
      const d = bd - 2.2;
      const body = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w, 3.0, d)), primaryMat));
      body.position.set(0, 1.78, -0.55);
      group.add(body);

      const archFront = registerPrimary(
        new THREE.Mesh(createBeveledArchGeometry(w * 0.94, 2.85, 0.45, 0.56, 0.7, 0.05), primaryMat),
      );
      archFront.position.set(0, 0.28, d / 2 - 0.48);
      group.add(archFront);

      const cafeGlowMat = new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#f59e0b',
        emissiveIntensity: 0.35,
        roughness: 0.55,
      });
      nightMaterials.push(cafeGlowMat);
      const cafeBackplane = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, 1.6), cafeGlowMat);
      cafeBackplane.position.set(0, 1.55, d / 2 - 0.62);
      group.add(cafeBackplane);

      const roofRim = registerAccent(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w + 0.45, 0.36, d + 0.45)), accentMat));
      roofRim.position.set(0, 3.4, -0.55);
      group.add(roofRim);

      // Sculpted LatheGeometry Espresso Cup + Saucer centerpiece on the roof
      const saucerProfile = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.75, 0.0),
        new THREE.Vector2(1.18, 0.16),
        new THREE.Vector2(1.12, 0.22),
        new THREE.Vector2(0.66, 0.09),
        new THREE.Vector2(0.0, 0.08),
      ];
      const saucer = new THREE.Mesh(ensureUv2(new THREE.LatheGeometry(saucerProfile, 24)), stoneMat);
      saucer.position.set(0, 3.58, -0.55);
      saucer.castShadow = true;

      const cupProfile = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.56, 0.0),
        new THREE.Vector2(0.72, 0.38),
        new THREE.Vector2(0.88, 0.92),
        new THREE.Vector2(0.92, 1.15),
        new THREE.Vector2(0.83, 1.15),
        new THREE.Vector2(0.74, 0.85),
        new THREE.Vector2(0.0, 0.82),
      ];
      const cup = new THREE.Mesh(
        ensureUv2(new THREE.LatheGeometry(cupProfile, 24)),
        createMat('#f8fafc', { roughness: 0.38, clearcoat: 0.35 }),
      );
      cup.position.set(0, 3.66, -0.55);
      cup.castShadow = true;

      const coffeeTop = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.06, 20), woodMat);
      coffeeTop.position.set(0, 4.62, -0.55);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.085, 10, 16, Math.PI), stoneMat);
      handle.rotation.z = -Math.PI / 2;
      handle.position.set(0.86, 4.25, -0.55);
      group.add(saucer, cup, coffeeTop, handle);

      // Service counter window, Barista, Espresso Machine, Pastry Case, Striped Awning & Menu Board
      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 1.45, 0.12), glassMat);
      win.position.set(0, 1.6, d / 2 - 0.35);
      const counter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.16, 0.62), woodMat);
      counter.position.set(0, 1.08, d / 2 - 0.16);
      const awning = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w * 0.9, 0.18, 1.35)), awningMat);
      awning.position.set(0, 2.55, d / 2 + 0.22);
      awning.rotation.x = 0.28;
      awning.castShadow = true;
      const menuBoard = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.12), darkSteelMat);
      menuBoard.position.set(-w * 0.48, 0.72, bd / 2 - 0.5);
      group.add(win, counter, awning, menuBoard);

      // Espresso Machine, Coffee Grinder & Glass Pastry Display Case on Counter
      const espressoBody = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.44, 0.38), steelMat);
      espressoBody.position.set(-0.95, 1.38, d / 2 - 0.18);
      const coffeeGrinder = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.36, 10), darkSteelMat);
      coffeeGrinder.position.set(-0.42, 1.34, d / 2 - 0.18);
      const pastryCase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.38, 0.4), glassMat);
      pastryCase.position.set(0.95, 1.35, d / 2 - 0.18);
      const croissantProp = new THREE.Mesh(
        new THREE.TorusGeometry(0.11, 0.045, 6, 10, Math.PI * 1.3),
        createMat('#d97706', { roughness: 0.65 }),
      );
      croissantProp.rotation.x = Math.PI / 2;
      croissantProp.position.set(0.95, 1.24, d / 2 - 0.18);
      group.add(espressoBody, coffeeGrinder, pastryCase, croissantProp);

      // Animated Café Barista behind counter
      const barista = createArticulatedActor({
        shirt: '#065f46',
        pants: '#1e293b',
        hat: 'cap',
        hatColor: '#10b981',
      });
      barista.root.position.set(0.1, 0.28, d / 2 - 0.52);
      group.add(barista.root);

      // Cozy Bistro Tables, Cushioned Chairs, Porcelain Coffee Cups, Saucers & Pastries + 6 Seat Anchors!
      const cupPorcelainMat = createMat('#f8fafc', { roughness: 0.22 });
      const coffeeFillMat = createMat('#451a03', { roughness: 0.5 });
      const chairCushionMat = createMat('#0f766e', { roughness: 0.65 });
      [-1.35, 1.35].forEach((tx) => {
        const tz = bd / 2 - 0.72;
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.07, 14), woodMat);
        tbl.position.set(tx, 0.9, tz);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.62, 8), darkSteelMat);
        leg.position.set(tx, 0.58, tz);
        // Tiny flower bud vase in center of cafe table
        const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 8), cupPorcelainMat);
        vase.position.set(tx, 1.0, tz);
        group.add(tbl, leg, vase);

        // 2 Chairs per round bistro table (left & right) + coffee mug & saucer for each guest!
        [-0.64, 0.64].forEach((cx) => {
          const seatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.08, 12), chairCushionMat);
          seatTop.position.set(tx + cx, 0.64, tz);
          const seatLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.1, 0.36, 8), darkSteelMat);
          seatLeg.position.set(tx + cx, 0.46, tz);
          const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36, 0.34), woodMat);
          seatBack.position.set(tx + cx + (cx > 0 ? 0.17 : -0.17), 0.84, tz);
          group.add(seatTop, seatLeg, seatBack);
          addSeatAnchor(group, tx + cx, 0.31, tz, cx > 0 ? -Math.PI / 2 : Math.PI / 2, 'sit');

          // Saucer + Espresso Cup + Coffee on table in front of chair
          const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.06, 0.02, 10), cupPorcelainMat);
          sc.position.set(tx + cx * 0.38, 0.945, tz);
          const mg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.1, 10), cupPorcelainMat);
          mg.position.set(tx + cx * 0.38, 1.0, tz);
          const cf = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.015, 10), coffeeFillMat);
          cf.position.set(tx + cx * 0.38, 1.05, tz);
          group.add(sc, mg, cf);
        });
      });

      // 2 Counter Bar Stools right under the front awning
      [-0.55, 0.55].forEach((sx) => {
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 0.44, 10), chairCushionMat);
        stool.position.set(sx, 0.52, d / 2 + 0.18);
        group.add(stool);
        addSeatAnchor(group, sx, 0.35, d / 2 + 0.18, Math.PI, 'sit');
      });

      addSignBanner(group, 0, 3.05, d / 2 - 0.25, w * 0.58, 0.5, building.accentColor, nightMaterials);
      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        barista.armR.rotation.x = -0.85 + Math.sin(t * 2.8) * 0.25;
        barista.armL.rotation.x = -0.55 + Math.cos(t * 2.2) * 0.2;
      };
      break;
    }

    case 'souvenir_shop': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#cbd5e1', 0.28);
      const w = bw - 2.0;
      const d = bd - 2.2;
      const body = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w, 3.2, d)), primaryMat));
      body.position.set(0, 1.88, -0.55);
      group.add(body);
      const frontPediment = registerAccent(
        new THREE.Mesh(createBeveledGableGeometry(w + 0.35, 1.25, 0.42, 0.06), accentMat),
      );
      frontPediment.position.set(0, 3.7, d / 2 - 0.42);
      group.add(frontPediment);

      const roof = registerAccent(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w + 0.5, 0.4, d + 0.5)), accentMat));
      roof.position.set(0, 3.65, -0.55);
      group.add(roof);

      const shopGlowMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#f472b6',
        emissiveIntensity: 0.32,
        roughness: 0.55,
      });
      nightMaterials.push(shopGlowMat);
      const shopInterior = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.74, 1.75), shopGlowMat);
      shopInterior.position.set(0, 1.4, d / 2 - 0.62);
      group.add(shopInterior);

      // Giant Gift Box + Sculpted Ribbon Bow Loops on the roof!
      const giftBox = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(1.7, 1.3, 1.7)), primaryMat));
      giftBox.position.set(0, 4.5, -0.55);
      const giftLid = registerAccent(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(1.86, 0.28, 1.86)), accentMat));
      giftLid.position.set(0, 5.18, -0.55);
      const rib1 = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.45, 0.24), accentMat));
      rib1.position.set(0, 4.55, -0.55);
      const rib2 = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.45, 1.9), accentMat));
      rib2.position.set(0, 4.55, -0.55);
      group.add(giftBox, giftLid, rib1, rib2);
      [-0.42, 0.42].forEach((bx) => {
        const bowLoop = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.08, 8, 16), accentMat));
        bowLoop.position.set(bx, 5.56, -0.55);
        bowLoop.rotation.y = bx > 0 ? 0.35 : -0.35;
        bowLoop.rotation.z = bx > 0 ? -0.42 : 0.42;
        group.add(bowLoop);
      });

      // Wide glass display showcase + striped fabric awning
      const showcase = new THREE.Mesh(new THREE.BoxGeometry(w * 0.76, 1.8, 0.14), glassMat);
      showcase.position.set(0, 1.42, d / 2 - 0.38);
      const awning = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w * 0.9, 0.22, 1.25)), awningMat);
      awning.position.set(0, 2.6, d / 2 + 0.16);
      awning.rotation.x = 0.26;
      group.add(showcase, awning);

      // Colorful merchandise display stand, plushies, gift register & 4 browsing spots
      const rackStand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.1, 12), woodMat);
      rackStand.position.set(1.6, 0.82, bd / 2 - 0.7);
      const checkoutDesk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.85, 0.5), woodMat);
      checkoutDesk.position.set(-0.65, 0.7, d / 2 - 0.1);
      const register = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.28), darkSteelMat);
      register.position.set(-0.65, 1.24, d / 2 - 0.1);
      group.add(rackStand, checkoutDesk, register);
      ['#f43f5e', '#38bdf8', '#facc15'].forEach((bCol, idx) => {
        const toy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), createMat(bCol, { roughness: 0.55 }));
        toy.position.set(1.4 + idx * 0.22, 1.55 + (idx % 2) * 0.15, bd / 2 - 0.7);
        group.add(toy);
      });
      [
        [-0.9, d / 2 + 0.35, Math.PI],
        [0.15, d / 2 + 0.35, Math.PI],
        [1.0, bd / 2 - 0.45, Math.PI * 0.75],
        [2.25, bd / 2 - 0.45, -Math.PI * 0.75],
      ].forEach(([sx, sz, sry], idx) => {
        addSeatAnchor(group, sx, 0.28, sz, sry, idx % 2 === 0 ? 'stand' : 'celebrate');
      });
      addPottedShrub(group, -1.8, 0.28, bd / 2 - 0.7, stoneMat, leafMat);
      addSignBanner(group, 0, 3.15, d / 2 - 0.25, w * 0.65, 0.55, building.accentColor, nightMaterials);
      break;
    }

    case 'restroom': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#cbd5e1', 0.25);
      const body = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.5, 2.5, bd - 1.6), primaryMat));
      body.position.set(0, 1.5, -0.2);
      group.add(body);
      // Tiled pitched roof + elevated louver ventilation cupola
      const roof = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(3.5, 1.35, 4), accentMat));
      roof.rotation.y = Math.PI / 4;
      roof.position.set(0, 3.4, -0.2);
      group.add(roof);
      const cupola = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.6, 1.4), stoneMat);
      cupola.position.set(0, 3.85, -0.2);
      group.add(cupola);

      // Partitioned Male / Female entry doors with blue/pink signage plaques + exterior sink vanity
      [-1.25, 1.25].forEach((dx, idx) => {
        const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.95, 0.14), woodMat);
        door.position.set(dx, 1.25, (bd - 1.6) / 2 - 0.15);
        const plaque = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 0.42, 0.1),
          createMat(idx === 0 ? '#3b82f6' : '#ec4899', { roughness: 0.6 }),
        );
        plaque.position.set(dx, 2.45, (bd - 1.6) / 2 - 0.12);
        group.add(door, plaque);
      });
      // Center stone handwashing basin & potted shrubs
      const sink = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.85, 0.5), stoneMat);
      sink.position.set(0, 0.7, (bd - 1.6) / 2 + 0.12);
      group.add(sink);
      addPottedShrub(group, -2.1, 0.25, (bd - 1.6) / 2 + 0.2, stoneMat, leafMat);
      addPottedShrub(group, 2.1, 0.25, (bd - 1.6) / 2 + 0.2, stoneMat, leafMat);
      break;
    }

    case 'first_aid': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#e2e8f0', 0.25);
      const body = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.4, 2.7, bd - 1.6), primaryMat));
      body.position.set(0, 1.6, -0.3);
      group.add(body);
      const roof = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 0.42, bd - 1.2), accentMat));
      roof.position.set(0, 3.15, -0.3);
      group.add(roof);

      // Front & Roof Red Cross emblems + glass door + ambulance canopy overhang
      const crossMat = createMat('#ef4444', { roughness: 0.55 });
      const frontZ = (bd - 1.6) / 2 - 0.22;
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.32, 0.18), crossMat);
      c1.position.set(0, 2.3, frontZ);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.1, 0.18), crossMat);
      c2.position.set(0, 2.3, frontZ);
      const r1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.42), crossMat);
      r1.position.set(0, 3.42, -0.3);
      const r2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 1.5), crossMat);
      r2.position.set(0, 3.42, -0.3);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.75, 0.16), glassMat);
      door.position.set(-0.9, 1.15, frontZ);
      group.add(c1, c2, r1, r2, door);

      // Roof emergency beacon dome
      const beaconMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.5,
        roughness: 0.4,
      });
      nightMaterials.push(beaconMat);
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.36, 10), beaconMat);
      beacon.position.set(1.6, 3.55, 0.8);
      group.add(beacon);

      // Mini electric medical cart parked beside clinic
      const cartBody = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 1.7), createMat('#f8fafc', { roughness: 0.7 }));
      cartBody.position.set(1.5, 0.68, bd / 2 - 0.9);
      cartBody.castShadow = true;
      const cartCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 1.5), crossMat);
      cartCanopy.position.set(1.5, 1.55, bd / 2 - 0.9);
      group.add(cartBody, cartCanopy);
      break;
    }

    case 'ice_cream_stand': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#e2e8f0', 0.28);
      const kiosk = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.95, 2.35, 8), primaryMat));
      kiosk.position.set(0, 1.45, -0.5);
      const counter = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.0, 0.22, 8), accentMat));
      counter.position.set(0, 1.25, -0.5);
      const awningRoof = new THREE.Mesh(new THREE.ConeGeometry(2.45, 1.1, 8), awningMat);
      awningRoof.position.set(0, 3.15, -0.5);
      group.add(kiosk, counter, awningRoof);

      const coneGroup = new THREE.Group();
      coneGroup.position.set(0, 3.85, -0.5);
      group.add(coneGroup);
      const waffleCone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.2, 12), woodMat);
      waffleCone.rotation.x = Math.PI;
      waffleCone.position.y = 0.25;
      const scoop1 = registerPrimary(new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), primaryMat));
      scoop1.position.y = 0.85;
      const scoop2 = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), accentMat));
      scoop2.position.set(0.14, 1.32, 0);
      coneGroup.add(waffleCone, scoop1, scoop2);

      [-1.7, 1.7].forEach((tx) => {
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.08, 12), stoneMat);
        tbl.position.set(tx, 0.92, 1.75);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.65, 8), darkSteelMat);
        leg.position.set(tx, 0.6, 1.75);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), steelMat);
        pole.position.set(tx, 1.5, 1.75);
        const parasol = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.45, 8), awningMat);
        parasol.position.set(tx, 2.45, 1.75);
        group.add(tbl, leg, pole, parasol);

        // 2 Pastel Ice-Cream Stools + Sundae Bowls per table
        [-0.68, 0.68].forEach((cx) => {
          const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.16, 0.56, 10), accentMat);
          stool.position.set(tx + cx, 0.56, 1.75);
          const sundae = new THREE.Mesh(
            new THREE.SphereGeometry(0.085, 8, 8),
            createMat(cx > 0 ? '#f472b6' : '#fef08a', { roughness: 0.4 }),
          );
          sundae.position.set(tx + cx * 0.35, 1.0, 1.75);
          group.add(stool, sundae);
          addSeatAnchor(group, tx + cx, 0.49, 1.75, cx > 0 ? -Math.PI / 2 : Math.PI / 2, 'sit');
        });
      });
      addSignBanner(group, 0, 2.65, 1.35, 2.2, 0.42, building.accentColor, nightMaterials);

      customAnimate = (_t, dt) => {
        coneGroup.rotation.y += dt * 0.85;
      };
      break;
    }

    case 'arcade_hall': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#1e1b4b', 0.34);
      const hall = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 3.9, bd - 1.4), primaryMat));
      hall.position.set(0, 2.28, -0.3);
      const parapet = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 0.8, 0.65, bd - 1.2), accentMat));
      parapet.position.set(0, 4.45, -0.3);
      group.add(hall, parapet);

      const frontWindow = new THREE.Mesh(new THREE.BoxGeometry(bw - 2.4, 2.4, 0.16), glassMat);
      frontWindow.position.set(0, 1.65, bd / 2 - 0.95);
      const neonPinkMat = new THREE.MeshStandardMaterial({
        color: '#f472b6',
        emissive: '#ec4899',
        emissiveIntensity: 0.45,
      });
      const neonCyanMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#06b6d4',
        emissiveIntensity: 0.45,
      });
      nightMaterials.push(neonPinkMat, neonCyanMat);
      const strip1 = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.7, 0.14, bd - 1.05), neonPinkMat);
      strip1.position.set(0, 4.18, -0.3);
      const strip2 = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.7, 0.14, bd - 1.05), neonCyanMat);
      strip2.position.set(0, 4.72, -0.3);
      group.add(frontWindow, strip1, strip2);

      // 6 Glowing Arcade Game Cabinets + Joysticks + Arcade Stools along the veranda!
      [-3.3, -2.1, -0.9, 0.9, 2.1, 3.3].forEach((ax, idx) => {
        const az = bd / 2 - 0.55;
        const cab = new THREE.Mesh(new THREE.BoxGeometry(0.74, 1.68, 0.58), darkSteelMat);
        cab.position.set(ax, 1.18, az);
        const screen = new THREE.Mesh(
          new THREE.BoxGeometry(0.58, 0.46, 0.08),
          idx % 2 === 0 ? neonCyanMat : neonPinkMat,
        );
        screen.position.set(ax, 1.48, az + 0.28);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.12, 0.34), accentMat);
        deck.position.set(ax, 1.04, az + 0.36);
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.48, 10), primaryMat);
        stool.position.set(ax, 0.58, az + 0.78);
        group.add(cab, screen, deck, stool);
        addSeatAnchor(group, ax, 0.47, az + 0.78, Math.PI, 'sit');
      });

      const joyBase = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 1.8), darkSteelMat);
      joyBase.position.set(0, 4.95, -0.3);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.05, 8), steelMat);
      stick.position.set(0, 5.55, -0.3);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 12), neonPinkMat);
      knob.position.set(0, 6.15, -0.3);
      group.add(joyBase, stick, knob);

      addSignBanner(group, 0, 3.55, bd / 2 - 0.78, 5.2, 0.85, building.accentColor, nightMaterials);
      customAnimate = (t) => {
        stick.rotation.z = Math.sin(t * 2.2) * 0.2;
        knob.position.x = -Math.sin(stick.rotation.z) * 0.55;
      };
      break;
    }

    case 'photo_studio': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#334155', 0.28);
      const camBody = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.8, 3.4), primaryMat));
      camBody.position.set(0, 1.68, -0.4);
      const topPrism = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 2.2), accentMat));
      topPrism.position.set(0, 3.45, -0.4);
      group.add(camBody, topPrism);

      const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.95, 20), darkSteelMat);
      lensBarrel.rotation.x = Math.PI / 2;
      lensBarrel.position.set(0, 1.85, 1.45);
      const lensGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.15, 20), glassMat);
      lensGlass.rotation.x = Math.PI / 2;
      lensGlass.position.set(0, 1.85, 1.9);
      group.add(lensBarrel, lensGlass);

      const flashMat = new THREE.MeshStandardMaterial({
        color: '#fef9c3',
        emissive: '#facc15',
        emissiveIntensity: 0.4,
      });
      nightMaterials.push(flashMat);
      const flashUnit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.52, 0.45), flashMat);
      flashUnit.position.set(1.3, 3.45, 0.7);
      const redCarpet = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.05, 1.8), createMat('#dc2626', { roughness: 0.9 }));
      redCarpet.position.set(0, 0.31, 1.95);
      group.add(flashUnit, redCarpet);

      [
        [-0.75, 2.05],
        [0.75, 2.05],
        [-0.45, 2.45],
        [0.45, 2.45],
      ].forEach(([px, pz]) => {
        addSeatAnchor(group, px, 0.34, pz, 0, 'celebrate');
      });

      customAnimate = (t) => {
        const pulse = Math.pow(Math.max(0, Math.sin(t * 2.1)), 12);
        flashMat.emissiveIntensity = 0.25 + pulse * 1.6;
      };
      break;
    }

    case 'park_hotel': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#cbd5e1', 0.38);

      // Stone arrival steps & grand lobby podium
      const steps = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 1.8), stoneMat);
      steps.position.set(0, 0.46, bd / 2 - 0.55);
      steps.receiveShadow = true;
      group.add(steps);

      const lobby = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(bw - 1.4, 2.35, bd - 2.2)), primaryMat));
      lobby.position.set(0, 1.55, -0.35);
      lobby.castShadow = true;
      lobby.receiveShadow = true;
      group.add(lobby);

      // Upper 3-floor hotel tower with cornice trim
      const tower = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(bw - 1.9, 6.2, bd - 2.8)), primaryMat));
      tower.position.set(0, 5.8, -0.45);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);

      const roofTrim = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.5, 0.48, bd - 2.4), accentMat));
      roofTrim.position.set(0, 9.08, -0.45);
      group.add(roofTrim);

      // Grand gold porte-cochere canopy & glass lobby doors
      const canopyDeck = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.3, 2.2), accentMat));
      canopyDeck.position.set(0, 2.6, bd / 2 - 0.9);
      const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.95, 0.16), glassMat);
      lobbyGlass.position.set(0, 1.42, bd / 2 - 1.42);
      group.add(canopyDeck, lobbyGlass);
      [-2.05, 2.05].forEach((px) => {
        const col = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.2, 10), accentMat));
        col.position.set(px, 1.45, bd / 2 - 0.15);
        col.castShadow = true;
        group.add(col);
        addPottedShrub(group, px + (px > 0 ? 0.95 : -0.95), 0.38, bd / 2 - 0.45, stoneMat, leafMat);
      });

      // Warm hotel guest-room balcony windows (glowing amber at dusk/night)
      const warmWindowMat = new THREE.MeshStandardMaterial({
        color: '#fef3c7',
        emissive: '#fbbf24',
        emissiveIntensity: 0.45,
        roughness: 0.25,
      });
      nightMaterials.push(warmWindowMat);
      const frontWinZ = (bd - 2.8) / 2 - 0.36;
      const backWinZ = -(bd - 2.8) / 2 - 0.54;
      [-3.4, -1.7, 0, 1.7, 3.4].forEach((wx) => {
        [3.7, 5.7, 7.6].forEach((wy) => {
          const winF = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.15, 0.14), warmWindowMat);
          winF.position.set(wx, wy, frontWinZ);
          const balc = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.16, 0.48), stoneMat);
          balc.position.set(wx, wy - 0.62, frontWinZ + 0.18);
          const rail = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.36, 0.06), darkSteelMat);
          rail.position.set(wx, wy - 0.36, frontWinZ + 0.4);
          const winB = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.1, 0.14), warmWindowMat);
          winB.position.set(wx, wy, backWinZ);
          group.add(winF, balc, rail, winB);
        });
      });

      // Rooftop sky lounge pergola & glowing HOTEL crown sign
      const penthouse = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.35, 3.6), glassMat);
      penthouse.position.set(0, 9.95, -0.45);
      const pentRoof = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.26, 4.1), accentMat));
      pentRoof.position.set(0, 10.75, -0.45);
      group.add(penthouse, pentRoof);
      addSignBanner(group, 0, 9.3, (bd - 2.4) / 2 - 0.32, 4.6, 0.88, '#fbbf24', nightMaterials);
      break;
    }

    case 'park_motel': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#b45309', 0.32);

      // Cozy 2-story motor lodge body
      const mainWing = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(bw - 1.2, 3.6, bd - 2.2)), primaryMat));
      mainWing.position.set(0, 2.12, -0.45);
      mainWing.castShadow = true;
      mainWing.receiveShadow = true;
      group.add(mainWing);

      // Pitched terracotta gable roof
      const gableRoof = registerAccent(new THREE.Mesh(ensureUv2(new THREE.ConeGeometry((bw - 0.4) * 0.62, 1.9, 4)), accentMat));
      gableRoof.rotation.y = Math.PI / 4;
      gableRoof.scale.set(1.08, 1, (bd - 1.2) / (bw - 0.6));
      gableRoof.position.set(0, 4.82, -0.45);
      gableRoof.castShadow = true;
      group.add(gableRoof);

      // Covered wooden veranda & 2nd floor gallery walkway
      const gallery = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.1, 0.18, 1.2), woodMat);
      gallery.position.set(0, 2.2, bd / 2 - 1.0);
      group.add(gallery);
      addSafetyRailing(group, -bw / 2 + 0.7, bd / 2 - 0.45, bw / 2 - 0.7, bd / 2 - 0.45, 2.28, woodMat, 0.68);
      [-3.5, -1.2, 1.2, 3.5].forEach((px) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 0.16), woodMat);
        post.position.set(px, 2.1, bd / 2 - 0.52);
        group.add(post);
      });

      // Warm motel doors, guest room windows & porch sconces
      const porchGlowMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#f59e0b',
        emissiveIntensity: 0.45,
        roughness: 0.3,
      });
      nightMaterials.push(porchGlowMat);
      const wallFrontZ = (bd - 2.2) / 2 - 0.36;
      [-2.8, 0, 2.8].forEach((rx) => {
        const door1 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.48, 0.12), woodMat);
        door1.position.set(rx - 0.42, 1.08, wallFrontZ);
        const win1 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.12), porchGlowMat);
        win1.position.set(rx + 0.48, 1.32, wallFrontZ);
        const door2 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.38, 0.12), woodMat);
        door2.position.set(rx - 0.42, 3.0, wallFrontZ);
        const win2 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.72, 0.12), porchGlowMat);
        win2.position.set(rx + 0.48, 3.12, wallFrontZ);
        const sconce = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), porchGlowMat);
        sconce.position.set(rx, 1.88, wallFrontZ + 0.1);
        group.add(door1, win1, door2, win2, sconce);
      });

      // Side reception awning + glowing MOTEL sign pylon
      addSignBanner(group, -bw / 2 + 1.5, 4.1, bd / 2 - 0.45, 2.6, 0.65, '#f59e0b', nightMaterials);
      addPottedShrub(group, -bw / 2 + 0.85, 0.32, bd / 2 - 0.35, stoneMat, leafMat);
      addPottedShrub(group, bw / 2 - 0.85, 0.32, bd / 2 - 0.35, stoneMat, leafMat);
      break;
    }

    case 'bakery_shop': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#fef3c7', 0.28);
      const shop = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.4, 3.0, bd - 1.6), primaryMat));
      shop.position.set(0, 1.78, -0.35);
      shop.castShadow = true;
      const roof = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 0.42, bd - 1.2), accentMat));
      roof.position.set(0, 3.45, -0.35);
      const windowGlass = new THREE.Mesh(new THREE.BoxGeometry(bw - 2.6, 1.75, 0.14), glassMat);
      windowGlass.position.set(0, 1.5, bd / 2 - 1.12);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.6, 0.16, 1.35), awningMat);
      awning.position.set(0, 2.55, bd / 2 - 0.45);
      awning.rotation.x = 0.25;
      group.add(shop, roof, windowGlass, awning);

      // Giant golden croissant / cake sign rotating gently on roof
      const cakeMat = createMat('#d97706', { roughness: 0.45 });
      const frostingMat = createMat('#fdf2f8', { roughness: 0.35 });
      const cakeGroup = new THREE.Group();
      cakeGroup.position.set(0, 4.2, -0.35);
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.25, 0.72, 16), cakeMat);
      const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.92, 0.56, 16), frostingMat);
      tier2.position.y = 0.62;
      const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), createMat('#e11d48', { roughness: 0.25 }));
      cherry.position.y = 1.04;
      cakeGroup.add(tier1, tier2, cherry);
      group.add(cakeGroup);

      [-2.1, 2.1].forEach((tx) => {
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.72, 10), woodMat);
        tbl.position.set(tx, 0.64, bd / 2 - 0.45);
        const plate = new THREE.Mesh(
          new THREE.CylinderGeometry(0.16, 0.14, 0.03, 10),
          createMat('#f8fafc', { roughness: 0.25 }),
        );
        plate.position.set(tx, 1.02, bd / 2 - 0.45);
        const pastry = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), cakeMat);
        pastry.position.set(tx, 1.08, bd / 2 - 0.45);
        group.add(tbl, plate, pastry);
        [-0.58, 0.58].forEach((cx) => {
          const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.46, 8), woodMat);
          stool.position.set(tx + cx, 0.5, bd / 2 - 0.45);
          group.add(stool);
          addSeatAnchor(group, tx + cx, 0.38, bd / 2 - 0.45, cx > 0 ? -Math.PI / 2 : Math.PI / 2, 'sit');
        });
      });

      addSignBanner(group, 0, 3.05, bd / 2 - 0.72, 3.6, 0.58, '#f59e0b', nightMaterials);
      customAnimate = (_t, dt) => {
        cakeGroup.rotation.y += dt * 0.7;
      };
      break;
    }

    case 'juice_bar': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#fef08a', 0.26);
      const counter = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.05, 1.2, 8), primaryMat));
      counter.position.set(0, 0.86, 0);
      const posts = [-1.45, 1.45];
      posts.forEach((px) => {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.1, 8), woodMat);
        p.position.set(px, 2.2, -0.7);
        group.add(p);
      });
      // Blender, Fresh Fruit Basket & Colorful Juice Glasses on Counter
      const blender = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.44, 10), glassMat);
      blender.position.set(-0.75, 1.68, 1.25);
      const fruitBowl = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 8, 6),
        createMat('#f97316', { roughness: 0.6 }),
      );
      fruitBowl.position.set(0.75, 1.56, 1.25);
      group.add(blender, fruitBowl);
      ['#f97316', '#22c55e', '#f43f5e'].forEach((jCol, idx) => {
        const jCup = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.048, 0.18, 8),
          createMat(jCol, { roughness: 0.25 }),
        );
        jCup.position.set(-0.22 + idx * 0.22, 1.55, 1.55);
        group.add(jCup);
      });

      // Giant Pineapple Canopy Roof
      const pineapple = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(1.65, 12, 10), accentMat));
      pineapple.scale.set(1.1, 0.95, 1.1);
      pineapple.position.set(0, 3.25, 0);
      const crownGroup = new THREE.Group();
      crownGroup.position.set(0, 4.45, 0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.05, 6), leafMat);
        leaf.position.set(Math.cos(a) * 0.35, 0.35, Math.sin(a) * 0.35);
        leaf.rotation.z = -Math.cos(a) * 0.55;
        leaf.rotation.x = Math.sin(a) * 0.55;
        crownGroup.add(leaf);
      }
      group.add(counter, pineapple, crownGroup);

      [-1.1, 0, 1.1].forEach((sx) => {
        const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.62, 8), woodMat);
        stool.position.set(sx, 0.56, 2.15);
        group.add(stool);
        addSeatAnchor(group, sx, 0.52, 2.15, Math.PI, 'sit');
      });
      break;
    }

    case 'atm_kiosk': {
      addBasePlinth(group, bw - 0.3, bd - 0.3, '#0f172a', 0.24);
      const booth = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 2.0), primaryMat));
      booth.position.set(0, 1.44, -0.25);
      const hood = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.35, 2.6), accentMat));
      hood.position.set(0, 2.75, -0.1);
      const screenMat = new THREE.MeshStandardMaterial({
        color: '#7dd3fc',
        emissive: '#38bdf8',
        emissiveIntensity: 0.75,
      });
      nightMaterials.push(screenMat);
      [-0.65, 0.65].forEach((ax) => {
        const scr = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.12), screenMat);
        scr.position.set(ax, 1.45, 0.78);
        group.add(scr);
      });
      const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), screenMat);
      badge.position.set(0, 3.3, -0.1);
      group.add(booth, hood, badge);
      customAnimate = (_t, dt) => {
        badge.rotation.y += dt * 1.4;
      };
      break;
    }

    case 'ticket_booth': {
      addBasePlinth(group, bw - 0.3, bd - 0.3, '#cbd5e1', 0.24);
      const body = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.2, 2.5, bd - 1.2), primaryMat));
      body.position.set(0, 1.5, -0.2);
      group.add(body);
      const roof = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.3, 4), accentMat));
      roof.rotation.y = Math.PI / 4;
      roof.position.set(0, 3.4, -0.2);
      group.add(roof);

      // Dual glass teller windows with counter shelves & queue stanchion rails
      [-1.1, 1.1].forEach((wx) => {
        const win = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.15, 0.14), glassMat);
        win.position.set(wx, 1.75, (bd - 1.2) / 2 - 0.15);
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.42), stoneMat);
        shelf.position.set(wx, 1.15, (bd - 1.2) / 2);
        group.add(win, shelf);
      });
      addSafetyRailing(group, -2.4, bd / 2 - 0.2, -0.5, bd / 2 - 0.2, 0.24, steelMat, 0.68);
      addSafetyRailing(group, 0.5, bd / 2 - 0.2, 2.4, bd / 2 - 0.2, 0.24, steelMat, 0.68);
      addSignBanner(group, 0, 2.65, (bd - 1.2) / 2 - 0.08, 3.6, 0.52, building.accentColor, nightMaterials);
      break;
    }

    case 'parking_lot': {
      const lot = new THREE.Mesh(
        new THREE.BoxGeometry(bw - 0.4, 0.16, bd - 0.4),
        createMat('#ffffff', { map: tex.parkingAsphaltMap, roughness: 0.94, metalness: 0.0 }),
      );
      lot.position.y = 0.08;
      lot.receiveShadow = true;
      group.add(lot);

      // Perimeter concrete wheel-stop curbs & entry barrier gate + security booth
      [-bd / 2 + 0.35, bd / 2 - 0.35].forEach((cz) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.6, 0.18, 0.28), stoneMat);
        curb.position.set(0, 0.18, cz);
        group.add(curb);
      });
      const kiosk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.1, 1.4), createMat('#f8fafc', { roughness: 0.75 }));
      kiosk.position.set(-bw / 2 + 1.1, 1.15, bd / 2 - 1.1);
      kiosk.castShadow = true;
      const barrierArm = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.12), createMat('#ef4444', { roughness: 0.6 }));
      barrierArm.position.set(-bw / 2 + 3.2, 1.05, bd / 2 - 1.1);
      group.add(kiosk, barrierArm);

      // Parking lot light poles
      const poleLampMat = new THREE.MeshStandardMaterial({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 0.25 });
      nightMaterials.push(poleLampMat);
      [-4.5, 4.5].forEach((lx) => {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.6, 6), darkSteelMat);
        pole.position.set(lx, 2.3, 0);
        const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.4), poleLampMat);
        lampHead.position.set(lx, 4.6, 0);
        group.add(pole, lampHead);
      });

      // Detailed multi-part parked cars (chassis, 4 wheels, cabin, headlights)
      const carColors = ['#ef4444', '#3b82f6', '#eab308', '#f8fafc'];
      for (let i = 0; i < 4; i++) {
        const carGroup = new THREE.Group();
        carGroup.position.set(-4.2 + i * 2.8, 0.18, i % 2 === 0 ? -2.6 : 2.6);
        const cBody = new THREE.Mesh(
          new THREE.BoxGeometry(1.52, 0.6, 2.85),
          createMat(carColors[i % carColors.length], { roughness: 0.45, metalness: 0.18, clearcoat: 0.22 }),
        );
        cBody.position.y = 0.44;
        cBody.castShadow = true;
        carGroup.add(cBody);
        const cCabin = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.48, 1.4), glassMat);
        cCabin.position.set(0, 0.88, -0.1);
        carGroup.add(cCabin);
        [
          [-0.74, 0.9],
          [0.74, 0.9],
          [-0.74, -0.9],
          [0.74, -0.9],
        ].forEach(([wx, wz]) => {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 10), darkSteelMat);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(wx, 0.24, wz);
          carGroup.add(wheel);
        });
        group.add(carGroup);
      }
      break;
    }

    case 'parking_honda': {
      // Asphalt pad + yellow parking stall stripes + corrugated steel motorbike awning
      const lot = new THREE.Mesh(
        new THREE.BoxGeometry(bw - 0.35, 0.14, bd - 0.35),
        createMat('#ffffff', { map: tex.parkingAsphaltMap, roughness: 0.94, metalness: 0.0 }),
      );
      lot.position.y = 0.07;
      lot.receiveShadow = true;
      group.add(lot);

      // Ticket booth & wheel stops
      const booth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 1.1), createMat('#f8fafc', { roughness: 0.72 }));
      booth.position.set(-bw / 2 + 0.85, 1.0, bd / 2 - 0.85);
      booth.castShadow = true;
      const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.14, 1.28), accentMat);
      boothRoof.position.set(-bw / 2 + 0.85, 2.0, bd / 2 - 0.85);
      group.add(booth, boothRoof);

      // Open-sided curved shed canopy protecting the Honda motorbikes
      const canopyMat = createMat('#e2e8f0', { roughness: 0.42, metalness: 0.55 });
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.4, 0.12, 3.3), canopyMat);
      canopy.position.set(0.3, 2.38, -1.6);
      canopy.rotation.x = -0.12;
      canopy.castShadow = true;
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.38, 0.24, 0.1), accentMat);
      fascia.position.set(0.3, 2.26, -0.02);
      group.add(canopy, fascia);
      [-bw / 2 + 1.1, 0.3, bw / 2 - 0.8].forEach((px) => {
        [-3.0, -0.25].forEach((pz) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 2.3, 8), darkSteelMat);
          post.position.set(px, 1.18, pz);
          group.add(post);
        });
      });

      // 8 detailed Honda motorbikes / scooters parked in two neat rows
      const bikeColors = ['#dc2626', '#2563eb', '#f8fafc', '#0f172a', '#10b981', '#eab308', '#e11d48', '#38bdf8'];
      const tireMat = createMat('#0f172a', { roughness: 0.88 });
      const chromeMat = createMat('#e2e8f0', { roughness: 0.22, metalness: 0.88 });
      const seatMat = createMat('#1e293b', { roughness: 0.78 });
      const lampMat = new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fde047', emissiveIntensity: 0.35 });
      nightMaterials.push(lampMat);

      for (let i = 0; i < 8; i++) {
        const row = i < 4 ? 0 : 1;
        const col = i % 4;
        const bx = -2.4 + col * 1.75;
        const bz = row === 0 ? -1.65 : 1.75;
        const bike = new THREE.Group();
        bike.position.set(bx, 0.14, bz);
        bike.rotation.y = row === 0 ? 0 : Math.PI;

        const paintMat = createMat(bikeColors[i], { roughness: 0.36, metalness: 0.22, clearcoat: 0.3 });
        // Twin wheels
        [-0.44, 0.44].forEach((wz) => {
          const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.055, 8, 14), tireMat);
          wheel.rotation.y = Math.PI / 2;
          wheel.position.set(0, 0.24, wz);
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 8), chromeMat);
          rim.rotation.z = Math.PI / 2;
          rim.position.set(0, 0.24, wz);
          bike.add(wheel, rim);
        });
        // Scooter step-through frame & Honda front leg shield
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.86), paintMat);
        frame.position.set(0, 0.42, -0.02);
        const legShield = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.52, 0.18), paintMat);
        legShield.position.set(0, 0.62, 0.32);
        legShield.rotation.x = -0.22;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.56), seatMat);
        seat.position.set(0, 0.62, -0.18);
        const handlebars = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 6), chromeMat);
        handlebars.rotation.z = Math.PI / 2;
        handlebars.position.set(0, 0.94, 0.28);
        const headlight = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), lampMat);
        headlight.position.set(0, 0.88, 0.38);
        const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.56, 8), chromeMat);
        exhaust.rotation.x = Math.PI / 2;
        exhaust.position.set(0.15, 0.28, -0.22);
        bike.add(frame, legShield, seat, handlebars, headlight, exhaust);
        group.add(bike);
      }
      break;
    }

    case 'parking_moto': {
      // Racing-inspired pit bay for 2-wheel sport & cruiser motorcycles
      const lot = new THREE.Mesh(
        new THREE.BoxGeometry(bw - 0.35, 0.16, bd - 0.35),
        createMat('#1e293b', { map: tex.parkingAsphaltMap, roughness: 0.9, metalness: 0.04 }),
      );
      lot.position.y = 0.08;
      lot.receiveShadow = true;
      group.add(lot);

      // Orange racing pit arch + neon sign bar
      const neonMat = new THREE.MeshStandardMaterial({ color: '#fb923c', emissive: '#f97316', emissiveIntensity: 0.55 });
      nightMaterials.push(neonMat);
      [-bw / 2 + 0.65, bw / 2 - 0.65].forEach((ax) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.75, 0.28), darkSteelMat);
        pillar.position.set(ax, 1.4, bd / 2 - 0.55);
        group.add(pillar);
      });
      const archBeam = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 0.38, 0.42), accentMat);
      archBeam.position.set(0, 2.72, bd / 2 - 0.55);
      const archGlow = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.6, 0.12, 0.46), neonMat);
      archGlow.position.set(0, 2.72, bd / 2 - 0.55);
      group.add(archBeam, archGlow);

      // Rear angled pit awning
      const pitRoof = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 0.12, 3.2), createMat('#334155', { roughness: 0.5, metalness: 0.5 }));
      pitRoof.position.set(0, 2.45, -1.8);
      pitRoof.rotation.x = 0.14;
      pitRoof.castShadow = true;
      group.add(pitRoof);
      [-bw / 2 + 0.7, 0, bw / 2 - 0.7].forEach((px) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.45, 8), darkSteelMat);
        post.position.set(px, 1.25, -3.15);
        group.add(post);
      });

      // 6 sculpted 2-wheel sport / cruiser motorcycles
      const motoColors = ['#ea580c', '#dc2626', '#16a34a', '#2563eb', '#0f172a', '#eab308'];
      const tireMat = createMat('#09090b', { roughness: 0.9 });
      const chromeMat = createMat('#e2e8f0', { roughness: 0.2, metalness: 0.9 });
      const lampMat = new THREE.MeshStandardMaterial({ color: '#e0f2fe', emissive: '#38bdf8', emissiveIntensity: 0.35 });
      nightMaterials.push(lampMat);

      for (let i = 0; i < 6; i++) {
        const row = i < 3 ? 0 : 1;
        const col = i % 3;
        const mx = -2.7 + col * 2.7;
        const mz = row === 0 ? -1.7 : 1.45;
        const moto = new THREE.Group();
        moto.position.set(mx, 0.16, mz);
        moto.rotation.y = (row === 0 ? 0.22 : Math.PI - 0.22);

        const bodyMat = createMat(motoColors[i], { roughness: 0.28, metalness: 0.35, clearcoat: 0.45 });
        // Thick sport tires front & rear
        [-0.58, 0.58].forEach((wz, wi) => {
          const tire = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.075, 10, 16), tireMat);
          tire.rotation.y = Math.PI / 2;
          tire.position.set(0, 0.28, wz);
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 10), bodyMat);
          rim.rotation.z = Math.PI / 2;
          rim.position.set(0, 0.28, wz);
          moto.add(tire, rim);
          if (wi === 1) {
            // Twin front fork struts
            [-0.09, 0.09].forEach((fx) => {
              const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.66, 6), chromeMat);
              fork.rotation.x = -0.38;
              fork.position.set(fx, 0.54, 0.46);
              moto.add(fork);
            });
          }
        });
        // Engine block, sculpted fuel tank, sport fairing & windshield
        const engine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.52), chromeMat);
        engine.position.set(0, 0.38, 0.0);
        const tank = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.52), bodyMat);
        tank.position.set(0, 0.72, 0.16);
        const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.34, 0.34), bodyMat);
        cowl.position.set(0, 0.78, 0.48);
        cowl.rotation.x = -0.35;
        const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.04), glassMat);
        windshield.position.set(0, 0.98, 0.48);
        windshield.rotation.x = -0.55;
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.52), bodyMat);
        tail.position.set(0, 0.72, -0.44);
        tail.rotation.x = 0.24;
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.44), createMat('#18181b', { roughness: 0.85 }));
        seat.position.set(0, 0.68, -0.2);
        const headL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.06), lampMat);
        headL.position.set(0, 0.76, 0.64);
        [-0.17, 0.17].forEach((ex) => {
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.046, 0.66, 8), chromeMat);
          pipe.rotation.x = Math.PI / 2 - 0.16;
          pipe.position.set(ex, 0.34, -0.34);
          moto.add(pipe);
        });
        moto.add(engine, tank, cowl, windshield, tail, seat, headL);
        group.add(moto);
      }
      break;
    }

    case 'parking_bus': {
      // City Bus Transit Station with glass waiting shelter + 2 articulated/city buses
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(bw - 0.35, 0.18, bd - 0.35),
        createMat('#ffffff', { map: tex.parkingAsphaltMap, roughness: 0.92, metalness: 0.0 }),
      );
      pad.position.y = 0.09;
      pad.receiveShadow = true;
      group.add(pad);

      // Raised boarding platform sidewalk + glass waiting shelter along +Z edge
      const curb = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.8, 0.22, 2.2), stoneMat);
      curb.position.set(0, 0.2, bd / 2 - 1.3);
      group.add(curb);

      const shelterFrameMat = createMat('#0f766e', { roughness: 0.35, metalness: 0.6 });
      const shelterRoof = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.14, 1.85), shelterFrameMat);
      shelterRoof.position.set(0, 2.65, bd / 2 - 1.25);
      shelterRoof.castShadow = true;
      const glassWall = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.0, 0.06), glassMat);
      glassWall.position.set(0, 1.45, bd / 2 - 0.42);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.12, 0.45), createMat('#f59e0b', { roughness: 0.55 }));
      bench.position.set(0, 0.68, bd / 2 - 0.95);
      const routeLedMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0ea5e9', emissiveIntensity: 0.55 });
      nightMaterials.push(routeLedMat);
      const routeSign = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.45, 0.16), routeLedMat);
      routeSign.position.set(0, 3.0, bd / 2 - 1.25);
      group.add(shelterRoof, glassWall, bench, routeSign);
      [-3.4, 0, 3.4].forEach((sx) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.35, 8), darkSteelMat);
        post.position.set(sx, 1.45, bd / 2 - 0.48);
        group.add(post);
      });

      // 2 Detailed City Transit Buses parked in lanes
      const busSpecs = [
        { x: -3.4, z: -1.45, bodyHex: '#0284c7', stripeHex: '#f8fafc', yaw: 0.04 },
        { x: 3.4, z: -1.45, bodyHex: '#10b981', stripeHex: '#fef08a', yaw: -0.04 },
      ];
      const tireMat = createMat('#0f172a', { roughness: 0.9 });
      const acMat = createMat('#cbd5e1', { roughness: 0.5 });
      const headLampMat = new THREE.MeshStandardMaterial({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 0.45 });
      const tailLampMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#dc2626', emissiveIntensity: 0.35 });
      nightMaterials.push(headLampMat, tailLampMat);

      busSpecs.forEach((bs) => {
        const bus = new THREE.Group();
        bus.position.set(bs.x, 0.18, bs.z);
        bus.rotation.y = bs.yaw;

        const busMat = createMat(bs.bodyHex, { roughness: 0.38, metalness: 0.16, clearcoat: 0.25 });
        const stripeMat = createMat(bs.stripeHex, { roughness: 0.4 });
        const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.28, 6.2), busMat);
        chassis.position.y = 1.48;
        chassis.castShadow = true;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.39, 0.26, 6.22), stripeMat);
        stripe.position.y = 1.15;
        const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.14, 1.15, 0.08), glassMat);
        windshield.position.set(0, 1.85, 3.09);
        const sideWindows = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.85, 5.1), glassMat);
        sideWindows.position.set(0, 1.92, -0.15);
        const ledHeader = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 0.08), routeLedMat);
        ledHeader.position.set(0, 2.48, 3.09);
        [-1.1, 1.1].forEach((cz) => {
          const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.24, 1.25), acMat);
          acPod.position.set(0, 2.74, cz);
          bus.add(acPod);
        });
        [-0.8, 0.8].forEach((lx) => {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.06), headLampMat);
          hl.position.set(lx, 0.72, 3.1);
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.06), tailLampMat);
          tl.position.set(lx, 0.76, -3.1);
          bus.add(hl, tl);
        });
        [
          [-1.18, 2.0],
          [1.18, 2.0],
          [-1.18, -1.75],
          [1.18, -1.75],
          [-1.18, -2.55],
          [1.18, -2.55],
        ].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 12), tireMat);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.42, wz);
          bus.add(w);
        });
        bus.add(chassis, stripe, windshield, sideWindows, ledHeader);
        group.add(bus);
      });
      break;
    }

    case 'parking_tour_bus': {
      // Luxury Tour Coach Terminal with welcome gantry + 2 double-deck / high-deck coaches
      const lot = new THREE.Mesh(
        new THREE.BoxGeometry(bw - 0.35, 0.18, bd - 0.35),
        createMat('#ffffff', { map: tex.parkingAsphaltMap, roughness: 0.9, metalness: 0.02 }),
      );
      lot.position.y = 0.09;
      lot.receiveShadow = true;
      group.add(lot);

      // Coach arrival platform + luggage check awning
      const platform = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.9, 0.22, 1.9), stoneMat);
      platform.position.set(0, 0.2, bd / 2 - 1.15);
      group.add(platform);

      const archMat = createMat('#1e3a8a', { roughness: 0.35, metalness: 0.4 });
      const goldTrimMat = createMat('#facc15', { roughness: 0.28, metalness: 0.75 });
      const signLedMat = new THREE.MeshStandardMaterial({ color: '#fde047', emissive: '#eab308', emissiveIntensity: 0.5 });
      nightMaterials.push(signLedMat);

      [-bw / 2 + 1.1, bw / 2 - 1.1].forEach((gx) => {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, 0.42), archMat);
        col.position.set(gx, 1.9, bd / 2 - 1.1);
        group.add(col);
      });
      const gantry = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.8, 0.52, 0.56), archMat);
      gantry.position.set(0, 3.55, bd / 2 - 1.1);
      const gantryBanner = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.34, 0.62), signLedMat);
      gantryBanner.position.set(0, 3.55, bd / 2 - 1.1);
      group.add(gantry, gantryBanner);

      // 2 Double-Deck / High-Deck Luxury Touring Coaches
      const coachSpecs = [
        { x: -3.8, z: -1.15, primary: '#1e3a8a', stripe: '#facc15', yaw: 0.03 },
        { x: 3.8, z: -1.15, primary: '#be123c', stripe: '#f8fafc', yaw: -0.03 },
      ];
      const tireMat = createMat('#09090b', { roughness: 0.9 });
      const chromeMat = createMat('#e2e8f0', { roughness: 0.2, metalness: 0.9 });
      const headLampMat = new THREE.MeshStandardMaterial({ color: '#fef9c3', emissive: '#fde047', emissiveIntensity: 0.45 });
      nightMaterials.push(headLampMat);

      coachSpecs.forEach((cs) => {
        const coach = new THREE.Group();
        coach.position.set(cs.x, 0.18, cs.z);
        coach.rotation.y = cs.yaw;

        const bodyMat = createMat(cs.primary, { roughness: 0.3, metalness: 0.28, clearcoat: 0.38 });
        const stripeMat = createMat(cs.stripe, { roughness: 0.35, metalness: 0.25 });

        // Lower deck + luggage bays + upper panoramic cabin
        const lowerDeck = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.45, 7.2), bodyMat);
        lowerDeck.position.y = 1.12;
        lowerDeck.castShadow = true;
        const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(2.42, 1.5, 6.8), bodyMat);
        upperDeck.position.set(0, 2.55, -0.08);
        upperDeck.castShadow = true;
        const goldBelt = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.18, 7.22), stripeMat);
        goldBelt.position.y = 1.82;

        // Panoramic tinted glass on both decks
        const lowerWin = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.62, 5.6), glassMat);
        lowerWin.position.set(0, 1.38, 0.2);
        const upperWin = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.88, 6.1), glassMat);
        upperWin.position.set(0, 2.68, 0.02);
        const frontLowerGlass = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.92, 0.08), glassMat);
        frontLowerGlass.position.set(0, 1.34, 3.59);
        const frontUpperGlass = new THREE.Mesh(new THREE.BoxGeometry(2.14, 1.04, 0.08), glassMat);
        frontUpperGlass.position.set(0, 2.66, 3.31);
        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.28, 0.08), chromeMat);
        grille.position.set(0, 0.62, 3.6);
        const roofCrown = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 4.6), goldTrimMat);
        roofCrown.position.set(0, 3.38, -0.2);

        [-0.86, 0.86].forEach((lx) => {
          const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.06), headLampMat);
          hl.position.set(lx, 0.66, 3.61);
          coach.add(hl);
        });
        [
          [-1.24, 2.2],
          [1.24, 2.2],
          [-1.24, -1.85],
          [1.24, -1.85],
          [-1.24, -2.75],
          [1.24, -2.75],
        ].forEach(([wx, wz]) => {
          const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.26, 12), tireMat);
          tire.rotation.z = Math.PI / 2;
          tire.position.set(wx, 0.45, wz);
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.28, 10), chromeMat);
          hub.rotation.z = Math.PI / 2;
          hub.position.set(wx, 0.45, wz);
          coach.add(tire, hub);
        });
        coach.add(lowerDeck, upperDeck, goldBelt, lowerWin, upperWin, frontLowerGlass, frontUpperGlass, grille, roofCrown);
        group.add(coach);
      });
      break;
    }

    case 'main_gate': {
      addBasePlinth(group, bw, bd, '#64748b', 0.35);
      [-4.2, 4.2].forEach((px) => {
        const tower = registerPrimary(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(2.2, 6.8, 2.6)), primaryMat));
        tower.position.set(px, 3.6, 0);
        group.add(tower);
        const collar = registerAccent(new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(2.5, 0.35, 2.9)), accentMat));
        collar.position.set(px, 6.95, 0);
        group.add(collar);
        const spire = registerAccent(new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(1.75, 2.8, 8)), accentMat));
        spire.position.set(px, 8.45, 0);
        group.add(spire);
        // Flagpole & banner + topiary planters
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), steelMat);
        pole.position.set(px, 10.2, 0);
        const flag = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.05), accentMat);
        flag.position.set(px + 0.42, 10.55, 0);
        group.add(pole, flag);
        addPottedShrub(group, px + (px > 0 ? 1.45 : -1.45), 0.35, 1.6, stoneMat, leafMat);
      });
      // Beveled stone arch portal bridging the two towers
      const archBridge = registerPrimary(
        new THREE.Mesh(createBeveledArchGeometry(7.0, 6.3, 2.2, 0.72, 0.74, 0.08), primaryMat),
      );
      archBridge.position.set(0, 0.35, 0);
      group.add(archBridge);
      // Central clock face medallion & 3 turnstile entry booths below
      const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.24, 20), accentMat);
      clockRim.rotation.x = Math.PI / 2;
      clockRim.position.set(0, 7.25, 1.05);
      const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.26, 20), createMat('#f8fafc', { roughness: 0.55 }));
      clockFace.rotation.x = Math.PI / 2;
      clockFace.position.set(0, 7.25, 1.08);
      group.add(clockRim, clockFace);
      [-1.8, 0, 1.8].forEach((tx) => {
        const turnstile = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, 1.3), steelMat);
        turnstile.position.set(tx, 0.9, 0);
        group.add(turnstile);
      });
      addSignBanner(group, 0, 5.85, 1.25, 7.2, 1.05, '#fbbf24', nightMaterials);
      break;
    }

    case 'power_station': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#334155', 0.35);
      const hall = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(4.8, 3.4, 5.2), primaryMat));
      hall.position.set(-1.1, 2.0, 0);
      group.add(hall);
      // Ribbed transformer bank + high-voltage ceramic insulators + cooling stacks + hazard fence
      [-1.5, 1.5].forEach((sz) => {
        const stack = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 5.8, 12), accentMat));
        stack.position.set(2.4, 3.1, sz);
        group.add(stack);
        const transformer = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.8, 1.6), darkSteelMat);
        transformer.position.set(2.2, 1.25, sz * 0.65);
        group.add(transformer);
        const bushing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 8), stoneMat);
        bushing.position.set(2.2, 2.5, sz * 0.65);
        group.add(bushing);
      });
      // Rooftop ventilation units & safety fence
      const vent = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 2.2), steelMat);
      vent.position.set(-1.1, 4.0, 0);
      group.add(vent);
      addSafetyRailing(group, -bw / 2 + 0.35, bd / 2 - 0.35, bw / 2 - 0.35, bd / 2 - 0.35, 0.35, accentMat, 0.9);
      addSafetyRailing(group, -bw / 2 + 0.35, -bd / 2 + 0.35, bw / 2 - 0.35, -bd / 2 + 0.35, 0.35, accentMat, 0.9);
      break;
    }

    case 'water_tower': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#475569', 0.35);
      // 4 angled steel legs + horizontal cross-girders + vertical central riser pipe & pump house
      [
        [-1.3, -1.3],
        [1.3, -1.3],
        [-1.3, 1.3],
        [1.3, 1.3],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 7.2, 8), steelMat);
        leg.position.set(lx * 0.85, 3.8, lz * 0.85);
        leg.castShadow = true;
        group.add(leg);
      });
      // Structural steel bracing collars at y=2.6 and y=5.0
      [2.6, 5.0].forEach((by) => {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 2.4), darkSteelMat);
        brace.position.y = by;
        group.add(brace);
      });
      // Central riser pipe & ground pump valve unit
      const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 7.0, 12), steelMat);
      riser.position.y = 3.8;
      const pumpBox = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.4), darkSteelMat);
      pumpBox.position.set(0, 0.95, 0.7);
      const valve = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 6, 12), createMat('#ef4444', { roughness: 0.5 }));
      valve.position.set(0, 1.1, 1.44);
      group.add(riser, pumpBox, valve);

      const tank = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3.2, 18), primaryMat));
      tank.position.y = 8.6;
      group.add(tank);
      // Catwalk balcony & railing around tank base
      const catwalk = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 2.75, 0.14, 18), darkSteelMat);
      catwalk.position.y = 7.0;
      const catRail = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.05, 6, 20), steelMat);
      catRail.rotation.x = Math.PI / 2;
      catRail.position.y = 7.65;
      group.add(catwalk, catRail);

      const cap = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.4, 18), accentMat));
      cap.position.y = 10.9;
      group.add(cap);
      break;
    }

    case 'solar_hub': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#334155', 0.3);
      addSafetyRailing(group, -bw / 2 + 0.5, -bd / 2 + 0.5, bw / 2 - 0.5, -bd / 2 + 0.5, 0.3, darkSteelMat, 0.65);
      addSafetyRailing(group, -bw / 2 + 0.5, -bd / 2 + 0.5, -bw / 2 + 0.5, bd / 2 - 0.5, 0.3, darkSteelMat, 0.65);
      addSafetyRailing(group, bw / 2 - 0.5, -bd / 2 + 0.5, bw / 2 - 0.5, bd / 2 - 0.5, 0.3, darkSteelMat, 0.65);

      const panelMat = createMat(building.primaryColor, { roughness: 0.16, metalness: 0.78, clearcoat: 0.7 });
      const solarPanels: THREE.Group[] = [];
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 3; col++) {
          const px = (col - 1) * 2.8;
          const pz = -1.6 + row * 2.8;
          const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.4, 8), steelMat);
          ped.position.set(px, 1.0, pz);
          ped.castShadow = true;
          group.add(ped);

          const pivot = new THREE.Group();
          pivot.position.set(px, 1.75, pz);
          pivot.rotation.x = 0.42;
          group.add(pivot);
          solarPanels.push(pivot);

          const frame = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 1.7), steelMat);
          const cells = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.12, 1.54), panelMat));
          cells.position.y = 0.02;
          pivot.add(frame, cells);
        }
      }

      const chargeMat = new THREE.MeshStandardMaterial({
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 0.55,
      });
      nightMaterials.push(chargeMat);
      [-3.5, 3.5].forEach((bx) => {
        const tank = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 2.3, 14), accentMat));
        tank.position.set(bx, 1.45, 2.6);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.65, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), steelMat);
        cap.position.set(bx, 2.6, 2.6);
        const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.4, 0.18), chargeMat);
        gauge.position.set(bx, 1.45, 3.24);
        group.add(tank, cap, gauge);
      });

      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        const tilt = 0.36 + Math.sin(t * 0.25) * 0.08;
        for (const p of solarPanels) p.rotation.x = tilt;
      };
      break;
    }

    case 'monorail_station': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#475569', 0.32);
      [-4.2, 0, 4.2].forEach((px) => {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.9, 1.8), darkSteelMat);
        pier.position.set(px, 1.75, -0.5);
        pier.castShadow = true;
        group.add(pier);
      });
      const deck = new THREE.Mesh(new THREE.BoxGeometry(bw - 0.8, 0.32, 4.6), stoneMat);
      deck.position.set(0, 3.2, 0.3);
      deck.castShadow = true;
      deck.receiveShadow = true;
      group.add(deck);

      for (let st = 0; st < 6; st++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.36, 0.48), stoneMat);
        step.position.set(0, 0.5 + st * 0.48, bd / 2 - 0.65 - st * 0.38);
        group.add(step);
      }

      const trackBeam = new THREE.Mesh(new THREE.BoxGeometry(bw + 1.2, 0.45, 0.9), steelMat);
      trackBeam.position.set(0, 3.45, -1.55);
      group.add(trackBeam);

      for (let i = -2; i <= 2; i++) {
        const rib = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.8, 8), primaryMat));
        rib.position.set(i * 2.4, 4.75, 1.8);
        group.add(rib);
      }
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 0.18, 4.8), glassMat);
      canopy.position.set(0, 6.15, 0.1);
      const fascia = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 0.8, 0.38, 0.25), accentMat));
      fascia.position.set(0, 6.2, 2.5);
      group.add(canopy, fascia);

      const train = new THREE.Group();
      train.position.set(0, 4.05, -1.55);
      group.add(train);
      const carBody = registerPrimary(new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 4.8, 8, 14), primaryMat));
      carBody.rotation.z = Math.PI / 2;
      const stripe = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.22, 1.12), accentMat));
      const noseGlass = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.42, 1.14), glassMat);
      noseGlass.position.y = 0.15;
      train.add(carBody, stripe, noseGlass);

      addSignBanner(group, 0, 5.45, 2.55, 4.6, 0.72, building.accentColor, nightMaterials);

      [-3.4, -1.8, 1.8, 3.4, -2.5, 2.5].forEach((px, idx) => {
        addSeatAnchor(group, px, 3.36, 0.55 + (idx % 2) * 0.65, Math.PI, 'stand');
      });

      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        train.position.x = Math.sin(t * 0.55) * 2.3;
      };
      break;
    }

    case 'wind_turbine': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#475569', 0.32);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.85, 0.45, 14), stoneMat);
      pad.position.y = 0.52;
      const mast = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.68, 9.8, 16), primaryMat));
      mast.position.y = 5.4;
      mast.castShadow = true;
      const nacelle = registerPrimary(new THREE.Mesh(new THREE.CapsuleGeometry(0.48, 1.35, 6, 12), primaryMat));
      nacelle.rotation.x = Math.PI / 2;
      nacelle.position.set(0, 10.4, 0.15);

      const ledMat = new THREE.MeshStandardMaterial({
        color: '#4ade80',
        emissive: '#22c55e',
        emissiveIntensity: 0.65,
      });
      nightMaterials.push(ledMat);
      const statusBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), ledMat);
      statusBeacon.position.set(0, 11.0, -0.45);

      const rotor = new THREE.Group();
      rotor.position.set(0, 10.4, 1.08);
      const hub = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.85, 12), accentMat));
      hub.rotation.x = Math.PI / 2;
      rotor.add(hub);
      for (let i = 0; i < 3; i++) {
        const bladeWrap = new THREE.Group();
        bladeWrap.rotation.z = (i * Math.PI * 2) / 3;
        const blade = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.85, 0.08), primaryMat));
        blade.position.y = 2.0;
        blade.rotation.y = 0.18;
        blade.castShadow = true;
        const tip = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.65, 0.09), accentMat));
        tip.position.y = 3.72;
        bladeWrap.add(blade, tip);
        rotor.add(bladeWrap);
      }
      group.add(pad, mast, nacelle, statusBeacon, rotor);

      customAnimate = (_t, dt, _n, broken) => {
        if (broken) return;
        rotor.rotation.z -= dt * 2.15;
      };
      break;
    }

    case 'water_filter_plant': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#334155', 0.34);
      const plantBody = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.8, 2.6), primaryMat));
      plantBody.position.set(0, 1.72, -1.9);
      plantBody.castShadow = true;
      group.add(plantBody);

      const bridges: THREE.Mesh[] = [];
      [-1.75, 1.75].forEach((tx) => {
        const tankWall = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.68, 1.15, 18), stoneMat);
        tankWall.position.set(tx, 0.9, 1.35);
        const wSurf = createWaterSurface(0, 0, 1.42);
        wSurf.position.set(tx, 1.32, 1.35);
        const bridge = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.16, 0.34), accentMat));
        bridge.position.set(tx, 1.56, 1.35);
        bridges.push(bridge);
        group.add(tankWall, wSurf, bridge);
      });

      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4.8, 10), steelMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, 3.35, -1.9);
      group.add(pipe);

      customAnimate = (_t, dt, _n, broken) => {
        if (broken) return;
        for (const b of bridges) b.rotation.y += dt * 0.55;
      };
      break;
    }

    case 'security_hq': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#1e293b', 0.34);
      const hq = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.4, 3.2, bd - 1.8), primaryMat));
      hq.position.set(0, 1.94, -0.3);
      hq.castShadow = true;
      const whiteBand = new THREE.Mesh(new THREE.BoxGeometry(bw - 1.3, 0.42, bd - 1.7), stoneMat);
      whiteBand.position.set(0, 2.25, -0.3);
      const roof = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(bw - 1.0, 0.36, bd - 1.4), accentMat));
      roof.position.set(0, 3.72, -0.3);
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.2, 0.55, 12), steelMat);
      dish.position.set(-1.5, 4.3, -0.5);
      dish.rotation.x = 0.45;
      group.add(hq, whiteBand, roof, dish);

      const redBeacon = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.32, 0.32),
        new THREE.MeshBasicMaterial({ color: '#ef4444' }),
      );
      redBeacon.position.set(0.9, 4.1, 0.6);
      const blueBeacon = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.32, 0.32),
        new THREE.MeshBasicMaterial({ color: '#3b82f6' }),
      );
      blueBeacon.position.set(1.45, 4.1, 0.6);
      group.add(redBeacon, blueBeacon);

      addSignBanner(group, 0, 3.05, bd / 2 - 0.85, 4.0, 0.72, building.accentColor, nightMaterials);
      customAnimate = (t, _dt, _n, broken) => {
        if (broken) {
          redBeacon.visible = false;
          blueBeacon.visible = false;
          return;
        }
        const flash = Math.floor(t * 5) % 2 === 0;
        redBeacon.visible = flash;
        blueBeacon.visible = !flash;
      };
      break;
    }

    case 'lake_pond': {
      // Sculpted stone rim, shoreline boulders, wooden viewing dock, lily pads & cattails
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(4.85, 5.25, 0.36, 24), createMat('#78716c', { roughness: 0.92 }));
      rim.position.y = 0.16;
      rim.receiveShadow = true;
      group.add(rim);
      const water = createWaterSurface(0, 0, 4.45);
      water.position.y = 0.24;
      group.add(water);
      waterMeshes.push(water);

      // Wooden pier dock extending from front edge
      const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 2.5), woodMat);
      pierDeck.position.set(0, 0.48, 3.6);
      pierDeck.castShadow = true;
      pierDeck.receiveShadow = true;
      group.add(pierDeck);
      [-0.85, 0.85].forEach((px) => {
        [2.6, 4.5].forEach((pz) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.65, 6), woodMat);
          post.position.set(px, 0.48, pz);
          group.add(post);
        });
      });

      // Natural shoreline boulders & reed tufts
      const rockMat = createMat('#64748b', { roughness: 0.92 });
      [
        [-3.6, -2.1, 0.7],
        [-4.1, -1.2, 0.5],
        [3.7, -2.0, 0.65],
        [3.4, 2.3, 0.55],
      ].forEach(([rx, rz, rs]) => {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rs, 0), rockMat);
        rock.position.set(rx, 0.35 * rs, rz);
        rock.scale.set(1.2, 0.7, 1.0);
        rock.castShadow = true;
        group.add(rock);
      });
      const reedMat = createMat('#15803d', { roughness: 0.88 });
      [
        [-3.1, -2.5],
        [2.9, -2.7],
        [-2.8, 2.7],
      ].forEach(([tx, tz]) => {
        for (let s = 0; s < 3; s++) {
          const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.95 + s * 0.18, 5), reedMat);
          reed.position.set(tx + s * 0.14, 0.65, tz);
          reed.rotation.z = (s - 1) * 0.14;
          group.add(reed);
        }
      });

      // Floating lily pads & lotus blooms
      const padMat = createMat('#22c55e', { roughness: 0.78 });
      const lotusMat = createMat('#f472b6', { roughness: 0.55 });
      [
        [-1.6, -1.3, 0.42],
        [1.7, -0.9, 0.36],
        [-2.0, 1.2, 0.34],
      ].forEach(([lx, lz, lr]) => {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(lr, lr, 0.04, 10, 1, false, 0, Math.PI * 1.75), padMat);
        pad.position.set(lx, 0.36, lz);
        const lotus = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 6), lotusMat);
        lotus.position.set(lx, 0.44, lz);
        group.add(pad, lotus);
      });

      // Gentle central pond aerator fountain: 48 fine droplet filaments + soft splash mist + surface ripple rings
      const pondDropletCount = 48;
      const pondDropGeo = new THREE.ConeGeometry(0.018, 0.16, 5);
      const pondDropMat = createMat('#e0f2fe', {
        transparent: true,
        opacity: 0.68,
        roughness: 0.08,
        clearcoat: 0.9,
      });
      const pondDroplets = new THREE.InstancedMesh(pondDropGeo, pondDropMat, pondDropletCount);
      pondDroplets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(pondDroplets);

      const pondRippleRings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
      for (let r = 0; r < 3; r++) {
        const rMat = new THREE.MeshBasicMaterial({
          color: '#e0f2fe',
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const rMesh = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.31, 32), rMat);
        rMesh.rotation.x = -Math.PI / 2;
        rMesh.position.y = 0.365;
        group.add(rMesh);
        pondRippleRings.push({ mesh: rMesh, mat: rMat });
      }

      const pondMat4 = new THREE.Matrix4();
      const pondPos = new THREE.Vector3();
      const pondVel = new THREE.Vector3();
      const pondQuat = new THREE.Quaternion();
      const pondScale = new THREE.Vector3();
      const pondUp = new THREE.Vector3(0, 1, 0);

      customAnimate = (t, _dt, _isNight, broken) => {
        pondDroplets.visible = !broken;
        for (const r of pondRippleRings) r.mesh.visible = !broken;
        if (broken) return;

        for (let i = 0; i < pondDropletCount; i++) {
          const streamIdx = i % 12;
          const phase = ((t * 1.15 + i / pondDropletCount) % 1);
          const ang = (streamIdx / 12) * Math.PI * 2 + (i * 0.13);
          const rad = 0.06 + phase * 0.85;
          const x = Math.cos(ang) * rad;
          const z = Math.sin(ang) * rad;
          const y = 0.38 + Math.sin(phase * Math.PI) * 0.92;
          const vx = Math.cos(ang) * 0.85;
          const vz = Math.sin(ang) * 0.85;
          const vy = Math.cos(phase * Math.PI) * 2.8;
          pondPos.set(x, y, z);
          pondVel.set(vx, vy, vz).normalize();
          pondQuat.setFromUnitVectors(pondUp, pondVel);
          const sc = 0.65 + Math.sin(phase * Math.PI) * 0.55;
          pondScale.set(sc, sc * 1.35, sc);
          pondMat4.compose(pondPos, pondQuat, pondScale);
          pondDroplets.setMatrixAt(i, pondMat4);
        }
        pondDroplets.instanceMatrix.needsUpdate = true;

        for (let r = 0; r < pondRippleRings.length; r++) {
          const cyc = (t * 0.55 + r / pondRippleRings.length) % 1;
          const s = 1.0 + cyc * 7.2;
          pondRippleRings[r].mesh.scale.setScalar(s);
          pondRippleRings[r].mat.opacity = (1 - cyc) * 0.32;
        }
      };
      break;
    }

    case 'fountain': {
      // Sculpted multi-tiered stone basin via LatheGeometry
      const basinProfile = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(2.85, 0.0),
        new THREE.Vector2(2.82, 0.52),
        new THREE.Vector2(2.96, 0.64),
        new THREE.Vector2(2.92, 0.74),
        new THREE.Vector2(2.42, 0.74),
        new THREE.Vector2(2.38, 0.26),
        new THREE.Vector2(0.0, 0.26),
      ];
      const basin = new THREE.Mesh(ensureUv2(new THREE.LatheGeometry(basinProfile, 32)), stoneMat);
      basin.castShadow = true;
      basin.receiveShadow = true;
      group.add(basin);

      const water = createWaterSurface(0, 0, 2.38);
      water.position.y = 0.56;
      group.add(water);
      waterMeshes.push(water);

      // Sculpted carved pedestal + dual upper bowls via LatheGeometry
      const tierProfile = [
        new THREE.Vector2(0.0, 0.26),
        new THREE.Vector2(0.72, 0.26),
        new THREE.Vector2(0.42, 0.72),
        new THREE.Vector2(0.32, 1.48),
        new THREE.Vector2(1.28, 1.78),
        new THREE.Vector2(1.36, 1.94),
        new THREE.Vector2(0.46, 1.94),
        new THREE.Vector2(0.24, 2.52),
        new THREE.Vector2(0.74, 2.74),
        new THREE.Vector2(0.78, 2.86),
        new THREE.Vector2(0.18, 2.86),
        new THREE.Vector2(0.14, 3.15),
        new THREE.Vector2(0.0, 3.22),
      ];
      const tierCol = new THREE.Mesh(ensureUv2(new THREE.LatheGeometry(tierProfile, 28)), stoneMat);
      tierCol.castShadow = true;
      tierCol.receiveShadow = true;
      group.add(tierCol);

      // Ultra-Fine Multi-Tier Water Jet Spray (216 elongated micro-droplet streaks + soft mist cloud + surface ripples)
      const jetGroup = new THREE.Group();
      const totalDrops = 216;
      const dropGeo = new THREE.ConeGeometry(0.022, 0.22, 5);
      const dropMat = createMat('#e0f2fe', {
        transparent: true,
        opacity: 0.78,
        roughness: 0.05,
        clearcoat: 1.0,
      });
      const dropInst = new THREE.InstancedMesh(dropGeo, dropMat, totalDrops);
      dropInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      jetGroup.add(dropInst);

      // Soft misty splash cloud around upper bowl & water surface ring
      const mistCount = 96;
      const mistPositions = new Float32Array(mistCount * 3);
      const mistGeo = new THREE.BufferGeometry();
      mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
      const mistMat = new THREE.PointsMaterial({
        size: 0.34,
        map: getWaterMistTexture(),
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: '#e0f2fe',
      });
      const mistPoints = new THREE.Points(mistGeo, mistMat);
      jetGroup.add(mistPoints);

      // Expanding concentric ripple rings where water arcs splash into the main basin
      const fRippleRings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
      for (let r = 0; r < 3; r++) {
        const rMat = new THREE.MeshBasicMaterial({
          color: '#e0f2fe',
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const rMesh = new THREE.Mesh(new THREE.RingGeometry(1.18, 1.24, 36), rMat);
        rMesh.rotation.x = -Math.PI / 2;
        rMesh.position.y = 0.69;
        jetGroup.add(rMesh);
        fRippleRings.push({ mesh: rMesh, mat: rMat });
      }
      group.add(jetGroup);

      const jMat4 = new THREE.Matrix4();
      const jPos = new THREE.Vector3();
      const jVel = new THREE.Vector3();
      const jQuat = new THREE.Quaternion();
      const jScale = new THREE.Vector3();
      const jUp = new THREE.Vector3(0, 1, 0);

      customAnimate = (t, _dt, _isNight, broken) => {
        jetGroup.visible = !broken;
        if (broken) return;

        for (let i = 0; i < totalDrops; i++) {
          if (i < 84) {
            // Tier 1: High central crown plume arcing into upper & middle bowls
            const stream = i % 14;
            const slot = Math.floor(i / 14);
            const u = (t * 1.55 + slot / 6 + stream * 0.04) % 1;
            const ang = (stream / 14) * Math.PI * 2 + Math.sin(t * 0.9 + stream) * 0.05;
            const rMax = 0.72 + (stream % 2) * 0.32;
            const x = Math.cos(ang) * (0.04 + u * rMax);
            const z = Math.sin(ang) * (0.04 + u * rMax);
            const y = 3.22 + 4.9 * u - 4.95 * u * u;
            jVel.set(Math.cos(ang) * rMax, 4.9 - 9.9 * u, Math.sin(ang) * rMax).normalize();
            jPos.set(x, y, z);
            const sc = 0.55 + Math.sin(u * Math.PI) * 0.5;
            jScale.set(sc, sc * 1.45, sc);
          } else if (i < 156) {
            // Tier 2: Silky circular waterfall curtain spilling from middle stone rim into lower basin
            const idx = i - 84;
            const stream = idx % 24;
            const slot = Math.floor(idx / 24);
            const u = (t * 1.75 + slot / 3 + stream * 0.07) % 1;
            const ang = (stream / 24) * Math.PI * 2;
            const r = 1.32 + u * 0.42;
            const x = Math.cos(ang) * r;
            const z = Math.sin(ang) * r;
            const y = 1.92 - 1.24 * (u * u);
            jVel.set(Math.cos(ang) * 0.42, -2.48 * u - 0.15, Math.sin(ang) * 0.42).normalize();
            jPos.set(x, y, z);
            const sc = 0.58 + u * 0.32;
            jScale.set(sc, sc * 1.55, sc);
          } else {
            // Tier 3: 8 perimeter cross-jets arcing gracefully inward toward the pedestal
            const idx = i - 156;
            const stream = idx % 8;
            const slot = Math.floor(idx / 8);
            const u = (t * 1.45 + slot / 7.5 + stream * 0.09) % 1;
            const ang = (stream / 8) * Math.PI * 2 + 0.2;
            const r = 2.02 - u * 1.15;
            const x = Math.cos(ang) * r;
            const z = Math.sin(ang) * r;
            const y = 0.68 + Math.sin(u * Math.PI) * 1.22;
            jVel.set(-Math.cos(ang) * 1.15, Math.cos(u * Math.PI) * 3.8, -Math.sin(ang) * 1.15).normalize();
            jPos.set(x, y, z);
            const sc = 0.5 + Math.sin(u * Math.PI) * 0.42;
            jScale.set(sc, sc * 1.4, sc);
          }
          jQuat.setFromUnitVectors(jUp, jVel);
          jMat4.compose(jPos, jQuat, jScale);
          dropInst.setMatrixAt(i, jMat4);
        }
        dropInst.instanceMatrix.needsUpdate = true;

        // Animate fine splash mist particles
        const posAttr = mistGeo.getAttribute('position') as THREE.BufferAttribute;
        for (let m = 0; m < mistCount; m++) {
          const phase = (t * 1.2 + m * 0.173) % 1;
          const ang = m * 2.39996 + t * 0.35;
          if (m < 32) {
            // Apex mist plume
            const r = 0.12 + phase * 0.55;
            mistPositions[m * 3] = Math.cos(ang) * r;
            mistPositions[m * 3 + 1] = 3.55 + Math.sin(phase * Math.PI) * 1.05;
            mistPositions[m * 3 + 2] = Math.sin(ang) * r;
          } else {
            // Lower basin splash ring mist
            const r = 1.2 + (m % 5) * 0.14 + Math.sin(phase * Math.PI) * 0.25;
            mistPositions[m * 3] = Math.cos(ang) * r;
            mistPositions[m * 3 + 1] = 0.72 + Math.sin(phase * Math.PI) * 0.42;
            mistPositions[m * 3 + 2] = Math.sin(ang) * r;
          }
        }
        posAttr.needsUpdate = true;

        for (let r = 0; r < fRippleRings.length; r++) {
          const cyc = (t * 0.75 + r / fRippleRings.length) % 1;
          fRippleRings[r].mesh.scale.setScalar(0.8 + cyc * 0.95);
          fRippleRings[r].mat.opacity = (1 - cyc) * 0.42;
        }
      };
      break;
    }

    case 'flower_garden': {
      const border = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.32, 3.6), stoneMat);
      border.position.y = 0.16;
      border.receiveShadow = true;
      group.add(border);
      const soil = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.36, 3.1), createMat('#3f2e21', { roughness: 0.95 }));
      soil.position.y = 0.17;
      group.add(soil);
      const flowerColors = ['#f43f5e', '#fbbf24', '#ec4899', '#a855f7'];
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), createMat('#22c55e', { roughness: 0.88 }));
          bush.position.set(r * 0.9, 0.45, c * 0.9);
          bush.castShadow = true;
          group.add(bush);
          const bloom = new THREE.Mesh(
            new THREE.SphereGeometry(0.18, 8, 8),
            createMat(flowerColors[(Math.abs(r + c)) % flowerColors.length], { roughness: 0.62 }),
          );
          bloom.position.set(r * 0.9, 0.78, c * 0.9);
          group.add(bloom);
        }
      }
      break;
    }

    case 'flower_garden_rose': {
      const octBed = new THREE.Mesh(new THREE.CylinderGeometry(1.78, 1.92, 0.34, 8), stoneMat);
      octBed.position.y = 0.17;
      octBed.receiveShadow = true;
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.56, 0.37, 8), createMat('#3f2e21', { roughness: 0.96 }));
      soil.position.y = 0.18;
      group.add(octBed, soil);

      // Wooden rose trellis arbor arch
      [-1.18, 1.18].forEach((px) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.05, 0.14), woodMat);
        post.position.set(px, 1.15, 0);
        post.castShadow = true;
        group.add(post);
      });
      const arborArch = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.08, 6, 14, Math.PI), woodMat);
      arborArch.position.y = 2.08;
      arborArch.castShadow = true;
      group.add(arborArch);
      [-0.36, 0.36].forEach((pz) => {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.07, 0.1), woodMat);
        slat.position.set(0, 2.24, pz);
        group.add(slat);
      });

      const roseMat = registerPrimary(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), primaryMat));
      roseMat.position.set(0, 0.72, 0);
      group.add(roseMat);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const shrub = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), leafMat);
        shrub.position.set(Math.cos(a) * 0.95, 0.48, Math.sin(a) * 0.95);
        shrub.castShadow = true;
        const rose = registerPrimary(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), primaryMat));
        rose.position.set(Math.cos(a) * 0.95, 0.78, Math.sin(a) * 0.95);
        group.add(shrub, rose);
      }
      // Climbing roses & warm lantern on arch top
      [-1.12, 1.12].forEach((cx) => {
        const climb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), leafMat);
        climb.position.set(cx, 1.55, 0);
        const topBloom = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), accentMat));
        topBloom.position.set(cx * 0.85, 2.15, 0.08);
        group.add(climb, topBloom);
      });
      const glowMat = new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#f59e0b', emissiveIntensity: 0.4 });
      nightMaterials.push(glowMat);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), glowMat);
      lantern.position.set(0, 2.02, 0);
      group.add(lantern);
      break;
    }

    case 'flower_garden_tulip': {
      const lowerTier = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.88, 0.28, 12), woodMat);
      lowerTier.position.y = 0.14;
      lowerTier.receiveShadow = true;
      const upperTier = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.15, 0.36, 12), woodMat);
      upperTier.position.y = 0.44;
      upperTier.castShadow = true;
      const soilLow = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 0.3, 12), createMat('#3f2e21', { roughness: 0.95 }));
      soilLow.position.y = 0.16;
      const soilHigh = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.38, 12), createMat('#3f2e21', { roughness: 0.95 }));
      soilHigh.position.y = 0.46;
      group.add(lowerTier, soilLow, upperTier, soilHigh);

      const leafGreen = createMat('#16a34a', { roughness: 0.86 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = 1.32;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.34, 5), leafGreen);
        stem.position.set(Math.cos(a) * r, 0.42, Math.sin(a) * r);
        const cup = i % 2 === 0
          ? registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.07, 0.24, 7), primaryMat))
          : registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.07, 0.24, 7), accentMat));
        cup.position.set(Math.cos(a) * r, 0.64, Math.sin(a) * r);
        group.add(stem, cup);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const r = i === 0 ? 0 : 0.56;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.36, 5), leafGreen);
        stem.position.set(Math.cos(a) * r, 0.78, Math.sin(a) * r);
        const cup = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, 0.26, 7), primaryMat));
        cup.position.set(Math.cos(a) * r, 1.0, Math.sin(a) * r);
        group.add(stem, cup);
      }
      break;
    }

    case 'flower_garden_lavender': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.24, 3.6), woodMat);
      frame.position.y = 0.12;
      frame.receiveShadow = true;
      const gravel = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.27, 3.26), createMat('#e2e8f0', { roughness: 0.92 }));
      gravel.position.y = 0.13;
      group.add(frame, gravel);

      // Zen boulders & stone lantern
      [
        [-0.95, 0.42, -0.95, 0.42],
        [0.95, 0.35, 0.85, 0.34],
      ].forEach(([rx, ry, rz, rr]) => {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rr, 0), stoneMat);
        rock.position.set(rx, ry, rz);
        rock.scale.set(1.2, 0.75, 1.0);
        rock.castShadow = true;
        group.add(rock);
      });
      const lanternCol = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.72, 6), stoneMat);
      lanternCol.position.set(0.95, 0.52, -0.92);
      const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.24, 6), stoneMat);
      lanternCap.position.set(0.95, 1.05, -0.92);
      const lCoreMat = new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#f59e0b', emissiveIntensity: 0.35 });
      nightMaterials.push(lCoreMat);
      const lCore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.18), lCoreMat);
      lCore.position.set(0.95, 0.9, -0.92);
      group.add(lanternCol, lCore, lanternCap);

      // Upright lavender clusters
      const stemMat = createMat('#4d7c0f', { roughness: 0.88 });
      for (let i = 0; i < 9; i++) {
        const xOff = ((i % 3) - 1) * 0.82 - 0.18;
        const zOff = (Math.floor(i / 3) - 1) * 0.82 + 0.12;
        const tuft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.32, 6), stemMat);
        tuft.position.set(xOff, 0.38, zOff);
        const spike = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.56, 7), primaryMat));
        spike.position.set(xOff, 0.72, zOff);
        spike.castShadow = true;
        group.add(tuft, spike);
      }
      break;
    }

    case 'park_tree': {
      // Organic root flare, main trunk, and forked structural limbs
      const rootFlare = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.58, 0.45, 8), woodMat);
      rootFlare.position.y = 0.22;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.36, 2.45, 9), woodMat);
      trunk.position.y = 1.25;
      trunk.castShadow = true;
      group.add(rootFlare, trunk);

      [
        { x: 0.36, y: 2.25, z: 0.18, rz: -0.52, rx: 0.24 },
        { x: -0.34, y: 2.35, z: -0.22, rz: 0.48, rx: -0.28 },
        { x: 0.08, y: 2.42, z: 0.32, rz: -0.18, rx: 0.52 },
      ].forEach((br) => {
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.15, 1.15, 6), woodMat);
        limb.position.set(br.x, br.y, br.z);
        limb.rotation.set(br.rx, 0, br.rz);
        limb.castShadow = true;
        group.add(limb);
      });

      // Alpha-cutout foliage canopy clusters with wind sway shader + user color tinting
      const treeLeafMat = createMat(building.primaryColor, {
        map: tex.foliageLeafMap,
        alphaMap: tex.foliageLeafAlphaMap,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.88,
        metalness: 0.0,
      });
      applyWindSwayShader(treeLeafMat, 0.055);

      const canopyGroup = new THREE.Group();
      canopyGroup.position.y = 2.85;
      const clusterOffsets: [number, number, number, number][] = [
        [0.0, 0.15, 0.0, 1.48],
        [0.85, 0.35, 0.48, 1.08],
        [-0.78, 0.45, -0.42, 1.04],
        [0.25, 0.95, -0.35, 0.92],
        [-0.38, 0.25, 0.72, 0.95],
      ];
      clusterOffsets.forEach(([cx, cy, cz, cr]) => {
        const cluster = registerPrimary(new THREE.Mesh(new THREE.IcosahedronGeometry(cr, 1), treeLeafMat));
        cluster.position.set(cx, cy, cz);
        cluster.rotation.set(cx * 0.7, cy * 1.1, cz * 0.9);
        canopyGroup.add(cluster);
      });
      group.add(canopyGroup);

      customAnimate = (t) => {
        canopyGroup.rotation.z = Math.sin(t * 1.3 + building.x * 0.3) * 0.025;
        canopyGroup.rotation.x = Math.cos(t * 1.0 + building.z * 0.3) * 0.02;
      };
      break;
    }

    case 'tree_pine': {
      const barkMat = createMat('#5c3a21', { map: tex.woodPathMap, normalMap: tex.woodNormalMap, roughness: 0.92 });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 2.4, 8), barkMat);
      trunk.position.y = 1.2;
      trunk.castShadow = true;
      group.add(trunk);

      const pineLeafMat = createMat(building.primaryColor, {
        map: tex.foliageLeafMap,
        alphaMap: tex.foliageLeafAlphaMap,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        roughness: 0.86,
      });
      applyWindSwayShader(pineLeafMat, 0.045);

      const tierGroup = new THREE.Group();
      const tiers: [number, number, number][] = [
        [1.65, 2.1, 2.45],
        [1.35, 1.9, 3.55],
        [1.02, 1.65, 4.55],
        [0.68, 1.4, 5.45],
      ];
      tiers.forEach(([r, h, y]) => {
        const cone = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), pineLeafMat));
        cone.position.y = y;
        cone.castShadow = true;
        tierGroup.add(cone);
      });
      group.add(tierGroup);
      customAnimate = (t) => {
        tierGroup.rotation.z = Math.sin(t * 1.1 + building.x * 0.25) * 0.02;
      };
      break;
    }

    case 'tree_cherry': {
      const barkMat = createMat('#4a2c1d', { map: tex.woodPathMap, normalMap: tex.woodNormalMap, roughness: 0.9 });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 2.2, 8), barkMat);
      trunk.position.y = 1.1;
      trunk.rotation.z = 0.06;
      trunk.castShadow = true;
      group.add(trunk);
      [
        { x: 0.42, y: 2.15, z: 0.16, rz: -0.58, rx: 0.2 },
        { x: -0.38, y: 2.25, z: -0.22, rz: 0.54, rx: -0.24 },
      ].forEach((br) => {
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.14, 1.25, 6), barkMat);
        limb.position.set(br.x, br.y, br.z);
        limb.rotation.set(br.rx, 0, br.rz);
        limb.castShadow = true;
        group.add(limb);
      });

      const sakuraMat = createMat(building.primaryColor, {
        map: tex.foliageLeafMap,
        alphaMap: tex.foliageLeafAlphaMap,
        alphaTest: 0.36,
        side: THREE.DoubleSide,
        roughness: 0.72,
      });
      applyWindSwayShader(sakuraMat, 0.055);
      const canopy = new THREE.Group();
      canopy.position.y = 2.95;
      const puffs: [number, number, number, number][] = [
        [0, 0.25, 0, 1.42],
        [0.9, 0.35, 0.42, 1.05],
        [-0.88, 0.42, -0.36, 1.08],
        [-0.25, 0.95, 0.35, 0.95],
        [0.4, 0.1, -0.68, 0.9],
      ];
      puffs.forEach(([x, y, z, r]) => {
        const m = registerPrimary(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), sakuraMat));
        m.position.set(x, y, z);
        m.castShadow = true;
        canopy.add(m);
      });
      group.add(canopy);
      customAnimate = (t) => {
        canopy.rotation.z = Math.sin(t * 1.4 + building.z * 0.2) * 0.025;
      };
      break;
    }

    case 'tree_palm': {
      const palmBarkMat = createMat('#92400e', { map: tex.woodPathMap, normalMap: tex.woodNormalMap, roughness: 0.9 });
      const segGroup = new THREE.Group();
      for (let s = 0; s < 6; s++) {
        const rBot = 0.28 - s * 0.028;
        const rTop = 0.25 - s * 0.028;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 0.92, 8), palmBarkMat);
        seg.position.set(Math.sin(s * 0.16) * 0.32, 0.44 + s * 0.84, Math.cos(s * 0.1) * 0.1);
        seg.rotation.z = -0.06 * s;
        seg.castShadow = true;
        segGroup.add(seg);
      }
      group.add(segGroup);

      const crownX = 0.24;
      const crownY = 5.18;
      const coconutMat = createMat('#451a03', { roughness: 0.78 });
      [
        [0.18, -0.15, 0.12],
        [-0.16, -0.18, 0.14],
        [0.02, -0.16, -0.18],
      ].forEach(([cx, cy, cz]) => {
        const nut = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), coconutMat);
        nut.position.set(crownX + cx, crownY + cy, cz);
        group.add(nut);
      });

      const frondGroup = new THREE.Group();
      frondGroup.position.set(crownX, crownY, 0);
      const frondMat = createMat(building.primaryColor, { roughness: 0.78, side: THREE.DoubleSide });
      applyWindSwayShader(frondMat, 0.06);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const arm = new THREE.Group();
        arm.rotation.y = a;
        const blade = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 2.05), frondMat));
        blade.position.set(0, 0.12, 1.0);
        blade.rotation.x = 0.32;
        blade.castShadow = true;
        const tip = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.85, 4), frondMat));
        tip.rotation.x = Math.PI / 2 + 0.55;
        tip.position.set(0, -0.34, 2.25);
        arm.add(blade, tip);
        frondGroup.add(arm);
      }
      group.add(frondGroup);
      customAnimate = (t) => {
        frondGroup.rotation.z = Math.sin(t * 1.6 + building.x * 0.4) * 0.04;
        frondGroup.rotation.x = Math.cos(t * 1.2 + building.z * 0.4) * 0.03;
      };
      break;
    }

    case 'tree_maple': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.35, 2.35, 8), woodMat);
      trunk.position.y = 1.18;
      trunk.castShadow = true;
      group.add(trunk);
      const mapleMat = createMat(building.primaryColor, {
        map: tex.foliageLeafMap,
        alphaMap: tex.foliageLeafAlphaMap,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.82,
      });
      applyWindSwayShader(mapleMat, 0.055);
      const goldLeafMat = createMat('#f59e0b', {
        map: tex.foliageLeafMap,
        alphaMap: tex.foliageLeafAlphaMap,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.82,
      });
      applyWindSwayShader(goldLeafMat, 0.055);

      const canopy = new THREE.Group();
      canopy.position.y = 3.0;
      const blobs: [number, number, number, number, boolean][] = [
        [0, 0.3, 0, 1.45, false],
        [0.85, 0.25, 0.55, 1.05, true],
        [-0.85, 0.45, -0.4, 1.1, false],
        [0.2, 1.05, -0.35, 0.95, true],
        [-0.4, 0.15, 0.72, 0.92, false],
      ];
      blobs.forEach(([x, y, z, r, alt]) => {
        const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), alt ? goldLeafMat : mapleMat);
        if (!alt) registerPrimary(m);
        m.position.set(x, y, z);
        m.castShadow = true;
        canopy.add(m);
      });
      group.add(canopy);
      customAnimate = (t) => {
        canopy.rotation.z = Math.sin(t * 1.25 + building.x * 0.3) * 0.022;
      };
      break;
    }

    case 'tree_willow': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 2.4, 9), woodMat);
      trunk.position.y = 1.2;
      trunk.castShadow = true;
      group.add(trunk);

      const willowMat = createMat(building.primaryColor, { roughness: 0.86, side: THREE.DoubleSide });
      applyWindSwayShader(willowMat, 0.065);
      const canopy = new THREE.Group();
      canopy.position.y = 3.25;
      const dome = registerPrimary(new THREE.Mesh(new THREE.SphereGeometry(1.45, 12, 10), willowMat));
      dome.scale.set(1.15, 0.75, 1.15);
      dome.castShadow = true;
      canopy.add(dome);

      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = 1.28 + (i % 2) * 0.22;
        const drape = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.08, 2.35, 6), willowMat));
        drape.position.set(Math.cos(a) * r, -0.95, Math.sin(a) * r);
        drape.castShadow = true;
        canopy.add(drape);
      }
      group.add(canopy);
      customAnimate = (t) => {
        canopy.rotation.z = Math.sin(t * 1.45 + building.x * 0.25) * 0.032;
        canopy.rotation.x = Math.cos(t * 1.15 + building.z * 0.25) * 0.026;
      };
      break;
    }

    case 'tree_cypress': {
      const curb = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.28, 8), stoneMat);
      curb.position.y = 0.14;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.4, 7), woodMat);
      trunk.position.y = 0.75;
      group.add(curb, trunk);

      const cypressMat = createMat(building.primaryColor, { roughness: 0.88 });
      applyWindSwayShader(cypressMat, 0.04);
      const spire = new THREE.Group();
      [
        [0.64, 2.2, 1.95],
        [0.52, 2.1, 3.25],
        [0.36, 1.9, 4.45],
      ].forEach(([r, h, y]) => {
        const c = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), cypressMat));
        c.position.y = y;
        c.castShadow = true;
        spire.add(c);
      });
      group.add(spire);
      customAnimate = (t) => {
        spire.rotation.z = Math.sin(t * 1.2 + building.z * 0.4) * 0.025;
      };
      break;
    }

    case 'tree_banyan': {
      const banyanWood = createMat('#6b3e26', { map: tex.woodPathMap, normalMap: tex.woodNormalMap, roughness: 0.92 });
      const rootBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 1.05, 0.75, 10), banyanWood);
      rootBase.position.y = 0.37;
      const mainTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 2.75, 10), banyanWood);
      mainTrunk.position.y = 1.65;
      mainTrunk.castShadow = true;
      group.add(rootBase, mainTrunk);

      // Horizontal banyan boughs & hanging aerial prop roots
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const bx = Math.cos(a) * 1.35;
        const bz = Math.sin(a) * 1.35;
        const bough = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.25, 2.1, 7), banyanWood);
        bough.position.set(bx * 0.62, 2.85, bz * 0.62);
        bough.rotation.set(Math.sin(a) * 0.95, 0, -Math.cos(a) * 0.95);
        bough.castShadow = true;
        const propRoot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 2.7, 6), banyanWood);
        propRoot.position.set(bx * 1.15, 1.35, bz * 1.15);
        propRoot.castShadow = true;
        group.add(bough, propRoot);
      }

      const banyanLeafMat = createMat(building.primaryColor, {
        map: tex.foliageLeafMap,
        alphaMap: tex.foliageLeafAlphaMap,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.88,
      });
      applyWindSwayShader(banyanLeafMat, 0.048);

      const canopy = new THREE.Group();
      canopy.position.y = 3.85;
      const crownBlobs: [number, number, number, number][] = [
        [0, 0.6, 0, 2.15],
        [1.5, 0.15, 0.8, 1.5],
        [-1.45, 0.2, -0.75, 1.48],
        [-0.8, 0.25, 1.4, 1.42],
        [0.9, 0.3, -1.35, 1.38],
        [0, 1.45, 0, 1.35],
      ];
      crownBlobs.forEach(([x, y, z, r]) => {
        const blob = registerPrimary(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), banyanLeafMat));
        blob.position.set(x, y, z);
        blob.scale.y = 0.72;
        blob.castShadow = true;
        canopy.add(blob);
      });
      group.add(canopy);
      customAnimate = (t) => {
        canopy.rotation.z = Math.sin(t * 0.95 + building.x * 0.2) * 0.015;
      };
      break;
    }

    case 'trash_bin': {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.1, 1.05), stoneMat);
      pad.position.y = 0.05;
      pad.receiveShadow = true;
      group.add(pad);

      [-0.36, 0.36].forEach((bx, idx) => {
        const body = idx === 0
          ? registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.78, 12), primaryMat))
          : new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.78, 12), createMat('#0284c7', { roughness: 0.45, metalness: 0.25 }));
        body.position.set(bx, 0.48, 0);
        body.castShadow = true;
        const hood = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(0.265, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), steelMat));
        hood.position.set(bx, 0.88, 0);
        const chute = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), darkSteelMat);
        chute.position.set(bx, 0.92, 0.17);
        const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.28, 0.08, 12), darkSteelMat);
        baseRing.position.set(bx, 0.13, 0);
        group.add(body, hood, chute, baseRing);
      });
      break;
    }

    case 'street_lamp': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.45, 10), darkSteelMat);
      base.position.y = 0.22;
      group.add(base);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.6, 8), darkSteelMat);
      pole.position.y = 2.0;
      pole.castShadow = true;
      group.add(pole);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.28, 8), darkSteelMat);
      cap.position.y = 4.24;
      group.add(cap);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: '#fef9c3',
        emissive: '#facc15',
        emissiveIntensity: 0.3,
      });
      nightMaterials.push(bulbMat);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), bulbMat);
      lantern.position.y = 3.95;
      group.add(lantern);

      const pLight = new THREE.PointLight('#fde047', 0, 14);
      pLight.position.set(0, 3.9, 0);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);
      break;
    }

    case 'park_bench': {
      [-0.65, 0.65].forEach((lx) => {
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.75, 0.65), darkSteelMat);
        frame.position.set(lx, 0.38, 0);
        frame.castShadow = true;
        group.add(frame);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.56), darkSteelMat);
        arm.position.set(lx, 0.68, 0.02);
        group.add(arm);
      });
      const seat = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.58), primaryMat));
      seat.position.set(0, 0.48, 0.04);
      group.add(seat);
      const back = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 0.1), primaryMat));
      back.position.set(0, 0.82, -0.22);
      back.rotation.x = -0.15;
      group.add(back);
      addSeatAnchor(group, -0.38, 0.19, 0.08, 0, 'sit');
      addSeatAnchor(group, 0.38, 0.19, 0.08, 0, 'sit');
      break;
    }

    case 'park_statue': {
      const stepBase = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.65, 0.45, 8), stoneMat);
      stepBase.position.y = 0.22;
      stepBase.receiveShadow = true;
      stepBase.castShadow = true;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.45, 1.85), stoneMat);
      plinth.position.y = 0.65;
      plinth.castShadow = true;
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.76, 1.85, 12), stoneMat);
      ped.position.y = 1.8;
      ped.castShadow = true;
      const plaque = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.32, 0.12), accentMat));
      plaque.position.set(0, 1.15, 0.94);
      group.add(stepBase, plinth, ped, plaque);

      const goldMat = createMat(building.primaryColor, { metalness: 0.78, roughness: 0.34, clearcoat: 0.15 });
      const globe = registerPrimary(new THREE.Mesh(new THREE.TorusKnotGeometry(0.62, 0.18, 64, 12), goldMat));
      globe.position.y = 3.55;
      group.add(globe);
      customAnimate = (_t, dt) => {
        globe.rotation.y += dt * 0.45;
      };
      break;
    }

    case 'gazebo_pavilion': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#cbd5e1', 0.34);
      const octFloor = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.75, 0.24, 8), stoneMat);
      octFloor.position.y = 0.44;
      octFloor.receiveShadow = true;
      group.add(octFloor);

      // 6 classical stone columns
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 2.95, 10), stoneMat);
        col.position.set(Math.cos(a) * 2.15, 1.98, Math.sin(a) * 2.15);
        col.castShadow = true;
        group.add(col);
      }

      // Copper dome roof & golden finial
      const eaves = registerAccent(new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.75, 0.28, 8), accentMat));
      eaves.position.y = 3.55;
      const dome = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.85, 8), primaryMat));
      dome.position.y = 4.55;
      dome.castShadow = true;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), accentMat);
      finial.position.y = 5.58;
      group.add(eaves, dome, finial);

      const lanternMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#f59e0b',
        emissiveIntensity: 0.35,
      });
      nightMaterials.push(lanternMat);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), lanternMat);
      lantern.position.y = 3.22;
      group.add(lantern);

      const gzLight = new THREE.PointLight('#fde68a', 0, 14);
      gzLight.position.set(0, 3.1, 0);
      if (!isSoftwareGl) group.add(gzLight);
      pointLights.push(gzLight);

      // Built-in benches + 6 seated anchors
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const bx = Math.cos(a) * 1.45;
        const bz = Math.sin(a) * 1.45;
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.12, 0.48), woodMat);
        bench.position.set(bx, 0.92, bz);
        bench.rotation.y = -a + Math.PI / 2;
        group.add(bench);
        addSeatAnchor(group, bx, 0.5, bz, Math.atan2(-bx, -bz), 'sit');
      }
      break;
    }

    case 'flower_arch': {
      addBasePlinth(group, bw - 0.5, bd - 0.4, '#94a3b8', 0.2);
      const bulbMat = new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#facc15',
        emissiveIntensity: 0.35,
      });
      nightMaterials.push(bulbMat);

      [-1.0, 1.0].forEach((az) => {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.14, 10, 24, Math.PI), darkSteelMat);
        arch.position.set(0, 2.05, az);
        arch.castShadow = true;
        group.add(arch);

        [-2.15, 2.15].forEach((ax) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 2.1, 8), darkSteelMat);
          post.position.set(ax, 1.05, az);
          post.castShadow = true;
          group.add(post);
        });

        for (let k = 0; k <= 8; k++) {
          const a = (k / 8) * Math.PI;
          const fx = Math.cos(a) * 2.15;
          const fy = 2.05 + Math.sin(a) * 2.15;
          const vine = registerAccent(new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), accentMat));
          vine.position.set(fx, fy, az);
          const flower = registerPrimary(new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), primaryMat));
          flower.position.set(fx * 1.03, fy + 0.1, az + (k % 2 === 0 ? 0.16 : -0.16));
          group.add(vine, flower);
          if (k % 2 === 1) {
            const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), bulbMat);
            bulb.position.set(fx * 0.94, fy - 0.18, az);
            group.add(bulb);
          }
        }
      });

      for (let b = -1.8; b <= 1.8; b += 0.9) {
        const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 6), darkSteelMat);
        tie.rotation.x = Math.PI / 2;
        tie.position.set(b, 3.6 - Math.abs(b) * 0.35, 0);
        group.add(tie);
      }
      break;
    }

    case 'firework_plaza': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#1e293b', 0.36);
      const octStep = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.65, 0.42, 8), stoneMat);
      octStep.position.y = 0.56;
      const spire = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.15, 6.2, 8), primaryMat));
      spire.position.y = 3.85;
      spire.castShadow = true;
      group.add(octStep, spire);

      const prismMat = new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#f59e0b',
        emissiveIntensity: 0.45,
      });
      nightMaterials.push(prismMat);
      const prism = registerAccent(new THREE.Mesh(new THREE.OctahedronGeometry(0.88, 0), prismMat));
      prism.position.y = 7.75;
      const haloRing = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.09, 8, 24), prismMat);
      haloRing.position.y = 7.75;
      group.add(prism, haloRing);

      // 4 perimeter light bollards + rising firework spark orbs
      const sparkMat = new THREE.MeshStandardMaterial({
        color: '#f472b6',
        emissive: '#ec4899',
        emissiveIntensity: 0.5,
      });
      nightMaterials.push(sparkMat);
      const sparks: THREE.Mesh[] = [];
      for (let i = 0; i < 6; i++) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), sparkMat);
        sp.position.y = 8.4;
        group.add(sp);
        sparks.push(sp);
      }

      const fwLight = new THREE.PointLight('#facc15', 0, 24);
      fwLight.position.set(0, 8.2, 0);
      if (!isSoftwareGl) group.add(fwLight);
      pointLights.push(fwLight);

      customAnimate = (t, dt, isNight, broken) => {
        if (broken) return;
        prism.rotation.y += dt * 1.4;
        haloRing.rotation.x += dt * 1.1;
        haloRing.rotation.y -= dt * 0.9;
        for (let i = 0; i < sparks.length; i++) {
          const cycle = (t * 0.95 + i * 0.33) % 1;
          const a = (i / sparks.length) * Math.PI * 2 + t * 0.8;
          const rad = cycle * (isNight ? 2.1 : 1.0);
          sparks[i].position.set(Math.cos(a) * rad, 8.0 + cycle * 2.8 - cycle * cycle * 1.1, Math.sin(a) * rad);
          sparks[i].scale.setScalar(Math.max(0.1, (1 - cycle) * (isNight ? 1.25 : 0.6)));
        }
      };
      break;
    }

    case 'clock_tower': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#64748b', 0.34);
      const shaft = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(1.9, 6.2, 1.9), primaryMat));
      shaft.position.y = 3.45;
      shaft.castShadow = true;
      const belfry = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.65, 2.25), stoneMat);
      belfry.position.y = 7.2;
      const spire = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.6, 4), accentMat));
      spire.rotation.y = Math.PI / 4;
      spire.position.y = 9.3;
      group.add(shaft, belfry, spire);

      const dialMat = new THREE.MeshStandardMaterial({
        color: '#fefce8',
        emissive: '#fef08a',
        emissiveIntensity: 0.45,
      });
      nightMaterials.push(dialMat);
      const hands: THREE.Group[] = [];
      [
        [0, 1.14, 0],
        [Math.PI, -1.14, 0],
        [Math.PI / 2, 0, 1.14],
        [-Math.PI / 2, 0, -1.14],
      ].forEach(([ry, dz, dx]) => {
        const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 16), dialMat);
        dial.rotation.x = Math.PI / 2;
        dial.rotation.z = ry;
        dial.position.set(dx, 7.2, dz);
        group.add(dial);

        const hPivot = new THREE.Group();
        hPivot.position.set(dx * 1.06, 7.2, dz * 1.06);
        hPivot.rotation.y = ry;
        const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.04), darkSteelMat);
        hand.position.y = 0.2;
        hPivot.add(hand);
        group.add(hPivot);
        hands.push(hPivot);
      });

      customAnimate = (_t, dt) => {
        for (const h of hands) h.rotation.z -= dt * 0.9;
      };
      break;
    }

    case 'bamboo_grove': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#78716c', 0.22);
      const stalkMat = createMat('#16a34a', { roughness: 0.55 });
      const lanternMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#dc2626',
        emissiveIntensity: 0.55,
      });
      nightMaterials.push(lanternMat);

      const culms: THREE.Group[] = [];
      const offsets = [
        [-1.0, -0.8, 4.1],
        [-0.3, -1.1, 4.6],
        [0.6, -0.9, 3.8],
        [1.1, -0.2, 4.4],
        [-1.1, 0.4, 3.7],
        [0.9, 0.8, 4.2],
        [-0.2, 0.9, 3.9],
      ];
      offsets.forEach(([bx, bz, bh]) => {
        const cg = new THREE.Group();
        cg.position.set(bx, 0.22, bz);
        const culm = registerPrimary(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, bh, 8), stalkMat));
        culm.position.y = bh * 0.5;
        culm.castShadow = true;
        const foliage = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.25, 7), leafMat);
        foliage.position.y = bh;
        cg.add(culm, foliage);
        group.add(cg);
        culms.push(cg);
      });

      // Red lantern wooden post
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.3, 6), woodMat);
      post.position.set(0.1, 1.35, 0.2);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.08), woodMat);
      arm.position.set(0.35, 2.45, 0.2);
      const lantern = registerAccent(new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), lanternMat));
      lantern.scale.set(1, 1.28, 1);
      lantern.position.set(0.62, 2.1, 0.2);
      group.add(post, arm, lantern);

      customAnimate = (t) => {
        for (let i = 0; i < culms.length; i++) {
          culms[i].rotation.z = Math.sin(t * 1.4 + i) * 0.045;
        }
      };
      break;
    }

    case 'neon_heart_arch': {
      addBasePlinth(group, bw - 0.5, bd - 0.5, '#1e293b', 0.24);
      const carpet = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 3.2), createMat('#be185d', { roughness: 0.85 }));
      carpet.position.set(0, 0.26, 0.1);
      group.add(carpet);

      const heartPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const hx = 1.6 * Math.pow(Math.sin(a), 3);
        const hy =
          2.25 +
          0.11 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
        heartPts.push(new THREE.Vector3(hx, hy, 0));
      }
      const heartCurve = new THREE.CatmullRomCurve3(heartPts, true);
      const heartMat = new THREE.MeshStandardMaterial({
        color: '#f472b6',
        emissive: '#ec4899',
        emissiveIntensity: 0.68,
        roughness: 0.25,
      });
      nightMaterials.push(heartMat);
      const heartMesh = registerPrimary(new THREE.Mesh(new THREE.TubeGeometry(heartCurve, 48, 0.15, 10, true), heartMat));
      heartMesh.castShadow = true;
      group.add(heartMesh);

      const hLight = new THREE.PointLight('#f472b6', 0, 12);
      hLight.position.set(0, 2.3, 0.8);
      if (!isSoftwareGl) group.add(hLight);
      pointLights.push(hLight);
      break;
    }

    case 'flower_carousel_bed': {
      const curb = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.9, 0.34, 18), stoneMat);
      curb.position.y = 0.17;
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.36, 16), createMat('#3f2e21', { roughness: 0.95 }));
      soil.position.y = 0.2;
      group.add(curb, soil);

      const shroomMat = new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.5,
      });
      nightMaterials.push(shroomMat);

      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const fl = registerPrimary(new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), primaryMat));
        fl.position.set(Math.cos(a) * 1.15, 0.52, Math.sin(a) * 1.15);
        group.add(fl);
      }

      for (let m = 0; m < 3; m++) {
        const a = (m / 3) * Math.PI * 2;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.65, 8), stoneMat);
        stem.position.set(Math.cos(a) * 0.45, 0.65, Math.sin(a) * 0.45);
        const cap = registerAccent(new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.32, 10), shroomMat));
        cap.position.set(Math.cos(a) * 0.45, 1.05, Math.sin(a) * 0.45);
        group.add(stem, cap);
      }

      const butterflies: THREE.Mesh[] = [];
      for (let b = 0; b < 3; b++) {
        const bf = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.18), accentMat);
        group.add(bf);
        butterflies.push(bf);
      }

      customAnimate = (t) => {
        for (let b = 0; b < butterflies.length; b++) {
          const a = t * 1.6 + b * 2.1;
          butterflies[b].position.set(Math.cos(a) * 0.95, 1.25 + Math.sin(t * 4.5 + b) * 0.22, Math.sin(a) * 0.95);
          butterflies[b].rotation.y = -a;
        }
      };
      break;
    }
  }

  const isParkingLotId =
    def.id === 'parking_lot' ||
    def.id === 'parking_honda' ||
    def.id === 'parking_moto' ||
    def.id === 'parking_bus' ||
    def.id === 'parking_tour_bus';

  // Level 2 & Level 3 Distinct Architectural & Structural Upgrades
  if (building.level >= 2 && !def.isPath && !isParkingLotId) {
    const goldMat = createMat('#facc15', { roughness: 0.28, metalness: 0.85, clearcoat: 0.25 });
    const trimStoneMat = createMat('#cbd5e1', { roughness: 0.55, metalness: 0.12 });
    const glowNeonMat = new THREE.MeshStandardMaterial({
      color: building.accentColor,
      emissive: building.accentColor,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    nightMaterials.push(glowNeonMat);

    const halfW = bw * 0.5;
    const halfD = bd * 0.5;

    if (def.category === 'decor') {
      // Decor Level 2: Ornate stone-gold border & corner garden lanterns
      const ringW = Math.max(1.2, bw - 0.12);
      const ringD = Math.max(1.2, bd - 0.12);
      const railH = 0.22;
      [
        [0, ringD * 0.5, ringW, 0.14],
        [0, -ringD * 0.5, ringW, 0.14],
        [ringW * 0.5, 0, 0.14, ringD],
        [-ringW * 0.5, 0, 0.14, ringD],
      ].forEach(([rx, rz, rw, rd]) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(rw, railH, rd), building.level >= 3 ? goldMat : trimStoneMat);
        curb.position.set(rx, railH * 0.5 + 0.04, rz);
        group.add(curb);
      });
      if (bw >= 3.2 && bd >= 3.2) {
        [
          [-halfW + 0.35, -halfD + 0.35],
          [halfW - 0.35, -halfD + 0.35],
          [-halfW + 0.35, halfD - 0.35],
          [halfW - 0.35, halfD - 0.35],
        ].forEach(([lx, lz]) => {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.95, 8), darkSteelMat);
          post.position.set(lx, 0.5, lz);
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), glowNeonMat);
          orb.position.set(lx, 1.05, lz);
          group.add(post, orb);
          if (building.level >= 3) {
            const cap = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.18, 6), goldMat);
            cap.position.set(lx, 1.22, lz);
            group.add(cap);
          }
        });
      }
    } else {
      const enclosedRoofIds = new Set([
        'main_gate',
        'ticket_booth',
        'arcade_hall',
        'cinema_4d',
        'vr_dome',
        'haunted_house',
        'restaurant',
        'cafe',
        'ice_cream_stand',
        'souvenir_shop',
        'restroom',
        'first_aid',
        'medical_center',
        'photo_studio',
        'park_hotel',
        'park_motel',
        'power_station',
        'laser_tag',
        'magic_theater',
        'bakery_shop',
        'juice_bar',
        'atm_kiosk',
        'water_filter_plant',
        'security_hq',
      ]);
      const isEnclosedRoof = enclosedRoofIds.has(def.id);
      const colH = Math.min(4.8, Math.max(2.1, def.height * 0.52));

      // Level 2 Structural Upgrade 1: Front Architectural Portico / Entrance Arch Canopy
      const portSpan = Math.min(bw * 0.42, 2.4);
      const portZ = halfD + 0.25;
      const portH = Math.min(3.3, Math.max(2.1, def.height * 0.42));
      [-portSpan, portSpan].forEach((px) => {
        const pillar = registerPrimary(
          new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, portH, 10), primaryMat),
        );
        pillar.position.set(px, portH * 0.5 + 0.18, portZ);
        pillar.castShadow = true;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.48), goldMat);
        cap.position.set(px, portH + 0.2, portZ);
        group.add(pillar, cap);
      });
      const lintel = registerAccent(
        new THREE.Mesh(new THREE.BoxGeometry(portSpan * 2 + 0.72, 0.34, 0.95), accentMat),
      );
      lintel.position.set(0, portH + 0.4, portZ - 0.12);
      lintel.castShadow = true;
      const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), glowNeonMat);
      crest.position.set(0, portH + 0.75, portZ + 0.15);
      group.add(lintel, crest);

      // Level 2 Structural Upgrade 2: Four Corner Reinforced Pilasters + Illuminated Finials
      const cornerX = Math.max(0.8, halfW - 0.38);
      const cornerZ = Math.max(0.8, halfD - 0.38);
      [
        [-cornerX, cornerZ],
        [cornerX, cornerZ],
        [-cornerX, -cornerZ],
        [cornerX, -cornerZ],
      ].forEach(([cx, cz]) => {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.34, colH, 0.34), trimStoneMat);
        pilaster.position.set(cx, colH * 0.5 + 0.15, cz);
        pilaster.castShadow = true;
        const collar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.46), goldMat);
        collar.position.set(cx, colH + 0.2, cz);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), glowNeonMat);
        lamp.position.set(cx, colH + 0.44, cz);
        group.add(pilaster, collar, lamp);
      });

      // Level 2 Structural Upgrade 3: Side Extension Wings / Auxiliary Service Modules
      if (bw >= 5 && bd >= 5 && def.id !== 'main_gate') {
        const wingW = Math.min(1.05, bw * 0.14);
        const wingH = Math.min(2.6, Math.max(1.5, def.height * 0.32));
        [-1, 1].forEach((side) => {
          const wing = registerPrimary(
            new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, bd * 0.42), primaryMat),
          );
          wing.position.set(side * (halfW + wingW * 0.35), wingH * 0.5 + 0.18, -0.2);
          wing.castShadow = true;
          const wingRoof = registerAccent(
            new THREE.Mesh(new THREE.BoxGeometry(wingW + 0.18, 0.18, bd * 0.46), accentMat),
          );
          wingRoof.position.set(side * (halfW + wingW * 0.35), wingH + 0.25, -0.2);
          group.add(wing, wingRoof);
        });
      }

      // Level 3 Grand VIP Superstructure Transformation
      if (building.level >= 3) {
        // Illuminated Base Perimeter Strip
        const stripH = 0.12;
        [
          [0, halfD + 0.04, bw - 0.2, 0.12],
          [0, -halfD - 0.04, bw - 0.2, 0.12],
          [halfW + 0.04, 0, 0.12, bd - 0.2],
          [-halfW - 0.04, 0, 0.12, bd - 0.2],
        ].forEach(([sx, sz, sw, sd]) => {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(sw, stripH, sd), glowNeonMat);
          strip.position.set(sx, 0.24, sz);
          group.add(strip);
        });

        // Grand VIP Banner Standards on all 4 corners
        [
          [-cornerX, cornerZ, 1],
          [cornerX, cornerZ, -1],
          [-cornerX, -cornerZ, 1],
          [cornerX, -cornerZ, -1],
        ].forEach(([cx, cz, dir]) => {
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.85, 8), goldMat);
          mast.position.set(cx, colH + 1.25, cz);
          const banner = registerAccent(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.06), accentMat));
          banner.position.set(cx + dir * 0.42, colH + 1.55, cz);
          const spire = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 6), goldMat);
          spire.position.set(cx, colH + 2.3, cz);
          group.add(mast, banner, spire);
        });

        if (isEnclosedRoof) {
          // Crown Rooftop Penthouse Cupola + Golden Dome + VIP Neon Halo
          const roofBaseY = Math.max(3.6, def.height * 0.88);
          const drumRadius = Math.min(bw, bd) * 0.26;
          const drum = registerPrimary(
            new THREE.Mesh(new THREE.CylinderGeometry(drumRadius, drumRadius * 1.12, 1.35, 12), primaryMat),
          );
          drum.position.y = roofBaseY + 0.6;
          drum.castShadow = true;

          const dome = new THREE.Mesh(
            new THREE.SphereGeometry(drumRadius * 0.98, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
            goldMat,
          );
          dome.position.y = roofBaseY + 1.25;
          dome.castShadow = true;

          const halo = new THREE.Mesh(new THREE.TorusGeometry(drumRadius * 1.28, 0.09, 8, 24), glowNeonMat);
          halo.rotation.x = Math.PI / 2;
          halo.position.y = roofBaseY + 1.28;

          const crownSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.14, 1.4, 8), goldMat);
          crownSpire.position.y = roofBaseY + drumRadius * 0.95 + 1.85;
          const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), glowNeonMat);
          star.position.y = roofBaseY + drumRadius * 0.95 + 2.65;

          group.add(drum, dome, halo, crownSpire, star);
        } else {
          // Open Ride / Plaza / Infra Level 3: Twin Monumental Front Triumphal Pylons + Glowing VIP Marquee Arch
          const archH = Math.min(5.2, portH + 2.1);
          const archRadius = Math.max(1.4, portSpan);
          const marqueeArch = new THREE.Mesh(
            new THREE.TorusGeometry(archRadius, 0.16, 10, 24, Math.PI),
            goldMat,
          );
          marqueeArch.position.set(0, portH + 0.55, portZ);
          const neonArch = new THREE.Mesh(
            new THREE.TorusGeometry(archRadius * 0.88, 0.08, 8, 24, Math.PI),
            glowNeonMat,
          );
          neonArch.position.set(0, portH + 0.55, portZ + 0.08);
          const crownStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), glowNeonMat);
          crownStar.position.set(0, portH + archRadius + 0.85, portZ);
          group.add(marqueeArch, neonArch, crownStar);

          // Twin Crowned Obelisks flanking entrance
          [-portSpan - 0.55, portSpan + 0.55].forEach((ox) => {
            const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, archH, 6), trimStoneMat);
            obelisk.position.set(ox, archH * 0.5 + 0.2, portZ - 0.15);
            obelisk.castShadow = true;
            const orb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), glowNeonMat);
            orb.position.set(ox, archH + 0.45, portZ - 0.15);
            group.add(obelisk, orb);
          });
        }
      }
    }
  }

  // Maintenance / Closed hazard beacon on top when broken or closed
  let hazardBeacon: THREE.Mesh | null = null;
  if (def.category !== 'decor' && !def.isPath && !isParkingLotId) {
    const hazMat = new THREE.MeshBasicMaterial({ color: '#ef4444' });
    hazardBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), hazMat);
    hazardBeacon.position.set(0, Math.min(def.height + 0.85, 16), 0);
    hazardBeacon.visible = false;
    group.add(hazardBeacon);
  }

  // Apply transform
  group.position.set(building.x, 0, building.z);
  group.rotation.y = building.rotation;
  group.scale.setScalar(building.scale);

  // Invisible simplified proxy hitbox for fast raycasting (Layer 1)
  const hitGeo = new THREE.BoxGeometry(bw, Math.max(2, def.height), bd);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitBox = new THREE.Mesh(hitGeo, hitMat);
  hitBox.position.y = Math.max(2, def.height) / 2;
  hitBox.layers.enable(1);
  hitBox.userData.buildingUid = building.uid;
  group.add(hitBox);

  const animate = (time: number, dt: number, isNight: boolean, isBroken: boolean, isAfterHours = false) => {
    const offNow = isBroken || isAfterHours;
    for (const nm of nightMaterials) {
      nm.emissiveIntensity = offNow ? 0.0 : isNight ? 1.25 : 0.06;
    }
    for (const pl of pointLights) {
      pl.intensity = offNow ? 0 : isNight ? 2.1 : 0;
    }
    if (hazardBeacon) {
      hazardBeacon.visible = isBroken;
      if (isBroken) {
        hazardBeacon.rotation.y += dt * 2.5;
        hazardBeacon.position.y = Math.min(def.height + 0.9, 16) + Math.sin(time * 5) * 0.22;
      }
    }
    customAnimate(time, dt, isNight, offNow);
  };

  const dispose = () => {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else {
          m.material?.dispose();
        }
      }
    });
  };

  const getRideSeatWorldTransform =
    seatAnchors.length > 0
      ? (seatIndex: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): RideSeatPose | null => {
          const idx = ((seatIndex % seatAnchors.length) + seatAnchors.length) % seatAnchors.length;
          const entry = seatAnchors[idx];
          entry.obj.getWorldPosition(outPos);
          entry.obj.getWorldQuaternion(outQuat);
          return entry.pose;
        }
      : undefined;

  return {
    group,
    hitBox,
    animate,
    getRideCameraTransform,
    rideSeatCount: seatAnchors.length,
    getRideSeatWorldTransform,
    nightMaterials,
    pointLights,
    primaryMeshes,
    accentMeshes,
    level: building.level,
    materialFinish: building.materialFinish,
    dispose,
  };
}
