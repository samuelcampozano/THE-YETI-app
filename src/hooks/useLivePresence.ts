import { useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

/** Tracks anonymous active tabs in Supabase Realtime without writing to a table. */
export function useLivePresence() {
  const [viewerCount, setViewerCount] = useState<number | null>(null)
  const sessionKey = useRef<string | null>(null)

  if (!sessionKey.current) {
    sessionKey.current = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `viewer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  }

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return
    const client = supabase
    let active = true
    const channel = client.channel('yetipure-manta-presence', {
      config: { presence: { key: sessionKey.current ?? undefined } },
    })

    const updateCount = () => {
      if (!active) return
      const state = channel.presenceState()
      const count = Object.values(state).reduce((total, presences) => total + presences.length, 0)
      setViewerCount(count > 0 ? count : 1)
    }

    channel
      .on('presence', { event: 'sync' }, updateCount)
      .on('presence', { event: 'join' }, updateCount)
      .on('presence', { event: 'leave' }, updateCount)
      .subscribe((status) => {
        if (!active) return
        if (status === 'SUBSCRIBED') {
          void channel.track({ online_at: new Date().toISOString() }).then(updateCount).catch(() => {
            if (active) setViewerCount(null)
          })
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setViewerCount(null)
        }
      })

    return () => {
      active = false
      setViewerCount(null)
      void client.removeChannel(channel)
    }
  }, [])

  return viewerCount
}
