import { useCallback, useEffect, useMemo, useState } from 'react'
import CategoryBar, { type Category } from './components/CategoryBar'
import ComposerModal, { type PurityActDraft } from './components/ComposerModal'
import FeedGrid from './components/FeedGrid'
import HeroBanner from './components/HeroBanner'
import Leaderboard from './components/Leaderboard'
import Navbar from './components/Navbar'
import SnowParticles from './components/SnowParticles'
import ToastStack, { type ToastItem } from './components/ToastStack'
import { useLanguage } from './i18n/LanguageContext'
import { getYetiIdentity, renameYetiIdentity } from './lib/yetiIdentity'
import { isSupabaseConfigured } from './lib/supabase'
import { createPurityAct, fetchActs, subscribeToPurityActs, upvotePurityAct, uploadPurityPhoto } from './services/purityService'
import type { PurityAct, PurityCategory } from './types/purity'

const UPVOTES_KEY = 'yetipure-upvotes'

function readUpvotes(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(UPVOTES_KEY) ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

export default function App() {
  const { t } = useLanguage()
  const [acts, setActs] = useState<PurityAct[]>([])
  const [category, setCategory] = useState<Category>('all')
  const [composerOpen, setComposerOpen] = useState(false)
  const [identity, setIdentity] = useState(getYetiIdentity)
  const [upvotedIds, setUpvotedIds] = useState(readUpvotes)
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = crypto.randomUUID()
    setToasts((items) => [...items, { id, message, tone }])
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200)
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let mounted = true
    void fetchActs().then((result) => {
      if (mounted) setActs(result)
    }).catch(() => notify(t('feed.loadError')))

    const channel = subscribeToPurityActs(
      (act) => {
        setActs((items) => items.some((item) => item.id === act.id) ? items : [act, ...items])
        notify(t('toast.newAct'), 'info')
      },
      (act) => setActs((items) => items.map((item) => item.id === act.id ? act : item)),
    )
    return () => {
      mounted = false
      void channel.unsubscribe()
    }
  }, [notify, t])

  const visibleActs = useMemo(() => category === 'all' ? acts : acts.filter((act) => act.category === category), [acts, category])
  const leaders = useMemo(() => {
    const totals = new Map<string, { name: string; color: string; acts: number; upvotes: number; points: number }>()
    for (const act of acts) {
      const current = totals.get(act.author_name) ?? { name: act.author_name, color: act.author_color, acts: 0, upvotes: 0, points: 0 }
      current.acts += 1
      current.upvotes += act.upvotes
      current.points += 10 + act.upvotes
      totals.set(act.author_name, current)
    }
    return [...totals.values()].sort((a, b) => b.points - a.points)
  }, [acts])
  const verifications = useMemo(() => acts.reduce((total, act) => total + act.upvotes, 0), [acts])

  const handleUpvote = async (id: string) => {
    if (upvotedIds.has(id)) return
    const original = acts.find((act) => act.id === id)
    if (!original) return
    setUpvotedIds((current) => {
      const next = new Set(current).add(id)
      localStorage.setItem(UPVOTES_KEY, JSON.stringify([...next]))
      return next
    })
    setActs((items) => items.map((act) => act.id === id ? { ...act, upvotes: act.upvotes + 1 } : act))
    try {
      const count = await upvotePurityAct(id)
      setActs((items) => items.map((act) => act.id === id ? { ...act, upvotes: count } : act))
      notify(t('toast.verified'), 'success')
    } catch {
      setActs((items) => items.map((act) => act.id === id ? original : act))
      setUpvotedIds((current) => {
        const next = new Set(current)
        next.delete(id)
        localStorage.setItem(UPVOTES_KEY, JSON.stringify([...next]))
        return next
      })
      notify(t('toast.error'))
    }
  }

  const handlePublish = async (draft: PurityActDraft) => {
    const imageUrl = await uploadPurityPhoto(draft.file)
    const saved = await createPurityAct({
      author_name: draft.authorName,
      author_color: identity.color,
      category: draft.category as PurityCategory,
      caption: draft.caption,
      location: draft.location || null,
      image_url: imageUrl,
    })
    setActs((items) => items.some((item) => item.id === saved.id) ? items : [saved, ...items])
    setComposerOpen(false)
    notify(t('toast.published'), 'success')
  }

  const handleRename = (name: string) => setIdentity(renameYetiIdentity(name))

  return (
    <div id="top" className="app-shell">
      <SnowParticles />
      <div className="page-container">
        <Navbar onPost={() => setComposerOpen(true)} />
        <HeroBanner acts={acts.length} verifications={verifications} onPost={() => setComposerOpen(true)} />
        <main className="content-layout">
          <section className="feed-column" aria-label={t('globalPurity')}>
            <CategoryBar category={category} onChange={setCategory} />
            <FeedGrid acts={visibleActs} upvotedIds={upvotedIds} onUpvote={(id) => void handleUpvote(id)} />
          </section>
          <aside className="sidebar"><Leaderboard leaders={leaders} /></aside>
        </main>
      </div>
      <ComposerModal open={composerOpen} authorName={identity.name} onClose={() => setComposerOpen(false)} onRename={handleRename} onPublish={handlePublish} />
      <ToastStack items={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
    </div>
  )
}
