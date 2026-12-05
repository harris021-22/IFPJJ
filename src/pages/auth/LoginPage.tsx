import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Navigate } from 'react-router-dom';
import { KeyRound, LogIn, UserPlus } from 'lucide-react';
import { BRAND } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import {
  loginSchema,
  resetPasswordSchema,
  signUpSchema,
  type LoginFormValues,
  type ResetPasswordFormValues,
  type SignUpFormValues,
} from '../../schemas/auth';
import { getHomePathForRole } from '../../components/layout/ProtectedRoute';
import { useToast } from '../../components/ui/Toast';

type AuthMode = 'login' | 'signup' | 'reset';

export function LoginPage() {
  const {
    isConfigured,
    user,
    userProfile,
    loading,
    signInWithEmail,
    signUpStudentWithEmail,
    signInWithGoogle,
    sendPasswordReset,
  } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthMode>('login');
  const [submittingGoogle, setSubmittingGoogle] = useState(false);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const signUpForm = useForm<SignUpFormValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
  });

  const resetForm = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { email: '' },
  });

  if (!isConfigured) {
    return <Navigate to="/setup" replace />;
  }

  if (!loading && user && userProfile) {
    return <Navigate to={getHomePathForRole(userProfile.role)} replace />;
  }

  const handleLogin = async (values: LoginFormValues) => {
    try {
      await signInWithEmail(values.email, values.password);
    } catch (err: unknown) {
      const msg = (err as { code?: string })?.code;
      if (msg === 'auth/invalid-credential' || msg === 'auth/wrong-password') {
        showToast('E-mail ou senha incorretos.', 'error');
      } else if (msg === 'auth/user-not-found' || msg === 'auth/user-disabled') {
        showToast(
          'Conta não encontrada ou excluída. Use "Sou Aluno Novo" para criar um novo cadastro.',
          'error',
        );
      } else {
        showToast('Não foi possível entrar. Verifique seus dados.', 'error');
      }
    }
  };

  const handleSignUp = async (values: SignUpFormValues) => {
    try {
      await signUpStudentWithEmail(values.name, values.email, values.password);
      showToast('Conta criada! Complete sua ficha de matrícula.', 'success');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/email-already-in-use') {
        showToast(
          'Este e-mail já está cadastrado. Entre com sua senha anterior ou use "Esqueci a senha".',
          'error',
        );
      } else {
        showToast('Erro ao criar conta. Tente novamente.', 'error');
      }
    }
  };

  const handleReset = async (values: ResetPasswordFormValues) => {
    try {
      await sendPasswordReset(values.email);
      showToast('Enviamos um link de redefinição para o seu e-mail.', 'success');
      setMode('login');
    } catch {
      showToast('Não foi possível enviar o e-mail de redefinição.', 'error');
    }
  };

  const handleGoogle = async () => {
    setSubmittingGoogle(true);
    try {
      await signInWithGoogle();
    } catch {
      showToast('Falha ao entrar com o Google.', 'error');
    } finally {
      setSubmittingGoogle(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F9FA] px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <img
            src="/icons/logo.png"
            alt={BRAND.shortName}
            className="h-14 w-14 rounded-full bg-white object-contain shadow-xs"
          />
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              {BRAND.shortName}
            </h1>
            <p className="text-xs font-medium text-slate-500">{BRAND.tagline}</p>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`min-h-10 rounded-lg text-xs font-bold transition-colors ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => setMode('signup')}
            className={`min-h-10 rounded-lg text-xs font-bold transition-colors ${
              mode === 'signup' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
            }`}
          >
            Sou Aluno Novo
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={loginForm.handleSubmit(handleLogin)} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">E-mail</label>
              <input
                type="email"
                autoComplete="email"
                {...loginForm.register('email')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                placeholder="seu@email.com"
              />
              {loginForm.formState.errors.email ? (
                <p className="mt-1 text-xs text-red-600">
                  {loginForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">Senha</label>
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className="text-xs font-semibold text-[#C81E1E] hover:underline"
                >
                  Esqueci a senha
                </button>
              </div>
              <input
                type="password"
                autoComplete="current-password"
                {...loginForm.register('password')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                placeholder="••••••"
              />
              {loginForm.formState.errors.password ? (
                <p className="mt-1 text-xs text-red-600">
                  {loginForm.formState.errors.password.message}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={loginForm.formState.isSubmitting}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              {loginForm.formState.isSubmitting ? 'Entrando...' : 'Entrar no Sistema'}
            </button>
          </form>
        ) : null}

        {mode === 'signup' ? (
          <form onSubmit={signUpForm.handleSubmit(handleSignUp)} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nome Completo
              </label>
              <input
                type="text"
                {...signUpForm.register('name')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                placeholder="Seu nome completo"
              />
              {signUpForm.formState.errors.name ? (
                <p className="mt-1 text-xs text-red-600">
                  {signUpForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">E-mail</label>
              <input
                type="email"
                {...signUpForm.register('email')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                placeholder="seu@email.com"
              />
              {signUpForm.formState.errors.email ? (
                <p className="mt-1 text-xs text-red-600">
                  {signUpForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Senha</label>
                <input
                  type="password"
                  {...signUpForm.register('password')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                  placeholder="Mín. 6 dígitos"
                />
                {signUpForm.formState.errors.password ? (
                  <p className="mt-1 text-xs text-red-600">
                    {signUpForm.formState.errors.password.message}
                  </p>
                ) : null}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Confirmar Senha
                </label>
                <input
                  type="password"
                  {...signUpForm.register('confirmPassword')}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                  placeholder="Repita a senha"
                />
                {signUpForm.formState.errors.confirmPassword ? (
                  <p className="mt-1 text-xs text-red-600">
                    {signUpForm.formState.errors.confirmPassword.message}
                  </p>
                ) : null}
              </div>
            </div>

            <button
              type="submit"
              disabled={signUpForm.formState.isSubmitting}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" />
              {signUpForm.formState.isSubmitting ? 'Criando conta...' : 'Criar Conta de Aluno'}
            </button>
          </form>
        ) : null}

        {mode === 'reset' ? (
          <form onSubmit={resetForm.handleSubmit(handleReset)} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                E-mail cadastrado
              </label>
              <input
                type="email"
                {...resetForm.register('email')}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
                placeholder="seu@email.com"
              />
              {resetForm.formState.errors.email ? (
                <p className="mt-1 text-xs text-red-600">
                  {resetForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={resetForm.formState.isSubmitting}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              Enviar Link de Redefinição
            </button>

            <button
              type="button"
              onClick={() => setMode('login')}
              className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              Voltar para o login
            </button>
          </form>
        ) : null}

        {mode !== 'reset' ? (
          <>
            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs font-semibold text-slate-400 uppercase">ou</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={submittingGoogle}
              className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              {submittingGoogle ? 'Conectando...' : 'Continuar com Google'}
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
