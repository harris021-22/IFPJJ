import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Calendar,
  CreditCard,
  Phone,
  Plus,
  RotateCcw,
  Ruler,
  Scale,
  ShieldAlert,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import {
  canStaffUndoAttendanceRecord,
  formatAttendanceProvenance,
  getAttendanceMethodBadge,
} from '../../lib/attendance';
import { formatBRL } from '../../lib/currency';
import {
  formatDateBR,
  formatDurationSince,
  formatMonthBR,
  isAdultFromBirthDate,
} from '../../lib/dates';
import { listStudentAttendances, undoAttendance } from '../../services/attendance';
import { listStudentPayments } from '../../services/payments';
import { listBeltHistory } from '../../services/students';
import type { Attendance, BeltHistoryEntry, Payment, Polo, Student, UserRole } from '../../types/models';
import { BeltBadge, BeltVisualBar } from '../ui/BeltBadge';
import { Modal } from '../ui/Modal';
import { PaymentStatusBadge, RoleBadge, StudentStatusBadge } from '../ui/StatusBadge';
import { StudentAvatar } from '../ui/StudentAvatar';
import { CompetitionCategoryCard } from './CompetitionCategoryCard';
import { useToast } from '../ui/Toast';
import { ManualAttendanceModal, type ManualAttendanceChangedPayload } from './ManualAttendanceModal';

interface StudentDetailModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  poloName: string;
  polos?: Polo[];
  defaultPoloId?: string;
  isPoloExempt?: boolean;
  memberRole?: UserRole | null;
  canManage: boolean;
  canManageFinance: boolean;
  canManageAttendance?: boolean;
  onEdit?: (student: Student) => void;
  onPromote?: (student: Student) => void;
  onQuickPay?: (student: Student) => void;
  onChangeRole?: () => void;
  onRestoreHistory?: (student: Student) => Promise<void> | void;
  restoringHistory?: boolean;
  onAttendanceChanged?: (updated?: Partial<Student> & { id: string }) => void;
  onDelete?: (student: Student) => void;
}

export function StudentDetailModal({
  open,
  onClose,
  student,
  poloName,
  polos = [],
  defaultPoloId,
  isPoloExempt,
  memberRole,
  canManage,
  canManageFinance,
  canManageAttendance = false,
  onEdit,
  onPromote,
  onQuickPay,
  onChangeRole,
  onRestoreHistory,
  restoringHistory = false,
  onAttendanceChanged,
  onDelete,
}: StudentDetailModalProps) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const [beltHistory, setBeltHistory] = useState<BeltHistoryEntry[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);
  const [manualAttendanceOpen, setManualAttendanceOpen] = useState(false);
  const [undoingAttendanceId, setUndoingAttendanceId] = useState<string | null>(null);
  const [displayTotalClasses, setDisplayTotalClasses] = useState(0);
  const [displayClassesSinceBelt, setDisplayClassesSinceBelt] = useState(0);
  const [displayLastCheckInDate, setDisplayLastCheckInDate] = useState<string | null>(null);

  const scopedPoloId =
    student && (userProfile?.role === 'professor' || userProfile?.role === 'monitor')
      ? defaultPoloId || student.poloId || undefined
      : undefined;

  const reloadAttendances = useCallback(async () => {
    if (!student) return;
    const atts = await listStudentAttendances(student.id, 30, { poloId: scopedPoloId }).catch(
      () => [],
    );
    setAttendances(atts);
  }, [student, scopedPoloId]);

  useEffect(() => {
    if (!open || !student) return;
    setDisplayTotalClasses(student.totalClasses);
    setDisplayClassesSinceBelt(student.classesSinceLastBelt);
    setDisplayLastCheckInDate(student.lastCheckInDate ?? null);
  }, [
    open,
    student,
    student?.id,
    student?.totalClasses,
    student?.classesSinceLastBelt,
    student?.lastCheckInDate,
  ]);

  const resolvedPoloExempt = Boolean(
    isPoloExempt ??
      (student?.poloId ? polos.find((p) => p.id === student.poloId)?.isBillingExempt : false),
  );
  const showFinanceUi = canManageFinance && !resolvedPoloExempt;

  useEffect(() => {
    if (!open || !student) return;
    let active = true;
    setLoading(true);

    Promise.all([
      listBeltHistory(student.id).catch(() => []),
      listStudentAttendances(student.id, 30, { poloId: scopedPoloId }).catch(() => []),
      showFinanceUi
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
  }, [open, student, showFinanceUi, scopedPoloId]);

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
              {!resolvedPoloExempt ? (
                <PaymentStatusBadge status={student.paymentStatus} />
              ) : null}
              <BeltBadge belt={student.currentBelt} stripes={student.stripes} />
            </div>
          </div>

          {canManage || onPromote || onChangeRole ? (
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
              {onChangeRole ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onChangeRole();
                  }}
                  className="min-h-9 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Alterar Cargo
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
              {canManage && showFinanceUi && onQuickPay ? (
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
                {displayClassesSinceBelt}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Total de Aulas</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
                {displayTotalClasses}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Último Check-in</p>
              <p className="tabular-nums mt-1 text-sm font-bold text-slate-900">
                {displayLastCheckInDate ? formatDateBR(displayLastCheckInDate) : 'Nenhum'}
              </p>
            </div>
          </div>
        </div>

        {/* Categoria de Competição (FJJERJ Com Kimono) */}
        <CompetitionCategoryCard
          birthDate={student.birthDate}
          weightKg={student.weightKg}
          belt={student.currentBelt}
          gender={student.gender}
          audience="staff"
        />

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
            <span>
              Emergência:{' '}
              {student.emergencyContact ||
                (isAdultFromBirthDate(student.birthDate)
                  ? 'Opcional (maior de 18 anos)'
                  : 'Não informado')}
            </span>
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
          <div className="flex items-center gap-2 text-slate-700">
            <UserCheck className="h-4 w-4 text-slate-400" />
            <span>
              Sexo:{' '}
              {student.gender === 'masculino'
                ? 'Masculino'
                : student.gender === 'feminino'
                  ? 'Feminino'
                  : 'Não informado'}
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
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-slate-700" />
                  <h3 className="text-sm font-bold text-slate-900">Últimas Presenças</h3>
                </div>
                {canManageAttendance &&
                student.status === 'ativo' &&
                Boolean(student.poloId || defaultPoloId || polos.length > 0) ? (
                  <button
                    type="button"
                    onClick={() => setManualAttendanceOpen(true)}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#0F172A] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Lançar Presença
                  </button>
                ) : null}
              </div>
              {attendances.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum check-in registrado ainda.</p>
              ) : (
                <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {attendances.map((att) => {
                    const badge = getAttendanceMethodBadge(att);
                    const provenance = formatAttendanceProvenance(att);
                    const canUndo =
                      canManageAttendance &&
                      canStaffUndoAttendanceRecord(userProfile, att, {
                        targetRole: resolvedRole,
                      });
                    return (
                      <li
                        key={att.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tabular-nums text-xs font-bold text-slate-900">
                              {formatDateBR(att.date)}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            {badge.isRetroactive ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                Retroativa
                              </span>
                            ) : null}
                          </div>
                          {att.scheduleTitle ? (
                            <p className="mt-0.5 truncate text-[11px] font-medium text-slate-700">
                              {att.scheduleTitle}
                              {att.scheduleTime ? ` • ${att.scheduleTime}` : ''}
                            </p>
                          ) : null}
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {provenance.compactSummary}
                          </p>
                        </div>

                        {canUndo ? (
                          <button
                            type="button"
                            disabled={undoingAttendanceId === att.id}
                            onClick={async () => {
                              if (!userProfile) return;
                              if (
                                !window.confirm(
                                  `Desfazer a presença de ${student.fullName} em ${formatDateBR(att.date)}? A aula será descontada da contagem.`,
                                )
                              ) {
                                return;
                              }
                              setUndoingAttendanceId(att.id);
                              try {
                                const res = await undoAttendance({
                                  attendance: att,
                                  actor: userProfile,
                                  targetRole: resolvedRole,
                                });
                                await reloadAttendances();
                                if (res.updatedCounters) {
                                  setDisplayTotalClasses(res.updatedCounters.totalClasses);
                                  setDisplayClassesSinceBelt(
                                    res.updatedCounters.classesSinceLastBelt,
                                  );
                                  setDisplayLastCheckInDate(
                                    res.updatedCounters.lastCheckInDate,
                                  );
                                  onAttendanceChanged?.({
                                    id: student.id,
                                    ...res.updatedCounters,
                                  });
                                } else {
                                  onAttendanceChanged?.();
                                }
                                showToast(
                                  `Presença de ${formatDateBR(att.date)} desfeita.`,
                                  'info',
                                );
                              } catch (err: unknown) {
                                const msg =
                                  err instanceof Error
                                    ? err.message
                                    : 'Erro ao desfazer presença.';
                                showToast(msg, 'error');
                              } finally {
                                setUndoingAttendanceId(null);
                              }
                            }}
                            title="Desfazer presença"
                            className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {undoingAttendanceId === att.id ? '...' : 'Desfazer'}
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Pagamentos recentes (somente Professor/Admin/Dev e polos não isentos) */}
        {showFinanceUi ? (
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

      <ManualAttendanceModal
        open={manualAttendanceOpen}
        onClose={() => setManualAttendanceOpen(false)}
        student={{
          ...student,
          totalClasses: displayTotalClasses,
          classesSinceLastBelt: displayClassesSinceBelt,
          lastCheckInDate: displayLastCheckInDate,
        }}
        polos={polos}
        defaultPoloId={defaultPoloId}
        targetRole={resolvedRole}
        poloName={poloName}
        onChanged={(res: ManualAttendanceChangedPayload) => {
          setDisplayTotalClasses(res.totalClasses);
          setDisplayClassesSinceBelt(res.classesSinceLastBelt);
          setDisplayLastCheckInDate(res.lastCheckInDate);
          void reloadAttendances();
          onAttendanceChanged?.({
            id: res.studentId,
            totalClasses: res.totalClasses,
            classesSinceLastBelt: res.classesSinceLastBelt,
            lastCheckInDate: res.lastCheckInDate,
          });
        }}
      />
    </Modal>
  );
}
