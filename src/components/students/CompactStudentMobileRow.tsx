import { MoreVertical } from 'lucide-react';
import { getStudentFinancialDotInfo } from '../../lib/attendance';
import { calculateBjjCategory } from '../../lib/bjjCategory';
import type { BillingSettings, Student } from '../../types/models';
import { RoleBadge, StudentStatusDot } from '../ui/StatusBadge';
import { StudentAvatar } from '../ui/StudentAvatar';

interface CompactStudentMobileRowProps {
  student: Student;
  billingSettings?: BillingSettings | null;
  isPresentToday?: boolean;
  showRoleBadge?: boolean;
  hidePaymentStatus?: boolean;
  canLaunchAttendance: boolean;
  onLaunchAttendance?: () => void;
  onOpenDetail: () => void;
  primaryCustomAction?: {
    label: string;
    onClick: () => void;
    className?: string;
  } | null;
}

export function CompactStudentMobileRow({
  student,
  billingSettings,
  isPresentToday = false,
  showRoleBadge = false,
  hidePaymentStatus = false,
  canLaunchAttendance,
  onLaunchAttendance,
  onOpenDetail,
  primaryCustomAction = null,
}: CompactStudentMobileRowProps) {
  const dotInfo = getStudentFinancialDotInfo({
    student,
    billingSettings,
  });
  const categoryInfo = calculateBjjCategory({
    birthDate: student.birthDate,
    weightKg: student.weightKg,
    belt: student.currentBelt,
    gender: student.gender,
  });

  return (
    <li className="flex items-center justify-between gap-2.5 px-3.5 py-2.5">
      <button
        type="button"
        onClick={onOpenDetail}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <StudentAvatar name={student.fullName} photoUrl={student.photoUrl} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-bold text-slate-900">
              {student.fullName}
            </span>
            {showRoleBadge && student.memberRole && student.memberRole !== 'aluno' ? (
              <RoleBadge role={student.memberRole} />
            ) : null}
            {!hidePaymentStatus ? <StudentStatusDot {...dotInfo} /> : null}
          </div>
          {categoryInfo.status === 'complete' && categoryInfo.compactLabel ? (
            <p className="truncate text-[11px] font-medium text-slate-500">
              {categoryInfo.compactLabel}
            </p>
          ) : null}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        {primaryCustomAction ? (
          <button
            type="button"
            onClick={primaryCustomAction.onClick}
            className={
              primaryCustomAction.className ??
              'min-h-9 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700'
            }
          >
            {primaryCustomAction.label}
          </button>
        ) : canLaunchAttendance && onLaunchAttendance ? (
          <button
            type="button"
            onClick={onLaunchAttendance}
            className={`min-h-9 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
              isPresentToday
                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            {isPresentToday ? 'Presente' : '+ Presença'}
          </button>
        ) : null}

        <button
          type="button"
          onClick={onOpenDetail}
          aria-label={`Abrir ficha de ${student.fullName}`}
          title="Ver ficha"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

export function CompactStudentDotLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[11px] font-medium text-slate-600 md:hidden">
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
        Pago
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-500" />
        Bolsista
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-400" />
        Pendente
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-600" />
        Em atraso
      </span>
    </div>
  );
}
