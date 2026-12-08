import { describe, expect, it } from 'vitest';
import { calculateBjjCategory, formatKgBR } from '../lib/bjjCategory';

describe('calculateBjjCategory (FJJERJ 2026 Com Kimono)', () => {
  const YEAR = 2026;

  it('maps birth years strictly using anoAtual - anoNascimento across all divisions', () => {
    expect(
      calculateBjjCategory({ birthDate: '2022-12-31', weightKg: 11.5, belt: 'branca', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Pré-Mirim 1');
    expect(
      calculateBjjCategory({ birthDate: '2021-01-01', weightKg: 15.0, belt: 'branca', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Pré-Mirim 2');
    expect(
      calculateBjjCategory({ birthDate: '2020-06-15', weightKg: 21.0, belt: 'branca', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Pré-Mirim 3');
    expect(
      calculateBjjCategory({ birthDate: '2019-06-15', weightKg: 24.0, belt: 'cinza', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Mirim 1');
    expect(
      calculateBjjCategory({ birthDate: '2018-06-15', weightKg: 30.0, belt: 'cinza', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Mirim 2');
    expect(
      calculateBjjCategory({ birthDate: '2017-06-15', weightKg: 33.0, belt: 'cinza', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Mirim 3');
    expect(
      calculateBjjCategory({ birthDate: '2016-06-15', weightKg: 36.2, belt: 'amarela', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Infantil 1');
    expect(
      calculateBjjCategory({ birthDate: '2015-06-15', weightKg: 42.3, belt: 'amarela', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Infantil 2');
    expect(
      calculateBjjCategory({ birthDate: '2014-06-15', weightKg: 48.0, belt: 'laranja', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Infantil 3');
    expect(
      calculateBjjCategory({ birthDate: '2013-06-15', weightKg: 50.0, belt: 'laranja', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Infanto-Juvenil 1');
    expect(
      calculateBjjCategory({ birthDate: '2012-06-15', weightKg: 56.0, belt: 'verde', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Infanto-Juvenil 2');
    expect(
      calculateBjjCategory({ birthDate: '2011-06-15', weightKg: 60.0, belt: 'verde', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Infanto-Juvenil 3');
    expect(
      calculateBjjCategory({ birthDate: '2010-06-15', weightKg: 64.0, belt: 'azul', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Juvenil 1');
    expect(
      calculateBjjCategory({ birthDate: '2009-06-15', weightKg: 69.0, belt: 'azul', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Juvenil 2');
    expect(
      calculateBjjCategory({ birthDate: '2008-06-15', weightKg: 76.0, belt: 'azul', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Adulto');
    expect(
      calculateBjjCategory({ birthDate: '1996-11-20', weightKg: 82.0, belt: 'roxa', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Master 1');
    expect(
      calculateBjjCategory({ birthDate: '1990-02-10', weightKg: 82.0, belt: 'marrom', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Master 2');
    expect(
      calculateBjjCategory({ birthDate: '1985-02-10', weightKg: 82.0, belt: 'preta', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Master 3');
    expect(
      calculateBjjCategory({ birthDate: '1980-02-10', weightKg: 82.0, belt: 'preta', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Master 4');
    expect(
      calculateBjjCategory({ birthDate: '1975-02-10', weightKg: 82.0, belt: 'preta', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Master 5');
    expect(
      calculateBjjCategory({ birthDate: '1970-02-10', weightKg: 82.0, belt: 'preta', gender: 'masculino', referenceYear: YEAR }).ageDivisionLabel,
    ).toBe('Master 6');
  });

  it('computes exact Adulto/Master Masculino weight boundaries including Super-Pesado -> Pesadíssimo', () => {
    const leve = calculateBjjCategory({
      birthDate: '2000-05-01',
      weightKg: 76.0,
      belt: 'azul',
      gender: 'masculino',
      referenceYear: YEAR,
    });
    expect(leve.status).toBe('complete');
    expect(leve.weightClassName).toBe('Leve');
    expect(leve.maxWeightKg).toBe(76.0);
    expect(leve.marginToLimitKg).toBe(0);
    expect(leve.fullLabel).toBe('Adulto Masculino • Faixa Azul • Leve');

    const medio = calculateBjjCategory({
      birthDate: '2000-05-01',
      weightKg: 76.1,
      belt: 'azul',
      gender: 'masculino',
      referenceYear: YEAR,
    });
    expect(medio.weightClassName).toBe('Médio');
    expect(medio.maxWeightKg).toBe(82.3);

    const superPesado = calculateBjjCategory({
      birthDate: '1992-05-01',
      weightKg: 100.5,
      belt: 'preta',
      gender: 'masculino',
      referenceYear: YEAR,
    });
    expect(superPesado.ageDivisionLabel).toBe('Master 1');
    expect(superPesado.weightClassName).toBe('Super-Pesado');
    expect(superPesado.maxWeightKg).toBe(100.5);

    const pesadissimo = calculateBjjCategory({
      birthDate: '1992-05-01',
      weightKg: 100.6,
      belt: 'preta',
      gender: 'masculino',
      referenceYear: YEAR,
    });
    expect(pesadissimo.weightClassName).toBe('Pesadíssimo');
    expect(pesadissimo.maxWeightKg).toBeNull();
  });

  it('computes exact Feminino boundaries ending at Super-Pesado without Pesadíssimo', () => {
    const juvFem = calculateBjjCategory({
      birthDate: '2010-08-12',
      weightKg: 72.0,
      belt: 'azul',
      gender: 'feminino',
      referenceYear: YEAR,
    });
    expect(juvFem.status).toBe('complete');
    expect(juvFem.ageDivisionLabel).toBe('Juvenil 1');
    expect(juvFem.weightClassName).toBe('Super-Pesado');
    expect(juvFem.maxWeightKg).toBeNull();

    const adultoFemPesado = calculateBjjCategory({
      birthDate: '2001-03-10',
      weightKg: 79.3,
      belt: 'roxa',
      gender: 'feminino',
      referenceYear: YEAR,
    });
    expect(adultoFemPesado.weightClassName).toBe('Pesado');
    expect(adultoFemPesado.maxWeightKg).toBe(79.3);

    const adultoFemSuper = calculateBjjCategory({
      birthDate: '2001-03-10',
      weightKg: 79.4,
      belt: 'roxa',
      gender: 'feminino',
      referenceYear: YEAR,
    });
    expect(adultoFemSuper.weightClassName).toBe('Super-Pesado');
    expect(adultoFemSuper.maxWeightKg).toBeNull();
  });

  it('works unisex without gender up to age 15 and returns needs_gender previews for 16+', () => {
    const kid = calculateBjjCategory({
      birthDate: '2015-09-01',
      weightKg: 35.5,
      belt: 'amarela',
      gender: null,
      referenceYear: YEAR,
    });
    expect(kid.status).toBe('complete');
    expect(kid.ageDivisionLabel).toBe('Infantil 2');
    expect(kid.weightClassName).toBe('Pena');
    expect(kid.maxWeightKg).toBe(36.2);

    const needsGender = calculateBjjCategory({
      birthDate: '2004-04-01',
      weightKg: 68.5,
      belt: 'azul',
      gender: null,
      referenceYear: YEAR,
    });
    expect(needsGender.status).toBe('needs_gender');
    expect(needsGender.masculinoPreview).toEqual({ weightClassName: 'Pena', maxWeightKg: 70.0 });
    expect(needsGender.femininoPreview).toEqual({ weightClassName: 'Médio', maxWeightKg: 69.0 });
  });

  it('returns incomplete when weight or birthDate is missing and formats kg cleanly', () => {
    const missingWeight = calculateBjjCategory({
      birthDate: '1999-01-01',
      weightKg: null,
      belt: 'marrom',
      gender: 'masculino',
      referenceYear: YEAR,
    });
    expect(missingWeight.status).toBe('incomplete');
    expect(missingWeight.ageDivisionLabel).toBe('Adulto');
    expect(missingWeight.missingFields).toEqual(['peso (kg)']);

    expect(formatKgBR(76)).toBe('76 kg');
    expect(formatKgBR(82.3)).toBe('82,3 kg');
  });
});
