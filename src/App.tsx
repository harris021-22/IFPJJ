import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { PushNotificationsProvider } from './contexts/PushNotificationsContext';
import { PwaInstallProvider } from './contexts/PwaInstallContext';
import { InstallPwaModal } from './components/layout/InstallPwaModal';
import { getHomePathForRole, ProtectedRoute } from './components/layout/ProtectedRoute';
import { ToastProvider } from './components/ui/Toast';
import { AdminAnalyticsPage } from './pages/admin/AdminAnalyticsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminFinancePage } from './pages/admin/AdminFinancePage';
import { AdminPolosPage } from './pages/admin/AdminPolosPage';
import { AdminProfessorsPage } from './pages/admin/AdminProfessorsPage';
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
import { StaffCheckInPage } from './pages/professor/StaffCheckInPage';
import { StudentCheckInPage } from './pages/student/StudentCheckInPage';
import { StudentHistoryPage } from './pages/student/StudentHistoryPage';
import { StudentHomePage } from './pages/student/StudentHomePage';
import { StudentProfilePage } from './pages/student/StudentProfilePage';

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

export function App() {
  return (
    <ToastProvider>
      <PwaInstallProvider>
        <AuthProvider>
          <PushNotificationsProvider>
            <BrowserRouter>
              <InstallPwaModal />
              <Routes>
            <Route path="/" element={<RootRedirect />} />
            <Route path="/setup" element={<FirebaseSetupPage />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Perfil próprio (todos os cargos: desenvolvedor, admin, professor, monitor e aluno) */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={['developer', 'admin', 'professor', 'monitor', 'aluno']}
                />
              }
            >
              <Route path="/perfil" element={<StudentProfilePage />} />
            </Route>

            {/* Mensalidade individual (todos os cargos pagantes: desenvolvedor, professor, monitor e aluno) */}
            <Route
              element={
                <ProtectedRoute
                  allowedRoles={['developer', 'professor', 'monitor', 'aluno']}
                />
              }
            >
              <Route path="/minha-mensalidade" element={<MySubscriptionPage />} />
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
              <Route path="/admin/professores" element={<AdminProfessorsPage />} />
              <Route path="/admin/alunos" element={<AdminStudentsPage />} />
              <Route path="/admin/analise" element={<AdminAnalyticsPage />} />
              <Route path="/admin/financeiro" element={<AdminFinancePage />} />
            </Route>

            {/* Painel Professor & Monitor (telas comuns) */}
            <Route
              element={<ProtectedRoute allowedRoles={['professor', 'monitor', 'admin', 'developer']} />}
            >
              <Route path="/professor" element={<ProfessorDashboardPage />} />
              <Route path="/professor/qrcode" element={<ProfessorQrCodePage />} />
              <Route path="/equipe/checkin" element={<StaffCheckInPage />} />
            </Route>

            {/* Telas restritas a Professor (Monitor não acessa) */}
            <Route element={<ProtectedRoute allowedRoles={['professor', 'admin', 'developer']} />}>
              <Route path="/professor/horarios" element={<ProfessorSchedulesPage />} />
              <Route path="/professor/aprovacoes" element={<ProfessorApprovalsPage />} />
              <Route path="/professor/monitores" element={<ProfessorMonitorsPage />} />
              <Route path="/professor/financeiro" element={<ProfessorFinancePage />} />
            </Route>

              <Route path="*" element={<RootRedirect />} />
            </Routes>
            </BrowserRouter>
          </PushNotificationsProvider>
        </AuthProvider>
      </PwaInstallProvider>
    </ToastProvider>
  );
}

export default App;
