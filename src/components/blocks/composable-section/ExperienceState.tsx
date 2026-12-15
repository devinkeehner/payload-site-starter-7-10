'use client'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
export type Row = {
  icon?: string
  label: string
  detail?: string
  category?: string
  group?: string
  value?: string
  keyName?: string
  color?: string
  youtubeUrl?: string
  url?: string
  anchor?: string
  picture?: string
}
export const key = (row: Row) => row.keyName || row.label
type Result = { selected: Row[]; total: number; limit: number; money: boolean; review: boolean }
export const empty: Result = { selected: [], total: 0, limit: 0, money: false, review: false }
export const State = createContext<{
  values: Map<string, Result>
  publish: (id: string, result?: Result) => void
} | null>(null)
export function ExperienceProvider({ children }: { children: ReactNode }) {
  const [values, set] = useState(new Map<string, Result>())
  const publish = useMemo(
    () => (id: string, result?: Result) =>
      set((old) => {
        const next = new Map(old)
        if (result) next.set(id, result)
        else next.delete(id)
        return next
      }),
    [],
  )
  return <State.Provider value={{ values, publish }}>{children}</State.Provider>
}
export function usePublish(channel: string | undefined, result: Result) {
  const publish = useContext(State)?.publish
  useEffect(() => {
    if (!channel || !publish) return
    publish(channel, result)
    return () => publish(channel)
  }, [publish, channel, result])
}
export function Condition({
  when,
  children,
}: {
  when: { channel: string; test: string; choice?: string; threshold?: number }
  children: ReactNode
}) {
  const v = useContext(State)?.values.get(when.channel) ?? empty
  const visible =
    when.test === 'review'
      ? v.review
      : when.test === 'selected'
        ? v.selected.some((r) => key(r) === when.choice)
        : when.test === 'empty'
          ? !v.selected.length
          : when.test === 'atLeast'
            ? v.total >= (when.threshold ?? 0)
            : v.selected.length > 0
  return visible ? <>{children}</> : null
}
