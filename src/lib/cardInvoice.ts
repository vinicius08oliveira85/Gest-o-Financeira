import type { CardExpense, CreditCard, Entry } from '../types';
import { parseDateLocal } from './format';
import { copyDueDateForMonth } from './recurringEntries';
import { splitInstallments } from './installments';
import { randomUUID } from './uuid';

/**
 * Determina a qual fatura (mês/ano) pertence uma compra, levando em conta o
 * dia de fechamento do cartão.
 *
 * Regra: se o dia da compra for > closingDay → vai para a fatura do mês seguinte.
 */
export function getBillingPeriod(
  purchaseDate: string,
  closingDay: number
): { month: number; year: number } {
  const d = parseDateLocal(purchaseDate);
  const day = d.getDate();
  const month = d.getMonth();
  const year = d.getFullYear();

  if (day > closingDay) {
    // Vai para a fatura do próximo mês
    const next = new Date(year, month + 1, 1);
    return { month: next.getMonth(), year: next.getFullYear() };
  }
  return { month, year };
}

/**
 * Data de fechamento da fatura no ciclo (closingDay do mês de cobrança).
 * Usada como dueDate do lançamento para aparecer no mês correto do fluxo.
 */
export function getInvoiceClosingDate(
  billingMonth: number,
  billingYear: number,
  closingDay: number
): string {
  const lastDay = new Date(billingYear, billingMonth + 1, 0).getDate();
  const safeDay = Math.min(closingDay, lastDay);
  const d = new Date(billingYear, billingMonth, safeDay);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Calcula a data de vencimento da fatura.
 * A fatura do ciclo billingMonth/billingYear vence no dueDay do mês seguinte.
 */
export function getInvoiceDueDate(
  billingMonth: number,
  billingYear: number,
  dueDay: number
): string {
  // Vencimento ocorre no mês seguinte ao ciclo de cobrança
  const dueDate = new Date(billingYear, billingMonth + 1, 1);
  const lastDay = new Date(dueDate.getFullYear(), dueDate.getMonth() + 1, 0).getDate();
  const safeDay = Math.min(dueDay, lastDay);
  const d = new Date(dueDate.getFullYear(), dueDate.getMonth(), safeDay);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Encontra o lançamento de fatura (isCardInvoice) já registrado no fluxo para o
 * ciclo billingMonth/billingYear do cartão. Faturas com invoicePaymentDueDate são
 * identificadas pelo vencimento (é a data do lançamento); faturas antigas, que
 * guardavam o vencimento no próprio dueDate, são aceitas em qualquer um dos meses.
 */
export function findInvoiceEntryForCycle(
  entries: Entry[],
  cardId: string,
  billingMonth: number,
  billingYear: number,
  _closingDay: number,
  _dueDay: number
): Entry | undefined {
  // Compara por mês/ano, não por dia exato: trocar closingDay ou dueDay muda as
  // datas da fatura e, com comparação exata, geraria uma segunda fatura do mesmo ciclo.
  const sameMonth = (iso: string, month: number, year: number) => {
    const d = parseDateLocal(iso);
    return d.getMonth() === month && d.getFullYear() === year;
  };
  // O vencimento cai no mês seguinte ao ciclo (Date normaliza o overflow de dezembro).
  const due = new Date(billingYear, billingMonth + 1, 1);
  const dueMonth = due.getMonth();
  const dueYear = due.getFullYear();
  return entries.find(
    (e) =>
      e.isCardInvoice &&
      e.cardId === cardId &&
      (e.invoicePaymentDueDate
        ? sameMonth(e.invoicePaymentDueDate, dueMonth, dueYear)
        : sameMonth(e.dueDate, billingMonth, billingYear) ||
          sameMonth(e.dueDate, dueMonth, dueYear))
  );
}

/**
 * Constrói um lançamento do tipo debt representando uma fatura de cartão.
 * A data do lançamento é o vencimento: é quando o valor sai do caixa, então a
 * fatura aparece no mês do pagamento (o fechamento do ciclo fica no nome e não
 * mais na data). Se existingId for fornecido, reutiliza o mesmo id (atualização).
 */
export function buildInvoiceEntry(
  card: CreditCard,
  billingMonth: number,
  billingYear: number,
  total: number,
  existingId?: string
): Entry {
  const monthName = new Date(billingYear, billingMonth).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });
  const now = Date.now();
  const paymentDue = getInvoiceDueDate(billingMonth, billingYear, card.dueDay);
  return {
    id: existingId ?? randomUUID(),
    name: `Fatura ${card.name} — ${monthName}`,
    amount: total,
    dueDate: paymentDue,
    invoicePaymentDueDate: paymentDue,
    isPaid: false,
    type: 'debt',
    createdAt: now,
    updatedAt: now,
    category: 'Cartão de crédito',
    tag: card.name,
    cardId: card.id,
    isCardInvoice: true,
  };
}

/**
 * Ao regravar uma fatura do mesmo ciclo (o total mudou), preserva o que já foi
 * registrado: status de pagamento, data do pagamento e data de criação — usada
 * na ordenação e na paginação do Appwrite. Sem fatura anterior, devolve a nova.
 */
export function preserveInvoiceState(next: Entry, existing?: Entry): Entry {
  if (!existing) return next;
  return {
    ...next,
    createdAt: existing.createdAt,
    isPaid: existing.isPaid,
    paidDate: existing.paidDate,
  };
}

/** Fatura já registrada de um ciclo do cartão (sem depender de fechamento/vencimento). */
export function findInvoiceEntryForCardCycle(
  entries: Entry[],
  cardId: string,
  billingMonth: number,
  billingYear: number
): Entry | undefined {
  return findInvoiceEntryForCycle(entries, cardId, billingMonth, billingYear, 0, 0);
}

/** Faturas registradas de um cartão, de todos os ciclos (usado ao excluir o cartão). */
export function findInvoiceEntriesForCard(entries: Entry[], cardId: string): Entry[] {
  return entries.filter((e) => e.isCardInvoice && e.cardId === cardId);
}

/**
 * Filtra as compras iniciadas até o mês informado.
 *
 * As parcelas de uma mesma compra compartilham `parentInstallmentId`, então o
 * grupo começa no ciclo da primeira parcela (o mês da compra): as parcelas
 * futuras entram no mês da compra, e uma compra que só começa depois do recorte
 * fica de fora dos meses anteriores.
 */
function expensesStartedBy(expenses: CardExpense[], month: number, year: number): CardExpense[] {
  const groupStart = new Map<string, number>();
  const groupKey = (expense: CardExpense) => expense.parentInstallmentId ?? expense.id;
  for (const expense of expenses) {
    const cycle = expense.billingYear * 12 + expense.billingMonth;
    const key = groupKey(expense);
    const start = groupStart.get(key);
    if (start === undefined || cycle < start) groupStart.set(key, cycle);
  }
  const cutoff = year * 12 + month;
  return expenses.filter((expense) => (groupStart.get(groupKey(expense)) ?? cutoff) <= cutoff);
}

/**
 * Limite do cartão usado/ disponível.
 *
 * Um ciclo cuja fatura já foi paga liberou o limite: aqueles gastos não podem
 * continuar ocupando espaço. A conta antiga era `limite - todos os gastos +
 * faturas pagas`, o que passava do limite quando um gasto de ciclo pago era
 * excluído (o total de gastos caía mas a fatura paga continuava sendo somada).
 *
 * Usa centavos para não acumular erro de ponto flutuante.
 *
 * `asOf` restringe a conta às compras já iniciadas até aquele mês (usado no
 * gráfico mensal): uma compra parcelada compromete o limite já no mês da
 * compra, incluindo as parcelas futuras, mas não aparece em meses anteriores
 * ao da compra. Sem `asOf`, considera todas as compras do cartão.
 */
export function getCardLimitUsage(
  card: CreditCard,
  expenses: CardExpense[],
  entries: Entry[],
  asOf?: { month: number; year: number }
): { used: number; available: number } {
  const cardExpenses = expenses.filter((expense) => expense.cardId === card.id);
  const scoped = asOf ? expensesStartedBy(cardExpenses, asOf.month, asOf.year) : cardExpenses;
  // Soma por ciclo (mês/ano da fatura) em centavos.
  const byCycle = new Map<string, { month: number; year: number; cents: number }>();
  for (const expense of scoped) {
    const key = `${expense.billingYear}-${expense.billingMonth}`;
    const found = byCycle.get(key);
    if (found) found.cents += Math.round(expense.amount * 100);
    else
      byCycle.set(key, {
        month: expense.billingMonth,
        year: expense.billingYear,
        cents: Math.round(expense.amount * 100),
      });
  }

  let usedCents = 0;
  for (const cycle of byCycle.values()) {
    const invoice = findInvoiceEntryForCardCycle(entries, card.id, cycle.month, cycle.year);
    if (!invoice?.isPaid) {
      usedCents += cycle.cents;
      continue;
    }
    // Fatura paga libera o limite do que ela cobriu. Se um gasto entrou no ciclo
    // depois do pagamento (ou foi editado para cima), a diferença continua
    // ocupando limite — antes o ciclo pago liberava tudo e o limite inflava.
    usedCents += Math.max(0, cycle.cents - Math.round(invoice.amount * 100));
  }

  const limitCents = Math.max(0, Math.round(card.limitAmount * 100));
  return {
    used: usedCents / 100,
    available: Math.max(0, limitCents - usedCents) / 100,
  };
}

export type InvoiceSyncAction =
  | { type: 'update'; entry: Entry; amount: number }
  | { type: 'delete'; entry: Entry };

type CycleTotal = { cardId: string; month: number; year: number; cents: number };

/** Soma os gastos por cartão/ciclo em centavos (evita erro de ponto flutuante). */
function totalsByCycle(expenses: CardExpense[]): Map<string, CycleTotal> {
  const totals = new Map<string, CycleTotal>();
  for (const expense of expenses) {
    const key = `${expense.cardId}|${expense.billingYear}-${expense.billingMonth}`;
    const amountCents = Math.round(expense.amount * 100);
    const found = totals.get(key);
    if (found) found.cents += amountCents;
    else
      totals.set(key, {
        cardId: expense.cardId,
        month: expense.billingMonth,
        year: expense.billingYear,
        cents: amountCents,
      });
  }
  return totals;
}

/**
 * O que fazer com as faturas JÁ registradas depois de um gasto ser criado,
 * editado ou excluído:
 *  - ciclo com gastos: a fatura acompanha a soma (o lançamento guarda o
 *    pagamento e a data de criação — só o valor muda);
 *  - ciclo que zerou: a fatura em aberto sai do fluxo; a paga fica como
 *    histórico, porque o dinheiro já saiu do caixa.
 *
 * `previousExpenses` é a lista de antes da mudança: comparar antes/depois evita
 * apagar faturas quando os gastos ainda não carregaram (as duas listas vazias).
 */
export function planInvoiceSync(
  invoices: Entry[],
  expenses: CardExpense[],
  previousExpenses: CardExpense[]
): InvoiceSyncAction[] {
  const actions: InvoiceSyncAction[] = [];
  const cycles = totalsByCycle(expenses);

  for (const cycle of cycles.values()) {
    if (cycle.cents === 0) continue;
    const invoice = findInvoiceEntryForCardCycle(invoices, cycle.cardId, cycle.month, cycle.year);
    if (!invoice) continue;
    if (cycle.cents === Math.round(invoice.amount * 100)) continue;
    // Fatura paga é mês fechado: reescrever o valor ao editar/excluir um gasto
    // antigo mudava o saldo de um mês que o usuário já considerava pago. O
    // mesmo critério já valia para excluir. A atualização continua disponível
    // como ação explícita em Cartões (o botão da fatura preserva o pagamento).
    if (invoice.isPaid) continue;
    actions.push({ type: 'update', entry: invoice, amount: cycle.cents / 100 });
  }

  for (const [key, previous] of totalsByCycle(previousExpenses)) {
    if (previous.cents === 0) continue;
    if ((cycles.get(key)?.cents ?? 0) !== 0) continue;
    const invoice = findInvoiceEntryForCardCycle(
      invoices,
      previous.cardId,
      previous.month,
      previous.year
    );
    if (!invoice || invoice.isPaid) continue;
    if (actions.some((action) => action.entry.id === invoice.id)) continue;
    actions.push({ type: 'delete', entry: invoice });
  }

  return actions;
}

export type CardExpenseInstallmentInput = {
  cardId: string;
  name: string;
  totalAmount: number;
  date: string;
  closingDay: number;
  count: number;
  category?: string;
  tag?: string;
  parentId?: string;
};

/**
 * Gera as parcelas de um gasto de cartão.
 *
 * Usa aritmética de datas LOCAL (parseDateLocal + copyDueDateForMonth), evitando
 * dois problemas do `new Date(date)` + `toISOString()`:
 *  - deslocamento de fuso horário (no Brasil, UTC-3, a data podia "voltar" um dia);
 *  - "vazamento" do dia 31 em meses curtos (31/01 + 1 mês virava 03/03).
 * Cada parcela cai na fatura (billingMonth/billingYear) do mês correto.
 */
export function buildInstallmentCardExpenses(
  input: CardExpenseInstallmentInput
): Array<Omit<CardExpense, 'id' | 'createdAt'>> {
  const { cardId, name, totalAmount, date, closingDay, count, category, tag, parentId } = input;
  const safeCount = Math.max(1, Math.floor(count));
  // Centavos exatos: a soma das parcelas é igual ao valor total da compra.
  const amounts = splitInstallments(totalAmount, safeCount);
  const base = parseDateLocal(date);

  const rows: Array<Omit<CardExpense, 'id' | 'createdAt'>> = [];
  for (let i = 0; i < safeCount; i++) {
    const targetMonth = base.getMonth() + i;
    const targetYear = base.getFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = ((targetMonth % 12) + 12) % 12;
    const dueDate = copyDueDateForMonth(date, normalizedMonth, targetYear);
    const billing = getBillingPeriod(dueDate, closingDay);
    rows.push({
      cardId,
      name,
      amount: amounts[i],
      date: dueDate,
      billingMonth: billing.month,
      billingYear: billing.year,
      category,
      tag,
      installmentsCount: safeCount > 1 ? safeCount : undefined,
      installmentNumber: safeCount > 1 ? i + 1 : undefined,
      parentInstallmentId: parentId,
    });
  }
  return rows;
}
