import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ClipboardPaste, MessageSquareText, Plus } from 'lucide-react'
import { db, getSetting, PALETTE, setSetting } from '../db/db'
import type { Transaction } from '../db/types'
import { guessCategory, parseSms, type SmsTx } from '../lib/sms'
import { balances } from '../lib/money'
import { addDaysKey, jDayMonth, nowTime, todayKey } from '../lib/date'
import { suggestCategory } from '../lib/catsuggest'
import { fa, num, shortMoney, toman, uid } from '../lib/format'
import { haptic } from '../lib/anim'
import { Button, Chip, Label } from '../ui/kit'
import { Sheet } from '../ui/Sheet'
import { toast } from '../ui/Toast'

interface Row {
  tx: SmsTx
  include: boolean
  dup?: 'exact' | 'similar'
  categoryId?: number
  debtId?: number
  feel?: 'need' | 'impulse'
  note?: string
  suggested?: boolean
}

/** موجودی اولیهٔ حساب تازه، طوری که بعد از ثبت این پیامک‌ها موجودی دقیقاً با بانک یکی شود */
function initialFor(rows: Row[]) {
  const first = rows.find((r) => r.tx.balance !== undefined)?.tx
  if (!first) return 0
  const effect = (t: SmsTx) => (t.kind === 'expense' ? t.amount + (t.rounded || 0) : -t.amount)
  const idx = rows.findIndex((r) => r.tx === first)
  return rows.slice(0, idx).reduce((s, r) => s + effect(r.tx), first.balance! + effect(first))
}

export function SmsImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  // -1 یعنی «حساب جدید برای این بانک» که هنگام ثبت ساخته می‌شود
  const [accountId, setAccountId] = useState<number | undefined>()
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [after, setAfter] = useState<{ accountId: number; smsBalance: number; appBalance: number } | null>(null)
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').filter((a) => !a.archived).toArray(), []) || []
  const cats = useLiveQuery(() => db.categories.orderBy('order').toArray(), []) || []
  const debts = useLiveQuery(() => db.debts.where('status').equals('open').toArray(), []) || []

  const reset = () => {
    setText('')
    setRows(null)
    setAfter(null)
  }

  const analyse = async (src: string) => {
    const list = parseSms(src)
    if (!list.length) {
      toast('پیامکی با مبلغ پیدا نشد')
      return
    }
    const txs = await db.transactions.where('date').between(list[0].date, list[list.length - 1].date, true, true).toArray()
    const history = await db.transactions.where('date').aboveOrEqual(addDaysKey(todayKey(), -120)).toArray()
    const linked = new Set(txs.filter((t) => t.debtId).map((t) => t.debtId))
    const map = await getSetting<Record<string, number>>('smsBanks', {})
    const bank = list.find((x) => x.bank)?.bank
    const byCard = list.find((x) => x.card) && accounts.find((a) => a.last4 && a.last4 === list.find((x) => x.card)?.card)
    const known = (bank && map[bank] && accounts.some((a) => a.id === map[bank]) ? map[bank] : undefined) || byCard?.id || accounts.find((a) => bank && a.name.includes(bank))?.id
    // پیامک بانک نباید به «کیف پول نقد» برود؛ اگر حساب این بانک نیست، ساختنش پیش‌فرض است
    setAccountId(known ?? (bank ? -1 : accounts.find((a) => a.kind !== 'cash')?.id ?? accounts[0]?.id))
    const usedDebts = new Set<number>()
    const remaining = (d: (typeof debts)[number]) => d.amount - d.payments.reduce((a, x) => a + x.amount, 0)
    setRows(
      list.map((tx) => {
        const exact = txs.some((t) => t.tags?.includes(tx.key))
        const similar = !exact && txs.some((t) => t.date === tx.date && t.amount === tx.amount && (t.type === tx.kind || t.type === 'debt'))
        // واریزی که با یک قرض باز هم‌مبلغ است، پیش‌فرض «قرض» می‌شود
        const debt =
          tx.kind === 'income'
            ? debts.find((d) => !usedDebts.has(d.id!) && ((d.dir === 'borrowed' && d.amount === tx.amount && !linked.has(d.id)) || (d.dir === 'lent' && remaining(d) === tx.amount)))
            : // برداشتی که با ماندهٔ یک بدهی برابر است، پیش‌فرض «پرداخت بدهی» می‌شود
              debts.find((d) => !usedDebts.has(d.id!) && d.dir === 'borrowed' && remaining(d) === tx.amount)
        if (debt) usedDebts.add(debt.id!)
        // دسته: اول از متن پیامک، بعد از روی خریدهای مشابه قبلی
        const fromText = guessCategory(tx, cats)
        const fromHistory = fromText ?? suggestCategory({ amount: tx.amount, time: tx.time, note: tx.purpose, kind: tx.kind }, history, cats)
        return { tx, include: !exact && !similar, dup: exact ? 'exact' : similar ? 'similar' : undefined, categoryId: fromHistory, suggested: fromText === undefined && fromHistory !== undefined, debtId: debt?.id }
      }),
    )
  }

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText()
      if (t.trim()) {
        setText(t)
        analyse(t)
        return
      }
    } catch {
      /* دسترسی به کلیپ‌بورد داده نشد؛ کاربر دستی paste می‌کند */
    }
    toast('متن پیامک را در کادر paste کن')
  }

  const chosen = rows?.filter((r) => r.include) || []
  const acc = accountId
  const save = async () => {
    // دو بار زدن دکمه نباید تراکنش‌ها را دو بار ثبت کند
    if (!rows || !acc || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      await doSave(rows, acc)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  const doSave = async (rows: Row[], acc: number) => {
    const bank = rows.find((r) => r.tx.bank)?.tx.bank
    let accountId = acc!
    if (accountId === -1) accountId = await db.accounts.add({ name: bank || 'کارت بانکی', kind: 'card', bank, color: PALETTE[2], initial: initialFor(rows), archived: false, order: accounts.length })
    if (bank) await setSetting('smsBanks', { ...(await getSetting<Record<string, number>>('smsBanks', {})), [bank]: accountId })
    let jar: number | undefined
    let added = 0
    for (const r of chosen) {
      const t = r.tx
      // اگر این پیامک همین حالا (یا قبلاً) ثبت شده، دوباره ثبت نمی‌شود
      if (await db.transactions.where('date').equals(t.date).filter((x) => !!x.tags?.includes(t.key)).count()) continue
      added++
      const base: Omit<Transaction, 'type' | 'amount'> = {
        accountId,
        date: t.date,
        time: t.time,
        tags: [t.key],
        note: [r.note?.trim(), t.purpose, t.rounded ? `${num(t.rounded)} تومان رند شد` : ''].filter(Boolean).join(' · ') || undefined,
        createdAt: Date.now(),
      }
      const d = r.debtId ? debts.find((x) => x.id === r.debtId) : undefined
      if (d && d.dir === 'borrowed' && t.kind === 'income') {
        await db.transactions.add({ ...base, type: 'debt', amount: t.amount, debtId: d.id, note: `قرض از ${d.person}` })
        await db.debts.update(d.id!, { accountId })
      } else if (d) {
        // پرداخت بدهی یا دریافت طلب
        const payments = [...d.payments, { id: uid(), amount: t.amount, date: t.date, accountId }]
        const rem = d.amount - payments.reduce((a, x) => a + x.amount, 0)
        await db.debts.update(d.id!, { payments, status: rem <= 0 ? 'closed' : 'open' })
        await db.transactions.add({ ...base, type: 'debt', amount: d.dir === 'borrowed' ? -t.amount : t.amount, debtId: d.id, note: `${d.dir === 'borrowed' ? 'پرداخت بدهی به' : 'دریافت طلب از'} ${d.person}` })
      } else await db.transactions.add({ ...base, type: t.kind, amount: t.amount, categoryId: r.categoryId, feel: r.feel })
      // مبلغ رند شدهٔ بلو هم از حساب بیرون می‌رود و به قلک پس‌انداز می‌نشیند
      if (t.rounded && t.kind === 'expense') {
        if (jar === undefined) {
          const name = `قلک رند ${bank || ''}`.trim()
          jar = (await db.accounts.filter((a) => a.name === name).first())?.id ?? (await db.accounts.add({ name, kind: 'saving', bank, color: PALETTE[1], initial: 0, archived: false, order: accounts.length + 1 }))
        }
        await db.transactions.add({ ...base, type: 'transfer', amount: t.rounded, toAccountId: jar, tags: [`${t.key}:round`], note: 'رند خرید' })
      }
    }
    haptic()
    toast(added === chosen.length ? `${fa(added)} تراکنش ثبت شد` : `${fa(added)} تراکنش ثبت شد؛ ${fa(chosen.length - added)} تا از قبل بود`)
    // مقایسهٔ موجودی پیامک با موجودی برنامه
    const last = [...rows].reverse().find((r) => r.tx.balance !== undefined)
    if (last) {
      const accs = await db.accounts.toArray()
      const all = await db.transactions.toArray()
      const app = balances(accs, all).get(accountId) ?? 0
      // اختلاف کمتر از ۵۰ تومان از گرد کردن ریال به تومان است
      if (Math.abs(app - last.tx.balance!) >= 50) {
        setAfter({ accountId, smsBalance: last.tx.balance!, appBalance: app })
        setRows(null)
        return
      }
    }
    reset()
    onClose()
  }

  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs!.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const expenseCats = useMemo(() => cats.filter((c) => c.kind === 'expense' && c.parentId === undefined), [cats])
  const incomeCats = useMemo(() => cats.filter((c) => c.kind === 'income' && c.parentId === undefined), [cats])
  const bankName = rows?.find((r) => r.tx.bank)?.tx.bank

  return (
    <Sheet
      open={open}
      onClose={() => {
        reset()
        onClose()
      }}
      full={!!rows}
      title="ثبت از روی پیامک بانک"
      footer={
        rows ? (
          <Button block disabled={!chosen.length || !accountId || saving} onClick={save}>
            ثبت {fa(chosen.length)} تراکنش
          </Button>
        ) : after ? undefined : (
          <Button block disabled={!text.trim()} onClick={() => analyse(text)}>
            خواندن پیامک‌ها
          </Button>
        )
      }
    >
      {after ? (
        <div className="py-2 text-sm leading-7">
          <p>
            طبق آخرین پیامک، موجودی <b className="tnum">{toman(after.smsBalance)}</b> است، ولی در برنامه <b className="tnum">{after.appBalance < 0 ? 'منفی ' : ''}{toman(after.appBalance)}</b> ثبت شده. احتمالاً چند تراکنش قدیمی‌تر ثبت نشده‌اند.
          </p>
          <Button
            block
            className="mt-4"
            onClick={async () => {
              await db.transactions.add({ type: 'adjust', amount: after.smsBalance - after.appBalance, accountId: after.accountId, date: todayKey(), time: nowTime(), tags: [], note: 'تطبیق با پیامک بانک', createdAt: Date.now() })
              toast('موجودی با پیامک یکی شد')
              reset()
              onClose()
            }}
          >
            موجودی را با پیامک یکی کن
          </Button>
          <Button variant="ghost" block className="mt-1" onClick={() => { reset(); onClose() }}>
            فعلاً نه
          </Button>
        </div>
      ) : !rows ? (
        <div>
          <p className="text-sm leading-7 text-muted">پیامک‌های بانک را کپی کن (یکی یا چندتا با هم). مبلغ، نوع، ساعت، تاریخ و موجودی خودکار خوانده می‌شود.</p>
          <Button variant="soft" block className="mt-3" onClick={paste}>
            <ClipboardPaste size={18} /> چسباندن از کلیپ‌بورد
          </Button>
          <textarea className="field mt-3 min-h-40 text-sm leading-7" dir="rtl" placeholder="یا اینجا paste کن…" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      ) : (
        <div>
          <Label hint={bankName ? `از این به بعد پیامک‌های «${bankName}» خودکار به همین حساب می‌روند` : undefined}>حساب</Label>
          <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
            {accounts.map((a) => (
              <Chip key={a.id} active={accountId === a.id} color={a.color} onClick={() => setAccountId(a.id)}>
                {a.name}
              </Chip>
            ))}
            {bankName && !accounts.some((a) => a.name.includes(bankName)) && (
              <Chip
                active={accountId === -1}
                color={PALETTE[2]}
                onClick={() => setAccountId(-1)}
              >
                <Plus size={14} /> حساب «{bankName}»
              </Chip>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {rows.map((r, i) => {
              const t = r.tx
              const list = t.kind === 'expense' ? expenseCats : incomeCats
              const cands = t.kind === 'income' ? debts : debts.filter((d) => d.dir === 'borrowed')
              return (
                <div key={t.key} className={`rounded-2xl p-3 transition-opacity ${r.include ? 'bg-surface-2' : 'bg-surface-2/50 opacity-60'}`}>
                  <div className="flex items-center gap-3">
                    <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} aria-label="ثبت این مورد" />
                    <div className="min-w-0 flex-1">
                      <p className={`tnum font-bold ${t.kind === 'income' ? 'text-good' : ''}`}>
                        {t.kind === 'income' ? '+' : '−'}
                        {num(t.amount)} <span className="text-xs font-normal text-muted">تومان</span>
                      </p>
                      <p className="truncate text-xs text-muted">
                        {jDayMonth(t.date)} · {fa(t.time)}
                        {t.title && ` · ${t.title}`}
                        {t.balance !== undefined && ` · موجودی ${shortMoney(t.balance)}`}
                      </p>
                    </div>
                  </div>
                  {r.include && r.suggested && <p className="mt-1.5 text-xs text-accent">دسته از روی خریدهای مشابه قبلی پیشنهاد شد</p>}
                  {r.dup && <p className="mt-1.5 text-xs text-warn">{r.dup === 'exact' ? 'قبلاً از پیامک ثبت شده' : 'احتمالاً قبلاً دستی ثبت کرده‌ای (همان روز و همان مبلغ)'}</p>}
                  {r.include && (
                    <div className="no-scrollbar -mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3">
                      {cands.map((d) => (
                        <Chip key={d.id} active={r.debtId === d.id} onClick={() => set(i, { debtId: r.debtId === d.id ? undefined : d.id, categoryId: undefined })}>
                          🤝 {t.kind === 'expense' ? `پرداخت بدهی به ${d.person}` : d.dir === 'borrowed' ? `قرض از ${d.person}` : `دریافت طلب از ${d.person}`}
                        </Chip>
                      ))}
                      {list.map((c) => (
                        <Chip key={c.id} active={!r.debtId && r.categoryId === c.id} color={c.color} onClick={() => set(i, { categoryId: c.id, debtId: undefined })}>
                          {c.icon} {c.name}
                        </Chip>
                      ))}
                    </div>
                  )}
                  {r.include && !r.debtId && (
                    <input
                      className="field mt-2 h-10 bg-surface py-0 text-sm"
                      placeholder={t.kind === 'expense' ? 'بابت چی بود؟ (اختیاری)؛ مثلاً قهوه' : 'از کجا بود؟ (اختیاری)'}
                      value={r.note || ''}
                      onChange={(e) => set(i, { note: e.target.value })}
                    />
                  )}
                  {r.include && t.kind === 'expense' && (
                    <div className="mt-1.5 flex gap-1.5">
                      {(['need', 'impulse'] as const).map((f) => (
                        <button key={f} className={`press rounded-full px-2.5 py-1 text-xs ${r.feel === f ? 'bg-ink text-bg' : 'text-muted'}`} onClick={() => set(i, { feel: r.feel === f ? undefined : f })}>
                          {f === 'need' ? 'ضروری' : 'هیجانی'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Sheet>
  )
}

export function SmsButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="press grid size-10 place-items-center rounded-full bg-surface-2" onClick={onClick} aria-label="ثبت از روی پیامک بانک">
      <MessageSquareText size={19} />
    </button>
  )
}
