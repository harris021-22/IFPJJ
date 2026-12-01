import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BILLING_DUE_DAY, evaluateMemberCheckInAccess } from '../../lib/billing';
import { formatDateBR, formatDurationSince, getTodayDateString } from '../../lib/dates';
import {
  checkStudentCheckedInToday,
  subscribeStudentTodayCheckInRequest,
} from '../../services/attendance';
import { DEFAULT_BILLING_SETTINGS, subscribeBillingSettings } from '../../services/billing';
import { getPolosByIds } from '../../services/polos';
import type { BillingSettings, CheckInRequest, Polo } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { CheckInAccessBanner } from '../../components/payments/CheckInAccessBanner';
import { BeltBadge, BeltVisualBar } from '../../components/ui/BeltBadge';
import { CardSkeleton } from '../../components/ui/Skeleton';
import { PaymentStatusBadge } from '../../components/ui/StatusBadge';

export function StudentHomePage() {
  const { userProfile, studentProfile, refreshStudentProfile } = useAuth();
  const [polo, setPolo] = useState<Polo | null>(null);
  const [billingSettings, setBillingSettings] = useState<BillingSettings>(DEFAULT_BILLING_SETTINGS);
  const [checkedInToday, setCheckedInToday] = useState(false);
  const [todayRequest, setTodayRequest] = useState<CheckInRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshedDateRef = useRef<string | null>(null);

  const today = getTodayDateString();
  const studentId = studentProfile?.id ?? '';
  const studentPoloId = studentProfile?.poloId ?? '';
  const studentLastCheckInDate = studentProfile?.lastCheckInDate ?? null;

  useEffect(() => {
    if (!studentId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);

    Promise.all([
      studentPoloId ? getPolosByIds([studentPoloId]).catch(() => []) : Promise.resolve([]),
      checkStudentCheckedInToday(studentId, today).catch(() => false),
    ]).then(([polosList, checked]) => {
      if (!active) return;
      setPolo(polosList[0] ?? null);
      setCheckedInToday(checked || studentLastCheckInDate === today);
      setLoading(false);
    });

    const unsubReq = subscribeStudentTodayCheckInRequest(
      studentId,
      today,
      (req) => {
        if (!active) return;
        setTodayRequest(req);
        if (req?.status === 'aprovado') {
          setCheckedInToday(true);
          if (studentLastCheckInDate !== today && refreshedDateRef.current !== today) {
            refreshedDateRef.current = today;
            void refreshStudentProfile();
          }
        }
      },
      () => {
        // Silencia erro transitório
      },
    );

    const unsubBilling = subscribeBillingSettings((s) => {
      if (active) setBillingSettings(s);
    });

    return () => {
      active = false;
      unsubReq();
      unsubBilling();
    };
  }, [studentId, studentPoloId, studentLastCheckInDate, today, refreshStudentProfile]);

  const accessEval = useMemo(
    () =>
      evaluateMemberCheckInAccess({
        userProfile,
        studentProfile,
        billingSettings,
      }),
    [userProfile, studentProfile, billingSettings],
  );

  if (!studentProfile) return null;

  const professorName =
    polo?.professorSummaries.find((p) => p.uid === studentProfile.professorId)?.name ??
    'Professor Responsável';

  return (
    <AppShell
      title={`Oss, ${studentProfile.fullName.split(' ')[0]}!`}
      subtitle={polo ? `${polo.name} • Prof. ${professorName}` : 'Área do Aluno'}
    >
      {loading ? (
        <CardSkeleton rows={4} />
      ) : (
        <div className="space-y-5">
          <CheckInAccessBanner evaluation={accessEval} compact />

          {/* Card Principal de Check-in */}
          <div className="rounded-2xl border border-slate-200 bg-[#0F172A] p-6 text-white shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold tracking-wide text-slate-300 uppercase">
                  Treino de Hoje ({formatDateBR(today)})
                </p>
                {checkedInToday ? (
                  <>
                    <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold text-emerald-400">
                      <CheckCircle2 className="h-6 w-6" />
                      Presença Confirmada Hoje!
                    </h2>
                    <p className="mt-1 text-sm text-slate-300">
                      Bom treino no tatame. Sua frequência já foi contabilizada.
                    </p>
                  </>
                ) : todayRequest?.status === 'pendente' ? (
                  <>
                    <h2 className="mt-1 flex items-center gap-2 text-xl font-extrabold text-amber-300">
                      <Clock className="h-6 w-6" />
                      Check-in Enviado — Aguardando Aprovação
                    </h2>
                    <p className="mt-1 text-sm text-slate-300">
                      Aula: {todayRequest.scheduleTitle} ({todayRequest.scheduleTime}). O professor
                      irá confirmar sua presença.
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="mt-1 text-xl font-extrabold text-white">
                      Pronto para o treino?
                    </h2>
                    <p className="mt-1 text-sm text-slate-300">
                      Faça check-in no horário da aula para aprovação ou leia o QR Code do professor.
                    </p>
                  </>
                )}
              </div>

              {!checkedInToday ? (
                <Link
                  to="/aluno/checkin"
                  className="inline-flex min-h-13 shrink-0 items-center justify-center gap-2.5 rounded-xl bg-[#C81E1E] px-6 py-3 text-base font-extrabold text-white shadow-sm transition-colors hover:bg-[#9B1C1C]"
                >
                  <CalendarClock className="h-5 w-5" />
                  {todayRequest?.status === 'pendente' ? 'Ver Status do Check-in' : 'Fazer Check-in'}
                </Link>
              ) : (
                <Link
                  to="/aluno/historico"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                >
                  <History className="h-4 w-4" />
                  Ver Frequência
                </Link>
              )}
            </div>
          </div>

          {/* Card de Graduação Atual */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-[#C81E1E]" />
                <h2 className="text-base font-bold text-slate-900">Minha Graduação Atual</h2>
              </div>
              <BeltBadge belt={studentProfile.currentBelt} stripes={studentProfile.stripes} />
            </div>

            <BeltVisualBar belt={studentProfile.currentBelt} stripes={studentProfile.stripes} />

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Data da Graduação Atual
                </p>
                <p className="tabular-nums mt-1 text-lg font-extrabold text-slate-900">
                  {formatDateBR(studentProfile.currentBeltDate)}
                </p>
                <p className="text-xs font-medium text-slate-600">
                  Há {formatDurationSince(studentProfile.currentBeltDate)}
                </p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Aulas na Faixa Atual
                </p>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-slate-900">
                  {studentProfile.classesSinceLastBelt}
                </p>
                <p className="text-xs text-slate-500">Presenças desde a última graduação</p>
              </div>

              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3.5">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Total de Treinos
                </p>
                <p className="tabular-nums mt-1 text-2xl font-extrabold text-slate-900">
                  {studentProfile.totalClasses}
                </p>
                <p className="text-xs text-slate-500">Acumulado na rede</p>
              </div>
            </div>
          </div>

          {/* Situação Financeira + Vínculo */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-slate-700" />
                  <h3 className="text-sm font-bold text-slate-900">Status da Mensalidade</h3>
                </div>
                <PaymentStatusBadge status={studentProfile.paymentStatus} />
              </div>
              <p className="mt-3 text-xs text-slate-600">
                Dia de vencimento cadastrado:{' '}
                <strong className="tabular-nums text-slate-900">
                  todo dia {studentProfile.dueDay || BILLING_DUE_DAY}
                </strong>
                .
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <Link
                  to="/minha-mensalidade"
                  className="inline-block text-xs font-bold text-[#C81E1E] hover:underline"
                >
                  Pagar / Gerenciar Mensalidade
                </Link>
                <Link
                  to="/aluno/historico"
                  className="inline-block text-xs font-semibold text-slate-600 hover:underline"
                >
                  Ver histórico completo
                </Link>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-slate-700" />
                <h3 className="text-sm font-bold text-slate-900">Dados da Matrícula</h3>
              </div>
              <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                <p>
                  <strong>Polo:</strong> {polo?.name ?? studentProfile.poloId}
                </p>
                <p>
                  <strong>Professor:</strong> {professorName}
                </p>
                <p className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  <span>Matriculado em {formatDateBR(studentProfile.enrolledAt)}</span>
                </p>
              </div>
              <Link
                to="/aluno/perfil"
                className="mt-3 inline-block text-xs font-bold text-[#C81E1E] hover:underline"
              >
                Atualizar foto, peso e altura
              </Link>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
