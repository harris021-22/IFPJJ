import {
  BILLING_DUE_DAY,
  BILLING_GRACE_UNTIL_DAY,
  evaluateMemberCheckInAccess,
  getBrasiliaDateParts,
} from './billing';
import { toDateSafe } from './dates';
import type {
  Attendance,
  AttendanceMethod,
  BillingSettings,
  Student,
  UserProfile,
  UserRole,
} from '../types/models';

export interface AttendanceMethodBadgeInfo {
  method: AttendanceMethod;
  label: string;
  className: string;
  isRetroactive: boolean;
}

export interface AttendanceProvenanceInfo {
  checkInText: string;
  approvalText: string | null;
  compactSummary: string;
}

export interface ManualAttendanceBillingWarning {
  hasWarning: boolean;
  isOverdue: boolean;
  title: string;
  message: string;
}

export interface StaffAttendanceScopeOptions {
  targetRole?: UserRole | null;
  fallbackPoloIds?: string[];
}

export function canStaffManageStudentAttendance(
  actor: UserProfile | null | undefined,
  student: Pick<Student, 'id' | 'uid' | 'poloId' | 'status' | 'memberRole'> | null | undefined,
  options?: StaffAttendanceScopeOptions,
): boolean {
  if (!actor || !student || actor.role === 'aluno') return false;

  const isSelf = student.id === actor.uid || student.uid === actor.uid;
  const targetRole: UserRole = options?.targetRole ?? student.memberRole ?? 'aluno';
  const hasAnyPolo = Boolean(
    student.poloId ||
      (options?.fallbackPoloIds && options.fallbackPoloIds.length > 0),
  );

  if (actor.role === 'developer') {
    if (targetRole === 'aluno' && !isSelf) return Boolean(student.poloId);
    return true;
  }

  if (actor.role === 'admin') {
    if (targetRole === 'admin') return isSelf;
    if (targetRole === 'aluno' && !isSelf) return Boolean(student.poloId);
    return true;
  }

  if (actor.role === 'professor') {
    if (isSelf) {
      return actor.poloIds.length > 0 || Boolean(student.poloId);
    }
    if (targetRole === 'developer') {
      return actor.poloIds.length > 0;
    }
    if (targetRole === 'monitor' || targetRole === 'aluno') {
      const poloMatch = Boolean(student.poloId && actor.poloIds.includes(student.poloId));
      const fallbackMatch = Boolean(
        options?.fallbackPoloIds?.some((id) => actor.poloIds.includes(id)),
      );
      return poloMatch || fallbackMatch;
    }
    return false;
  }

  if (actor.role === 'monitor') {
    if (isSelf) {
      return actor.poloIds.length > 0 || hasAnyPolo;
    }
    if (targetRole === 'aluno') {
      return Boolean(student.poloId && actor.poloIds.includes(student.poloId));
    }
    return false;
  }

  return false;
}

export function canStaffUndoAttendanceRecord(
  actor: UserProfile | null | undefined,
  attendance: Pick<Attendance, 'studentId' | 'studentUid' | 'poloId'> | null | undefined,
  options?: { targetRole?: UserRole | null },
): boolean {
  if (!actor || !attendance || !attendance.poloId || actor.role === 'aluno') return false;

  const isSelf =
    attendance.studentId === actor.uid || attendance.studentUid === actor.uid;

  if (actor.role === 'developer' || actor.role === 'admin') {
    return true;
  }

  if (actor.role === 'professor') {
    if (isSelf) return true;
    const roleAllowed =
      !options?.targetRole ||
      options.targetRole === 'aluno' ||
      options.targetRole === 'monitor' ||
      options.targetRole === 'developer';
    return roleAllowed && actor.poloIds.includes(attendance.poloId);
  }

  if (actor.role === 'monitor') {
    if (isSelf) return true;
    const roleAllowed = !options?.targetRole || options.targetRole === 'aluno';
    return roleAllowed && actor.poloIds.includes(attendance.poloId);
  }

  return false;
}

const ROLE_PREFIX_MAP: Record<UserRole, { prefix: string; alreadyRegex: RegExp }> = {
  professor: {
    prefix: 'Prof.',
    alreadyRegex: /^(prof\.?|professor(a)?)\b/i,
  },
  monitor: {
    prefix: 'Monitor(a)',
    alreadyRegex: /^monitor(a)?\b/i,
  },
  admin: {
    prefix: 'Admin',
    alreadyRegex: /^(admin|administrador(a)?)\b/i,
  },
  developer: {
    prefix: 'Coord.',
    alreadyRegex: /^(coord\.?|dev|desenvolvedor)\b/i,
  },
  aluno: {
    prefix: 'Aluno(a)',
    alreadyRegex: /^aluno(a)?\b/i,
  },
};

export function formatActorWithRole(
  name?: string | null,
  role?: UserRole | null,
): string {
  const cleanName = (name ?? '').trim();
  if (!cleanName) return 'Equipe';
  if (!role || !(role in ROLE_PREFIX_MAP)) return cleanName;
  const { prefix, alreadyRegex } = ROLE_PREFIX_MAP[role];
  if (alreadyRegex.test(cleanName)) return cleanName;
  return `${prefix} ${cleanName}`;
}

export function resolveAttendanceMethod(
  att: Pick<Attendance, 'method' | 'qrToken'>,
): AttendanceMethod {
  if (att.method === 'manual' || att.method === 'checkin' || att.method === 'qr') {
    return att.method;
  }
  return att.qrToken ? 'qr' : 'checkin';
}

export function getAttendanceMethodBadge(
  att: Pick<Attendance, 'method' | 'isRetroactive' | 'qrToken'>,
): AttendanceMethodBadgeInfo {
  const method = resolveAttendanceMethod(att);
  const isRetroactive = method === 'manual' && Boolean(att.isRetroactive);

  if (method === 'manual') {
    return {
      method,
      label: 'Manual',
      className: 'bg-violet-100 text-violet-800',
      isRetroactive,
    };
  }

  if (method === 'checkin') {
    return {
      method,
      label: 'Check-in',
      className: 'bg-blue-100 text-blue-800',
      isRetroactive: false,
    };
  }

  return {
    method: 'qr',
    label: 'QR Code',
    className: 'bg-slate-200 text-slate-700',
    isRetroactive: false,
  };
}

export function formatAttendanceProvenance(
  att: Pick<
    Attendance,
    | 'method'
    | 'studentName'
    | 'checkedInByName'
    | 'checkedInByRole'
    | 'approvedByName'
    | 'approvedByRole'
    | 'qrToken'
  >,
): AttendanceProvenanceInfo {
  const method = resolveAttendanceMethod(att);
  const studentDisplay = (att.checkedInByName || att.studentName || 'Aluno').trim();

  if (method === 'manual') {
    const actorDisplay = formatActorWithRole(
      att.approvedByName || att.checkedInByName || 'Equipe',
      att.approvedByRole ?? att.checkedInByRole ?? null,
    );
    return {
      checkInText: 'Lançamento manual',
      approvalText: `Por ${actorDisplay}`,
      compactSummary: `Lançado por ${actorDisplay}`,
    };
  }

  if (method === 'checkin') {
    const isSelfApproved = Boolean(att.approvedByName?.includes('Autoaprovado'));
    const checkInText = `Check-in: ${studentDisplay}`;
    if (isSelfApproved) {
      return {
        checkInText,
        approvalText: 'Autoaprovado',
        compactSummary: `${checkInText} • Autoaprovado`,
      };
    }
    if (att.approvedByName) {
      const approverDisplay = formatActorWithRole(
        att.approvedByName,
        att.approvedByRole ?? null,
      );
      return {
        checkInText,
        approvalText: `Aprovado por ${approverDisplay}`,
        compactSummary: `${checkInText} • Aprovado por ${approverDisplay}`,
      };
    }
    return {
      checkInText,
      approvalText: null,
      compactSummary: checkInText,
    };
  }

  const checkInText = `QR Code: ${studentDisplay}`;
  if (att.approvedByName) {
    const approverDisplay = formatActorWithRole(
      att.approvedByName,
      att.approvedByRole ?? null,
    );
    return {
      checkInText,
      approvalText: approverDisplay,
      compactSummary: `${checkInText} • ${approverDisplay}`,
    };
  }
  return {
    checkInText,
    approvalText: null,
    compactSummary: checkInText,
  };
}

export function getManualAttendanceBillingWarning(params: {
  student: Student;
  billingSettings?: BillingSettings | null;
  now?: Date;
}): ManualAttendanceBillingWarning {
  const { student, billingSettings, now = new Date() } = params;

  if (
    student.billingExempt ||
    student.paymentStatus === 'bolsista' ||
    student.paymentStatus === 'isento' ||
    student.paymentStatus === 'dispensado_inativo' ||
    student.memberRole === 'admin'
  ) {
    return {
      hasWarning: false,
      isOverdue: false,
      title: '',
      message: '',
    };
  }

  const accessEval = evaluateMemberCheckInAccess({
    studentProfile: student,
    billingSettings: billingSettings ?? null,
    now,
  });

  const { day } = getBrasiliaDateParts(now);
  const dueDay = student.dueDay || billingSettings?.dueDay || BILLING_DUE_DAY;
  const pastDueDayUnpaid = student.paymentStatus !== 'pago' && day > dueDay;

  if (
    student.paymentStatus === 'atrasado' ||
    !accessEval.allowed ||
    accessEval.inGracePeriod ||
    pastDueDayUnpaid
  ) {
    return {
      hasWarning: true,
      isOverdue: true,
      title: 'Mensalidade em atraso',
      message:
        'Este aluno consta com a mensalidade em atraso. A presença manual ainda pode ser registrada caso o treino tenha sido autorizado.',
    };
  }

  if (student.paymentStatus !== 'pago') {
    return {
      hasWarning: true,
      isOverdue: false,
      title: 'Mensalidade pendente no mês',
      message:
        'A mensalidade deste mês consta como pendente (dentro do prazo de vencimento).',
    };
  }

  return {
    hasWarning: false,
    isOverdue: false,
    title: '',
    message: '',
  };
}

export type StudentDotTone = 'green' | 'blue' | 'yellow' | 'red' | 'gray';

export interface StudentFinancialDotInfo {
  tone: StudentDotTone;
  label: string;
  dotClassName: string;
}

export function getStudentFinancialDotInfo(params: {
  student: Pick<
    Student,
    | 'status'
    | 'paymentStatus'
    | 'billingExempt'
    | 'memberRole'
    | 'dueDay'
    | 'accessValidUntil'
    | 'manualAccessOverrideUntil'
  >;
  billingSettings?: BillingSettings | null;
  now?: Date;
}): StudentFinancialDotInfo {
  const { student, billingSettings, now = new Date() } = params;

  if (student.status === 'inativo') {
    return {
      tone: 'gray',
      label: 'Inativo',
      dotClassName: 'bg-slate-400 ring-2 ring-slate-200',
    };
  }

  if (student.status === 'pendente_aprovacao') {
    return {
      tone: 'gray',
      label: 'Aguardando aprovação',
      dotClassName: 'bg-slate-400 ring-2 ring-amber-200',
    };
  }

  if (
    student.paymentStatus === 'bolsista' ||
    student.paymentStatus === 'isento' ||
    Boolean(student.billingExempt) ||
    student.memberRole === 'admin'
  ) {
    return {
      tone: 'blue',
      label: 'Bolsista / Isento',
      dotClassName: 'bg-blue-500 ring-2 ring-blue-100',
    };
  }

  if (student.paymentStatus === 'pago') {
    const accessValidUntil = toDateSafe(student.accessValidUntil ?? null);
    if (
      billingSettings?.blockCheckInWhenOverdue &&
      accessValidUntil &&
      now > accessValidUntil
    ) {
      const overrideUntil = toDateSafe(student.manualAccessOverrideUntil ?? null);
      if (!overrideUntil || now > overrideUntil) {
        return {
          tone: 'red',
          label: 'Bloqueado',
          dotClassName: 'bg-red-600 ring-2 ring-red-100',
        };
      }
    }
    return {
      tone: 'green',
      label: 'Pago / Em dia',
      dotClassName: 'bg-emerald-500 ring-2 ring-emerald-100',
    };
  }

  const accessEval = evaluateMemberCheckInAccess({
    studentProfile: student as Student,
    billingSettings: billingSettings ?? null,
    now,
  });
  const overrideUntil = toDateSafe(student.manualAccessOverrideUntil ?? null);
  const accessValidUntil = toDateSafe(student.accessValidUntil ?? null);
  const { day } = getBrasiliaDateParts(now);
  const graceDay = billingSettings?.graceUntilDay ?? BILLING_GRACE_UNTIL_DAY;
  const hasActiveOverride = Boolean(overrideUntil && now <= overrideUntil);

  const isBlocked =
    !hasActiveOverride &&
    (!accessEval.allowed ||
      (accessValidUntil ? now > accessValidUntil : day > graceDay));

  if (isBlocked) {
    return {
      tone: 'red',
      label: 'Bloqueado',
      dotClassName: 'bg-red-600 ring-2 ring-red-100',
    };
  }

  return {
    tone: 'yellow',
    label: 'Em atraso / Pendente',
    dotClassName: 'bg-amber-400 ring-2 ring-amber-100',
  };
}

export function computeAttendanceCountersOnAdd(params: {
  totalClasses: number;
  classesSinceLastBelt: number;
  lastCheckInDate?: string | null;
  currentBeltDate?: string | null;
  attendanceDate: string;
}): {
  totalClasses: number;
  classesSinceLastBelt: number;
  lastCheckInDate: string;
} {
  const countsForBelt =
    !params.currentBeltDate || params.attendanceDate >= params.currentBeltDate;

  const totalClasses = Math.max(0, params.totalClasses) + 1;
  const classesSinceLastBelt =
    Math.max(0, params.classesSinceLastBelt) + (countsForBelt ? 1 : 0);
  const lastCheckInDate =
    !params.lastCheckInDate || params.attendanceDate > params.lastCheckInDate
      ? params.attendanceDate
      : params.lastCheckInDate;

  return {
    totalClasses,
    classesSinceLastBelt,
    lastCheckInDate,
  };
}

export function computeAttendanceCountersOnUndo(params: {
  totalClasses: number;
  classesSinceLastBelt: number;
  lastCheckInDate?: string | null;
  currentBeltDate?: string | null;
  removedDate: string;
  remainingDatesDesc: string[];
}): {
  totalClasses: number;
  classesSinceLastBelt: number;
  lastCheckInDate: string | null;
} {
  const countedInBelt =
    !params.currentBeltDate || params.removedDate >= params.currentBeltDate;

  const totalClasses = Math.max(0, params.totalClasses - 1);
  const classesSinceLastBelt = countedInBelt
    ? Math.max(0, params.classesSinceLastBelt - 1)
    : Math.max(0, params.classesSinceLastBelt);

  const otherDates = params.remainingDatesDesc
    .filter((d) => Boolean(d) && d !== params.removedDate)
    .sort((a, b) => b.localeCompare(a));

  const lastCheckInDate =
    params.lastCheckInDate === params.removedDate
      ? (otherDates[0] ?? null)
      : (params.lastCheckInDate ?? otherDates[0] ?? null);

  return {
    totalClasses,
    classesSinceLastBelt,
    lastCheckInDate,
  };
}
