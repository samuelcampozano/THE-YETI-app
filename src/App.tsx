import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import CategoryBar, { type Category } from './components/CategoryBar'
import ComposerModal, { type PurityActDraft } from './components/ComposerModal'
import FeedGrid from './components/FeedGrid'
import Footer from './components/Footer'
import HeroBanner from './components/HeroBanner'
import Leaderboard from './components/Leaderboard'
import Navbar from './components/Navbar'
import SnowParticles from './components/SnowParticles'
import ToastStack, { type ToastItem } from './components/ToastStack'
import { useLanguage } from './i18n/LanguageContext'
import { isSupabaseConfigured } from './lib/supabase'
import { useAuth } from './contexts/AuthContext'
import { createPurityAct, fetchActs, subscribeToPurityActs, upvotePurityAct } from './services/purityService'
import type { ActTranslations, Language, PurityAct, PurityCategory } from './types/purity'

function localeCount(values: Partial<Record<Language, string>> | undefined) {
  return ['es', 'en', 'fr', 'pt'].filter((locale) => Boolean(values?.[locale as Language]?.trim())).length
}

function mergeActTranslations(current: ActTranslations | null | undefined, incoming: ActTranslations | null | undefined): ActTranslations | null {
  if (!current) return incoming ?? null
  if (!incoming) return current
  const currentIsRicher = localeCount(current) > localeCount(incoming)
  const merged: ActTranslations = currentIsRicher ? { ...incoming, ...current } : { ...current, ...incoming }
  const currentLocations = current.locations
  const incomingLocations = incoming.locations
  if (currentLocations || incomingLocations) {
    const currentLocationIsRicher = localeCount(currentLocations) > localeCount(incomingLocations)
    merged.locations = currentLocationIsRicher
      ? { ...incomingLocations, ...currentLocations }
      : { ...currentLocations, ...incomingLocations }
  }
  return merged
}

function mergePurityAct(current: PurityAct, incoming: PurityAct): PurityAct {
  return {
    ...current,
    ...incoming,
    upvotes: incoming.upvotes,
    translations: mergeActTranslations(current.translations, incoming.translations),
  }
}

function mergeActList(current: PurityAct[], incoming: PurityAct[]) {
  const merged = new Map(current.map((act) => [act.id, act]))
  for (const act of incoming) {
    const previous = merged.get(act.id)
    merged.set(act.id, previous ? mergePurityAct(previous, act) : act)
  }
  return [...merged.values()].sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))
}

export default function App() {
  const { t, language } = useLanguage()
  const { user, profile, likedActIds, openAuthModal, refreshQuota, refreshLikedActIds } = useAuth()
  const [acts, setActs] = useState<PurityAct[]>([])
  const [loadingActs, setLoadingActs] = useState(true)
  const [category, setCategory] = useState<Category>('all')
  const [activeYeti, setActiveYeti] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [celebrationKey, setCelebrationKey] = useState(0)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const actsRef = useRef(acts)
  const localUpvoteIds = useRef(new Set<string>())

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = crypto.randomUUID()
    setToasts((items) => [...items, { id, message, tone }])
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200)
  }, [])

  useEffect(() => { actsRef.current = acts }, [acts])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoadingActs(false)
      return
    }
    let mounted = true
    void fetchActs().then((result) => {
      if (mounted) setActs((current) => mergeActList(current, result))
    }).catch(() => notify(t('feed.loadError'))).finally(() => {
      if (mounted) setLoadingActs(false)
    })

    const channel = subscribeToPurityActs(
      (act) => {
        setActs((items) => mergeActList(items, [act]))
        if (act.user_id !== user?.id) {
          setCelebrationKey((key) => key + 1)
          notify(t('toast.newAct'), 'info')
        }
      },
      (act) => {
        const previous = actsRef.current.find((item) => item.id === act.id)
        const receivedRemoteUpvote = !!previous && act.upvotes !== previous.upvotes && !localUpvoteIds.current.has(act.id)
        actsRef.current = mergeActList(actsRef.current, [act])
        setActs(actsRef.current)
        if (localUpvoteIds.current.has(act.id)) localUpvoteIds.current.delete(act.id)
        if (receivedRemoteUpvote) {
          setCelebrationKey((key) => key + 1)
          notify(t('toast.liveUpvote'), 'success')
        }
      },
    )
    return () => {
      mounted = false
      void channel.unsubscribe()
    }
  }, [user?.id, notify, t])

  const visibleActs = useMemo(() => acts.filter((act) =>
    (category === 'all' || act.category === category) && (!activeYeti || act.author_name === activeYeti),
  ), [acts, category, activeYeti])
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
    if (!user) {
      openAuthModal('upvote')
      return
    }
    const original = acts.find((act) => act.id === id)
    if (!original) return
    localUpvoteIds.current.add(id)
    try {
      const result = await upvotePurityAct(id)
      setActs((items) => items.map((act) => act.id === id ? { ...act, upvotes: result.upvotes } : act))
      await refreshLikedActIds()
      window.setTimeout(() => localUpvoteIds.current.delete(id), 5000)
      if (result.liked) notify(t('toast.verified'), 'success')
    } catch {
      localUpvoteIds.current.delete(id)
      setActs((items) => items.map((act) => act.id === id ? original : act))
      void refreshLikedActIds().catch(() => undefined)
      notify(t('toast.error'))
    }
  }

  const handlePublish = async (draft: PurityActDraft) => {
    if (!user || !profile) throw new Error('auth_required')
    const saved = await createPurityAct({
      author_name: profile.handle,
      author_color: profile.avatar_color,
      category: draft.category as PurityCategory,
      caption: draft.caption,
      location: draft.location || null,
      imageBase64: draft.imageBase64,
      thumbnailBase64: draft.thumbnailBase64,
    }, language)
    setActs((items) => mergeActList(items, [saved]))
    void refreshQuota().catch(() => undefined)
    setComposerOpen(false)
    notify(t('toast.published'), 'success')
  }

  const handleOpenComposer = () => {
    if (!user) {
      openAuthModal('post')
      return
    }
    setComposerOpen(true)
  }
  const handleLiveComment = () => {
    setCelebrationKey((key) => key + 1)
    notify(t('toast.liveComment'), 'info')
  }

  return (
    <div id="top" className="app-shell">
      <SnowParticles />
      <div className="page-container">
        <Navbar onPost={handleOpenComposer} />
        <HeroBanner acts={acts.length} verifications={verifications} onPost={handleOpenComposer} celebrationKey={celebrationKey} />
        <main className="feed-layout">
          <section className="feed-main" aria-label={t('globalPurity')}>
            <CategoryBar category={category} onChange={setCategory} />
            <FeedGrid loading={loadingActs} acts={visibleActs} upvotedIds={likedActIds} onUpvote={handleUpvote} onLiveComment={handleLiveComment} onShareToast={(message) => notify(message, 'success')} onDelete={(id) => setActs((items) => items.filter((act) => act.id !== id))} />
          </section>
          <aside><Leaderboard leaders={leaders} activeYeti={activeYeti} onSelectYeti={setActiveYeti} onClearFilter={() => setActiveYeti(null)} /></aside>
        </main>
        <Footer />
      </div>
      <ComposerModal open={composerOpen} authorName={profile?.handle ?? ''} onClose={() => setComposerOpen(false)} onPublish={handlePublish} />
      <ToastStack items={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
    </div>
  )
}
