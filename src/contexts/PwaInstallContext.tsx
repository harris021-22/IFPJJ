import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const STORAGE_KEY_SEEN = 'ifpjj_pwa_install_prompt_seen';

let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(event: BeforeInstallPromptEvent | null) => void>();

function notifyPromptListeners(event: BeforeInstallPromptEvent | null) {
  capturedDeferredPrompt = event;
  promptListeners.forEach((listener) => listener(event));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    notifyPromptListeners(event as BeforeInstallPromptEvent);
  });

  window.addEventListener('appinstalled', () => {
    notifyPromptListeners(null);
    try {
      window.localStorage.setItem(STORAGE_KEY_SEEN, 'installed');
    } catch {
      // Ignore storage errors in private browsing modes
    }
  });
}

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    nav.standalone === true ||
    document.referrer.includes('android-app://')
  );
}

export function detectPlatform(): { isIos: boolean; isAndroid: boolean } {
  if (typeof window === 'undefined') {
    return { isIos: false, isAndroid: false };
  }
  const ua = window.navigator.userAgent.toLowerCase();
  const isIos =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(ua);
  return { isIos, isAndroid };
}

function readSeenFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY_SEEN) !== null;
  } catch {
    return false;
  }
}

function writeSeenFlag(value: 'dismissed' | 'installed') {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_SEEN, value);
  } catch {
    // Ignore storage errors
  }
}

export type InstallPromptResult = 'accepted' | 'dismissed' | 'unavailable';

interface PwaInstallContextValue {
  deferredPrompt: BeforeInstallPromptEvent | null;
  canPromptNatively: boolean;
  isInstalled: boolean;
  isIos: boolean;
  isAndroid: boolean;
  showFirstVisitModal: boolean;
  promptInstall: () => Promise<InstallPromptResult>;
  dismissFirstVisitModal: () => void;
  openInstallModal: () => void;
}

const PwaInstallContext = createContext<PwaInstallContextValue | null>(null);

export function PwaInstallProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => capturedDeferredPrompt,
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneMode());
  const [showFirstVisitModal, setShowFirstVisitModal] = useState<boolean>(
    () => !detectStandaloneMode() && !readSeenFlag(),
  );

  const { isIos, isAndroid } = useMemo(() => detectPlatform(), []);

  useEffect(() => {
    const handlePromptUpdate = (event: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(event);
    };
    promptListeners.add(handlePromptUpdate);

    // Sync in case event fired between initial render and effect
    if (capturedDeferredPrompt !== deferredPrompt) {
      setDeferredPrompt(capturedDeferredPrompt);
    }

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowFirstVisitModal(false);
      writeSeenFlag('installed');
    };

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setShowFirstVisitModal(false);
      }
    };

    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      promptListeners.delete(handlePromptUpdate);
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, [deferredPrompt]);

  const dismissFirstVisitModal = useCallback(() => {
    writeSeenFlag('dismissed');
    setShowFirstVisitModal(false);
  }, []);

  const openInstallModal = useCallback(() => {
    if (!isInstalled) {
      setShowFirstVisitModal(true);
    }
  }, [isInstalled]);

  const promptInstall = useCallback(async (): Promise<InstallPromptResult> => {
    const activePrompt = deferredPrompt ?? capturedDeferredPrompt;
    if (!activePrompt) return 'unavailable';

    await activePrompt.prompt();
    const { outcome } = await activePrompt.userChoice;

    notifyPromptListeners(null);
    setDeferredPrompt(null);

    if (outcome === 'accepted') {
      writeSeenFlag('installed');
      setIsInstalled(true);
      setShowFirstVisitModal(false);
      return 'accepted';
    }

    writeSeenFlag('dismissed');
    setShowFirstVisitModal(false);
    return 'dismissed';
  }, [deferredPrompt]);

  const value = useMemo<PwaInstallContextValue>(
    () => ({
      deferredPrompt,
      canPromptNatively: Boolean(deferredPrompt),
      isInstalled,
      isIos,
      isAndroid,
      showFirstVisitModal: showFirstVisitModal && !isInstalled,
      promptInstall,
      dismissFirstVisitModal,
      openInstallModal,
    }),
    [
      deferredPrompt,
      isInstalled,
      isIos,
      isAndroid,
      showFirstVisitModal,
      promptInstall,
      dismissFirstVisitModal,
      openInstallModal,
    ],
  );

  return <PwaInstallContext.Provider value={value}>{children}</PwaInstallContext.Provider>;
}

export function usePwaInstall(): PwaInstallContextValue {
  const ctx = useContext(PwaInstallContext);
  if (!ctx) {
    throw new Error('usePwaInstall deve ser usado dentro de PwaInstallProvider');
  }
  return ctx;
}
