import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'developer' | 'admin' | 'professor' | 'monitor' | 'aluno';
export type PayingRole = 'developer' | 'professor' | 'monitor' | 'aluno';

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

export type AthleteGender = 'masculino' | 'feminino';

export type StudentStatus = 'ativo' | 'inativo' | 'pendente_aprovacao';
export type ApprovalStatus = 'aprovado' | 'pendente' | 'recusado';
export type PaymentStatus =
  | 'pago'
  | 'pendente'
  | 'atrasado'
  | 'bolsista'
  | 'isento'
  | 'dispensado_inativo'
  | 'estornado'
  | 'cancelado';
export type PaymentMethod = 'pix' | 'cartao' | 'dinheiro' | 'saldo_mp';
export type BillingMode = 'mp_recorrente' | 'mp_mensal_pix' | 'dinheiro' | 'bolsista';
export type PlanInterval = 'monthly' | 'quarterly' | 'semiannual' | 'annual';
export type SubscriptionStatus =
  | 'aguardando_adesao'
  | 'ativa'
  | 'atrasada'
  | 'pausada'
  | 'cancelada';
export type PaymentSource =
  | 'mercadopago_recorrente'
  | 'mercadopago_pix'
  | 'manual_dinheiro'
  | 'bolsista'
  | 'manual';
export type CashSettlementStatus = 'nao_aplicavel' | 'pendente_repasse' | 'repassado_admin';

export interface UserBillingFields {
  planId?: string | null;
  planName?: string | null;
  subscriptionId?: string | null;
  billingMode?: BillingMode;
  billingExempt?: boolean;
  scholarshipGrantedBy?: string | null;
  scholarshipReason?: string | null;
  paymentStatus?: PaymentStatus;
  dueDay?: number;
  accessValidUntil?: Timestamp | string | null;
  manualAccessOverrideUntil?: Timestamp | string | null;
}

export interface NotificationPreferences {
  payments: boolean;
  schedules: boolean;
}

export interface PushTokenRecord {
  id: string;
  uid: string;
  token: string;
  platform: 'ios' | 'android' | 'desktop' | 'web';
  userAgent: string;
  enabled: boolean;
  notifyPayments: boolean;
  notifySchedules: boolean;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export type PushAudienceType =
  | 'all'
  | 'students'
  | 'professors'
  | 'staff'
  | 'polo'
  | 'polo_monitors';

export type MuralNoticeCategory =
  | 'announcement'
  | 'schedule_cancelled'
  | 'schedule_day'
  | 'schedule_reminder'
  | 'payment'
  | 'event';

export type MuralNoticeScope = PushAudienceType | 'user';

export interface MuralNotice {
  id: string;
  title: string;
  body: string;
  category: MuralNoticeCategory;
  scope: MuralNoticeScope;
  poloId?: string | null;
  poloName?: string | null;
  targetUid?: string | null;
  imageUrl?: string | null;
  imagePath?: string | null;
  url: string;
  authorName: string;
  authorUid?: string | null;
  createdAt?: Timestamp | string | null;
  expiresAt?: Timestamp | string | null;
}

export interface PushBroadcast {
  id: string;
  title: string;
  body: string;
  audienceType: PushAudienceType;
  audienceLabel: string;
  poloId?: string | null;
  poloName?: string | null;
  imageUrl?: string | null;
  url: string;
  sentByUid: string;
  sentByName: string;
  targetUsersCount: number;
  tokenCount: number;
  sentCount: number;
  failedCount: number;
  createdAt?: Timestamp | string | null;
}

export interface UserProfile extends UserBillingFields {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  poloIds: string[];
  active: boolean;
  photoUrl?: string | null;
  notificationPreferences?: NotificationPreferences | null;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export interface ProfessorSummary {
  uid: string;
  name: string;
}

export interface Polo {
  id: string;
  name: string;
  address: string;
  notes?: string | null;
  monthlyFee?: number | null;
  isBillingExempt?: boolean;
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
  memberRole?: UserRole | null;
  fullName: string;
  email: string;
  phone: string;
  birthDate: string;
  gender?: AthleteGender | null;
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
  planId?: string | null;
  planName?: string | null;
  subscriptionId?: string | null;
  billingMode?: BillingMode;
  billingExempt?: boolean;
  scholarshipGrantedBy?: string | null;
  scholarshipReason?: string | null;
  accessValidUntil?: Timestamp | string | null;
  manualAccessOverrideUntil?: Timestamp | string | null;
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

export type AttendanceMethod = 'qr' | 'checkin' | 'manual';
export type CheckInRequestStatus = 'pendente' | 'aprovado' | 'recusado';

export interface ClassScheduleCancellation {
  reason?: string | null;
  cancelledBy: string;
  cancelledByName: string;
  cancelledAt?: string | null;
}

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
  cancelledDates?: Record<string, ClassScheduleCancellation>;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export interface CheckInRequest {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  poloId: string;
  poloName?: string | null;
  isVisitor?: boolean;
  homePoloId?: string | null;
  homePoloName?: string | null;
  professorId: string;
  scheduleId: string;
  scheduleTitle: string;
  scheduleTime: string;
  date: string;
  status: CheckInRequestStatus;
  reviewedBy?: string | null;
  reviewedByName?: string | null;
  reviewedByRole?: UserRole | null;
  reviewedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface Attendance {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  poloId: string;
  poloName?: string | null;
  isVisitor?: boolean;
  homePoloId?: string | null;
  homePoloName?: string | null;
  professorId: string;
  date: string;
  qrToken: string;
  method?: AttendanceMethod;
  scheduleId?: string | null;
  scheduleTitle?: string | null;
  scheduleTime?: string | null;
  checkedInByUid?: string | null;
  checkedInByName?: string | null;
  checkedInByRole?: UserRole | null;
  approvedBy?: string | null;
  approvedByName?: string | null;
  approvedByRole?: UserRole | null;
  isRetroactive?: boolean;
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
  payerKey?: string | null;
  payerUid?: string | null;
  payerRole?: PayingRole | null;
  graceEndDate?: string | null;
  source?: PaymentSource | null;
  planId?: string | null;
  planNameSnapshot?: string | null;
  subscriptionId?: string | null;
  mpPaymentId?: string | null;
  mpAuthorizedPaymentId?: string | null;
  mpStatus?: string | null;
  mpStatusDetail?: string | null;
  mpFeeAmount?: number | null;
  netAmount?: number | null;
  pixQrCodeBase64?: string | null;
  pixCopyPaste?: string | null;
  pixExpiresAt?: Timestamp | string | null;
  pixReportedAt?: Timestamp | string | null;
  pixReportedByUid?: string | null;
  pixReportedByName?: string | null;
  pixReportNote?: string | null;
  checkoutUrl?: string | null;
  confirmedBy?: string | null;
  receivedByUid?: string | null;
  receivedByName?: string | null;
  cashSettlementStatus?: CashSettlementStatus | null;
  cashSettledByAdminUid?: string | null;
  cashSettledAt?: Timestamp | string | null;
  notes?: string | null;
  updatedAt?: Timestamp | string | null;
}

export interface Plan {
  id: string;
  name: string;
  description: string;
  amount: number;
  interval: PlanInterval;
  frequency: number;
  frequencyType: 'months';
  active: boolean;
  isDefault: boolean;
  allowedRoles: PayingRole[];
  poloIds: string[];
  mpPreapprovalPlanId?: string | null;
  priceVersion: number;
  createdBy?: string | null;
  createdAt?: Timestamp | string | null;
  updatedBy?: string | null;
  updatedAt?: Timestamp | string | null;
}

export interface BillingSettings {
  id: 'default';
  gateway: 'mercadopago';
  gatewayConnected: boolean;
  environment: 'sandbox' | 'production';
  defaultPlanId: string | null;
  dueDay: number;
  graceUntilDay: number;
  invoiceGenerationDay: number;
  blockCheckInWhenOverdue: boolean;
  allowRecurringCard: boolean;
  allowMonthlyPix: boolean;
  allowProfessorCashAndScholarship: boolean;
  pixKey?: string | null;
  pixRecipientName?: string | null;
  pixBankName?: string | null;
  pixInstructions?: string | null;
  updatedBy?: string | null;
  updatedAt?: Timestamp | string | null;
}

export interface Subscription {
  id: string;
  payerKey: string;
  payerUid?: string | null;
  studentId?: string | null;
  payerRole: PayingRole;
  payerName: string;
  poloId: string;
  planId: string;
  planNameSnapshot: string;
  amount: number;
  billingMode: BillingMode;
  status: SubscriptionStatus;
  dueDay: number;
  mpPreapprovalId?: string | null;
  mpInitPoint?: string | null;
  mpPayerEmail?: string | null;
  lastPaidMonth?: string | null;
  nextBillingDate?: string | null;
  failedAttempts: number;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export type CalendarEventCategory =
  | 'campeonato'
  | 'exame_faixa'
  | 'seminario'
  | 'confraternizacao'
  | 'feriado'
  | 'outro';

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  endDate?: string | null;
  startTime?: string | null; // HH:mm
  location: string;
  category: CalendarEventCategory;
  scope: 'all' | 'polo';
  poloId?: string | null;
  poloName?: string | null;
  imageUrl?: string | null;
  imagePath?: string | null;
  reminderEnabled: boolean;
  reminderDaysBefore: number[];
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

export interface AuditLog {
  id: string;
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  targetUid?: string | null;
  targetName?: string | null;
  poloId?: string | null;
  details?: Record<string, unknown> | null;
  reason?: string | null;
  createdAt?: Timestamp | string | null;
}
