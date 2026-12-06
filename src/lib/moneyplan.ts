import { db, getSetting } from '../db/db'
import type { Debt, Transaction } from '../db/types'
import { diffDays, jMonthKey, jMonthRange, shiftMonth, todayKey, weekStart, addDaysKey, jMonthLabel } from './date'
import { COFFEE_RE } from './insights'
import { debtRemaining } from './money'

export interface MoneyPlan {
  income: number // درآمد ماهانه
  repay: number // بازپرداخت ماهانهٔ بدهی
  fixed: number // هزینه‌های ثابت (اجاره، قبوض، اینترنت…)
  coffeeWeek?: number // سقف هفتگی قهوه و کافه
}

export const getPlan = () => getSetting<MoneyPlan | null>('moneyPlan', null)

const isCoffee = (t: Transaction) => t.type === 'expense' && COFFEE_RE.test(t.note || '')

export interface Allowance {
  spendable: number
  spentMonth: number
  spentToday: number
  allowanceToday: number
  leftToday: number
  daysLeft: number
  coffeeWeek: number
  coffeeCap?: number
}

/** «امروز چقدر می‌توانم خرج کنم»: باقیماندهٔ قابل خرج ماه تقسیم بر روزهای مانده */
export function allowance(plan: MoneyPlan, monthTx: Transaction[], weekTx: Transaction[], today = todayKey(), skipCat?: number): Allowance {
  const { to } = jMonthRange(jMonthKey(today))
  const daysLeft = diffDays(to, today) + 1
  // اقساط جزو هزینه‌های ثابت است و از سهم روزانه کم نمی‌شود
  const exp = (l: Transaction[]) => l.filter((t) => t.type === 'expense' && (skipCat === undefined || t.categoryId !== skipCat)).reduce((s, t) => s + t.amount, 0)
  const spentToday = exp(monthTx.filter((t) => t.date === today))
  const spentMonth = exp(monthTx)
  const spendable = Math.max(0, plan.income - plan.repay - plan.fixed)
  const allowanceToday = Math.max(0, Math.floor((spendable - (spentMonth - spentToday)) / daysLeft))
  return {
    spendable,
    spentMonth,
    spentToday,
    allowanceToday,
    leftToday: allowanceToday - spentToday,
    daysLeft,
    coffeeWeek: weekTx.filter(isCoffee).reduce((s, t) => s + t.amount, 0),
    coffeeCap: plan.coffeeWeek,
  }
}

export async function loadAllowance() {
  const plan = await getPlan()
  if (!plan) return null
  const today = todayKey()
  const { from, to } = jMonthRange(jMonthKey(today))
  const ws = weekStart(today)
  const [monthTx, weekTx] = await Promise.all([
    db.transactions.where('date').between(from, to, true, true).toArray(),
    db.transactions.where('date').between(ws, addDaysKey(ws, 6), true, true).toArray(),
  ])
  const inst = await db.categories.filter((c) => c.kind === 'expense' && c.name === 'اقساط').first()
  return { plan, a: allowance(plan, monthTx, weekTx, today, inst?.id) }
}

/** پیشنهاد اولیه از روی داده‌ها: میانگین درآمد ۶۰ روز و جمع تراکنش‌های تکراری ماهانه */
export async function suggestPlan(): Promise<MoneyPlan> {
  const today = todayKey()
  const inc = await db.transactions.where('date').between(addDaysKey(today, -59), today, true, true).filter((t) => t.type === 'income').toArray()
  const income = Math.round(inc.reduce((s, t) => s + t.amount, 0) / 2 / 100000) * 100000
  const rec = await db.recurring.where('kind').equals('tx').toArray()
  const inst = await db.categories.filter((c) => c.kind === 'expense' && c.name === 'اقساط').first()
  const instMonth = inst ? (await db.transactions.where('date').between(addDaysKey(today, -29), today, true, true).filter((t) => t.type === 'expense' && t.categoryId === inst.id).toArray()).reduce((s, t) => s + t.amount, 0) : 0
  const fixed = instMonth + rec.reduce((s, r) => s + ((r.template as Transaction).type === 'expense' ? (r.template as Transaction).amount || 0 : 0), 0)
  return { income, repay: Math.round((income * 0.25) / 100000) * 100000, fixed, coffeeWeek: 500000 }
}

/** ترتیب بازپرداخت: کوچک‌ترین بدهی اول (گلوله‌برفی) با ماه تقریبی تسویه */
export function payoffOrder(debts: Debt[], repay: number) {
  const open = debts.filter((d) => d.dir === 'borrowed' && d.status === 'open' && debtRemaining(d) > 0).sort((a, b) => debtRemaining(a) - debtRemaining(b))
  let cum = 0
  const mk = jMonthKey(todayKey())
  return open.map((d) => {
    cum += debtRemaining(d)
    const months = repay > 0 ? Math.ceil(cum / repay) : undefined
    return { d, remaining: debtRemaining(d), months, label: months !== undefined ? jMonthLabel(shiftMonth(mk, months - 1)) : undefined }
  })
}
