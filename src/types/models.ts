import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'developer' | 'admin' | 'professor' | 'monitor' | 'aluno';

export type BeltColor =
  | 'branca'
  | 'cinza'
  | 'amarela'
  | 'laranja'
  | 'verde'
  | 'azul'
  | 'roxa'
  | 'marrom'
  | 'preta';

export type StudentStatus = 'ativo' | 'inativo' | 'pendente_aprovacao';
export type ApprovalStatus = 'aprovado' | 'pendente' | 'recusado';
export type PaymentStatus = 'pago' | 'pendente' | 'atrasado';
export type PaymentMethod = 'pix' | 'cartao' | 'dinheiro';

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  poloIds: string[];
  active: boolean;
  photoUrl?: string | null;
  createdAt?: Timestamp | string | null;
}

export interface ProfessorSummary {
  uid: string;
  name: string;
}

export interface Polo {
  id: string;
  name: string;
  address: string;
  active: boolean;
  professorIds: string[];
  professorSummaries: ProfessorSummary[];
  monitorIds: string[];
  activeStudentsCount: number;
  createdAt?: Timestamp | string | null;
}

export interface Student {
  id: string;
  uid?: string | null;
  fullName: string;
  email: string;
  phone: string;
  birthDate: string;
  emergencyContact: string;
  poloId: string;
  professorId: string;
  status: StudentStatus;
  approvalStatus: ApprovalStatus;
  currentBelt: BeltColor;
  stripes: number;
  currentBeltDate: string;
  classesSinceLastBelt: number;
  totalClasses: number;
  lastCheckInDate?: string | null;
  paymentStatus: PaymentStatus;
  dueDay: number;
  enrolledAt: string;
  deactivatedAt?: string | null;
  photoUrl?: string | null;
  weightKg?: number | null;
  heightCm?: number | null;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export interface BeltHistoryEntry {
  id: string;
  belt: BeltColor;
  stripes: number;
  date: string;
  awardedBy: string;
  awardedByName?: string;
  notes?: string;
}

export interface DailyQrCode {
  id: string;
  poloId: string;
  date: string;
  token: string;
  generatedBy: string;
  generatedByName?: string;
  expiresAt: Timestamp;
  createdAt?: Timestamp;
}

export type AttendanceMethod = 'qr' | 'checkin';
export type CheckInRequestStatus = 'pendente' | 'aprovado' | 'recusado';

export interface ClassSchedule {
  id: string;
  poloId: string;
  professorId: string;
  professorName: string;
  title: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  active: boolean;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export interface CheckInRequest {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  poloId: string;
  professorId: string;
  scheduleId: string;
  scheduleTitle: string;
  scheduleTime: string;
  date: string;
  status: CheckInRequestStatus;
  reviewedBy?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface Attendance {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  poloId: string;
  professorId: string;
  date: string;
  qrToken: string;
  method?: AttendanceMethod;
  scheduleId?: string | null;
  scheduleTitle?: string | null;
  scheduleTime?: string | null;
  approvedBy?: string | null;
  approvedByName?: string | null;
  createdAt?: Timestamp;
}

export interface Payment {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  poloId: string;
  referenceMonth: string;
  amount: number;
  dueDate: string;
  paidAt?: string | null;
  status: PaymentStatus;
  method?: PaymentMethod | null;
  updatedAt?: Timestamp | string | null;
}
