import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Lightbulb, ShieldCheck, X } from 'lucide-react'
import { db, getSetting, logEvent, setSetting } from '../db/db'
import type { Habit } from '../db/types'
import { weeklyInsights, type Insight } from '../lib/insights'
import { todayKey, weekStart } from '../lib/date'
import { fa } from '../lib/format'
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
