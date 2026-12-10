import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase'

export type AuthReason = 'post' | 'upvote' | 'comment' | 'suggest' | 'general'
export type YetiProfile = {
  id: string
  handle: string
  avatar_color: string
  avatar_style: string
  created_at: string
  updated_at: string
}
export type AiQuota = {
  limits: { post: number; comment: number; suggest: number }
  used: { post: number; comment: number; suggest: number }
  remaining: { post: number; comment: number; suggest: number }
  reset_at: string
}
export type ProfileChanges = Partial<Pick<YetiProfile, 'handle' | 'avatar_color' | 'avatar_style'>>

type AuthContextValue = {
  user: User | null
  session: Session | null
  profile: YetiProfile | null
  quota: AiQuota | null
  likedActIds: Set<string>
  loading: boolean
  isAuthModalOpen: boolean
  authReason: AuthReason
  openAuthModal: (reason?: AuthReason) => void
  closeAuthModal: () => void
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string, handle?: string) => Promise<void>
  signOut: () => Promise<void>
  updateProfile: (changes: ProfileChanges) => Promise<YetiProfile>
  refreshQuota: () => Promise<AiQuota | null>
  refreshLikedActIds: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function normalizeQuota(value: unknown): AiQuota | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<AiQuota>
  const valid = (candidate: unknown): candidate is AiQuota['limits'] => Boolean(candidate
    && typeof candidate === 'object'
    && ['post', 'comment', 'suggest'].every((key) => Number.isFinite((candidate as Record<string, unknown>)[key])))
  if (!valid(raw.limits) || !valid(raw.used) || !valid(raw.remaining) || typeof raw.reset_at !== 'string') return null
  return raw as AiQuota
}

function readableAuthError(error: unknown): Error {
  const message = error instanceof Error
    ? error.message
    : error && typeof error === 'object' && 'message' in error
      ? String((error as { message: unknown }).message)
      : ''
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : ''
  if (code === '23505' || /handle.*already|lower\(handle\)/i.test(message)) return new Error('handle_unavailable')
  if (/invalid login credentials/i.test(message)) return new Error('invalid_credentials')
  if (/already registered|user already exists/i.test(message)) return new Error('email_registered')
  if (/password should be at least|weak password|password is too short/i.test(message)) return new Error('weak_password')
  if (/invalid email/i.test(message)) return new Error('invalid_email')
  return new Error('auth_unavailable')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<YetiProfile | null>(null)
  const [quota, setQuota] = useState<AiQuota | null>(null)
  const [likedActIds, setLikedActIds] = useState<Set<string>>(() => new Set())
  const [loading, setLoading] = useState(true)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false)
  const [authReason, setAuthReason] = useState<AuthReason>('general')
  const user = session?.user ?? null

  const openAuthModal = useCallback((reason: AuthReason = 'general') => {
    if (user) return
    setAuthReason(reason)
    setIsAuthModalOpen(true)
  }, [user])

  const closeAuthModal = useCallback(() => setIsAuthModalOpen(false), [])

  const refreshQuota = useCallback(async () => {
    if (!user) {
      setQuota(null)
      return null
    }
    const { data, error } = await requireSupabase().rpc('get_my_ai_quota')
    if (error) throw error
    const next = normalizeQuota(data)
    if (!next) throw new Error('quota_unavailable')
    setQuota(next)
    return next
  }, [user])

  const refreshLikedActIds = useCallback(async () => {
    if (!user) {
      setLikedActIds(new Set())
      return
    }
    const { data, error } = await requireSupabase()
      .from('purity_upvotes')
      .select('act_id')
      .eq('user_id', user.id)
    if (error) throw readableAuthError(error)
    setLikedActIds(new Set((data ?? []).map((row) => row.act_id as string)))
  }, [user])

  const refreshProfile = useCallback(async (userId: string) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { data, error } = await requireSupabase()
        .from('yeti_profiles')
        .select('id, handle, avatar_color, avatar_style, created_at, updated_at')
        .eq('id', userId)
        .maybeSingle()
      if (error) throw error
      if (data) {
        const next = data as YetiProfile
        setProfile(next)
        return next
      }
      await new Promise((resolve) => window.setTimeout(resolve, 180 * (attempt + 1)))
    }
    throw new Error('profile_unavailable')
  }, [])

  const refreshAccountData = useCallback(async (userId: string) => {
    const [nextProfile, quotaResult, likesResult] = await Promise.all([
      refreshProfile(userId),
      requireSupabase().rpc('get_my_ai_quota'),
      requireSupabase().from('purity_upvotes').select('act_id').eq('user_id', userId),
    ])
    if (quotaResult.error) throw quotaResult.error
    if (likesResult.error) throw likesResult.error
    const nextQuota = normalizeQuota(quotaResult.data)
    if (!nextQuota) throw new Error('quota_unavailable')
    setQuota(nextQuota)
    setLikedActIds(new Set((likesResult.data ?? []).map((row) => row.act_id as string)))
    return nextProfile
  }, [refreshProfile])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }
    let active = true
    const client = requireSupabase()
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      if (!nextSession) {
        setProfile(null)
        setQuota(null)
        setLikedActIds(new Set())
      }
      setLoading(false)
    })
    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) throw error
      setSession(data.session)
      setLoading(false)
    }).catch(() => {
      if (active) setLoading(false)
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!user) {
      setProfile(null)
      setQuota(null)
      setLikedActIds(new Set())
      return
    }
    void refreshAccountData(user.id).catch(() => undefined)
  }, [refreshAccountData, user])

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const { data, error } = await requireSupabase().auth.signInWithPassword({ email: email.trim(), password })
      if (error) throw error
      if (data.session) setSession(data.session)
      await refreshAccountData(data.user.id)
    } catch (error) {
      throw readableAuthError(error)
    }
  }, [refreshAccountData])

  const signUp = useCallback(async (email: string, password: string, handle?: string) => {
    try {
      const metadataHandle = handle?.trim().replace(/[^\p{L}\p{N}_.#-]/gu, '').slice(0, 24)
      const { data, error } = await requireSupabase().auth.signUp({
        email: email.trim(),
        password,
        options: { data: metadataHandle ? { handle: metadataHandle } : {} },
      })
      if (error) throw error
      if (!data.user || !data.session) throw new Error('auth_unavailable')
      setSession(data.session)
      await refreshAccountData(data.user.id)
    } catch (error) {
      throw readableAuthError(error)
    }
  }, [refreshAccountData])

  const signOut = useCallback(async () => {
    const { error } = await requireSupabase().auth.signOut()
    if (error) throw readableAuthError(error)
    setSession(null)
    setProfile(null)
    setQuota(null)
    setLikedActIds(new Set())
  }, [])

  const updateProfile = useCallback(async (changes: ProfileChanges) => {
    if (!user) throw new Error('auth_required')
    const payload: ProfileChanges = {}
    if (changes.handle !== undefined) {
      const handle = changes.handle.trim().replace(/[^\p{L}\p{N}_.#-]/gu, '').slice(0, 24)
      if (handle.length < 3) throw new Error('handle_invalid')
      payload.handle = handle
    }
    if (changes.avatar_color !== undefined) payload.avatar_color = changes.avatar_color
    if (changes.avatar_style !== undefined) payload.avatar_style = changes.avatar_style
    const { data, error } = await requireSupabase()
      .from('yeti_profiles')
      .update(payload)
      .eq('id', user.id)
      .select('id, handle, avatar_color, avatar_style, created_at, updated_at')
      .single()
    if (error) throw readableAuthError(error)
    const next = data as YetiProfile
    setProfile(next)
    return next
  }, [user])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    session,
    profile,
    quota,
    likedActIds,
    loading,
    isAuthModalOpen,
    authReason,
    openAuthModal,
    closeAuthModal,
    signIn,
    signUp,
    signOut,
    updateProfile,
    refreshQuota,
    refreshLikedActIds,
  }), [
    user, session, profile, quota, likedActIds, loading, isAuthModalOpen, authReason,
    openAuthModal, closeAuthModal, signIn, signUp, signOut, updateProfile,
    refreshQuota, refreshLikedActIds,
  ])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
