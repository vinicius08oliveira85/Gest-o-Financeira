import { useState } from 'react';
import { Download } from './icons';
import type { CardExpense, CreditCard, Entry, Loan } from '../types';
import { downloadCsv, formatCurrency, parseDateLocal, todayLocalISO } from '../lib/format';
import {
  getLoanMonthImpactPosted,
  getLoanMonthPaidInterest,
  getLoanMonthPendingAmount,
} from '../lib/loans';
import { getCardLimitUsage } from '../lib/cardInvoice';
import { getMonthTotals } from '../lib/monthTotals';
import { buildMonthlyTrend, buildTrendCsv } from '../lib/monthlyTrend';
import { buildReportsCsv } from '../lib/reports';
import { chipClass } from '../lib/neu';
import { DeltaBadge } from './DeltaBadge';
import { MonthlyTrendChart } from './MonthlyTrendChart';
import { EmptyState } from './EmptyState';
import { TREND_MONTHS_KEY } from '../constants';

type ReportsPanelProps = {
  entries: Entry[];
  month: number;
  year: number;
  cards?: CreditCard[];
  cardExpenses?: CardExpense[];
  loans?: Loan[];
  /** Abre a aba de lançamentos já filtrada pela categoria clicada. */
  onSelectCategory?: (category: string) => void;
  /** Abre a aba de empréstimos a partir do resumo do relatório. */
  onOpenLoans?: () => void;
};

function formatCycleDate(d: Date): string {
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

const TREND_MONTHS_OPTIONS = [3, 6, 12] as const;
type TrendMonths = (typeof TREND_MONTHS_OPTIONS)[number];

function readTrendMonths(): TrendMonths {
  const value = Number(localStorage.getItem(TREND_MONTHS_KEY));
  return (TREND_MONTHS_OPTIONS as readonly number[]).includes(value) ? (value as TrendMonths) : 6;
}

export function ReportsPanel({
  entries,
  month,
  year,
  cards = [],
  cardExpenses = [],
  loans = [],
  onSelectCategory,
  onOpenLoans,
}: ReportsPanelProps) {
  const byPeriod = entries.filter((d) => {
    const date = parseDateLocal(d.dueDate);
    return date.getMonth() === month && date.getFullYear() === year;
  });

  // Depósito na meta (cash+goalId) → saída do caixa; Saque (debt+goalId) → entrada
  const isEntrada = (d: (typeof byPeriod)[0]) => (d.goalId ? d.type === 'debt' : d.type === 'cash');
  const isSaida = (d: (typeof byPeriod)[0]) => (d.goalId ? d.type === 'cash' : d.type === 'debt');

  // Totais do mês pelo helper único (mesma regra do Resumo).
  const totals = getMonthTotals(entries, month, year);

  // Parcelas de empréstimo em aberto no mês são saídas do mês: entram como
  // pendentes porque as pagas já estão em `entries` (evita contar duas vezes).
  const loanPending = getLoanMonthPendingAmount(loans, month, year, todayLocalISO());
  const saidasComEmprestimos = totals.saidas + loanPending;

  // Peso do empréstimo nas saídas do mês casando com o que está lançado: uma
  // parcela paga em outro mês não pode inflar o mês do vencimento.
  const loanImpact = getLoanMonthImpactPosted(entries, loans, month, year, todayLocalISO());
  const loanShareSaidas = saidasComEmprestimos > 0 ? (loanImpact / saidasComEmprestimos) * 100 : 0;
  const outrasSaidas = Math.max(0, Math.round((saidasComEmprestimos - loanImpact) * 100) / 100);
  // Juros que saíram do caixa no mês (parcelas pagas + quitação), não o juro
  // contratado: é o custo do empréstimo que já foi efetivamente pago.
  const loanPaidInterest = getLoanMonthPaidInterest(loans, month, year, entries);

  const totalEntradasFinalizadas = totals.entradasFinalizadas;
  const totalSaidasFinalizadas = totals.saidasFinalizadas;
  const saldoDoMes = totals.saldo;
  // Os KPIs de total incluem pendentes; o saldo não. Mostrar o split deixa a
  // conta reconciliável (entradas − saídas ≠ saldo quando há pendentes).
  const totalEntradasPendentes = totals.entradasPendentes;
  const totalSaidasPendentes = totals.saidasPendentes + loanPending;

  const prevDate = new Date(year, month - 1, 1);
  const prevTotals = getMonthTotals(entries, prevDate.getMonth(), prevDate.getFullYear());
  const prevTotalEntradas = prevTotals.entradas;
  const prevTotalSaidas =
    prevTotals.saidas +
    getLoanMonthPendingAmount(loans, prevDate.getMonth(), prevDate.getFullYear(), todayLocalISO());
  const prevSaldo = prevTotals.saldo;

  const totalByCategorySaidas = byPeriod.reduce<Record<string, number>>((acc, d) => {
    if (!d.category || !isSaida(d)) return acc;
    acc[d.category] = (acc[d.category] ?? 0) + d.amount;
    return acc;
  }, {});

  if (loanPending > 0) {
    totalByCategorySaidas['Empréstimos'] =
      (totalByCategorySaidas['Empréstimos'] ?? 0) + loanPending;
  }

  const totalByCategoryEntradas = byPeriod.reduce<Record<string, number>>((acc, d) => {
    if (!d.category || !isEntrada(d)) return acc;
    acc[d.category] = (acc[d.category] ?? 0) + d.amount;
    return acc;
  }, {});

  const categorySaidasEntries = Object.entries(totalByCategorySaidas).sort((a, b) => b[1] - a[1]);
  const categoryEntradasEntries = Object.entries(totalByCategoryEntradas).sort(
    (a, b) => b[1] - a[1]
  );
  const maxCategorySaidas = categorySaidasEntries.length > 0 ? categorySaidasEntries[0][1] : 0;
  const maxCategoryEntradas =
    categoryEntradasEntries.length > 0 ? categoryEntradasEntries[0][1] : 0;

  const monthLabel = new Date(year, month).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });

  const cycleStart = new Date(year, month, 1);
  const cycleEnd = new Date(year, month + 1, 0);
  const cycleLabel = `Ciclo: ${formatCycleDate(cycleStart)} a ${formatCycleDate(cycleEnd)}`;

  const [trendMonths, setTrendMonths] = useState<TrendMonths>(readTrendMonths);

  const handleTrendMonths = (m: TrendMonths) => {
    setTrendMonths(m);
    localStorage.setItem(TREND_MONTHS_KEY, String(m));
  };

  const trend = buildMonthlyTrend(entries, month, year, trendMonths, cardExpenses, cards, loans);

  // Faturas do mês por cartão + limite comprometido (mesma regra do card do
  // cartão: parcelas e faturas em aberto, não só a fatura do mês). Reutilizada
  // na seção visual e no CSV do relatório.
  const cardTotals = cards.map((card) => {
    const cardCardExpenses = cardExpenses.filter((e) => e.cardId === card.id);
    const cardInvoices = entries.filter((e) => e.isCardInvoice && e.cardId === card.id);
    return {
      id: card.id,
      name: card.name,
      total: cardCardExpenses
        .filter((e) => e.billingMonth === month && e.billingYear === year)
        .reduce((sum, e) => sum + e.amount, 0),
      used: getCardLimitUsage(card, cardCardExpenses, cardInvoices).used,
      limit: card.limitAmount,
    };
  });

  const handleExportTrend = () => {
    downloadCsv(buildTrendCsv(trend), `evolucao-mensal_${todayLocalISO()}.csv`);
  };

  const handleExportReports = () => {
    downloadCsv(
      buildReportsCsv({
        monthLabel,
        totals: {
          entradas: totals.entradas,
          saidas: saidasComEmprestimos,
          saldo: saldoDoMes,
          prevEntradas: prevTotalEntradas,
          prevSaidas: prevTotalSaidas,
          prevSaldo,
          entradasFinalizadas: totalEntradasFinalizadas,
          saidasFinalizadas: totalSaidasFinalizadas,
          entradasPendentes: totalEntradasPendentes,
          saidasPendentes: totalSaidasPendentes,
        },
        categories: { saidas: totalByCategorySaidas, entradas: totalByCategoryEntradas },
        cards: cardTotals,
        loans: { impact: loanImpact, paidInterest: loanPaidInterest },
      }),
      `relatorios_${todayLocalISO()}.csv`
    );
  };

  return (
    <section className="section-stack">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Relatórios de {monthLabel}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportReports}
              aria-label="Exportar relatórios completos em CSV"
              className="neu-btn flex items-center gap-1 px-2.5 py-1 rounded-lg text-2xs font-medium text-slate-600 dark:text-slate-300 hover:opacity-75 active:scale-[0.98] transition-all"
              title="Exportar relatórios completos (KPIs, categorias e faturas) em CSV"
            >
              <Download size={14} />
              Exportar
            </button>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Visão rápida de entradas, saídas e categorias.
            </p>
          </div>
        </div>
        <p className="neu-inset-sm text-xs font-medium text-slate-600 dark:text-slate-300 rounded-lg px-3 py-2 w-fit">
          {cycleLabel}
        </p>
      </div>

      <div className="reports-kpi-grid">
        <div className="neu-surface rounded-xl card-pad">
          <p className="text-3xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Total entradas
          </p>
          <p className="text-lg font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
            {formatCurrency(totals.entradas)}
          </p>
          <DeltaBadge current={totals.entradas} previous={prevTotalEntradas} />
          <p className="text-3xs text-slate-600 dark:text-slate-400 mt-0.5">
            {formatCurrency(totalEntradasFinalizadas)} finalizadas ·{' '}
            {formatCurrency(totalEntradasPendentes)} pendentes
          </p>
        </div>
        <div className="neu-surface rounded-xl card-pad">
          <p className="text-3xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Total saídas
          </p>
          <p className="text-lg font-semibold text-red-600 dark:text-red-400 mt-0.5">
            {formatCurrency(saidasComEmprestimos)}
          </p>
          <DeltaBadge current={saidasComEmprestimos} previous={prevTotalSaidas} invert />
          <p className="text-3xs text-slate-600 dark:text-slate-400 mt-0.5">
            {formatCurrency(totalSaidasFinalizadas)} finalizadas ·{' '}
            {formatCurrency(totalSaidasPendentes)} pendentes
          </p>
        </div>
        <div className="neu-surface rounded-xl card-pad">
          <p className="text-3xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Saldo do mês
          </p>
          <p className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            {formatCurrency(saldoDoMes)}
          </p>
          <DeltaBadge current={saldoDoMes} previous={prevSaldo} />
          <p className="text-3xs text-slate-600 dark:text-slate-400 mt-0.5">
            Só lançamentos finalizados
          </p>
        </div>
      </div>

      <div className="reports-split-grid">
        <div className="neu-surface rounded-2xl card-pad section-stack">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Entradas x Saídas
          </h3>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Entradas</span>
              <span className="font-semibold text-emerald-600">
                {formatCurrency(totals.entradas)}
              </span>
            </div>
            <div className="h-2 neu-progress-track">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{
                  width:
                    totals.entradas + saidasComEmprestimos === 0
                      ? '0%'
                      : `${(totals.entradas / (totals.entradas + saidasComEmprestimos)) * 100}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Saídas</span>
              <span className="font-semibold text-red-600 dark:text-red-400">
                {formatCurrency(saidasComEmprestimos)}
              </span>
            </div>
            <div className="h-2 neu-progress-track">
              <div
                className="h-full bg-red-500 transition-all"
                style={{
                  width:
                    totals.entradas + saidasComEmprestimos === 0
                      ? '0%'
                      : `${
                          (saidasComEmprestimos / (totals.entradas + saidasComEmprestimos)) * 100
                        }%`,
                }}
              />
            </div>
          </div>
        </div>

        {(loanImpact > 0 || loanPaidInterest > 0) && (
          <div className="neu-surface rounded-2xl card-pad section-stack">
            <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Empréstimos nas saídas do mês
            </h3>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-lg font-semibold text-amber-600 dark:text-amber-400">
                {formatCurrency(loanImpact)}
              </p>
              <p className="text-3xs text-slate-600 dark:text-slate-400">
                {loanShareSaidas.toFixed(0)}% das saídas
              </p>
            </div>
            <div className="h-2 neu-progress-track">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{ width: `${Math.min(100, loanShareSaidas)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <span>Demais saídas</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {formatCurrency(outrasSaidas)}
              </span>
            </div>
            {loanPaidInterest > 0 && (
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Juros pagos no mês</span>
                <span className="font-medium text-amber-700 dark:text-amber-400">
                  {formatCurrency(loanPaidInterest)}
                </span>
              </div>
            )}
            <p className="text-3xs text-slate-600 dark:text-slate-400">
              Parcelas do mês em aberto + saídas de empréstimo já lançadas no mês (mesmo pagas em
              outro mês). Os juros pagos são a fatia de juros das parcelas já pagas no mês.
            </p>
            {onOpenLoans && (
              <button
                type="button"
                onClick={onOpenLoans}
                className="self-start text-2xs font-medium text-amber-700 dark:text-amber-400 hover:underline"
              >
                Ver empréstimos
              </button>
            )}
          </div>
        )}

        <div className="neu-surface rounded-2xl card-pad section-stack">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Categorias (saídas)
          </h3>
          <p className="text-3xs text-slate-600 dark:text-slate-400 -mt-1">
            Todos os lançamentos do mês (finalizados e pendentes) + parcelas de empréstimo em
            aberto.
          </p>
          {categorySaidasEntries.length === 0 ? (
            <EmptyState
              variant="expenses"
              title="Nenhuma saída no mês"
              description="Registre saídas para ver os gastos por categoria aqui."
              className="mb-2"
            />
          ) : (
            <div className="space-y-2">
              {categorySaidasEntries.map(([cat, value]) => (
                <div key={`s-${cat}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    {onSelectCategory ? (
                      <button
                        type="button"
                        onClick={() => onSelectCategory(cat)}
                        title={`Ver lançamentos de ${cat}`}
                        className="truncate max-w-[140px] text-left hover:text-slate-900 dark:hover:text-slate-100 hover:underline"
                      >
                        {cat}
                      </button>
                    ) : (
                      <span className="truncate max-w-[140px]">{cat}</span>
                    )}
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {formatCurrency(value)}
                    </span>
                  </div>
                  <div className="h-1.5 neu-progress-track">
                    <div
                      className="h-full bg-red-500 dark:bg-red-600 transition-all"
                      style={{
                        width:
                          maxCategorySaidas === 0 ? '0%' : `${(value / maxCategorySaidas) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="neu-surface rounded-2xl card-pad section-stack">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Categorias (entradas)
          </h3>
          {categoryEntradasEntries.length === 0 ? (
            <EmptyState variant="reports" className="mb-2" />
          ) : (
            <div className="space-y-2">
              {categoryEntradasEntries.map(([cat, value]) => (
                <div key={`e-${cat}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    {onSelectCategory ? (
                      <button
                        type="button"
                        onClick={() => onSelectCategory(cat)}
                        title={`Ver lançamentos de ${cat}`}
                        className="truncate max-w-[140px] text-left hover:text-slate-900 dark:hover:text-slate-100 hover:underline"
                      >
                        {cat}
                      </button>
                    ) : (
                      <span className="truncate max-w-[140px]">{cat}</span>
                    )}
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {formatCurrency(value)}
                    </span>
                  </div>
                  <div className="h-1.5 neu-progress-track">
                    <div
                      className="h-full bg-emerald-500 dark:bg-emerald-600 transition-all"
                      style={{
                        width:
                          maxCategoryEntradas === 0
                            ? '0%'
                            : `${(value / maxCategoryEntradas) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="neu-surface rounded-2xl card-pad section-stack">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Evolução mensal
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="neu-inset flex p-1 rounded-full"
              role="group"
              aria-label="Período da evolução"
            >
              {TREND_MONTHS_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleTrendMonths(m)}
                  aria-pressed={trendMonths === m}
                  className={chipClass(trendMonths === m)}
                >
                  {m}m
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportTrend}
              className="neu-btn flex items-center gap-1 px-2.5 py-1 rounded-lg text-2xs font-medium text-slate-600 dark:text-slate-300 hover:opacity-75 active:scale-[0.98] transition-all"
              title="Exportar evolução em CSV"
            >
              <Download size={14} />
              Exportar
            </button>
            <p className="text-3xs text-slate-600 dark:text-slate-400">
              Últimos {trend.length} meses (entradas e saídas lançadas)
            </p>
          </div>
        </div>
        <MonthlyTrendChart data={trend} />
      </div>

      {cards.length > 0 && (
        <div className="neu-surface rounded-2xl card-pad section-stack">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Faturas do mês
          </h3>
          <div className="space-y-3">
            {cardTotals.map((card) => {
              const usageRatio = card.limit > 0 ? card.used / card.limit : 0;
              const progressColor =
                usageRatio >= 0.9
                  ? 'bg-red-500'
                  : usageRatio >= 0.7
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
              return (
                <div key={card.id}>
                  <div className="flex justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 mb-1">
                    <span className="font-medium">{card.name}</span>
                    <span className="shrink-0">
                      Fatura {formatCurrency(card.total)}
                      <span className="text-slate-600 dark:text-slate-400">
                        {' '}
                        de {formatCurrency(card.limit)}
                      </span>
                    </span>
                  </div>
                  <div
                    className="h-1.5 neu-progress-track"
                    title={`Limite usado: ${formatCurrency(card.used)} de ${formatCurrency(
                      card.limit
                    )} — inclui faturas e parcelas em aberto`}
                  >
                    <div
                      className={`h-full rounded-full transition-all ${progressColor}`}
                      style={{ width: `${Math.min(usageRatio * 100, 100)}%` }}
                    />
                  </div>
                  <p className="flex justify-between text-3xs text-slate-600 dark:text-slate-400 mt-0.5">
                    <span>Limite usado {formatCurrency(card.used)}</span>
                    <span>{(usageRatio * 100).toFixed(0)}% do limite</span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
