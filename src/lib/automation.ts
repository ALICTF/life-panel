import { db, getSetting, logEvent, seedIfEmpty, setSetting } from '../db/db'
import { autoArchiveHabits } from './habits'
import { carryBudgets, ensureInstallmentCategory, runRecurringTx } from './money'
import { ensureRecurringTasks } from './tasks'
import { addDaysKey, todayKey } from './date'

let running: Promise<void> | null = null

/** کارهای خودکار هنگام باز شدن برنامه و هر بار برگشت به آن (هم‌زمان فقط یک اجرا) */
export function runAutomation() {
  if (!running) running = doRun().finally(() => (running = null))
  return running
}

/**
 * هر پیامک بانک فقط یک تراکنش دارد (برچسب sms:…). اگر یک پیامک دو بار ثبت شده باشد
 * (مثلاً با دو بار زدن دکمهٔ ثبت)، نسخهٔ اول می‌ماند و بقیه پاک می‌شوند.
 */
export async function removeDuplicateSms() {
  const seen = new Set<string>()
  const extra: number[] = []
  const all = await db.transactions.orderBy(':id').toArray()
  for (const t of all) {
    const key = t.tags?.find((g) => g.startsWith('sms:'))
    if (!key) continue
    if (seen.has(key)) extra.push(t.id!)
    else seen.add(key)
  }
  if (extra.length) await db.transactions.bulkDelete(extra)
  return extra.length
}

async function doRun() {
  await seedIfEmpty()
  await ensureInstallmentCategory()
  const today = todayKey()
  const last = await getSetting<string>('lastRun', '')
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist()
  } catch {
    /* اختیاری */
  }
  await removeDuplicateSms()
  await autoArchiveHabits()
  await runRecurringTx()
  await carryBudgets()
  await ensureRecurringTasks(today, addDaysKey(today, 14))
  if (last !== today) {
    await logEvent('app_open_day')
    // نمونه‌های تکراری روزهای گذشته که انجام نشده‌اند «رد شده» حساب می‌شوند تا تا ابد باز نمانند
    const missed = await db.tasks.where('date').below(today).filter((t) => !!t.recurId && t.status === 'todo').primaryKeys()
    if (missed.length) await db.tasks.bulkUpdate(missed.map((id) => ({ key: id, changes: { status: 'dropped' as const } })))
    // پاک‌سازی یادداشت‌هایی که بیش از ۳۰ روز در سطل بوده‌اند
    const limit = Date.now() - 30 * 864e5
    const old = await db.notes.filter((n) => n.deleted > 0 && n.deleted < limit).primaryKeys()
    if (old.length) await db.notes.bulkDelete(old)
    await setSetting('lastRun', today)
  }
}
