import { useEffect, useState } from 'react';
import { Award, Calendar, CreditCard } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatMonthBR } from '../../lib/dates';
import { listStudentAttendances } from '../../services/attendance';
import { listStudentPayments } from '../../services/payments';
import { listBeltHistory } from '../../services/students';
import type { Attendance, BeltHistoryEntry, Payment } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { BeltBadge } from '../../components/ui/BeltBadge';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge } from '../../components/ui/StatusBadge';

export function StudentHistoryPage() {
  const { user, studentProfile } = useAuth();
  const [belts, setBelts] = useState<BeltHistoryEntry[]>([]);
  const [attendances, setAttendances] = useState<Attendance[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);

  const studentId = studentProfile?.id ?? '';
  const studentUidField = studentProfile?.uid ?? null;

  useEffect(() => {
    if (!studentId) return;
    let active = true;
    setLoading(true);

    const studentUid = user?.uid ?? studentUidField;

    Promise.all([
      listBeltHistory(studentId).catch(() => []),
      listStudentAttendances(studentId, 60, { studentUid }).catch(() => []),
      listStudentPayments(studentId, { studentUid }).catch(() => []),
    ]).then(([b, a, p]) => {
      if (!active) return;
      setBelts(b);
      setAttendances(a);
      setPayments(p);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [studentId, studentUidField, user?.uid]);

  if (!studentProfile) return null;

  return (
    <AppShell
      title="Meu Histórico"
      subtitle="Graduações anteriores, presenças registradas e mensalidades"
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
              <div className="flex flex-wrap gap-2">
                {attendances.map((att) => (
                  <span
                    key={att.id}
                    className="tabular-nums inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    <span>{formatDateBR(att.date)}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        att.method === 'checkin'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {att.method === 'checkin' ? 'Check-in' : 'QR'}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Mensalidades */}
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
        </div>
      )}
    </AppShell>
  );
}
