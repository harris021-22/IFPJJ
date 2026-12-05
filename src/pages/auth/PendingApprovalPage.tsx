import { Clock, LogOut, RefreshCw, XCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { StudentAvatar } from '../../components/ui/StudentAvatar';

export function PendingApprovalPage() {
  const { studentProfile, logout, refreshStudentProfile } = useAuth();
  const isRejected = studentProfile?.approvalStatus === 'recusado';

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <div
          className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
            isRejected ? 'bg-red-50 text-[#C81E1E]' : 'bg-amber-50 text-amber-700'
          }`}
        >
          {isRejected ? <XCircle className="h-7 w-7" /> : <Clock className="h-7 w-7" />}
        </div>

        <h1 className="mt-4 text-xl font-extrabold text-slate-900">
          {isRejected ? 'Pré-cadastro não aprovado' : 'Aguardando Aprovação'}
        </h1>

        <p className="mt-2 text-sm text-slate-600">
          {isRejected
            ? 'O professor responsável marcou seu pré-cadastro como recusado. Procure a equipe do polo para mais informações.'
            : 'Seu pré-cadastro foi enviado para o professor do seu polo. Assim que ele aprovar em um toque, seu acesso ao check-in será liberado.'}
        </p>

        {studentProfile ? (
          <div className="mt-5 flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-xs text-slate-700">
            <StudentAvatar
              name={studentProfile.fullName}
              photoUrl={studentProfile.photoUrl}
              size="lg"
            />
            <p className="font-bold text-slate-900">{studentProfile.fullName}</p>
            <BeltBadge belt={studentProfile.currentBelt} stripes={studentProfile.stripes} compact />
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => refreshStudentProfile()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" />
            Verificar Status Agora
          </button>
          <button
            type="button"
            onClick={() => logout()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
}
