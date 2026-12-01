import {
  collection,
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
  return {
    id,
    studentId: String(data.studentId ?? ''),
    studentUid: (data.studentUid as string | null) ?? null,
    studentName: String(data.studentName ?? ''),
    poloId: String(data.poloId ?? ''),
    professorId: String(data.professorId ?? ''),
    date: String(data.date ?? ''),
    qrToken: String(data.qrToken ?? ''),
    method: (data.method as AttendanceMethod | undefined) ?? (data.qrToken ? 'qr' : 'checkin'),
    scheduleId: (data.scheduleId as string | null) ?? null,
    scheduleTitle: (data.scheduleTitle as string | null) ?? null,
    scheduleTime: (data.scheduleTime as string | null) ?? null,
    approvedBy: (data.approvedBy as string | null) ?? null,
    approvedByName: (data.approvedByName as string | null) ?? null,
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
    professorId: String(data.professorId ?? ''),
    scheduleId: String(data.scheduleId ?? ''),
    scheduleTitle: String(data.scheduleTitle ?? 'Aula de Jiu-Jitsu'),
    scheduleTime: String(data.scheduleTime ?? ''),
    date: String(data.date ?? ''),
    status: (data.status as CheckInRequestStatus) ?? 'pendente',
    reviewedBy: (data.reviewedBy as string | null) ?? null,
    reviewedByName: (data.reviewedByName as string | null) ?? null,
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
}): Promise<{ date: string }> {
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

  if (parsed.poloId !== student.poloId) {
    throw new Error('Este QR Code pertence a outro polo da rede IFPJJ.');
  }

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
    poloId: student.poloId,
    professorId: student.professorId,
    date: today,
    qrToken: parsed.token,
    method: 'qr',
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
    return { date: today };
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

  if (!schedule.active || schedule.poloId !== student.poloId) {
    throw new Error('Esta aula não está disponível para o seu polo.');
  }

  const now = new Date();
  const today = getTodayDateString(now);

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
    poloId: student.poloId,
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
    poloId: student.poloId,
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
      professorId: reviewer.uid,
      date: request.date,
      qrToken: '',
      method: 'checkin',
      scheduleId: request.scheduleId,
      scheduleTitle: request.scheduleTitle,
      scheduleTime: request.scheduleTime,
      approvedBy: reviewer.uid,
      approvedByName: reviewer.name,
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

  const batch = writeBatch(firestore);
  const scheduleTime = schedule ? formatScheduleTimeRange(schedule) : null;

  batch.set(doc(firestore, 'attendances', attendanceId), {
    studentId: targetStudentId,
    studentUid: user.uid,
    studentName: linkedStudent?.fullName || user.name,
    poloId,
    professorId: schedule?.professorId || user.uid,
    date: today,
    qrToken: '',
    method: 'checkin',
    scheduleId: schedule?.id ?? null,
    scheduleTitle: schedule?.title ?? 'Treino da Equipe',
    scheduleTime,
    approvedBy: user.uid,
    approvedByName: `${user.name} (Autoaprovado)`,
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

  const isGlobal = user.role === 'admin' || user.role === 'developer';
  if (!isGlobal && !user.poloIds.includes(parsed.poloId)) {
    throw new Error('Este QR Code pertence a um polo ao qual você não está vinculado.');
  }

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
    professorId: user.uid,
    date: today,
    qrToken: parsed.token,
    method: 'qr',
    scheduleId: null,
    scheduleTitle: 'Treino via QR Code',
    scheduleTime: null,
    approvedBy: user.uid,
    approvedByName: `${user.name} (Autoaprovado)`,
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
