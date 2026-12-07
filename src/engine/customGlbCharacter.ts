import * as THREE from 'three';
import { type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinnedScene } from 'three/addons/utils/SkeletonUtils.js';
import { CharacterAnimAction } from '../types/game';
import { getOptimizedGLTFLoader } from './assetPipeline';
import { CharacterColors, createSkinnedCharacter, SkinnedCharacterHandle } from './characters';

const customGlbPromiseCache = new Map<string, Promise<GLTF>>();

export function preloadCustomGlb(url: string): Promise<GLTF> {
  let promise = customGlbPromiseCache.get(url);
  if (!promise) {
    const loader = getOptimizedGLTFLoader();
    promise = loader.loadAsync(url).catch((err) => {
      customGlbPromiseCache.delete(url);
      throw err;
    });
    customGlbPromiseCache.set(url, promise);
  }
  return promise;
}

export function disposeObjectHierarchy(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !seenGeos.has(mesh.geometry)) {
      seenGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const rawMat = mesh.material;
    const mats = Array.isArray(rawMat) ? rawMat : rawMat ? [rawMat] : [];
    for (const mat of mats) {
      if (!seenMats.has(mat)) {
        seenMats.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      }
    }
  });
}

function pickClipForAction(clips: THREE.AnimationClip[], action: CharacterAnimAction): THREE.AnimationClip | null {
  if (clips.length === 0) return null;
  const byName = (patterns: string[]) =>
    clips.find((c) => {
      const n = c.name.toLowerCase();
      return patterns.some((p) => n.includes(p));
    });

  switch (action) {
    case 'walk':
      return byName(['walk', 'stride', 'move']) ?? byName(['run', 'jog']) ?? clips[0];
    case 'run':
      return byName(['run', 'sprint', 'jog']) ?? byName(['walk']) ?? clips[0];
    case 'sit':
    case 'ride':
      return byName(['sit', 'chair', 'idle', 'stand']) ?? clips[0];
    case 'celebrate':
    case 'laugh':
      return byName(['dance', 'cheer', 'celebrate', 'jump', 'wave', 'happy']) ?? byName(['idle']) ?? clips[0];
    case 'jump':
      return byName(['jump', 'hop', 'leap', 'dance']) ?? byName(['idle']) ?? clips[0];
    case 'pickup':
      return byName(['pickup', 'pick', 'grab', 'crouch', 'gather', 'kneel']) ?? byName(['idle']) ?? clips[0];
    case 'talk':
    case 'take_photo':
    case 'eat':
      return byName(['talk', 'wave', 'gesture', 'idle']) ?? clips[0];
    case 'swim':
      return byName(['swim', 'walk', 'run']) ?? clips[0];
    case 'idle':
    case 'queue':
    case 'disappointed':
    default:
      return byName(['idle', 'stand', 'breath', 'rest']) ?? clips[0];
  }
}

export function createCustomGlbCharacterHandle(
  url: string,
  targetHeight = 1.68,
  castShadow = true,
  fallbackPresetIndex = 12,
  fallbackColors: CharacterColors = {
    skin: 0xf1c27d,
    shirt: 0x3b82f6,
    pants: 0x1e293b,
    hair: 0x0f172a,
  },
): SkinnedCharacterHandle {
  const group = new THREE.Group();
  let placeholder: SkinnedCharacterHandle | null = createSkinnedCharacter(
    fallbackPresetIndex,
    fallbackColors,
    castShadow,
  );
  group.add(placeholder.group);

  let glbRoot: THREE.Object3D | null = null;
  let glbMixer: THREE.AnimationMixer | null = null;
  let glbActions = new Map<CharacterAnimAction, THREE.AnimationAction>();
  let glbActiveAction: THREE.AnimationAction | null = null;
  let glbHasWalkClip = false;
  let currentAction: CharacterAnimAction = 'idle';
  let animPhase = 0;
  let disposed = false;

  const applyClipAction = (next: CharacterAnimAction, speedMultiplier = 1) => {
    currentAction = next;
    if (placeholder) {
      placeholder.setAction(next, speedMultiplier);
    }
    if (!glbMixer || glbActions.size === 0) return;
    const nextAct = glbActions.get(next);
    if (!nextAct) return;
    nextAct.timeScale = speedMultiplier;
    if (glbActiveAction !== nextAct) {
      nextAct.reset().setEffectiveWeight(1).play();
      if (glbActiveAction) {
        glbActiveAction.crossFadeTo(nextAct, 0.24, true);
      }
      glbActiveAction = nextAct;
    }
  };

  void preloadCustomGlb(url)
    .then((gltf) => {
      if (disposed) return;

      const cloned = cloneSkinnedScene(gltf.scene);
      cloned.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(cloned);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const rawHeight = Math.max(0.05, size.y);
      const maxHorizontal = Math.max(0.05, size.x, size.z);
      const scaleByHeight = targetHeight / rawHeight;
      const maxAllowedScale = (targetHeight * 1.45) / maxHorizontal;
      const normScale = Math.min(scaleByHeight, maxAllowedScale);

      const holder = new THREE.Group();
      cloned.scale.setScalar(normScale);
      cloned.position.set(-center.x * normScale, -box.min.y * normScale, -center.z * normScale);
      cloned.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = castShadow;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          for (const mat of mats) {
            if ('envMapIntensity' in mat) {
              (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.65;
            }
          }
        }
      });
      holder.add(cloned);

      if (placeholder) {
        group.remove(placeholder.group);
        placeholder.dispose();
        placeholder = null;
      }

      glbRoot = holder;
      group.add(holder);

      if (gltf.animations && gltf.animations.length > 0) {
        glbMixer = new THREE.AnimationMixer(cloned);
        glbHasWalkClip = gltf.animations.some((c) => /walk|run|stride|move|jog/i.test(c.name));
        const allActions: CharacterAnimAction[] = [
          'idle',
          'walk',
          'run',
          'sit',
          'eat',
          'take_photo',
          'queue',
          'ride',
          'swim',
          'celebrate',
          'disappointed',
          'talk',
          'laugh',
          'jump',
          'pickup',
        ];
        for (const a of allActions) {
          const clip = pickClipForAction(gltf.animations, a);
          if (clip) {
            glbActions.set(a, glbMixer.clipAction(clip));
          }
        }
        applyClipAction(currentAction, currentAction === 'run' ? 1.25 : 1);
      }
    })
    .catch(() => {
      // Keep procedural placeholder safely if GLB fails to load
    });

  const dummyMesh = placeholder.skinnedMesh;
  const dummyHead = placeholder.headMesh;

  return {
    group,
    skinnedMesh: dummyMesh,
    headMesh: dummyHead,
    mixer: placeholder.mixer,
    actions: placeholder.actions,
    get currentAction() {
      return currentAction;
    },
    setAction: (action: CharacterAnimAction, speedMultiplier = 1) => {
      applyClipAction(action, speedMultiplier);
    },
    update: (dt: number) => {
      if (placeholder) {
        placeholder.update(dt);
        return;
      }
      if (glbMixer) {
        glbMixer.update(dt);
      }
      // Subtle procedural locomotion feedback if the uploaded GLB has no walk/run animation
      if (glbRoot) {
        animPhase +=
          dt *
          (currentAction === 'run'
            ? 11.5
            : currentAction === 'walk'
              ? 7.8
              : currentAction === 'jump'
                ? 6.6
                : currentAction === 'pickup'
                  ? 5.2
                  : currentAction === 'celebrate'
                    ? 8.5
                    : 2.2);
        if (!glbHasWalkClip && (currentAction === 'walk' || currentAction === 'run')) {
          glbRoot.position.y = Math.abs(Math.sin(animPhase)) * (currentAction === 'run' ? 0.08 : 0.045);
          glbRoot.rotation.z = Math.sin(animPhase) * 0.045;
          glbRoot.rotation.x = currentAction === 'run' ? 0.1 : 0.04;
        } else if (currentAction === 'jump') {
          glbRoot.position.y = Math.abs(Math.sin(animPhase)) * 0.42;
          glbRoot.rotation.set(0, 0, 0);
        } else if (currentAction === 'pickup') {
          const dip = Math.abs(Math.sin(animPhase));
          glbRoot.position.y = -0.26 * dip;
          glbRoot.rotation.set(0.42 * dip, 0, 0);
        } else if (currentAction === 'celebrate' && (!glbMixer || glbActions.size <= 1)) {
          glbRoot.position.y = Math.abs(Math.sin(animPhase)) * 0.14;
          glbRoot.rotation.z = Math.sin(animPhase * 1.2) * 0.06;
        } else if (currentAction === 'sit' || currentAction === 'ride') {
          glbRoot.position.y = -0.18;
          glbRoot.rotation.set(0, 0, 0);
        } else {
          glbRoot.position.y = 0;
          glbRoot.rotation.set(0, 0, 0);
        }
      }
    },
    dispose: () => {
      disposed = true;
      if (placeholder) {
        placeholder.dispose();
        placeholder = null;
      }
      if (glbMixer) {
        glbMixer.stopAllAction();
        glbMixer = null;
      }
      if (glbRoot) {
        disposeObjectHierarchy(glbRoot);
        glbRoot = null;
      }
    },
  };
}
