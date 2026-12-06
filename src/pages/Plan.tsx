import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Moon, Repeat, ShieldOff, Star } from 'lucide-react'
import { db } from '../db/db'
import type { Category, Task } from '../db/types'
import { addDaysKey, faTime, jDay, jLong, nowTime, relDay, todayKey, toMin, weekStart } from '../lib/date'
import { fa } from '../lib/format'
import { holidayOf } from '../lib/holidays'
import { ensureRecurringTasks, moveTask, setTaskDone } from '../lib/tasks'
import { haptic, pop } from '../lib/anim'
import { Chip } from '../ui/kit'
import { toast } from '../ui/Toast'
import { WEEK } from '../ui/DatePicker'
import { TaskSheet } from './TaskSheet'
import { taskColor, useTaskCats } from './task-ui'
import { Composer, NightReview, PlanList, addFromText, savePlan, toggleStar } from './Planner'
import CalendarPage from './Calendar'

const readMode = () => {
  try {
    return localStorage.getItem('planMode') === 'calendar' ? 'calendar' : 'list'
  } catch {
    return 'list'
  }
}

/** تب «برنامه»: پلنر و تسک‌ها در یک صفحه */
export default function Plan() {
  const [mode, setModeS] = useState<'list' | 'calendar'>(readMode)
  const setMode = (m: 'list' | 'calendar') => {
    setModeS(m)
    try {
      localStorage.setItem('planMode', m)
    } catch {
      /* اختیاری */
    }
  }
  const [params, setParams] = useSearchParams()
  const [review, setReview] = useState(false)
  useEffect(() => {
    if (params.get('review')) {
      setReview(true)
      setMode('list')
      setParams({}, { replace: true })
    } else if (params.get('new')) {
      // میان‌بر «کار جدید»: کادر نوشتن آماده می‌شود
      setMode('list')
      setParams({}, { replace: true })
      setTimeout(() => (document.querySelector('input[enterkeyhint=send]') as HTMLInputElement | null)?.focus(), 400)
    }
  }, [params, setParams])

  if (mode === 'calendar')
    return (
      <>
        <CalendarPage onList={() => setMode('list')} />
        <NightReview open={review} onClose={() => setReview(false)} />
      </>
    )
  return <PlanList_ onCalendar={() => setMode('calendar')} review={review} setReview={setReview} />
}

function PlanList_({ onCalendar, review, setReview }: { onCalendar: () => void; review: boolean; setReview: (v: boolean) => void }) {
  const today = todayKey()
  const [date, setDate] = useState(today)
  const [editing, setEditing] = useState<Task | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [showNots, setShowNots] = useState(true)
  const cats = useTaskCats()
  const ws = weekStart(date)
  const week = Array.from({ length: 7 }, (_, i) => addDaysKey(ws, i))

  useEffect(() => {
    ensureRecurringTasks(ws, addDaysKey(ws, 6))
  }, [ws])

  const weekTasks = useLiveQuery(() => db.tasks.where('date').between(ws, addDaysKey(ws, 6), true, true).toArray(), [ws]) || []
  const tasks = weekTasks.filter((t) => t.date === date && t.status !== 'dropped')
  const plan = useLiveQuery(() => db.dayPlans.get(date), [date])
  const overdue = useLiveQuery(() => db.tasks.where('date').between(addDaysKey(today, -14), today, true, false).filter((t) => t.status === 'todo' && !t.recurId).toArray(), [today]) || []
  const pastNots = useLiveQuery(async () => {
    const plans = await db.dayPlans.where('date').between(addDaysKey(date, -21), date, true, false).toArray()
    return [...new Set(plans.flatMap((p) => p.mustNots.map((n) => n.text)))]
  }, [date]) || []

  const todo = tasks.filter((t) => t.status === 'todo')
  const done = tasks.filter((t) => t.status === 'done')
  const stars = todo.filter((t) => t.star)
  const timed = todo.filter((t) => !t.star && t.start && !t.allDay).sort((a, b) => a.start!.localeCompare(b.start!))
  const loose = todo.filter((t) => !t.star && (!t.start || t.allDay)).sort((a, b) => a.priority - b.priority)
  const curNots = new Set((plan?.mustNots || []).map((n) => n.text))
  const notSuggest = pastNots.filter((t) => !curNots.has(t)).slice(0, 5)
  const hour = new Date().getHours()
  const nowMin = toMin(nowTime())

  // کشیدن افقی نوار هفته برای رفتن به هفتهٔ قبل/بعد
  const sw = useRef<{ x: number; y: number } | null>(null)

  const move = async (t: Task) => {
    const to = addDaysKey(t.date, 1)
    const r = await moveTask(t, to)
    haptic(12)
    toast(r === 'skipped' ? 'امروزِ این کار تکراری رد شد' : `رفت برای ${relDay(to)}`, { label: 'برگرداندن', run: () => db.tasks.update(t.id!, { date: t.date, postponed: t.postponed, status: 'todo' }).then(() => undefined) })
  }
  const complete = async (t: Task) => {
    await setTaskDone(t, true)
    haptic()
    toast('انجام شد ✓', { label: 'برگرداندن', run: () => setTaskDone(t, false) })
  }

  return (
    <div className="pb-32">
      <header className="sticky top-0 z-20 -mx-4 bg-bg/90 px-4 pt-[calc(env(safe-area-inset-top)+12px)] pb-2 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-extrabold tracking-tight">{relDay(date)}</h1>
            <p className="truncate text-sm text-muted">{jLong(date)}</p>
          </div>
          {date !== today && (
            <button className="press h-10 rounded-full bg-surface-2 px-3 text-sm font-semibold" onClick={() => setDate(today)}>
              امروز
            </button>
          )}
          <button className="press grid size-10 place-items-center rounded-full bg-surface-2" onClick={onCalendar} aria-label="نمای تقویم ساعتی">
            <CalendarDays size={19} />
          </button>
        </div>

        {/* نوار هفته */}
        <div
          className="mt-2 flex items-center gap-1"
          onTouchStart={(e) => (sw.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
          onTouchEnd={(e) => {
            const s = sw.current
            sw.current = null
            if (!s) return
            const dx = e.changedTouches[0].clientX - s.x
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - s.y) * 1.5) setDate(addDaysKey(date, dx > 0 ? 7 : -7))
          }}
        >
          <button className="press grid h-14 w-6 shrink-0 place-items-center text-muted" onClick={() => setDate(addDaysKey(date, -7))} aria-label="هفتهٔ قبل">
            <ChevronRight size={18} />
          </button>
          {week.map((k, i) => {
            const sel = k === date
            const off = i === 6 || !!holidayOf(k)
            const n = weekTasks.filter((t) => t.date === k && t.status === 'todo').length
            return (
              <button
                key={k}
                onClick={() => setDate(k)}
                className={`press flex h-16 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors ${sel ? 'bg-accent text-accent-ink' : k === today ? 'bg-accent-soft' : ''}`}
              >
                <span className={`text-[11px] ${sel ? '' : off ? 'text-bad' : 'text-muted'}`}>{WEEK[i]}</span>
                <span className="tnum text-base font-bold">{fa(jDay(k))}</span>
                <span className="flex h-1.5 gap-0.5">
                  {Array.from({ length: Math.min(3, n) }).map((_, j) => (
                    <i key={j} className={`size-1.5 rounded-full ${sel ? 'bg-accent-ink/70' : 'bg-accent'}`} />
                  ))}
                </span>
              </button>
            )
          })}
          <button className="press grid h-14 w-6 shrink-0 place-items-center text-muted" onClick={() => setDate(addDaysKey(date, 7))} aria-label="هفتهٔ بعد">
            <ChevronLeft size={18} />
          </button>
        </div>
      </header>

      <div className="space-y-3">
        {/* جامانده‌ها */}
        {date === today && overdue.length > 0 && (
          <div className="flex items-center gap-2 rounded-2xl bg-warn-soft p-3">
            <span className="flex-1 text-sm">
              <b>{fa(overdue.length)} کار</b> از روزهای قبل مانده
            </span>
            <button
              className="press rounded-xl bg-surface px-3 py-1.5 text-sm font-bold"
              onClick={async () => {
                for (const t of overdue) await moveTask(t, today)
                toast('به امروز آمدند')
              }}
            >
              ببر امروز
            </button>
            <button
              className="press rounded-xl px-2 py-1.5 text-sm text-muted"
              onClick={async () => {
                const ids = overdue.map((t) => t.id!)
                await db.tasks.bulkUpdate(ids.map((id) => ({ key: id, changes: { status: 'dropped' as const } })))
                toast('رها شدند', { label: 'برگرداندن', run: () => db.tasks.bulkUpdate(ids.map((id) => ({ key: id, changes: { status: 'todo' as const } }))).then(() => undefined) })
              }}
            >
              رها
            </button>
          </div>
        )}

        {date === today && hour >= 18 && (
          <button className="press flex w-full items-center gap-3 rounded-2xl bg-accent-soft p-3 text-start" onClick={() => setReview(true)}>
            <Moon size={20} className="text-accent" />
            <span className="flex-1 text-sm font-semibold">فردا را بچین (یک دقیقه)</span>
            <ArrowLeft size={18} className="text-accent" />
          </button>
        )}

        <Group title="بایدها" icon={<Star size={16} className="text-warn" fill="currentColor" strokeWidth={0} />} hint={`${fa(stars.length)} از ۳`}>
          {stars.length ? (
            stars.map((t) => <Row key={t.id} t={t} cats={cats} nowMin={date === today ? nowMin : -1} onOpen={setEditing} onDone={complete} onMove={move} />)
          ) : (
            <p className="px-1 py-2 text-sm text-muted">سه کار مهم را با نگه داشتن روی تسک، ستاره بزن.</p>
          )}
        </Group>

        {timed.length > 0 && (
          <Group title="ساعت‌دار" icon={<Clock size={16} className="text-muted" />}>
            {timed.map((t) => (
              <Row key={t.id} t={t} cats={cats} nowMin={date === today ? nowMin : -1} onOpen={setEditing} onDone={complete} onMove={move} />
            ))}
          </Group>
        )}

        {(loose.length > 0 || (!stars.length && !timed.length)) && (
          <Group title="کارها">
            {loose.length ? (
              loose.map((t) => <Row key={t.id} t={t} cats={cats} nowMin={-1} onOpen={setEditing} onDone={complete} onMove={move} />)
            ) : (
              <p className="px-1 py-2 text-sm leading-7 text-muted">پایین صفحه بنویس؛ ساعت را از متن می‌فهمم، مثلاً «باشگاه ۶ عصر».</p>
            )}
          </Group>
        )}

        {tasks.length > 0 && (
          <p className="text-center text-[11px] text-muted">کشیدن به راست: انجام شد · کشیدن به چپ: فردا · نگه داشتن: ستاره</p>
        )}

        {/* نبایدها */}
        <section className="card p-3">
          <button className="press flex w-full items-center gap-2 px-1" onClick={() => setShowNots(!showNots)}>
            <ShieldOff size={16} className="text-bad" />
            <span className="flex-1 text-start font-bold">نبایدها</span>
            {plan?.mustNots.length ? <span className="tnum text-xs text-muted">{fa(plan.mustNots.filter((n) => n.done).length)}/{fa(plan.mustNots.length)} رعایت</span> : null}
            <ChevronDown size={18} className={`text-muted transition-transform ${showNots ? 'rotate-180' : ''}`} />
          </button>
          {showNots && (
            <div className="mt-1 px-1">
              {plan?.mustNots.length ? <PlanList date={date} field="mustNots" plan={plan} /> : null}
              {plan?.musts.length ? (
                <div className="mt-2">
                  <p className="text-xs text-muted">بایدهای قدیمی</p>
                  <PlanList date={date} field="musts" plan={plan} />
                </div>
              ) : null}
              {notSuggest.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {notSuggest.map((t) => (
                    <Chip key={t} onClick={() => addFromText(date, 'not', t)}>
                      + {t}
                    </Chip>
                  ))}
                </div>
              )}
              {!plan?.mustNots.length && !notSuggest.length && <p className="py-1 text-sm text-muted">پایین صفحه «🚫 نباید» را انتخاب کن و بنویس.</p>}
            </div>
          )}
        </section>

        {done.length > 0 && (
          <section>
            <button className="press flex w-full items-center gap-2 px-1 py-2 text-sm text-muted" onClick={() => setShowDone(!showDone)}>
              <Check size={16} />
              <span className="flex-1 text-start">انجام‌شده ({fa(done.length)})</span>
              <ChevronDown size={16} className={`transition-transform ${showDone ? 'rotate-180' : ''}`} />
            </button>
            {showDone && (
              <div className="card divide-y divide-line px-3">
                {done.map((t) => (
                  <button key={t.id} className="press flex w-full items-center gap-3 py-2.5 text-start" onClick={() => setTaskDone(t, false)}>
                    <span className="grid size-6 place-items-center rounded-full bg-good text-white">
                      <Check size={14} strokeWidth={3} />
                    </span>
                    <span className="flex-1 truncate text-muted line-through decoration-1">{t.title}</span>
                    <span className="text-xs text-muted">برگرداندن</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <Composer date={date} />
      <TaskSheet task={editing} onClose={() => setEditing(null)} />
      <NightReview open={review} onClose={() => setReview(false)} />
    </div>
  )
}

function Group({ title, icon, hint, children }: { title: string; icon?: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-center gap-1.5 px-1">
        {icon}
        <h3 className="text-sm font-bold">{title}</h3>
        {hint && <span className="tnum text-xs text-muted">{hint}</span>}
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  )
}

interface SwipeState {
  x: number
  y: number
  t: number
  id: number
  dx: number
  dragging: boolean
  long: boolean
  timer?: ReturnType<typeof setTimeout>
}

/** ردیف تسک با کشیدن: راست = انجام، چپ = فردا، نگه داشتن = ستاره */
function Row({ t, cats, nowMin, onOpen, onDone, onMove }: { t: Task; cats: Map<number, Category>; nowMin: number; onOpen: (t: Task) => void; onDone: (t: Task) => void; onMove: (t: Task) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const st = useRef<SwipeState | null>(null)
  const [dx, setDx] = useState(0)
  const color = taskColor(t, cats)
  const isNow = nowMin >= 0 && t.start && t.end && nowMin >= toMin(t.start) && nowMin < toMin(t.end)
  const late = nowMin >= 0 && t.start && t.end && nowMin >= toMin(t.end)
  const subs = t.subtasks.length
  const subsDone = useMemo(() => t.subtasks.filter((s) => s.done).length, [t.subtasks])

  const down = (e: React.PointerEvent) => {
    if (st.current) return
    const s: SwipeState = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId, dx: 0, dragging: false, long: false }
    s.timer = setTimeout(() => {
      if (st.current !== s || s.dragging) return
      s.long = true
      toggleStar(t)
      pop(el.current)
    }, 480)
    st.current = s
  }
  const moveP = (e: React.PointerEvent) => {
    const s = st.current
    if (!s || s.id !== e.pointerId) return
    const ddx = e.clientX - s.x
    const ddy = e.clientY - s.y
    if (!s.dragging) {
      if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) {
        clearTimeout(s.timer)
        st.current = null
        setDx(0)
        return
      }
      if (Math.abs(ddx) > 10) {
        s.dragging = true
        clearTimeout(s.timer)
        try {
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        } catch {
          /* اختیاری */
        }
      }
    }
    if (s.dragging) {
      // اصطکاک بعد از آستانه
      const lim = 140
      const v = Math.abs(ddx) > lim ? Math.sign(ddx) * (lim + (Math.abs(ddx) - lim) * 0.3) : ddx
      s.dx = v
      setDx(v)
    }
  }
  const up = () => {
    const s = st.current
    st.current = null
    if (!s) return
    clearTimeout(s.timer)
    if (s.long) return setDx(0)
    if (!s.dragging) {
      setDx(0)
      if (Date.now() - s.t < 480) onOpen(t)
      return
    }
    const vel = Math.abs(s.dx) / Math.max(1, Date.now() - s.t)
    const go = Math.abs(s.dx) > 90 || vel > 0.6
    setDx(0)
    if (go) (s.dx > 0 ? onDone : onMove)(t)
  }

  const reveal = Math.min(1, Math.abs(dx) / 90)
  return (
    <div className="relative overflow-hidden rounded-[18px]">
      {dx !== 0 && (
        <div className={`absolute inset-0 flex items-center px-5 ${dx > 0 ? 'justify-start bg-good' : 'justify-end bg-warn'}`} style={{ opacity: 0.35 + reveal * 0.65 }}>
          <span className="flex items-center gap-1.5 text-sm font-bold text-white" style={{ transform: `scale(${0.8 + reveal * 0.2})` }}>
            {dx > 0 ? (
              <>
                <Check size={18} strokeWidth={3} /> انجام شد
              </>
            ) : (
              <>
                {t.recurId ? 'رد امروز' : 'فردا'} <ArrowLeft size={18} />
              </>
            )}
          </span>
        </div>
      )}
      <div
        ref={el}
        className="card relative flex min-h-[60px] cursor-pointer touch-pan-y items-center gap-3 px-3 py-2.5 select-none"
        style={{ transform: `translateX(${dx}px)`, transition: st.current?.dragging ? 'none' : 'transform 260ms var(--ease-out)', borderRadius: 18, WebkitTouchCallout: 'none' }}
        onPointerDown={down}
        onPointerMove={moveP}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button
          className="press grid size-8 shrink-0 place-items-center rounded-full border-2"
          style={{ borderColor: color }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onDone(t)
          }}
          aria-label="انجام شد"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {t.priority === 1 && <span className="me-1 text-bad">!</span>}
            {t.title}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {t.start && !t.allDay && (
              <span className={`tnum inline-flex items-center gap-1 ${isNow ? 'font-bold text-accent' : late ? 'text-warn' : ''}`}>
                <Clock size={11} />
                {faTime(t.start)}–{faTime(t.end)}
                {isNow && ' · الان'}
              </span>
            )}
            {subs > 0 && <span className="tnum">{fa(subsDone)}/{fa(subs)}</span>}
            {t.recurId && <Repeat size={11} />}
            {t.postponed > 0 && <span className="text-warn">{fa(t.postponed)} بار عقب افتاده</span>}
          </p>
        </div>
        {t.star ? <Star size={18} className="shrink-0 text-warn" fill="currentColor" strokeWidth={0} /> : <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: color }} />}
      </div>
    </div>
  )
}

export { savePlan }
