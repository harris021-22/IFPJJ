import { describe, expect, it } from 'vitest';
import {
  evaluateHorizontalTabSwipe,
  resolveActiveMobileTabIndex,
} from '../lib/swipeNavigation';

const STUDENT_TABS = [
  '/aluno',
  '/aluno/checkin',
  '/minha-mensalidade',
  '/aluno/historico',
  '/aluno/perfil',
];

describe('Navegação por Swipe entre Abas Mobile — IFPJJ', () => {
  it('resolve corretamente o índice da aba ativa (incluindo alias /perfil)', () => {
    expect(resolveActiveMobileTabIndex('/aluno', STUDENT_TABS)).toBe(0);
    expect(resolveActiveMobileTabIndex('/aluno/checkin', STUDENT_TABS)).toBe(1);
    expect(resolveActiveMobileTabIndex('/minha-mensalidade', STUDENT_TABS)).toBe(2);
    expect(resolveActiveMobileTabIndex('/aluno/historico', STUDENT_TABS)).toBe(3);
    expect(resolveActiveMobileTabIndex('/aluno/perfil', STUDENT_TABS)).toBe(4);
    expect(resolveActiveMobileTabIndex('/perfil', STUDENT_TABS)).toBe(4);
    expect(resolveActiveMobileTabIndex('/outra-rota', STUDENT_TABS)).toBe(-1);
  });

  it('navega sequencialmente para frente e para trás entre as 5 abas do aluno', () => {
    // Direita para esquerda -> próxima aba
    expect(
      evaluateHorizontalTabSwipe({
        startX: 280,
        startY: 320,
        endX: 160,
        endY: 330,
        durationMs: 240,
        viewportWidth: 390,
        currentIndex: 0,
        tabPaths: STUDENT_TABS,
      }),
    ).toEqual({ targetPath: '/aluno/checkin', direction: 'next' });

    expect(
      evaluateHorizontalTabSwipe({
        startX: 280,
        startY: 320,
        endX: 170,
        endY: 325,
        durationMs: 220,
        viewportWidth: 390,
        currentIndex: 3,
        tabPaths: STUDENT_TABS,
      }),
    ).toEqual({ targetPath: '/aluno/perfil', direction: 'next' });

    // Esquerda para direita -> aba anterior
    expect(
      evaluateHorizontalTabSwipe({
        startX: 110,
        startY: 320,
        endX: 230,
        endY: 315,
        durationMs: 260,
        viewportWidth: 390,
        currentIndex: 2,
        tabPaths: STUDENT_TABS,
      }),
    ).toEqual({ targetPath: '/aluno/checkin', direction: 'prev' });
  });

  it('bloqueia nas extremidades (primeira e última aba)', () => {
    expect(
      evaluateHorizontalTabSwipe({
        startX: 100,
        startY: 300,
        endX: 220,
        endY: 300,
        durationMs: 200,
        viewportWidth: 390,
        currentIndex: 0,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();

    expect(
      evaluateHorizontalTabSwipe({
        startX: 280,
        startY: 300,
        endX: 160,
        endY: 300,
        durationMs: 200,
        viewportWidth: 390,
        currentIndex: 4,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();
  });

  it('ignora rolagem vertical/diagonal, toques curtos, bordas, gestos lentos e desktop', () => {
    // Rolagem vertical
    expect(
      evaluateHorizontalTabSwipe({
        startX: 200,
        startY: 400,
        endX: 130,
        endY: 250,
        durationMs: 250,
        viewportWidth: 390,
        currentIndex: 1,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();

    // Distância insuficiente (< 64px)
    expect(
      evaluateHorizontalTabSwipe({
        startX: 220,
        startY: 300,
        endX: 170,
        endY: 300,
        durationMs: 180,
        viewportWidth: 390,
        currentIndex: 1,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();

    // Borda esquerda (< 24px) para não brigar com gesto nativo de voltar
    expect(
      evaluateHorizontalTabSwipe({
        startX: 12,
        startY: 300,
        endX: 180,
        endY: 300,
        durationMs: 220,
        viewportWidth: 390,
        currentIndex: 1,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();

    // Gesto lento (> 700ms)
    expect(
      evaluateHorizontalTabSwipe({
        startX: 280,
        startY: 300,
        endX: 140,
        endY: 300,
        durationMs: 900,
        viewportWidth: 390,
        currentIndex: 1,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();

    // Desktop (>= 1024px)
    expect(
      evaluateHorizontalTabSwipe({
        startX: 600,
        startY: 300,
        endX: 400,
        endY: 300,
        durationMs: 220,
        viewportWidth: 1280,
        currentIndex: 1,
        tabPaths: STUDENT_TABS,
      }),
    ).toBeNull();
  });

  it('suporta swipe horizontal nas 5 abas principais do Administrador e Desenvolvedor', () => {
    const adminTabs = [
      '/admin',
      '/professor/qrcode',
      '/admin/alunos',
      '/admin/financeiro',
      '/mural',
    ];
    expect(resolveActiveMobileTabIndex('/admin/alunos', adminTabs)).toBe(2);
    expect(
      evaluateHorizontalTabSwipe({
        startX: 280,
        startY: 300,
        endX: 160,
        endY: 305,
        durationMs: 220,
        viewportWidth: 390,
        currentIndex: 2,
        tabPaths: adminTabs,
      }),
    ).toEqual({ targetPath: '/admin/financeiro', direction: 'next' });
  });
});
