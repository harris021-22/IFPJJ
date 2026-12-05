import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CheckCircle2, CreditCard, Info, Wallet } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useScopedPolos } from '../../hooks/useScopedPolos';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatMonthBR, getCurrentMonthString } from '../../lib/dates';
import type { CashPaymentFormValues } from '../../schemas/billing';
import {
  DEFAULT_BILLING_SETTINGS,
  getBillingSettings,
  listPlans,
  recordCashPayment,
  toggleMemberScholarship,
} from '../../services/billing';
import { listPayments } from '../../services/payments';
import { listStudentsByPolo } from '../../services/students';
import { isStaffOnlyRole, listMonitorsByPolo } from '../../services/users';
import type {
  BillingSettings,
  PayingRole,
  Payment,
  Plan,
  Student,
  UserProfile,
} from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { CashPaymentModal } from '../../components/payments/BillingActionModals';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton, KpiGridSkeleton } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { PaymentStatusBadge, RoleBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';

interface PoloMemberRow {
  key: string;
  uid: string | null;
  studentId: string | null;
  name: string;
  role: PayingRole;
  billingExempt: boolean;
  paymentStatus: Payment['status'] | 'bolsista';
  invoice: Payment | null;
}

export function ProfessorFinancePage() {
  const { userProfile, isPoloBillingExempt } = useAuth();
  const { showToast } = useToast();
  const { polos, selectedPoloId, setSelectedPoloId, selectedPolo, loadingPolos } =
    useScopedPolos(userProfile);

  const [referenceMonth, setReferenceMonth] = useState(getCurrentMonthString());
  const [statusFilter, setStatusFilter] = useState('all');
  const [students, setStudents] = useState<Student[]>([]);
  const [monitors, setMonitors] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [settings, setSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [loading, setLoading] = useState(false);

  const [cashTarget, setCashTarget] = useState<PoloMemberRow | null>(null);

  const loadData = useCallback(
    async (poloId: string) => {
      if (!poloId) return;
      setLoading(true);
      try {
        const [s, mons, pays, plansList, cfg] = await Promise.all([
          listStudentsByPolo(poloId),
          listMonitorsByPolo(poloId).catch(() => []),
          listPayments({ poloId, referenceMonth }),
          listPlans(true).catch(() => []),
          getBillingSettings().catch(() => DEFAULT_BILLING_SETTINGS),
        ]);
        setStudents(s);
        setMonitors(mons);
        setPayments(pays);
        setPlans(plansList);
        setSettings(cfg);
      } catch {
        showToast('Erro ao carregar financeiro do polo.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [referenceMonth, showToast],
  );

  useEffect(() => {
    if (selectedPoloId) {
      void loadData(selectedPoloId);
    }
  }, [selectedPoloId, loadData]);

  const defaultPlan = useMemo(
    () => plans.find((p) => p.isDefault) ?? plans[0] ?? null,
    [plans],
  );

  const memberRows = useMemo<PoloMemberRow[]>(() => {
    const payByKey = new Map<string, Payment>();
    for (const p of payments) {
      if (p.payerUid) payByKey.set(p.payerUid, p);
      if (p.payerKey) payByKey.set(p.payerKey, p);
      if (p.studentId) payByKey.set(p.studentId, p);
    }

    const rows: PoloMemberRow[] = [];
    const seenUids = new Set<string>();

    const poloExempt = Boolean(selectedPolo?.isBillingExempt);

    for (const m of monitors) {
      if (m.uid === userProfile?.uid) continue;
      seenUids.add(m.uid);
      const invoice = payByKey.get(m.uid) ?? null;
      const isExempt = Boolean(m.billingExempt || poloExempt);
      rows.push({
        key: m.uid,
        uid: m.uid,
        studentId: null,
        name: m.name,
        role: 'monitor',
        billingExempt: isExempt,
        paymentStatus: isExempt ? 'bolsista' : invoice?.status ?? m.paymentStatus ?? 'pendente',
        invoice,
      });
    }

    for (const s of students) {
      if (s.status !== 'ativo') continue;
      if (isStaffOnlyRole(s.memberRole)) continue;
      if (s.uid && s.uid === userProfile?.uid) continue;
      if (s.uid && seenUids.has(s.uid)) {
        const existing = rows.find((r) => r.uid === s.uid);
        if (existing) existing.studentId = s.id;
        continue;
      }
      const invoice = (s.uid && payByKey.get(s.uid)) || payByKey.get(s.id) || null;
      const isExempt = Boolean(s.billingExempt || poloExempt);
      rows.push({
        key: s.uid || s.id,
        uid: s.uid ?? null,
        studentId: s.id,
        name: s.fullName,
        role: 'aluno',
        billingExempt: isExempt,
        paymentStatus: isExempt ? 'bolsista' : invoice?.status ?? s.paymentStatus ?? 'pendente',
        invoice,
      });
    }

    return rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [students, monitors, payments, userProfile?.uid, selectedPolo?.isBillingExempt]);

  const poloMonthlyAmount =
    selectedPolo?.monthlyFee !== undefined &&
    selectedPolo.monthlyFee !== null &&
    selectedPolo.monthlyFee > 0
      ? selectedPolo.monthlyFee
      : defaultPlan?.amount ?? 180;

  const filteredRows = useMemo(() => {
    if (statusFilter === 'all') return memberRows;
    return memberRows.filter((r) => r.paymentStatus === statusFilter);
  }, [memberRows, statusFilter]);

  const totals = useMemo(() => {
    const paid = payments.filter((p) => p.status === 'pago').reduce((a, b) => a + b.amount, 0);
    const open = payments
      .filter((p) => p.status === 'pendente' || p.status === 'atrasado')
      .reduce((a, b) => a + b.amount, 0);
    const scholars = memberRows.filter((r) => r.billingExempt).length;
    return { paid, open, scholars };
  }, [payments, memberRows]);

  // Somente Administrador (ou Desenvolvedor) pode dar baixa ou alterar bolsas
  const canGiveBaixa =
    userProfile?.role === 'admin' || userProfile?.role === 'developer';

  const handleConfirmCash = async (values: CashPaymentFormValues) => {
    if (!userProfile || !cashTarget || !selectedPoloId) return;
    try {
      await recordCashPayment({
        actor: userProfile,
        targetUid: cashTarget.uid,
        targetStudentId: cashTarget.studentId,
        targetName: cashTarget.name,
        targetRole: cashTarget.role,
        targetPoloId: selectedPoloId,
        referenceMonth: values.referenceMonth,
        amount: values.amount,
        notes: values.notes,
        planId: defaultPlan?.id,
        planName: defaultPlan?.name,
        graceUntilDay: settings.graceUntilDay,
      });
      showToast('Baixa confirmada!', 'success');
      await loadData(selectedPoloId);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao registrar pagamento.', 'error');
    }
  };

  const handleToggleScholarship = async (row: PoloMemberRow, grant: boolean) => {
    if (!userProfile || !selectedPoloId) return;
    const msg = grant
      ? `Conceder bolsa (isenção) para ${row.name}?`
      : `Remover bolsa de ${row.name}?`;
    if (!window.confirm(msg)) return;
    try {
      await toggleMemberScholarship({
        actor: userProfile,
        targetUid: row.uid,
        targetStudentId: row.studentId,
        targetName: row.name,
        targetRole: row.role,
        targetPoloId: selectedPoloId,
        grant,
      });
      showToast(
        grant ? `${row.name} marcado como Bolsista.` : `Bolsa de ${row.name} removida.`,
        grant ? 'success' : 'info',
      );
      await loadData(selectedPoloId);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao alterar bolsa.', 'error');
    }
  };

  return (
    <AppShell
      title="Financeiro do Polo"
      subtitle={
        selectedPolo
          ? `${selectedPolo.name} • ${formatMonthBR(referenceMonth)} (Baixas feitas pelo Administrador)`
          : ''
      }
      polos={polos}
      selectedPoloId={selectedPoloId}
      onSelectPolo={setSelectedPoloId}
      actions={
        !isPoloBillingExempt ? (
          <Link
            to="/minha-mensalidade"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Wallet className="h-4 w-4 text-[#C81E1E]" />
            Minha Mensalidade
          </Link>
        ) : undefined
      }
    >
      {selectedPolo?.isBillingExempt ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <Info className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-lg font-extrabold text-slate-900">
            {selectedPolo.name} — Polo Isento de Mensalidade
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600">
            Este polo é gratuito e isento de mensalidades. Os alunos e membros não possuem
            cobranças nem controle financeiro ativo neste polo.
          </p>
        </div>
      ) : (
        <>
          {!canGiveBaixa ? (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
          <p>
            <strong>Visualização de acompanhamento:</strong> os alunos pagam diretamente na chave
            Pix e avisam no app. Somente o <strong>Administrador</strong> dá baixa nas mensalidades
            ou altera bolsas.
          </p>
        </div>
      ) : null}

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
          <option value="bolsista">Bolsista</option>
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
              label="Recebido no Polo (Mês)"
              value={formatBRL(totals.paid)}
              icon={CheckCircle2}
              tone="emerald"
            />
            <StatCard
              label="Em Aberto no Polo"
              value={formatBRL(totals.open)}
              icon={CreditCard}
              tone="crimson"
            />
            <StatCard
              label="Bolsistas no Polo"
              value={String(totals.scholars)}
              icon={Award}
            />
          </div>

          {filteredRows.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="Nenhum membro encontrado neste filtro"
              description="Altere o filtro de status ou selecione outro polo."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                    <tr>
                      <th className="px-5 py-3">Aluno / Monitor</th>
                      <th className="px-4 py-3">Vencimento</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3">Status</th>
                      {canGiveBaixa ? <th className="px-5 py-3 text-right">Ações</th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRows.map((row) => {
                      const inv = row.invoice;
                      return (
                        <tr key={row.key} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <p className="font-bold text-slate-900">{row.name}</p>
                            <div className="mt-1 flex items-center gap-2">
                              <RoleBadge role={row.role} />
                            </div>
                          </td>
                          <td className="tabular-nums px-4 py-3.5 text-slate-600">
                            {inv ? formatDateBR(inv.dueDate) : `Dia ${settings.dueDay}`}
                          </td>
                          <td className="tabular-nums px-4 py-3.5 text-right font-bold text-slate-900">
                            {row.billingExempt
                              ? 'Isento'
                              : formatBRL(inv?.amount ?? poloMonthlyAmount)}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <PaymentStatusBadge status={row.paymentStatus} />
                              {inv?.method ? (
                                <span className="text-xs text-slate-500">
                                  ({PAYMENT_METHOD_LABELS[inv.method]})
                                </span>
                              ) : null}
                              {inv?.pixReportedAt && row.paymentStatus !== 'pago' ? (
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-900">
                                  Pix informado
                                </span>
                              ) : null}
                            </div>
                          </td>
                          {canGiveBaixa ? (
                            <td className="px-5 py-3.5 text-right">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {!row.billingExempt && row.paymentStatus !== 'pago' ? (
                                  <button
                                    type="button"
                                    onClick={() => setCashTarget(row)}
                                    className="min-h-9 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                                  >
                                    Dar Baixa
                                  </button>
                                ) : null}
                                {row.billingExempt ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleScholarship(row, false)}
                                    className="min-h-9 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                                  >
                                    Revogar Bolsa
                                  </button>
                                ) : row.paymentStatus !== 'pago' ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleScholarship(row, true)}
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                                  >
                                    <Award className="h-3.5 w-3.5" />
                                    Dar Bolsa
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
        </>
      )}

      <CashPaymentModal
        open={Boolean(cashTarget)}
        onClose={() => setCashTarget(null)}
        memberName={cashTarget?.name ?? ''}
        defaultAmount={cashTarget?.invoice?.amount ?? poloMonthlyAmount}
        defaultMonth={referenceMonth}
        onConfirm={handleConfirmCash}
      />
    </AppShell>
  );
}
