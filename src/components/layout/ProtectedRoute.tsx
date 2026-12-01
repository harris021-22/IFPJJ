import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types/models';

export function getHomePathForRole(role: UserRole): string {
  switch (role) {
    case 'developer':
    case 'admin':
      return '/admin';
    case 'professor':
    case 'monitor':
      return '/professor';
    case 'aluno':
    default:
      return '/aluno';
  }
}

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { isConfigured, loading, user, userProfile, studentProfile, logout } = useAuth();
  const location = useLocation();

  if (!isConfigured) {
    return <Navigate to="/setup" replace />;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F9FA] p-6">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-[#C81E1E]" />
        <p className="mt-4 text-sm font-semibold text-slate-600">Carregando seu acesso IFPJJ...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!userProfile) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F9FA] p-6 text-center">
        <p className="text-sm font-semibold text-slate-700">
          Preparando perfil de usuário...
        </p>
      </div>
    );
  }

  if (!userProfile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-[#C81E1E]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-slate-900">Conta Desativada</h1>
          <p className="mt-2 text-sm text-slate-600">
            Seu acesso ao sistema IFPJJ está temporariamente desativado. Procure a coordenação ou o
            professor responsável.
          </p>
          <button
            type="button"
            onClick={() => logout()}
            className="mt-5 min-h-11 w-full rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Sair
          </button>
        </div>
      </div>
    );
  }

  if (allowedRoles && !allowedRoles.includes(userProfile.role)) {
    return <Navigate to={getHomePathForRole(userProfile.role)} replace />;
  }

  // Regras de fluxo do aluno (onboarding e aprovação pendente)
  if (userProfile.role === 'aluno') {
    const onOnboardingRoute = location.pathname === '/onboarding';
    const onPendingRoute = location.pathname === '/aguardando-aprovacao';

    if (!studentProfile) {
      if (!onOnboardingRoute) {
        return <Navigate to="/onboarding" replace />;
      }
      return <Outlet />;
    }

    if (
      studentProfile.status === 'pendente_aprovacao' ||
      studentProfile.approvalStatus === 'pendente' ||
      studentProfile.approvalStatus === 'recusado'
    ) {
      if (!onPendingRoute) {
        return <Navigate to="/aguardando-aprovacao" replace />;
      }
      return <Outlet />;
    }

    if (onOnboardingRoute || onPendingRoute) {
      return <Navigate to="/aluno" replace />;
    }
  }

  return <Outlet />;
}
