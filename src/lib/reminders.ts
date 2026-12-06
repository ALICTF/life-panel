import { db, getSetting } from '../db/db'
import { addDaysKey, fromMin, todayKey, toMin } from './date'
import { riskHours } from './risk'

export interface Reminders {
  weight: { on: boolean; time: string }
  water: { on: boolean; times: string[] }
  workout: { on: boolean; time: string; days: number[] } // ۰ = شنبه
  risk: { on: boolean; times: string[] }
  plan: { on: boolean; time: string }
  weekly: { on: boolean; time: string } // جمعه‌ها
  tasks: { on: boolean; before: number }
  meds: { on: boolean }
  logs: { on: boolean } // یادآوری ثبت وعده‌ها و خرج روزانه
  smart: boolean // یادآوری هوشمند پس‌زمینه
}

export const DEFAULT_REMINDERS: Reminders = {
  weight: { on: true, time: '07:30' },
  water: { on: true, times: ['10:00', '13:00', '16:00', '19:00'] },
  workout: { on: true, time: '06:30', days: [0, 1, 2, 3, 4, 5, 6] },
  risk: { on: true, times: ['18:45', '21:45'] },
  plan: { on: true, time: '21:30' },
  weekly: { on: true, time: '20:00' },
  tasks: { on: true, before: 15 },
  meds: { on: true },
  logs: { on: true },
  smart: true,
}

export async function getReminders(): Promise<Reminders> {
  const r = await getSetting<Partial<Reminders> | null>('reminders', null)
  return { ...DEFAULT_REMINDERS, ...(r || {}) } as Reminders
}

/** ساعت‌های پرخطر از روی لغزش‌های ۳۰ روز اخیر: ۱۵ دقیقه قبل از هر ساعت پرخطر */
export async function suggestRiskTimes() {
  const from = addDaysKey(todayKey(), -30)
  const bad = new Set((await db.habits.toArray()).filter((h) => h.type === 'bad').map((h) => h.id))
  const logs = await db.habitLogs.where('date').aboveOrEqual(from).filter((l) => bad.has(l.habitId)).toArray()
  const hours = riskHours(logs.map((l) => l.at))
  return hours.map((h) => fromMin((((h * 60 - 15) % 1440) + 1440) % 1440))
}

/* ───────────── فایل تقویم (.ics) ───────────── */

const BYDAY = ['SA', 'SU', 'MO', 'TU', 'WE', 'TH', 'FR']
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
const stamp = (k: string, t: string) => `${k.replace(/-/g, '')}T${t.replace(':', '')}00`
const nowStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

interface Ev {
  uid: string
  title: string
  date: string
  time: string
  minutes?: number
  rrule?: string
  alarmBefore?: number
  url?: string
  desc?: string
}

function vevent(e: Ev) {
  const end = fromMin(Math.min(1439, toMin(e.time) + (e.minutes || 5)))
  return [
    'BEGIN:VEVENT',
    `UID:${e.uid}@life-panel`,
    `DTSTAMP:${nowStamp()}`,
    `DTSTART;TZID=Asia/Tehran:${stamp(e.date, e.time)}`,
    `DTEND;TZID=Asia/Tehran:${stamp(e.date, end)}`,
    e.rrule ? `RRULE:${e.rrule}` : '',
    `SUMMARY:${esc(e.title)}`,
    e.desc || e.url ? `DESCRIPTION:${esc([e.desc, e.url].filter(Boolean).join('\n'))}` : '',
    e.url ? `URL:${e.url}` : '',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(e.title)}`,
    `TRIGGER:-PT${e.alarmBefore || 0}M`,
    'END:VALARM',
    'END:VEVENT',
  ]
    .filter(Boolean)
    .join('\r\n')
}

/** همهٔ یادآوری‌ها به‌صورت رویدادهای تکراری با هشدار، برای وارد کردن در تقویم گوشی */
export async function buildIcs(r: Reminders, base: string) {
  const today = todayKey()
  const evs: Ev[] = []
  const daily = 'FREQ=DAILY'
  const link = (h: string) => `${base}#${h}`
  if (r.weight.on) evs.push({ uid: 'weight', title: '⚖️ وزن و حال امروز را ثبت کن', date: today, time: r.weight.time, rrule: daily, url: link('/health') })
  if (r.water.on) r.water.times.forEach((t, i) => evs.push({ uid: `water-${i}`, title: '💧 یک لیوان آب', date: today, time: t, rrule: daily, url: link('/') }))
  if (r.workout.on && r.workout.days.length)
    evs.push({ uid: 'workout', title: '🏃 وقت پیاده‌روی و دویدن', date: today, time: r.workout.time, minutes: 30, rrule: r.workout.days.length === 7 ? daily : `FREQ=WEEKLY;BYDAY=${r.workout.days.map((d) => BYDAY[d]).join(',')}`, url: link('/') })
  if (r.risk.on) {
    const plans = (await db.habits.toArray()).filter((h) => h.type === 'bad' && h.status === 'active' && h.ifThen).map((h) => h.ifThen!)
    r.risk.times.forEach((t, i) => evs.push({ uid: `risk-${i}`, title: '🛡️ ساعت پرخطر؛ برنامه‌ات یادت هست؟', date: today, time: t, rrule: daily, desc: plans.join('\n'), url: link('/') }))
  }
  if (r.plan.on) evs.push({ uid: 'plan', title: '🌙 فردا را بچین (یک دقیقه)', date: today, time: r.plan.time, rrule: daily, url: link('/calendar?review=1') })
  if (r.weekly.on) {
    // اولین جمعه از امروز
    let k = today
    while (new Date(k + 'T12:00').getDay() !== 5) k = addDaysKey(k, 1)
    evs.push({ uid: 'weekly', title: '📝 مرور هفته و ارسال پشتیبان به تلگرام', date: k, time: r.weekly.time, minutes: 15, rrule: 'FREQ=WEEKLY;BYDAY=FR', url: link('/reviews') })
  }
  if (r.meds.on) {
    const meds = (await db.meds.toArray()).filter((m) => m.active)
    const byTime = new Map<string, string[]>()
    for (const m of meds) for (const t of m.times) byTime.set(t, [...(byTime.get(t) || []), m.name])
    ;[...byTime.entries()].forEach(([t, names], i) => evs.push({ uid: `med-${i}`, title: `💊 ${names.join('، ')}`, date: today, time: t, rrule: daily, url: link('/') }))
  }
  if (r.tasks.on) {
    const tasks = await db.tasks.where('date').between(today, addDaysKey(today, 30), true, true).filter((t) => t.status === 'todo' && !!t.start && !t.allDay).toArray()
    for (const t of tasks) evs.push({ uid: `task-${t.id}`, title: t.title, date: t.date, time: t.start!, minutes: t.end ? toMin(t.end) - toMin(t.start!) : 30, alarmBefore: r.tasks.before, url: link('/calendar') })
  }
  const tz = ['BEGIN:VTIMEZONE', 'TZID:Asia/Tehran', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0330', 'TZOFFSETTO:+0330', 'TZNAME:+0330', 'END:STANDARD', 'END:VTIMEZONE'].join('\r\n')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//life-panel//FA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:پنل من', 'X-WR-TIMEZONE:Asia/Tehran', tz, ...evs.map(vevent), 'END:VCALENDAR'].join('\r\n')
}

export async function shareIcs(ics: string) {
  const name = 'panel-reminders.ics'
  const file = new File([ics], name, { type: 'text/calendar' })
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'یادآوری‌های پنل' })
      return 'shared'
    }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'cancelled'
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return 'downloaded'
}

/* ───────────── یادآوری هوشمند (پس‌زمینه) ───────────── */

export async function enableSmart(): Promise<'ok' | 'denied' | 'unsupported'> {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported'
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return 'denied'
  const reg = await navigator.serviceWorker.ready
  const ps = (reg as ServiceWorkerRegistration & { periodicSync?: { register: (tag: string, o: { minInterval: number }) => Promise<void> } }).periodicSync
  try {
    // اندروید خودش تصمیم می‌گیرد کی اجرا کند؛ حداقل فاصله یک ساعت
    await ps?.register('panel-check', { minInterval: 60 * 60 * 1000 })
  } catch {
    /* اگر مرورگر اجازه ندهد، فقط هنگام باز شدن برنامه بررسی می‌شود */
  }
  return 'ok'
}

export async function smartStatus() {
  const perm = 'Notification' in window ? Notification.permission : 'unsupported'
  let periodic = false
  try {
    const st = await (navigator.permissions as Permissions).query({ name: 'periodic-background-sync' as PermissionName })
    periodic = st.state === 'granted'
  } catch {
    periodic = false
  }
  return { perm, periodic }
}

export async function testNotification() {
  const reg = await navigator.serviceWorker.ready
  await reg.showNotification('پنل من', { body: 'یادآوری‌ها کار می‌کنند ✓', icon: 'pwa-192x192.png', badge: 'pwa-64x64.png', lang: 'fa', dir: 'rtl', tag: 'test' })
}

/** همان بررسی پس‌زمینه، وقتی برنامه باز است (برای اطمینان) */
export async function runSmartCheckNow() {
  const reg = await navigator.serviceWorker?.ready
  reg?.active?.postMessage({ type: 'panel-check' })
}
