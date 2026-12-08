import { useEffect, useState } from 'react';
import { Award, Calendar, CreditCard } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import {
  formatAttendanceProvenance,
  getAttendanceMethodBadge,
} from '../../lib/attendance';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatMonthBR } from '../../lib/dates';
import { listStudentAttendances } from '../../services/attendance';
import { listStudentPayments } from '../../services/payments';
import { getPolosByIds, listActivePolos } from '../../services/polos';
import { listBeltHistory } from '../../services/students';
import type { Attendance, BeltHistoryEntry, Payment, Polo } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge } from '../../components/ui/StatusBadge';

export function StudentHistoryPage() {
  const { user, studentProfile, isPoloBillingExempt } = useAuth();
  const [belts, setBelts] = useState<BeltHistoryEntry[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [polo, setPolo] = useState<Polo | null>(null);
  const [activePolos, setActivePolos] = useState<Polo[]>([]);
  const [loading, setLoading] = useState(true);

  const studentId = studentProfile?.id ?? '';
  const studentUidField = studentProfile?.uid ?? null;
  const studentPoloId = studentProfile?.poloId ?? '';

  useEffect(() => {
    if (!studentId) return;
    let active = true;
    setLoading(true);

    const studentUid = user?.uid ?? studentUidField;

    Promise.all([
      listBeltHistory(studentId).catch(() => []),
      listStudentAttendances(studentId, 60, { studentUid }).catch(() => []),
      !isPoloBillingExempt
        ? listStudentPayments(studentId, { studentUid }).catch(() => [])
        : Promise.resolve([]),
      studentPoloId ? getPolosByIds([studentPoloId]).catch(() => []) : Promise.resolve([]),
      listActivePolos().catch(() => []),
    ]).then(([b, a, p, polosList, allActivePolos]) => {
      if (!active) return;
      setBelts(b);
      setAttendances(a);
      setPayments(p);
      setPolo(polosList[0] ?? null);
      setActivePolos(allActivePolos);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [studentId, studentUidField, studentPoloId, user?.uid, isPoloBillingExempt]);

  if (!studentProfile) return null;

  const hideBilling = isPoloBillingExempt || Boolean(polo?.isBillingExempt);
  const poloNameMap = new Map(activePolos.map((p) => [p.id, p.name]));
  if (polo) {
    poloNameMap.set(polo.id, polo.name);
  }

  return (
    <AppShell
      title="Meu Histórico"
      subtitle={
        hideBilling
          ? 'Graduações anteriores e presenças registradas'
          : 'Graduações anteriores, presenças registradas e mensalidades'
      }
    >
      {loading ? (
        <CardSkeleton rows={5} />
      ) : (
        <div className="space-y-6">
          {/* Graduações */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="mb-4 flex items-center gap-2">
              <Award className="h-5 w-5 text-[#C81E1E]" />
              <h2 className="text-base font-bold text-slate-900">Histórico de Graduações</h2>
            </div>

            {belts.length === 0 ? (
              <p className="text-sm text-slate-500">
                Graduação atual desde {formatDateBR(studentProfile.currentBeltDate)}.
              </p>
            ) : (
              <div className="space-y-2.5">
                {belts.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
                  >
                    <div>
                      <BeltBadge belt={item.belt} stripes={item.stripes} />
                      {item.notes ? (
                        <p className="mt-1 text-xs text-slate-600">{item.notes}</p>
                      ) : null}
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums text-sm font-bold text-slate-900">
                        {formatDateBR(item.date)}
                      </p>
                      {item.awardedByName ? (
                        <p className="text-xs text-slate-500">Por: {item.awardedByName}</p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Presenças */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-slate-700" />
                <h2 className="text-base font-bold text-slate-900">Histórico de Presenças</h2>
              </div>
              <span className="tabular-nums text-xs font-bold text-slate-500">
                {attendances.length} registros recentes
              </span>
            </div>

            {attendances.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum check-in registrado ainda.</p>
            ) : (
              <ul className="space-y-2">
                {attendances.map((att) => {
                  const badge = getAttendanceMethodBadge(att);
                  const provenance = formatAttendanceProvenance(att);
                  const isVisitor = Boolean(
                    att.isVisitor ||
                      (studentProfile.poloId && att.poloId && att.poloId !== studentProfile.poloId),
                  );
                  const visitedPoloName = att.poloName || poloNameMap.get(att.poloId) || 'Outro polo';
                  return (
                    <li
                      key={att.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="tabular-nums font-bold text-slate-900">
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
                          {isVisitor ? (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                              Visitante · {visitedPoloName}
                            </span>
                          ) : null}
                        </div>
                        {att.scheduleTitle ? (
                          <p className="mt-0.5 font-medium text-slate-700">
                            {att.scheduleTitle}
                            {att.scheduleTime ? ` • ${att.scheduleTime}` : ''}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-slate-500">{provenance.compactSummary}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Mensalidades (oculto em polos isentos) */}
          {!hideBilling ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-4 flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-slate-700" />
                <h2 className="text-base font-bold text-slate-900">Minhas Mensalidades</h2>
              </div>

              {payments.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhuma cobrança lançada no sistema.</p>
              ) : (
                <div className="space-y-2.5">
                  {payments.map((pay) => (
                    <div
                      key={pay.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {formatMonthBR(pay.referenceMonth)}
                        </p>
                        <p className="tabular-nums text-xs text-slate-500">
                          Vencimento: {formatDateBR(pay.dueDate)}
                          {pay.paidAt ? ` • Pago em ${formatDateBR(pay.paidAt)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        {pay.method ? (
                          <span className="text-xs font-medium text-slate-600">
                            {PAYMENT_METHOD_LABELS[pay.method]}
                          </span>
                        ) : null}
                        <span className="tabular-nums font-bold text-slate-900">
                          {formatBRL(pay.amount)}
                        </span>
                        <PaymentStatusBadge status={pay.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}
    </AppShell>
  );
}
