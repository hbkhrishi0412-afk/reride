/** Lets mobile screens and overlays intercept Android hardware back before app-level navigation. */
let handler: (() => boolean) | null = null;
const overlayStack: Array<() => boolean> = [];

export function setHardwareBackHandler(next: (() => boolean) | null): void {
  handler = next;
}

/** Register an active modal/drawer back handler (LIFO); returns an unregister cleanup. */
export function pushHardwareBackHandler(next: () => boolean): () => void {
  overlayStack.push(next);
  return () => {
    const idx = overlayStack.lastIndexOf(next);
    if (idx !== -1) overlayStack.splice(idx, 1);
  };
}

/** @returns true if the active overlay or screen consumed the back press */
export function tryHardwareBack(): boolean {
  for (let i = overlayStack.length - 1; i >= 0; i--) {
    if (overlayStack[i]()) return true;
  }
  return handler?.() ?? false;
}
