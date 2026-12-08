import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';

export interface HudOffset {
  x: number;
  y: number;
}

interface UseDraggableHudOptions {
  storageKey: string;
  defaultOffset?: HudOffset;
  enabled?: boolean;
}

const INTERACTIVE_SELECTOR =
  'button, input, select, textarea, a, [role="button"], [data-no-drag="true"]';

function loadSavedOffset(storageKey: string, fallback: HudOffset): HudOffset {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HudOffset>;
    if (
      typeof parsed?.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed?.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function clampHudOffset(offset: HudOffset): HudOffset {
  if (typeof window === 'undefined') return offset;
  const maxX = Math.max(120, window.innerWidth - 120);
  const maxY = Math.max(120, window.innerHeight - 90);
  return {
    x: Math.max(-maxX, Math.min(maxX, Math.round(offset.x))),
    y: Math.max(-maxY, Math.min(maxY, Math.round(offset.y))),
  };
}

export function useDraggableHud({
  storageKey,
  defaultOffset = { x: 0, y: 0 },
  enabled = true,
}: UseDraggableHudOptions) {
  const [offset, setOffset] = useState<HudOffset>(() =>
    loadSavedOffset(storageKey, defaultOffset),
  );
  const [isDragging, setIsDragging] = useState(false);

  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const persistOffset = useCallback(
    (next: HudOffset) => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    },
    [storageKey],
  );

  useEffect(() => {
    const onResize = () => {
      setOffset((prev) => clampHudOffset(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: globalThis.PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      setIsDragging(true);
      const next = clampHudOffset({
        x: drag.originX + dx,
        y: drag.originY + dy,
      });
      setOffset(next);
    };

    const finishDrag = (e: globalThis.PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      if (drag.moved) {
        persistOffset(offsetRef.current);
      }
      dragStateRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [persistOffset]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) return;

      dragStateRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originX: offsetRef.current.x,
        originY: offsetRef.current.y,
        moved: false,
      };
    },
    [enabled],
  );

  const resetOffset = useCallback(() => {
    setOffset(defaultOffset);
    persistOffset(defaultOffset);
  }, [defaultOffset, persistOffset]);

  const hasMoved = offset.x !== defaultOffset.x || offset.y !== defaultOffset.y;

  const dragStyle: CSSProperties | undefined =
    offset.x !== 0 || offset.y !== 0
      ? { transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }
      : undefined;

  return {
    offset,
    hasMoved,
    isDragging,
    dragStyle,
    dragProps: {
      onPointerDown,
    },
    resetOffset,
  };
}
