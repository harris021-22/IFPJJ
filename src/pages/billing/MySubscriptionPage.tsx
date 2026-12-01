import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Info,
  QrCode,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { BILLING_MODE_LABELS, PAYMENT_METHOD_LABELS, PLAN_INTERVAL_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  evaluateMemberCheckInAccess,
  getBrasiliaDateParts,
  isPayingRole,
} from '../../lib/billing';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatMonthBR } from '../../lib/dates';
import {
  callCancelMemberSubscription,
  callCreateCardSubscription,
  callCreatePixPayment,
} from '../../lib/firebase';
import {
  DEFAULT_BILLING_SETTINGS,
  subscribeBillingSettings,
  subscribeMemberSubscription,
  subscribePlans,
} from '../../services/billing';
import { listMemberPayments } from '../../services/payments';
import type { BillingSettings, Payment, Plan, Subscription } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { CheckInAccessBanner } from '../../components/payments/CheckInAccessBanner';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';

interface ActivePixState {
  paymentId: string;
  qrCodeBase64: string;
  copyPaste: string;
  expiresAtIso: string | null;
  referenceMonth: string;
}

export function MySubscriptionPage() {
  const { user, userProfile, studentProfile } = useAuth();
  const { showToast } = useToast();

  const [settings, setSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const [creatingPix, setCreatingPix] = useState(false);
  const [creatingCard, setCreatingCard] = useState(false);
  const [cancellingSub, setCancellingSub] = useState(false);
  const [pixModal, setPixModal] = useState<ActivePixState | null>(null);

  const currentMonth = getBrasiliaDateParts().yyyyMm;

  const loadPayments = useCallback(async () => {
    if (!userProfile) return;
    try {
      const payerKey = studentProfile?.id || userProfile.uid;
      const list = await listMemberPayments(payerKey, { payerUid: userProfile.uid });
      setPayments(list);
    } catch {
      // Silencia erro transitório
    } finally {
      setLoading(false);
    }
  }, [userProfile, studentProfile?.id]);

  useEffect(() => {
    if (!userProfile) return;
    setLoading(true);
    const unsubSettings = subscribeBillingSettings((s) => setSettings(s));
    const unsubPlans = subscribePlans((all) => {
      const myPoloId = studentProfile?.poloId || userProfile.poloIds[0] || '';
      const activeForMe = all.filter(
        (p) =>
          p.active &&
          (p.poloIds.length === 0 || (myPoloId && p.poloIds.includes(myPoloId))),
      );
      setPlans(activeForMe);
      setSelectedPlanId((prev) => {
        if (prev && activeForMe.some((p) => p.id === prev)) return prev;
        if (userProfile.planId && activeForMe.some((p) => p.id === userProfile.planId)) {
          return userProfile.planId;
        }
        return (activeForMe.find((p) => p.isDefault) ?? activeForMe[0])?.id ?? '';
      });
    });
    const unsubSub = subscribeMemberSubscription(userProfile.uid, (sub) => {
      setSubscription(sub);
    });
    void loadPayments();

    return () => {
      unsubSettings();
      unsubPlans();
      unsubSub();
    };
  }, [userProfile, studentProfile?.poloId, loadPayments]);

  const accessEval = useMemo(
    () =>
      evaluateMemberCheckInAccess({
        userProfile,
        studentProfile,
        billingSettings: settings,
      }),
    [userProfile, studentProfile, settings],
  );

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null,
    [plans, selectedPlanId],
  );

  const currentMonthPayment = useMemo(
    () => payments.find((p) => p.referenceMonth === currentMonth) ?? null,
    [payments, currentMonth],
  );

  // Atualiza automaticamente a lista de faturas se o status do usuário mudar para pago enquanto modal Pix está aberto
  useEffect(() => {
    if (pixModal && userProfile?.paymentStatus === 'pago') {
      setPixModal(null);
      showToast('Pagamento Pix confirmado! Seu check-in foi liberado.', 'success');
      void loadPayments();
    }
  }, [pixModal, userProfile?.paymentStatus, loadPayments, showToast]);

  if (!userProfile) return null;

  const isExempt = !isPayingRole(userProfile.role) || Boolean(userProfile.billingExempt);
  const dueDay = settings.dueDay || BILLING_DUE_DAY;
  const graceDay = settings.graceUntilDay || BILLING_GRACE_UNTIL_DAY;

  const handleGeneratePix = async (referenceMonth = currentMonth) => {
    if (!settings.gatewayConnected) {
      showToast(
        'Pagamento online via Mercado Pago em ativação pelo Administrador. Por enquanto, regularize com seu Professor ou Administrador.',
        'info',
      );
      return;
    }
    if (!selectedPlan) {
      showToast('Nenhum plano ativo disponível no momento.', 'error');
      return;
    }
    setCreatingPix(true);
    try {
      const res = await callCreatePixPayment({
        planId: selectedPlan.id,
        referenceMonth,
      });
      setPixModal({
        paymentId: res.paymentId,
        qrCodeBase64: res.qrCodeBase64,
        copyPaste: res.copyPaste,
        expiresAtIso: res.expiresAtIso,
        referenceMonth,
      });
      await loadPayments();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao gerar Pix.', 'error');
    } finally {
      setCreatingPix(false);
    }
  };

  const handleStartCardSubscription = async () => {
    if (!settings.gatewayConnected) {
      showToast(
        'Pagamento online via Mercado Pago em ativação pelo Administrador. Por enquanto, regularize com seu Professor ou Administrador.',
        'info',
      );
      return;
    }
    if (!selectedPlan) {
      showToast('Nenhum plano ativo disponível no momento.', 'error');
      return;
    }
    setCreatingCard(true);
    try {
      const res = await callCreateCardSubscription({
        planId: selectedPlan.id,
        referenceMonth: currentMonth,
      });
      if (res.initPoint) {
        window.open(res.initPoint, '_blank', 'noopener,noreferrer');
        showToast(
          'Redirecionado para autorizar a assinatura no Mercado Pago. Após concluir, seu acesso será atualizado automaticamente.',
          'info',
        );
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao iniciar assinatura no cartão.',
        'error',
      );
    } finally {
      setCreatingCard(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!user) return;
    if (!window.confirm('Deseja cancelar sua cobrança automática no cartão?')) return;
    setCancellingSub(true);
    try {
      await callCancelMemberSubscription({
        targetUid: user.uid,
        reason: 'Cancelamento solicitado pelo próprio membro.',
      });
      showToast('Assinatura recorrente cancelada. Você pode pagar via Pix mensalmente.', 'info');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao cancelar assinatura.', 'error');
    } finally {
      setCancellingSub(false);
    }
  };

  const handleCopyPix = async () => {
    if (!pixModal?.copyPaste) return;
    try {
      await navigator.clipboard.writeText(pixModal.copyPaste);
      showToast('Código Pix Copia e Cola copiado!', 'success');
    } catch {
      showToast('Não foi possível copiar automaticamente. Selecione e copie o código.', 'info');
    }
  };

  return (
    <AppShell
      title="Minha Mensalidade"
      subtitle="Acompanhe seu plano, vencimento (dia 5) e pague via Pix ou Cartão Recorrente"
      actions={
        <button
          type="button"
          onClick={() => void loadPayments()}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Atualizar
        </button>
      }
    >
      <div className="space-y-6">
        <CheckInAccessBanner evaluation={accessEval} compact />

        {!settings.gatewayConnected && !isExempt ? (
          <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <div>
              <p className="font-bold text-slate-900">
                Pagamento online (Mercado Pago) aguardando ativação pelo Administrador
              </p>
              <p className="mt-0.5">
                Enquanto as credenciais do Mercado Pago não estiverem conectadas, pagamentos
                presenciais em dinheiro continuam sendo lançados diretamente pelo seu Professor ou
                Administrador.
              </p>
            </div>
          </div>
        ) : null}

        {/* Card principal de situação */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-[#0F172A] p-5 text-white lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold tracking-wide text-slate-400 uppercase">
                  Situação Atual do Acesso
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  {isExempt ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-200">
                      <ShieldCheck className="h-4 w-4" />
                      {userProfile.role === 'admin' ? 'Administrador (Isento)' : 'Bolsista (Isento)'}
                    </span>
                  ) : accessEval.allowed ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-sm font-bold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      Check-in Liberado
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/20 px-3 py-1 text-sm font-bold text-red-300">
                      <XCircle className="h-4 w-4" />
                      Check-in Bloqueado
                    </span>
                  )}
                  <PaymentStatusBadge
                    status={userProfile.paymentStatus ?? studentProfile?.paymentStatus ?? 'pendente'}
                  />
                </div>
              </div>

              {selectedPlan ? (
                <div className="rounded-xl bg-slate-800/80 px-4 py-2.5 text-right">
                  <p className="text-[11px] font-semibold text-slate-400 uppercase">
                    {selectedPlan.name}
                  </p>
                  <p className="tabular-nums text-xl font-extrabold text-white">
                    {formatBRL(selectedPlan.amount)}
                    <span className="text-xs font-medium text-slate-400">
                      /{PLAN_INTERVAL_LABELS[selectedPlan.interval].toLowerCase()}
                    </span>
                  </p>
                </div>
              ) : null}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-800/60 p-3">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Vencimento</p>
                <p className="tabular-nums mt-1 text-sm font-bold text-white">
                  Todo dia {dueDay}
                </p>
                <p className="text-[11px] text-slate-400">Tolerância até dia {graceDay}</p>
              </div>
              <div className="rounded-xl bg-slate-800/60 p-3">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Acesso Válido Até</p>
                <p className="tabular-nums mt-1 text-sm font-bold text-white">
                  {isExempt
                    ? 'Ilimitado'
                    : accessEval.accessValidUntil
                      ? formatDateBR(accessEval.accessValidUntil)
                      : 'Pendente'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-800/60 p-3">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Modalidade</p>
                <p className="mt-1 text-sm font-bold text-white">
                  {BILLING_MODE_LABELS[
                    userProfile.billingMode ?? studentProfile?.billingMode ?? 'mp_mensal_pix'
                  ]}
                </p>
              </div>
            </div>
          </div>

          {/* Card de Pagamento / Assinatura */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h2 className="text-base font-bold text-slate-900">Pagar ou Assinar</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Escolha entre cobrança automática no cartão ou Pix mensal.
            </p>

            {isExempt ? (
              <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900">
                Sua conta possui isenção ativa
                {userProfile.scholarshipReason ? `: "${userProfile.scholarshipReason}"` : '.'}
              </div>
            ) : plans.length === 0 ? (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                Nenhum plano ativo cadastrado pelo Administrador ainda.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {plans.length > 1 ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Selecionar Plano
                    </label>
                    <select
                      value={selectedPlan?.id ?? ''}
                      onChange={(e) => setSelectedPlanId(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                    >
                      {plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} — {formatBRL(plan.amount)}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {settings.allowMonthlyPix ? (
                  <button
                    type="button"
                    disabled={
                      !settings.gatewayConnected ||
                      creatingPix ||
                      currentMonthPayment?.status === 'pago'
                    }
                    onClick={() => void handleGeneratePix(currentMonth)}
                    className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <QrCode className="h-4 w-4" />
                    {currentMonthPayment?.status === 'pago'
                      ? `Mês ${formatMonthBR(currentMonth)} já pago`
                      : !settings.gatewayConnected
                        ? 'Pix Online (Em ativação)'
                        : creatingPix
                          ? 'Gerando Pix...'
                          : `Pagar ${formatMonthBR(currentMonth)} via Pix`}
                  </button>
                ) : null}

                {settings.allowRecurringCard ? (
                  subscription?.status === 'ativa' ? (
                    <button
                      type="button"
                      disabled={cancellingSub}
                      onClick={() => void handleCancelSubscription()}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                      {cancellingSub ? 'Cancelando...' : 'Cancelar Assinatura no Cartão'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!settings.gatewayConnected || creatingCard}
                      onClick={() => void handleStartCardSubscription()}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <CreditCard className="h-4 w-4" />
                      {!settings.gatewayConnected
                        ? 'Cartão Recorrente (Em ativação)'
                        : creatingCard
                          ? 'Conectando...'
                          : 'Assinar no Cartão (Todo dia 5)'}
                      <ExternalLink className="h-3.5 w-3.5 opacity-80" />
                    </button>
                  )
                ) : null}
              </div>
            )}
          </div>
        </div>

        {/* Histórico de Faturas */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-slate-700" />
              <h2 className="text-base font-bold text-slate-900">Histórico de Mensalidades</h2>
            </div>
            <span className="tabular-nums text-xs font-semibold text-slate-500">
              {payments.length} registro{payments.length === 1 ? '' : 's'}
            </span>
          </div>

          {loading ? (
            <CardSkeleton rows={3} />
          ) : payments.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="Nenhuma fatura gerada ainda"
              description="Quando sua cobrança mensal for gerada (ou paga via Pix/dinheiro), ela aparecerá aqui."
            />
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
                      {pay.planNameSnapshot ? (
                        <span className="ml-2 text-xs font-medium text-slate-500">
                          • {pay.planNameSnapshot}
                        </span>
                      ) : null}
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
                    {(pay.status === 'pendente' || pay.status === 'atrasado') &&
                    settings.allowMonthlyPix &&
                    settings.gatewayConnected &&
                    !isExempt ? (
                      <button
                        type="button"
                        disabled={creatingPix}
                        onClick={() => void handleGeneratePix(pay.referenceMonth)}
                        className="min-h-9 rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#9B1C1C]"
                      >
                        Pagar Pix
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Modal Pix */}
      <Modal
        open={Boolean(pixModal)}
        onClose={() => setPixModal(null)}
        title="Pagamento via Pix — Mercado Pago"
        subtitle={
          pixModal ? `Referência ${formatMonthBR(pixModal.referenceMonth)} • Baixa automática` : ''
        }
        size="md"
      >
        {pixModal ? (
          <div className="space-y-4 text-center">
            {pixModal.qrCodeBase64 ? (
              <img
                src={`data:image/png;base64,${pixModal.qrCodeBase64}`}
                alt="QR Code Pix"
                className="mx-auto h-56 w-56 rounded-xl border border-slate-200 bg-white p-2"
              />
            ) : null}

            <div className="text-left">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Pix Copia e Cola
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={pixModal.copyPaste}
                  className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyPix()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Copy className="h-4 w-4" />
                  Copiar
                </button>
              </div>
            </div>

            <p className="rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
              Assim que você concluir o pagamento no banco, esta tela confirmará automaticamente e
              seu check-in será liberado em poucos segundos.
            </p>
          </div>
        ) : null}
      </Modal>
    </AppShell>
  );
}
