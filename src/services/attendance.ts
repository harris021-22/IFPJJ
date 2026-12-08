import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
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
  type QueryConstraint,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  canStaffManageStudentAttendance,
  canStaffUndoAttendanceRecord,
  computeAttendanceCountersOnAdd,
  computeAttendanceCountersOnUndo,
  resolveAttendanceMethod,
} from '../lib/attendance';
import { evaluateMemberCheckInAccess } from '../lib/billing';
import { getEndOfTodayDate, getTodayDateString } from '../lib/dates';
import { db } from '../lib/firebase';
import { formatScheduleTimeRange, getScheduleWindowInfo } from '../lib/schedules';
import { parseQrPayload } from '../schemas/qr';
import type {
  Attendance,
  AttendanceMethod,
  BillingSettings,
  CheckInRequest,
  CheckInRequestStatus,
  ClassSchedule,
  DailyQrCode,
  Student,
  UserProfile,
  UserRole,
} from '../types/models';
import { getBillingSettings } from './billing';

function getDb() {
  if (!db) throw new Error('Firebase Firestore não inicializado.');
  return db;
}

function mapQr(id: string, data: Record<string, unknown>): DailyQrCode {
  return {
    id,
    poloId: String(data.poloId ?? ''),
    date: String(data.date ?? ''),
    token: String(data.token ?? ''),
    generatedBy: String(data.generatedBy ?? ''),
    generatedByName: data.generatedByName ? String(data.generatedByName) : undefined,
    expiresAt: data.expiresAt as Timestamp,
    createdAt: data.createdAt as Timestamp | undefined,
  };
}

function mapAttendance(id: string, data: Record<string, unknown>): Attendance {
  const qrToken = String(data.qrToken ?? '');
  const rawMethod = data.method as AttendanceMethod | undefined;
  return {
    id,
    studentId: String(data.studentId ?? ''),
    studentUid: (data.studentUid as string | null) ?? null,
    studentName: String(data.studentName ?? ''),
    poloId: String(data.poloId ?? ''),
    poloName: (data.poloName as string | null) ?? null,
    isVisitor: Boolean(data.isVisitor ?? false),
    homePoloId: (data.homePoloId as string | null) ?? null,
    homePoloName: (data.homePoloName as string | null) ?? null,
    professorId: String(data.professorId ?? ''),
    date: String(data.date ?? ''),
    qrToken,
    method: resolveAttendanceMethod({ method: rawMethod, qrToken }),
    scheduleId: (data.scheduleId as string | null) ?? null,
    scheduleTitle: (data.scheduleTitle as string | null) ?? null,
    scheduleTime: (data.scheduleTime as string | null) ?? null,
    checkedInByUid: (data.checkedInByUid as string | null) ?? null,
    checkedInByName: (data.checkedInByName as string | null) ?? null,
    checkedInByRole: (data.checkedInByRole as UserRole | null) ?? null,
    approvedBy: (data.approvedBy as string | null) ?? null,
    approvedByName: (data.approvedByName as string | null) ?? null,
    approvedByRole: (data.approvedByRole as UserRole | null) ?? null,
    isRetroactive: Boolean(data.isRetroactive ?? false),
    createdAt: data.createdAt as Timestamp | undefined,
  };
}

function mapCheckInRequest(id: string, data: Record<string, unknown>): CheckInRequest {
  return {
    id,
    studentId: String(data.studentId ?? ''),
    studentUid: (data.studentUid as string | null) ?? null,
    studentName: String(data.studentName ?? ''),
    poloId: String(data.poloId ?? ''),
    poloName: (data.poloName as string | null) ?? null,
    isVisitor: Boolean(data.isVisitor ?? false),
    homePoloId: (data.homePoloId as string | null) ?? null,
    homePoloName: (data.homePoloName as string | null) ?? null,
    professorId: String(data.professorId ?? ''),
    scheduleId: String(data.scheduleId ?? ''),
    scheduleTitle: String(data.scheduleTitle ?? 'Aula de Jiu-Jitsu'),
    scheduleTime: String(data.scheduleTime ?? ''),
    date: String(data.date ?? ''),
    status: (data.status as CheckInRequestStatus) ?? 'pendente',
    reviewedBy: (data.reviewedBy as string | null) ?? null,
    reviewedByName: (data.reviewedByName as string | null) ?? null,
    reviewedByRole: (data.reviewedByRole as UserRole | null) ?? null,
    reviewedAt: (data.reviewedAt as Timestamp | null) ?? null,
    createdAt: (data.createdAt as Timestamp | null) ?? null,
  };
}

export async function getDailyQrCode(
  poloId: string,
  date = getTodayDateString(),
): Promise<DailyQrCode | null> {
  const firestore = getDb();
  const docId = `${poloId}_${date}`;
  const snap = await getDoc(doc(firestore, 'dailyQrCodes', docId));
  if (!snap.exists()) return null;
  return mapQr(snap.id, snap.data());
}

export async function generateDailyQrCode(
  poloId: string,
  user: UserProfile,
): Promise<DailyQrCode> {
  const firestore = getDb();
  const date = getTodayDateString();
  const docId = `${poloId}_${date}`;
  const token =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  const expiresAt = Timestamp.fromDate(getEndOfTodayDate());

  await setDoc(doc(firestore, 'dailyQrCodes', docId), {
    poloId,
    date,
    token,
    generatedBy: user.uid,
    generatedByName: user.name,
    expiresAt,
    createdAt: serverTimestamp(),
  });

  return {
    id: docId,
    poloId,
    date,
    token,
    generatedBy: user.uid,
    generatedByName: user.name,
    expiresAt,
  };
}

export function buildQrPayloadString(qr: Pick<DailyQrCode, 'poloId' | 'date' | 'token'>): string {
  return JSON.stringify({
    v: 1,
    poloId: qr.poloId,
    date: qr.date,
    token: qr.token,
  });
}

export function subscribeTodayAttendances(
  poloId: string,
  date: string,
  onChange: (items: Attendance[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  const q = query(
    collection(firestore, 'attendances'),
    where('poloId', '==', poloId),
    where('date', '==', date),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    q,
    (snap) => {
      onChange(snap.docs.map((d) => mapAttendance(d.id, d.data())));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function checkStudentCheckedInToday(
  studentId: string,
  date = getTodayDateString(),
): Promise<boolean> {
  const firestore = getDb();
  const snap = await getDoc(doc(firestore, 'attendances', `${studentId}_${date}`));
  return snap.exists();
}

export async function getAttendanceByStudentAndDate(
  studentId: string,
  date: string,
): Promise<Attendance | null> {
  const firestore = getDb();
  const snap = await getDoc(doc(firestore, 'attendances', `${studentId}_${date}`));
  if (!snap.exists()) return null;
  return mapAttendance(snap.id, snap.data());
}

export async function listStudentAttendances(
  studentId: string,
  maxItems = 60,
  options?: { poloId?: string; studentUid?: string | null },
): Promise<Attendance[]> {
  const firestore = getDb();
  const constraints: QueryConstraint[] = [where('studentId', '==', studentId)];
  if (options?.poloId) {
    constraints.push(where('poloId', '==', options.poloId));
  } else if (options?.studentUid && options.studentUid !== studentId) {
    constraints.push(where('studentUid', '==', options.studentUid));
  }
  constraints.push(orderBy('date', 'desc'), limit(maxItems));

  const q = query(collection(firestore, 'attendances'), ...constraints);
  const snap = await getDocs(q);
  return snap.docs.map((d) => mapAttendance(d.id, d.data()));
}

export async function performQrCheckIn(params: {
  student: Student;
  userUid: string;
  rawQrText: string;
  userProfile?: UserProfile | null;
  billingSettings?: BillingSettings | null;
  homePoloName?: string | null;
}): Promise<{ date: string; poloId: string; poloName: string | null; isVisitor: boolean }> {
  const firestore = getDb();
  const { student, userUid, rawQrText } = params;

  if (student.status !== 'ativo') {
    throw new Error('Sua matrícula não está ativa. Procure seu professor.');
  }

  const settings = params.billingSettings ?? (await getBillingSettings().catch(() => null));
  const accessCheck = evaluateMemberCheckInAccess({
    userProfile: params.userProfile,
    studentProfile: student,
    billingSettings: settings,
  });
  if (!accessCheck.allowed) {
    throw new Error(accessCheck.message);
  }

  const parsed = parseQrPayload(rawQrText);
  if (!parsed) {
    throw new Error('QR Code não reconhecido. Aponte para o QR gerado pelo seu professor hoje.');
  }

  const today = getTodayDateString();
  if (parsed.date !== today) {
    throw new Error(
      `Este QR Code é do dia ${parsed.date} e não é válido para hoje (${today}).`,
    );
  }

  const poloSnap = await getDoc(doc(firestore, 'polos', parsed.poloId));
  if (!poloSnap.exists() || poloSnap.data().active === false) {
    throw new Error('Este polo não está ativo para receber check-ins.');
  }
  const visitedPoloName = String(poloSnap.data().name ?? '').trim() || null;
  const isVisitor = Boolean(student.poloId && parsed.poloId !== student.poloId);

  const attendanceId = `${student.id}_${today}`;
  const existingSnap = await getDoc(doc(firestore, 'attendances', attendanceId));
  if (existingSnap.exists()) {
    throw new Error('Sua presença de hoje já foi registrada!');
  }

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'attendances', attendanceId), {
    studentId: student.id,
    studentUid: userUid,
    studentName: student.fullName,
    poloId: parsed.poloId,
    poloName: visitedPoloName,
    isVisitor,
    homePoloId: student.poloId || null,
    homePoloName: params.homePoloName ?? null,
    professorId: student.professorId,
    date: today,
    qrToken: parsed.token,
    method: 'qr',
    checkedInByUid: userUid,
    checkedInByName: student.fullName,
    checkedInByRole: params.userProfile?.role ?? student.memberRole ?? 'aluno',
    createdAt: serverTimestamp(),
  });

  batch.update(doc(firestore, 'students', student.id), {
    classesSinceLastBelt: increment(1),
    totalClasses: increment(1),
    lastCheckInDate: today,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { date: today, poloId: parsed.poloId, poloName: visitedPoloName, isVisitor };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'permission-denied') {
      throw new Error(
        'QR Code inválido, expirado ou substituído pelo professor. Peça para o professor exibir o código atual.',
      );
    }
    throw err;
  }
}

/**
 * Aluno solicita check-in em uma aula agendada para hoje; o professor aprova ou recusa.
 */
export async function submitStudentCheckInRequest(params: {
  student: Student;
  userUid: string;
  schedule: ClassSchedule;
  userProfile?: UserProfile | null;
  billingSettings?: BillingSettings | null;
  poloName?: string | null;
  homePoloName?: string | null;
}): Promise<CheckInRequest> {
  const firestore = getDb();
  const { student, userUid, schedule } = params;

  if (student.status !== 'ativo') {
    throw new Error('Sua matrícula não está ativa. Procure seu professor.');
  }

  const settings = params.billingSettings ?? (await getBillingSettings().catch(() => null));
  const accessCheck = evaluateMemberCheckInAccess({
    userProfile: params.userProfile,
    studentProfile: student,
    billingSettings: settings,
  });
  if (!accessCheck.allowed) {
    throw new Error(accessCheck.message);
  }

  if (!schedule.active) {
    throw new Error('Esta aula não está ativa no momento.');
  }

  const isVisitor = Boolean(student.poloId && schedule.poloId !== student.poloId);
  let resolvedPoloName = params.poloName ?? null;
  if (!resolvedPoloName) {
    const poloSnap = await getDoc(doc(firestore, 'polos', schedule.poloId)).catch(() => null);
    if (poloSnap && poloSnap.exists()) {
      resolvedPoloName = String(poloSnap.data().name ?? '').trim() || null;
    }
  }

  const now = new Date();
  const today = getTodayDateString(now);

  if (schedule.cancelledDates?.[today]) {
    const cancelReason = schedule.cancelledDates[today].reason;
    throw new Error(
      cancelReason
        ? `Esta aula foi cancelada hoje: ${cancelReason}`
        : 'Esta aula foi cancelada hoje pelo professor.',
    );
  }

  if (!schedule.daysOfWeek.includes(now.getDay())) {
    throw new Error('Esta aula não acontece hoje.');
  }

  const windowInfo = getScheduleWindowInfo(schedule, now);
  if (windowInfo.state === 'upcoming') {
    throw new Error(`O check-in para esta aula abre às ${windowInfo.opensAt}.`);
  }
  if (windowInfo.state === 'ended') {
    throw new Error('O horário de check-in desta aula já foi encerrado.');
  }

  const docId = `${student.id}_${today}`;

  const [existingAtt, existingReq] = await Promise.all([
    getDoc(doc(firestore, 'attendances', docId)),
    getDoc(doc(firestore, 'checkInRequests', docId)),
  ]);

  if (existingAtt.exists()) {
    throw new Error('Sua presença de hoje já foi confirmada!');
  }

  if (existingReq.exists()) {
    const reqStatus = existingReq.data().status as CheckInRequestStatus | undefined;
    if (reqStatus === 'pendente') {
      throw new Error('Você já enviou um check-in hoje. Aguarde a aprovação do professor.');
    }
    if (reqStatus === 'aprovado') {
      throw new Error('Seu check-in de hoje já foi aprovado!');
    }
    throw new Error(
      'Seu pedido de check-in de hoje foi recusado pelo professor. Caso esteja no tatame, utilize o QR Code.',
    );
  }

  const scheduleTime = formatScheduleTimeRange(schedule);

  await setDoc(doc(firestore, 'checkInRequests', docId), {
    studentId: student.id,
    studentUid: userUid,
    studentName: student.fullName,
    poloId: schedule.poloId,
    poloName: resolvedPoloName,
    isVisitor,
    homePoloId: student.poloId || null,
    homePoloName: params.homePoloName ?? null,
    professorId: schedule.professorId || student.professorId,
    scheduleId: schedule.id,
    scheduleTitle: schedule.title,
    scheduleTime,
    date: today,
    status: 'pendente',
    reviewedBy: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: serverTimestamp(),
  });

  return {
    id: docId,
    studentId: student.id,
    studentUid: userUid,
    studentName: student.fullName,
    poloId: schedule.poloId,
    poloName: resolvedPoloName,
    isVisitor,
    homePoloId: student.poloId || null,
    homePoloName: params.homePoloName ?? null,
    professorId: schedule.professorId || student.professorId,
    scheduleId: schedule.id,
    scheduleTitle: schedule.title,
    scheduleTime,
    date: today,
    status: 'pendente',
  };
}

export function subscribeStudentTodayCheckInRequest(
  studentId: string,
  date: string,
  onChange: (item: CheckInRequest | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  const ref = doc(firestore, 'checkInRequests', `${studentId}_${date}`);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      onChange(mapCheckInRequest(snap.id, snap.data()));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribePoloTodayCheckInRequests(
  poloId: string,
  date: string,
  onChange: (items: CheckInRequest[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  const q = query(
    collection(firestore, 'checkInRequests'),
    where('poloId', '==', poloId),
    where('date', '==', date),
  );
  return onSnapshot(
    q,
    (snap) => {
      const mapped = snap.docs.map((d) => mapCheckInRequest(d.id, d.data()));
      mapped.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onChange(mapped);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function approveCheckInRequest(
  request: CheckInRequest,
  reviewer: UserProfile,
): Promise<{ alreadyCounted: boolean }> {
  const firestore = getDb();
  const attendanceId = `${request.studentId}_${request.date}`;
  const existingAtt = await getDoc(doc(firestore, 'attendances', attendanceId));
  const batch = writeBatch(firestore);

  if (!existingAtt.exists()) {
    batch.set(doc(firestore, 'attendances', attendanceId), {
      studentId: request.studentId,
      studentUid: request.studentUid ?? null,
      studentName: request.studentName,
      poloId: request.poloId,
      poloName: request.poloName ?? null,
      isVisitor: Boolean(request.isVisitor),
      homePoloId: request.homePoloId ?? null,
      homePoloName: request.homePoloName ?? null,
      professorId: reviewer.uid,
      date: request.date,
      qrToken: '',
      method: 'checkin',
      scheduleId: request.scheduleId,
      scheduleTitle: request.scheduleTitle,
      scheduleTime: request.scheduleTime,
      checkedInByUid: request.studentUid ?? request.studentId,
      checkedInByName: request.studentName,
      checkedInByRole: 'aluno',
      approvedBy: reviewer.uid,
      approvedByName: reviewer.name,
      approvedByRole: reviewer.role,
      createdAt: serverTimestamp(),
    });

    batch.update(doc(firestore, 'students', request.studentId), {
      classesSinceLastBelt: increment(1),
      totalClasses: increment(1),
      lastCheckInDate: request.date,
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(firestore, 'checkInRequests', request.id), {
    status: 'aprovado',
    reviewedBy: reviewer.uid,
    reviewedByName: reviewer.name,
    reviewedByRole: reviewer.role,
    reviewedAt: serverTimestamp(),
  });

  await batch.commit();
  return { alreadyCounted: existingAtt.exists() };
}

export async function rejectCheckInRequest(
  request: CheckInRequest,
  reviewer: UserProfile,
): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'checkInRequests', request.id), {
    status: 'recusado',
    reviewedBy: reviewer.uid,
    reviewedByName: reviewer.name,
    reviewedByRole: reviewer.role,
    reviewedAt: serverTimestamp(),
  });
}

export async function approveAllPendingCheckInRequests(
  requests: CheckInRequest[],
  reviewer: UserProfile,
): Promise<number> {
  const pending = requests.filter((r) => r.status === 'pendente');
  let approvedCount = 0;
  for (const req of pending) {
    await approveCheckInRequest(req, reviewer);
    approvedCount += 1;
  }
  return approvedCount;
}

/**
 * Check-in de treino próprio para Monitor, Professor ou Administrador.
 * Aprovado automaticamente, sem necessidade de fila de aprovação.
 */
export async function performStaffSelfCheckIn(params: {
  user: UserProfile;
  poloId: string;
  poloName?: string | null;
  schedule?: ClassSchedule | null;
  linkedStudent?: Student | null;
  billingSettings?: BillingSettings | null;
}): Promise<{ attendanceId: string; date: string; updatedStudent: boolean }> {
  const firestore = getDb();
  const { user, poloId, schedule, linkedStudent } = params;

  if (!poloId) {
    throw new Error('Selecione um polo para registrar seu treino.');
  }

  const settings = params.billingSettings ?? (await getBillingSettings().catch(() => null));
  const accessCheck = evaluateMemberCheckInAccess({
    userProfile: user,
    studentProfile: linkedStudent,
    billingSettings: settings,
  });
  if (!accessCheck.allowed) {
    throw new Error(accessCheck.message);
  }

  const today = getTodayDateString();
  const targetStudentId = linkedStudent?.id ?? user.uid;
  const attendanceId = `${targetStudentId}_${today}`;

  const existingSnap = await getDoc(doc(firestore, 'attendances', attendanceId));
  if (existingSnap.exists()) {
    throw new Error('Seu check-in de hoje já foi registrado!');
  }

  const homePoloId = linkedStudent?.poloId || user.poloIds[0] || null;
  const isVisitor = Boolean(homePoloId && poloId !== homePoloId);
  let resolvedPoloName = params.poloName ?? null;
  if (!resolvedPoloName) {
    const poloSnap = await getDoc(doc(firestore, 'polos', poloId)).catch(() => null);
    if (poloSnap && poloSnap.exists()) {
      resolvedPoloName = String(poloSnap.data().name ?? '').trim() || null;
    }
  }

  const batch = writeBatch(firestore);
  const scheduleTime = schedule ? formatScheduleTimeRange(schedule) : null;

  batch.set(doc(firestore, 'attendances', attendanceId), {
    studentId: targetStudentId,
    studentUid: user.uid,
    studentName: linkedStudent?.fullName || user.name,
    poloId,
    poloName: resolvedPoloName,
    isVisitor,
    homePoloId,
    homePoloName: null,
    professorId: schedule?.professorId || user.uid,
    date: today,
    qrToken: '',
    method: 'checkin',
    scheduleId: schedule?.id ?? null,
    scheduleTitle: schedule?.title ?? 'Treino da Equipe',
    scheduleTime,
    checkedInByUid: user.uid,
    checkedInByName: linkedStudent?.fullName || user.name,
    checkedInByRole: user.role,
    approvedBy: user.uid,
    approvedByName: `${user.name} (Autoaprovado)`,
    approvedByRole: user.role,
    createdAt: serverTimestamp(),
  });

  const shouldUpdateStudent = Boolean(
    linkedStudent &&
      linkedStudent.status === 'ativo' &&
      linkedStudent.lastCheckInDate !== today,
  );

  if (shouldUpdateStudent && linkedStudent) {
    batch.update(doc(firestore, 'students', linkedStudent.id), {
      classesSinceLastBelt: increment(1),
      totalClasses: increment(1),
      lastCheckInDate: today,
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return { attendanceId, date: today, updatedStudent: shouldUpdateStudent };
}

/**
 * Check-in via QR Code para Monitor, Professor ou Administrador (autoaprovado).
 */
export async function performStaffQrCheckIn(params: {
  user: UserProfile;
  rawQrText: string;
  linkedStudent?: Student | null;
  billingSettings?: BillingSettings | null;
}): Promise<{ attendanceId: string; date: string; poloId: string; updatedStudent: boolean }> {
  const firestore = getDb();
  const { user, rawQrText, linkedStudent } = params;

  const settings = params.billingSettings ?? (await getBillingSettings().catch(() => null));
  const accessCheck = evaluateMemberCheckInAccess({
    userProfile: user,
    studentProfile: linkedStudent,
    billingSettings: settings,
  });
  if (!accessCheck.allowed) {
    throw new Error(accessCheck.message);
  }

  const parsed = parseQrPayload(rawQrText);
  if (!parsed) {
    throw new Error('QR Code não reconhecido. Aponte para o QR gerado hoje.');
  }

  const today = getTodayDateString();
  if (parsed.date !== today) {
    throw new Error(
      `Este QR Code é do dia ${parsed.date} e não é válido para hoje (${today}).`,
    );
  }

  const poloSnap = await getDoc(doc(firestore, 'polos', parsed.poloId));
  if (!poloSnap.exists() || poloSnap.data().active === false) {
    throw new Error('Este polo não está ativo para receber check-ins.');
  }
  const visitedPoloName = String(poloSnap.data().name ?? '').trim() || null;
  const homePoloId = linkedStudent?.poloId || user.poloIds[0] || null;
  const isVisitor = Boolean(homePoloId && parsed.poloId !== homePoloId);

  const targetStudentId = linkedStudent?.id ?? user.uid;
  const attendanceId = `${targetStudentId}_${today}`;

  const existingSnap = await getDoc(doc(firestore, 'attendances', attendanceId));
  if (existingSnap.exists()) {
    throw new Error('Seu check-in de hoje já foi registrado!');
  }

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'attendances', attendanceId), {
    studentId: targetStudentId,
    studentUid: user.uid,
    studentName: linkedStudent?.fullName || user.name,
    poloId: parsed.poloId,
    poloName: visitedPoloName,
    isVisitor,
    homePoloId,
    homePoloName: null,
    professorId: user.uid,
    date: today,
    qrToken: parsed.token,
    method: 'qr',
    scheduleId: null,
    scheduleTitle: 'Treino via QR Code',
    scheduleTime: null,
    checkedInByUid: user.uid,
    checkedInByName: linkedStudent?.fullName || user.name,
    checkedInByRole: user.role,
    approvedBy: user.uid,
    approvedByName: `${user.name} (Autoaprovado)`,
    approvedByRole: user.role,
    createdAt: serverTimestamp(),
  });

  const shouldUpdateStudent = Boolean(
    linkedStudent &&
      linkedStudent.status === 'ativo' &&
      linkedStudent.lastCheckInDate !== today,
  );

  if (shouldUpdateStudent && linkedStudent) {
    batch.update(doc(firestore, 'students', linkedStudent.id), {
      classesSinceLastBelt: increment(1),
      totalClasses: increment(1),
      lastCheckInDate: today,
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return {
    attendanceId,
    date: today,
    poloId: parsed.poloId,
    updatedStudent: shouldUpdateStudent,
  };
}

export function subscribeStudentTodayAttendance(
  studentId: string,
  date: string,
  onChange: (item: Attendance | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const firestore = getDb();
  const ref = doc(firestore, 'attendances', `${studentId}_${date}`);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange(null);
        return;
      }
      onChange(mapAttendance(snap.id, snap.data()));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function recordManualAttendance(params: {
  student: Student;
  date: string;
  actor: UserProfile;
  schedule?: ClassSchedule | null;
  poloIdOverride?: string;
  targetRole?: UserRole | null;
}): Promise<{
  attendanceId: string;
  date: string;
  isRetroactive: boolean;
  updatedCounters: {
    totalClasses: number;
    classesSinceLastBelt: number;
    lastCheckInDate: string;
  };
}> {
  const firestore = getDb();
  const { student, date, actor, schedule, poloIdOverride, targetRole } = params;

  const effectivePoloId = (poloIdOverride ?? student.poloId ?? '').trim();
  if (!effectivePoloId) {
    throw new Error('Selecione o polo onde o treino aconteceu.');
  }

  const resolvedRole = targetRole ?? student.memberRole ?? 'aluno';
  if (
    !canStaffManageStudentAttendance(
      actor,
      { ...student, poloId: effectivePoloId },
      { targetRole: resolvedRole },
    )
  ) {
    throw new Error('Você não tem permissão para lançar presença para este integrante.');
  }

  if (student.status !== 'ativo') {
    throw new Error('Apenas integrantes ativos podem receber presença manual.');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Informe uma data válida no formato YYYY-MM-DD.');
  }

  const today = getTodayDateString();
  if (date > today) {
    throw new Error('Não é possível lançar presença para uma data futura.');
  }

  const attendanceId = `${student.id}_${date}`;
  const studentRef = doc(firestore, 'students', student.id);
  const attRef = doc(firestore, 'attendances', attendanceId);
  const reqRef = doc(firestore, 'checkInRequests', attendanceId);

  const [studentSnap, existingAtt, existingReq] = await Promise.all([
    getDoc(studentRef).catch(() => null),
    getDoc(attRef),
    getDoc(reqRef).catch(() => null),
  ]);

  if (existingAtt.exists()) {
    throw new Error('Este integrante já possui presença registrada nesta data.');
  }

  const isRetroactive = date < today;
  const scheduleTime = schedule ? formatScheduleTimeRange(schedule) : null;

  const batch = writeBatch(firestore);
  batch.set(attRef, {
    studentId: student.id,
    studentUid: student.uid ?? null,
    studentName: student.fullName,
    poloId: effectivePoloId,
    professorId: schedule?.professorId || student.professorId || actor.uid,
    date,
    qrToken: '',
    method: 'manual',
    scheduleId: schedule?.id ?? null,
    scheduleTitle:
      schedule?.title ?? (isRetroactive ? 'Presença Retroativa' : 'Presença Manual'),
    scheduleTime,
    checkedInByUid: actor.uid,
    checkedInByName: actor.name,
    checkedInByRole: actor.role,
    approvedBy: actor.uid,
    approvedByName: actor.name,
    approvedByRole: actor.role,
    isRetroactive,
    createdAt: serverTimestamp(),
  });

  let updatedCounters: {
    totalClasses: number;
    classesSinceLastBelt: number;
    lastCheckInDate: string;
  };

  if (studentSnap && studentSnap.exists()) {
    const sData = studentSnap.data();
    updatedCounters = computeAttendanceCountersOnAdd({
      totalClasses: Number(sData.totalClasses ?? student.totalClasses ?? 0),
      classesSinceLastBelt: Number(
        sData.classesSinceLastBelt ?? student.classesSinceLastBelt ?? 0,
      ),
      lastCheckInDate:
        (sData.lastCheckInDate as string | null) ?? student.lastCheckInDate ?? null,
      currentBeltDate: String(sData.currentBeltDate ?? student.currentBeltDate ?? ''),
      attendanceDate: date,
    });

    batch.update(studentRef, {
      classesSinceLastBelt: updatedCounters.classesSinceLastBelt,
      totalClasses: updatedCounters.totalClasses,
      lastCheckInDate: updatedCounters.lastCheckInDate,
      updatedAt: serverTimestamp(),
    });
  } else {
    updatedCounters = computeAttendanceCountersOnAdd({
      totalClasses: Number(student.totalClasses ?? 0),
      classesSinceLastBelt: Number(student.classesSinceLastBelt ?? 0),
      lastCheckInDate: student.lastCheckInDate ?? null,
      currentBeltDate: student.currentBeltDate || today,
      attendanceDate: date,
    });

    if (
      actor.role === 'admin' ||
      actor.role === 'developer' ||
      actor.role === 'professor'
    ) {
      batch.set(studentRef, {
        uid: student.uid ?? student.id,
        memberRole: resolvedRole,
        fullName: student.fullName,
        email: student.email.trim().toLowerCase(),
        phone: student.phone ?? '',
        birthDate: student.birthDate ?? '',
        emergencyContact: student.emergencyContact ?? '',
        poloId:
          student.poloId ||
          (resolvedRole === 'admin' || resolvedRole === 'developer'
            ? ''
            : effectivePoloId),
        professorId: student.professorId ?? '',
        status: 'ativo',
        approvalStatus: 'aprovado',
        currentBelt:
          student.currentBelt || (resolvedRole === 'professor' ? 'preta' : 'branca'),
        stripes: student.stripes ?? 0,
        currentBeltDate: student.currentBeltDate || today,
        classesSinceLastBelt: updatedCounters.classesSinceLastBelt,
        totalClasses: updatedCounters.totalClasses,
        lastCheckInDate: updatedCounters.lastCheckInDate,
        paymentStatus: student.paymentStatus ?? 'pendente',
        dueDay: student.dueDay || 5,
        billingExempt: Boolean(student.billingExempt),
        enrolledAt: student.enrolledAt || today,
        deactivatedAt: null,
        photoUrl: student.photoUrl ?? null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (existingReq && existingReq.exists()) {
    const reqStatus = existingReq.data().status as CheckInRequestStatus | undefined;
    if (reqStatus === 'pendente' || reqStatus === 'recusado') {
      batch.update(reqRef, {
        status: 'aprovado',
        reviewedBy: actor.uid,
        reviewedByName: actor.name,
        reviewedByRole: actor.role,
        reviewedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();
  return {
    attendanceId,
    date,
    isRetroactive,
    updatedCounters,
  };
}

export async function undoAttendance(params: {
  attendance: Pick<Attendance, 'id' | 'studentId' | 'studentUid' | 'poloId' | 'date'>;
  actor: UserProfile;
  targetRole?: UserRole | null;
}): Promise<{
  alreadyRemoved: boolean;
  updatedCounters: {
    totalClasses: number;
    classesSinceLastBelt: number;
    lastCheckInDate: string | null;
  } | null;
}> {
  const firestore = getDb();
  const { attendance, actor, targetRole } = params;

  if (!canStaffUndoAttendanceRecord(actor, attendance, { targetRole })) {
    throw new Error('Você não tem permissão para desfazer esta presença.');
  }

  const attRef = doc(firestore, 'attendances', attendance.id);
  const reqId = `${attendance.studentId}_${attendance.date}`;
  const reqRef = doc(firestore, 'checkInRequests', reqId);
  const studentRef = doc(firestore, 'students', attendance.studentId);

  const isGlobalStaff = actor.role === 'admin' || actor.role === 'developer';

  const [attSnap, reqSnap, studentSnap, recentAttendances] = await Promise.all([
    getDoc(attRef),
    getDoc(reqRef).catch(() => null),
    getDoc(studentRef).catch(() => null),
    listStudentAttendances(attendance.studentId, 20, {
      poloId: isGlobalStaff ? undefined : attendance.poloId,
    }).catch(() => []),
  ]);

  if (!attSnap.exists()) {
    return { alreadyRemoved: true, updatedCounters: null };
  }

  const batch = writeBatch(firestore);
  batch.delete(attRef);

  if (reqSnap && reqSnap.exists()) {
    batch.delete(reqRef);
  }

  let updatedCounters: {
    totalClasses: number;
    classesSinceLastBelt: number;
    lastCheckInDate: string | null;
  } | null = null;

  if (studentSnap && studentSnap.exists()) {
    const sData = studentSnap.data();
    updatedCounters = computeAttendanceCountersOnUndo({
      totalClasses: Number(sData.totalClasses ?? 0),
      classesSinceLastBelt: Number(sData.classesSinceLastBelt ?? 0),
      lastCheckInDate: (sData.lastCheckInDate as string | null) ?? null,
      currentBeltDate: String(sData.currentBeltDate ?? ''),
      removedDate: attendance.date,
      remainingDatesDesc: recentAttendances.map((item) => item.date),
    });

    batch.update(studentRef, {
      classesSinceLastBelt: updatedCounters.classesSinceLastBelt,
      totalClasses: updatedCounters.totalClasses,
      lastCheckInDate: updatedCounters.lastCheckInDate,
      updatedAt: serverTimestamp(),
    });
  } else if (Boolean(attSnap.data().isVisitor)) {
    // Visitante de outro polo: decrementa o contador do aluno sem expor a ficha para leitura
    batch.update(studentRef, {
      classesSinceLastBelt: increment(-1),
      totalClasses: increment(-1),
      lastCheckInDate: null,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    if (!studentSnap && Boolean(attSnap.data().isVisitor) && code === 'permission-denied') {
      const fallbackBatch = writeBatch(firestore);
      fallbackBatch.delete(attRef);
      if (reqSnap && reqSnap.exists()) {
        fallbackBatch.delete(reqRef);
      }
      await fallbackBatch.commit();
    } else {
      throw err;
    }
  }
  return { alreadyRemoved: false, updatedCounters };
}

export async function undoCheckInRequestDecision(request: CheckInRequest): Promise<void> {
  const firestore = getDb();
  await updateDoc(doc(firestore, 'checkInRequests', request.id), {
    status: 'pendente',
    reviewedBy: null,
    reviewedByName: null,
    reviewedByRole: null,
    reviewedAt: null,
  });
}

export async function cancelPendingCheckInRequest(requestId: string): Promise<void> {
  const firestore = getDb();
  await deleteDoc(doc(firestore, 'checkInRequests', requestId));
}
