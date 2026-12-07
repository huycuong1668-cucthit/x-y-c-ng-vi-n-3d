export interface TouchGhostState {
  active: boolean;
  valid: boolean;
  mode: 'build' | 'move' | null;
  defId: string | null;
  cost: number;
  x: number;
  z: number;
}

type BridgeListener = () => void;

class InputBridge {
  public joystickMove = { x: 0, y: 0 };
  public joystickRun = false;

  public touchGhost: TouchGhostState = {
    active: false,
    valid: true,
    mode: null,
    defId: null,
    cost: 0,
    x: 0,
    z: 0,
  };

  public liveFps = 60;

  private listeners = new Set<BridgeListener>();

  public confirmTouchPlacement: (() => boolean) | null = null;
  public cancelTouchPlacement: (() => void) | null = null;
  public recenterGhostToView: (() => void) | null = null;

  public subscribe(fn: BridgeListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  public setTouchGhost(next: Partial<TouchGhostState>) {
    const merged: TouchGhostState = { ...this.touchGhost, ...next };
    if (
      merged.active === this.touchGhost.active &&
      merged.valid === this.touchGhost.valid &&
      merged.mode === this.touchGhost.mode &&
      merged.defId === this.touchGhost.defId &&
      merged.cost === this.touchGhost.cost &&
      Math.abs(merged.x - this.touchGhost.x) < 0.05 &&
      Math.abs(merged.z - this.touchGhost.z) < 0.05
    ) {
      return;
    }
    this.touchGhost = merged;
    this.emit();
  }

  public setLiveFps(fps: number) {
    const rounded = Math.max(1, Math.round(fps));
    if (rounded === this.liveFps) return;
    this.liveFps = rounded;
    this.emit();
  }
}

export const inputBridge = new InputBridge();
