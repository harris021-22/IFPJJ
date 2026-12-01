import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { BRAND } from '../config/brand';
import {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  computeAccessValidUntilForPaidMonth,
  computeInitialAccessOnEnrollment,
  getMonthDueDate,
  getMonthGraceEndDateString,
  isPayingRole,
  PAYING_ROLES,
} from '../lib/billing';
import { getTodayDateString } from '../lib/dates';
import { callCancelMemberSubscription, db } from '../lib/firebase';
import type { BillingSettingsFormValues, PlanFormValues } from '../schemas/billing';
import type {
  AuditLog,
  BillingMode,
  BillingSettings,
  PayingRole,
  Payment,
  Plan,
  PlanInterval,
  Student,
  Subscription,
  SubscriptionStatus,
  UserProfile,
} from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  id: 'default',
  gateway: 'mercadopago',
  gatewayConnected: false,
  environment: 'sandbox',
  defaultPlanId: null,
  dueDay: BILLING_DUE_DAY,
  graceUntilDay: BILLING_GRACE_UNTIL_DAY,
  invoiceGenerationDay: 1,
  blockCheckInWhenOverdue: false,
  allowRecurringCard: true,
  allowMonthlyPix: true,
  allowProfessorCashAndScholarship: true,
};

function intervalToFrequency(interval: PlanInterval): number {
  switch (interval) {
    case 'quarterly':
      return 3;
    case 'semiannual':
      return 6;
    case 'annual':
      return 12;
    case 'monthly':
    default:
      return 1;
  }
}

function mapBillingSettings(data: Record<string, unknown> | undefined): BillingSettings {
  if (!data) return DEFAULT_BILLING_SETTINGS;
  return {
    id: 'default',
    gateway: 'mercadopago',
    gatewayConnected: Boolean(data.gatewayConnected ?? false),
    environment: data.environment === 'production' ? 'production' : 'sandbox',
    defaultPlanId: (data.defaultPlanId as string | null) ?? null,
    dueDay: Number(data.dueDay ?? BILLING_DUE_DAY),
    graceUntilDay: Number(data.graceUntilDay ?? BILLING_GRACE_UNTIL_DAY),
    invoiceGenerationDay: Number(data.invoiceGenerationDay ?? 1),
    blockCheckInWhenOverdue: Boolean(data.blockCheckInWhenOverdue ?? false),
    allowRecurringCard: Boolean(data.allowRecurringCard ?? true),
    allowMonthlyPix: Boolean(data.allowMonthlyPix ?? true),
    allowProfessorCashAndScholarship: Boolean(data.allowProfessorCashAndScholarship ?? true),
    updatedBy: (data.updatedBy as string | null) ?? null,
    updatedAt: (data.updatedAt as BillingSettings['updatedAt']) ?? null,
  };
}

function mapPlan(id: string, data: Record<string, unknown>): Plan {
  const interval = (data.interval as PlanInterval) ?? 'monthly';
  return {
    id,
    name: String(data.name ?? BRAND.defaultPlanName),
    description: String(data.description ?? ''),
    amount: Number(data.amount ?? BRAND.defaultMonthlyFee),
    interval,
    frequency: Number(data.frequency ?? intervalToFrequency(interval)),
    frequencyType: 'months',
    active: Boolean(data.active ?? true),
    isDefault: Boolean(data.isDefault ?? false),
    allowedRoles: Array.isArray(data.allowedRoles)
      ? (data.allowedRoles as PayingRole[])
      : [...PAYING_ROLES],
    poloIds: Array.isArray(data.poloIds) ? (data.poloIds as string[]) : [],
    mpPreapprovalPlanId: (data.mpPreapprovalPlanId as string | null) ?? null,
    priceVersion: Number(data.priceVersion ?? 1),
    createdBy: (data.createdBy as string | null) ?? null,
    createdAt: (data.createdAt as Plan['createdAt']) ?? null,
    updatedBy: (data.updatedBy as string | null) ?? null,
    updatedAt: (data.updatedAt as Plan['updatedAt']) ?? null,
  };
}

function mapSubscription(id: string, data: Record<string, unknown>): Subscription {
  return {
    id,
    payerKey: String(data.payerKey ?? id),
    payerUid: (data.payerUid as string | null) ?? null,
    studentId: (data.studentId as string | null) ?? null,
    payerRole: (data.payerRole as PayingRole) ?? 'aluno',
    payerName: String(data.payerName ?? ''),
    poloId: String(data.poloId ?? ''),
    planId: String(data.planId ?? ''),
    planNameSnapshot: String(data.planNameSnapshot ?? BRAND.defaultPlanName),
    amount: Number(data.amount ?? BRAND.defaultMonthlyFee),
    billingMode: (data.billingMode as BillingMode) ?? 'mp_mensal_pix',
    status: (data.status as SubscriptionStatus) ?? 'aguardando_adesao',
    dueDay: Number(data.dueDay ?? BILLING_DUE_DAY),
    mpPreapprovalId: (data.mpPreapprovalId as string | null) ?? null,
    mpInitPoint: (data.mpInitPoint as string | null) ?? null,
    mpPayerEmail: (data.mpPayerEmail as string | null) ?? null,
    lastPaidMonth: (data.lastPaidMonth as string | null) ?? null,
    nextBillingDate: (data.nextBillingDate as string | null) ?? null,
    failedAttempts: Number(data.failedAttempts ?? 0),
    createdAt: (data.createdAt as Subscription['createdAt']) ?? null,
    updatedAt: (data.updatedAt as Subscription['updatedAt']) ?? null,
  };
}

function mapAuditLog(id: string, data: Record<string, unknown>): AuditLog {
  return {
    id,
    action: String(data.action ?? ''),
    actorUid: String(data.actorUid ?? ''),
    actorName: String(data.actorName ?? ''),
    actorRole: (data.actorRole as AuditLog['actorRole']) ?? 'admin',
    targetUid: (data.targetUid as string | null) ?? null,
    targetName: (data.targetName as string | null) ?? null,
    poloId: (data.poloId as string | null) ?? null,
    details: (data.details as Record<string, unknown> | null) ?? null,
    reason: (data.reason as string | null) ?? null,
    createdAt: (data.createdAt as AuditLog['createdAt']) ?? null,
  };
}

export async function writeAuditLog(params: {
  action: string;
  actor: UserProfile;
  targetUid?: string | null;
  targetName?: string | null;
  poloId?: string | null;
  reason?: string | null;
  details?: Record<string, unknown> | null;
}): Promise<void> {
  const firestore = getDb();
  const ref = doc(collection(firestore, 'auditLogs'));
  await setDoc(ref, {
    action: params.action,
    actorUid: params.actor.uid,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    targetUid: params.targetUid ?? null,
    targetName: params.targetName ?? null,
    poloId: params.poloId ?? null,
    reason: params.reason ?? null,
    details: params.details ?? null,
    createdAt: serverTimestamp(),
  });
}

export async function listAuditLogs(maxItems = 50): Promise<AuditLog[]> {
  const firestore = getDb();
  const q = query(
    collection(firestore, 'auditLogs'),
    orderBy('createdAt', 'desc'),
    limit(maxItems),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapAuditLog(d.id, d.data()));
}

export async function getBillingSettings(): Promise<BillingSettings> {
  const firestore = getDb();
  const snap = await getDoc(doc(firestore, 'billingSettings', 'default'));
  return snap.exists() ? mapBillingSettings(snap.data()) : DEFAULT_BILLING_SETTINGS;
}

export function subscribeBillingSettings(
  onChange: (settings: BillingSettings) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  return onSnapshot(
    doc(firestore, 'billingSettings', 'default'),
    (snap) => {
      onChange(snap.exists() ? mapBillingSettings(snap.data()) : DEFAULT_BILLING_SETTINGS);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

export async function saveBillingSettings(
  values: BillingSettingsFormValues,
  actor: UserProfile,
  defaultPlanId?: string | null,
): Promise<void> {
  const firestore = getDb();
  const existing = await getBillingSettings();
  await setDoc(
    doc(firestore, 'billingSettings', 'default'),
    {
      gateway: 'mercadopago',
      gatewayConnected: values.gatewayConnected,
      environment: values.environment,
      defaultPlanId: defaultPlanId !== undefined ? defaultPlanId : existing.defaultPlanId,
      dueDay: values.dueDay,
      graceUntilDay: values.graceUntilDay,
      invoiceGenerationDay: 1,
      blockCheckInWhenOverdue: values.blockCheckInWhenOverdue,
      allowRecurringCard: values.allowRecurringCard,
      allowMonthlyPix: values.allowMonthlyPix,
      allowProfessorCashAndScholarship: values.allowProfessorCashAndScholarship,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  await writeAuditLog({
    action: 'billing_settings_updated',
    actor,
    details: {
      blockCheckInWhenOverdue: values.blockCheckInWhenOverdue,
      environment: values.environment,
      gatewayConnected: values.gatewayConnected,
      dueDay: values.dueDay,
      graceUntilDay: values.graceUntilDay,
    },
  });
}

export async function listPlans(activeOnly = false): Promise<Plan[]> {
  const firestore = getDb();
  const snap = await getDocs(collection(firestore, 'plans'));
  const mapped = snap.docs
    .map((d) => mapPlan(d.id, d.data()))
    .sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  return activeOnly ? mapped.filter((p) => p.active) : mapped;
}

export function subscribePlans(
  onChange: (plans: Plan[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  return onSnapshot(
    collection(firestore, 'plans'),
    (snap) => {
      const mapped = snap.docs
        .map((d) => mapPlan(d.id, d.data()))
        .sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return a.name.localeCompare(b.name, 'pt-BR');
        });
      onChange(mapped);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

/**
 * Garante que exista ao menos 1 plano padrão cadastrado no Firestore
 * para que Admin/Developer já possam editar o valor imediatamente.
 */
export async function ensureDefaultPlan(actor: UserProfile): Promise<Plan> {
  const existing = await listPlans(false);
  if (existing.length > 0) {
    return existing.find((p) => p.isDefault) ?? existing[0];
  }

  const firestore = getDb();
  const ref = doc(collection(firestore, 'plans'));
  const payload = {
    name: BRAND.defaultPlanName,
    description: 'Mensalidade única com acesso completo aos treinos (vencimento dia 5).',
    amount: BRAND.defaultMonthlyFee,
    interval: 'monthly' as PlanInterval,
    frequency: 1,
    frequencyType: 'months' as const,
    active: true,
    isDefault: true,
    allowedRoles: [...PAYING_ROLES],
    poloIds: [] as string[],
    mpPreapprovalPlanId: null,
    priceVersion: 1,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  };

  await setDoc(ref, payload);
  await setDoc(
    doc(firestore, 'billingSettings', 'default'),
    {
      ...DEFAULT_BILLING_SETTINGS,
      defaultPlanId: ref.id,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  return mapPlan(ref.id, { ...payload, createdAt: null, updatedAt: null });
}

export async function createPlan(values: PlanFormValues, actor: UserProfile): Promise<string> {
  const firestore = getDb();
  const existing = await listPlans(false);
  const shouldBeDefault = values.isDefault || existing.length === 0;
  const ref = doc(collection(firestore, 'plans'));
  const batch = writeBatch(firestore);

  if (shouldBeDefault) {
    for (const p of existing) {
      if (p.isDefault) {
        batch.update(doc(firestore, 'plans', p.id), {
          isDefault: false,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  batch.set(ref, {
    name: values.name.trim(),
    description: values.description?.trim() ?? '',
    amount: Number(values.amount),
    interval: values.interval,
    frequency: intervalToFrequency(values.interval),
    frequencyType: 'months',
    active: values.active,
    isDefault: shouldBeDefault,
    allowedRoles: [...PAYING_ROLES],
    poloIds: values.poloIds ?? [],
    mpPreapprovalPlanId: null,
    priceVersion: 1,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  if (shouldBeDefault) {
    batch.set(
      doc(firestore, 'billingSettings', 'default'),
      { defaultPlanId: ref.id, updatedBy: actor.uid, updatedAt: serverTimestamp() },
      { merge: true },
    );
  }

  await batch.commit();

  await writeAuditLog({
    action: 'plan_created',
    actor,
    details: { planId: ref.id, name: values.name, amount: values.amount, interval: values.interval },
  });

  return ref.id;
}

export async function updatePlan(
  previous: Plan,
  values: PlanFormValues,
  actor: UserProfile,
): Promise<void> {
  const firestore = getDb();
  const allPlans = await listPlans(false);
  const batch = writeBatch(firestore);

  if (values.isDefault) {
    for (const p of allPlans) {
      if (p.id !== previous.id && p.isDefault) {
        batch.update(doc(firestore, 'plans', p.id), {
          isDefault: false,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      }
    }
    batch.set(
      doc(firestore, 'billingSettings', 'default'),
      { defaultPlanId: previous.id, updatedBy: actor.uid, updatedAt: serverTimestamp() },
      { merge: true },
    );
  }

  const priceChanged = Number(previous.amount) !== Number(values.amount);
  batch.update(doc(firestore, 'plans', previous.id), {
    name: values.name.trim(),
    description: values.description?.trim() ?? '',
    amount: Number(values.amount),
    interval: values.interval,
    frequency: intervalToFrequency(values.interval),
    active: values.active,
    isDefault: values.isDefault,
    poloIds: values.poloIds ?? [],
    priceVersion: priceChanged ? previous.priceVersion + 1 : previous.priceVersion,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();

  await writeAuditLog({
    action: 'plan_updated',
    actor,
    details: {
      planId: previous.id,
      previousAmount: previous.amount,
      newAmount: values.amount,
      name: values.name,
      active: values.active,
    },
  });
}

export async function getMemberSubscription(payerKey: string): Promise<Subscription | null> {
  const firestore = getDb();
  const snap = await getDoc(doc(firestore, 'subscriptions', payerKey));
  if (!snap.exists()) return null;
  return mapSubscription(snap.id, snap.data());
}

export function subscribeMemberSubscription(
  payerKey: string,
  onChange: (sub: Subscription | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  return onSnapshot(
    doc(firestore, 'subscriptions', payerKey),
    (snap) => {
      onChange(snap.exists() ? mapSubscription(snap.id, snap.data()) : null);
    },
    (err) => {
      if (onError) onError(err);
    },
  );
}

function assertStaffCanManageTarget(params: {
  actor: UserProfile;
  targetUid?: string | null;
  targetRole: string;
  targetPoloId: string;
}): void {
  const { actor, targetUid, targetRole, targetPoloId } = params;
  if (targetUid && targetUid === actor.uid) {
    throw new Error('Você não pode dar baixa ou conceder bolsa para a própria conta.');
  }
  if (actor.role === 'admin' || actor.role === 'developer') {
    return;
  }
  if (actor.role !== 'professor') {
    throw new Error('Sem permissão para esta operação financeira.');
  }
  if (targetRole !== 'aluno' && targetRole !== 'monitor') {
    throw new Error(
      'Professores só podem dar baixa em dinheiro ou marcar bolsista para alunos e monitores.',
    );
  }
  if (!targetPoloId || !actor.poloIds.includes(targetPoloId)) {
    throw new Error('Este membro não pertence ao seu polo.');
  }
}

async function resolveLinkedStudentDocId(
  targetUid?: string | null,
  targetStudentId?: string | null,
): Promise<string | null> {
  if (targetStudentId) return targetStudentId;
  if (!targetUid) return null;
  const firestore = getDb();
  const direct = await getDoc(doc(firestore, 'students', targetUid));
  if (direct.exists()) return direct.id;
  const q = query(collection(firestore, 'students'), where('uid', '==', targetUid), limit(1));
  const snap = await getDocs(q);
  return snap.empty ? null : snap.docs[0].id;
}

/**
 * Baixa manual em dinheiro (feita por Professor no polo ou Admin/Dev).
 * Quando feita por Professor, marca `cashSettlementStatus = 'pendente_repasse'`
 * para prestação de contas ao Administrador.
 */
export async function recordCashPayment(params: {
  actor: UserProfile;
  targetUid?: string | null;
  targetStudentId?: string | null;
  targetName: string;
  targetRole: PayingRole;
  targetPoloId: string;
  referenceMonth: string;
  amount: number;
  notes?: string;
  planId?: string | null;
  planName?: string | null;
  graceUntilDay?: number;
}): Promise<void> {
  assertStaffCanManageTarget({
    actor: params.actor,
    targetUid: params.targetUid,
    targetRole: params.targetRole,
    targetPoloId: params.targetPoloId,
  });

  const firestore = getDb();
  const payerKey = params.targetUid || params.targetStudentId;
  if (!payerKey) {
    throw new Error('Identificador do membro não encontrado.');
  }

  const paymentId = `${payerKey}_${params.referenceMonth}`;
  const paymentRef = doc(firestore, 'payments', paymentId);
  const existingSnap = await getDoc(paymentRef);

  if (existingSnap.exists()) {
    const existingData = existingSnap.data();
    const isMpPaid =
      existingData.status === 'pago' &&
      (existingData.source === 'mercadopago_recorrente' ||
        existingData.source === 'mercadopago_pix' ||
        Boolean(existingData.mpPaymentId));
    if (isMpPaid && params.actor.role === 'professor') {
      throw new Error('Esta mensalidade já foi paga via Mercado Pago e não pode ser alterada.');
    }
  }

  const graceDay = params.graceUntilDay ?? BILLING_GRACE_UNTIL_DAY;
  const accessDate = computeAccessValidUntilForPaidMonth(params.referenceMonth, graceDay);
  const accessTs = Timestamp.fromDate(accessDate);
  const todayStr = getTodayDateString();
  const studentDocId = await resolveLinkedStudentDocId(params.targetUid, params.targetStudentId);
  const settlementStatus =
    params.actor.role === 'professor' ? 'pendente_repasse' : 'repassado_admin';

  const batch = writeBatch(firestore);
  batch.set(
    paymentRef,
    {
      studentId: studentDocId ?? payerKey,
      studentUid: params.targetUid ?? null,
      studentName: params.targetName,
      payerKey,
      payerUid: params.targetUid ?? null,
      payerRole: params.targetRole,
      poloId: params.targetPoloId,
      referenceMonth: params.referenceMonth,
      amount: Number(params.amount),
      dueDate: getMonthDueDate(params.referenceMonth, BILLING_DUE_DAY),
      graceEndDate: getMonthGraceEndDateString(params.referenceMonth, graceDay),
      paidAt: todayStr,
      status: 'pago',
      method: 'dinheiro',
      source: 'manual_dinheiro',
      planId: params.planId ?? null,
      planNameSnapshot: params.planName ?? BRAND.defaultPlanName,
      confirmedBy: params.actor.uid,
      receivedByUid: params.actor.uid,
      receivedByName: params.actor.name,
      cashSettlementStatus: settlementStatus,
      cashSettledByAdminUid: settlementStatus === 'repassado_admin' ? params.actor.uid : null,
      cashSettledAt: settlementStatus === 'repassado_admin' ? serverTimestamp() : null,
      notes: params.notes?.trim() || null,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  if (params.targetUid) {
    const userRef = doc(firestore, 'users', params.targetUid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        paymentStatus: 'pago',
        billingMode: 'dinheiro',
        billingExempt: false,
        accessValidUntil: accessTs,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (studentDocId) {
    const stuRef = doc(firestore, 'students', studentDocId);
    const stuSnap = await getDoc(stuRef);
    if (stuSnap.exists()) {
      batch.update(stuRef, {
        paymentStatus: 'pago',
        billingMode: 'dinheiro',
        billingExempt: false,
        accessValidUntil: accessTs,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();

  await writeAuditLog({
    action: 'cash_payment_recorded',
    actor: params.actor,
    targetUid: params.targetUid ?? studentDocId,
    targetName: params.targetName,
    poloId: params.targetPoloId,
    reason: params.notes?.trim() || null,
    details: {
      paymentId,
      referenceMonth: params.referenceMonth,
      amount: params.amount,
      settlementStatus,
    },
  });
}

export async function confirmCashSettlement(params: {
  payment: Payment;
  adminActor: UserProfile;
}): Promise<void> {
  if (params.adminActor.role !== 'admin' && params.adminActor.role !== 'developer') {
    throw new Error('Somente Administrador ou Desenvolvedor pode confirmar repasses.');
  }
  const firestore = getDb();
  await updateDoc(doc(firestore, 'payments', params.payment.id), {
    cashSettlementStatus: 'repassado_admin',
    cashSettledByAdminUid: params.adminActor.uid,
    cashSettledAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await writeAuditLog({
    action: 'cash_settlement_confirmed',
    actor: params.adminActor,
    targetUid: params.payment.payerUid ?? params.payment.studentId,
    targetName: params.payment.studentName,
    poloId: params.payment.poloId,
    details: {
      paymentId: params.payment.id,
      amount: params.payment.amount,
      receivedByName: params.payment.receivedByName ?? null,
    },
  });
}

export async function tryCancelActiveMpSubscription(
  targetUid: string,
  reason: string,
): Promise<void> {
  try {
    const firestore = getDb();
    const subSnap = await getDoc(doc(firestore, 'subscriptions', targetUid));
    if (!subSnap.exists() || !subSnap.data().mpPreapprovalId) {
      return;
    }
    await callCancelMemberSubscription({ targetUid, reason });
  } catch {
    // Best-effort: não impede fluxo local caso Functions/Blaze não esteja ativo
  }
}

/**
 * Concede ou revoga status de Bolsista (isento de pagamento).
 * Se conceder bolsa e existir assinatura recorrente no MP, solicita cancelamento automático.
 */
export async function toggleMemberScholarship(params: {
  actor: UserProfile;
  targetUid?: string | null;
  targetStudentId?: string | null;
  targetName: string;
  targetRole: PayingRole;
  targetPoloId: string;
  grant: boolean;
  reason?: string;
}): Promise<void> {
  assertStaffCanManageTarget({
    actor: params.actor,
    targetUid: params.targetUid,
    targetRole: params.targetRole,
    targetPoloId: params.targetPoloId,
  });

  const firestore = getDb();
  const studentDocId = await resolveLinkedStudentDocId(params.targetUid, params.targetStudentId);
  const payerKey = params.targetUid || studentDocId;

  if (params.grant && params.targetUid) {
    await tryCancelActiveMpSubscription(
      params.targetUid,
      `Marcado como bolsista por ${params.actor.name}: ${params.reason ?? ''}`,
    );
  }

  const batch = writeBatch(firestore);
  const initialAccess = computeInitialAccessOnEnrollment(new Date());

  const fields = params.grant
    ? {
        billingExempt: true,
        billingMode: 'bolsista' as BillingMode,
        paymentStatus: 'bolsista' as const,
        scholarshipGrantedBy: params.actor.uid,
        scholarshipReason: params.reason?.trim() || 'Bolsista',
        updatedAt: serverTimestamp(),
      }
    : {
        billingExempt: false,
        billingMode: 'mp_mensal_pix' as BillingMode,
        paymentStatus: 'pendente' as const,
        scholarshipGrantedBy: null,
        scholarshipReason: null,
        accessValidUntil: Timestamp.fromDate(initialAccess.accessValidUntil),
        updatedAt: serverTimestamp(),
      };

  if (params.targetUid) {
    const userRef = doc(firestore, 'users', params.targetUid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, fields);
    }
  }

  if (studentDocId) {
    const stuRef = doc(firestore, 'students', studentDocId);
    const stuSnap = await getDoc(stuRef);
    if (stuSnap.exists()) {
      batch.update(stuRef, fields);
    }
  }

  if (payerKey) {
    const subRef = doc(firestore, 'subscriptions', payerKey);
    const subSnap = await getDoc(subRef);
    if (subSnap.exists()) {
      batch.update(subRef, {
        billingMode: params.grant ? 'bolsista' : 'mp_mensal_pix',
        status: params.grant ? 'pausada' : 'aguardando_adesao',
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();

  await writeAuditLog({
    action: params.grant ? 'scholarship_granted' : 'scholarship_revoked',
    actor: params.actor,
    targetUid: params.targetUid ?? studentDocId,
    targetName: params.targetName,
    poloId: params.targetPoloId,
    reason: params.reason?.trim() || null,
  });
}

export async function grantTemporaryAccessOverride(params: {
  actor: UserProfile;
  targetUid?: string | null;
  targetStudentId?: string | null;
  targetName: string;
  targetPoloId: string;
  days: number;
  reason: string;
}): Promise<void> {
  if (params.actor.role !== 'admin' && params.actor.role !== 'developer') {
    throw new Error('Somente Administrador ou Desenvolvedor pode liberar acesso temporário.');
  }

  const firestore = getDb();
  const studentDocId = await resolveLinkedStudentDocId(params.targetUid, params.targetStudentId);
  const untilDate = new Date(Date.now() + params.days * 24 * 60 * 60 * 1000);
  const untilTs = Timestamp.fromDate(untilDate);

  const batch = writeBatch(firestore);
  if (params.targetUid) {
    const userRef = doc(firestore, 'users', params.targetUid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        manualAccessOverrideUntil: untilTs,
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (studentDocId) {
    const stuRef = doc(firestore, 'students', studentDocId);
    const stuSnap = await getDoc(stuRef);
    if (stuSnap.exists()) {
      batch.update(stuRef, {
        manualAccessOverrideUntil: untilTs,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();

  await writeAuditLog({
    action: 'manual_access_override',
    actor: params.actor,
    targetUid: params.targetUid ?? studentDocId,
    targetName: params.targetName,
    poloId: params.targetPoloId,
    reason: params.reason.trim(),
    details: { days: params.days, untilIso: untilDate.toISOString() },
  });
}

/**
 * Inicializa o ciclo financeiro (dueDay=5, planId padrão e accessValidUntil até o dia 15)
 * para membros ativos já existentes antes da implantação das regras de billing.
 */
export async function initializeExistingMembersBilling(params: {
  users: UserProfile[];
  students: Student[];
  defaultPlan: Plan;
  graceUntilDay?: number;
  actor: UserProfile;
}): Promise<{ updatedCount: number }> {
  const firestore = getDb();
  const graceDay = params.graceUntilDay ?? BILLING_GRACE_UNTIL_DAY;
  const initial = computeInitialAccessOnEnrollment(new Date(), graceDay);
  const accessTs = Timestamp.fromDate(initial.accessValidUntil);

  type WriteOp = {
    collectionName: 'users' | 'students';
    id: string;
    data: Record<string, unknown>;
  };

  const ops: WriteOp[] = [];

  for (const u of params.users) {
    if (!u.active) continue;
    if (!isPayingRole(u.role)) {
      if (!u.billingExempt) {
        ops.push({
          collectionName: 'users',
          id: u.uid,
          data: {
            billingExempt: true,
            paymentStatus: 'isento',
            dueDay: BILLING_DUE_DAY,
            updatedAt: serverTimestamp(),
          },
        });
      }
      continue;
    }

    if (!u.accessValidUntil || !u.planId) {
      ops.push({
        collectionName: 'users',
        id: u.uid,
        data: {
          planId: u.planId ?? params.defaultPlan.id,
          planName: u.planName ?? params.defaultPlan.name,
          billingMode: u.billingMode ?? 'mp_mensal_pix',
          billingExempt: Boolean(u.billingExempt ?? false),
          paymentStatus: u.paymentStatus ?? 'pendente',
          dueDay: BILLING_DUE_DAY,
          accessValidUntil: u.accessValidUntil ?? accessTs,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  for (const s of params.students) {
    if (s.status !== 'ativo') continue;
    if (!s.accessValidUntil || !s.planId || s.dueDay !== BILLING_DUE_DAY) {
      ops.push({
        collectionName: 'students',
        id: s.id,
        data: {
          planId: s.planId ?? params.defaultPlan.id,
          planName: s.planName ?? params.defaultPlan.name,
          billingMode: s.billingMode ?? 'mp_mensal_pix',
          billingExempt: Boolean(s.billingExempt ?? false),
          dueDay: BILLING_DUE_DAY,
          accessValidUntil: s.accessValidUntil ?? accessTs,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  for (let i = 0; i < ops.length; i += 350) {
    const chunk = ops.slice(i, i + 350);
    const batch = writeBatch(firestore);
    for (const op of chunk) {
      batch.update(doc(firestore, op.collectionName, op.id), op.data);
    }
    await batch.commit();
  }

  await writeAuditLog({
    action: 'billing_members_initialized',
    actor: params.actor,
    details: { updatedCount: ops.length, defaultPlanId: params.defaultPlan.id },
  });

  return { updatedCount: ops.length };
}
