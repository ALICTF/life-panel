import type { Category, Transaction } from '../db/types'
import { toMin } from './date'
import { COFFEE_RE } from './insights'
import { INSTALLMENT_RE } from './money'

const norm = (s?: string) => (s || '').replace(/[\s‌]+/g, ' ').trim()

/** پیشنهاد دسته از روی خریدهای قبلی: همان توضیح، یا مبلغ و ساعت شبیه */
export function suggestCategory(t: { amount: number; time: string; note?: string; kind: 'expense' | 'income' }, history: Transaction[], cats: Category[]): number | undefined {
  const byName = (n: string) => cats.find((c) => c.kind === t.kind && c.name === n)?.id
  const note = norm(t.note)
  if (t.kind === 'expense' && INSTALLMENT_RE.test(note)) return byName('اقساط')
  if (t.kind === 'expense' && COFFEE_RE.test(note)) return byName('خوراک')
  const past = history.filter((h) => h.type === t.kind && h.categoryId !== undefined)
  if (note) {
    const same = past.filter((h) => norm(h.note) === note)
    if (same.length) return mode(same.map((h) => h.categoryId!))
  }
  // مبلغ ±۱۵٪ و ساعت ±۲ ساعت
  const m = toMin(t.time)
  const near = past.filter((h) => Math.abs(h.amount - t.amount) <= t.amount * 0.15 && Math.abs(toMin(h.time || '12:00') - m) <= 120)
  if (near.length >= 2) {
    const top = mode(near.map((h) => h.categoryId!))
    const share = near.filter((h) => h.categoryId === top).length / near.length
    if (share >= 0.6) return top
  }
  return undefined
}

function mode(ids: number[]) {
  const c = new Map<number, number>()
  for (const i of ids) c.set(i, (c.get(i) || 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]
}
