import { useEffect, useState } from 'react'
import { BellRing, CalendarPlus, Plus, Sparkles, X } from 'lucide-react'
import { setSetting } from '../db/db'
import { buildIcs, DEFAULT_REMINDERS, enableSmart, getReminders, shareIcs, smartStatus, suggestRiskTimes, testNotification, type Reminders } from '../lib/reminders'
import { fa } from '../lib/format'
import { Button, Card, PageHeader, Toggle } from '../ui/kit'
import { WEEK } from '../ui/DatePicker'
import { toast } from '../ui/Toast'

export default function RemindersPage() {
  const [r, setR] = useState<Reminders | null>(null)
  const [status, setStatus] = useState<{ perm: string; periodic: boolean } | null>(null)
  useEffect(() => {
    getReminders().then(setR)
    smartStatus().then(setStatus)
  }, [])
  if (!r) return null
  const save = (next: Reminders) => {
    setR(next)
    setSetting('reminders', next)
  }
  const set = <K extends keyof Reminders>(k: K, v: Partial<Reminders[K]> | Reminders[K]) => save({ ...r, [k]: typeof v === 'object' && !Array.isArray(v) ? { ...(r[k] as object), ...v } : v })

  return (
    <div>
      <PageHeader title="یادآوری‌ها" sub="بر اساس سبک زندگی خودت" back />
      <div className="space-y-3">
        <Card
          title={
            <span className="flex items-center gap-2">
              <Sparkles size={18} className="text-accent" /> یادآوری هوشمند
            </span>
          }
        >
          <p className="text-sm leading-7 text-muted">
            فقط وقتی کاری انجام نشده نوتیف می‌دهد؛ مثلاً اگر وزن امروز ثبت نشده یا فردا هنوز چیده نشده. اندروید خودش تصمیم می‌گیرد چند وقت یک بار بررسی کند، پس زمانش دقیق نیست. برای ساعت دقیق، فایل تقویم پایین را هم بساز.
          </p>
          {status?.perm === 'granted' ? (
            <>
              <p className="mt-2 text-sm text-good">✓ اجازهٔ نوتیفیکیشن داده شده{status.periodic ? ' و بررسی پس‌زمینه فعال است' : ''}.</p>
              {!status.periodic && <p className="mt-1 text-xs leading-6 text-warn">بررسی پس‌زمینه فقط وقتی برنامه روی صفحهٔ اصلی نصب باشد و زیاد استفاده شود فعال می‌شود.</p>}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="soft" onClick={() => testNotification()}>
                  <BellRing size={18} /> نوتیف آزمایشی
                </Button>
                <Button variant="soft" onClick={() => save({ ...r, smart: !r.smart })}>
                  {r.smart ? 'خاموش کن' : 'روشن کن'}
                </Button>
              </div>
            </>
          ) : status?.perm === 'denied' ? (
            <p className="mt-2 text-sm leading-7 text-bad">نوتیفیکیشن برای این برنامه بسته شده. از تنظیمات اندروید ← برنامه‌ها ← پنل ← اعلان‌ها، بازش کن.</p>
          ) : (
            <Button
              block
              className="mt-3"
              onClick={async () => {
                const res = await enableSmart()
                setStatus(await smartStatus())
                toast(res === 'ok' ? 'یادآوری هوشمند فعال شد' : res === 'denied' ? 'اجازه داده نشد' : 'این گوشی پشتیبانی نمی‌کند')
                if (res === 'ok') save({ ...r, smart: true })
              }}
            >
              <BellRing size={18} /> فعال کردن نوتیفیکیشن
            </Button>
          )}
        </Card>

        <Card title="سلامت">
          <Item label="⚖️ وزن و حال صبح" on={r.weight.on} onToggle={(on) => set('weight', { on })}>
            <TimeInput value={r.weight.time} onChange={(time) => set('weight', { time })} />
          </Item>
          <Item label="💧 آب" on={r.water.on} onToggle={(on) => set('water', { on })}>
            <Times values={r.water.times} onChange={(times) => set('water', { times })} />
          </Item>
          <Item label="🏃 ورزش" on={r.workout.on} onToggle={(on) => set('workout', { on })}>
            <TimeInput value={r.workout.time} onChange={(time) => set('workout', { time })} />
            <div className="mt-2 flex justify-between gap-1">
              {WEEK.map((w, i) => (
                <button
                  key={w}
                  onClick={() => set('workout', { days: r.workout.days.includes(i) ? r.workout.days.filter((x) => x !== i) : [...r.workout.days, i] })}
                  className={`press size-9 rounded-full text-sm font-bold ${r.workout.days.includes(i) ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-muted'}`}
                >
                  {w}
                </button>
              ))}
            </div>
          </Item>
          <Item label="💊 داروها (از ساعت‌های خود داروها)" on={r.meds.on} onToggle={(on) => set('meds', { on })}>
            <p className="text-xs leading-6 text-muted">یادآوری هوشمند: اگر ۹۰ دقیقه بعد از ساعت هر نوبت ثبت نشده باشد، با دکمهٔ «ثبت دارو».</p>
          </Item>
          <Item label="🍽 ثبت وعده‌ها و خرج روز" on={r.logs.on} onToggle={(on) => set('logs', { on })}>
            <p className="text-xs leading-6 text-muted">اگر تا ۱۱ صبح صبحانه، تا ۴ عصر ناهار، یا تا ۹ شب هیچ خرجی ثبت نشده باشد.</p>
          </Item>
        </Card>

        <Card title="برنامه و عادت">
          <Item label="🛡️ ساعت‌های پرخطر" on={r.risk.on} onToggle={(on) => set('risk', { on })}>
            <Times values={r.risk.times} onChange={(times) => set('risk', { times })} />
            <button
              className="press mt-2 text-xs font-semibold text-accent"
              onClick={async () => {
                const t = await suggestRiskTimes()
                if (!t.length) return toast('هنوز لغزش کافی برای تشخیص ثبت نشده')
                set('risk', { times: t })
                toast(`از روی داده‌هایت: ${t.map((x) => fa(x)).join(' و ')}`)
              }}
            >
              تنظیم خودکار از روی لغزش‌هایم
            </button>
          </Item>
          <Item label="🌙 فردا را بچین" on={r.plan.on} onToggle={(on) => set('plan', { on })}>
            <TimeInput value={r.plan.time} onChange={(time) => set('plan', { time })} />
          </Item>
          <Item label="📝 مرور هفتگی و پشتیبان (جمعه‌ها)" on={r.weekly.on} onToggle={(on) => set('weekly', { on })}>
            <TimeInput value={r.weekly.time} onChange={(time) => set('weekly', { time })} />
          </Item>
          <Item label="⏰ کارهای ساعت‌دار" on={r.tasks.on} onToggle={(on) => set('tasks', { on })}>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted">چند دقیقه قبل؟</span>
              {[5, 10, 15, 30].map((n) => (
                <button key={n} onClick={() => set('tasks', { before: n })} className={`press rounded-full px-3 py-1 ${r.tasks.before === n ? 'bg-ink text-bg' : 'bg-surface-2'}`}>
                  {fa(n)}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">فقط در فایل تقویم؛ کارهای ۳۰ روز آینده.</p>
          </Item>
        </Card>

        <Card
          title={
            <span className="flex items-center gap-2">
              <CalendarPlus size={18} className="text-accent" /> یادآوری سر ساعت با تقویم گوشی
            </span>
          }
        >
          <p className="text-sm leading-7 text-muted">
            یک فایل تقویم ساخته می‌شود که همهٔ یادآوری‌های روشن بالا را با هشدار دارد. یک بار واردش کن تا تقویم گوشی سر ساعت دقیق نوتیف بدهد، حتی بدون اینترنت.
          </p>
          <Button
            block
            className="mt-3"
            onClick={async () => {
              const base = location.origin + location.pathname
              const res = await shareIcs(await buildIcs(r, base))
              if (res === 'downloaded') toast('فایل panel-reminders.ics دانلود شد')
            }}
          >
            <CalendarPlus size={18} /> ساخت فایل تقویم
          </Button>
          <ol className="mt-3 list-decimal space-y-1 ps-5 text-xs leading-6 text-muted">
            <li>اگر منوی اشتراک باز شد، «تقویم» (Calendar) را انتخاب کن.</li>
            <li>اگر تقویم گوشی فایل را باز نکرد: در مرورگر به calendar.google.com برو ← تنظیمات ← وارد کردن (Import) و فایل را از پوشهٔ Download انتخاب کن.</li>
            <li>پیشنهاد: اول در Google Calendar یک تقویم جدا به اسم «پنل» بساز و فایل را داخل آن وارد کن تا اگر بعداً ساعت‌ها را عوض کردی، راحت پاک و دوباره وارد کنی.</li>
            <li>کارهای ساعت‌دار ثابت نیستند؛ هر چند هفته یک بار فایل را دوباره بساز.</li>
          </ol>
        </Card>

        <Button variant="ghost" block className="text-muted" onClick={() => save(DEFAULT_REMINDERS)}>
          بازگشت به ساعت‌های پیشنهادی
        </Button>
      </div>
    </div>
  )
}

function Item({ label, on, onToggle, children }: { label: string; on: boolean; onToggle: (v: boolean) => void; children?: React.ReactNode }) {
  return (
    <div className="border-b border-line py-2 last:border-0">
      <Toggle checked={on} onChange={onToggle} label={<span className="font-medium">{label}</span>} />
      {on && children && <div className="pb-1">{children}</div>}
    </div>
  )
}

function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <input type="time" className="field tnum h-10 w-32 py-0" value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
}

function Times({ values, onChange }: { values: string[]; onChange: (v: string[]) => void }) {
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {values.map((t, i) => (
          <span key={i} className="flex items-center gap-1">
            <input type="time" className="field tnum h-10 w-28 py-0" value={t} onChange={(e) => e.target.value && onChange(values.map((x, k) => (k === i ? e.target.value : x)).sort())} />
            {values.length > 1 && (
              <button className="press p-1 text-muted" onClick={() => onChange(values.filter((_, k) => k !== i))} aria-label="حذف">
                <X size={14} />
              </button>
            )}
          </span>
        ))}
        <button className="press grid size-10 place-items-center rounded-xl bg-surface-2" onClick={() => onChange([...values, '12:00'].sort())} aria-label="افزودن ساعت">
          <Plus size={16} />
        </button>
      </div>
    </div>
  )
}
