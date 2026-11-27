import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, Trash2 } from 'lucide-react'
import { db } from '../db/db'
import type { Photo } from '../db/types'
import { jDayMonth, todayKey } from '../lib/date'
import { fa } from '../lib/format'
import { haptic } from '../lib/anim'
import { Button, Card, NumberField } from '../ui/kit'
import { Sheet } from '../ui/Sheet'
import { toast } from '../ui/Toast'
import { saveHealth } from './health-shared'

/** فشرده کردن عکس تا عرض ۱۰۸۰ پیکسل */
async function compress(file: File): Promise<Blob> {
  const img = await createImageBitmap(file)
  const scale = Math.min(1, 1080 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * scale)
  c.height = Math.round(img.height * scale)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.8))
}

function useUrl(blob?: Blob) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : undefined), [blob])
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
  return url
}

function Thumb({ p, onOpen }: { p: Photo; onOpen: () => void }) {
  const url = useUrl(p.blob)
  return (
    <button className="press relative aspect-[3/4] overflow-hidden rounded-xl bg-surface-2" onClick={onOpen}>
      {url && <img src={url} alt="" className="size-full object-cover" />}
      <span className="absolute inset-x-0 bottom-0 bg-black/45 px-1 py-0.5 text-[10px] text-white">
        {jDayMonth(p.date)}
        {p.weight ? ` · ${fa(p.weight)}` : ''}
      </span>
    </button>
  )
}

/** دور کمر و عکس پیشرفت */
export function BodyCard() {
  const today = todayKey()
  const entries = useLiveQuery(() => db.health.orderBy('date').filter((h) => !!h.waist).toArray(), []) || []
  const todayEntry = useLiveQuery(() => db.health.get(today), [today])
  const photos = useLiveQuery(() => db.photos.orderBy('date').toArray(), []) || []
  const input = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<Photo | null>(null)
  const [compare, setCompare] = useState(false)
  const first = entries[0]
  const last = entries[entries.length - 1]

  return (
    <Card title="دور کمر و عکس پیشرفت">
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <p className="mb-1 text-xs text-muted">دور کمر امروز (هفته‌ای یک بار کافی است)</p>
          <NumberField
            value={todayEntry?.waist}
            placeholder={last ? fa(last.waist!) : 'مثلاً ۱۱۸'}
            suffix="سانتی‌متر"
            onChange={(v) => {
              if (v !== undefined && v > 40 && v < 250) saveHealth({ waist: Math.round(v * 10) / 10 }).then(() => haptic())
            }}
          />
        </div>
      </div>
      {first && last && first !== last && (
        <p className={`mt-2 text-sm ${last.waist! <= first.waist! ? 'text-good' : 'text-bad'}`}>
          از {jDayMonth(first.date)}: {fa(Math.abs(last.waist! - first.waist!).toFixed(1))} سانتی‌متر {last.waist! <= first.waist! ? 'کمتر' : 'بیشتر'}
        </p>
      )}
      <p className="mt-1 text-xs leading-6 text-muted">وقتی وزن کند کم می‌شود، دور کمر معمولاً هنوز پیشرفت را نشان می‌دهد.</p>

      <div className="mt-4 grid grid-cols-4 gap-2">
        {photos.slice(-7).map((p) => (
          <Thumb key={p.id} p={p} onOpen={() => setView(p)} />
        ))}
        <button className="press grid aspect-[3/4] place-items-center rounded-xl border-2 border-dashed border-line text-muted" onClick={() => input.current?.click()} aria-label="افزودن عکس">
          <Camera size={22} />
        </button>
      </div>
      {photos.length >= 2 && (
        <Button variant="soft" block className="mt-2 h-10 text-sm" onClick={() => setCompare(true)}>
          مقایسهٔ اولین و آخرین عکس
        </Button>
      )}
      <p className="mt-2 text-[11px] text-muted">عکس‌ها فقط روی همین گوشی می‌مانند و در فایل پشتیبان و تحلیل نیستند.</p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const blob = await compress(f)
          const h = await db.health.orderBy('date').reverse().filter((x) => !!x.weight).first()
          await db.photos.add({ date: today, blob, weight: h?.weight, createdAt: Date.now() })
          toast('عکس ذخیره شد')
        }}
      />

      <PhotoSheet p={view} onClose={() => setView(null)} />
      <Sheet open={compare} onClose={() => setCompare(false)} title="قبل و حالا">
        {photos.length >= 2 && (
          <div className="grid grid-cols-2 gap-2">
            <Thumb p={photos[0]} onOpen={() => {}} />
            <Thumb p={photos[photos.length - 1]} onOpen={() => {}} />
          </div>
        )}
      </Sheet>
    </Card>
  )
}

function PhotoSheet({ p, onClose }: { p: Photo | null; onClose: () => void }) {
  const url = useUrl(p?.blob)
  return (
    <Sheet open={!!p} onClose={onClose} title={p ? `${jDayMonth(p.date)}${p.weight ? ` · ${fa(p.weight)} کیلو` : ''}` : ''}>
      {url && <img src={url} alt="" className="w-full rounded-2xl" />}
      {p && (
        <Button
          variant="danger"
          block
          className="mt-3"
          onClick={async () => {
            await db.photos.delete(p.id!)
            onClose()
            toast('عکس حذف شد')
          }}
        >
          <Trash2 size={18} /> حذف عکس
        </Button>
      )}
    </Sheet>
  )
}

