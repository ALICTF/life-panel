import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Tags } from 'lucide-react'
import { db } from '../db/db'
import type { Transaction } from '../db/types'
import { addDaysKey, jDayMonth, todayKey } from '../lib/date'
import { fa, num } from '../lib/format'
import { suggestCategory } from '../lib/catsuggest'
import { haptic } from '../lib/anim'
import { Button, Chip } from '../ui/kit'
import { Sheet } from '../ui/Sheet'
import { toast } from '../ui/Toast'

/** تراکنش‌های بدون دسته (معمولاً از پیامک) با دسته‌بندی یک‌لمسی */
export function UncatFix() {
  const from = addDaysKey(todayKey(), -45)
  const data = useLiveQuery(async () => {
    const recent = await db.transactions.where('date').aboveOrEqual(addDaysKey(todayKey(), -150)).toArray()
    const cats = await db.categories.toArray()
    const list = recent.filter((t) => t.date >= from && (t.type === 'expense' || t.type === 'income') && t.categoryId === undefined).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
    return { list, recent, cats }
  }, [from])
  const [open, setOpen] = useState(false)
  const rows = useMemo(
    () => (data ? data.list.map((t) => ({ t, s: suggestCategory({ amount: t.amount, time: t.time, note: t.note, kind: t.type as 'expense' | 'income' }, data.recent, data.cats) })) : []),
    [data],
  )
  if (!data || !rows.length) return null
  const top = data.cats.filter((c) => c.parentId === undefined).sort((a, b) => a.order - b.order)
  const withSuggestion = rows.filter((r) => r.s !== undefined)
  const assign = async (t: Transaction, categoryId: number) => {
    await db.transactions.update(t.id!, { categoryId })
    haptic()
  }

  return (
    <>
      <button className="attn-item press mb-3 flex w-full items-center gap-3 rounded-2xl bg-warn-soft p-3 text-start" onClick={() => setOpen(true)}>
        <Tags size={20} className="shrink-0 text-warn" />
        <span className="flex-1 text-sm leading-6">
          <b>{fa(rows.length)} تراکنش</b> بدون دسته است؛ گزارش‌ها و سهم روزانه دقیق نیستند.
        </span>
        <span className="text-sm font-bold text-warn">دسته‌بندی</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} full title="دسته‌بندی سریع">
        {withSuggestion.length > 0 && (
          <Button
            block
            className="mb-3"
            onClick={async () => {
              for (const r of withSuggestion) await assign(r.t, r.s!)
              toast(`${fa(withSuggestion.length)} تراکنش دسته‌بندی شد`)
            }}
          >
            پذیرفتن همهٔ پیشنهادها ({fa(withSuggestion.length)})
          </Button>
        )}
        <div className="space-y-2.5">
          {rows.map(({ t, s }) => {
            const list = top.filter((c) => c.kind === t.type)
            const ordered = s !== undefined ? [...list.filter((c) => c.id === s), ...list.filter((c) => c.id !== s)] : list
            return (
              <div key={t.id} className="rounded-2xl bg-surface-2 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`tnum font-bold ${t.type === 'income' ? 'text-good' : ''}`}>
                    {t.type === 'income' ? '+' : '−'}
                    {num(t.amount)}
                  </span>
                  <span className="truncate text-xs text-muted">
                    {jDayMonth(t.date)} · {fa(t.time)}
                    {t.note ? ` · ${t.note}` : ''}
                  </span>
                </div>
                <div className="no-scrollbar -mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3">
                  {ordered.map((c) => (
                    <Chip key={c.id} active={c.id === s} color={c.color} onClick={() => assign(t, c.id!)}>
                      {c.icon} {c.name}
                      {c.id === s && ' ✓'}
                    </Chip>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </Sheet>
    </>
  )
}
