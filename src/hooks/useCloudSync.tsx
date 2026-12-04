import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  deleteCloudSave,
  ensureUserProfile,
  saveCloudSnapshot,
  signInWithGoogle,
  signOutUser,
  subscribeAuthState,
  subscribeUserCloudSaves,
} from '../firebase';
import { registerCloudSaveHook, useParkStore } from '../store/useParkStore';
import type { ParkSnapshot } from '../types/game';

interface CloudSyncContextValue {
  user: User | null;
  authReady: boolean;
  cloudSaves: ParkSnapshot[];
  isSyncing: boolean;
  syncError: string | null;
  lastSyncedAt: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  uploadSnapshot: (snap: ParkSnapshot) => Promise<void>;
  uploadCurrentPark: (slotName?: string) => Promise<void>;
  removeCloudSave: (slotName: string) => Promise<void>;
}

const CloudSyncContext = createContext<CloudSyncContextValue | null>(null);

export const CloudSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSaves, setCloudSaves] = useState<ParkSnapshot[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  useEffect(() => {
    const unsubAuth = subscribeAuthState((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setSyncError(null);
      if (!nextUser) {
        setCloudSaves([]);
      }
    });
    return unsubAuth;
  }, []);

  const uploadSnapshot = useCallback(
    async (snap: ParkSnapshot) => {
      if (!user) return;
      setIsSyncing(true);
      setSyncError(null);
      try {
        await saveCloudSnapshot(user, snap);
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Không thể đồng bộ lên Cloud.');
      } finally {
        setIsSyncing(false);
      }
    },
    [user],
  );

  useEffect(() => {
    if (!user) {
      registerCloudSaveHook(null);
      return;
    }

    let cancelled = false;
    void ensureUserProfile(user).catch((err) => {
      if (!cancelled) {
        setSyncError(err instanceof Error ? err.message : 'Lỗi khởi tạo hồ sơ Cloud.');
      }
    });

    const unsubSaves = subscribeUserCloudSaves(
      user,
      (saves) => {
        if (!cancelled) {
          setCloudSaves(saves);
          setSyncError(null);
        }
      },
      (err) => {
        if (!cancelled) {
          setSyncError(err.message);
        }
      },
    );

    registerCloudSaveHook((snap) => {
      void uploadSnapshot(snap);
    });

    return () => {
      cancelled = true;
      unsubSaves();
      registerCloudSaveHook(null);
    };
  }, [user, uploadSnapshot]);

  const signIn = useCallback(async () => {
    setSyncError(null);
    setIsSyncing(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đăng nhập Google thất bại.';
      if (!msg.includes('popup-closed-by-user')) {
        setSyncError('Không thể đăng nhập Google. Vui lòng thử lại.');
      }
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setSyncError(null);
    try {
      await signOutUser();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Lỗi khi đăng xuất.');
    }
  }, []);

  const uploadCurrentPark = useCallback(
    async (slotName?: string) => {
      if (!user) return;
      const store = useParkStore.getState();
      const targetSlot = (slotName || `Cloud_Ngay_${store.day}`).trim();
      const snap = store.buildSnapshot(targetSlot);
      await uploadSnapshot(snap);
      store.pushNotification(
        'Đã đồng bộ lên Cloud',
        `Bản lưu "${targetSlot}" đã sẵn sàng trên cả PC và Android.`,
        'success',
      );
    },
    [user, uploadSnapshot],
  );

  const removeCloudSave = useCallback(
    async (slotName: string) => {
      if (!user) return;
      setIsSyncing(true);
      setSyncError(null);
      try {
        await deleteCloudSave(user, slotName);
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Không thể xóa bản lưu Cloud.');
      } finally {
        setIsSyncing(false);
      }
    },
    [user],
  );

  return (
    <CloudSyncContext.Provider
      value={{
        user,
        authReady,
        cloudSaves,
        isSyncing,
        syncError,
        lastSyncedAt,
        signIn,
        signOut,
        uploadSnapshot,
        uploadCurrentPark,
        removeCloudSave,
      }}
    >
      {children}
    </CloudSyncContext.Provider>
  );
};

export function useCloudSync(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext);
  if (!ctx) {
    throw new Error('useCloudSync must be used inside CloudSyncProvider');
  }
  return ctx;
}
