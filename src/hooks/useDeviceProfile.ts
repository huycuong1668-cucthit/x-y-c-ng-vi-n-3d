import { useCallback, useEffect, useState } from 'react';
import {
  detectDeviceCategory,
  isTouchCapable,
  type DeviceCategory,
} from '../engine/deviceDetect';

export interface DeviceProfile {
  device: DeviceCategory;
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isTouch: boolean;
  isCompactLayout: boolean;
  orientation: 'landscape' | 'portrait';
  width: number;
  height: number;
  isFullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
}

function readProfile() {
  if (typeof window === 'undefined') {
    return {
      device: 'desktop' as DeviceCategory,
      isTouch: false,
      orientation: 'landscape' as const,
      width: 1280,
      height: 720,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const device = detectDeviceCategory();
  const isTouch = isTouchCapable();
  const orientation: 'landscape' | 'portrait' = width >= height ? 'landscape' : 'portrait';
  return { device, isTouch, orientation, width, height };
}

export function useDeviceProfile(): DeviceProfile {
  const [metrics, setMetrics] = useState(readProfile);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const update = () => setMetrics(readProfile());
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        if (metrics.isTouch) {
          const orient = screen.orientation as ScreenOrientation & {
            lock?: (o: string) => Promise<void>;
          };
          await orient?.lock?.('landscape').catch(() => undefined);
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen or orientation lock not permitted by browser
    }
  }, [metrics.isTouch]);

  const isPhone = metrics.device === 'phone';
  const isTablet = metrics.device === 'tablet';
  const isDesktop = metrics.device === 'desktop';
  const isCompactLayout = isPhone || isTablet || metrics.width < 1024;

  return {
    ...metrics,
    isPhone,
    isTablet,
    isDesktop,
    isCompactLayout,
    isFullscreen,
    toggleFullscreen,
  };
}
