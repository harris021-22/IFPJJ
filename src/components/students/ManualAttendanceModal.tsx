import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  Search,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  canStaffManageStudentAttendance,
  canStaffUndoAttendanceRecord,
  formatAttendanceProvenance,
  getAttendanceMethodBadge,
  getManualAttendanceBillingWarning,
} from '../../lib/attendance';
import {
  formatDateBR,
  getTodayDateString,
  getYesterdayDateString,
  toDateSafe,
} from '../../lib/dates';
import { formatScheduleTimeRange } from '../../lib/schedules';
import {
  getAttendanceByStudentAndDate,
  recordManualAttendance,
  undoAttendance,
} from '../../services/attendance';
import { DEFAULT_BILLING_SETTINGS, subscribeBillingSettings } from '../../services/billing';
import { listClassSchedulesByPolo } from '../../services/schedules';
import type {
  Attendance,
  BillingSettings,
  ClassSchedule,
  Polo,
  Student,
  UserRole,
} from '../../types/models';
import { BeltBadge } from '../ui/BeltBadge';
import { Modal } from '../ui/Modal';
import { PaymentStatusBadge, RoleBadge } from '../ui/StatusBadge';
import { StudentAvatar } from '../ui/StudentAvatar';
import { useToast } from '../ui/Toast';

export interface ManualAttendanceChangedPayload {
  studentId: string;
  totalClasses: number;
  classesSinceLastBelt: number;
  lastCheckInDate: string | null;
}

interface ManualAttendanceModalProps {
  open: boolean;
  onClose: () => void;
  student?: Student | null;
  students?: Student[];
  polos?: Polo[];
  defaultPoloId?: string;
  targetRole?: UserRole | null;
  poloName?: string;
  initialDate?: string;
  onChanged?: (result: ManualAttendanceChangedPayload) => void;
}

export function ManualAttendanceModal({
  open,
  onClose,
  student = null,
  students = [],
  polos = [],
  defaultPoloId,
  targetRole = null,
  poloName,
  initialDate,
  onChanged,
}: ManualAttendanceModalProps) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();

  const today = getTodayDateString();
  const yesterday = getYesterdayDateString();

  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedPoloId, setSelectedPoloId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [date, setDate] = useState(initialDate ?? today);
  const [scheduleId, setScheduleId] = useState('');
  const [schedules, setSchedules] = useState<ClassSchedule[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(
    DEFAULT_BILLING_SETTINGS,
  );
  const [existingAttendance, setExistingAttendance] = useState<Attendance | null>(null);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);

  const availablePolos = useMemo(() => {
    if (!userProfile) return [];
    const activePolos = polos.filter((p) => p.active);
    const list = activePolos.length > 0 ? activePolos : polos;
    if (userProfile.role === 'admin' || userProfile.role === 'developer') {
      return list;
    }
    return list.filter((p) => userProfile.poloIds.includes(p.id));
  }, [polos, userProfile]);

  const selectableStudents = useMemo(() => {
    if (student) return [student];
    return students
      .filter(
        (s) =>
          s.status === 'ativo' &&
          canStaffManageStudentAttendance(userProfile, s, {
            targetRole: s.memberRole ?? 'aluno',
            fallbackPoloIds: defaultPoloId ? [defaultPoloId] : availablePolos.map((p) => p.id),
          }),
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'pt-BR'));
  }, [student, students, userProfile, defaultPoloId, availablePolos]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return selectableStudents;
    return selectableStudents.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q),
    );
  }, [selectableStudents, searchTerm]);

  const activeStudent = useMemo(() => {
    if (student) return student;
    return selectableStudents.find((s) => s.id === selectedStudentId) ?? null;
  }, [student, selectableStudents, selectedStudentId]);

  const resolvedTargetRole: UserRole =
    targetRole ?? activeStudent?.memberRole ?? 'aluno';

  useEffect(() => {
    if (!open) return;
    setDate(initialDate ?? getTodayDateString());
    setScheduleId('');
    setSearchTerm('');
    setExistingAttendance(null);
    if (student) {
      setSelectedStudentId(student.id);
    } else {
      setSelectedStudentId('');
    }
  }, [open, student, initialDate]);

  useEffect(() => {
    if (!open) return;
    const validIds = new Set(availablePolos.map((p) => p.id));
    if (defaultPoloId && (validIds.size === 0 || validIds.has(defaultPoloId))) {
      setSelectedPoloId(defaultPoloId);
      return;
    }
    if (
      activeStudent?.poloId &&
      (validIds.size === 0 || validIds.has(activeStudent.poloId))
    ) {
      setSelectedPoloId(activeStudent.poloId);
      return;
    }
    setSelectedPoloId(availablePolos[0]?.id ?? activeStudent?.poloId ?? '');
  }, [open, defaultPoloId, activeStudent?.id, activeStudent?.poloId, availablePolos]);

  useEffect(() => {
    if (!open) return;
    const unsub = subscribeBillingSettings((s) => setBillingSettings(s));
    return () => unsub();
  }, [open]);

  const activePoloId = selectedPoloId || activeStudent?.poloId || defaultPoloId || '';
  const showPoloSelector =
    availablePolos.length > 0 &&
    Boolean(
      activeStudent &&
        (!activeStudent.poloId ||
          (resolvedTargetRole !== 'aluno' && availablePolos.length > 1)),
    );

  useEffect(() => {
    if (!open || !activePoloId) {
      setSchedules([]);
      return;
    }
    let active = true;
    setLoadingSchedules(true);
    listClassSchedulesByPolo(activePoloId)
      .then((list) => {
        if (active) setSchedules(list.filter((item) => item.active));
      })
      .catch(() => {
        if (active) setSchedules([]);
      })
      .finally(() => {
        if (active) setLoadingSchedules(false);
      });
    return () => {
      active = false;
    };
  }, [open, activePoloId]);

  useEffect(() => {
    if (!open || !activeStudent || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setExistingAttendance(null);
      return;
    }
    let active = true;
    setCheckingExisting(true);
    getAttendanceByStudentAndDate(activeStudent.id, date)
      .then((att) => {
        if (active) setExistingAttendance(att);
      })
      .catch(() => {
        if (active) setExistingAttendance(null);
      })
      .finally(() => {
        if (active) setCheckingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [open, activeStudent, date]);

  const sortedSchedulesForDate = useMemo(() => {
    const parsedDate = toDateSafe(date);
    const weekday = parsedDate ? parsedDate.getDay() : -1;
    return [...schedules].sort((a, b) => {
      const aMatch = weekday >= 0 && a.daysOfWeek.includes(weekday) ? 0 : 1;
      const bMatch = weekday >= 0 && b.daysOfWeek.includes(weekday) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.startTime.localeCompare(b.startTime);
    });
  }, [schedules, date]);

  const isActivePoloExempt = useMemo(() => {
    const targetPoloId = activePoloId || activeStudent?.poloId || '';
    return Boolean(targetPoloId && polos.find((p) => p.id === targetPoloId)?.isBillingExempt);
  }, [polos, activePoloId, activeStudent?.poloId]);

  const billingWarning = useMemo(() => {
    if (!activeStudent || isActivePoloExempt) return null;
    return getManualAttendanceBillingWarning({
      student: activeStudent,
      billingSettings,
    });
  }, [activeStudent, billingSettings, isActivePoloExempt]);

  const isRetroactive = Boolean(date && date < today);
  const isBeforeCurrentBelt = Boolean(
    activeStudent?.currentBeltDate && date && date < activeStudent.currentBeltDate,
  );
  const selectedSchedule = schedules.find((s) => s.id === scheduleId) ?? null;

  const handleConfirm = async () => {
    if (!activeStudent || !userProfile) return;
    setSaving(true);
    try {
      const res = await recordManualAttendance({
        student: activeStudent,
        date,
        actor: userProfile,
        schedule: selectedSchedule,
        poloIdOverride: activePoloId,
        targetRole: resolvedTargetRole,
      });
      showToast(
        res.isRetroactive
          ? `Presença retroativa de ${activeStudent.fullName} (${formatDateBR(date)}) registrada!`
          : `Presença de ${activeStudent.fullName} registrada com sucesso!`,
        'success',
      );
      onChanged?.({
        studentId: activeStudent.id,
        totalClasses: res.updatedCounters.totalClasses,
        classesSinceLastBelt: res.updatedCounters.classesSinceLastBelt,
        lastCheckInDate: res.updatedCounters.lastCheckInDate,
      });
      onClose();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível registrar a presença manual.';
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUndoExisting = async () => {
    if (!existingAttendance || !userProfile) return;
    if (
      !window.confirm(
        `Desfazer a presença de ${existingAttendance.studentName} no dia ${formatDateBR(existingAttendance.date)}? A aula será descontada da contagem.`,
      )
    ) {
      return;
    }
    setUndoing(true);
    try {
      const res = await undoAttendance({
        attendance: existingAttendance,
        actor: userProfile,
        targetRole: resolvedTargetRole,
      });
      setExistingAttendance(null);
      showToast('Presença desfeita e contagem atualizada.', 'info');
      if (res.updatedCounters) {
        onChanged?.({
          studentId: existingAttendance.studentId,
          totalClasses: res.updatedCounters.totalClasses,
          classesSinceLastBelt: res.updatedCounters.classesSinceLastBelt,
          lastCheckInDate: res.updatedCounters.lastCheckInDate,
        });
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível desfazer a presença.';
      showToast(msg, 'error');
    } finally {
      setUndoing(false);
    }
  };

  const existingBadge = existingAttendance
    ? getAttendanceMethodBadge(existingAttendance)
    : null;
  const existingProvenance = existingAttendance
    ? formatAttendanceProvenance(existingAttendance)
    : null;
  const canUndoExisting = Boolean(
    existingAttendance &&
      canStaffUndoAttendanceRecord(userProfile, existingAttendance, {
        targetRole: resolvedTargetRole,
      }),
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Registrar Presença Manual"
      subtitle={
        poloName
          ? `${poloName} • Confirme presença de hoje ou lance uma data retroativa`
          : 'Confirme presença de hoje ou lance uma data retroativa'
      }
      size="lg"
    >
      <div className="space-y-4">
        {/* Seleção de aluno quando o modal for aberto sem aluno fixo */}
        {!student ? (
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase">
              Selecione o Aluno
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar aluno ativo pelo nome..."
                className="min-h-10 w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900"
              />
            </div>

            {filteredStudents.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                Nenhum aluno ativo disponível encontrado para sua busca.
              </p>
            ) : (
              <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                {filteredStudents.map((s) => {
                  const isSelected = selectedStudentId === s.id;
                  const sWarning = getManualAttendanceBillingWarning({
                    student: s,
                    billingSettings,
                  });
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentId(s.id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? 'border-[#C81E1E] bg-red-50'
                            : 'border-transparent bg-white hover:border-slate-200'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <StudentAvatar
                            name={s.fullName}
                            photoUrl={s.photoUrl}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-sm font-bold text-slate-900">
                                {s.fullName}
                              </p>
                              {s.memberRole && s.memberRole !== 'aluno' ? (
                                <RoleBadge role={s.memberRole} />
                              ) : null}
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {s.totalClasses} aulas
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {sWarning.isOverdue ? (
                            <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                              Em atraso
                            </span>
                          ) : null}
                          <BeltBadge belt={s.currentBelt} stripes={s.stripes} compact />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}

        {activeStudent ? (
          <>
            {/* Resumo do aluno */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-3">
                <StudentAvatar
                  name={activeStudent.fullName}
                  photoUrl={activeStudent.photoUrl}
                  size="md"
                />
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {activeStudent.fullName}
                  </p>
                  <p className="tabular-nums text-xs text-slate-500">
                    {activeStudent.classesSinceLastBelt} aulas na faixa •{' '}
                    {activeStudent.totalClasses} no total
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {resolvedTargetRole !== 'aluno' ? (
                  <RoleBadge role={resolvedTargetRole} />
                ) : null}
                <BeltBadge
                  belt={activeStudent.currentBelt}
                  stripes={activeStudent.stripes}
                  compact
                />
                {!isActivePoloExempt ? (
                  <PaymentStatusBadge status={activeStudent.paymentStatus} />
                ) : null}
              </div>
            </div>

            {showPoloSelector ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="manual-attendance-polo"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase"
                >
                  <Building2 className="h-3.5 w-3.5 text-[#C81E1E]" />
                  Polo do Treino
                </label>
                <select
                  id="manual-attendance-polo"
                  value={activePoloId}
                  onChange={(e) => {
                    setSelectedPoloId(e.target.value);
                    setScheduleId('');
                  }}
                  className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  {availablePolos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {/* Aviso de mensalidade em atraso */}
            {billingWarning?.hasWarning ? (
              <div
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                  billingWarning.isOverdue
                    ? 'border-red-300 bg-red-50 text-red-900'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <AlertTriangle
                  className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${
                    billingWarning.isOverdue ? 'text-[#C81E1E]' : 'text-amber-700'
                  }`}
                />
                <div>
                  <p className="font-extrabold">{billingWarning.title}</p>
                  <p className="mt-0.5 leading-relaxed">{billingWarning.message}</p>
                </div>
              </div>
            ) : null}

            {/* Seletor de data (Hoje ou Retroativa) */}
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="manual-attendance-date"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase"
                >
                  <Calendar className="h-3.5 w-3.5 text-[#C81E1E]" />
                  Data da Aula
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDate(today)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                      date === today
                        ? 'bg-[#0F172A] text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(yesterday)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                      date === yesterday
                        ? 'bg-[#0F172A] text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Ontem
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="manual-attendance-date"
                  type="date"
                  max={today}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="min-h-10 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                />
                {isRetroactive ? (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1.5 text-xs font-bold text-amber-900">
                    <History className="h-3.5 w-3.5" />
                    Presença Retroativa
                  </span>
                ) : null}
              </div>

              {isBeforeCurrentBelt ? (
                <p className="text-[11px] font-medium text-amber-800">
                  Data anterior à última graduação ({formatDateBR(activeStudent.currentBeltDate)}
                  ): somará no Total de Aulas sem alterar Aulas na Faixa Atual.
                </p>
              ) : null}
            </div>

            {/* Estado caso já exista presença nessa data */}
            {checkingExisting ? (
              <p className="py-2 text-center text-xs text-slate-500">
                Verificando registros nesta data...
              </p>
            ) : existingAttendance && existingBadge && existingProvenance ? (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                    <div>
                      <p className="text-sm font-extrabold text-emerald-950">
                        Presença já registrada em {formatDateBR(existingAttendance.date)}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${existingBadge.className}`}
                        >
                          {existingBadge.label}
                        </span>
                        {existingBadge.isRetroactive ? (
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                            Retroativa
                          </span>
                        ) : null}
                        {existingAttendance.scheduleTitle ? (
                          <span className="text-xs font-semibold text-emerald-900">
                            {existingAttendance.scheduleTitle}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-emerald-900">
                        {existingProvenance.compactSummary}
                      </p>
                    </div>
                  </div>

                  {canUndoExisting ? (
                    <button
                      type="button"
                      disabled={undoing}
                      onClick={handleUndoExisting}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {undoing ? 'Desfazendo...' : 'Desfazer presença deste dia'}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : (
              /* Seletor opcional de horário */
              <div className="space-y-1.5">
                <label
                  htmlFor="manual-attendance-schedule"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase"
                >
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  Turma / Horário (Opcional)
                </label>
                <select
                  id="manual-attendance-schedule"
                  value={scheduleId}
                  disabled={loadingSchedules}
                  onChange={(e) => setScheduleId(e.target.value)}
                  className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
                >
                  <option value="">Aula regular / Sem horário específico</option>
                  {sortedSchedulesForDate.map((sch) => {
                    const parsedDate = toDateSafe(date);
                    const matchesDay = parsedDate
                      ? sch.daysOfWeek.includes(parsedDate.getDay())
                      : false;
                    return (
                      <option key={sch.id} value={sch.id}>
                        {matchesDay ? '★ ' : ''}
                        {sch.title} • {formatScheduleTimeRange(sch)}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Rodapé de ações */}
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="min-h-10 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                Fechar
              </button>
              {!existingAttendance ? (
                <button
                  type="button"
                  disabled={
                    saving ||
                    checkingExisting ||
                    !date ||
                    date > today ||
                    !activePoloId ||
                    activeStudent.status !== 'ativo'
                  }
                  onClick={handleConfirm}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-60 ${
                    billingWarning?.isOverdue
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <UserCheck className="h-4 w-4" />
                  {saving
                    ? 'Registrando...'
                    : billingWarning?.isOverdue
                      ? 'Confirmar Mesmo em Atraso'
                      : isRetroactive
                        ? 'Confirmar Presença Retroativa'
                        : 'Confirmar Presença'}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
