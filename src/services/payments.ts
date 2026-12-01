import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { buildDueDate, getCurrentMonthString, getTodayDateString, isPaymentOverdue } from '../lib/dates';
import { db } from '../lib/firebase';
import type { Payment, PaymentMethod, PaymentStatus, Student } from '../types/models';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

function mapPayment(id: string, data: Record<string, unknown>): Payment {
  return {
    id,
    studentId: String(data.studentId ?? ''),
    studentUid: (data.studentUid as string | null) ?? null,
    studentName: String(data.studentName ?? ''),
    poloId: String(data.poloId ?? ''),
    referenceMonth: String(data.referenceMonth ?? ''),
    amount: Number(data.amount ?? 0),
    dueDate: String(data.dueDate ?? ''),
    paidAt: (data.paidAt as string | null) ?? null,
    status: (data.status as PaymentStatus) ?? 'pendente',
    method: (data.method as PaymentMethod | null) ?? null,
    updatedAt: (data.updatedAt as Payment['updatedAt']) ?? null,
  };
}

export async function listPayments(filters?: {
  poloId?: string;
  referenceMonth?: string;
}): Promise<Payment[]> {
  const firestore = getDb();
  const constraints = [];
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
 * Gera cobranças do mês para todos os alunos ativos que ainda não possuem registro
 * para o mês informado e sincroniza o paymentStatus no documento do aluno.
 */
export async function generateMonthlyPayments(params: {
  students: Student[];
  existingPayments: Payment[];
  referenceMonth: string;
  defaultAmount: number;
}): Promise<{ createdCount: number }> {
  const firestore = getDb();
  const today = getTodayDateString();
  const activeStudents = params.students.filter((s) => s.status === 'ativo');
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

  // Cada aluno gera 2 escritas no batch (payment + student); chunk de 200 alunos = 400 ops (< 500 limite)
  for (let i = 0; i < missingStudents.length; i += 200) {
    const chunk = missingStudents.slice(i, i + 200);
    const batch = writeBatch(firestore);

    for (const student of chunk) {
      const paymentId = `${student.id}_${params.referenceMonth}`;
      const dueDate = buildDueDate(params.referenceMonth, student.dueDay || 10);
      const status: PaymentStatus = isPaymentOverdue(dueDate, 'pendente', today)
        ? 'atrasado'
        : 'pendente';

      batch.set(doc(firestore, 'payments', paymentId), {
        studentId: student.id,
        studentUid: student.uid ?? null,
        studentName: student.fullName,
        poloId: student.poloId,
        referenceMonth: params.referenceMonth,
        amount: params.defaultAmount,
        dueDate,
        paidAt: null,
        status,
        method: null,
        updatedAt: serverTimestamp(),
      });

      if (params.referenceMonth === getCurrentMonthString()) {
        batch.update(doc(firestore, 'students', student.id), {
          paymentStatus: status,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  }

  return { createdCount: missingStudents.length };
}

/**
 * Atualiza cobranças pendentes vencidas para 'atrasado' e reflete nos alunos.
 */
export async function syncOverduePayments(payments: Payment[]): Promise<number> {
  const firestore = getDb();
  const today = getTodayDateString();
  const currentMonth = getCurrentMonthString();

  const toMarkOverdue = payments.filter(
    (p) => p.status === 'pendente' && isPaymentOverdue(p.dueDate, p.status, today),
  );
  if (toMarkOverdue.length === 0) return 0;

  for (let i = 0; i < toMarkOverdue.length; i += 200) {
    const chunk = toMarkOverdue.slice(i, i + 200);
    const batch = writeBatch(firestore);
    for (const p of chunk) {
      batch.update(doc(firestore, 'payments', p.id), {
        status: 'atrasado',
        updatedAt: serverTimestamp(),
      });
      if (p.referenceMonth === currentMonth) {
        batch.update(doc(firestore, 'students', p.studentId), {
          paymentStatus: 'atrasado',
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  }

  return toMarkOverdue.length;
}

export async function recordPayment(params: {
  payment: Payment;
  amount: number;
  method: PaymentMethod;
  paidAtDate: string;
}): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);

  batch.update(doc(firestore, 'payments', params.payment.id), {
    amount: params.amount,
    method: params.method,
    paidAt: params.paidAtDate,
    status: 'pago',
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(firestore, 'students', params.payment.studentId), {
    paymentStatus: 'pago',
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function updatePaymentStatus(params: {
  payment: Payment;
  status: PaymentStatus;
}): Promise<void> {
  const firestore = getDb();
  const batch = writeBatch(firestore);

  batch.update(doc(firestore, 'payments', params.payment.id), {
    status: params.status,
    paidAt: params.status === 'pago' ? getTodayDateString() : null,
    method: params.status === 'pago' ? params.payment.method ?? 'pix' : null,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(firestore, 'students', params.payment.studentId), {
    paymentStatus: params.status,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function createOrUpdateDirectPayment(params: {
  student: Student;
  referenceMonth: string;
  amount: number;
  status: PaymentStatus;
  method?: PaymentMethod;
}): Promise<void> {
  const firestore = getDb();
  const paymentId = `${params.student.id}_${params.referenceMonth}`;
  const dueDate = buildDueDate(params.referenceMonth, params.student.dueDay || 10);
  const batch = writeBatch(firestore);

  batch.set(doc(firestore, 'payments', paymentId), {
    studentId: params.student.id,
    studentUid: params.student.uid ?? null,
    studentName: params.student.fullName,
    poloId: params.student.poloId,
    referenceMonth: params.referenceMonth,
    amount: params.amount,
    dueDate,
    paidAt: params.status === 'pago' ? getTodayDateString() : null,
    status: params.status,
    method: params.status === 'pago' ? params.method ?? 'pix' : null,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(firestore, 'students', params.student.id), {
    paymentStatus: params.status,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}
