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

function createWaterSurface(width: number, depth: number, radius?: number): THREE.Mesh {
  const geo = radius
    ? new THREE.CylinderGeometry(radius, radius, 0.22, 36, 1)
    : new THREE.BoxGeometry(width, 0.22, depth, 20, 1, 20);
  ensureUv2(geo);

  const mat = createRealisticWaterMaterial('#0284c7');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.isWater = true;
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

      const pLight = new THREE.PointLight('#a855f7', 0, 14);
      pLight.position.set(0, 4, 4.5);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      customAnimate = (t, _dt, isNight) => {
        winMat.emissiveIntensity = (isNight ? 1.3 : 0.35) + Math.sin(t * 7.5) * 0.2;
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
      const pool = createWaterSurface(bw - 2.4, bd - 2.4);
      pool.position.y = 0.36;
      group.add(pool);
      waterMeshes.push(pool);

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

      // Tropical poolside cabana hut & lifeguard chair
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

      // Animated waterslide rider anchors + wave-pool swimmers
      const spiralSliderAnchor = addSeatAnchor(group, -1.5, 9.2, 0, 0, 'sit');
      const speedSliderAnchor = addSeatAnchor(group, -3.0, 9.0, -3.2, 0, 'sit');
      const waterSwimmerCoords: [number, number, number][] = [
        [-3.6, 2.6, 0.4],
        [-1.8, 4.0, -0.7],
        [0.4, 3.2, 2.1],
        [2.4, 4.2, -2.3],
        [4.0, 2.2, 1.3],
        [1.2, 0.8, -1.5],
        [-0.8, 1.8, 0.9],
        [3.1, -3.8, -0.5],
        [5.4, 4.4, Math.PI],
        [-2.8, -0.2, 1.8],
      ];
      const waterSwimmers = waterSwimmerCoords.map(([wx, wz, wry]) =>
        addSeatAnchor(group, wx, -0.46, wz, wry, 'swim'),
      );
      const slidePosTmp = new THREE.Vector3();
      const slideLookTmp = new THREE.Vector3();
      const slideUp = new THREE.Vector3(0, 1, 0);
      const slideMatTmp = new THREE.Matrix4();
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

        for (let si = 0; si < waterSwimmers.length; si++) {
          waterSwimmers[si].position.y = -0.46 + Math.sin(t * 2.4 + si * 1.1) * 0.07;
        }
      };
      break;
    }

    case 'swimming_pool': {
      addBasePlinth(group, bw - 0.4, bd - 0.4, '#f1f5f9', 0.35);
      const pool = createWaterSurface(bw - 3.0, bd - 3.0);
      pool.position.y = 0.38;
      group.add(pool);
      waterMeshes.push(pool);

      // Floating swim lane rope & colorful inflatable swim rings
      for (let f = -3.6; f <= 3.6; f += 0.9) {
        const floatBall = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 8, 8),
          createMat(Math.round(f) % 2 === 0 ? '#ef4444' : '#f8fafc', { roughness: 0.6 }),
        );
        floatBall.position.set(f, 0.5, 0);
        group.add(floatBall);
      }
      const swimRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.16, 8, 16), createMat('#f97316', { roughness: 0.5 }));
      swimRing.rotation.x = Math.PI / 2;
      swimRing.position.set(2.2, 0.52, -1.6);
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

      // Resort umbrellas + reclining sun loungers + seated guests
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

      // Swimmers splashing in the pool
      const poolSwimmerCoords: [number, number, number][] = [
        [-2.8, -1.8, 0.4],
        [-0.8, -2.0, -0.9],
        [1.4, -1.7, 2.2],
        [3.6, -1.6, -2.1],
        [-3.2, 1.6, 1.1],
        [-1.0, 1.8, -0.4],
        [1.5, 1.7, 2.8],
        [3.5, 1.5, -1.7],
        [0.1, -0.9, 1.4],
      ];
      const poolSwimmers = poolSwimmerCoords.map(([px, pz, pry]) =>
        addSeatAnchor(group, px, -0.44, pz, pry, 'swim'),
      );
      customAnimate = (t, _dt, _n, broken) => {
        if (broken) return;
        for (let si = 0; si < poolSwimmers.length; si++) {
          poolSwimmers[si].position.y = -0.44 + Math.sin(t * 2.3 + si * 0.95) * 0.06;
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
      const stage = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 0.6, 20), woodMat);
      stage.position.set(0, 0.65, 2.2);
      stage.receiveShadow = true;
      group.add(stage);
      const arch = registerAccent(new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.35, 10, 24, Math.PI), accentMat));
      arch.position.set(0, 3.5, 2.2);
      group.add(arch);
      const circusHoop = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 8, 18), createMat('#facc15', { roughness: 0.4 }));
      circusHoop.position.set(0, 2.1, 2.2);
      group.add(circusHoop);
      [-4.2, 4.2].forEach((tx) => {
        const spotPole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 5.2, 8), steelMat);
        spotPole.position.set(tx, 2.8, 3.6);
        const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.55), darkSteelMat);
        lampHead.position.set(tx, 5.4, 3.6);
        group.add(spotPole, lampHead);
      });
      break;
    }

    case 'music_stage': {
      addBasePlinth(group, bw - 0.6, bd - 0.6, '#1e293b', 0.4);
      const stage = registerPrimary(new THREE.Mesh(new THREE.BoxGeometry(9.4, 1.1, 6.2), primaryMat));
      stage.position.set(0, 0.85, -1.0);
      group.add(stage);

      // Front stage stairs & barricade fence
      addSafetyRailing(group, -4.8, 3.8, 4.8, 3.8, 0.4, steelMat, 0.85);

      // Band gear on stage (drum kit platform, mic stand, wedge monitors)
      const drumBass = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 12), accentMat);
      drumBass.rotation.x = Math.PI / 2;
      drumBass.position.set(0, 1.85, -1.8);
      const micStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 1.35, 6), steelMat);
      micStand.position.set(0, 2.05, 0.8);
      group.add(drumBass, micStand);
      [-2.2, 0, 2.2].forEach((mx) => {
        const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.32, 0.45), darkSteelMat);
        wedge.position.set(mx, 1.55, 1.6);
        group.add(wedge);
      });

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

      // Stage screen & sweep beams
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

      const beamMat = new THREE.MeshBasicMaterial({
        color: building.accentColor,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      });
      const beams: THREE.Mesh[] = [];
      [-2.2, 2.2].forEach((bx) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 7.5, 12, 1, true), beamMat);
        cone.position.set(bx, 4.2, -0.5);
        group.add(cone);
        beams.push(cone);
      });

      // Concert crowd cheering in front of stage + performers on stage
      for (let cIdx = -5; cIdx <= 5; cIdx++) {
        addSeatAnchor(group, cIdx * 0.78, 0.4, 4.25 + (Math.abs(cIdx) % 2) * 0.45, Math.PI, 'celebrate');
      }
      addSeatAnchor(group, -1.3, 1.4, 0.2, 0, 'celebrate');
      addSeatAnchor(group, 1.3, 1.4, 0.2, 0, 'celebrate');

      const pLight = new THREE.PointLight(building.accentColor, 0, 18);
      pLight.position.set(0, 5.5, 0);
      if (!isSoftwareGl) group.add(pLight);
      pointLights.push(pLight);

      customAnimate = (t, _dt, isNight, broken) => {
        beamMat.opacity = isNight && !broken ? 0.24 : 0.03;
        if (!broken) {
          beams[0].rotation.z = Math.sin(t * 2.2) * 0.45;
          beams[1].rotation.z = -Math.sin(t * 2.2) * 0.45;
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
      // Sculpted Lathe 3D projector lens housing + giant rooftop film reel
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.42, 20), darkSteelMat);
      reel.rotation.z = Math.PI / 2;
      reel.position.set(3.8, 6.2, 2.5);
      const reelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.48, 14), steelMat);
      reelHub.rotation.z = Math.PI / 2;
      reelHub.position.set(3.8, 6.2, 2.5);
      group.add(reel, reelHub);
      addSignBanner(group, 0, 4.45, 3.65, 5.8, 1.2, building.accentColor, nightMaterials);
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

      customAnimate = (_t, dt, _n, broken) => {
        if (broken) return;
        holoRing1.rotation.y += dt * 1.4;
        holoRing1.rotation.x += dt * 0.6;
        holoRing2.rotation.z -= dt * 1.8;
        holoCore.rotation.y -= dt * 2.2;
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

      // Outdoor dining sets with umbrellas & chairs
      [-1.8, 1.8].forEach((tx) => {
        const tz = bd / 2 - 0.95;
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 14), woodMat);
        tbl.position.set(tx, 0.9, tz);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), darkSteelMat);
        leg.position.set(tx, 0.6, tz);
        const umb = registerPrimary(new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.45, 10), awningMat));
        umb.position.set(tx, 2.35, tz);
        const uPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 6), woodMat);
        uPole.position.set(tx, 1.5, tz);
        group.add(tbl, leg, umb, uPole);
        [-0.7, 0.7].forEach((cx) => {
          const chair = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.45, 0.38), woodMat);
          chair.position.set(tx + cx, 0.55, tz);
          group.add(chair);
        });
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

      // Service counter window, striped fabric awning & menu chalkboard A-frame
      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 1.45, 0.12), glassMat);
      win.position.set(0, 1.6, d / 2 - 0.35);
      const counter = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.16, 0.55), woodMat);
      counter.position.set(0, 1.08, d / 2 - 0.16);
      const awning = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(w * 0.9, 0.18, 1.35)), awningMat);
      awning.position.set(0, 2.55, d / 2 + 0.22);
      awning.rotation.x = 0.28;
      awning.castShadow = true;
      const menuBoard = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.12), darkSteelMat);
      menuBoard.position.set(-w * 0.48, 0.72, bd / 2 - 0.5);
      group.add(win, counter, awning, menuBoard);

      // Cozy bistro round tables & stools
      [-1.1, 1.3].forEach((tx) => {
        const tbl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 14), woodMat);
        tbl.position.set(tx, 0.92, bd / 2 - 0.8);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.14, 0.65, 8), darkSteelMat);
        leg.position.set(tx, 0.6, bd / 2 - 0.8);
        group.add(tbl, leg);
      });
      addSignBanner(group, 0, 3.05, d / 2 - 0.25, w * 0.58, 0.5, building.accentColor, nightMaterials);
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

      // Colorful merchandise display stand outside
      const rackStand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.1, 12), woodMat);
      rackStand.position.set(1.6, 0.82, bd / 2 - 0.7);
      group.add(rackStand);
      ['#f43f5e', '#38bdf8', '#facc15'].forEach((bCol, idx) => {
        const toy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), createMat(bCol, { roughness: 0.55 }));
        toy.position.set(1.4 + idx * 0.22, 1.55 + (idx % 2) * 0.15, bd / 2 - 0.7);
        group.add(toy);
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
        [-1.4, -1.2, 0.42],
        [1.5, -0.8, 0.36],
        [-1.8, 1.1, 0.34],
      ].forEach(([lx, lz, lr]) => {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(lr, lr, 0.04, 10, 1, false, 0, Math.PI * 1.75), padMat);
        pad.position.set(lx, 0.36, lz);
        const lotus = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 6), lotusMat);
        lotus.position.set(lx, 0.44, lz);
        group.add(pad, lotus);
      });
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

      // Animated water jet spray
      const jetGroup = new THREE.Group();
      const jetMat = createMat('#e0f2fe', { transparent: true, opacity: 0.76, roughness: 0.08, clearcoat: 0.8 });
      const jets: THREE.Mesh[] = [];
      for (let i = 0; i < 10; i++) {
        const j = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), jetMat);
        jetGroup.add(j);
        jets.push(j);
      }
      group.add(jetGroup);
      customAnimate = (t, _dt, _isNight, broken) => {
        jetGroup.visible = !broken;
        if (broken) return;
        jets.forEach((j, i) => {
          const u = (t * 1.45 + i / 10) % 1;
          const a = (i / 10) * Math.PI * 2;
          j.position.set(
            Math.cos(a) * u * 1.45,
            3.15 + Math.sin(u * Math.PI) * 1.55 - u * 2.25,
            Math.sin(a) * u * 1.45,
          );
          const s = 0.55 + Math.sin(u * Math.PI) * 0.65;
          j.scale.setScalar(s);
        });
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
  }

  // Level 2 & Level 3 Architectural Upgrade Accents (golden trim banners / finials)
  if (building.level >= 2 && def.category !== 'decor' && !def.isPath) {
    const trimMat = createMat('#facc15', { roughness: 0.32, metalness: 0.8 });
    const cornerDistX = bw / 2 - 0.55;
    const cornerDistZ = bd / 2 - 0.55;
    const postH = Math.min(3.4, Math.max(1.4, def.height * 0.35));
    [
      [-cornerDistX, cornerDistZ],
      [cornerDistX, cornerDistZ],
    ].forEach(([px, pz]) => {
      const finialPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, postH, 6), steelMat);
      finialPost.position.set(px, postH / 2 + 0.3, pz);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), trimMat);
      orb.position.set(px, postH + 0.4, pz);
      group.add(finialPost, orb);
      if (building.level >= 3) {
        const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.34, 0.05), trimMat);
        pennant.position.set(px + (px > 0 ? -0.34 : 0.34), postH + 0.05, pz);
        group.add(pennant);
      }
    });
  }

  // Maintenance / Closed hazard beacon on top when broken or closed
  let hazardBeacon: THREE.Mesh | null = null;
  if (def.category !== 'decor' && !def.isPath && def.id !== 'parking_lot') {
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
      if ((obj as THREE.Mesh).isMesh) {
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
