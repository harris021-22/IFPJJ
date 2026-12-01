import { useEffect, useState } from 'react';
import { Award, Calendar, CreditCard, Phone, RotateCcw, Ruler, Scale, ShieldAlert, Trash2, UserCheck } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatDurationSince, formatMonthBR } from '../../lib/dates';
import { listStudentAttendances } from '../../services/attendance';
import { listStudentPayments } from '../../services/payments';
import { listBeltHistory } from '../../services/students';
import type { Attendance, BeltHistoryEntry, Payment, Polo, Student, UserRole } from '../../types/models';
import { BeltBadge, BeltVisualBar } from '../ui/BeltBadge';
import { Modal } from '../ui/Modal';
import { PaymentStatusBadge, RoleBadge, StudentStatusBadge } from '../ui/StatusBadge';
import { StudentAvatar } from '../ui/StudentAvatar';

interface StudentDetailModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  poloName: string;
  polos?: Polo[];
  memberRole?: UserRole | null;
  canManage: boolean;
  canManageFinance: boolean;
  onEdit?: (student: Student) => void;
  onPromote?: (student: Student) => void;
  onQuickPay?: (student: Student) => void;
  onRestoreHistory?: (student: Student) => Promise<void> | void;
  restoringHistory?: boolean;
  onDelete?: (student: Student) => void;
}

export function StudentDetailModal({
  open,
  onClose,
  student,
  poloName,
  memberRole,
  canManage,
  canManageFinance,
  onEdit,
  onPromote,
  onQuickPay,
  onRestoreHistory,
  restoringHistory = false,
  onDelete,
}: StudentDetailModalProps) {
  const { userProfile } = useAuth();
  const [beltHistory, setBeltHistory] = useState<BeltHistoryEntry[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !student) return;
    let active = true;
    setLoading(true);

    const scopedPoloId =
      userProfile?.role === 'professor' || userProfile?.role === 'monitor'
        ? student.poloId
        : undefined;

    Promise.all([
      listBeltHistory(student.id).catch(() => []),
      listStudentAttendances(student.id, 20, { poloId: scopedPoloId }).catch(() => []),
      canManageFinance
        ? listStudentPayments(student.id, { poloId: scopedPoloId }).catch(() => [])
        : Promise.resolve([]),
    ]).then(([belts, atts, pays]) => {
      if (!active) return;
      setBeltHistory(belts);
      setAttendances(atts);
      setPayments(pays);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [open, student, canManageFinance, userProfile?.role]);

  if (!student) return null;

  const resolvedRole = memberRole ?? student.memberRole ?? null;
  const isStaff =
    resolvedRole === 'developer' ||
    resolvedRole === 'admin' ||
    resolvedRole === 'professor' ||
    resolvedRole === 'monitor';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={student.fullName}
      subtitle={`${poloName || 'Sem polo vinculado'}${student.enrolledAt ? ` • Cadastro em ${formatDateBR(student.enrolledAt)}` : ''}`}
      size="xl"
    >
      <div className="space-y-5">
        {/* Status & Badges */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <StudentAvatar name={student.fullName} photoUrl={student.photoUrl} size="lg" />
            <div className="flex flex-wrap items-center gap-2">
              {isStaff && resolvedRole ? <RoleBadge role={resolvedRole} /> : null}
              <StudentStatusBadge status={student.status} />
              <PaymentStatusBadge status={student.paymentStatus} />
              <BeltBadge belt={student.currentBelt} stripes={student.stripes} />
            </div>
          </div>

          {canManage || onPromote ? (
            <div className="flex flex-wrap gap-2">
              {canManage && onEdit ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(student);
                  }}
                  className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Editar Ficha
                </button>
              ) : null}
              {onPromote ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPromote(student);
                  }}
                  className="min-h-9 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Graduar
                </button>
              ) : null}
              {canManage && onRestoreHistory ? (
                <button
                  type="button"
                  disabled={restoringHistory}
                  onClick={() => onRestoreHistory(student)}
                  title="Busca graduações, presenças e dados remanescentes no Firestore"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                >
                  <RotateCcw className={`h-3.5 w-3.5 ${restoringHistory ? 'animate-spin' : ''}`} />
                  {restoringHistory ? 'Restaurando...' : 'Restaurar Histórico'}
                </button>
              ) : null}
              {canManage && canManageFinance && onQuickPay ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onQuickPay(student);
                  }}
                  className="min-h-9 rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#9B1C1C]"
                >
                  Lançar Pagamento
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Visual da Faixa + Métricas de Tatame */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <BeltVisualBar belt={student.currentBelt} stripes={student.stripes} />
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Última Graduação</p>
              <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                {formatDateBR(student.currentBeltDate)}
              </p>
              <p className="text-xs text-slate-500">
                {formatDurationSince(student.currentBeltDate)}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Aulas na Faixa</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
                {student.classesSinceLastBelt}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Total de Aulas</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
                {student.totalClasses}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Último Check-in</p>
              <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                {student.lastCheckInDate ? formatDateBR(student.lastCheckInDate) : 'Nenhum'}
              </p>
            </div>
          </div>
        </div>

        {/* Dados de Contato */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
          <div className="flex items-center gap-2 text-slate-700">
            <Phone className="h-4 w-4 text-slate-400" />
            <span>{student.phone || 'Telefone não informado'}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <UserCheck className="h-4 w-4 text-slate-400" />
            <span className="truncate">{student.email}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <Calendar className="h-4 w-4 text-slate-400" />
            <span>
              Nasc.: {student.birthDate ? formatDateBR(student.birthDate) : 'Não informada'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <ShieldAlert className="h-4 w-4 text-slate-400" />
            <span>Emergência: {student.emergencyContact || 'Não informado'}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <Scale className="h-4 w-4 text-slate-400" />
            <span>
              Peso:{' '}
              {student.weightKg !== null && student.weightKg !== undefined
                ? `${student.weightKg} kg`
                : 'Não informado'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-slate-700">
            <Ruler className="h-4 w-4 text-slate-400" />
            <span>
              Altura:{' '}
              {student.heightCm !== null && student.heightCm !== undefined
                ? `${student.heightCm} cm`
                : 'Não informada'}
            </span>
          </div>
        </div>

        {loading ? (
          <p className="py-4 text-center text-sm text-slate-500">Carregando histórico...</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Histórico de Graduações */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center gap-2">
                <Award className="h-4 w-4 text-[#C81E1E]" />
                <h3 className="text-sm font-bold text-slate-900">Histórico de Graduações</h3>
              </div>
              {beltHistory.length === 0 ? (
                <p className="text-xs text-slate-500">Sem registros de graduação.</p>
              ) : (
                <ul className="space-y-2.5">
                  {beltHistory.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                    >
                      <BeltBadge belt={item.belt} stripes={item.stripes} compact />
                      <div className="text-right">
                        <p className="tabular-nums text-xs font-semibold text-slate-700">
                          {formatDateBR(item.date)}
                        </p>
                        {item.awardedByName ? (
                          <p className="text-[11px] text-slate-500">{item.awardedByName}</p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Presenças recentes */}
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center gap-2">
                <Calendar className="h-4 w-4 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">Últimas Presenças</h3>
              </div>
              {attendances.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum check-in registrado ainda.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {attendances.slice(0, 14).map((att) => (
                    <span
                      key={att.id}
                      className="tabular-nums rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
                    >
                      {formatDateBR(att.date)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Pagamentos recentes (somente Professor/Admin/Dev) */}
        {canManageFinance ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-slate-700" />
              <h3 className="text-sm font-bold text-slate-900">Histórico de Mensalidades</h3>
            </div>
            {payments.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma cobrança lançada ainda.</p>
            ) : (
              <div className="space-y-2">
                {payments.slice(0, 6).map((pay) => (
                  <div
                    key={pay.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-slate-800">
                      {formatMonthBR(pay.referenceMonth)}
                    </span>
                    <span className="tabular-nums font-bold text-slate-900">
                      {formatBRL(pay.amount)}
                    </span>
                    <div className="flex items-center gap-2">
                      {pay.method ? (
                        <span className="text-slate-500">{PAYMENT_METHOD_LABELS[pay.method]}</span>
                      ) : null}
                      <PaymentStatusBadge status={pay.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {canManage && onDelete ? (
          <div className="flex justify-end border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onDelete(student);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" />
              Excluir Aluno
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
