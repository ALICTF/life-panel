/* یادآوری هوشمند پس‌زمینه: اندروید هر چند وقت یک بار (به تشخیص خودش) این را اجرا می‌کند.
   فقط وقتی کاری انجام نشده نوتیفیکیشن می‌دهد و هر یادآوری را روزی یک بار. هیچ داده‌ای جایی فرستاده نمی‌شود. */

const DEFAULTS = {
  weight: { on: true, time: '07:30' },
  water: { on: true, times: ['10:00', '13:00', '16:00', '19:00'] },
  workout: { on: true, time: '06:30', days: [0, 1, 2, 3, 4, 5, 6] },
  risk: { on: true, times: ['18:45', '21:45'] },
  plan: { on: true, time: '21:30' },
  weekly: { on: true, time: '20:00' },
  meds: { on: true },
  logs: { on: true }, // یادآوری ثبت وعده و خرج
  smart: true,
}

const pad = (n) => String(n).padStart(2, '0')
const fa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d])
const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
const addDays = (k, n) => {
  const d = new Date(k + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return dkey(d)
}

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('panel')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
const req = (r) => new Promise((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))))
const store = (db, name, mode = 'readonly') => db.transaction(name, mode).objectStore(name)
const has = (db, name) => db.objectStoreNames.contains(name)
const get = (db, name, key) => (has(db, name) ? req(store(db, name).get(key)) : Promise.resolve(undefined))
const byIndex = (db, name, index, key) => (has(db, name) ? req(store(db, name).index(index).getAll(key)) : Promise.resolve([]))
const all = (db, name) => (has(db, name) ? req(store(db, name).getAll()) : Promise.resolve([]))

async function notify(title, body, url, tag, key, action = 'ثبت کن') {
  await self.registration.showNotification(title, {
    body,
    tag,
    icon: 'pwa-192x192.png',
    badge: 'pwa-64x64.png',
    lang: 'fa',
    dir: 'rtl',
    renotify: true,
    data: { url, key },
    // دکمه‌ها: مستقیم به صفحهٔ ثبت، یا یادآوری دوباره در بررسی بعدی
    actions: [
      { action: 'open', title: action },
      { action: 'later', title: 'بعداً' },
    ],
  })
}

async function check() {
  const db = await openDb()
  const cfg = Object.assign({}, DEFAULTS, ((await get(db, 'settings', 'reminders')) || {}).value || {})
  if (cfg.smart === false) return
  const now = new Date()
  const m = now.getHours() * 60 + now.getMinutes()
  // ساعت سکوت
  if (m >= 23 * 60 + 30 || m < 6 * 60) return
  const today = dkey(now)
  const notified = ((await get(db, 'settings', 'notified')) || {}).value || {}
  const sent = []
  const once = async (key, fn) => {
    if (notified[key] === today) return
    if (await fn()) {
      notified[key] = today
      sent.push(key)
    }
  }
  const health = (await get(db, 'health', today)) || {}

  if (cfg.weight && cfg.weight.on)
    await once('weight', async () => {
      const t = toMin(cfg.weight.time)
      if (m < t || m > t + 6 * 60 || health.weight) return false
      await notify('⚖️ وزن امروز', 'وزن، حال و خواب امروز هنوز ثبت نشده.', './#/health', 'weight', 'weight', 'ثبت وزن')
      return true
    })

  if (cfg.water && cfg.water.on) {
    const passed = cfg.water.times.filter((t) => toMin(t) <= m).length
    const goal = ((await get(db, 'settings', 'waterGoal')) || {}).value || 8
    const expected = Math.round((goal * passed) / Math.max(1, cfg.water.times.length))
    if (passed && (health.water || 0) < expected - 1)
      await once(`water-${passed}`, async () => {
        await notify('💧 آب', `امروز ${fa(health.water || 0)} لیوان؛ تا الان باید حدود ${fa(expected)} لیوان می‌شد.`, './#/?log=water', 'water', `water-${passed}`, '+ یک لیوان')
        return true
      })
  }

  if (cfg.workout && cfg.workout.on && cfg.workout.days.includes((now.getDay() + 1) % 7))
    await once('workout', async () => {
      const t = toMin(cfg.workout.time) + 120
      if (m < t) return false
      const w = await byIndex(db, 'workouts', 'date', today)
      if (w.length || (health.pai || 0) >= 20) return false
      await notify('🏃 ورزش امروز', 'هنوز ورزشی ثبت نشده. حتی ۱۰ دقیقه پیاده‌روی تند هم حساب است.', './#/?log=workout', 'workout', 'workout', 'ثبت ورزش')
      return true
    })

  if (cfg.risk && cfg.risk.on) {
    const habits = (await all(db, 'habits')).filter((h) => h.type === 'bad' && h.status === 'active')
    const logs = await byIndex(db, 'habitLogs', 'date', today)
    const slipped = logs.some((l) => habits.some((h) => h.id === l.habitId))
    const plan = habits.map((h) => h.ifThen).filter(Boolean)[0]
    for (const [i, t] of cfg.risk.times.entries()) {
      const s = toMin(t)
      if (slipped || m < s || m > s + 75) continue
      await once(`risk-${i}`, async () => {
        await notify('🛡️ ساعت پرخطر', plan ? `برنامه‌ات: ${plan}` : 'این ساعت‌ها معمولاً سخت‌ترند. یک کار جایگزین از قبل انتخاب کن.', './#/', 'risk', `risk-${i}`, 'باز کردن')
        return true
      })
    }
  }

  if (cfg.plan && cfg.plan.on)
    await once('plan', async () => {
      if (m < toMin(cfg.plan.time)) return false
      const tomorrow = addDays(today, 1)
      const p = await get(db, 'dayPlans', tomorrow)
      const t = await byIndex(db, 'tasks', 'date', tomorrow)
      if ((p && p.plannedAt) || t.some((x) => x.star)) return false
      await notify('🌙 فردا را بچین', 'سه کار مهم فردا را ستاره بزن؛ یک دقیقه طول می‌کشد.', './#/calendar?review=1', 'plan', 'plan', 'بچینیم')
      return true
    })

  if (cfg.weekly && cfg.weekly.on && now.getDay() === 5)
    await once('weekly', async () => {
      if (m < toMin(cfg.weekly.time)) return false
      const ws = addDays(today, -((now.getDay() + 1) % 7))
      const r = (await byIndex(db, 'reviews', 'start', ws)).filter((x) => x.kind === 'week')
      if (r.length) return false
      await notify('📝 مرور هفته', 'مرور هفته آماده است. بعدش پشتیبان را به تلگرام بفرست.', './#/reviews', 'weekly', 'weekly', 'شروع مرور')
      return true
    })

  // داروها: هر نوبتی که ۹۰ دقیقه از ساعتش گذشته و ثبت نشده
  if (!cfg.meds || cfg.meds.on !== false) {
    const meds = (await all(db, 'meds')).filter((x) => x.active)
    const logs = await byIndex(db, 'medLogs', 'date', today)
    for (const med of meds)
      for (const [i, t] of med.times.entries()) {
        const s = toMin(t)
        if (m < s + 90 || m > s + 5 * 60) continue
        if (logs.some((l) => l.medId === med.id && l.dose === i)) continue
        await once(`med-${med.id}-${i}`, async () => {
          await notify(`💊 ${med.name}`, `نوبت ساعت ${fa(t)} هنوز ثبت نشده. اگر خوردی تیکش را بزن.`, './#/?log=med', `med-${med.id}-${i}`, `med-${med.id}-${i}`, 'ثبت دارو')
          return true
        })
      }
  }

  if (!cfg.logs || cfg.logs.on !== false) {
    const meals = await byIndex(db, 'meals', 'date', today)
    if (m >= 11 * 60 && m < 14 * 60 && !meals.some((x) => x.type === 'breakfast'))
      await once('meal-b', async () => {
        await notify('🍳 صبحانه', 'صبحانه را ثبت نکردی. اگر خوردی، با ساعتش ثبتش کن.', './#/?log=meal', 'meal', 'meal-b', 'ثبت وعده')
        return true
      })
    if (m >= 16 * 60 && m < 19 * 60 && !meals.some((x) => x.type === 'lunch'))
      await once('meal-l', async () => {
        await notify('🍛 ناهار', 'ناهار امروز ثبت نشده.', './#/?log=meal', 'meal', 'meal-l', 'ثبت وعده')
        return true
      })
    if (m >= 21 * 60) {
      const txs = await byIndex(db, 'transactions', 'date', today)
      if (!txs.some((x) => x.type === 'expense' || x.type === 'income'))
        await once('money', async () => {
          await notify('💰 خرج‌های امروز', 'امروز هیچ خرجی ثبت نشده. پیامک‌های بانک را کپی کن و یک‌جا بچسبان.', './#/money?sms=1', 'money', 'money', 'چسباندن پیامک')
          return true
        })
    }
  }

  if (sent.length) await req(store(db, 'settings', 'readwrite').put({ key: 'notified', value: notified }))
  db.close()
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'panel-check') e.waitUntil(check().catch(() => {}))
})

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'panel-check') e.waitUntil ? e.waitUntil(check().catch(() => {})) : check().catch(() => {})
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const data = e.notification.data || {}
  if (e.action === 'later') {
    // «بعداً»: در بررسی بعدی دوباره یادآوری می‌شود
    e.waitUntil(
      openDb().then(async (db) => {
        const n = ((await get(db, 'settings', 'notified')) || {}).value || {}
        delete n[data.key]
        await req(store(db, 'settings', 'readwrite').put({ key: 'notified', value: n }))
        db.close()
      }),
    )
    return
  }
  const url = data.url || './'
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const target = new URL(url, self.registration.scope).href
      for (const c of list) {
        if ('focus' in c) {
          c.navigate(target).catch(() => {})
          return c.focus()
        }
      }
      return self.clients.openWindow(target)
    }),
  )
})
