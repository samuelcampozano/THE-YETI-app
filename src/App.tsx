import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import type { ActTranslations, Language, PurityAct, PurityCategory } from './types/purity'

const UPVOTES_KEY = 'yetipure-upvotes'

function readUpvotes(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(UPVOTES_KEY) ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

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
    upvotes: Math.max(current.upvotes, incoming.upvotes),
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
  const [acts, setActs] = useState<PurityAct[]>([])
  const [category, setCategory] = useState<Category>('all')
  const [activeYeti, setActiveYeti] = useState<string | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)
  const [identity, setIdentity] = useState(getYetiIdentity)
  const [upvotedIds, setUpvotedIds] = useState(readUpvotes)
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
    if (!isSupabaseConfigured) return
    let mounted = true
    void fetchActs().then((result) => {
      if (mounted) setActs((current) => mergeActList(current, result))
    }).catch(() => notify(t('feed.loadError')))

    const channel = subscribeToPurityActs(
      (act) => {
        setActs((items) => mergeActList(items, [act]))
        if (act.author_name !== identity.name) {
          setCelebrationKey((key) => key + 1)
          notify(t('toast.newAct'), 'info')
        }
      },
      (act) => {
        const previous = actsRef.current.find((item) => item.id === act.id)
        const receivedRemoteUpvote = !!previous && act.upvotes > previous.upvotes && !localUpvoteIds.current.has(act.id)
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
  }, [identity.name, notify, t])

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
    if (upvotedIds.has(id)) return
    const original = acts.find((act) => act.id === id)
    if (!original) return
    setUpvotedIds((current) => {
      const next = new Set(current).add(id)
      localStorage.setItem(UPVOTES_KEY, JSON.stringify([...next]))
      return next
    })
    setActs((items) => items.map((act) => act.id === id ? { ...act, upvotes: act.upvotes + 1 } : act))
    localUpvoteIds.current.add(id)
    try {
      const count = await upvotePurityAct(id)
      setActs((items) => items.map((act) => act.id === id ? { ...act, upvotes: count } : act))
      window.setTimeout(() => localUpvoteIds.current.delete(id), 5000)
      notify(t('toast.verified'), 'success')
    } catch {
      localUpvoteIds.current.delete(id)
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
    }, language)
    setActs((items) => mergeActList(items, [saved]))
    setComposerOpen(false)
    notify(t('toast.published'), 'success')
  }

  const handleRename = (name: string) => setIdentity(renameYetiIdentity(name))
  const handleLiveComment = () => {
    setCelebrationKey((key) => key + 1)
    notify(t('toast.liveComment'), 'info')
  }

  return (
    <div id="top" className="app-shell">
      <SnowParticles />
      <div className="page-container">
        <Navbar onPost={() => setComposerOpen(true)} />
        <HeroBanner acts={acts.length} verifications={verifications} onPost={() => setComposerOpen(true)} celebrationKey={celebrationKey} />
        <main className="feed-layout">
          <section className="feed-main" aria-label={t('globalPurity')}>
            <CategoryBar category={category} onChange={setCategory} />
            <FeedGrid acts={visibleActs} upvotedIds={upvotedIds} onUpvote={(id) => void handleUpvote(id)} onLiveComment={handleLiveComment} onShareToast={(message) => notify(message, 'success')} />
          </section>
          <aside><Leaderboard leaders={leaders} activeYeti={activeYeti} onSelectYeti={setActiveYeti} onClearFilter={() => setActiveYeti(null)} /></aside>
        </main>
      </div>
      <ComposerModal open={composerOpen} authorName={identity.name} onClose={() => setComposerOpen(false)} onRename={handleRename} onPublish={handlePublish} />
      <ToastStack items={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
    </div>
  )
}
