import { describe, expect, it } from 'vitest';
import { getHeaderLogoSrc } from '../config/brand';
import {
  buildDueDate,
  formatDateBR,
  formatDurationSince,
  formatMonthBR,
  getMonthRange,
  isPaymentOverdue,
} from '../lib/dates';

describe('Utilitários de Data — IFPJJ', () => {
  it('formata datas YYYY-MM-DD e meses YYYY-MM em PT-BR', () => {
    expect(formatDateBR('2026-11-30')).toBe('30/11/2026');
    expect(formatMonthBR('2026-11')).toBe('Nov/2026');
    expect(buildDueDate('2026-02', 31)).toBe('2026-02-28');
  });

  it('calcula duração desde a última graduação', () => {
    const ref = new Date(2026, 10, 30); // 30/11/2026
    expect(formatDurationSince('2025-07-30', ref)).toBe('1 ano e 4 meses');
    expect(formatDurationSince('2026-08-30', ref)).toBe('3 meses');
    expect(formatDurationSince('2026-11-30', ref)).toBe('Hoje');
  });

  it('gera faixa de meses ordenada e detecta atraso corretamente', () => {
    const range = getMonthRange(3, new Date(2026, 10, 30));
    expect(range).toEqual(['2026-09', '2026-10', '2026-11']);

    expect(isPaymentOverdue('2026-11-10', 'pendente', '2026-11-30')).toBe(true);
    expect(isPaymentOverdue('2026-11-10', 'pago', '2026-11-30')).toBe(false);
    expect(isPaymentOverdue('2026-12-05', 'pendente', '2026-11-30')).toBe(false);
  });

  it('exibe logo de Natal até 05/01/2027 e volta para a logo original a partir de 06/01/2027', () => {
    expect(getHeaderLogoSrc(new Date('2026-12-03T14:00:00.000-03:00'))).toBe(
      '/icons/logo-natal.jpg',
    );
    expect(getHeaderLogoSrc(new Date('2027-01-05T23:59:00.000-03:00'))).toBe(
      '/icons/logo-natal.jpg',
    );
    expect(getHeaderLogoSrc(new Date('2027-01-06T00:01:00.000-03:00'))).toBe(
      '/icons/logo.png',
    );
  });
});
