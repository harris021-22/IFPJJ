import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CalendarClock,
  CreditCard,
  LayoutDashboard,
  Megaphone,
  QrCode,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { computePoloBreakdown } from '../../lib/analytics';
import { formatBRL } from '../../lib/currency';
import { formatMonthBR, getCurrentMonthString } from '../../lib/dates';
import { listPayments } from '../../services/payments';
import { listPolos } from '../../services/polos';
import { listAllStudents } from '../../services/students';
import { isStaffOnlyRole, listUsersByRole } from '../../services/users';
import type { Payment, Polo, Student, UserProfile } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { HubTabs } from '../../components/ui/HubTabs';
import { KpiGridSkeleton, CardSkeleton } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { AdminAnalyticsPage } from './AdminAnalyticsPage';

type DashboardTab = 'resumo' | 'analise';

export function AdminDashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: DashboardTab =
    searchParams.get('tab') === 'analise' ? 'analise' : 'resumo';
  const [polos, setPolos] = useState<Polo[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [professors, setProfessors] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);

  const currentMonth = getCurrentMonthString();

  useEffect(() => {
    let active = true;
    Promise.all([
      listPolos(),
      listAllStudents(),
      listUsersByRole('professor'),
      listPayments({ referenceMonth: currentMonth }),
    ])
      .then(([p, s, profs, pays]) => {
        if (!active) return;
        const profUidSet = new Set(profs.map((prof) => prof.uid));
        const onlyStudents = s.filter(
          (item) =>
            !isStaffOnlyRole(item.memberRole) &&
            !profUidSet.has(item.id) &&
            !(item.uid && profUidSet.has(item.uid)),
        );
        setPolos(p);
        setStudents(onlyStudents);
        setProfessors(profs);
        setPayments(pays);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentMonth]);

  const metrics = useMemo(() => {
    const activeStudents = students.filter((s) => s.status === 'ativo').length;
    const pendingApprovals = students.filter((s) => s.status === 'pendente_aprovacao').length;
    const activePolos = polos.filter((p) => p.active).length;
    const activeProfessors = professors.filter((p) => p.active).length;

    const paidAmount = payments
      .filter((p) => p.status === 'pago')
      .reduce((acc, p) => acc + p.amount, 0);
    const openAmount = payments
      .filter((p) => p.status !== 'pago')
      .reduce((acc, p) => acc + p.amount, 0);

    return {
      activeStudents,
      pendingApprovals,
      activePolos,
      activeProfessors,
      paidAmount,
      openAmount,
    };
  }, [students, polos, professors, payments]);

  const breakdown = useMemo(
    () => computePoloBreakdown(polos, students, payments, currentMonth),
    [polos, students, payments, currentMonth],
  );

  const handleTabChange = (nextTab: DashboardTab) => {
    setSearchParams(nextTab === 'resumo' ? {} : { tab: nextTab }, { replace: true });
  };

  return (
    <AppShell
      title="Painel Central da Rede"
      subtitle={
        activeTab === 'analise'
          ? 'Movimentação de entradas, saídas e distribuição atual por faixa'
          : `Visão consolidada • Competência ${formatMonthBR(currentMonth)}`
      }
      actions={
        activeTab === 'resumo' ? (
          <div className="flex flex-wrap gap-2">
            <Link
              to="/mural?tab=enviar"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
            >
              <Megaphone className="h-4 w-4 text-[#C81E1E]" />
              Enviar Aviso
            </Link>
            <Link
              to="/admin/polos?tab=horarios"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50"
            >
              <CalendarClock className="h-4 w-4 text-[#C81E1E]" />
              Horários
            </Link>
            <Link
              to="/professor/qrcode"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-sm font-bold text-white hover:bg-slate-800"
            >
              <QrCode className="h-4 w-4" />
              Presença & Check-in
            </Link>
          </div>
        ) : undefined
      }
    >
      <HubTabs
        tabs={[
          { id: 'resumo', label: 'Resumo Geral', icon: LayoutDashboard },
          { id: 'analise', label: 'Análise & Gráficos', icon: BarChart3 },
        ]}
        activeTab={activeTab}
        onChange={handleTabChange}
      />

      {activeTab === 'analise' ? (
        <AdminAnalyticsPage embedded />
      ) : loading ? (
        <div className="space-y-6">
          <KpiGridSkeleton />
          <CardSkeleton rows={4} />
        </div>
      ) : (
        <div className="space-y-6">
          {metrics.pendingApprovals > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
                <span>
                  Existem <strong className="tabular-nums">{metrics.pendingApprovals}</strong>{' '}
                  pré-cadastros de alunos aguardando aprovação nos polos.
                </span>
              </div>
              <Link
                to="/admin/alunos?tab=aprovacoes"
                className="inline-flex items-center gap-1 font-bold text-amber-900 underline"
              >
                Aprovar alunos <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Alunos Ativos na Rede"
              value={metrics.activeStudents}
              hint={`${students.length} cadastros totais`}
              icon={Users}
              tone="crimson"
            />
            <StatCard
              label="Polos Ativos"
              value={metrics.activePolos}
              hint={`${polos.length} polos cadastrados`}
              icon={Building2}
            />
            <StatCard
              label="Professores"
              value={metrics.activeProfessors}
              hint="Ativos na rede"
              icon={ShieldCheck}
            />
            <StatCard
              label={`Recebido (${formatMonthBR(currentMonth)})`}
              value={formatBRL(metrics.paidAmount)}
              hint={`Em aberto: ${formatBRL(metrics.openAmount)}`}
              icon={CreditCard}
              tone="emerald"
            />
          </div>

          {/* Resumo por Polo */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Desempenho por Polo</h2>
                <p className="text-xs text-slate-500">
                  Alunos ativos, adimplência e receita mensal por unidade
                </p>
              </div>
              <Link
                to="/admin/polos"
                className="text-xs font-bold text-[#C81E1E] hover:underline"
              >
                Gerenciar Polos
              </Link>
            </div>

            {breakdown.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">
                Nenhum polo cadastrado ainda. Acesse "Polos" para criar a primeira unidade.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                    <tr>
                      <th className="px-5 py-3">Polo</th>
                      <th className="px-4 py-3 text-right">Ativos</th>
                      <th className="px-4 py-3 text-right">Inativos</th>
                      <th className="px-4 py-3 text-right">Pagaram</th>
                      <th className="px-4 py-3 text-right">Não Pagaram</th>
                      <th className="px-5 py-3 text-right">Receita Paga</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {breakdown.map((row) => (
                      <tr key={row.poloId} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3.5 font-semibold text-slate-900">
                          {row.poloName}
                          {!row.active ? (
                            <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                              INATIVO
                            </span>
                          ) : null}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right font-bold text-slate-900">
                          {row.totalActiveStudents}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right text-slate-500">
                          {row.totalInactiveStudents}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right font-semibold text-emerald-700">
                          {row.paidCount}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right font-semibold text-red-700">
                          {row.unpaidCount}
                        </td>
                        <td className="tabular-nums px-5 py-3.5 text-right font-bold text-slate-900">
                          {formatBRL(row.monthlyRevenuePaid)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
