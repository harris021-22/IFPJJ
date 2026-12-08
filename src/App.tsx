import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import type { UserRole } from './types/models';
import { MuralProvider } from './contexts/MuralContext';
import { PushNotificationsProvider } from './contexts/PushNotificationsContext';
import { PwaInstallProvider } from './contexts/PwaInstallContext';
import { InstallPwaModal } from './components/layout/InstallPwaModal';
import { LatestNoticeModal } from './components/layout/LatestNoticeModal';
import { RequiredProfilePhotoModal } from './components/layout/RequiredProfilePhotoModal';
import { getHomePathForRole, ProtectedRoute } from './components/layout/ProtectedRoute';
import { ToastProvider } from './components/ui/Toast';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminFinancePage } from './pages/admin/AdminFinancePage';
import { AdminPolosPage } from './pages/admin/AdminPolosPage';
import { AdminStudentsPage } from './pages/admin/AdminStudentsPage';
import { MySubscriptionPage } from './pages/billing/MySubscriptionPage';
import { FirebaseSetupPage } from './pages/auth/FirebaseSetupPage';
import { LoginPage } from './pages/auth/LoginPage';
import { OnboardingPage } from './pages/auth/OnboardingPage';
import { PendingApprovalPage } from './pages/auth/PendingApprovalPage';
import { ProfessorApprovalsPage } from './pages/professor/ProfessorApprovalsPage';
import { ProfessorDashboardPage } from './pages/professor/ProfessorDashboardPage';
import { ProfessorFinancePage } from './pages/professor/ProfessorFinancePage';
import { ProfessorMonitorsPage } from './pages/professor/ProfessorMonitorsPage';
import { ProfessorQrCodePage } from './pages/professor/ProfessorQrCodePage';
import { ProfessorSchedulesPage } from './pages/professor/ProfessorSchedulesPage';
import { StudentCheckInPage } from './pages/student/StudentCheckInPage';
import { StudentHistoryPage } from './pages/student/StudentHistoryPage';
import { StudentHomePage } from './pages/student/StudentHomePage';
import { StudentProfilePage } from './pages/student/StudentProfilePage';
import { MuralPage } from './pages/common/MuralPage';

function RoleRedirectOrElement({
  redirectRoles,
  to,
  element,
}: {
  redirectRoles: UserRole[];
  to: string;
  element: ReactNode;
}) {
  const { userProfile } = useAuth();
  if (userProfile && redirectRoles.includes(userProfile.role)) {
    return <Navigate to={to} replace />;
  }
  return <>{element}</>;
}

function RootRedirect() {
  const { isConfigured, loading, user, userProfile } = useAuth();
  if (!isConfigured) return <Navigate to="/setup" replace />;
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-[#C81E1E]" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!userProfile) return <Navigate to="/login" replace />;
  return <Navigate to={getHomePathForRole(userProfile.role)} replace />;
}

function SwNavigationBridge() {
  const navigate = useNavigate();

  useEffect(() => {
    const normalizeTarget = (rawUrl?: string): string => {
      const clean = (rawUrl || '').trim();
      if (!clean || clean === '/' || clean === '/aluno' || clean === '/aluno/checkin') {
        return '/mural?expand=latest';
      }
      return clean;
    };

    const handleCustomNavigate = (event: Event) => {
      const custom = event as CustomEvent<{ to?: string }>;
      navigate(normalizeTarget(custom.detail?.to));
    };

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type?: string;
            payload?: { url?: string };
          }
        | undefined;
      if (data?.type === 'IFPJJ_NOTIFICATION_CLICK') {
        navigate(normalizeTarget(data.payload?.url));
      }
    };

    window.addEventListener('ifpjj:navigate', handleCustomNavigate);
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      window.removeEventListener('ifpjj:navigate', handleCustomNavigate);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [navigate]);

  return null;
}

export function App() {
  return (
    <ToastProvider>
      <PwaInstallProvider>
        <AuthProvider>
          <PushNotificationsProvider>
            <MuralProvider>
              <BrowserRouter>
                <SwNavigationBridge />
                <InstallPwaModal />
                <LatestNoticeModal />
                <RequiredProfilePhotoModal />
                <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/setup" element={<FirebaseSetupPage />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Perfil próprio e Mural de Avisos (todos os cargos ativos) */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={['developer', 'admin', 'professor', 'monitor', 'aluno']}
                />
              }
            >
              <Route path="/perfil" element={<StudentProfilePage />} />
              <Route path="/mural" element={<MuralPage />} />
            </Route>

            {/* Mensalidade individual (para desenvolvedor redireciona para a aba no Financeiro) */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={['developer', 'professor', 'monitor', 'aluno']}
                />
              }
            >
              <Route
                path="/minha-mensalidade"
                element={
                  <RoleRedirectOrElement
                    redirectRoles={['developer']}
                    to="/admin/financeiro?tab=minha-mensalidade"
                    element={<MySubscriptionPage />}
                  />
                }
              />
            </Route>

            {/* Fluxo de pré-cadastro e aprovação de alunos */}
            <Route element={<ProtectedRoute allowedRoles={['aluno']} />}>
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/aguardando-aprovacao" element={<PendingApprovalPage />} />
              <Route path="/aluno" element={<StudentHomePage />} />
              <Route path="/aluno/checkin" element={<StudentCheckInPage />} />
              <Route path="/aluno/historico" element={<StudentHistoryPage />} />
              <Route path="/aluno/perfil" element={<StudentProfilePage />} />
            </Route>

            {/* Painel Administrador & Desenvolvedor */}
            <Route element={<ProtectedRoute allowedRoles={['admin', 'developer']} />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/polos" element={<AdminPolosPage />} />
              <Route
                path="/admin/professores"
                element={<Navigate to="/admin/alunos?tab=equipe" replace />}
              />
              <Route path="/admin/alunos" element={<AdminStudentsPage />} />
              <Route
                path="/admin/analise"
                element={<Navigate to="/admin?tab=analise" replace />}
              />
              <Route path="/admin/financeiro" element={<AdminFinancePage />} />
              <Route
                path="/admin/mensagens"
                element={<Navigate to="/mural?tab=enviar" replace />}
              />
            </Route>

            {/* Painel Professor & Monitor (telas comuns) */}
            <Route
              element={<ProtectedRoute allowedRoles={['professor', 'monitor', 'admin', 'developer']} />}
            >
              <Route path="/professor" element={<ProfessorDashboardPage />} />
              <Route path="/professor/qrcode" element={<ProfessorQrCodePage />} />
              <Route
                path="/equipe/checkin"
                element={<Navigate to="/professor/qrcode?tab=meu-checkin" replace />}
              />
            </Route>

            {/* Telas restritas a Professor (para Admin/Dev redirecionam para os hubs correspondentes) */}
            <Route element={<ProtectedRoute allowedRoles={['professor', 'admin', 'developer']} />}>
              <Route path="/mensagens" element={<Navigate to="/mural?tab=enviar" replace />} />
              <Route
                path="/professor/horarios"
                element={
                  <RoleRedirectOrElement
                    redirectRoles={['admin', 'developer']}
                    to="/admin/polos?tab=horarios"
                    element={<ProfessorSchedulesPage />}
                  />
                }
              />
              <Route
                path="/professor/aprovacoes"
                element={
                  <RoleRedirectOrElement
                    redirectRoles={['admin', 'developer']}
                    to="/admin/alunos?tab=aprovacoes"
                    element={<ProfessorApprovalsPage />}
                  />
                }
              />
              <Route path="/professor/monitores" element={<ProfessorMonitorsPage />} />
              <Route path="/professor/financeiro" element={<ProfessorFinancePage />} />
            </Route>

              <Route path="*" element={<RootRedirect />} />
            </Routes>
              </BrowserRouter>
            </MuralProvider>
          </PushNotificationsProvider>
        </AuthProvider>
      </PwaInstallProvider>
    </ToastProvider>
  );
}

export default App;
