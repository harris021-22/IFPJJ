import { describe, expect, it } from 'vitest';
import { sortPolosWithHomeFirst } from '../lib/clipboard';
import type { Polo } from '../types/models';

function makePolo(id: string, name: string): Polo {
  return {
    id,
    name,
    address: `Rua ${name}, 100`,
    active: true,
    professorIds: [],
    professorSummaries: [],
    monitorIds: [],
    activeStudentsCount: 0,
  };
}

describe('sortPolosWithHomeFirst', () => {
  const sample = [
    makePolo('p3', 'Zona Sul'),
    makePolo('p1', 'Centro'),
    makePolo('p2', 'Norte'),
  ];

  it('pins homePoloId first and sorts remaining polos alphabetically pt-BR', () => {
    const result = sortPolosWithHomeFirst(sample, 'p3');
    expect(result.map((p) => p.id)).toEqual(['p3', 'p1', 'p2']);
  });

  it('sorts alphabetically when homePoloId is null, undefined, or not found', () => {
    expect(sortPolosWithHomeFirst(sample, null).map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(sortPolosWithHomeFirst(sample, undefined).map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(sortPolosWithHomeFirst(sample, 'missing').map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
  });

  it('does not mutate the input array', () => {
    const copy = [...sample];
    sortPolosWithHomeFirst(copy, 'p2');
    expect(copy.map((p) => p.id)).toEqual(['p3', 'p1', 'p2']);
  });
});
