import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import CategoryBar, { type Category } from './components/CategoryBar'
import ComposerModal, { type PurityActDraft } from './components/ComposerModal'
import FeedGrid from './components/FeedGrid'
import Footer from './components/Footer'
import GlacierMissions from './components/GlacierMissions'
import HeroBanner from './components/HeroBanner'
import JudgeTourOverlay from './components/JudgeTourOverlay'
import Leaderboard from './components/Leaderboard'
import MantaImpactMap, { getMantaLocationKey, type LocationKey } from './components/MantaImpactMap'
import Navbar from './components/Navbar'
import SnowParticles from './components/SnowParticles'
import ToastStack, { type ToastItem } from './components/ToastStack'
import WelcomeGuideStrip from './components/WelcomeGuideStrip'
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
  const [searchQuery, setSearchQuery] = useState('')
  const [sortOrder, setSortOrder] = useState<'recent' | 'popular'>('recent')
  const [activeYeti, setActiveYeti] = useState<string | null>(null)
  const [mapLocation, setMapLocation] = useState<LocationKey | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [judgeTourOpen, setJudgeTourOpen] = useState(() => new URLSearchParams(window.location.search).get('tour') === '1')
  const [celebrationKey, setCelebrationKey] = useState(0)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [deepLinkActId, setDeepLinkActId] = useState(() => new URLSearchParams(window.location.search).get('act'))
  const actsRef = useRef(acts)
  const localUpvoteIds = useRef(new Set<string>())

  const notify = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = crypto.randomUUID()
    setToasts((items) => [...items, { id, message, tone }])
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200)
  }, [])

  useEffect(() => { actsRef.current = acts }, [acts])

  useEffect(() => {
    if (loadingActs || !deepLinkActId) return
    const target = acts.find((act) => act.id === deepLinkActId)
    if (!target) return
    setCategory('all')
    setActiveYeti(null)
    const scrollToAct = () => document.getElementById(`act-${target.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const frame = window.requestAnimationFrame(scrollToAct)
    return () => window.cancelAnimationFrame(frame)
  }, [acts, deepLinkActId, loadingActs])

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

  const visibleActs = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase(language)
    return acts.filter((act) => {
      if (category !== 'all' && act.category !== category) return false
      if (activeYeti && act.author_name !== activeYeti) return false
      if (mapLocation && getMantaLocationKey(act.location) !== mapLocation) return false
      if (!query) return true
      return [act.author_name, act.location, act.caption, act.translations?.[language], act.translations?.locations?.[language]]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLocaleLowerCase(language).includes(query))
    }).sort((left, right) => sortOrder === 'popular'
      ? right.upvotes - left.upvotes || Date.parse(right.created_at) - Date.parse(left.created_at)
      : Date.parse(right.created_at) - Date.parse(left.created_at))
  }, [acts, category, activeYeti, mapLocation, searchQuery, sortOrder, language])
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
    } catch (error) {
      localUpvoteIds.current.delete(id)
      setActs((items) => items.map((act) => act.id === id ? original : act))
      void refreshLikedActIds().catch(() => undefined)
      notify(t('toast.error'))
      throw error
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

  const clearDeepLink = () => {
    const nextUrl = new URL(window.location.href)
    nextUrl.searchParams.delete('act')
    window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`)
    setDeepLinkActId(null)
    setActiveYeti(null)
    setCategory('all')
    setMapLocation(null)
  }

  const handleCategoryChange = (nextCategory: Category) => {
    setCategory(nextCategory)
    setMapLocation(null)
  }

  const handleMapLocation = (location: LocationKey) => {
    setCategory('all')
    setActiveYeti(null)
    setMapLocation(location)
  }

  return (
    <div id="top" className="app-shell">
      <SnowParticles />
      <div className="page-container">
        <Navbar onPost={handleOpenComposer} />
        <HeroBanner acts={acts.length} verifications={verifications} onPost={handleOpenComposer} celebrationKey={celebrationKey} />
        <WelcomeGuideStrip />
        {deepLinkActId && acts.some((act) => act.id === deepLinkActId) && <div style={{ display: 'flex', justifyContent: 'center', margin: '0 0 12px' }}><button type="button" className="soft-button" onClick={clearDeepLink}>{t('share.backToFeed')}</button></div>}
        <main className="feed-layout">
          <section className="feed-main" aria-label={t('globalPurity')}>
            <MantaImpactMap acts={acts} activeLocation={mapLocation} onSelectLocation={handleMapLocation} onClearLocation={() => setMapLocation(null)} />
            <GlacierMissions acts={acts} activeCategory={category} onSelect={handleCategoryChange} />
            <CategoryBar category={category} onChange={handleCategoryChange} />
            <div className="feed-discovery-controls" style={{ display: 'flex', alignItems: 'center', gap: 9, margin: '0 0 13px', flexWrap: 'wrap' }}>
              <label className="feed-search-control" style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 210px', minWidth: 0, minHeight: 40, padding: '0 12px', border: '1px solid #CDEAF7', borderRadius: 999, background: 'rgba(255,255,255,.82)', color: '#6B91A8' }}>
                <Search size={16} aria-hidden="true" />
                <input data-testid="feed-search" type="search" aria-label={t('feed.searchLabel')} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder={t('feed.searchPlaceholder')} style={{ width: '100%', minWidth: 0, border: 0, outline: 0, background: 'transparent', color: '#0C2D48', font: 'inherit', fontSize: 12 }} />
              </label>
              <label className="feed-sort-control" style={{ display: 'flex', alignItems: 'center', gap: 7, minHeight: 40, padding: '0 11px', border: '1px solid #CDEAF7', borderRadius: 999, background: 'rgba(255,255,255,.82)', color: '#6B91A8' }}>
                <SlidersHorizontal size={15} aria-hidden="true" />
                <select data-testid="feed-sort" aria-label={t('feed.sortLabel')} value={sortOrder} onChange={(event) => setSortOrder(event.target.value as 'recent' | 'popular')} style={{ border: 0, outline: 0, background: 'transparent', color: '#476B8A', font: 'inherit', fontSize: 11, fontWeight: 700 }}>
                  <option value="recent">{t('feed.sortRecent')}</option>
                  <option value="popular">{t('feed.sortPopular')}</option>
                </select>
              </label>
            </div>
            <FeedGrid loading={loadingActs} acts={visibleActs} upvotedIds={likedActIds} onUpvote={handleUpvote} onLiveComment={handleLiveComment} onShareToast={(message) => notify(message, 'success')} onDelete={(id) => setActs((items) => items.filter((act) => act.id !== id))} />
          </section>
          <aside><Leaderboard leaders={leaders} activeYeti={activeYeti} onSelectYeti={setActiveYeti} onClearFilter={() => setActiveYeti(null)} /></aside>
        </main>
        <Footer onStartTour={() => setJudgeTourOpen(true)} />
      </div>
      <ComposerModal open={composerOpen} authorName={profile?.handle ?? ''} onClose={() => setComposerOpen(false)} onPublish={handlePublish} />
      <JudgeTourOverlay open={judgeTourOpen} onClose={() => setJudgeTourOpen(false)} />
      <ToastStack items={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
    </div>
  )
}
