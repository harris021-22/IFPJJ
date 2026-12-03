export const MOBILE_SWIPE_MAX_WIDTH = 1024;
export const SWIPE_EDGE_GUARD_PX = 24;
export const SWIPE_MIN_DISTANCE_PX = 64;
export const SWIPE_HORIZONTAL_RATIO = 1.6;
export const SWIPE_MAX_DURATION_MS = 700;

export type SwipeDirection = 'next' | 'prev';

export function resolveActiveMobileTabIndex(
  pathname: string,
  tabPaths: string[],
): number {
  const exactIdx = tabPaths.indexOf(pathname);
  if (exactIdx !== -1) return exactIdx;

  if (pathname === '/perfil') {
    const studentProfileIdx = tabPaths.indexOf('/aluno/perfil');
    if (studentProfileIdx !== -1) return studentProfileIdx;
  }

  if (pathname === '/aluno/perfil') {
    const genericProfileIdx = tabPaths.indexOf('/perfil');
    if (genericProfileIdx !== -1) return genericProfileIdx;
  }

  return -1;
}

export function evaluateHorizontalTabSwipe(params: {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  durationMs: number;
  viewportWidth: number;
  currentIndex: number;
  tabPaths: string[];
}): { targetPath: string; direction: SwipeDirection } | null {
  const {
    startX,
    startY,
    endX,
    endY,
    durationMs,
    viewportWidth,
    currentIndex,
    tabPaths,
  } = params;

  if (viewportWidth >= MOBILE_SWIPE_MAX_WIDTH) return null;
  if (currentIndex < 0 || tabPaths.length < 2) return null;
  if (durationMs <= 0 || durationMs > SWIPE_MAX_DURATION_MS) return null;
  if (startX < SWIPE_EDGE_GUARD_PX || startX > viewportWidth - SWIPE_EDGE_GUARD_PX) {
    return null;
  }

  const dx = endX - startX;
  const dy = endY - startY;

  if (Math.abs(dx) < SWIPE_MIN_DISTANCE_PX) return null;
  if (Math.abs(dx) <= Math.abs(dy) * SWIPE_HORIZONTAL_RATIO) return null;

  if (dx < 0) {
    const nextIdx = currentIndex + 1;
    if (nextIdx >= tabPaths.length) return null;
    return {
      targetPath: tabPaths[nextIdx],
      direction: 'next',
    };
  }

  const prevIdx = currentIndex - 1;
  if (prevIdx < 0) return null;
  return {
    targetPath: tabPaths[prevIdx],
    direction: 'prev',
  };
}
