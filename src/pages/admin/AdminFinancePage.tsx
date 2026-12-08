import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Award,
  BellRing,
  CheckCircle2,
  CreditCard,
  Edit3,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  CASH_SETTLEMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  PLAN_INTERVAL_LABELS,
  ROLE_LABELS,
} from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { isPayingRole } from '../../lib/billing';
import { formatBRL } from '../../lib/currency';
import {
  formatDateBR,
  formatDateTimeBR,
  formatMonthBR,
  getCurrentMonthString,
} from '../../lib/dates';
import type {
  BillingSettingsFormValues,
  CashPaymentFormValues,
  PlanFormValues,
} from '../../schemas/billing';
import type { RecordPaymentValues } from '../../schemas/payment';
import {
  confirmCashSettlement,
  confirmPixPaymentByAdmin,
  createPlan,
  DEFAULT_BILLING_SETTINGS,
  dismissPixReportByAdmin,
  ensureDefaultPlan,
  getBillingSettings,
  listAuditLogs,
  listPlans,
  recordCashPayment,
  saveBillingSettings,
  toggleMemberScholarship,
  updatePlan,
} from '../../services/billing';
import {
  archiveStaleUnpaidPayments,
  generateMonthlyInvoicesForAllPayers,
  listPayments,
  recordPayment,
  syncOverduePayments,
  updatePaymentStatus,
} from '../../services/payments';
import { listPolos } from '../../services/polos';
import { listAllStudents } from '../../services/students';
import { isStaffOnlyRole, listAllUsers } from '../../services/users';
import type {
  AuditLog,
  BillingSettings,
  PayingRole,
  Payment,
  Plan,
  Polo,
  Student,
  UserProfile,
} from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import {
  CashPaymentModal,
  PlanFormModal,
} from '../../components/payments/BillingActionModals';
import { RecordPaymentModal } from '../../components/payments/PaymentModals';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton, KpiGridSkeleton } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { PaymentStatusBadge, RoleBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { MySubscriptionPage } from '../billing/MySubscriptionPage';

type AdminFinanceTab = 'cobrancas' | 'planos' | 'bolsistas' | 'config' | 'minha';

interface MemberTarget {
  uid: string | null;
  studentId: string | null;
  name: string;
  role: PayingRole;
  poloId: string;
  billingExempt: boolean;
}

export function AdminFinancePage() {
  const { userProfile, isPoloBillingExempt } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const showMySubscriptionTab =
    userProfile?.role === 'developer' && !isPoloBillingExempt;

  const [tab, setTab] = useState<AdminFinanceTab>(() =>
    searchParams.get('tab') === 'minha-mensalidade' && showMySubscriptionTab
      ? 'minha'
      : 'cobrancas',
  );

  useEffect(() => {
    if (searchParams.get('tab') === 'minha-mensalidade' && showMySubscriptionTab) {
      setTab('minha');
    } else if (!showMySubscriptionTab && tab === 'minha') {
      setTab('cobrancas');
    }
  }, [searchParams, showMySubscriptionTab, tab]);

  const handleTabSelect = (nextTab: AdminFinanceTab) => {
    setTab(nextTab);
    if (nextTab === 'minha') {
      setSearchParams({ tab: 'minha-mensalidade' }, { replace: true });
    } else if (searchParams.has('tab')) {
      setSearchParams({}, { replace: true });
    }
  };
  const [referenceMonth, setReferenceMonth] = useState(getCurrentMonthString());
  const [poloFilter, setPoloFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [polos, setPolos] = useState<Polo[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [settings, setSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(false);

  // Modais
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [cashTarget, setCashTarget] = useState<MemberTarget | null>(null);

  // Form local da Chave Pix & Vencimento
  const [settingsDraft, setSettingsDraft] = useState<BillingSettingsFormValues>({
    dueDay: 5,
    pixKey: '',
    pixRecipientName: '',
    pixBankName: '',
    pixInstructions: '',
  });

  const loadData = useCallback(async () => {
    if (!userProfile) return;
    setLoading(true);
    try {
      await ensureDefaultPlan(userProfile).catch(() => null);
      const [p, u, s, pays, plansList, cfg, logs] = await Promise.all([
        listPolos(),
        listAllUsers(),
        listAllStudents(),
        listPayments({ referenceMonth }),
        listPlans(false),
        getBillingSettings(),
        listAuditLogs(40).catch(() => []),
      ]);
      setPolos(p);
      setUsers(u);
      setStudents(s);
      setPayments(pays);
      setPlans(plansList);
      setSettings(cfg);
      setSettingsDraft({
        dueDay: cfg.dueDay || 5,
        pixKey: cfg.pixKey ?? '',
        pixRecipientName: cfg.pixRecipientName ?? '',
        pixBankName: cfg.pixBankName ?? '',
        pixInstructions: cfg.pixInstructions ?? '',
      });
      setAuditLogs(logs);
    } catch {
      showToast('Erro ao carregar financeiro global.', 'error');
    } finally {
      setLoading(false);
    }
  }, [referenceMonth, userProfile, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const poloMap = useMemo(() => new Map(polos.map((p) => [p.id, p.name])), [polos]);
  const poloObjMap = useMemo(() => new Map(polos.map((p) => [p.id, p])), [polos]);
  const defaultPlan = useMemo(
    () => plans.find((p) => p.isDefault) ?? plans[0] ?? null,
    [plans],
  );

  const payingMembers = useMemo<MemberTarget[]>(() => {
    const studentByUid = new Map<string, Student>();
    for (const s of students) {
      if (s.uid) studentByUid.set(s.uid, s);
      studentByUid.set(s.id, s);
    }
    const list: MemberTarget[] = [];
    const seen = new Set<string>();
    const userUidSet = new Set(users.map((u) => u.uid));

    for (const u of users) {
      if (!u.active || !isPayingRole(u.role)) continue;
      const linked = studentByUid.get(u.uid) ?? null;
      if (u.role === 'aluno' && !linked) continue;
      if (linked && linked.status !== 'ativo') continue;
      seen.add(u.uid);
      const poloId = linked?.poloId || u.poloIds[0] || 'matriz';
      const poloExempt = Boolean(poloObjMap.get(poloId)?.isBillingExempt);
      list.push({
        uid: u.uid,
        studentId: linked?.id ?? null,
        name: linked?.fullName || u.name,
        role: u.role,
        poloId,
        billingExempt: Boolean(u.billingExempt || linked?.billingExempt || poloExempt),
      });
    }

    for (const s of students) {
      if (s.status !== 'ativo') continue;
      if (isStaffOnlyRole(s.memberRole)) continue;
      const key = s.uid || s.id;
      if (seen.has(key) || userUidSet.has(key)) continue;
      seen.add(key);
      const poloId = s.poloId || 'matriz';
      const poloExempt = Boolean(poloObjMap.get(poloId)?.isBillingExempt);
      list.push({
        uid: s.uid ?? null,
        studentId: s.id,
        name: s.fullName,
        role: 'aluno',
        poloId,
        billingExempt: Boolean(s.billingExempt || poloExempt),
      });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [users, students, poloObjMap]);

  const memberByKey = useMemo(() => {
    const map = new Map<string, MemberTarget>();
    for (const m of payingMembers) {
      if (m.uid) map.set(m.uid, m);
      if (m.studentId) map.set(m.studentId, m);
    }
    return map;
  }, [payingMembers]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (poloFilter !== 'all' && p.poloId !== poloFilter) return false;
      if (roleFilter !== 'all' && (p.payerRole ?? 'aluno') !== roleFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      return true;
    });
  }, [payments, poloFilter, roleFilter, statusFilter]);

  const reportedPixPayments = useMemo(
    () =>
      payments.filter(
        (p) => Boolean(p.pixReportedAt) && p.status !== 'pago',
      ),
    [payments],
  );

  const totals = useMemo(() => {
    const paidList = filteredPayments.filter((p) => p.status === 'pago');
    const paidGross = paidList.reduce((a, b) => a + b.amount, 0);
    const pending = filteredPayments
      .filter((p) => p.status === 'pendente')
      .reduce((a, b) => a + b.amount, 0);
    const overdue = filteredPayments
      .filter((p) => p.status === 'atrasado')
      .reduce((a, b) => a + b.amount, 0);
    return {
      paidGross,
      pending,
      overdue,
      pixNotificationsCount: reportedPixPayments.length,
    };
  }, [filteredPayments, reportedPixPayments.length]);

  const pendingSettlements = useMemo(
    () => payments.filter((p) => p.cashSettlementStatus === 'pendente_repasse'),
    [payments],
  );

  const scholarshipMembers = useMemo(
    () => payingMembers.filter((m) => m.billingExempt),
    [payingMembers],
  );

  const membersWithoutInvoiceThisMonth = useMemo(() => {
    const keysWithInvoice = new Set(
      payments
        .filter((p) => p.referenceMonth === referenceMonth)
        .flatMap((p) => [p.payerKey, p.payerUid, p.studentId].filter(Boolean) as string[]),
    );
    return payingMembers.filter((m) => {
      if (m.billingExempt) return false;
      if (m.uid && keysWithInvoice.has(m.uid)) return false;
      if (m.studentId && keysWithInvoice.has(m.studentId)) return false;
      if (poloFilter !== 'all' && m.poloId !== poloFilter) return false;
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      return true;
    });
  }, [payingMembers, payments, referenceMonth, poloFilter, roleFilter]);

  const handleGenerateAll = async () => {
    if (!defaultPlan) {
      showToast('Crie ao menos 1 plano padrão antes de gerar cobranças.', 'error');
      return;
    }
    setBusyAction(true);
    try {
      const { createdCount } = await generateMonthlyInvoicesForAllPayers({
        users,
        students,
        existingPayments: payments,
        referenceMonth,
        plans,
        defaultPlan,
        polos,
        graceUntilDay: settings.graceUntilDay,
      });
      showToast(
        createdCount > 0
          ? `${createdCount} mensalidades geradas (alunos, monitores, professores e dev).`
          : 'Todos os pagantes ativos elegíveis já possuem cobrança neste mês.',
        'success',
      );
      await loadData();
    } catch {
      showToast('Erro ao gerar mensalidades.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSyncOverdue = async () => {
    setBusyAction(true);
    try {
      const [updated, archived] = await Promise.all([
        syncOverduePayments(payments),
        archiveStaleUnpaidPayments(payments, getCurrentMonthString()),
      ]);
      showToast(
        `${updated} vencidas marcadas como atrasadas • ${archived} antigas arquivadas.`,
        'info',
      );
      await loadData();
    } catch {
      showToast('Erro ao sincronizar vencimentos.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecordPayment = async (values: RecordPaymentValues) => {
    if (!selectedPayment) return;
    try {
      await recordPayment({
        payment: selectedPayment,
        amount: values.amount,
        method: values.method,
        paidAtDate: values.paidAtDate,
        actor: userProfile,
      });
      showToast('Pagamento confirmado e baixa registrada!', 'success');
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao confirmar pagamento.', 'error');
    }
  };

  const handleConfirmPixNotification = async (payment: Payment) => {
    if (!userProfile) return;
    setBusyAction(true);
    try {
      await confirmPixPaymentByAdmin({ payment, adminActor: userProfile });
      showToast(`Baixa Pix de ${payment.studentName} confirmada!`, 'success');
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao dar baixa no Pix.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDismissPixNotification = async (payment: Payment) => {
    if (!userProfile) return;
    if (!window.confirm(`Descartar o aviso de Pix de ${payment.studentName} sem dar baixa?`)) {
      return;
    }
    setBusyAction(true);
    try {
      await dismissPixReportByAdmin({ payment, adminActor: userProfile });
      showToast('Aviso de Pix descartado.', 'info');
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao descartar aviso.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleMarkPending = async (payment: Payment) => {
    try {
      await updatePaymentStatus({ payment, status: 'pendente', actor: userProfile });
      showToast('Status alterado para Pendente.', 'info');
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao alterar status.', 'error');
    }
  };

  const handleSavePlan = async (values: PlanFormValues) => {
    if (!userProfile) return;
    try {
      if (editingPlan) {
        await updatePlan(editingPlan, values, userProfile);
        showToast('Plano atualizado com sucesso!', 'success');
      } else {
        await createPlan(values, userProfile);
        showToast('Novo plano criado com sucesso!', 'success');
      }
      await loadData();
    } catch {
      showToast('Erro ao salvar plano.', 'error');
    }
  };

  const handleConfirmCash = async (values: CashPaymentFormValues) => {
    if (!userProfile || !cashTarget) return;
    try {
      await recordCashPayment({
        actor: userProfile,
        targetUid: cashTarget.uid,
        targetStudentId: cashTarget.studentId,
        targetName: cashTarget.name,
        targetRole: cashTarget.role,
        targetPoloId: cashTarget.poloId,
        referenceMonth: values.referenceMonth,
        amount: values.amount,
        notes: values.notes,
        planId: defaultPlan?.id,
        planName: defaultPlan?.name,
        graceUntilDay: settings.graceUntilDay,
      });
      showToast('Pagamento em dinheiro registrado!', 'success');
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao registrar pagamento.', 'error');
    }
  };

  const handleToggleScholarship = async (target: MemberTarget, grant: boolean) => {
    if (!userProfile) return;
    const message = grant
      ? `Conceder bolsa (isenção de mensalidade) para ${target.name}?`
      : `Remover bolsa de ${target.name}?`;
    if (!window.confirm(message)) return;
    try {
      await toggleMemberScholarship({
        actor: userProfile,
        targetUid: target.uid,
        targetStudentId: target.studentId,
        targetName: target.name,
        targetRole: target.role,
        targetPoloId: target.poloId,
        grant,
      });
      showToast(
        grant ? `${target.name} marcado como Bolsista!` : `Bolsa de ${target.name} revogada.`,
        grant ? 'success' : 'info',
      );
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao atualizar bolsa.', 'error');
    }
  };

  const handleConfirmSettlement = async (payment: Payment) => {
    if (!userProfile) return;
    try {
      await confirmCashSettlement({ payment, adminActor: userProfile });
      showToast(`Repasse de ${formatBRL(payment.amount)} confirmado!`, 'success');
      await loadData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao confirmar repasse.', 'error');
    }
  };

  const handleSaveSettings = async () => {
    if (!userProfile) return;
    setBusyAction(true);
    try {
      await saveBillingSettings(settingsDraft, userProfile, defaultPlan?.id ?? null);
      showToast('Chave Pix e configurações salvas!', 'success');
      await loadData();
    } catch {
      showToast('Erro ao salvar configurações.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <AppShell
      title="Financeiro Global — Centralizado no Admin"
      subtitle={`Somente o Administrador dá baixa • Competência ${formatMonthBR(referenceMonth)}`}
      actions={
        tab !== 'minha' ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleSyncOverdue()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" />
              Atualizar Atrasos
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleGenerateAll()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              Gerar Mensalidades ({defaultPlan ? formatBRL(defaultPlan.amount) : 'Plano'})
            </button>
          </div>
        ) : undefined
      }
    >
      {/* Abas */}
      <div className="mb-5 flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs">
        {(
          [
            {
              id: 'cobrancas',
              label:
                reportedPixPayments.length > 0
                  ? `Cobranças & Pix (${reportedPixPayments.length})`
                  : 'Cobranças',
              icon: CreditCard,
            },
            { id: 'planos', label: `Planos (${plans.length})`, icon: Wallet },
            {
              id: 'bolsistas',
              label: `Bolsistas (${scholarshipMembers.length})`,
              icon: Award,
            },
            { id: 'config', label: 'Chave Pix & Regras', icon: Settings },
            ...(showMySubscriptionTab
              ? [{ id: 'minha' as const, label: 'Minha Mensalidade', icon: Wallet }]
              : []),
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTabSelect(item.id)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:text-sm ${
                active
                  ? 'bg-[#0F172A] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'minha' && showMySubscriptionTab ? (
        <MySubscriptionPage embedded />
      ) : loading ? (
        <div className="space-y-5">
          <KpiGridSkeleton count={4} />
          <CardSkeleton rows={4} />
        </div>
      ) : tab === 'cobrancas' ? (
        <div className="space-y-6">
          {/* Notificações de Pagamento Pix informadas pelos alunos/membros */}
          {reportedPixPayments.length > 0 ? (
            <section className="rounded-2xl border border-blue-300 bg-blue-50/70 p-5 shadow-2xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                    <BellRing className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-blue-950">
                      Pagamentos Pix Informados ({reportedPixPayments.length})
                    </h2>
                    <p className="text-xs text-blue-900">
                      Confira o valor na sua conta e clique em &ldquo;Confirmar Baixa Pix&rdquo;.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {reportedPixPayments.map((pay) => (
                  <div
                    key={pay.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-white px-4 py-3 text-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-slate-900">{pay.studentName}</p>
                        <RoleBadge role={pay.payerRole ?? 'aluno'} />
                        <span className="tabular-nums font-extrabold text-emerald-700">
                          {formatBRL(pay.amount)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Polo: {pay.poloId === 'matriz' ? 'Matriz' : poloMap.get(pay.poloId) ?? pay.poloId}{' '}
                        • Avisado em {formatDateTimeBR(pay.pixReportedAt)}
                        {pay.pixReportNote ? ` • Obs.: "${pay.pixReportNote}"` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleDismissPixNotification(pay)}
                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <XCircle className="h-3.5 w-3.5 text-slate-500" />
                        Dispensar
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleConfirmPixNotification(pay)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirmar Baixa Pix
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Filtros */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="month"
              value={referenceMonth}
              onChange={(e) => setReferenceMonth(e.target.value)}
              className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-800"
            />
            <select
              value={poloFilter}
              onChange={(e) => setPoloFilter(e.target.value)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              <option value="all">Todos os Polos com Mensalidade</option>
              <option value="matriz">Matriz / Sem Polo</option>
              {polos
                .filter((p) => !p.isBillingExempt)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              <option value="all">Todos os Cargos Pagantes</option>
              <option value="aluno">Alunos</option>
              <option value="monitor">Monitores</option>
              <option value="professor">Professores</option>
              <option value="developer">Desenvolvedor</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800"
            >
              <option value="all">Todos os Status</option>
              <option value="pago">Pago</option>
              <option value="pendente">Pendente</option>
              <option value="atrasado">Atrasado</option>
              <option value="dispensado_inativo">Dispensado</option>
              <option value="estornado">Estornado</option>
            </select>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Total Recebido"
              value={formatBRL(totals.paidGross)}
              hint="Baixas confirmadas pelo Admin"
              icon={CheckCircle2}
              tone="emerald"
            />
            <StatCard
              label="A Receber (Pendente)"
              value={formatBRL(totals.pending)}
              icon={CreditCard}
              tone="amber"
            />
            <StatCard
              label="Em Atraso"
              value={formatBRL(totals.overdue)}
              icon={ShieldAlert}
              tone="crimson"
            />
            <StatCard
              label="Avisos de Pix Aguardando"
              value={String(totals.pixNotificationsCount)}
              hint="Pagamentos informados pelos alunos"
              icon={BellRing}
            />
          </div>

          {filteredPayments.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="Nenhuma cobrança neste filtro"
              description="Clique em 'Gerar Mensalidades' para criar as faturas de todos os cargos ativos."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                    <tr>
                      <th className="px-5 py-3">Membro / Cargo</th>
                      <th className="px-4 py-3">Polo</th>
                      <th className="px-4 py-3">Vencimento</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayments.map((pay) => {
                      const target =
                        memberByKey.get(pay.payerUid || pay.studentId) ?? {
                          uid: pay.payerUid ?? pay.studentUid ?? null,
                          studentId: pay.studentId || null,
                          name: pay.studentName,
                          role: (pay.payerRole ?? 'aluno') as PayingRole,
                          poloId: pay.poloId,
                          billingExempt: false,
                        };
                      return (
                        <tr key={pay.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3.5">
                            <p className="font-bold text-slate-900">{pay.studentName}</p>
                            <div className="mt-1 flex items-center gap-2">
                              <RoleBadge role={pay.payerRole ?? 'aluno'} />
                              {pay.planNameSnapshot ? (
                                <span className="text-[11px] text-slate-500">
                                  {pay.planNameSnapshot}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-slate-700">
                            {pay.poloId === 'matriz' ? 'Matriz' : poloMap.get(pay.poloId) ?? pay.poloId}
                          </td>
                          <td className="tabular-nums px-4 py-3.5 text-slate-600">
                            {formatDateBR(pay.dueDate)}
                          </td>
                          <td className="tabular-nums px-4 py-3.5 text-right">
                            <p className="font-bold text-slate-900">{formatBRL(pay.amount)}</p>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <PaymentStatusBadge status={pay.status} />
                              {pay.method ? (
                                <span className="text-xs text-slate-500">
                                  ({PAYMENT_METHOD_LABELS[pay.method]})
                                </span>
                              ) : null}
                              {pay.pixReportedAt && pay.status !== 'pago' ? (
                                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-900">
                                  Pix informado
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {pay.status !== 'pago' ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedPayment(pay)}
                                  className="min-h-8 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                                >
                                  Dar Baixa
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleMarkPending(pay)}
                                  className="min-h-8 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                                >
                                  Reabrir
                                </button>
                              )}
                              {target.billingExempt ? (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleScholarship(target, false)}
                                  className="min-h-8 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  Revogar Bolsa
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleScholarship(target, true)}
                                  className="min-h-8 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                                >
                                  Dar Bolsa
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Membros ativos sem fatura no mês */}
          {membersWithoutInvoiceThisMonth.length > 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-3 flex items-center gap-2">
                <Users className="h-4.5 w-4.5 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Membros Pagantes sem Fatura em {formatMonthBR(referenceMonth)} (
                  {membersWithoutInvoiceThisMonth.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {membersWithoutInvoiceThisMonth.map((m) => (
                  <div
                    key={m.uid || m.studentId || m.name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-900">{m.name}</p>
                      <div className="mt-0.5 flex items-center gap-2">
                        <RoleBadge role={m.role} />
                        <span className="text-slate-500">
                          {m.poloId === 'matriz' ? 'Matriz' : poloMap.get(m.poloId) ?? m.poloId}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCashTarget(m)}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-700"
                      >
                        Dar Baixa
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleScholarship(m, true)}
                        className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        Dar Bolsa
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : tab === 'planos' ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Catálogo de Planos IFPJJ</h2>
              <p className="text-xs text-slate-500">
                Administrador e Desenvolvedor podem ajustar o valor do plano padrão ou criar novos
                planos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingPlan(null);
                setPlanModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
            >
              <Plus className="h-4 w-4" />
              Novo Plano
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-2xs ${
                  plan.isDefault ? 'border-[#C81E1E]/40 ring-1 ring-[#C81E1E]/20' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">{plan.name}</h3>
                      <p className="text-xs text-slate-500">
                        {PLAN_INTERVAL_LABELS[plan.interval]} • Vencimento dia {settings.dueDay}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      {plan.isDefault ? (
                        <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-bold text-[#C81E1E]">
                          Plano Padrão
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          plan.active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {plan.active ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                  </div>

                  <p className="tabular-nums mt-4 text-3xl font-black text-slate-900">
                    {formatBRL(plan.amount)}
                  </p>
                  {plan.description ? (
                    <p className="mt-2 text-xs text-slate-600">{plan.description}</p>
                  ) : null}
                  <p className="mt-3 text-[11px] text-slate-500">
                    Abrangência:{' '}
                    {plan.poloIds.length === 0
                      ? 'Todos os polos e cargos pagantes'
                      : plan.poloIds.map((id) => poloMap.get(id) ?? id).join(', ')}
                  </p>
                </div>

                <div className="mt-5 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlan(plan);
                      setPlanModalOpen(true);
                    }}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar Valor / Configurações
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : tab === 'bolsistas' ? (
        <div className="space-y-6">
          {/* Bolsistas */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Membros Bolsistas / Isentos ({scholarshipMembers.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Não recebem cobrança mensal. Apenas Administrador ou Desenvolvedor concede ou
                  revoga a bolsa.
                </p>
              </div>
            </div>

            {scholarshipMembers.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Nenhum membro marcado como bolsista no momento.
              </p>
            ) : (
              <div className="space-y-2.5">
                {scholarshipMembers.map((m) => (
                  <div
                    key={m.uid || m.studentId || m.name}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/40 px-4 py-3 text-sm"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-slate-900">{m.name}</p>
                        <RoleBadge role={m.role} />
                      </div>
                      <p className="text-xs text-slate-600">
                        Polo: {m.poloId === 'matriz' ? 'Matriz' : poloMap.get(m.poloId) ?? m.poloId}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleScholarship(m, false)}
                      className="min-h-9 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50"
                    >
                      Revogar Bolsa
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Repasses legados caso ainda existam em aberto */}
          {pendingSettlements.length > 0 ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Repasses Anteriores Pendentes ({pendingSettlements.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Recebimentos anteriores lançados antes da centralização exclusiva no Admin.
                  </p>
                </div>
              </div>
              <div className="space-y-2.5">
                {pendingSettlements.map((pay) => (
                  <div
                    key={pay.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/40 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {pay.studentName} • {formatBRL(pay.amount)}
                      </p>
                      <p className="text-xs text-slate-600">
                        Polo: {poloMap.get(pay.poloId) ?? pay.poloId} • Recebido por{' '}
                        <strong>{pay.receivedByName ?? 'Professor'}</strong> em{' '}
                        {formatDateBR(pay.paidAt)}
                        {pay.notes ? ` — "${pay.notes}"` : ''}
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-amber-800">
                        Status: {CASH_SETTLEMENT_LABELS[pay.cashSettlementStatus ?? 'pendente_repasse']}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleConfirmSettlement(pay)}
                      className="min-h-10 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      Confirmar Repasse Recebido
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Configuração da Chave Pix e Vencimento */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Chave Pix e Vencimento das Mensalidades
                </h2>
                <p className="text-xs text-slate-500">
                  Os alunos copiam esta chave Pix no aplicativo, realizam o pagamento e enviam a
                  notificação para você confirmar a baixa aqui no painel.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Chave Pix (CPF, CNPJ, E-mail, Telefone ou Aleatória)
                </label>
                <input
                  type="text"
                  value={settingsDraft.pixKey}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, pixKey: e.target.value }))
                  }
                  placeholder="Ex: 00.000.000/0001-00 ou financeiro@ifpjj.com.br"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nome do Favorecido / Titular
                </label>
                <input
                  type="text"
                  value={settingsDraft.pixRecipientName}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, pixRecipientName: e.target.value }))
                  }
                  placeholder="Ex: Instituto Fernando Pires Jiu-Jitsu"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Banco / Instituição (opcional)
                </label>
                <input
                  type="text"
                  value={settingsDraft.pixBankName}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, pixBankName: e.target.value }))
                  }
                  placeholder="Ex: Nubank, Mercado Pago, Banco do Brasil"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Dia do Vencimento
                </label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={settingsDraft.dueDay}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, dueDay: Number(e.target.value) || 5 }))
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Instruções adicionais aos alunos (opcional)
                </label>
                <input
                  type="text"
                  value={settingsDraft.pixInstructions}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, pixInstructions: e.target.value }))
                  }
                  placeholder="Ex: Coloque o nome completo na descrição do Pix."
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-900"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleSaveSettings()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2 text-sm font-bold text-white hover:bg-[#9B1C1C]"
              >
                Salvar Chave Pix e Regras
              </button>
            </div>
          </section>

          {/* Auditoria */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="mb-3 flex items-center gap-2">
              <History className="h-4.5 w-4.5 text-slate-700" />
              <h2 className="text-base font-bold text-slate-900">
                Auditoria de Alterações Financeiras ({auditLogs.length})
              </h2>
            </div>
            {auditLogs.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                Nenhuma ação auditada registrada ainda.
              </p>
            ) : (
              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{log.action}</span>{' '}
                      <span className="text-slate-600">
                        por <strong>{log.actorName}</strong> ({ROLE_LABELS[log.actorRole]})
                        {log.targetName ? ` → ${log.targetName}` : ''}
                      </span>
                    </div>
                    <span className="tabular-nums text-[11px] text-slate-500">
                      {formatDateTimeBR(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <RecordPaymentModal
        open={Boolean(selectedPayment)}
        onClose={() => setSelectedPayment(null)}
        payment={selectedPayment}
        onConfirm={handleRecordPayment}
      />

      <PlanFormModal
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        plan={editingPlan}
        polos={polos}
        onSave={handleSavePlan}
      />

      <CashPaymentModal
        open={Boolean(cashTarget)}
        onClose={() => setCashTarget(null)}
        memberName={cashTarget?.name ?? ''}
        defaultAmount={
          poloObjMap.get(cashTarget?.poloId ?? '')?.monthlyFee ||
          defaultPlan?.amount ||
          180
        }
        defaultMonth={referenceMonth}
        onConfirm={handleConfirmCash}
      />
    </AppShell>
  );
}
