import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CreditCard, Plus, RefreshCw } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatMonthBR, getCurrentMonthString } from '../../lib/dates';
import type { GenerateMonthlyPaymentsValues, RecordPaymentValues } from '../../schemas/payment';
import {
  generateMonthlyPayments,
  listPayments,
  recordPayment,
  syncOverduePayments,
  updatePaymentStatus,
} from '../../services/payments';
import { listStudentsByPolo } from '../../services/students';
import type { Payment, Student } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { GeneratePaymentsModal, RecordPaymentModal } from '../../components/payments/PaymentModals';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton, KpiGridSkeleton } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { PaymentStatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';

export function ProfessorFinancePage() {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [referenceMonth, setReferenceMonth] = useState(getCurrentMonthString());
  const [statusFilter, setStatusFilter] = useState('all');
  const [students, setStudents] = useState<Student[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(false);

  const [generateOpen, setGenerateOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);

  const loadData = async (poloId: string) => {
    if (!poloId) return;
    setLoading(true);
    try {
      const [s, pays] = await Promise.all([
        listStudentsByPolo(poloId),
        listPayments({ poloId, referenceMonth }),
      ]);
      setStudents(s);
      setPayments(pays);
    } catch {
      showToast('Erro ao carregar mensalidades do polo.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedPoloId) loadData(selectedPoloId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPoloId, referenceMonth]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return payments;
    return payments.filter((p) => p.status === statusFilter);
  }, [payments, statusFilter]);

  const totals = useMemo(() => {
    const paid = filtered.filter((p) => p.status === 'pago').reduce((a, b) => a + b.amount, 0);
    const open = filtered.filter((p) => p.status !== 'pago').reduce((a, b) => a + b.amount, 0);
    const paidCount = filtered.filter((p) => p.status === 'pago').length;
    return { paid, open, paidCount };
  }, [filtered]);

  const handleGenerate = async (values: GenerateMonthlyPaymentsValues) => {
    if (!selectedPoloId) return;
    try {
      const existing =
        values.referenceMonth === referenceMonth
          ? payments
          : await listPayments({ poloId: selectedPoloId, referenceMonth: values.referenceMonth });
      const { createdCount } = await generateMonthlyPayments({
        students,
        existingPayments: existing,
        referenceMonth: values.referenceMonth,
        defaultAmount: values.defaultAmount,
      });
      showToast(
        createdCount > 0
          ? `${createdCount} mensalidades geradas!`
          : 'Todos os alunos ativos já possuem cobrança neste mês.',
        'success',
      );
      setReferenceMonth(values.referenceMonth);
      await loadData(selectedPoloId);
    } catch {
      showToast('Erro ao gerar mensalidades.', 'error');
    }
  };

  const handleSyncOverdue = async () => {
    try {
      const updated = await syncOverduePayments(payments);
      showToast(
        updated > 0 ? `${updated} cobranças marcadas como atrasadas.` : 'Nenhum atraso pendente.',
        'info',
      );
      await loadData(selectedPoloId);
    } catch {
      showToast('Erro ao atualizar atrasos.', 'error');
    }
  };

  const handleRecord = async (values: RecordPaymentValues) => {
    if (!selectedPayment) return;
    try {
      await recordPayment({
        payment: selectedPayment,
        amount: values.amount,
        method: values.method,
        paidAtDate: values.paidAtDate,
      });
      showToast('Pagamento confirmado!', 'success');
      await loadData(selectedPoloId);
    } catch {
      showToast('Erro ao registrar pagamento.', 'error');
    }
  };

  const handleReopen = async (payment: Payment) => {
    try {
      await updatePaymentStatus({ payment, status: 'pendente' });
      showToast('Cobrança reaberta.', 'info');
      await loadData(selectedPoloId);
    } catch {
      showToast('Erro ao atualizar cobrança.', 'error');
    }
  };

  return (
    <AppShell
      title="Financeiro do Polo"
      subtitle={selectedPolo ? `${selectedPolo.name} • ${formatMonthBR(referenceMonth)}` : ''}
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        selectedPoloId ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSyncOverdue}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" />
              Atualizar Atrasos
            </button>
            <button
              type="button"
              onClick={() => setGenerateOpen(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
            >
              <Plus className="h-4 w-4" />
              Gerar Mês
            </button>
          </div>
        ) : null
      }
    >
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <input
          type="month"
          value={referenceMonth}
          onChange={(e) => setReferenceMonth(e.target.value)}
          className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-800"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
        >
          <option value="all">Todos os Status</option>
          <option value="pago">Pago</option>
          <option value="pendente">Pendente</option>
          <option value="atrasado">Atrasado</option>
        </select>
      </div>

      {loadingPolos || loading ? (
        <div className="space-y-5">
          <KpiGridSkeleton count={3} />
          <CardSkeleton rows={4} />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="Recebido no Mês"
              value={formatBRL(totals.paid)}
              icon={CheckCircle2}
              tone="emerald"
            />
            <StatCard
              label="Em Aberto"
              value={formatBRL(totals.open)}
              icon={CreditCard}
              tone="crimson"
            />
            <StatCard
              label="Mensalidades Pagas"
              value={totals.paidCount}
              hint={`de ${filtered.length} lançamentos`}
              icon={CreditCard}
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="Sem lançamentos para este mês"
              description="Clique em 'Gerar Mês' para criar as mensalidades dos alunos ativos do polo."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                    <tr>
                      <th className="px-5 py-3">Aluno</th>
                      <th className="px-4 py-3">Vencimento</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((pay) => (
                      <tr key={pay.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-bold text-slate-900">{pay.studentName}</td>
                        <td className="tabular-nums px-4 py-3.5 text-slate-600">
                          {formatDateBR(pay.dueDate)}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right font-bold text-slate-900">
                          {formatBRL(pay.amount)}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <PaymentStatusBadge status={pay.status} />
                            {pay.method ? (
                              <span className="text-xs text-slate-500">
                                ({PAYMENT_METHOD_LABELS[pay.method]})
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {pay.status !== 'pago' ? (
                            <button
                              type="button"
                              onClick={() => setSelectedPayment(pay)}
                              className="min-h-9 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              Dar Baixa
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleReopen(pay)}
                              className="min-h-9 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                            >
                              Reabrir
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <GeneratePaymentsModal
        open={generateOpen}
        onClose={() => setGenerateOpen(false)}
        onConfirm={handleGenerate}
      />

      <RecordPaymentModal
        open={Boolean(selectedPayment)}
        onClose={() => setSelectedPayment(null)}
        payment={selectedPayment}
        onConfirm={handleRecord}
      />
    </AppShell>
  );
}
