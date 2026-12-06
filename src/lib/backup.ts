import { db, setSetting, TABLES } from '../db/db'
import { habitStats } from './habits'
import { jShort, todayKey, weekIndex, weekStart } from './date'

const APP = 'panel'
const VERSION = 1

export const canShareFiles = () => {
  try {
    return !!navigator.canShare?.({ files: [new File(['x'], 'x.json', { type: 'application/json' })] })
  } catch {
    return false
  }
}

/** فایل را به منوی اشتراک‌گذاری گوشی می‌دهد (مثلاً تلگرام)؛ اگر نشد دانلود می‌کند */
async function deliver(name: string, data: unknown, share = false) {
  const text = JSON.stringify(data, null, 1)
  if (share && canShareFiles()) {
    const file = new File([text], name, { type: 'application/json' })
    try {
      await navigator.share({ files: [file], title: name })
      return 'shared'
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled'
    }
  }
  const blob = new Blob([text], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'downloaded'
}

async function dumpAll() {
  const tables: Record<string, unknown[]> = {}
  for (const t of TABLES) tables[t] = await db.table(t).toArray()
  return tables
}

const toDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(b)
  })
const fromDataUrl = async (u: string) => (await fetch(u)).blob()

export async function exportBackup(share = false) {
  const tables = await dumpAll()
  // عکس‌های پیشرفت هم داخل پشتیبان (به‌صورت متن base64)
  tables.photos = await Promise.all((await db.photos.toArray()).map(async (p) => ({ ...p, blob: await toDataUrl(p.blob) })))
  const r = await deliver(`panel-backup-${jShort(todayKey()).replace(/\//g, '-')}.json`, { app: APP, version: VERSION, exportedAt: new Date().toISOString(), tables }, share)
  if (r !== 'cancelled') await setSetting('lastBackup', Date.now())
  return r
}

export interface BackupFile {
  app: string
  version: number
  exportedAt: string
  tables: Record<string, unknown[]>
}

export async function readBackup(file: File): Promise<BackupFile> {
  const data = JSON.parse(await file.text())
  if (data?.app !== APP || typeof data.tables !== 'object') throw new Error('این فایل پشتیبان این برنامه نیست.')
  return data
}

export async function restoreBackup(data: BackupFile) {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      await db.table(t).clear()
      const rows = data.tables[t]
      if (Array.isArray(rows) && rows.length) await db.table(t).bulkAdd(rows)
    }
  })
  const photos = data.tables.photos as { blob: string }[] | undefined
  if (Array.isArray(photos)) {
    await db.photos.clear()
    for (const p of photos) if (typeof p.blob === 'string') await db.photos.add({ ...(p as object), blob: await fromDataUrl(p.blob) } as never)
  }
}

export async function wipeAll() {
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) await db.table(t).clear()
  })
}

const SCHEMA = {
  توضیح: 'خروجی داشبورد شخصی برای تحلیل الگوهای رفتاری. تاریخ‌ها میلادی (yyyy-MM-dd)، مبالغ به تومان، زمان‌ها میلی‌ثانیهٔ یونیکس.',
  health: 'سلامت روزانه: weight وزن (کیلوگرم)، pai امتیاز PAI ساعت، mood حال ۱ تا ۵، energy انرژی ۱ تا ۵، sleep ساعت خواب، water لیوان آب، waist دور کمر (سانتی‌متر)',
  habits: 'عادت‌ها: type خوب (good) یا بد (bad)، days طول دوره، start شروع، result نتیجهٔ دورهٔ بایگانی‌شده',
  habitLogs: 'هر ردیف یعنی آن عادت آن روز انجام شده. برای عادت بد یعنی لغزش. at زمان دقیق تیک، trigger علت لغزش',
  tasks: 'تسک‌ها: date روز فعلی، originalDate روز برنامه‌ریزی اولیه، postponed تعداد عقب‌افتادن، start/end ساعت برنامه، doneAt زمان واقعی انجام، status: todo/done/dropped',
  dayPlans: 'پلنر روزانه: musts بایدها، mustNots نبایدها، plannedAt زمان پر کردن پلنر',
  goals: 'اهداف با سطح (vision/year/quarter/month/week)، SMART، WOOP، نیت اجرایی و تاریخچهٔ وضعیت',
  reviews: 'مرورهای هفتگی، ماهانه و سالانه با آمار و پاسخ‌ها',
  accounts: 'حساب‌ها و موجودی اولیه',
  transactions: 'تراکنش‌ها: type خرج/درآمد/انتقال/اصلاح/بدهی، feel: need ضروری یا impulse هیجانی، time ساعت ثبت',
  categories: 'دسته‌های خرج، درآمد و تسک',
  budgets: 'بودجهٔ ماهانهٔ هر دسته (ماه شمسی)',
  debts: 'طلب (lent) و بدهی (borrowed) با پرداخت‌ها',
  notes: 'یادداشت‌ها با برچسب',
  meals: 'وعده‌ها: type صبحانه/ناهار/شام/میان‌وعده (snack)، time ساعت، carbs کربوهیدرات داشت',
  meds: 'داروها با times ساعت برنامهٔ هر نوبت',
  medLogs: 'مصرف دارو: dose شمارهٔ نوبت، at زمان واقعی مصرف',
  workouts: 'ورزش: type نوع، minutes مدت، intensity شدت ۱ تا ۳',
  focus: 'جلسه‌های تمرکز: planned دقیقهٔ برنامه، actual دقیقهٔ واقعی، completed تا آخر رفت یا نه، taskId تسک مربوط',
  learn: 'یادگیری: kind زبان/مهارت/کتاب، why هدف، source منبع، schedule برنامه (روز، ساعت، دقیقه)، total و current صفحه یا درس، minDaily حداقل روزانه، deadline مهلت، pledge قرار با خود',
  learnLogs: 'ثبت‌های یادگیری: minutes دقیقه، amount صفحه یا درس پیش‌رفته، skills مهارت‌های زبانی تمرین‌شده',
  words: 'دفترچهٔ لغت: reviews تعداد مرور، known بلد شده',
  events: 'لاگ رفتاری: app_open_day، habit_done، habit_slip (با ساعت)، task_done (با ساعت و تأخیر)، task_postponed و غیره',
}

export async function exportForAnalysis(share = false) {
  const tables = await dumpAll()
  const habits = await db.habits.toArray()
  const logs = await db.habitLogs.toArray()
  const tasks = await db.tasks.toArray()
  const health = await db.health.toArray()
  const txs = await db.transactions.toArray()
  const meals = await db.meals.toArray()
  const workouts = await db.workouts.toArray()
  const focus = await db.focus.toArray()
  const learnLogs = await db.learnLogs.toArray()
  const learnItems = await db.learn.toArray()

  // خلاصهٔ هفتگی
  const today = todayKey()
  const weeks = new Map<string, { tasksPlanned: number; tasksDone: number; tasksDropped: number; postponed: number; expense: number; impulse: number; weights: number[]; pai: number; moods: number[]; sleeps: number[]; slips: number; goodDone: number; water: number[]; workoutMin: number; snacks: number; focusMin: number; learnMin: number; pages: number }>()
  const W = (k: string) => {
    const w = weekStart(k)
    if (!weeks.has(w)) weeks.set(w, { tasksPlanned: 0, tasksDone: 0, tasksDropped: 0, postponed: 0, expense: 0, impulse: 0, weights: [], pai: 0, moods: [], sleeps: [], slips: 0, goodDone: 0, water: [], workoutMin: 0, snacks: 0, focusMin: 0, learnMin: 0, pages: 0 })
    return weeks.get(w)!
  }
  // فقط تسک‌های تا امروز؛ نمونه‌های تکراری آینده هنوز «برنامه» نشده‌اند
  for (const t of tasks) {
    const d = t.recurId ? t.date : t.originalDate || t.date
    if (d > today) continue
    const w = W(d)
    if (t.status === 'dropped') w.tasksDropped++
    else w.tasksPlanned++
    if (t.status === 'done') w.tasksDone++
    w.postponed += t.postponed
  }
  for (const t of txs)
    if (t.type === 'expense') {
      const w = W(t.date)
      w.expense += t.amount
      if (t.feel === 'impulse') w.impulse += t.amount
    }
  for (const h of health) {
    const w = W(h.date)
    if (h.weight) w.weights.push(h.weight)
    if (h.pai) w.pai += h.pai
    if (h.mood) w.moods.push(h.mood)
    if (h.sleep) w.sleeps.push(h.sleep)
    if (h.water) w.water.push(h.water)
  }
  for (const m of meals) if (m.type === 'snack') W(m.date).snacks++
  for (const x of workouts) W(x.date).workoutMin += x.minutes
  for (const f of focus) W(f.date).focusMin += f.actual
  const bookIds = new Set(learnItems.filter((i) => i.kind === 'book').map((i) => i.id))
  for (const l of learnLogs) {
    const w = W(l.date)
    w.learnMin += l.minutes || 0
    if (bookIds.has(l.itemId)) w.pages += l.amount || 0
  }
  const htype = new Map(habits.map((h) => [h.id!, h.type]))
  const byWeekday = Array.from({ length: 7 }, () => ({ slips: 0, goodDone: 0, tasksDone: 0, expense: 0 }))
  for (const l of logs) {
    const w = W(l.date)
    const wd = byWeekday[weekIndex(l.date)]
    if (htype.get(l.habitId) === 'bad') {
      w.slips++
      wd.slips++
    } else {
      w.goodDone++
      wd.goodDone++
    }
  }
  for (const t of tasks) if (t.status === 'done') byWeekday[weekIndex(t.date)].tasksDone++
  for (const t of txs) if (t.type === 'expense') byWeekday[weekIndex(t.date)].expense += t.amount
  const avg = (a: number[]) => (a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null)
  const weekly = [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, w]) => ({
      weekStart: week,
      tasksPlanned: w.tasksPlanned,
      tasksDone: w.tasksDone,
      tasksDropped: w.tasksDropped,
      taskRate: w.tasksPlanned ? +(w.tasksDone / w.tasksPlanned).toFixed(2) : null,
      postponed: w.postponed,
      expense: w.expense,
      impulseExpense: w.impulse,
      avgWeight: avg(w.weights),
      paiSum: w.pai,
      avgMood: avg(w.moods),
      avgSleep: avg(w.sleeps),
      badHabitSlips: w.slips,
      goodHabitDone: w.goodDone,
      avgWater: avg(w.water),
      workoutMinutes: w.workoutMin,
      snacks: w.snacks,
      focusMinutes: Math.round(w.focusMin),
      learningMinutes: w.learnMin,
      pagesRead: w.pages,
    }))
  const habitSummary = habits.map((h) => {
    const s = habitStats(h, logs)
    return { name: h.name, type: h.type, days: h.days, start: h.start, status: h.status, rate: +(h.result?.rate ?? s.rate).toFixed(2), bestStreak: h.result?.bestStreak ?? s.best }
  })
  const slipHours = Array(24).fill(0)
  const triggers: Record<string, number> = {}
  for (const l of logs)
    if (htype.get(l.habitId) === 'bad') {
      slipHours[new Date(l.at).getHours()]++
      if (l.trigger) triggers[l.trigger] = (triggers[l.trigger] || 0) + 1
    }

  return deliver(`panel-analysis-${jShort(todayKey()).replace(/\//g, '-')}.json`, {
    app: APP,
    kind: 'analysis',
    exportedAt: new Date().toISOString(),
    schema: SCHEMA,
    summary: {
      weekly,
      byWeekday: byWeekday.map((d, i) => ({ weekday: ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'][i], ...d })),
      habits: habitSummary,
      badHabitSlipsByHour: slipHours,
      slipTriggers: triggers,
    },
    tables,
  }, share)
}
