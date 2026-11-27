import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Line } from 'react-chartjs-2'
import { Printer } from 'lucide-react'
import { db, getSetting, setSetting } from '../db/db'
import { addDaysKey, diffDays, jDayMonth, jLong, rangeKeys, todayKey, toMin } from '../lib/date'
import { fa, num, pct } from '../lib/format'
import { baseOptions } from '../lib/chart'
import { Button, PageHeader, Segmented } from '../ui/kit'

/** گزارش قابل چاپ برای پزشک (در اندروید: چاپ ← ذخیره به PDF) */
export default function Report() {
  const [days, setDays] = useState<'30' | '60' | '90'>('30')
  const to = todayKey()
  const from = addDaysKey(to, -Number(days) + 1)
  const data = useLiveQuery(async () => {
    const [health, meds, medLogs, workouts] = await Promise.all([
      db.health.where('date').between(from, to, true, true).toArray(),
      db.meds.toArray(),
      db.medLogs.where('date').between(from, to, true, true).toArray(),
      db.workouts.where('date').between(from, to, true, true).toArray(),
    ])
    return { health, meds, medLogs, workouts }
  }, [from, to])
  const [notes, setNotes] = useState('')
  useEffect(() => {
    getSetting<string>('doctorNotes', '').then(setNotes)
  }, [])

  if (!data) return null
  const keys = rangeKeys(from, to)
  const byDay = new Map(data.health.map((h) => [h.date, h]))
  const w = data.health.filter((h) => h.weight).sort((a, b) => a.date.localeCompare(b.date))
  const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : undefined)
  const mood = avg(data.health.filter((h) => h.mood).map((h) => h.mood!))
  const energy = avg(data.health.filter((h) => h.energy).map((h) => h.energy!))
  const sleep = avg(data.health.filter((h) => h.sleep).map((h) => h.sleep!))
  const waist = data.health.filter((h) => h.waist).sort((a, b) => a.date.localeCompare(b.date))
  const opt = baseOptions()
  const labels = keys.map((k) => jDayMonth(k))

  return (
    <div className="report">
      <div className="no-print">
        <PageHeader title="گزارش برای پزشک" back action={<Button className="h-10 px-3 text-sm" onClick={() => window.print()}><Printer size={16} /> چاپ / PDF</Button>} />
        <Segmented className="mb-3" value={days} onChange={setDays} options={[{ value: '30', label: '۳۰ روز' }, { value: '60', label: '۶۰ روز' }, { value: '90', label: '۹۰ روز' }]} />
        <p className="mb-3 text-xs leading-6 text-muted">برای PDF: «چاپ» را بزن و در صفحهٔ چاپ، «ذخیره به‌صورت PDF» را انتخاب کن. عادت‌ها و مسائل مالی در این گزارش نیستند.</p>
      </div>

      <h1 className="text-xl font-extrabold">گزارش سلامت</h1>
      <p className="mb-4 text-sm text-muted">{jLong(from)} تا {jLong(to)}</p>

      <Section title="وزن">
        {w.length ? (
          <>
            <p className="text-sm leading-7">
              از <b className="tnum">{fa(w[0].weight!)}</b> به <b className="tnum">{fa(w[w.length - 1].weight!)}</b> کیلوگرم ({fa((w[w.length - 1].weight! - w[0].weight!).toFixed(1))} کیلو در {fa(Math.max(1, diffDays(w[w.length - 1].date, w[0].date)))} روز)
              {waist.length >= 1 && <> · دور کمر <b className="tnum">{fa(waist[waist.length - 1].waist!)}</b> سانتی‌متر{waist.length > 1 && ` (${fa((waist[waist.length - 1].waist! - waist[0].waist!).toFixed(1))})`}</>}
            </p>
            <div className="mt-2 h-44">
              <Line data={{ labels, datasets: [{ label: 'وزن', data: keys.map((k) => byDay.get(k)?.weight ?? null), borderColor: '#0d9488', pointRadius: 2, spanGaps: true, tension: 0.3 }] }} options={{ ...opt, animation: false }} />
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">ثبتی نیست.</p>
        )}
      </Section>

      <Section title="حال، انرژی و خواب (از ۵ و ساعت)">
        <div className="grid grid-cols-3 gap-2 text-center text-sm">
          <Box label="میانگین حال" value={mood !== undefined ? `${fa(mood.toFixed(1))} از ۵` : '—'} />
          <Box label="میانگین انرژی" value={energy !== undefined ? `${fa(energy.toFixed(1))} از ۵` : '—'} />
          <Box label="میانگین خواب" value={sleep !== undefined ? `${fa(sleep.toFixed(1))} ساعت` : '—'} />
        </div>
        <div className="mt-2 h-40">
          <Line
            data={{
              labels,
              datasets: [
                { label: 'حال', data: keys.map((k) => byDay.get(k)?.mood ?? null), borderColor: '#ec4899', pointRadius: 2, spanGaps: true },
                { label: 'خواب', data: keys.map((k) => byDay.get(k)?.sleep ?? null), borderColor: '#4f46e5', pointRadius: 2, spanGaps: true },
              ],
            }}
            options={{ ...opt, animation: false, plugins: { ...opt.plugins, legend: { display: true, labels: { boxWidth: 10 } } } }}
          />
        </div>
      </Section>

      <Section title="داروها">
        {data.meds.filter((m) => m.active).length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th className="py-1 text-start font-normal">دارو</th>
                <th className="py-1 text-start font-normal">نوبت‌ها</th>
                <th className="py-1 text-start font-normal">مصرف ثبت‌شده</th>
                <th className="py-1 text-start font-normal">سر وقت (±۱ ساعت)</th>
              </tr>
            </thead>
            <tbody>
              {data.meds
                .filter((m) => m.active)
                .map((m) => {
                  const logs = data.medLogs.filter((l) => l.medId === m.id)
                  const first = logs.map((l) => l.date).sort()[0]
                  const span = first ? diffDays(to, first) + 1 : 0
                  const expected = span * m.times.length
                  const onTime = logs.filter((l) => {
                    const d = new Date(l.at)
                    return Math.abs(d.getHours() * 60 + d.getMinutes() - toMin(m.times[l.dose] || '00:00')) <= 60
                  }).length
                  return (
                    <tr key={m.id} className="border-t border-line">
                      <td className="py-1.5">{m.name}</td>
                      <td className="tnum py-1.5">{m.times.map((t) => fa(t)).join('، ')}</td>
                      <td className="tnum py-1.5">{expected ? `${fa(logs.length)} از ${fa(expected)} (${pct(Math.min(1, logs.length / expected))})` : '—'}</td>
                      <td className="tnum py-1.5">{logs.length ? pct(onTime / logs.length) : '—'}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted">دارویی ثبت نشده.</p>
        )}
      </Section>

      <Section title="فعالیت بدنی">
        <div className="grid grid-cols-3 gap-2 text-center text-sm">
          <Box label="جلسه‌های ورزش" value={fa(data.workouts.length)} />
          <Box label="مجموع دقیقه" value={num(data.workouts.reduce((s, x) => s + x.minutes, 0))} />
          <Box label="میانگین PAI روزانه" value={(() => { const p = data.health.filter((h) => h.pai !== undefined); return p.length ? num(p.reduce((s, h) => s + h.pai!, 0) / p.length, 1) : '—' })()} />
        </div>
      </Section>

      <Section title="یادداشت و سؤال برای پزشک">
        <textarea
          className="field no-print min-h-28 text-sm leading-7"
          placeholder="مثلاً عوارضی که دیدم، سؤال دربارهٔ دوز…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => setSetting('doctorNotes', notes)}
        />
        <p className="print-only whitespace-pre-wrap text-sm leading-7">{notes || '—'}</p>
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card mb-3 p-4">
      <h2 className="mb-2 font-bold">{title}</h2>
      {children}
    </section>
  )
}

function Box({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 p-2">
      <p className="text-xs text-muted">{label}</p>
      <p className="tnum font-bold">{value}</p>
    </div>
  )
}
