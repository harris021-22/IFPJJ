import { describe, expect, it } from 'vitest';
import { computeBeltDistribution, computeMonthlyMovement } from '../lib/analytics';
import type { Student } from '../types/models';

const makeStudent = (overrides: Partial<Student>): Student => ({
  id: 'stu-1',
  uid: 'uid-1',
  fullName: 'Aluno Teste',
  email: 'teste@ifpjj.com',
  phone: '11999999999',
  birthDate: '2000-01-01',
  emergencyContact: 'Contato 11988888888',
  poloId: 'polo-a',
  professorId: 'prof-1',
  status: 'ativo',
  approvalStatus: 'aprovado',
  currentBelt: 'branca',
  stripes: 0,
  currentBeltDate: '2026-01-10',
  classesSinceLastBelt: 10,
  totalClasses: 10,
  lastCheckInDate: null,
  paymentStatus: 'pago',
  dueDay: 10,
  enrolledAt: '2026-09-05',
  deactivatedAt: null,
  ...overrides,
});

describe('Analytics — Entradas x Saídas e Distribuição de Faixas', () => {
  const students: Student[] = [
    makeStudent({ id: '1', poloId: 'polo-a', enrolledAt: '2026-09-10', currentBelt: 'branca' }),
    makeStudent({ id: '2', poloId: 'polo-a', enrolledAt: '2026-10-02', currentBelt: 'azul' }),
    makeStudent({
      id: '3',
      poloId: 'polo-a',
      status: 'inativo',
      enrolledAt: '2026-09-01',
      deactivatedAt: '2026-11-15',
      currentBelt: 'azul',
    }),
    makeStudent({ id: '4', poloId: 'polo-b', enrolledAt: '2026-11-01', currentBelt: 'roxa' }),
    makeStudent({
      id: '5',
      poloId: 'polo-b',
      status: 'pendente_aprovacao',
      approvalStatus: 'pendente',
      enrolledAt: '2026-11-20',
    }),
  ];

  it('calcula entradas, saídas, saldo e ativos na rede inteira', () => {
    const months = ['2026-09', '2026-10', '2026-11'];
    const result = computeMonthlyMovement(students, months);

    expect(result).toHaveLength(3);
    // Setembro: alunos 1 e 3 entraram
    expect(result[0]).toMatchObject({ month: '2026-09', entries: 2, exits: 0, net: 2, activeSnapshot: 2 });
    // Outubro: aluno 2 entrou
    expect(result[1]).toMatchObject({ month: '2026-10', entries: 1, exits: 0, net: 1, activeSnapshot: 3 });
    // Novembro: aluno 4 entrou, aluno 3 saiu, aluno 5 pendente não entra
    expect(result[2]).toMatchObject({ month: '2026-11', entries: 1, exits: 1, net: 0, activeSnapshot: 3 });
  });

  it('filtra movimentação por polo específico', () => {
    const months = ['2026-09', '2026-10', '2026-11'];
    const poloAResult = computeMonthlyMovement(students, months, 'polo-a');
    expect(poloAResult[2]).toMatchObject({ entries: 0, exits: 1, net: -1, activeSnapshot: 2 });
  });

  it('calcula distribuição por faixa apenas de alunos ativos', () => {
    const dist = computeBeltDistribution(students);
    expect(dist).toEqual([
      { belt: 'branca', label: 'Branca', count: 1, bgHex: '#F8FAFC' },
      { belt: 'azul', label: 'Azul', count: 1, bgHex: '#1D4ED8' },
      { belt: 'roxa', label: 'Roxa', count: 1, bgHex: '#7E22CE' },
    ]);
  });
});
