import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, TrendingUp, Users } from 'lucide-react';
import { computeBeltDistribution, computeMonthlyMovement } from '../../lib/analytics';
import { getMonthRange } from '../../lib/dates';
import { listPolos } from '../../services/polos';
import { listAllStudents } from '../../services/students';
import { isStaffOnlyRole } from '../../services/users';
import type { Polo, Student } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { CardSkeleton, KpiGridSkeleton } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';

export function AdminAnalyticsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const [polos, setPolos] = useState<Polo[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPoloId, setSelectedPoloId] = useState<string>('all');
  const [monthsCount, setMonthsCount] = useState<number>(6);

  useEffect(() => {
    let active = true;
    Promise.all([listPolos(), listAllStudents()])
      .then(([p, s]) => {
        if (!active) return;
        setPolos(p);
        setStudents(s.filter((item) => !isStaffOnlyRole(item.memberRole)));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const poloFilter = selectedPoloId === 'all' ? undefined : selectedPoloId;
  const months = useMemo(() => getMonthRange(monthsCount), [monthsCount]);

  const movement = useMemo(
    () => computeMonthlyMovement(students, months, poloFilter),
    [students, months, poloFilter],
  );

  const beltDistribution = useMemo(
    () => computeBeltDistribution(students, poloFilter),
    [students, poloFilter],
  );

  const summary = useMemo(() => {
    const totalEntries = movement.reduce((acc, m) => acc + m.entries, 0);
    const totalExits = movement.reduce((acc, m) => acc + m.exits, 0);
    const net = totalEntries - totalExits;
    const currentActive = students.filter(
      (s) => s.status === 'ativo' && (!poloFilter || s.poloId === poloFilter),
    ).length;

    return { totalEntries, totalExits, net, currentActive };
  }, [movement, students, poloFilter]);

  const filterControls = (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={selectedPoloId}
        onChange={(e) => setSelectedPoloId(e.target.value)}
        className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800"
        aria-label="Filtrar por polo"
      >
        <option value="all">Toda a Rede</option>
        {polos.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>

      <select
        value={monthsCount}
        onChange={(e) => setMonthsCount(Number(e.target.value))}
        className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800"
        aria-label="Selecionar período"
      >
        <option value={3}>Últimos 3 meses</option>
        <option value={6}>Últimos 6 meses</option>
        <option value={12}>Últimos 12 meses</option>
      </select>
    </div>
  );

  const content = loading ? (
    <div className="space-y-6">
      <KpiGridSkeleton />
      <CardSkeleton rows={5} />
    </div>
  ) : (
    <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Alunos que Entraram"
              value={summary.totalEntries}
              hint={`Nos últimos ${monthsCount} meses`}
              icon={ArrowUpRight}
              tone="emerald"
            />
            <StatCard
              label="Alunos que Saíram"
              value={summary.totalExits}
              hint={`Nos últimos ${monthsCount} meses`}
              icon={ArrowDownRight}
              tone="crimson"
            />
            <StatCard
              label="Saldo Líquido"
              value={summary.net >= 0 ? `+${summary.net}` : summary.net}
              hint="Entradas menos saídas"
              icon={TrendingUp}
            />
            <StatCard
              label="Base Ativa Atual"
              value={summary.currentActive}
              hint={selectedPoloId === 'all' ? 'Toda a rede' : 'Polo selecionado'}
              icon={Users}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Gráfico Entradas x Saídas */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2">
              <h2 className="text-base font-bold text-slate-900">
                Movimentação Mensal (Entradas vs. Saídas)
              </h2>
              <p className="mb-4 text-xs text-slate-500">
                Comparativo mês a mês de novas matrículas aprovadas e desativações
              </p>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={movement} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        borderColor: '#E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="entries"
                      name="Entraram"
                      fill="#15803D"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="exits"
                      name="Saíram"
                      fill="#C81E1E"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Distribuição por Faixa */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
              <h2 className="text-base font-bold text-slate-900">Alunos Ativos por Faixa</h2>
              <p className="mb-4 text-xs text-slate-500">Distribuição atual do tatame</p>

              {beltDistribution.length === 0 ? (
                <p className="py-12 text-center text-sm text-slate-500">
                  Sem alunos ativos para exibir.
                </p>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={beltDistribution}
                      layout="vertical"
                      margin={{ top: 0, right: 16, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis
                        type="category"
                        dataKey="label"
                        width={64}
                        tick={{ fontSize: 12, fill: '#0F172A' }}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          borderColor: '#E2E8F0',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" name="Alunos" radius={[0, 6, 6, 0]}>
                        {beltDistribution.map((entry) => (
                          <Cell
                            key={entry.belt}
                            fill={entry.bgHex === '#F8FAFC' ? '#94A3B8' : entry.bgHex}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Tabela Resumo Mensal */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-bold text-slate-900">Detalhamento por Mês</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                  <tr>
                    <th className="px-5 py-3">Mês</th>
                    <th className="px-4 py-3 text-right">Entraram</th>
                    <th className="px-4 py-3 text-right">Saíram</th>
                    <th className="px-4 py-3 text-right">Saldo</th>
                    <th className="px-5 py-3 text-right">Ativos no Fechamento</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movement.map((row) => (
                    <tr key={row.month} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-semibold text-slate-900">{row.label}</td>
                      <td className="tabular-nums px-4 py-3 text-right font-semibold text-emerald-700">
                        +{row.entries}
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right font-semibold text-red-700">
                        -{row.exits}
                      </td>
                      <td className="tabular-nums px-4 py-3 text-right font-bold text-slate-900">
                        {row.net >= 0 ? `+${row.net}` : row.net}
                      </td>
                      <td className="tabular-nums px-5 py-3 text-right text-slate-700">
                        {row.activeSnapshot}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-end">{filterControls}</div>
        {content}
      </div>
    );
  }

  return (
    <AppShell
      title="Painel de Análise — Entradas x Saídas"
      subtitle="Movimentação de matrículas e evasões filtrável por polo ou rede inteira."
      actions={filterControls}
    >
      {content}
    </AppShell>
  );
}
