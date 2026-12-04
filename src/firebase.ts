import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  collection,
  query,
  where,
  onSnapshot,
  writeBatch,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { ParkSnapshot } from './types/game';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function toFirestoreSaveId(slotName: string): string {
  if (slotName === '__autosave__') return 'autosave';
  const normalized = slotName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  let hash = 2166136261;
  for (let i = 0; i < slotName.length; i++) {
    hash ^= slotName.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(36);
  return `slot_${normalized || 'park'}_${hex}`.slice(0, 120);
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  await ensureUserProfile(cred.user);
  return cred.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuthState(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Park Director').slice(0, 100);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const batch = writeBatch(db);
      batch.set(userRef, {
        uid: user.uid,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else if (snap.data()?.displayName !== displayName) {
      await updateDoc(userRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function saveCloudSnapshot(user: User, snapshot: ParkSnapshot): Promise<void> {
  const saveId = toFirestoreSaveId(snapshot.slotName);
  const savePath = `users/${user.uid}/saves/${saveId}`;
  const userRef = doc(db, 'users', user.uid);
  const saveRef = doc(db, 'users', user.uid, 'saves', saveId);

  const cleanSnap = stripUndefinedDeep({
    slotName: snapshot.slotName.slice(0, 80),
    parkName: snapshot.parkName.slice(0, 80),
    version: snapshot.version,
    savedAt: snapshot.savedAt.slice(0, 64),
    money: Number(snapshot.money) || 0,
    xp: Number(snapshot.xp) || 0,
    level: Math.max(1, Number(snapshot.level) || 1),
    reputation: Number(snapshot.reputation) || 0,
    satisfaction: Number(snapshot.satisfaction ?? 78),
    day: Math.max(1, Number(snapshot.day) || 1),
    timeOfDay: Number(snapshot.timeOfDay) || 9.5,
    weather: snapshot.weather,
    autoWeather: Boolean(snapshot.autoWeather),
    parkTicketPrice: Number(snapshot.parkTicketPrice) || 25,
    marketingBudget: Number(snapshot.marketingBudget) || 0,
    buildings: (snapshot.buildings || []).slice(0, 500),
    paths: (snapshot.paths || []).slice(0, 1500),
    staff: (snapshot.staff || []).slice(0, 60).map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      salaryPerDay: m.salaryPerDay,
      skill: m.skill,
      efficiency: m.efficiency,
      hiredDay: m.hiredDay,
      assignedZoneId: m.assignedZoneId ?? 'all',
    })),
    zones: (snapshot.zones || []).slice(0, 20),
    economyHistory: (snapshot.economyHistory || []).slice(-120),
    quests: (snapshot.quests || []).slice(0, 40),
    achievements: (snapshot.achievements || []).slice(0, 40),
  });

  try {
    const [userDoc, saveDoc] = await Promise.all([getDoc(userRef), getDoc(saveRef)]);
    if (saveDoc.exists()) {
      await updateDoc(saveRef, {
        ...cleanSnap,
        updatedAt: serverTimestamp(),
      });
    } else {
      const batch = writeBatch(db);
      if (!userDoc.exists()) {
        const displayName = (user.displayName || user.email?.split('@')[0] || 'Park Director').slice(0, 100);
        batch.set(userRef, {
          uid: user.uid,
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(saveRef, {
        ownerId: user.uid,
        slotId: saveId,
        ...cleanSnap,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, savePath);
  }
}

export async function deleteCloudSave(user: User, slotName: string): Promise<void> {
  const saveId = toFirestoreSaveId(slotName);
  const savePath = `users/${user.uid}/saves/${saveId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'saves', saveId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, savePath);
  }
}

export function subscribeUserCloudSaves(
  user: User,
  onData: (saves: ParkSnapshot[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const colPath = `users/${user.uid}/saves`;
  const q = query(collection(db, 'users', user.uid, 'saves'), where('ownerId', '==', user.uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ParkSnapshot[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          version: Number(d.version ?? 1),
          savedAt: String(d.savedAt ?? new Date().toISOString()),
          slotName: String(d.slotName ?? docSnap.id),
          parkName: String(d.parkName ?? 'Wonderland Empire'),
          money: Number(d.money ?? 0),
          xp: Number(d.xp ?? 0),
          level: Number(d.level ?? 1),
          reputation: Number(d.reputation ?? 50),
          satisfaction: typeof d.satisfaction === 'number' ? d.satisfaction : 78,
          day: Number(d.day ?? 1),
          timeOfDay: Number(d.timeOfDay ?? 9.5),
          weather: d.weather ?? 'sunny',
          autoWeather: Boolean(d.autoWeather ?? true),
          parkTicketPrice: Number(d.parkTicketPrice ?? 25),
          marketingBudget: Number(d.marketingBudget ?? 150),
          buildings: Array.isArray(d.buildings) ? d.buildings : [],
          paths: Array.isArray(d.paths) ? d.paths : [],
          staff: Array.isArray(d.staff) ? d.staff : [],
          zones: Array.isArray(d.zones) ? d.zones : [],
          economyHistory: Array.isArray(d.economyHistory) ? d.economyHistory : [],
          quests: Array.isArray(d.quests) ? d.quests : [],
          achievements: Array.isArray(d.achievements) ? d.achievements : [],
        });
      });
      items.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    },
  );
}
