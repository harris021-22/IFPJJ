import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { BRAND } from '../config/brand';
import {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  computeAccessValidUntilForPaidMonth,
  getBrasiliaDateParts,
  getMonthDueDate,
  getMonthGraceEndDateString,
  isPayingRole,
} from '../lib/billing';
import { buildDueDate, getCurrentMonthString, getTodayDateString, isPaymentOverdue } from '../lib/dates';
import { db } from '../lib/firebase';
import { isStaffOnlyRole } from './users';
import type {
  CashSettlementStatus,
  PayingRole,
  Payment,
  PaymentMethod,
  PaymentSource,
  PaymentStatus,
  Plan,
  Polo,
  Student,
  UserProfile,
} from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

export function mapPayment(id: string, data: Record<string, unknown>): Payment {
  return {
    id,
    studentId: String(data.studentId ?? data.payerKey ?? ''),
    studentUid: (data.studentUid as string | null) ?? (data.payerUid as string | null) ?? null,
    studentName: String(data.studentName ?? ''),
    poloId: String(data.poloId ?? ''),
    referenceMonth: String(data.referenceMonth ?? ''),
    amount: Number(data.amount ?? 0),
    dueDate: String(data.dueDate ?? ''),
    paidAt: (data.paidAt as string | null) ?? null,
    status: (data.status as PaymentStatus) ?? 'pendente',
    method: (data.method as PaymentMethod | null) ?? null,
    payerKey: (data.payerKey as string | null) ?? null,
    payerUid: (data.payerUid as string | null) ?? null,
    payerRole: (data.payerRole as PayingRole | null) ?? null,
    graceEndDate: (data.graceEndDate as string | null) ?? null,
    source: (data.source as PaymentSource | null) ?? 'manual',
    planId: (data.planId as string | null) ?? null,
    planNameSnapshot: (data.planNameSnapshot as string | null) ?? null,
    subscriptionId: (data.subscriptionId as string | null) ?? null,
    mpPaymentId: (data.mpPaymentId as string | null) ?? null,
    mpAuthorizedPaymentId: (data.mpAuthorizedPaymentId as string | null) ?? null,
    mpStatus: (data.mpStatus as string | null) ?? null,
    mpStatusDetail: (data.mpStatusDetail as string | null) ?? null,
    mpFeeAmount:
      data.mpFeeAmount !== undefined && data.mpFeeAmount !== null ? Number(data.mpFeeAmount) : null,
    netAmount:
      data.netAmount !== undefined && data.netAmount !== null ? Number(data.netAmount) : null,
    pixQrCodeBase64: (data.pixQrCodeBase64 as string | null) ?? null,
    pixCopyPaste: (data.pixCopyPaste as string | null) ?? null,
    pixExpiresAt: (data.pixExpiresAt as Payment['pixExpiresAt']) ?? null,
    pixReportedAt: (data.pixReportedAt as Payment['pixReportedAt']) ?? null,
    pixReportedByUid: (data.pixReportedByUid as string | null) ?? null,
    pixReportedByName: (data.pixReportedByName as string | null) ?? null,
    pixReportNote: (data.pixReportNote as string | null) ?? null,
    checkoutUrl: (data.checkoutUrl as string | null) ?? null,
    confirmedBy: (data.confirmedBy as string | null) ?? null,
    receivedByUid: (data.receivedByUid as string | null) ?? null,
    receivedByName: (data.receivedByName as string | null) ?? null,
    cashSettlementStatus:
      (data.cashSettlementStatus as CashSettlementStatus | null) ?? 'nao_aplicavel',
    cashSettledByAdminUid: (data.cashSettledByAdminUid as string | null) ?? null,
    cashSettledAt: (data.cashSettledAt as Payment['cashSettledAt']) ?? null,
    notes: (data.notes as string | null) ?? null,
    updatedAt: (data.updatedAt as Payment['updatedAt']) ?? null,
  };
}

export function isMercadoPagoPaidInvoice(payment: Payment): boolean {
  return (
    payment.status === 'pago' &&
    (payment.source === 'mercadopago_recorrente' ||
      payment.source === 'mercadopago_pix' ||
      Boolean(payment.mpPaymentId))
  );
}

export async function listPayments(filters?: {
  poloId?: string;
  referenceMonth?: string;
}): Promise<Payment[]> {
  const firestore = getDb();
  const constraints: QueryConstraint[] = [];
  if (filters?.poloId) {
    constraints.push(where('poloId', '==', filters.poloId));
  }
  if (filters?.referenceMonth) {
    constraints.push(where('referenceMonth', '==', filters.referenceMonth));
  }
  constraints.push(orderBy('referenceMonth', 'desc'));

  const q = query(collection(firestore, 'payments'), ...constraints);
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapPayment(d.id, d.data()));
}

export async function listStudentPayments(
  studentId: string,
  options?: { poloId?: string; studentUid?: string | null },
): Promise<Payment[]> {
  const firestore = getDb();
  const constraints: QueryConstraint[] = [where('studentId', '==', studentId)];
  if (options?.poloId) {
    constraints.push(where('poloId', '==', options.poloId));
  } else if (options?.studentUid && options.studentUid !== studentId) {
    constraints.push(where('studentUid', '==', options.studentUid));
  }
  constraints.push(orderBy('referenceMonth', 'desc'));

  const q = query(collection(firestore, 'payments'), ...constraints);
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapPayment(d.id, d.data()));
}

/**
 * Lista faturas de qualquer pagante (aluno, monitor, professor ou developer),
 * consultando tanto por payerUid/studentUid quanto por studentId/payerKey.
 */
export async function listMemberPayments(
  payerKey: string,
  options?: { payerUid?: string | null },
): Promise<Payment[]> {
  const firestore = getDb();
  const uid = options?.payerUid ?? payerKey;
  const results = new Map<string, Payment>();

  try {
    const qByPayer = query(
      collection(firestore, 'payments'),
      where('payerUid', '==', uid),
      orderBy('referenceMonth', 'desc'),
    );
    const snap = await getDocs(qByPayer);
    for (const d of snap.docs) {
      results.set(d.id, mapPayment(d.id, d.data()));
    }
  } catch {
    // Fallback caso índice ainda não tenha sido publicado
  }

  try {
    const qByStudent = query(
      collection(firestore, 'payments'),
      where('studentId', '==', payerKey),
      orderBy('referenceMonth', 'desc'),
    );
    const snap = await getDocs(qByStudent);
    for (const d of snap.docs) {
      results.set(d.id, mapPayment(d.id, d.data()));
    }
  } catch {
    // Ignora caso não haja documentos como studentId
  }

  return Array.from(results.values()).sort((a, b) =>
    b.referenceMonth.localeCompare(a.referenceMonth),
  );
}

/**
 * Gera cobranças do mês para TODOS os pagantes ativos (alunos, monitores, professores e developer),
 * respeitando isenção de bolsistas/admin e a regra de entrada após o dia 15 (ex.: dia 20 não paga o mês corrente).
 */
export async function generateMonthlyInvoicesForAllPayers(params: {
  users: UserProfile[];
  students: Student[];
  existingPayments: Payment[];
  referenceMonth: string;
  plans: Plan[];
  defaultPlan: Plan;
  polos?: Polo[];
  graceUntilDay?: number;
}): Promise<{ createdCount: number }> {
  const firestore = getDb();
  const today = getTodayDateString();
  const graceDay = params.graceUntilDay ?? BILLING_GRACE_UNTIL_DAY;
  const planMap = new Map(params.plans.map((p) => [p.id, p]));
  const poloById = new Map((params.polos ?? []).map((p) => [p.id, p]));
  const existingKeys = new Set(
    params.existingPayments
      .filter((p) => p.referenceMonth === params.referenceMonth)
      .map((p) => `${p.payerKey || p.studentId}_${p.referenceMonth}`),
  );

  interface PayerCandidate {
    payerKey: string;
    payerUid: string | null;
    studentId: string | null;
    payerRole: PayingRole;
    name: string;
    poloId: string;
    planId: string;
    planName: string;
    amount: number;
    billingExempt: boolean;
    enrolledAt?: string;
  }

  const candidates = new Map<string, PayerCandidate>();
  const studentByUid = new Map<string, Student>();
  const userUidSet = new Set(params.users.map((u) => u.uid));

  for (const s of params.students) {
    if (s.uid) studentByUid.set(s.uid, s);
    studentByUid.set(s.id, s);
  }

  // 1. Todos os usuários ativos pagantes (aluno, monitor, professor, developer)
  for (const u of params.users) {
    if (!u.active || !isPayingRole(u.role)) continue;
    const linkedStudent = studentByUid.get(u.uid) ?? null;
    if (linkedStudent && linkedStudent.status !== 'ativo') continue;

    const chosenPlan = (u.planId && planMap.get(u.planId)) || params.defaultPlan;
    const poloId = linkedStudent?.poloId || u.poloIds[0] || 'matriz';
    const polo = poloById.get(poloId);
    const isPoloExempt = Boolean(polo?.isBillingExempt);
    const effectiveAmount =
      polo?.monthlyFee !== undefined && polo.monthlyFee !== null && polo.monthlyFee > 0
        ? polo.monthlyFee
        : chosenPlan.amount;

    candidates.set(u.uid, {
      payerKey: u.uid,
      payerUid: u.uid,
      studentId: linkedStudent?.id ?? null,
      payerRole: u.role,
      name: linkedStudent?.fullName || u.name,
      poloId,
      planId: chosenPlan.id,
      planName: chosenPlan.name,
      amount: effectiveAmount,
      billingExempt: Boolean(u.billingExempt || linkedStudent?.billingExempt || isPoloExempt),
      enrolledAt: linkedStudent?.enrolledAt,
    });
  }

  // 2. Alunos ativos pré-cadastrados que ainda não têm login (uid == null)
  for (const s of params.students) {
    if (s.status !== 'ativo') continue;
    if (isStaffOnlyRole(s.memberRole)) continue;
    const key = s.uid || s.id;
    if (candidates.has(key) || userUidSet.has(key)) continue;

    const chosenPlan = (s.planId && planMap.get(s.planId)) || params.defaultPlan;
    const poloId = s.poloId || 'matriz';
    const polo = poloById.get(poloId);
    const isPoloExempt = Boolean(polo?.isBillingExempt);
    const effectiveAmount =
      polo?.monthlyFee !== undefined && polo.monthlyFee !== null && polo.monthlyFee > 0
        ? polo.monthlyFee
        : chosenPlan.amount;

    candidates.set(key, {
      payerKey: key,
      payerUid: s.uid ?? null,
      studentId: s.id,
      payerRole: 'aluno',
      name: s.fullName,
      poloId,
      planId: chosenPlan.id,
      planName: chosenPlan.name,
      amount: effectiveAmount,
      billingExempt: Boolean(s.billingExempt || isPoloExempt),
      enrolledAt: s.enrolledAt,
    });
  }

  const toCreate: PayerCandidate[] = [];
  for (const item of candidates.values()) {
    if (item.billingExempt) continue;
    if (existingKeys.has(`${item.payerKey}_${params.referenceMonth}`)) continue;

    // Regra de entrada a partir do dia 16 (ex.: dia 20): não cobra o mês corrente da matrícula
    if (item.enrolledAt && item.enrolledAt.startsWith(`${params.referenceMonth}-`)) {
      const enrolledDay = Number(item.enrolledAt.slice(8, 10));
      if (Number.isFinite(enrolledDay) && enrolledDay > graceDay) {
        continue;
      }
    }

    toCreate.push(item);
  }

  if (toCreate.length === 0) {
    return { createdCount: 0 };
  }

  const dueDate = getMonthDueDate(params.referenceMonth, BILLING_DUE_DAY);
  const graceEndDate = getMonthGraceEndDateString(params.referenceMonth, graceDay);
  const currentMonth = getBrasiliaDateParts().yyyyMm;

  for (let i = 0; i < toCreate.length; i += 120) {
    const chunk = toCreate.slice(i, i + 120);
    const batch = writeBatch(firestore);

    for (const item of chunk) {
      const paymentId = `${item.payerKey}_${params.referenceMonth}`;
      const status: PaymentStatus = isPaymentOverdue(dueDate, 'pendente', today)
        ? 'atrasado'
        : 'pendente';

      batch.set(doc(firestore, 'payments', paymentId), {
        studentId: item.studentId ?? item.payerKey,
        studentUid: item.payerUid,
        studentName: item.name,
        payerKey: item.payerKey,
        payerUid: item.payerUid,
        payerRole: item.payerRole,
        poloId: item.poloId,
        referenceMonth: params.referenceMonth,
        amount: item.amount,
        dueDate,
        graceEndDate,
        paidAt: null,
        status,
        method: null,
        source: 'mercadopago_pix',
        planId: item.planId,
        planNameSnapshot: item.planName,
        cashSettlementStatus: 'nao_aplicavel',
        updatedAt: serverTimestamp(),
      });

      if (params.referenceMonth === currentMonth) {
        if (item.payerUid) {
          batch.update(doc(firestore, 'users', item.payerUid), {
            paymentStatus: status,
            updatedAt: serverTimestamp(),
          });
        }
        if (item.studentId) {
          batch.update(doc(firestore, 'students', item.studentId), {
            paymentStatus: status,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  }

  return { createdCount: toCreate.length };
}

/**
 * Mantém assinatura legada para retrocompatibilidade caso algum componente chame diretamente.
 */
export async function generateMonthlyPayments(params: {
  students: Student[];
  existingPayments: Payment[];
  referenceMonth: string;
  defaultAmount: number;
}): Promise<{ createdCount: number }> {
  const firestore = getDb();
  const today = getTodayDateString();
  const activeStudents = params.students.filter(
    (s) => s.status === 'ativo' && !s.billingExempt && !isStaffOnlyRole(s.memberRole),
  );
  const existingKeys = new Set(
    params.existingPayments
      .filter((p) => p.referenceMonth === params.referenceMonth)
      .map((p) => `${p.studentId}_${p.referenceMonth}`),
  );

  const missingStudents = activeStudents.filter(
    (s) => !existingKeys.has(`${s.id}_${params.referenceMonth}`),
  );

  if (missingStudents.length === 0) {
    return { createdCount: 0 };
  }

  for (let i = 0; i < missingStudents.length; i += 150) {
    const chunk = missingStudents.slice(i, i + 150);
    const batch = writeBatch(firestore);

    for (const student of chunk) {
      const paymentId = `${student.id}_${params.referenceMonth}`;
      const dueDate = buildDueDate(params.referenceMonth, student.dueDay || BILLING_DUE_DAY);
      const status: PaymentStatus = isPaymentOverdue(dueDate, 'pendente', today)
        ? 'atrasado'
        : 'pendente';

      batch.set(doc(firestore, 'payments', paymentId), {
        studentId: student.id,
        studentUid: student.uid ?? null,
        studentName: student.fullName,
        payerKey: student.uid || student.id,
        payerUid: student.uid ?? null,
        payerRole: 'aluno',
        poloId: student.poloId,
        referenceMonth: params.referenceMonth,
        amount: params.defaultAmount,
        dueDate,
        graceEndDate: getMonthGraceEndDateString(params.referenceMonth),
        paidAt: null,
        status,
        method: null,
        source: 'mercadopago_pix',
        cashSettlementStatus: 'nao_aplicavel',
        updatedAt: serverTimestamp(),
      });

      if (params.referenceMonth === getCurrentMonthString()) {
        batch.update(doc(firestore, 'students', student.id), {
          paymentStatus: status,
          updatedAt: serverTimestamp(),
        });
        if (student.uid) {
          batch.update(doc(firestore, 'users', student.uid), {
            paymentStatus: status,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  }

  return { createdCount: missingStudents.length };
}

/**
 * Atualiza cobranças pendentes vencidas para 'atrasado' e reflete nos perfis de usuário e aluno.
 */
export async function syncOverduePayments(payments: Payment[]): Promise<number> {
  const firestore = getDb();
  const today = getTodayDateString();
  const currentMonth = getCurrentMonthString();

  const toMarkOverdue = payments.filter(
    (p) => p.status === 'pendente' && isPaymentOverdue(p.dueDate, p.status, today),
  );
  if (toMarkOverdue.length === 0) return 0;

  for (let i = 0; i < toMarkOverdue.length; i += 120) {
    const chunk = toMarkOverdue.slice(i, i + 120);
    const batch = writeBatch(firestore);
    for (const p of chunk) {
      batch.update(doc(firestore, 'payments', p.id), {
        status: 'atrasado',
        updatedAt: serverTimestamp(),
      });
      if (p.referenceMonth === currentMonth) {
        if (p.studentId) {
          const stuSnap = await getDoc(doc(firestore, 'students', p.studentId));
          if (stuSnap.exists()) {
            batch.update(doc(firestore, 'students', p.studentId), {
              paymentStatus: 'atrasado',
              updatedAt: serverTimestamp(),
            });
          }
        }
        const uid = p.payerUid ?? p.studentUid;
        if (uid) {
          const userSnap = await getDoc(doc(firestore, 'users', uid));
          if (userSnap.exists()) {
            batch.update(doc(firestore, 'users', uid), {
              paymentStatus: 'atrasado',
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }
    await batch.commit();
  }

  return toMarkOverdue.length;
}

/**
 * Arquiva faturas de meses anteriores em aberto como `dispensado_inativo`
 * (regra: membro que para e volta meses depois paga apenas o mês do retorno).
 */
export async function archiveStaleUnpaidPayments(
  payments: Payment[],
  currentMonth = getCurrentMonthString(),
): Promise<number> {
  const firestore = getDb();
  const stale = payments.filter(
    (p) =>
      p.referenceMonth < currentMonth &&
      (p.status === 'pendente' || p.status === 'atrasado'),
  );
  if (stale.length === 0) return 0;

  for (let i = 0; i < stale.length; i += 350) {
    const chunk = stale.slice(i, i + 350);
    const batch = writeBatch(firestore);
    for (const p of chunk) {
      batch.update(doc(firestore, 'payments', p.id), {
        status: 'dispensado_inativo',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  return stale.length;
}

async function syncMemberAccessAfterPayment(params: {
  batch: ReturnType<typeof writeBatch>;
  studentId?: string | null;
  uid?: string | null;
  referenceMonth: string;
  status: PaymentStatus;
  method?: PaymentMethod | null;
}) {
  const firestore = getDb();
  const accessTs =
    params.status === 'pago'
      ? Timestamp.fromDate(computeAccessValidUntilForPaidMonth(params.referenceMonth))
      : null;

  if (params.studentId) {
    const stuSnap = await getDoc(doc(firestore, 'students', params.studentId));
    if (stuSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        paymentStatus: params.status,
        updatedAt: serverTimestamp(),
      };
      if (accessTs) updatePayload.accessValidUntil = accessTs;
      if (params.method === 'dinheiro') updatePayload.billingMode = 'dinheiro';
      params.batch.update(doc(firestore, 'students', params.studentId), updatePayload);
    }
  }

  if (params.uid) {
    const userSnap = await getDoc(doc(firestore, 'users', params.uid));
    if (userSnap.exists()) {
      const updatePayload: Record<string, unknown> = {
        paymentStatus: params.status,
        updatedAt: serverTimestamp(),
      };
      if (accessTs) updatePayload.accessValidUntil = accessTs;
      if (params.method === 'dinheiro') updatePayload.billingMode = 'dinheiro';
      params.batch.update(doc(firestore, 'users', params.uid), updatePayload);
    }
  }
}

export async function recordPayment(params: {
  payment: Payment;
  amount: number;
  method: PaymentMethod;
  paidAtDate: string;
  actor?: UserProfile | null;
}): Promise<void> {
  if (params.actor && params.actor.role !== 'admin' && params.actor.role !== 'developer') {
    throw new Error('Somente o Administrador pode dar baixa em pagamentos.');
  }
  const firestore = getDb();
  const batch = writeBatch(firestore);
  const settlementStatus: CashSettlementStatus =
    params.method === 'dinheiro' ? 'repassado_admin' : 'nao_aplicavel';

  batch.update(doc(firestore, 'payments', params.payment.id), {
    amount: params.amount,
    method: params.method,
    paidAt: params.paidAtDate,
    status: 'pago',
    source: params.method === 'dinheiro' ? 'manual_dinheiro' : params.payment.source ?? 'manual',
    confirmedBy: params.actor?.uid ?? null,
    receivedByUid: params.actor?.uid ?? null,
    receivedByName: params.actor?.name ?? null,
    cashSettlementStatus: settlementStatus,
    updatedAt: serverTimestamp(),
  });

  await syncMemberAccessAfterPayment({
    batch,
    studentId: params.payment.studentId,
    uid: params.payment.payerUid ?? params.payment.studentUid,
    referenceMonth: params.payment.referenceMonth,
    status: 'pago',
    method: params.method,
  });

  await batch.commit();
}

export async function updatePaymentStatus(params: {
  payment: Payment;
  status: PaymentStatus;
  actor?: UserProfile | null;
}): Promise<void> {
  if (params.actor && params.actor.role !== 'admin' && params.actor.role !== 'developer') {
    throw new Error('Somente o Administrador pode alterar status de pagamentos.');
  }
  const firestore = getDb();
  const batch = writeBatch(firestore);

  batch.update(doc(firestore, 'payments', params.payment.id), {
    status: params.status,
    paidAt: params.status === 'pago' ? getTodayDateString() : null,
    method: params.status === 'pago' ? params.payment.method ?? 'pix' : null,
    updatedAt: serverTimestamp(),
  });

  await syncMemberAccessAfterPayment({
    batch,
    studentId: params.payment.studentId,
    uid: params.payment.payerUid ?? params.payment.studentUid,
    referenceMonth: params.payment.referenceMonth,
    status: params.status,
  });

  await batch.commit();
}

export async function createOrUpdateDirectPayment(params: {
  student: Student;
  referenceMonth: string;
  amount: number;
  status: PaymentStatus;
  method?: PaymentMethod;
  actor?: UserProfile | null;
}): Promise<void> {
  if (params.actor && params.actor.role !== 'admin' && params.actor.role !== 'developer') {
    throw new Error('Somente o Administrador pode dar baixa em pagamentos.');
  }
  const firestore = getDb();
  const payerKey = params.student.uid || params.student.id;
  const paymentId = `${params.student.id}_${params.referenceMonth}`;
  const dueDate = buildDueDate(params.referenceMonth, params.student.dueDay || BILLING_DUE_DAY);
  const batch = writeBatch(firestore);
  const chosenMethod = params.status === 'pago' ? params.method ?? 'dinheiro' : null;
  const settlementStatus: CashSettlementStatus =
    chosenMethod === 'dinheiro' ? 'repassado_admin' : 'nao_aplicavel';

  batch.set(
    doc(firestore, 'payments', paymentId),
    {
      studentId: params.student.id,
      studentUid: params.student.uid ?? null,
      studentName: params.student.fullName,
      payerKey,
      payerUid: params.student.uid ?? null,
      payerRole: 'aluno',
      poloId: params.student.poloId,
      referenceMonth: params.referenceMonth,
      amount: params.amount,
      dueDate,
      graceEndDate: getMonthGraceEndDateString(params.referenceMonth),
      paidAt: params.status === 'pago' ? getTodayDateString() : null,
      status: params.status,
      method: chosenMethod,
      source: chosenMethod === 'dinheiro' ? 'manual_dinheiro' : 'manual',
      confirmedBy: params.actor?.uid ?? null,
      receivedByUid: params.actor?.uid ?? null,
      receivedByName: params.actor?.name ?? null,
      cashSettlementStatus: settlementStatus,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  await syncMemberAccessAfterPayment({
    batch,
    studentId: params.student.id,
    uid: params.student.uid,
    referenceMonth: params.referenceMonth,
    status: params.status,
    method: chosenMethod,
  });

  await batch.commit();
}

export function formatPlanLabel(amount = BRAND.defaultMonthlyFee): string {
  return `${BRAND.defaultPlanName} (R$ ${amount.toFixed(2).replace('.', ',')})`;
}
