/** The month-by-month business core. Pure functions over Ops, shared by the real
 * simulation (true facts, seeded noise) and the forecast (sampled facts). */

import type { FactId } from './products';

export type Facts = Record<FactId, number>;

/** Log-space spread of monthly sales noise. */
export const SALES_NOISE = 0.3;
export const OVERHEAD_PRE_LAUNCH = 3000;
export const OVERHEAD_SELLING = 4500;
export const RETAIL_SHARE = 0.5;
export const RETAIL_PAYMENT_DELAY = 2;
export const ORDER_LEAD_TIME = 2;
/** The marketplace's cut of the price of each sale made through it (VAT included). */
export const MARKETPLACE_FEE = 0.15;
export const ORDER_SIZES = [500, 1000, 2500, 5000, 10000] as const;

export interface Order {
  qty: number;
  unitCost: number;
  arrivesMonth: number;
  balanceDue: number;
  /** The maker it was ordered from (a method id), which decides whether customs can hold it.
   * An order without one is treated as made at home, with no customs exposure. */
  method?: string;
}

export interface Receivable {
  amount: number;
  dueMonth: number;
}

export interface Loan {
  name: string;
  balance: number;
  annualRate: number;
  monthlyPayment: number;
  monthsLeft: number;
  personalGuarantee: boolean;
}

/** `Modifier.monthsLeft` for an effect that lasts to the end of the run. */
export const REST_OF_RUN = Infinity;

export interface Modifier {
  label: string;
  organicMult: number;
  appealMult: number;
  /** Months it still applies, or `REST_OF_RUN`. */
  monthsLeft: number;
}

/** The operational state the core simulates. */
export interface Ops {
  month: number;
  cash: number;
  price: number;
  adBudget: number;
  stock: number;
  stockValue: number;
  orders: Order[];
  receivables: Receivable[];
  loans: Loan[];
  reputation: number;
  wordOfMouth: number;
  cumulativeSold: number;
  modifiers: Modifier[];
  retailActive: boolean;
  defectFixed: boolean;
  owedUnits: number;
  shippingPerUnit: number;
  storagePerUnit: number;
  /** Founder's outside income paid into the company each month (day job). Not profit. */
  salary: number;
  /** VAT rate on sales once registered (prices include it), 0 before. */
  vatRate: number;
  /** VAT collected this quarter and not yet billed: in the bank, but the tax office's. */
  vatCollected: number;
  /** Monthly wages and employer costs of staff: a running cost like overhead. */
  payroll: number;
  /** Share of online sales made through the marketplace, which takes `MARKETPLACE_FEE` of
   * the price of each one kept: 0 when not selling there. */
  marketplaceShare: number;
}

export interface CoreResult {
  arrivedUnits: number;
  balancePaid: number;
  unitsWeb: number;
  unitsRetail: number;
  unitsBackers: number;
  demandWeb: number;
  demandRetail: number;
  adBuyers: number;
  revenueWeb: number;
  revenueRetail: number;
  retailCollected: number;
  refunds: number;
  returnedUnits: number;
  cogs: number;
  shipping: number;
  /** The marketplace's fees on this month's sales through it, net of returns. */
  marketplaceFees: number;
  ads: number;
  overhead: number;
  /** Staff wages and employer costs. */
  wages: number;
  storage: number;
  loanPayments: number;
  /** Interest part of this month's loan payments: a cost for profit tax. */
  loanInterest: number;
  salary: number;
  /** VAT included in this month's sales: owed to the tax office, not profit. */
  vat: number;
  operatingProfit: number;
  cashFlow: number;
}

/** Demand multiplier from price: 1 when price equals willingness to pay, toward 2 when cheap. */
export function priceMultiplier(price: number, wtp: number): number {
  return 2 / (1 + Math.exp((price - wtp) / (0.12 * wtp)));
}

export function reputationMultiplier(reputation: number): number {
  return (reputation / 4) ** 2;
}

/** Factory unit cost falls with order size. */
export function unitCostFor(qty: number, baseCost: number): number {
  return baseCost * (1000 / qty) ** 0.15;
}

export interface DemandBreakdown {
  web: number;
  retail: number;
  adBuyers: number;
  organic: number;
  wordOfMouth: number;
}

/** Expected demand before noise. */
export function expectedDemand(ops: Ops, facts: Facts, adBudget = ops.adBudget): DemandBreakdown {
  const organicMult = ops.modifiers.reduce((m, mod) => m * mod.organicMult, 1);
  const appealMult = ops.modifiers.reduce((m, mod) => m * mod.appealMult, 1);
  const pm = priceMultiplier(ops.price, facts.wtp) * appealMult;
  const rep = reputationMultiplier(ops.reputation);
  const saturation = Math.max(0, 1 - ops.cumulativeSold / facts.market);
  const organic = facts.market * 0.0015 * pm * rep * organicMult * saturation;
  const adBuyers = (adBudget / facts.cac) * pm * saturation;
  const wordOfMouth = 0.25 * ops.wordOfMouth * saturation;
  const retail = ops.retailActive ? 220 * pm * rep * saturation : 0;
  return { web: organic + adBuyers + wordOfMouth, retail, adBuyers, organic, wordOfMouth };
}

/** Units that can go out this month: stock on hand plus orders arriving this month, after
 * crowdfunding backers are shipped. The same order `simulateMonth` works in. */
export function sellableStock(ops: Ops): number {
  const arriving = ops.orders
    .filter((o) => o.arrivesMonth <= ops.month)
    .reduce((n, o) => n + o.qty, 0);
  return Math.max(0, ops.stock + arriving - ops.owedUnits);
}

export interface ExpectedSales {
  /** What people would buy, as if stock were unlimited. */
  demand: DemandBreakdown;
  /** Units that can go out this month (`sellableStock`). */
  stock: number;
  /** Expected online sales: demand, capped by stock. */
  web: number;
  /** Expected shop sales: demand, capped by the stock left after online sales. */
  retail: number;
}

/**
 * Expected sales this month before noise, as `simulateMonth` makes them: online first, then shops,
 * each capped by the stock that can go out. With nothing to sell the player's ads are paused, so
 * they buy nobody. `expectedDemand` alone is demand, not sales, and overstates sales whenever
 * stock runs short.
 */
export function expectedSales(ops: Ops, facts: Facts): ExpectedSales {
  const stock = sellableStock(ops);
  const demand = expectedDemand(ops, facts, stock > 0 ? ops.adBudget : 0);
  const web = Math.min(stock, demand.web);
  const retail = Math.min(stock - web, demand.retail);
  return { demand, stock, web, retail };
}

/** Multiplicative lognormal noise with mean 1. */
export function noiseFactor(z: number): number {
  return Math.exp(SALES_NOISE * z - (SALES_NOISE * SALES_NOISE) / 2);
}

/**
 * Simulate one month in place. zWeb and zRetail are the month's luck draws. The player's own ad
 * budget is paused, and costs nothing, while there is no stock to sell; `committedAds` is ad
 * spend charged even then (Marta's minimum ad budget), which with no stock buys nobody.
 */
export function simulateMonth(
  ops: Ops,
  facts: Facts,
  zWeb: number,
  zRetail: number,
  committedAds = 0,
): CoreResult {
  const startCash = ops.cash;

  // Factory deliveries: stock arrives, balance is paid.
  let arrivedUnits = 0;
  let balancePaid = 0;
  ops.orders = ops.orders.filter((order) => {
    if (order.arrivesMonth > ops.month) return true;
    ops.stock += order.qty;
    ops.stockValue += order.qty * order.unitCost;
    arrivedUnits += order.qty;
    balancePaid += order.balanceDue;
    return false;
  });
  ops.cash -= balancePaid;

  const selling = ops.stock > 0;
  const ads = selling ? Math.max(ops.adBudget, committedAds) : committedAds;
  const expected = expectedDemand(ops, facts, selling ? ads : 0);
  const demandWeb = expected.web * noiseFactor(zWeb);
  const demandRetail = expected.retail * noiseFactor(zRetail);

  // Crowdfunding backers are shipped first, for no new revenue.
  const unitsBackers = Math.min(ops.stock, ops.owedUnits);
  ops.owedUnits -= unitsBackers;
  let available = ops.stock - unitsBackers;
  const unitsWeb = Math.min(available, Math.round(demandWeb));
  available -= unitsWeb;
  const unitsRetail = Math.min(available, Math.round(demandRetail));
  const unitsOut = unitsBackers + unitsWeb + unitsRetail;

  const avgCost = ops.stock > 0 ? ops.stockValue / ops.stock : 0;
  const cogs = unitsOut * avgCost;
  ops.stock -= unitsOut;
  ops.stockValue = Math.max(0, ops.stockValue - cogs);

  const revenueWeb = unitsWeb * ops.price;
  const defectRate = facts.defect * (ops.defectFixed ? 0.2 : 1);
  const returnedUnits = Math.round(unitsWeb * defectRate);
  const refunds = returnedUnits * ops.price;
  const revenueRetail = unitsRetail * ops.price * RETAIL_SHARE;
  if (revenueRetail > 0) {
    ops.receivables.push({ amount: revenueRetail, dueMonth: ops.month + RETAIL_PAYMENT_DELAY });
  }
  let retailCollected = 0;
  ops.receivables = ops.receivables.filter((r) => {
    if (r.dueMonth > ops.month) return true;
    retailCollected += r.amount;
    return false;
  });

  const shipping = (unitsWeb + unitsBackers) * ops.shippingPerUnit;
  const marketplaceFees = (revenueWeb - refunds) * ops.marketplaceShare * MARKETPLACE_FEE;
  const overhead = selling || ops.cumulativeSold > 0 ? OVERHEAD_SELLING : OVERHEAD_PRE_LAUNCH;
  const wages = ops.payroll;
  const storage = ops.stock * ops.storagePerUnit;
  let loanPayments = 0;
  let loanInterest = 0;
  for (const loan of ops.loans) {
    if (loan.monthsLeft <= 0) continue;
    loanPayments += loan.monthlyPayment;
    loan.monthsLeft -= 1;
    const interest = (loan.balance * loan.annualRate) / 12;
    loanInterest += interest;
    loan.balance = Math.max(0, loan.balance - (loan.monthlyPayment - interest));
  }
  ops.loans = ops.loans.filter((loan) => loan.monthsLeft > 0);

  ops.cash +=
    revenueWeb -
    refunds +
    retailCollected -
    ads -
    shipping -
    marketplaceFees -
    overhead -
    wages -
    storage -
    loanPayments +
    ops.salary;

  ops.wordOfMouth = unitsWeb + unitsRetail;
  ops.cumulativeSold += unitsWeb + unitsRetail + unitsBackers;
  ops.modifiers = ops.modifiers
    .map((mod) => ({ ...mod, monthsLeft: mod.monthsLeft - 1 }))
    .filter((mod) => mod.monthsLeft > 0);
  ops.month += 1;

  const vat = ((revenueWeb - refunds + revenueRetail) * ops.vatRate) / (1 + ops.vatRate);
  ops.vatCollected += vat;

  const operatingProfit =
    revenueWeb +
    revenueRetail -
    refunds -
    vat -
    cogs -
    shipping -
    marketplaceFees -
    ads -
    overhead -
    wages -
    storage;

  return {
    arrivedUnits,
    balancePaid,
    unitsWeb,
    unitsRetail,
    unitsBackers,
    demandWeb,
    demandRetail,
    adBuyers: expected.adBuyers * noiseFactor(zWeb),
    revenueWeb,
    revenueRetail,
    retailCollected,
    refunds,
    returnedUnits,
    cogs,
    shipping,
    marketplaceFees,
    ads,
    overhead,
    wages,
    storage,
    loanPayments,
    loanInterest,
    salary: ops.salary,
    vat,
    operatingProfit,
    cashFlow: ops.cash - startCash,
  };
}

/** Monthly payment of an amortising loan. */
export function loanPayment(principal: number, annualRate: number, months: number): number {
  const r = annualRate / 12;
  return (principal * r) / (1 - (1 + r) ** -months);
}
