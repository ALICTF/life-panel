import { createContext, useContext } from 'react'
import { todayKey } from './date'

/** روزی که صفحهٔ امروز برایش ثبت می‌کند (امروز یا دیروز) */
const Ctx = createContext<string | null>(null)
export const LogDateProvider = Ctx.Provider
export const useLogDate = () => useContext(Ctx) ?? todayKey()
