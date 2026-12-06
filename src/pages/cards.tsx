import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BellRing, Lightbulb, ShieldCheck, X } from 'lucide-react'
import { enableSmart } from '../lib/reminders'
import { db, getSetting, logEvent, setSetting } from '../db/db'
import type { Habit } from '../db/types'
import { weeklyInsights, type Insight } from '../lib/insights'
import { addDaysKey, todayKey, weekStart } from '../lib/date'
import { archiveHabit, habitEnd, habitStats } from '../lib/habits'
import { fa, pct } from '../lib/format'
import { haptic } from '../lib/anim'
import { riskHabits } from '../lib/risk'
import { toast } from '../ui/Toast'

/** کارت بینش هفتگی: خودکار، بدون نیاز به فایل تحلیل */
export function InsightCard() {
  const [items, setItems] = useState<Insight[] | null>(null)
  const week = weekStart(todayKey())
  const hidden = useLiveQuery(() => getSetting<string>('insightHidden', ''), [])
  useEffect(() => {
    weeklyInsights().then(setItems).catch(() => setItems([]))
  }, [])
  if (!items?.length || hidden === week) return null
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center gap-2">
        <Lightbulb size={18} className="text-warn" />
        <h3 className="flex-1 font-bold">بینش این هفته</h3>
        <button className="press p-1 text-muted" onClick={() => setSetting('insightHidden', week)} aria-label="پنهان کردن تا هفتهٔ بعد">
          <X size={16} />
        </button>
      </div>
      <ul className="space-y-2">
        {items.map((i, k) => (
          <li key={k} className="flex gap-2.5 text-sm leading-7">
            <span className="shrink-0 text-base">{i.icon}</span>
            <span className={i.tone === 'good' ? '' : i.tone === 'bad' ? 'text-bad' : ''}>{i.text}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">مقایسهٔ ۷ روز اخیر با ۷ روز قبل؛ هم‌زمانی به معنی علت نیست.</p>
    </section>
  )
}

/** ساعت پرخطر یک عادت بد: برنامهٔ اگر/آنگاه و دکمهٔ «مقاومت کردم» */
export function RiskCard() {
  const today = todayKey()
  const hour = new Date().getHours()
  const data = useLiveQuery(() => riskHabits(), [today, hour])
  const [edit, setEdit] = useState<Habit | null>(null)
  const [text, setText] = useState('')
  if (!data?.length) return null
  return (
    <>
      {data.map(({ habit, hours, wins }) => (
        <section key={habit.id} className="rounded-2xl bg-bad-soft p-4">
          <p className="flex items-center gap-2 text-sm font-bold text-bad">
            <ShieldCheck size={18} /> ساعت پرخطر «{habit.name.slice(0, 24)}»
          </p>
          <p className="mt-1 text-xs text-muted">بیشتر لغزش‌ها حدود ساعت {hours.map((h) => fa(h)).join(' و ')} بوده.</p>
          {edit?.id === habit.id ? (
            <div className="mt-2 flex gap-2">
              <input className="field h-10 flex-1 bg-surface py-0 text-sm" autoFocus placeholder="اگر وسوسه شدم، آنگاه…" value={text} onChange={(e) => setText(e.target.value)} />
              <button
                className="press rounded-xl bg-surface px-3 text-sm font-bold"
                onClick={async () => {
                  await db.habits.update(habit.id!, { ifThen: text.trim() || undefined })
                  setEdit(null)
                }}
              >
                ذخیره
              </button>
            </div>
          ) : (
            <button className="press mt-2 block w-full rounded-xl bg-surface px-3 py-2 text-start text-sm leading-7" onClick={() => { setText(habit.ifThen || ''); setEdit(habit) }}>
              {habit.ifThen ? <>🧭 {habit.ifThen}</> : <span className="text-muted">برنامه‌ات چیست؟ «اگر وسوسه شدم، آنگاه…» را بنویس</span>}
            </button>
          )}
          <button
            className="press mt-2 w-full rounded-xl bg-good py-2.5 text-sm font-bold text-white"
            onClick={async () => {
              await logEvent('urge_resisted', habit.id, { hour })
              haptic(20)
              toast(`آفرین! ${fa(wins + 1)} بار مقاومت در ۳۰ روز اخیر 💪`)
            }}
          >
            مقاومت کردم
          </button>
        </section>
      ))}
    </>
  )
}

/** اگر نوتیفیکیشن هنوز روشن نشده، یک بار در صفحهٔ امروز پیشنهاد می‌شود */
export function NotifyPrompt() {
  const hidden = useLiveQuery(() => getSetting<boolean>('notifyPromptHidden', false), [])
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'denied'))
  if (hidden !== false || perm !== 'default') return null
  return (
    <section className="flex items-center gap-3 rounded-2xl bg-accent-soft p-3">
      <BellRing size={20} className="shrink-0 text-accent" />
      <p className="flex-1 text-sm leading-6">یادآوری‌ها خاموش است. روشنش کن تا اگر دارو، وعده، وزن یا خرجی را ثبت نکردی، یادت بیندازم.</p>
      <div className="flex shrink-0 flex-col gap-1">
        <button
          className="press rounded-xl bg-accent px-3 py-1.5 text-sm font-bold text-accent-ink"
          onClick={async () => {
            const r = await enableSmart()
            setPerm('Notification' in window ? Notification.permission : 'denied')
            toast(r === 'ok' ? 'یادآوری‌ها روشن شد' : 'اجازه داده نشد')
          }}
        >
          روشن کن
        </button>
        <button className="press text-xs text-muted" onClick={() => setSetting('notifyPromptHidden', true)}>
          نه
        </button>
      </div>
    </section>
  )
}

/** دورهٔ عادتی که تمام شده: ادامه یا بایگانی */
export function HabitEndCard() {
  const today = todayKey()
  const data = useLiveQuery(async () => {
    const hs = (await db.habits.where('status').equals('active').toArray()).filter((h) => habitEnd(h) < today)
    const logs = await db.habitLogs.toArray()
    return hs.map((h) => ({ h, s: habitStats(h, logs, addDaysKey(habitEnd(h), 1)) }))
  }, [today])
  if (!data?.length) return null
  return (
    <>
      {data.map(({ h, s }) => (
        <section key={h.id} className="rounded-2xl bg-good-soft p-4">
          <p className="text-sm leading-7">
            🎉 دورهٔ {fa(h.days)} روزهٔ «<b>{h.name}</b>» تمام شد: <b className="tnum">{pct(s.rate)}</b> موفق، بهترین رشته {fa(s.best)} روز.
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              className="press rounded-xl bg-surface py-2 text-sm font-bold"
              onClick={async () => {
                await db.habits.update(h.id!, { days: h.days + 30 })
                toast('۳۰ روز دیگر ادامه می‌دهیم 💪')
              }}
            >
              ۳۰ روز دیگر ادامه بده
            </button>
            <button
              className="press rounded-xl bg-surface py-2 text-sm"
              onClick={async () => {
                await archiveHabit(h)
                toast('به بایگانی رفت')
              }}
            >
              تمام؛ بایگانی کن
            </button>
          </div>
        </section>
      ))}
    </>
  )
}
