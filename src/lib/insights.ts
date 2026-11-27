import { db } from '../db/db'
import { addDaysKey, rangeKeys, todayKey } from './date'
import { fa, num, shortMoney } from './format'

export interface Insight {
  icon: string
  text: string
  tone: 'good' | 'bad' | 'info'
  weight: number // اهمیت برای مرتب‌سازی
}

export const COFFEE_RE = /قهوه|لته|کافه|اسپرسو|کاپوچینو|موکا|آمریکانو|نسکافه/

const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : undefined)
const pctChange = (a: number, b: number) => (b ? (a - b) / b : 0)

/** مقایسهٔ ۷ روز اخیر با ۷ روز قبل از آن و چند رابطهٔ ساده */
export async function weeklyInsights(): Promise<Insight[]> {
  const today = todayKey()
  const cur = { from: addDaysKey(today, -6), to: today }
  const prev = { from: addDaysKey(today, -13), to: addDaysKey(today, -7) }
  const [health, workouts, txs, habits, logs, tasks, plans] = await Promise.all([
    db.health.where('date').between(prev.from, cur.to, true, true).toArray(),
    db.workouts.where('date').between(prev.from, cur.to, true, true).toArray(),
    db.transactions.where('date').between(prev.from, cur.to, true, true).toArray(),
    db.habits.toArray(),
    db.habitLogs.where('date').between(prev.from, cur.to, true, true).toArray(),
    db.tasks.where('date').between(prev.from, cur.to, true, true).toArray(),
    db.dayPlans.where('date').between(prev.from, cur.to, true, true).toArray(),
  ])
  const inR = (d: string, r: typeof cur) => d >= r.from && d <= r.to
  const out: Insight[] = []

  // ورزش و PAI
  const pai = (r: typeof cur) => health.filter((h) => inR(h.date, r)).reduce((s, h) => s + (h.pai || 0), 0)
  const wmin = (r: typeof cur) => workouts.filter((w) => inR(w.date, r)).reduce((s, w) => s + w.minutes, 0)
  const pc = pai(cur)
  const pp = pai(prev)
  if (pc || pp) {
    if (pc >= 100) out.push({ icon: '🏃', text: `مجموع PAI این هفته ${fa(pc)} است؛ بالای هدف ۱۰۰.`, tone: 'good', weight: 3 })
    else out.push({ icon: '🏃', text: `PAI این هفته ${fa(pc)} است؛ ${fa(100 - pc)} تا هدف ۱۰۰ مانده.`, tone: pc < pp ? 'bad' : 'info', weight: 2 })
  }
  const wc = wmin(cur)
  const wp = wmin(prev)
  if (wc && wp && Math.abs(wc - wp) >= 30) out.push({ icon: '⏱️', text: `${fa(wc)} دقیقه ورزش؛ ${wc > wp ? 'بیشتر' : 'کمتر'} از هفتهٔ قبل (${fa(wp)}).`, tone: wc > wp ? 'good' : 'bad', weight: 2 })

  // حال در روزهای ورزش در برابر روزهای بدون ورزش
  const wdays = new Set(workouts.map((w) => w.date))
  const moodW = avg(health.filter((h) => h.mood && wdays.has(h.date)).map((h) => h.mood!))
  const moodN = avg(health.filter((h) => h.mood && !wdays.has(h.date)).map((h) => h.mood!))
  if (moodW !== undefined && moodN !== undefined && moodW - moodN >= 0.5)
    out.push({ icon: '😊', text: `در روزهایی که ورزش کردی، حالت به‌طور میانگین ${fa((moodW - moodN).toFixed(1))} نمره بهتر بود.`, tone: 'good', weight: 4 })

  // حال و خواب
  const m1 = avg(health.filter((h) => inR(h.date, cur) && h.mood).map((h) => h.mood!))
  const m0 = avg(health.filter((h) => inR(h.date, prev) && h.mood).map((h) => h.mood!))
  if (m1 !== undefined && m0 !== undefined && Math.abs(m1 - m0) >= 0.4)
    out.push({ icon: m1 > m0 ? '🌤️' : '🌧️', text: `میانگین حال از ${fa(m0.toFixed(1))} به ${fa(m1.toFixed(1))} ${m1 > m0 ? 'رسید' : 'افت کرد'}.`, tone: m1 > m0 ? 'good' : 'bad', weight: 3 })
  const sleepLow = health.filter((h) => h.sleep && h.sleep <= 6 && h.mood).map((h) => h.mood!)
  const sleepOk = health.filter((h) => h.sleep && h.sleep >= 7 && h.mood).map((h) => h.mood!)
  if (sleepLow.length >= 2 && sleepOk.length >= 2 && avg(sleepOk)! - avg(sleepLow)! >= 0.5)
    out.push({ icon: '😴', text: `روزهایی که شب قبلش ۷ ساعت یا بیشتر خوابیده بودی، حالت ${fa((avg(sleepOk)! - avg(sleepLow)!).toFixed(1))} نمره بهتر بود.`, tone: 'info', weight: 3 })

  // وزن
  const w = health.filter((h) => h.weight).sort((a, b) => a.date.localeCompare(b.date))
  const wNow = w.filter((h) => inR(h.date, cur))
  if (wNow.length >= 2) {
    const d = wNow[wNow.length - 1].weight! - wNow[0].weight!
    if (Math.abs(d) >= 0.3) out.push({ icon: '⚖️', text: `وزن این هفته ${fa(Math.abs(d).toFixed(1))} کیلو ${d < 0 ? 'کم' : 'زیاد'} شد.`, tone: d < 0 ? 'good' : 'bad', weight: 2 })
  }

  // پول
  const exp = (r: typeof cur, f: (t: (typeof txs)[number]) => boolean = () => true) => txs.filter((t) => t.type === 'expense' && inR(t.date, r) && f(t)).reduce((s, t) => s + t.amount, 0)
  const ic = exp(cur, (t) => t.feel === 'impulse')
  const ip = exp(prev, (t) => t.feel === 'impulse')
  if (ip && Math.abs(pctChange(ic, ip)) >= 0.3) out.push({ icon: '🛍️', text: `خرج هیجانی ${shortMoney(ic)} تومان بود؛ ${num(Math.abs(pctChange(ic, ip)) * 100)}٪ ${ic < ip ? 'کمتر' : 'بیشتر'} از هفتهٔ قبل.`, tone: ic < ip ? 'good' : 'bad', weight: 3 })
  const coffee = exp(cur, (t) => COFFEE_RE.test(t.note || ''))
  const all = exp(cur)
  if (coffee && all && coffee / all >= 0.15) out.push({ icon: '☕', text: `${num((coffee / all) * 100)}٪ خرج این هفته قهوه و کافه بود (${shortMoney(coffee)} تومان).`, tone: 'bad', weight: 2 })

  // لغزش‌ها
  const bad = new Set(habits.filter((h) => h.type === 'bad').map((h) => h.id))
  const sc = logs.filter((l) => bad.has(l.habitId) && inR(l.date, cur)).length
  const sp = logs.filter((l) => bad.has(l.habitId) && inR(l.date, prev)).length
  if (sc !== sp && (sc || sp)) out.push({ icon: sc < sp ? '🛡️' : '⚠️', text: `لغزش عادت‌های بد: ${fa(sc)} بار این هفته در برابر ${fa(sp)} بار هفتهٔ قبل.`, tone: sc < sp ? 'good' : 'bad', weight: 2 })

  // برنامه‌ریزی و انجام کارها
  const planned = new Set(plans.filter((p) => p.plannedAt).map((p) => p.date))
  for (const t of tasks) if (t.star) planned.add(t.date)
  const rate = (days: string[]) => {
    const ts = tasks.filter((t) => days.includes(t.date) && t.status !== 'dropped' && !t.recurId)
    return ts.length >= 2 ? ts.filter((t) => t.status === 'done').length / ts.length : undefined
  }
  const past = rangeKeys(prev.from, addDaysKey(today, -1))
  const rp = rate(past.filter((d) => planned.has(d)))
  const ru = rate(past.filter((d) => !planned.has(d)))
  if (rp !== undefined && ru !== undefined && rp - ru >= 0.2)
    out.push({ icon: '⭐', text: `روزهایی که بایدها را از قبل مشخص کردی، ${num(rp * 100)}٪ کارها انجام شد؛ روزهای دیگر ${num(ru * 100)}٪.`, tone: 'good', weight: 4 })

  return out.sort((a, b) => b.weight - a.weight).slice(0, 4)
}
