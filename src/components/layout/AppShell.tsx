import { useEffect, useMemo, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Award,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  CreditCard,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  ShieldCheck,
  UserCheck,
  UserCircle,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { BRAND, getHeaderLogoSrc } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useMural } from '../../contexts/MuralContext';
import {
  evaluateHorizontalTabSwipe,
  MOBILE_SWIPE_MAX_WIDTH,
  resolveActiveMobileTabIndex,
  SWIPE_EDGE_GUARD_PX,
  type SwipeDirection,
} from '../../lib/swipeNavigation';
import type { Polo, UserRole } from '../../types/models';
import { RoleBadge } from '../ui/StatusBadge';
import { StudentAvatar } from '../ui/StudentAvatar';
import { InstallPwaBanner } from './InstallPwaBanner';
import { PushNotificationBanner } from './PushNotificationBanner';

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  featured?: boolean;
}

function getMobileBottomTabs(role: UserRole, isPoloBillingExempt = false): NavItem[] {
  if (role === 'developer' || role === 'admin') {
    return [
      { to: '/admin', label: 'Painel Central', shortLabel: 'Painel', icon: LayoutDashboard },
      { to: '/admin/alunos', label: 'Alunos & Equipe', shortLabel: 'Pessoas', icon: Users },
      {
        to: '/professor/qrcode',
        label: 'Presença & Check-in',
        shortLabel: 'Check-in',
        icon: QrCode,
        featured: true,
      },
      { to: '/admin/financeiro', label: 'Financeiro', shortLabel: 'Financeiro', icon: CreditCard },
      { to: '/mural', label: 'Mural & Avisos', shortLabel: 'Mural', icon: Bell },
    ];
  }

  if (role === 'professor') {
    return [
      { to: '/professor', label: 'Alunos do Polo', shortLabel: 'Alunos', icon: Users },
      { to: '/professor/horarios', label: 'Horários', shortLabel: 'Horários', icon: CalendarClock },
      {
        to: '/professor/qrcode',
        label: 'Presença & Check-in',
        shortLabel: 'Check-in',
        icon: QrCode,
        featured: true,
      },
      { to: '/mural', label: 'Mural & Avisos', shortLabel: 'Mural', icon: Bell },
      { to: '/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
    ];
  }

  if (role === 'monitor') {
    return [
      { to: '/professor', label: 'Alunos do Polo', shortLabel: 'Alunos', icon: Users },
      { to: '/mural', label: 'Mural & Avisos', shortLabel: 'Mural', icon: Bell },
      {
        to: '/professor/qrcode',
        label: 'Presença & Check-in',
        shortLabel: 'Check-in',
        icon: QrCode,
        featured: true,
      },
      !isPoloBillingExempt
        ? { to: '/minha-mensalidade', label: 'Minha Mensalidade', shortLabel: 'Mensalidade', icon: Wallet }
        : { to: '/mural?tab=calendario', label: 'Calendário', shortLabel: 'Eventos', icon: CalendarDays },
      { to: '/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
    ];
  }

  return [
    { to: '/aluno', label: 'Início', shortLabel: 'Início', icon: Home },
    !isPoloBillingExempt
      ? { to: '/minha-mensalidade', label: 'Mensalidade', shortLabel: 'Mensalidade', icon: Wallet }
      : { to: '/mural', label: 'Mural de Avisos', shortLabel: 'Mural', icon: Bell },
    {
      to: '/aluno/checkin',
      label: 'Check-in',
      shortLabel: 'Check-in',
      icon: QrCode,
      featured: true,
    },
    { to: '/aluno/historico', label: 'Histórico', shortLabel: 'Histórico', icon: History },
    { to: '/aluno/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
  ];
}

function getNavItems(role: UserRole, isPoloBillingExempt = false): NavItem[] {
  if (role === 'developer' || role === 'admin') {
    return [
      { to: '/admin', label: 'Painel Central', shortLabel: 'Painel', icon: LayoutDashboard },
      { to: '/professor/qrcode', label: 'Presença & Check-in', shortLabel: 'Presença', icon: QrCode },
      { to: '/admin/alunos', label: 'Alunos & Equipe', shortLabel: 'Pessoas', icon: Users },
      { to: '/admin/financeiro', label: 'Financeiro', icon: CreditCard },
      { to: '/mural', label: 'Mural & Avisos', shortLabel: 'Mural', icon: Bell },
      { to: '/admin/polos', label: 'Polos & Horários', shortLabel: 'Polos', icon: Building2 },
      { to: '/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
    ];
  }

  if (role === 'professor') {
    return [
      { to: '/professor', label: 'Alunos do Polo', shortLabel: 'Alunos', icon: Users },
      { to: '/professor/qrcode', label: 'Presença & Check-in', shortLabel: 'Presença', icon: QrCode },
      { to: '/professor/horarios', label: 'Horários', icon: CalendarClock },
      { to: '/professor/aprovacoes', label: 'Aprovações', icon: UserCheck },
      { to: '/professor/monitores', label: 'Monitores', icon: ShieldCheck },
      ...(!isPoloBillingExempt
        ? [
            { to: '/professor/financeiro', label: 'Financeiro', icon: CreditCard },
            { to: '/minha-mensalidade', label: 'Minha Mensalidade', shortLabel: 'Mensalidade', icon: Wallet },
          ]
        : []),
      { to: '/mural', label: 'Mural & Avisos', shortLabel: 'Mural', icon: Bell },
      { to: '/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
    ];
  }

  if (role === 'monitor') {
    return [
      { to: '/professor', label: 'Alunos do Polo', shortLabel: 'Alunos', icon: Users },
      { to: '/professor/qrcode', label: 'Presença & Check-in', shortLabel: 'Presença', icon: QrCode },
      ...(!isPoloBillingExempt
        ? [{ to: '/minha-mensalidade', label: 'Minha Mensalidade', shortLabel: 'Mensalidade', icon: Wallet }]
        : []),
      { to: '/mural', label: 'Mural & Avisos', shortLabel: 'Mural', icon: Bell },
      { to: '/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
    ];
  }

  return [
    { to: '/aluno', label: 'Início', icon: Award },
    { to: '/aluno/checkin', label: 'Check-in', icon: QrCode },
    ...(!isPoloBillingExempt
      ? [{ to: '/minha-mensalidade', label: 'Mensalidade', icon: Wallet }]
      : []),
    { to: '/aluno/historico', label: 'Histórico', icon: History },
    { to: '/aluno/perfil', label: 'Meu Perfil', shortLabel: 'Perfil', icon: UserCircle },
    { to: '/mural', label: 'Mural de Avisos', shortLabel: 'Mural', icon: Bell },
  ];
}

function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  if (typeof document !== 'undefined' && document.querySelector('[aria-modal="true"]')) {
    return true;
  }

  let el: Element | null =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;

  if (
    el?.closest(
      'input, textarea, select, label, [contenteditable="true"], video, #qr-reader, .recharts-wrapper, [data-no-swipe="true"]',
    )
  ) {
    return true;
  }

  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 4 && typeof window !== 'undefined') {
      const overflowX = window.getComputedStyle(el).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') {
        return true;
      }
    }
    el = el.parentElement;
  }

  return false;
}

interface AppShellProps {
  title: string;
  subtitle?: string;
  polos?: Polo[];
  selectedPoloId?: string;
  onSelectPolo?: (poloId: string) => void;
  actions?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  title,
  subtitle,
  polos,
  selectedPoloId,
  onSelectPolo,
  actions,
  children,
}: AppShellProps) {
  const { userProfile, studentProfile, isPoloBillingExempt, logout } = useAuth();
  const { unreadCount } = useMural();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axisLock: 'horizontal' | 'vertical' | null;
  } | null>(null);
  const currentAvatarUrl = studentProfile?.photoUrl ?? userProfile?.photoUrl ?? null;

  const navItems = useMemo(
    () => (userProfile ? getNavItems(userProfile.role, isPoloBillingExempt) : []),
    [userProfile, isPoloBillingExempt],
  );

  const mobileTabs = useMemo(
    () => (userProfile ? getMobileBottomTabs(userProfile.role, isPoloBillingExempt) : []),
    [userProfile, isPoloBillingExempt],
  );
  const mobileTabPaths = useMemo(
    () => mobileTabs.map((item) => item.to.split('?')[0]),
    [mobileTabs],
  );
  const activeMobileTabIndex = useMemo(
    () => resolveActiveMobileTabIndex(location.pathname, mobileTabPaths),
    [location.pathname, mobileTabPaths],
  );
  const hasCalendarSiblingTab = useMemo(
    () => mobileTabs.some((item) => item.to === '/mural?tab=calendario'),
    [mobileTabs],
  );

  const isMobileTabActive = (item: NavItem): boolean => {
    const [targetPath, targetQuery] = item.to.split('?');
    if (targetQuery) {
      return (
        location.pathname === targetPath &&
        new URLSearchParams(location.search).get('tab') ===
          new URLSearchParams(targetQuery).get('tab')
      );
    }
    if (targetPath === '/mural' && hasCalendarSiblingTab) {
      return (
        location.pathname === '/mural' &&
        new URLSearchParams(location.search).get('tab') !== 'calendario'
      );
    }
    if (
      (targetPath === '/aluno/perfil' && location.pathname === '/perfil') ||
      (targetPath === '/perfil' && location.pathname === '/aluno/perfil')
    ) {
      return true;
    }
    return location.pathname === targetPath;
  };

  useEffect(() => {
    swipeRef.current = null;
    setDragOffsetX(0);
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileDrawerOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [mobileDrawerOpen]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (mobileDrawerOpen) return;
    if (typeof window === 'undefined' || window.innerWidth >= MOBILE_SWIPE_MAX_WIDTH) return;
    if (activeMobileTabIndex < 0 || mobileTabs.length < 2) return;
    if (e.touches.length !== 1) return;

    const touch = e.touches[0];
    if (
      touch.clientX < SWIPE_EDGE_GUARD_PX ||
      touch.clientX > window.innerWidth - SWIPE_EDGE_GUARD_PX
    ) {
      return;
    }
    if (shouldIgnoreSwipeTarget(e.target)) return;

    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axisLock: null,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const state = swipeRef.current;
    if (!state) return;
    if (e.touches.length !== 1) {
      swipeRef.current = null;
      setDragOffsetX(0);
      return;
    }

    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (!state.axisLock) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      state.axisLock = Math.abs(dy) >= Math.abs(dx) ? 'vertical' : 'horizontal';
    }

    if (state.axisLock === 'vertical') return;

    const hasTarget =
      dx < 0 ? activeMobileTabIndex + 1 < mobileTabs.length : activeMobileTabIndex - 1 >= 0;
    const damped = hasTarget
      ? Math.max(-32, Math.min(32, dx * 0.28))
      : Math.max(-10, Math.min(10, dx * 0.08));
    setDragOffsetX(damped);
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const state = swipeRef.current;
    swipeRef.current = null;
    setDragOffsetX(0);
    if (!state || state.axisLock === 'vertical' || typeof window === 'undefined') return;

    const touch = e.changedTouches[0];
    if (!touch) return;

    const result = evaluateHorizontalTabSwipe({
      startX: state.startX,
      startY: state.startY,
      endX: touch.clientX,
      endY: touch.clientY,
      durationMs: Date.now() - state.startTime,
      viewportWidth: window.innerWidth,
      currentIndex: activeMobileTabIndex,
      tabPaths: mobileTabPaths,
    });

    if (result) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      navigate(result.targetPath, { state: { swipeDirection: result.direction } });
    }
  };

  const handleTouchCancel = () => {
    swipeRef.current = null;
    setDragOffsetX(0);
  };

  const swipeDirection = (
    location.state as { swipeDirection?: SwipeDirection } | null | undefined
  )?.swipeDirection;
  const swipeAnimClass =
    swipeDirection === 'next'
      ? 'animate-swipe-next'
      : swipeDirection === 'prev'
        ? 'animate-swipe-prev'
        : '';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  if (!userProfile) return null;

  return (
    <div className="min-h-screen overflow-x-clip bg-[#F8F9FA] text-slate-900">
      {/* Sidebar Desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-800 bg-[#0F172A] text-slate-100 lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
          <img
            src="/icons/logo.png"
            alt={BRAND.shortName}
            className="h-10 w-10 rounded-full bg-white object-contain p-0.5 shadow-sm"
          />
          <div className="min-w-0">
            <p className="text-base font-extrabold tracking-tight text-white">{BRAND.shortName}</p>
            <p className="truncate text-[11px] font-medium text-slate-400">Rede de Jiu-Jitsu</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Menu principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/admin' || item.to === '/professor' || item.to === '/aluno'}
                className={({ isActive }) =>
                  `flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#C81E1E] text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="flex-1">{item.label}</span>
                {item.to === '/mural' && unreadCount > 0 ? (
                  <span className="tabular-nums rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {unreadCount}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4">
          <div className="mb-3 flex items-center gap-3">
            <StudentAvatar name={userProfile.name} photoUrl={currentAvatarUrl} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{userProfile.name}</p>
              <p className="truncate text-xs text-slate-400">{userProfile.email}</p>
            </div>
          </div>
          <div className="mb-3">
            <RoleBadge role={userProfile.role} />
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Sair da conta
          </button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3.5 lg:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700"
            aria-label="Abrir menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-base leading-tight font-extrabold text-slate-900">
              {BRAND.shortName}
            </p>
            <p className="truncate text-xs text-slate-500">{title}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <RoleBadge role={userProfile.role} />
          <img
            src={getHeaderLogoSrc()}
            alt={BRAND.shortName}
            className="h-13 w-13 rounded-full border border-slate-200 bg-white object-contain shadow-2xs"
          />
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu de navegação"
          className="fixed inset-0 z-50 flex overscroll-contain bg-slate-950/60 lg:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="flex h-full max-h-dvh w-72 max-w-[85vw] flex-col overflow-hidden bg-[#0F172A] text-slate-100 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-slate-800 px-4 py-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icons/logo.png"
                  alt={BRAND.shortName}
                  className="h-9 w-9 rounded-full bg-white object-contain p-0.5"
                />
                <span className="text-base font-extrabold text-white">{BRAND.shortName}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-4 [-webkit-overflow-scrolling:touch]">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/admin' || item.to === '/professor' || item.to === '/aluno'}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                        isActive
                          ? 'bg-[#C81E1E] text-white'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="h-4.5 w-4.5" />
                    <span className="flex-1">{item.label}</span>
                    {item.to === '/mural' && unreadCount > 0 ? (
                      <span className="tabular-nums rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                        {unreadCount}
                      </span>
                    ) : null}
                  </NavLink>
                );
              })}
            </nav>
            <div className="shrink-0 border-t border-slate-800 p-4">
              <div className="mb-3 flex items-center gap-3">
                <StudentAvatar name={userProfile.name} photoUrl={currentAvatarUrl} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">{userProfile.name}</p>
                  <p className="truncate text-xs text-slate-400">{userProfile.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white"
              >
                <LogOut className="h-4 w-4" />
                Sair da conta
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <div
        className="pb-28 lg:pl-64 lg:pb-10"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        <div
          className={`mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 ${
            dragOffsetX === 0 ? `transition-transform duration-150 ${swipeAnimClass}` : ''
          }`}
          style={
            dragOffsetX !== 0
              ? { transform: `translate3d(${dragOffsetX}px, 0, 0)` }
              : undefined
          }
        >
          <InstallPwaBanner />
          <PushNotificationBanner />

          {/* Page Header */}
          <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                {title}
              </h1>
              {subtitle ? <p className="mt-1 text-sm text-slate-500">{subtitle}</p> : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {polos && polos.length > 1 && onSelectPolo ? (
                <select
                  value={selectedPoloId ?? ''}
                  onChange={(e) => onSelectPolo(e.target.value)}
                  className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                  aria-label="Selecionar polo"
                >
                  {polos.map((polo) => (
                    <option key={polo.id} value={polo.id}>
                      {polo.name}
                    </option>
                  ))}
                </select>
              ) : null}
              {actions}
            </div>
          </div>

          {children}
        </div>
      </div>

      {/* Bottom Tab Bar on Mobile */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 rounded-t-2xl border-t border-slate-200/80 bg-white shadow-[0_-8px_28px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)] lg:hidden"
        aria-label="Navegação rápida"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 items-end px-1.5 pt-1.5 pb-1.5">
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = isMobileTabActive(item);
            const shortText = item.shortLabel ?? item.label.split(' ')[0];

            if (item.featured) {
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className="group flex flex-col items-center justify-end pb-0.5 focus-visible:outline-none"
                >
                  <span
                    className={`-mt-6 mb-1 flex h-14 w-14 items-center justify-center rounded-full border-4 border-white text-white transition-transform duration-150 ease-out group-active:scale-95 ${
                      active
                        ? 'scale-[1.03] bg-[#9B1C1C] ring-2 ring-[#C81E1E]/30 shadow-[0_8px_20px_-4px_rgba(200,30,30,0.48)]'
                        : 'bg-[#C81E1E] shadow-[0_8px_20px_-4px_rgba(200,30,30,0.48)]'
                    }`}
                  >
                    <Icon className="h-6 w-6 stroke-[2.2]" />
                  </span>
                  <span
                    className={`max-w-[74px] truncate text-[11px] leading-none transition-colors duration-150 ease-out ${
                      active ? 'font-bold text-[#C81E1E]' : 'font-semibold text-slate-700'
                    }`}
                  >
                    {shortText}
                  </span>
                </NavLink>
              );
            }

            return (
              <NavLink
                key={item.to}
                to={item.to}
                className="flex min-h-[52px] flex-col items-center justify-end gap-1 rounded-xl px-1 pb-0.5 transition-colors duration-150 ease-out"
              >
                <span
                  className={`relative flex h-8 w-11 items-center justify-center rounded-xl transition-colors duration-150 ease-out ${
                    active
                      ? 'bg-slate-900/[0.08] text-[#0F172A]'
                      : 'text-slate-400 hover:text-slate-700'
                  }`}
                >
                  <Icon className="h-[21px] w-[21px]" strokeWidth={active ? 2.3 : 1.9} />
                  {item.to === '/mural' && unreadCount > 0 ? (
                    <span className="tabular-nums absolute -top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C81E1E] px-1 text-[9px] font-extrabold text-white">
                      {unreadCount}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`max-w-[72px] truncate text-[11px] leading-none ${
                    active ? 'font-bold text-[#0F172A]' : 'font-medium text-slate-500'
                  }`}
                >
                  {shortText}
                </span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
