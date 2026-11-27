import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { setSetting } from '../db/db'
import { getPlan, loadAllowance, suggestPlan, type MoneyPlan } from '../lib/moneyplan'
import { fa, num, shortMoney, toman } from '../lib/format'
import { Button, Chip, Label, MoneyInput, Progress } from '../ui/kit'
import { Sheet } from '../ui/Sheet'
import { toast } from '../ui/Toast'

/** کارت «امروز چقدر می‌توانم خرج کنم» (در صفحهٔ مالی و صفحهٔ امروز) */
export function AllowanceCard({ compact }: { compact?: boolean }) {
  const data = useLiveQuery(() => loadAllowance(), [])
  const [open, setOpen] = useState(false)
  if (data === undefined) return null
  if (!data)
    return compact ? null : (
      <button className="press card mb-3 flex w-full items-center gap-3 p-4 text-start" onClick={() => setOpen(true)}>
        <span className="text-2xl">🧭</span>
        <span className="flex-1">
          <span className="block font-bold">برنامهٔ مالی ماه</span>
          <span className="block text-xs leading-6 text-muted">درآمد، بازپرداخت بدهی و هزینه‌های ثابت را بگو تا هر روز بگویم چقدر می‌توانی خرج کنی.</span>
        </span>
        <PlanSheet open={open} onClose={() => setOpen(false)} />
      </button>
    )
  const { a } = data
  const over = a.leftToday < 0
  const coffeeOver = a.coffeeCap !== undefined && a.coffeeWeek > a.coffeeCap
  return (
    <div className={compact ? '' : 'card mb-3 p-4'}>
      <button className="press block w-full text-start" onClick={() => setOpen(true)}>
        <p className="text-xs text-muted">{over ? 'امروز از سهمت بیشتر خرج کردی' : 'امروز هنوز می‌توانی خرج کنی'}</p>
        <p className={`tnum text-2xl font-extrabold ${over ? 'text-bad' : 'text-good'}`}>
          {over && '−'}
          {num(Math.abs(a.leftToday))} <span className="text-sm font-medium text-muted">تومان</span>
        </p>
        <Progress value={a.allowanceToday ? a.spentToday / a.allowanceToday : 1} color={over ? 'var(--bad)' : undefined} className="mt-2" />
        <p className="mt-1.5 text-xs text-muted">
          سهم امروز {shortMoney(a.allowanceToday)} · {fa(a.daysLeft)} روز تا آخر ماه
        </p>
        {a.coffeeCap !== undefined && (
          <p className={`mt-1 text-xs ${coffeeOver ? 'text-bad' : 'text-muted'}`}>
            ☕ قهوهٔ این هفته {shortMoney(a.coffeeWeek)} از {shortMoney(a.coffeeCap)}
            {coffeeOver ? ' (از سقف گذشتی)' : ''}
          </p>
        )}
      </button>
      <PlanSheet open={open} onClose={() => setOpen(false)} />
      {compact && <div className="my-3 h-px bg-line" />}
    </div>
  )
}

function PlanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [p, setP] = useState<MoneyPlan | null>(null)
  useEffect(() => {
    if (!open) return
    getPlan().then(async (x) => setP(x || (await suggestPlan())))
  }, [open])
  const spendable = p ? Math.max(0, p.income - p.repay - p.fixed) : 0
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="برنامهٔ مالی ماه"
      footer={
        <Button
          block
          disabled={!p?.income}
          onClick={async () => {
            await setSetting('moneyPlan', p)
            toast('برنامهٔ ماه ذخیره شد')
            onClose()
          }}
        >
          ذخیره
        </Button>
      }
    >
      {p && (
        <div onClick={(e) => e.stopPropagation()}>
          <Label hint="پیشنهاد از روی درآمدهای ثبت‌شده">درآمد ماهانه</Label>
          <MoneyInput value={p.income} onChange={(income) => setP({ ...p, income })} />
          <Label hint="قبل از خرج کنار گذاشته می‌شود">بازپرداخت بدهی در ماه</Label>
          <MoneyInput value={p.repay} onChange={(repay) => setP({ ...p, repay })} />
          <div className="mt-2 flex gap-2">
            {[0.1, 0.2, 0.3].map((r) => (
              <Chip key={r} onClick={() => setP({ ...p, repay: Math.round((p.income * r) / 100000) * 100000 })}>
                {fa(r * 100)}٪ درآمد
              </Chip>
            ))}
          </div>
          <Label hint="اجاره، قبوض، اینترنت، اقساط">هزینه‌های ثابت ماه</Label>
          <MoneyInput value={p.fixed} onChange={(fixed) => setP({ ...p, fixed })} />
          <Label>سقف هفتگی قهوه و کافه</Label>
          <div className="flex flex-wrap gap-2">
            {[300000, 500000, 700000, 1000000].map((c) => (
              <Chip key={c} active={p.coffeeWeek === c} onClick={() => setP({ ...p, coffeeWeek: c })}>
                {shortMoney(c)}
              </Chip>
            ))}
            <Chip active={p.coffeeWeek === undefined} onClick={() => setP({ ...p, coffeeWeek: undefined })}>
              بدون سقف
            </Chip>
          </div>
          <div className="mt-4 rounded-2xl bg-surface-2 p-3 text-sm leading-7">
            قابل خرج در ماه: <b className="tnum">{toman(spendable)}</b>
            <br />
            یعنی حدود <b className="tnum">{shortMoney(Math.floor(spendable / 30))}</b> تومان در روز.
          </div>
        </div>
      )}
    </Sheet>
  )
}

