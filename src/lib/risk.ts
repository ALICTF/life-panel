import { db } from '../db/db'
import type { Habit } from '../db/types'
import { addDaysKey, todayKey } from './date'

/** ساعت‌هایی که لغزش در ۳۰ روز اخیر بیشتر بوده (حداقل دو بار در آن بازهٔ یک‌ساعته ± یک) */
export function riskHours(times: number[]) {
  const hist = Array(24).fill(0)
  for (const t of times) hist[new Date(t).getHours()]++
  const out: number[] = []
  for (let h = 0; h < 24; h++) {
    const around = hist[(h + 23) % 24] + hist[h] + hist[(h + 1) % 24]
    if (hist[h] >= 1 && around >= 2 && !out.some((x) => Math.abs(x - h) <= 1)) out.push(h)
  }
  return out
}

/** عادت‌های بدی که الان در ساعت پرخطرشان هستیم و امروز هنوز لغزشی ندارند */
export async function riskHabits(now = new Date()) {
  const today = todayKey()
  const from = addDaysKey(today, -30)
  const habits = (await db.habits.where('status').equals('active').toArray()).filter((h) => h.type === 'bad')
  const out: { habit: Habit; hours: number[]; wins: number }[] = []
  for (const h of habits) {
    const logs = await db.habitLogs.where('habitId').equals(h.id!).filter((l) => l.date >= from).toArray()
    if (logs.some((l) => l.date === today)) continue
    const hours = riskHours(logs.map((l) => l.at))
    const hr = now.getHours()
    // از یک ساعت قبل تا یک ساعت بعد از ساعت پرخطر
    if (!hours.some((x) => Math.abs(x - hr) <= 1 || Math.abs(x - hr) === 23)) continue
    const wins = await db.events.where('at').above(Date.now() - 30 * 864e5).filter((e) => e.kind === 'urge_resisted' && e.ref === h.id).count()
    out.push({ habit: h, hours, wins })
  }
  return out
}
