import React, { useState } from 'react';
import {
  Plus,
  CreditCard as CreditCardIcon,
  ListChecks,
  Send,
  Pencil,
  CheckCircle2,
  Circle,
} from './icons';
import type { CardExpense, CreditCard, Entry } from '../types';
import { findInvoiceEntryForCycle, getCardLimitUsage, getInvoiceDueDate } from '../lib/cardInvoice';
import { formatCurrency } from '../lib/format';

type InvoiceSummary = {
  month: number;
  year: number;
  total: number;
  /** Valor gravado no lançamento da fatura (0 quando ainda não registrada). */
  amount: number;
  hasEntry: boolean;
  isPaid: boolean;
};

type Props = {
  card: CreditCard;
  expenses: CardExpense[];
  invoiceEntries: Entry[];
  currentMonth: number;
  currentYear: number;
  onEditCard: (card: CreditCard) => void;
  onAddExpense: (card: CreditCard) => void;
  onEditExpense: (expense: CardExpense) => void;
  onRegisterInvoice: (card: CreditCard, month: number, year: number, total: number) => void;
  /** Aberto a partir de outra tela (fatura/alerta): mostra os gastos e rola até aqui. */
  focused?: boolean;
  onFocusConsumed?: () => void;
};

export function CardItem({
  card,
  expenses,
  invoiceEntries,
  currentMonth,
  currentYear,
  onEditCard,
  onAddExpense,
  onEditExpense,
  onRegisterInvoice,
  focused = false,
  onFocusConsumed,
}: Props) {
  const [showExpenses, setShowExpenses] = useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  // Deep-link de outra tela: abre a lista de gastos e traz o cartão para a vista.
  React.useEffect(() => {
    if (!focused) return;
    setShowExpenses(true);
    // `scrollIntoView` não existe em jsdom/ambientes sem layout.
    rootRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    onFocusConsumed?.();
  }, [focused, onFocusConsumed]);

  // Mês atual e os dois anteriores (o atual é o primeiro da lista)
  const invoices = React.useMemo<InvoiceSummary[]>(() => {
    const result: InvoiceSummary[] = [];
    for (let delta = 0; delta >= -2; delta--) {
      const d = new Date(currentYear, currentMonth + delta, 1);
      const month = d.getMonth();
      const year = d.getFullYear();
      const total = expenses
        .filter((e) => e.billingMonth === month && e.billingYear === year)
        .reduce((sum, e) => sum + e.amount, 0);
      const invoiceEntry = findInvoiceEntryForCycle(
        invoiceEntries,
        card.id,
        month,
        year,
        card.closingDay,
        card.dueDay
      );
      result.push({
        month,
        year,
        total,
        amount: invoiceEntry?.amount ?? 0,
        hasEntry: invoiceEntry != null,
        isPaid: invoiceEntry?.isPaid ?? false,
      });
    }
    return result;
  }, [expenses, invoiceEntries, currentMonth, currentYear, card.id, card.closingDay, card.dueDay]);

  const currentInvoice = invoices[0];
  const currentTotal = currentInvoice?.total ?? 0;

  // Limite livre considera todos os ciclos em aberto (não só a fatura atual):
  // fatura anterior não paga também ocupa limite e um parcelamento compromete o
  // limite inteiro, não apenas a parcela do mês que está sendo exibido.
  const limitUsage = getCardLimitUsage(card, expenses, invoiceEntries);
  // A barra é do limite, não da fatura: usar a fatura do mês fazia o uso do
  // limite despencar entre os meses de uma compra parcelada.
  const usageRatio = card.limitAmount > 0 ? limitUsage.used / card.limitAmount : 0;
  const progressColor =
    usageRatio >= 0.9 ? 'bg-red-500' : usageRatio >= 0.7 ? 'bg-amber-500' : 'bg-emerald-500';

  const currentExpenses = expenses.filter(
    (e) => e.billingMonth === currentMonth && e.billingYear === currentYear
  );

  const dueDate = getInvoiceDueDate(currentMonth, currentYear, card.dueDay);
  const dueDateFormatted = new Date(dueDate + 'T00:00:00').toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
  });

  return (
    <div
      ref={rootRef}
      className={`neu-surface rounded-2xl overflow-hidden ${
        focused ? 'ring-2 ring-blue-400/70' : ''
      }`}
    >
      {/* Card Header */}
      <div
        className="card-pad flex items-center justify-between"
        style={{ backgroundColor: card.color ?? '#1e293b' }}
      >
        <div className="flex items-center gap-3">
          <CreditCardIcon size={22} className="text-white/80" />
          <div>
            <p className="font-semibold text-white">{card.name}</p>
            <p className="text-xs text-white/70">
              Fecha dia {card.closingDay} · Vence dia {card.dueDay}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onEditCard(card)}
          className="text-white/70 hover:text-white transition-colors"
          aria-label="Editar cartão"
        >
          <Pencil size={16} />
        </button>
      </div>

      {/* Limit usage bar */}
      <div className="card-pad pt-0">
        {/* Em cards estreitos o vencimento desce para a linha de baixo em vez de
            cortar o valor da fatura. */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-slate-600 dark:text-slate-400 mb-1">
          <span>
            Fatura{' '}
            {new Date(currentYear, currentMonth).toLocaleDateString('pt-BR', { month: 'long' })} ·{' '}
            {formatCurrency(currentTotal)}
          </span>
          <span>Vence {dueDateFormatted}</span>
        </div>
        <div
          className="w-full h-2 neu-progress-track"
          title={`Limite usado: ${formatCurrency(limitUsage.used)} de ${formatCurrency(
            card.limitAmount
          )} — inclui faturas e parcelas em aberto`}
        >
          <div
            className={`h-2 rounded-full transition-all ${progressColor}`}
            style={{ width: `${Math.min(usageRatio * 100, 100)}%` }}
          />
        </div>
        <div className="flex justify-between text-xs mt-1">
          <span className="text-slate-600 dark:text-slate-400">Limite usado</span>
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            {formatCurrency(limitUsage.used)}{' '}
            <span className="font-normal text-slate-600 dark:text-slate-400">
              de {formatCurrency(card.limitAmount)}
            </span>
          </span>
        </div>
        <div className="flex justify-between text-2xs mt-0.5 text-slate-600 dark:text-slate-400">
          <span>Limite disponível</span>
          <span className="font-medium">{formatCurrency(limitUsage.available)}</span>
        </div>
      </div>

      {/* Actions */}
      <div className="card-pad pt-0 flex gap-[var(--inline-gap)]">
        <button
          type="button"
          onClick={() => onAddExpense(card)}
          className="neu-btn flex-1 flex items-center justify-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-xl py-2"
        >
          <Plus size={15} />
          Novo gasto
        </button>
        <button
          type="button"
          onClick={() => setShowExpenses((v) => !v)}
          className="neu-btn flex-1 flex items-center justify-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 rounded-xl py-2"
        >
          <ListChecks size={15} />
          {showExpenses ? 'Ocultar gastos' : 'Ver gastos'}
        </button>
        {currentTotal > 0 && (
          <button
            type="button"
            onClick={() => onRegisterInvoice(card, currentMonth, currentYear, currentTotal)}
            // Só a fatura em aberto é a ação primária do cartão; com a fatura já
            // registrada/paga ela vira secundária, para não haver vários verdes.
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium ${
              currentInvoice?.isPaid || currentInvoice?.hasEntry
                ? 'neu-btn text-slate-700 dark:text-slate-200'
                : 'neu-btn-primary'
            }`}
            title={
              currentInvoice?.isPaid
                ? 'Fatura já paga no fluxo de caixa — clique para atualizar o valor'
                : currentInvoice?.hasEntry
                  ? 'Fatura já registrada no fluxo de caixa — clique para atualizar o valor'
                  : 'Registrar fatura no fluxo de caixa'
            }
          >
            <Send size={14} />
            {currentInvoice?.isPaid ? 'Paga' : currentInvoice?.hasEntry ? 'Atualizar' : 'Fatura'}
          </button>
        )}
      </div>

      {/* Fatura paga é mês fechado: o valor não é reescrito sozinho. Mostra a
          diferença para o usuário decidir atualizar (botão da fatura). */}
      {currentInvoice?.isPaid &&
        currentInvoice.hasEntry &&
        Math.abs(currentInvoice.amount - currentTotal) > 0.005 && (
          <p className="card-pad pt-0 text-2xs text-amber-700 dark:text-amber-400">
            Fatura paga em {formatCurrency(currentInvoice.amount)} difere dos gastos do ciclo (
            {formatCurrency(currentTotal)}). Não alteramos meses fechados automaticamente.{' '}
            {currentTotal > 0
              ? 'Use o botão “Paga” para atualizar, se precisar.'
              : 'Os gastos deste ciclo foram removidos; a fatura paga permanece como histórico.'}
          </p>
        )}

      {/* Expenses list */}
      {showExpenses && (
        <div className="neu-modal-divider card-pad">
          <div className="neu-list max-h-60 overflow-y-auto">
            {currentExpenses.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 text-center py-2">
                Nenhum gasto nesta fatura
              </p>
            ) : (
              currentExpenses.map((exp) => (
                <button
                  key={exp.id}
                  type="button"
                  onClick={() => onEditExpense(exp)}
                  title="Editar gasto"
                  className="neu-list-item w-full flex items-center justify-between text-sm px-3 py-2 text-left cursor-pointer hover:opacity-75 active:scale-[0.99] transition-all"
                >
                  <span className="min-w-0">
                    <span className="block text-slate-800 dark:text-slate-200 font-medium truncate">
                      {exp.name}
                      {exp.installmentsCount && exp.installmentsCount > 1 && (
                        <span className="ml-1 text-xs text-slate-600 dark:text-slate-400">
                          ({exp.installmentNumber}/{exp.installmentsCount})
                        </span>
                      )}
                    </span>
                    {exp.category && (
                      <span className="block text-xs text-slate-600 dark:text-slate-400">
                        {exp.category}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <Pencil size={12} className="text-slate-300 dark:text-slate-600" />
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {formatCurrency(exp.amount)}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Past invoices */}
      {invoices.slice(1).some((inv) => inv.total > 0) && (
        <div className="neu-modal-divider card-pad py-[var(--inline-gap)]">
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-1.5 font-medium px-1">
            Faturas anteriores
          </p>
          <div className="neu-list">
            {invoices.slice(1).map((inv) => (
              <div
                key={`${inv.year}-${inv.month}`}
                className="neu-list-item flex justify-between items-center text-xs text-slate-600 dark:text-slate-400 px-3 py-2"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {inv.hasEntry &&
                    (inv.isPaid ? (
                      <CheckCircle2
                        size={13}
                        className="text-emerald-500 shrink-0"
                        aria-label="Fatura paga"
                      />
                    ) : (
                      <Circle
                        size={13}
                        className="text-slate-300 dark:text-slate-600 shrink-0"
                        aria-label="Fatura pendente"
                      />
                    ))}
                  <span className="truncate">
                    {new Date(inv.year, inv.month).toLocaleDateString('pt-BR', {
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                </span>
                <span
                  className={`font-medium shrink-0 ${
                    inv.hasEntry && inv.isPaid ? 'text-emerald-600 dark:text-emerald-400' : ''
                  }`}
                >
                  {formatCurrency(inv.total)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
