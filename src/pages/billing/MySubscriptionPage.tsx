import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Info,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { PAYMENT_METHOD_LABELS, PLAN_INTERVAL_LABELS } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import {
  BILLING_DUE_DAY,
  getBrasiliaDateParts,
  isPayingRole,
} from '../../lib/billing';
import { formatBRL } from '../../lib/currency';
import { formatDateBR, formatDateTimeBR, formatMonthBR } from '../../lib/dates';
import {
  DEFAULT_BILLING_SETTINGS,
  reportMemberPixPayment,
  subscribeBillingSettings,
  subscribePlans,
} from '../../services/billing';
import { listMemberPayments } from '../../services/payments';
import { getPolosByIds } from '../../services/polos';
import type { BillingSettings, Payment, Plan, Polo } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { getHomePathForRole } from '../../components/layout/ProtectedRoute';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';

export function MySubscriptionPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { userProfile, studentProfile, isPoloBillingExempt } = useAuth();
  const { showToast } = useToast();

  const [settings, setSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [memberPolo, setMemberPolo] = useState<Polo | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [pixNote, setPixNote] = useState('');
  const [reportingMonth, setReportingMonth] = useState<string | null>(null);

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
    void loadPayments();

    const myPoloId = studentProfile?.poloId || userProfile.poloIds[0] || '';
    if (myPoloId) {
      void getPolosByIds([myPoloId])
        .then((list) => setMemberPolo(list[0] ?? null))
        .catch(() => setMemberPolo(null));
    } else {
      setMemberPolo(null);
    }

    return () => {
      unsubSettings();
      unsubPlans();
    };
  }, [userProfile, studentProfile?.poloId, userProfile?.poloIds, loadPayments]);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? null,
    [plans, selectedPlanId],
  );

  const currentMonthPayment = useMemo(
    () => payments.find((p) => p.referenceMonth === currentMonth) ?? null,
    [payments, currentMonth],
  );

  if (!userProfile) return null;

  const isPoloExempt = Boolean(memberPolo?.isBillingExempt);
  if (isPoloBillingExempt || isPoloExempt) {
    return embedded ? null : <Navigate to={getHomePathForRole(userProfile.role)} replace />;
  }
  const isExempt =
    !isPayingRole(userProfile.role) || Boolean(userProfile.billingExempt) || isPoloExempt;
  const dueDay = settings.dueDay || BILLING_DUE_DAY;
  const configuredPixKey = (settings.pixKey ?? '').trim();
  const effectiveAmount =
    memberPolo?.monthlyFee !== undefined &&
    memberPolo.monthlyFee !== null &&
    memberPolo.monthlyFee > 0
      ? memberPolo.monthlyFee
      : selectedPlan?.amount ?? 180;
  const memberPaymentStatus =
    currentMonthPayment?.status ??
    userProfile.paymentStatus ??
    studentProfile?.paymentStatus ??
    'pendente';

  const handleCopyPixKey = async () => {
    if (!configuredPixKey) return;
    try {
      await navigator.clipboard.writeText(configuredPixKey);
      showToast('Chave Pix copiada!', 'success');
    } catch {
      showToast('Copie a chave Pix manualmente pelo campo exibido.', 'info');
    }
  };

  const handleNotifyAdminPix = async (targetMonth = currentMonth, existing?: Payment | null) => {
    if (!configuredPixKey) {
      showToast('O Administrador ainda não configurou a chave Pix.', 'info');
      return;
    }
    const amount = existing?.amount ?? effectiveAmount;
    setReportingMonth(targetMonth);
    try {
      await reportMemberPixPayment({
        user: userProfile,
        student: studentProfile,
        referenceMonth: targetMonth,
        amount,
        dueDay,
        planId: selectedPlan?.id ?? null,
        planName: selectedPlan?.name ?? null,
        existingPayment: existing ?? null,
        note: pixNote,
      });
      setPixNote('');
      showToast(
        'Notificação enviada ao Administrador! Aguarde a conferência e baixa do pagamento.',
        'success',
      );
      await loadPayments();
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao enviar aviso de pagamento.',
        'error',
      );
    } finally {
      setReportingMonth(null);
    }
  };

  const refreshButton = (
    <button
      type="button"
      onClick={() => void loadPayments()}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
    >
      <RefreshCw className="h-4 w-4" />
      Atualizar
    </button>
  );

  const content = (
    <div className="space-y-6">
        {/* Card principal de situação e Pix */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-[#0F172A] p-5 text-white">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold tracking-wide text-slate-400 uppercase">
                  Situação no Mês ({formatMonthBR(currentMonth)})
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  {isExempt ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-200">
                      <ShieldCheck className="h-4 w-4" />
                      {userProfile.role === 'admin' ? 'Administrador (Isento)' : 'Bolsista'}
                    </span>
                  ) : memberPaymentStatus === 'pago' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-sm font-bold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      Mensalidade Paga
                    </span>
                  ) : currentMonthPayment?.pixReportedAt ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/20 px-3 py-1 text-sm font-bold text-blue-200">
                      <Clock className="h-4 w-4" />
                      Pix Informado (Aguardando Baixa)
                    </span>
                  ) : (
                    <PaymentStatusBadge status={memberPaymentStatus} />
                  )}
                </div>
              </div>
            </div>

            {selectedPlan || memberPolo ? (
              <div className="mt-4 rounded-xl bg-slate-800/80 p-3.5">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">
                  {memberPolo && memberPolo.monthlyFee && memberPolo.monthlyFee > 0 && !isPoloExempt
                    ? `Mensalidade — ${memberPolo.name}`
                    : selectedPlan?.name ?? 'Mensalidade'}
                </p>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-white">
                  {isExempt
                    ? isPoloExempt
                      ? 'Polo Isento'
                      : 'Isento (Bolsista)'
                    : formatBRL(effectiveAmount)}
                  {!isExempt && selectedPlan ? (
                    <span className="text-xs font-medium text-slate-400">
                      /{PLAN_INTERVAL_LABELS[selectedPlan.interval].toLowerCase()}
                    </span>
                  ) : null}
                </p>
              </div>
            ) : null}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-800/60 p-3">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Vencimento</p>
                <p className="tabular-nums mt-1 text-sm font-bold text-white">
                  Todo dia {dueDay}
                </p>
              </div>
              <div className="rounded-xl bg-slate-800/60 p-3">
                <p className="text-[11px] font-semibold text-slate-400 uppercase">Baixa</p>
                <p className="mt-1 text-xs font-semibold text-slate-200">
                  Feita pelo Administrador
                </p>
              </div>
            </div>
          </div>

          {/* Card Chave Pix + Avisar Administrador */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-[#C81E1E]">
                <QrCode className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Pagar Mensalidade via Pix</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  1. Copie a chave Pix abaixo • 2. Faça a transferência no aplicativo do seu banco •
                  3. Clique em &ldquo;Já fiz o Pix&rdquo; para avisar o Administrador.
                </p>
              </div>
            </div>

            {isExempt ? (
              <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs font-medium text-blue-900">
                {isPoloExempt ? (
                  <>
                    O polo <strong>{memberPolo?.name}</strong> é{' '}
                    <strong>isento de mensalidade</strong> — você não precisa pagar mensalidade.
                  </>
                ) : (
                  <>
                    Você está marcado como <strong>Bolsista</strong> e não precisa pagar mensalidade.
                  </>
                )}
              </div>
            ) : currentMonthPayment?.status === 'pago' ? (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-900">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                Mensalidade de {formatMonthBR(currentMonth)} confirmada pelo Administrador!
              </div>
            ) : !configuredPixKey ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  A chave Pix ainda não foi cadastrada pelo Administrador. Entre em contato com a
                  administração da academia.
                </span>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {plans.length > 1 ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Plano selecionado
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

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <label className="mb-1.5 block text-xs font-bold text-slate-600 uppercase">
                    Chave Pix para Pagamento
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      readOnly
                      value={configuredPixKey}
                      onFocus={(e) => e.target.select()}
                      className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-900 select-all"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyPixKey()}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
                    >
                      <Copy className="h-4 w-4" />
                      Copiar Chave Pix
                    </button>
                  </div>

                  {settings.pixRecipientName || settings.pixBankName || settings.pixInstructions ? (
                    <div className="mt-3 space-y-1 border-t border-slate-200 pt-2.5 text-xs text-slate-700">
                      {settings.pixRecipientName ? (
                        <p>
                          <strong>Favorecido:</strong> {settings.pixRecipientName}
                        </p>
                      ) : null}
                      {settings.pixBankName ? (
                        <p>
                          <strong>Banco:</strong> {settings.pixBankName}
                        </p>
                      ) : null}
                      {settings.pixInstructions ? (
                        <p className="text-slate-600">{settings.pixInstructions}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {currentMonthPayment?.pixReportedAt ? (
                  <div className="rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-xs text-blue-950">
                    <p className="font-bold">
                      Aviso de pagamento enviado em {formatDateTimeBR(currentMonthPayment.pixReportedAt)}
                    </p>
                    <p className="mt-0.5 text-blue-900">
                      O Administrador recebeu sua notificação e dará baixa assim que confirmar o Pix.
                      {currentMonthPayment.pixReportNote
                        ? ` Observação enviada: "${currentMonthPayment.pixReportNote}"`
                        : ''}
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={pixNote}
                    onChange={(e) => setPixNote(e.target.value)}
                    placeholder="Observação opcional (ex.: nome do titular do Pix)"
                    maxLength={120}
                    className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={reportingMonth === currentMonth}
                    onClick={() => void handleNotifyAdminPix(currentMonth, currentMonthPayment)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
                  >
                    <Send className="h-4 w-4" />
                    {reportingMonth === currentMonth
                      ? 'Enviando...'
                      : currentMonthPayment?.pixReportedAt
                        ? 'Reenviar Aviso ao Admin'
                        : 'Já fiz o Pix — Avisar Admin'}
                  </button>
                </div>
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
              description="Quando sua cobrança mensal for gerada ou você informar um pagamento Pix, ela aparecerá aqui."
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
                      {pay.pixReportedAt && pay.status !== 'pago'
                        ? ` • Pix informado em ${formatDateTimeBR(pay.pixReportedAt)}`
                        : ''}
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
                    configuredPixKey &&
                    !isExempt &&
                    !pay.pixReportedAt ? (
                      <button
                        type="button"
                        disabled={reportingMonth === pay.referenceMonth}
                        onClick={() => void handleNotifyAdminPix(pay.referenceMonth, pay)}
                        className="min-h-9 rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
                      >
                        {reportingMonth === pay.referenceMonth ? 'Enviando...' : 'Avisar Pix Pago'}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        <div className="flex justify-end">{refreshButton}</div>
        {content}
      </div>
    );
  }

  return (
    <AppShell
      title="Minha Mensalidade"
      subtitle={`Copie a chave Pix para pagar e avise o Administrador • Vencimento todo dia ${dueDay}`}
      actions={refreshButton}
    >
      {content}
    </AppShell>
  );
}
