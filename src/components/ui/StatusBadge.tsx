import type { PaymentStatus, StudentStatus, UserRole } from '../../types/models';
import { ROLE_LABELS } from '../../config/brand';
import type { StudentDotTone } from '../../lib/attendance';

export function StudentStatusBadge({ status }: { status: StudentStatus }) {
  const styles: Record<StudentStatus, { label: string; className: string }> = {
    ativo: {
      label: 'Ativo',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    inativo: {
      label: 'Inativo',
      className: 'bg-slate-100 text-slate-600 border-slate-300',
    },
    pendente_aprovacao: {
      label: 'Aguardando Aprovação',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    },
  };

  const cfg = styles[status] ?? styles.ativo;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const styles: Record<PaymentStatus, { label: string; className: string }> = {
    pago: {
      label: 'Pago',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    pendente: {
      label: 'Pendente',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    },
    atrasado: {
      label: 'Atrasado',
      className: 'bg-red-50 text-red-700 border-red-200',
    },
    bolsista: {
      label: 'Bolsista',
      className: 'bg-blue-50 text-blue-700 border-blue-200',
    },
    isento: {
      label: 'Isento',
      className: 'bg-slate-100 text-slate-700 border-slate-200',
    },
    dispensado_inativo: {
      label: 'Dispensado',
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    },
    estornado: {
      label: 'Estornado',
      className: 'bg-purple-50 text-purple-700 border-purple-200',
    },
    cancelado: {
      label: 'Cancelado',
      className: 'bg-slate-100 text-slate-500 border-slate-200',
    },
  };

  const cfg = styles[status] ?? styles.pendente;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  const styles: Record<UserRole, string> = {
    developer: 'bg-slate-900 text-white border-slate-900',
    admin: 'bg-red-50 text-[#C81E1E] border-red-200',
    professor: 'bg-slate-800 text-white border-slate-800',
    monitor: 'bg-blue-50 text-blue-700 border-blue-200',
    aluno: 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${styles[role]}`}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function StudentStatusDot({
  label,
  dotClassName,
}: {
  tone?: StudentDotTone;
  label: string;
  dotClassName: string;
}) {
  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${dotClassName}`}
    />
  );
}
