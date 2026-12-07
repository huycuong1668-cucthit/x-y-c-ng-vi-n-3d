import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AgeGroup,
  BodyBuildType,
  CharacterAnimAction,
  GenderType,
  HeldItemType,
  OutfitStyle,
  PetChoice,
  WearableAccessoryId,
} from '../types/game';
import { BONE_INDEX, createHeldPropGroup, createSkinnedCharacter, pickCharacterPresetId, SkinnedCharacterHandle } from '../engine/characters';
import { createCustomGlbCharacterHandle, disposeObjectHierarchy } from '../engine/customGlbCharacter';

export interface ViewerCharacterPreviewProps {
  gender: GenderType;
  ageGroup: AgeGroup;
  petSpecies: PetChoice;
  shirtColor: number;
  pantsColor: number;
  hairColor: number;
  hasHat: boolean;
  hatColor: number;
  skinColor?: number;
  bodyBuild?: BodyBuildType;
  outfitStyle?: OutfitStyle;
  wearableAccessories?: WearableAccessoryId[];
  customAvatarUrl?: string | null;
  heldItem?: HeldItemType;
  externalPose?: { action: CharacterAnimAction; seq: number } | null;
  seedKey?: string;
  heightClass?: string;
  compact?: boolean;
}

function buildCompositePetGroup(species: Exclude<PetChoice, 'none'>): THREE.Group {
  const group = new THREE.Group();
  const palette =
    species === 'corgi'
      ? { coat: 0xd97706, belly: 0xfef3c7, ear: 0x92400e, scale: 0.92 }
      : species === 'retriever'
        ? { coat: 0xf59e0b, belly: 0xfde68a, ear: 0xb45309, scale: 1.08 }
        : { coat: 0xf8fafc, belly: 0xe2e8f0, ear: 0xcbd5e1, scale: 0.85 };

  const coatMat = new THREE.MeshStandardMaterial({ color: palette.coat, roughness: 0.82, metalness: 0.02 });
  const earMat = new THREE.MeshStandardMaterial({ color: palette.ear, roughness: 0.85, metalness: 0.02 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45, metalness: 0.15 });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.1 });

  const bodyGeo = new THREE.CapsuleGeometry(0.13, 0.28, 6, 12);
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, coatMat);
  body.position.set(0, 0.24, 0);
  body.castShadow = true;
  group.add(body);

  const collarGeo = new THREE.TorusGeometry(0.11, 0.02, 8, 16);
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.set(0, 0.28, 0.14);
  collar.rotation.x = Math.PI / 4;
  group.add(collar);

  const headGeo = new THREE.SphereGeometry(0.125, 14, 12);
  const head = new THREE.Mesh(headGeo, coatMat);
  head.position.set(0, 0.37, 0.21);
  head.castShadow = true;
  group.add(head);

  const snoutGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.11, 10);
  snoutGeo.rotateX(Math.PI / 2);
  const snout = new THREE.Mesh(snoutGeo, coatMat);
  snout.position.set(0, 0.34, 0.32);
  group.add(snout);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), noseMat);
  nose.position.set(0, 0.355, 0.375);
  group.add(nose);

  const earGeo = new THREE.ConeGeometry(0.042, 0.11, 8);
  const earL = new THREE.Mesh(earGeo, earMat);
  earL.position.set(-0.085, 0.47, 0.19);
  earL.rotation.z = 0.28;
  const earR = new THREE.Mesh(earGeo, earMat);
  earR.position.set(0.085, 0.47, 0.19);
  earR.rotation.z = -0.28;
  group.add(earL, earR);

  const legGeo = new THREE.CylinderGeometry(0.032, 0.026, 0.18, 8);
  const legOffsets: [number, number][] = [
    [-0.075, 0.12],
    [0.075, 0.12],
    [-0.075, -0.11],
    [0.075, -0.11],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, coatMat);
    leg.position.set(lx, 0.09, lz);
    leg.castShadow = true;
    group.add(leg);
  }

  const tailGeo = new THREE.CapsuleGeometry(0.025, 0.11, 4, 8);
  const tail = new THREE.Mesh(tailGeo, earMat);
  tail.name = 'pet_tail';
  tail.position.set(0, 0.32, -0.22);
  tail.rotation.x = -0.7;
  group.add(tail);

  group.scale.setScalar(palette.scale);
  return group;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ViewerCharacterPreview: React.FC<ViewerCharacterPreviewProps> = ({
  gender,
  ageGroup,
  petSpecies,
  shirtColor,
  pantsColor,
  hairColor,
  hasHat,
  hatColor,
  skinColor = 0xf1c27d,
  bodyBuild = 'normal',
  outfitStyle = 'casual',
  wearableAccessories = [],
  customAvatarUrl,
  heldItem = 'none',
  externalPose = null,
  seedKey = 'viewer',
  heightClass = 'h-56',
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pose, setPose] = useState<CharacterAnimAction>('idle');

  const poseRef = useRef<CharacterAnimAction>('idle');
  poseRef.current = pose;

  useEffect(() => {
    if (externalPose?.action) {
      setPose(externalPose.action);
    }
  }, [externalPose?.action, externalPose?.seq]);

  const sceneRefs = useRef<{
    stageGroup: THREE.Group;
    characterHandle: SkinnedCharacterHandle | null;
    petGroup: THREE.Group | null;
    heldGroup: THREE.Group | null;
    isCustomAvatar: boolean;
    isSoftwareGl: boolean;
    yawOffset: number;
    dragging: boolean;
    lastPointerX: number;
  } | null>(null);

  // Initialize Three.js renderer + studio lighting once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(180, container.clientWidth);
    const height = Math.max(160, container.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
    camera.position.set(0, 1.32, 3.35);
    camera.lookAt(0, 0.85, 0);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.0);
    keyLight.position.set(2.4, 4.2, 3.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-2.5, 2.2, -2.5);
    scene.add(rimLight);

    // Subtle studio turntable plinth
    const plinthGeo = new THREE.CylinderGeometry(0.95, 1.05, 0.08, 32);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x172554,
      roughness: 0.35,
      metalness: 0.45,
      envMapIntensity: 0.8,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.set(0, -0.04, 0);
    plinth.receiveShadow = true;
    scene.add(plinth);

    const ringGeo = new THREE.RingGeometry(0.88, 0.94, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 0.004, 0);
    scene.add(ring);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const stateRef = {
      stageGroup,
      characterHandle: null as SkinnedCharacterHandle | null,
      petGroup: null as THREE.Group | null,
      heldGroup: null as THREE.Group | null,
      isCustomAvatar: false,
      isSoftwareGl,
      yawOffset: 0.25,
      dragging: false,
      lastPointerX: 0,
    };
    sceneRefs.current = stateRef;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(120, Math.floor(entry.contentRect.width));
      const h = Math.max(120, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      if (!stateRef.dragging) {
        stateRef.yawOffset += dt * 0.45;
      }
      stageGroup.rotation.y = stateRef.yawOffset;

      if (stateRef.characterHandle) {
        const targetAct = poseRef.current;
        stateRef.characterHandle.setAction(targetAct, targetAct === 'run' ? 1.2 : 1.0);
        stateRef.characterHandle.update(dt);
        if (targetAct === 'sit' && !stateRef.isCustomAvatar) {
          stateRef.characterHandle.group.position.y = -0.18;
        } else {
          stateRef.characterHandle.group.position.y = 0;
        }
        if (stateRef.heldGroup) {
          const rightForearm = !stateRef.isCustomAvatar
            ? stateRef.characterHandle.skinnedMesh?.skeleton?.bones?.[BONE_INDEX.forearmR]
            : undefined;
          if (rightForearm) {
            stateRef.characterHandle.group.updateMatrixWorld(true);
            stateRef.heldGroup.position
              .set(0, -0.24, 0.03)
              .applyMatrix4(rightForearm.matrixWorld);
            rightForearm.getWorldQuaternion(stateRef.heldGroup.quaternion);
            stateRef.heldGroup.scale.setScalar(stateRef.characterHandle.group.scale.x);
          } else {
            stateRef.heldGroup.position.set(
              stateRef.characterHandle.group.position.x + 0.28,
              0.94,
              stateRef.characterHandle.group.position.z + 0.16,
            );
            stateRef.heldGroup.rotation.set(0, 0, 0);
            stateRef.heldGroup.scale.setScalar(1);
          }
        }
      }

      if (stateRef.petGroup) {
        const tail = stateRef.petGroup.getObjectByName('pet_tail');
        if (tail) {
          tail.rotation.z = Math.sin(elapsed * 8.5) * 0.35;
        }
        stateRef.petGroup.position.y =
          poseRef.current === 'walk' || poseRef.current === 'run'
            ? Math.abs(Math.sin(elapsed * 7.5)) * 0.035
            : poseRef.current === 'jump'
              ? Math.abs(Math.sin(elapsed * 6.5)) * 0.22
              : 0;
      }

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      if (stateRef.characterHandle) {
        stageGroup.remove(stateRef.characterHandle.group);
        stateRef.characterHandle.dispose();
        stateRef.characterHandle = null;
      }
      if (stateRef.petGroup) {
        stageGroup.remove(stateRef.petGroup);
        disposeObjectHierarchy(stateRef.petGroup);
        stateRef.petGroup = null;
      }
      if (stateRef.heldGroup) {
        scene.remove(stateRef.heldGroup);
        disposeObjectHierarchy(stateRef.heldGroup);
        stateRef.heldGroup = null;
      }
      plinthGeo.dispose();
      plinthMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRefs.current = null;
    };
  }, []);

  // Rebuild preview character & pet whenever viewer customizes options
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    if (refs.characterHandle) {
      refs.stageGroup.remove(refs.characterHandle.group);
      refs.characterHandle.dispose();
      refs.characterHandle = null;
    }
    if (refs.petGroup) {
      refs.stageGroup.remove(refs.petGroup);
      disposeObjectHierarchy(refs.petGroup);
      refs.petGroup = null;
    }

    let seed = 7;
    for (let i = 0; i < seedKey.length; i++) {
      seed = (seed * 31 + seedKey.charCodeAt(i)) | 0;
    }
    const presetId = pickCharacterPresetId(gender, ageGroup, seed);
    const colors = {
      skin: skinColor,
      shirt: shirtColor,
      pants: pantsColor,
      hair: hairColor,
      hat: hasHat ? hatColor : undefined,
      explicitAppearance: true,
      bodyBuild,
      outfitStyle,
      wearableAccessories,
    };

    const ageScale =
      ageGroup === 'child' ? 0.68 : ageGroup === 'teen' ? 0.90 : ageGroup === 'senior' ? 0.95 : 1.0;

    const handle = customAvatarUrl
      ? createCustomGlbCharacterHandle(
          customAvatarUrl,
          1.68 * ageScale,
          !refs.isSoftwareGl,
          presetId,
          colors,
        )
      : createSkinnedCharacter(presetId, colors, !refs.isSoftwareGl);

    handle.group.position.set(petSpecies !== 'none' ? -0.22 : 0, 0, 0);
    handle.setAction(poseRef.current);
    refs.stageGroup.add(handle.group);
    refs.characterHandle = handle;
    refs.isCustomAvatar = Boolean(customAvatarUrl);

    if (petSpecies !== 'none') {
      const pet = buildCompositePetGroup(petSpecies);
      pet.position.set(0.45, 0, 0.14);
      pet.rotation.y = -0.25;
      refs.stageGroup.add(pet);
      refs.petGroup = pet;
    }
  }, [
    gender,
    ageGroup,
    petSpecies,
    shirtColor,
    pantsColor,
    hairColor,
    hasHat,
    hatColor,
    skinColor,
    bodyBuild,
    outfitStyle,
    wearableAccessories.join(','),
    customAvatarUrl,
    seedKey,
  ]);

  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    if (refs.heldGroup) {
      refs.stageGroup.parent?.remove(refs.heldGroup);
      disposeObjectHierarchy(refs.heldGroup);
      refs.heldGroup = null;
    }
    if (heldItem && heldItem !== 'none' && refs.stageGroup.parent) {
      const prop = createHeldPropGroup(heldItem);
      refs.stageGroup.parent.add(prop);
      refs.heldGroup = prop;
    }
  }, [heldItem]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-cyan-400/25 bg-gradient-to-b from-[#0f1c36] via-[#091224] to-[#080d18]">
      <div
        ref={containerRef}
        onPointerDown={(e) => {
          if (!sceneRefs.current) return;
          sceneRefs.current.dragging = true;
          sceneRefs.current.lastPointerX = e.clientX;
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!sceneRefs.current || !sceneRefs.current.dragging) return;
          const dx = e.clientX - sceneRefs.current.lastPointerX;
          sceneRefs.current.lastPointerX = e.clientX;
          sceneRefs.current.yawOffset += dx * 0.015;
        }}
        onPointerUp={() => {
          if (sceneRefs.current) sceneRefs.current.dragging = false;
        }}
        onPointerCancel={() => {
          if (sceneRefs.current) sceneRefs.current.dragging = false;
        }}
        className={`w-full cursor-grab active:cursor-grabbing touch-none ${heightClass}`}
        aria-label="Xem trước nhân vật 3D của bạn"
      />

      <div className="pointer-events-none absolute top-2 left-2.5 flex items-center gap-1.5 rounded-lg bg-black/50 px-2 py-1 text-[10px] font-semibold text-cyan-200">
        <span>{customAvatarUrl ? 'Mô hình 3D đặc biệt' : 'Nhân vật 3D của bạn'}</span>
        {!compact && <span className="text-slate-400">· Kéo để xoay</span>}
      </div>

      <div className="absolute bottom-2 right-2 flex items-center gap-1">
        {(
          [
            { id: 'idle', label: 'Đứng' },
            { id: 'walk', label: 'Đi bộ' },
            { id: 'celebrate', label: 'Mừng' },
          ] as const
        ).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPose(p.id)}
            className={`rounded-lg px-2 py-1 text-[10px] font-bold transition-colors ${
              pose === p.id
                ? 'bg-cyan-400 text-slate-950'
                : 'bg-black/55 text-slate-200 hover:bg-black/75'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
};
