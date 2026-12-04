import type { GraphicsQuality } from '../types/game';

export type DeviceCategory = 'phone' | 'tablet' | 'desktop';

export function isTouchCapable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    navigator.maxTouchPoints > 0 ||
    'ontouchstart' in window ||
    window.matchMedia('(pointer: coarse)').matches
  );
}

export function detectDeviceCategory(): DeviceCategory {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  const h = window.innerHeight;
  const minDim = Math.min(w, h);
  const maxDim = Math.max(w, h);
  const ua = navigator.userAgent;
  const isMobileUA = /Android|iPhone|iPod|Windows Phone|BlackBerry/i.test(ua);
  const isTabletUA = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));

  if (isTabletUA || (isTouchCapable() && minDim >= 600 && minDim < 1024)) {
    return 'tablet';
  }
  if ((isMobileUA && minDim < 600) || (isTouchCapable() && maxDim < 920 && minDim < 580)) {
    return 'phone';
  }
  if (w < 640) return 'phone';
  if (w < 1024 && isTouchCapable()) return 'tablet';
  return 'desktop';
}

export function isMobileOrTabletDevice(): boolean {
  const cat = detectDeviceCategory();
  return cat === 'phone' || cat === 'tablet';
}

export function detectRecommendedQuality(): GraphicsQuality {
  if (typeof window === 'undefined') return 'cinematic_ultra';
  const cat = detectDeviceCategory();
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mem = nav.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;

  if (mem <= 2 || cores <= 2) return 'medium';
  if (cat === 'phone') {
    return mem >= 6 && cores >= 6 ? 'high' : 'medium';
  }
  if (cat === 'tablet') {
    return mem >= 6 ? 'ultra' : 'high';
  }
  return 'cinematic_ultra';
}
