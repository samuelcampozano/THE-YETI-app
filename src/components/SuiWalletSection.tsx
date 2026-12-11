import { useEffect, useMemo, useState } from 'react'
import {
  useCurrentAccount,
  useCurrentClient,
  useCurrentNetwork,
  useCurrentWallet,
  useDAppKit,
  useWalletConnection,
  useWallets,
} from '@mysten/dapp-kit-react'
import { Check, Copy, ExternalLink, Link2, Unlink, WalletCards } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useLanguage } from '../i18n/LanguageContext'
import { isSupabaseConfigured, requireSupabase } from '../lib/supabase'
import type { SuiNetwork } from '../lib/suiClient'

type LinkedWallet = {
  sui_address: string | null
  sui_network: SuiNetwork | null
  sui_auth_kind: 'wallet' | 'zklogin' | 'alias_pq' | null
  sui_pq_ready: boolean
  sui_linked_at: string | null
}

type FunctionError = { error?: string; message?: string }
type ChallengeResponse = { nonce: string; message: string; expiresAt: string }

const sectionStyle = {
  marginTop: 20,
  padding: 16,
  border: '1px solid #CDEAF7',
  borderRadius: 20,
  background: 'linear-gradient(145deg,#F0F9FF,#F8FDFF)',
} as const
const enokiEnabled = Boolean(import.meta.env.VITE_ENOKI_API_KEY?.trim() && import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim())
const buttonStyle = {
  minHeight: 39,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 7,
  padding: '0 13px',
  border: '1px solid #BAE6FD',
  borderRadius: 999,
  background: '#fff',
  color: '#0C5579',
  fontSize: 12,
  fontWeight: 800,
  cursor: 'pointer',
} as const

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function explorerUrl(address: string, network: SuiNetwork) {
  return `https://suiscan.xyz/${network}/account/${encodeURIComponent(address)}`
}

function errorTranslationKey(code: string | undefined) {
  if (code === 'auth_required') return 'sui.authRequired'
  if (code === 'invalid_sui_signature') return 'sui.invalidSignature'
  return 'sui.linkFailed'
}

export default function SuiWalletSection() {
  const { t } = useLanguage()
  const { user, session } = useAuth()
  const dAppKit = useDAppKit()
  const account = useCurrentAccount()
  const client = useCurrentClient()
  const network = useCurrentNetwork() as SuiNetwork
  const currentWallet = useCurrentWallet()
  const connection = useWalletConnection()
  const detectedWallets = useWallets()
  const [linked, setLinked] = useState<LinkedWallet | null>(null)
  const [balance, setBalance] = useState<string | null>(null)
  const [walletPickerOpen, setWalletPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const sortedWallets = useMemo(() => [...detectedWallets].sort((left, right) => {
    const leftSlush = /slush/i.test(left.name) ? 1 : 0
    const rightSlush = /slush/i.test(right.name) ? 1 : 0
    return rightSlush - leftSlush || left.name.localeCompare(right.name)
  }), [detectedWallets])

  useEffect(() => {
    if (!user) {
      setLinked(null)
      return
    }
    let active = true
    void (async () => {
      try {
        const { data, error: queryError } = await requireSupabase()
          .from('yeti_profiles')
          .select('sui_address, sui_network, sui_auth_kind, sui_pq_ready, sui_linked_at')
          .eq('id', user.id)
          .maybeSingle()
        if (!active) return
        if (queryError) {
          setError('sui.linkFailed')
          return
        }
        setLinked(data as LinkedWallet | null)
      } catch {
        if (active) setError('sui.linkFailed')
      }
    })()
    return () => { active = false }
  }, [user?.id])

  useEffect(() => {
    if (!account) {
      setBalance(null)
      return
    }
    let active = true
    void client.getBalance({ owner: account.address })
      .then((result) => { if (active) setBalance(result.balance.balance) })
      .catch(() => { if (active) setBalance(null) })
    return () => { active = false }
  }, [account?.address, client, network])

  const functionRequest = async <T,>(name: string, body: Record<string, unknown>): Promise<T> => {
    if (!isSupabaseConfigured || !session?.access_token) throw new Error('auth_required')
    const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_ANON_KEY } = import.meta.env
    const apiKey = VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || VITE_SUPABASE_ANON_KEY?.trim()
    if (!apiKey) throw new Error('function_unavailable')
    const response = await fetch(`${VITE_SUPABASE_URL!.replace(/\/$/, '')}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        apikey: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const result = await response.json().catch(() => ({})) as T & FunctionError
    if (!response.ok) throw Object.assign(new Error(result.message || result.error || 'function_unavailable'), { code: result.error })
    return result
  }

  const chooseWallet = async (wallet: (typeof sortedWallets)[number]) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await dAppKit.connectWallet({ wallet })
      setWalletPickerOpen(false)
    } catch {
      setError('sui.connectFailed')
    } finally {
      setBusy(false)
    }
  }

  const linkWallet = async () => {
    if (!session || !account || busy) {
      if (!session) setError('sui.authRequired')
      return
    }
    setBusy(true)
    setNotice('')
    setError('')
    let phase: 'challenge' | 'link' = 'challenge'
    try {
      const challenge = await functionRequest<ChallengeResponse>('sui-wallet-challenge', {
        suiAddress: account.address,
        network,
      })
      phase = 'link'
      const signed = await dAppKit.signPersonalMessage({
        message: new TextEncoder().encode(challenge.message),
        account,
        network,
      })
      await functionRequest('sui-wallet-link', {
        suiAddress: account.address,
        signature: signed.signature,
        nonce: challenge.nonce,
        network,
      })
      const { data, error: queryError } = await requireSupabase()
        .from('yeti_profiles')
        .select('sui_address, sui_network, sui_auth_kind, sui_pq_ready, sui_linked_at')
        .eq('id', user!.id)
        .single()
      if (queryError) throw queryError
      setLinked(data as LinkedWallet)
      setNotice('sui.linked')
    } catch (caught) {
      const code = caught && typeof caught === 'object' && 'code' in caught
        ? String((caught as { code?: unknown }).code)
        : undefined
      setError(phase === 'challenge' ? 'sui.challengeFailed' : code === 'function_unavailable' ? 'sui.linkFailed' : errorTranslationKey(code))
    } finally {
      setBusy(false)
    }
  }

  const unlinkWallet = async () => {
    if (!session || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await functionRequest('sui-wallet-link', { action: 'unlink' })
      setLinked(null)
      setNotice('sui.unlinked')
    } catch {
      setError('sui.unlinkFailed')
    } finally {
      setBusy(false)
    }
  }

  const copyAddress = async () => {
    if (!linked?.sui_address) return
    try {
      await navigator.clipboard.writeText(linked.sui_address)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('sui.linkFailed')
    }
  }

  const copyConnectedAddress = async () => {
    if (!account?.address) return
    try {
      await navigator.clipboard.writeText(account.address)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('sui.linkFailed')
    }
  }

  const balanceLabel = balance === null
    ? '—'
    : `${(Number(balance) / 1_000_000_000).toFixed(3)} SUI`

  return (
    <section data-testid="sui-wallet-section" aria-labelledby="sui-wallet-title" style={sectionStyle}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 11 }}>
        <span style={{ width: 32, height: 32, display: 'grid', placeItems: 'center', borderRadius: 11, background: '#DDF5FF', color: '#087CAD' }}><WalletCards size={17} /></span>
        <div style={{ flex: 1 }}>
          <h3 id="sui-wallet-title" style={{ margin: 0, color: '#0C2D48', font: '600 17px Fredoka, sans-serif' }}>{t('sui.connect')}</h3>
          <p style={{ margin: '2px 0 0', color: '#7893A5', fontSize: 10 }}>{t('sui.connectHint')}</p>
          {enokiEnabled && <p style={{ margin: '2px 0 0', color: '#7893A5', fontSize: 10 }}>{t('sui.zkLoginHint')}</p>}
        </div>
        <label style={{ display: 'grid', gap: 2, color: '#7893A5', fontSize: 9, fontWeight: 800 }}>
          <span>{t('sui.network')}</span>
          <select
            aria-label={t('sui.network')}
            value={network}
            onChange={(event) => dAppKit.switchNetwork(event.currentTarget.value as SuiNetwork)}
            style={{ minHeight: 28, padding: '0 7px', border: '1px solid #C8E8F6', borderRadius: 9, background: '#fff', color: '#0C2D48', fontSize: 10 }}
          >
            <option value="testnet">{t('sui.networkTestnet')}</option>
            <option value="mainnet">{t('sui.networkMainnet')}</option>
          </select>
        </label>
      </header>

      {!session && <p role="status" style={feedbackStyle}>{t('sui.authRequired')}</p>}

      {account ? (
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, padding: '9px 10px', border: '1px solid #D7EDF7', borderRadius: 13, background: '#fff' }}>
            {currentWallet?.icon && <img src={currentWallet.icon} alt="" style={{ width: 22, height: 22, objectFit: 'contain' }} />}
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#0C2D48', fontSize: 11, fontWeight: 800 }}>{currentWallet?.name || shortAddress(account.address)}</span>
            <button type="button" onClick={() => void dAppKit.disconnectWallet()} disabled={busy} aria-label={t('sui.disconnect')} title={t('sui.disconnect')} style={tinyIconButton}><Unlink size={14} /></button>
          </div>

          <div style={addressRowStyle}>
            <span style={{ color: '#476B8A', fontSize: 11, fontWeight: 800 }}>{shortAddress(account.address)}</span>
            <button type="button" onClick={() => void copyConnectedAddress()} aria-label={t('sui.copy')} title={t('sui.copy')} style={tinyIconButton}><Copy size={13} /></button>
            <a href={explorerUrl(account.address, network)} target="_blank" rel="noreferrer" aria-label={t('sui.explorer')} title={t('sui.explorer')} style={tinyIconButton}><ExternalLink size={13} /></a>
            <span style={{ marginLeft: 'auto', color: '#087CAD', fontSize: 10, fontWeight: 800 }}>{t('sui.balance')}: {balanceLabel}</span>
          </div>
          {copied && <span role="status" style={{ color: '#15755E', fontSize: 10 }}>{t('sui.copied')}</span>}

          {linked?.sui_address?.toLowerCase() === account.address.toLowerCase() ? (
            <div style={{ display: 'grid', gap: 8, padding: 11, border: '1px solid #B9EBD8', borderRadius: 14, background: 'rgba(236,253,245,.8)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#15755E', fontSize: 11, fontWeight: 800 }}><Check size={15} />{t('sui.linked')}</div>
              <div style={addressRowStyle}>
                <span style={{ color: '#476B8A', fontSize: 11, fontWeight: 800 }}>{shortAddress(linked.sui_address)}</span>
                <button type="button" onClick={() => void copyAddress()} aria-label={t('sui.copy')} style={tinyIconButton}><Copy size={13} /></button>
                <a href={explorerUrl(linked.sui_address, linked.sui_network || network)} target="_blank" rel="noreferrer" aria-label={t('sui.explorer')} style={tinyIconButton}><ExternalLink size={13} /></a>
                {copied && <span role="status" style={{ color: '#15755E', fontSize: 10 }}>{t('sui.copied')}</span>}
              </div>
              <button type="button" onClick={() => void unlinkWallet()} disabled={busy} style={{ ...buttonStyle, justifySelf: 'start', minHeight: 33, color: '#55758B' }}><Unlink size={14} />{t('sui.unlink')}</button>
            </div>
          ) : (
            <button type="button" onClick={() => void linkWallet()} disabled={busy || !session} style={{ ...buttonStyle, width: '100%', background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', border: 0, color: '#fff', opacity: busy ? .72 : 1 }}>
              <Link2 size={15} />{busy ? t('sui.linking') : t('sui.link')}
            </button>
          )}

          <div style={{ display: 'grid', gap: 4, padding: '10px 11px', border: '1px solid #CDEAF7', borderRadius: 13, background: 'rgba(255,255,255,.7)' }}>
            <strong style={{ color: '#0C5579', fontSize: 10 }}>{t('sui.quantumTitle')}</strong>
            <span style={{ color: '#6E91A9', fontSize: 10, lineHeight: 1.45 }}>{t('sui.quantumBody')}</span>
            {linked?.sui_address && <span style={{ color: linked.sui_pq_ready ? '#15755E' : '#6E91A9', fontSize: 10, fontWeight: 800 }}>{linked.sui_pq_ready ? t('sui.pqReady') : t('sui.pqPending')}</span>}
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          <button type="button" onClick={() => setWalletPickerOpen((open) => !open)} disabled={busy || connection.isConnecting} aria-expanded={walletPickerOpen} style={{ ...buttonStyle, width: '100%', background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', border: 0, color: '#fff' }}>
            <WalletCards size={15} />{connection.isConnecting ? t('common.loading') : t('sui.connect')}
          </button>
          {walletPickerOpen && (sortedWallets.length ? (
            <div role="group" aria-label={t('sui.connect')} style={{ display: 'grid', gap: 6 }}>
              {sortedWallets.map((wallet) => <button key={wallet.name} type="button" onClick={() => void chooseWallet(wallet)} disabled={busy} style={{ ...buttonStyle, justifyContent: 'flex-start', width: '100%', borderRadius: 12 }}>
                {wallet.icon && <img src={wallet.icon} alt="" style={{ width: 21, height: 21, objectFit: 'contain' }} />}{wallet.name}
              </button>)}
            </div>
          ) : <p style={feedbackStyle}>{t('sui.walletsUnavailable')}</p>)}
        </div>
      )}

      {notice && <p role="status" style={{ ...feedbackStyle, color: '#15755E' }}>{t(notice)}</p>}
      {error && <p role="alert" style={{ ...feedbackStyle, color: '#B54758' }}>{t(error)}</p>}
    </section>
  )
}

const addressRowStyle = { display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, padding: '7px 8px', border: '1px solid #D7EDF7', borderRadius: 11, background: '#fff' } as const
const tinyIconButton = { width: 26, height: 26, display: 'grid', placeItems: 'center', flex: 'none', border: '1px solid #D4ECF7', borderRadius: 9, background: '#fff', color: '#55758B', textDecoration: 'none' } as const
const feedbackStyle = { margin: '3px 0 0', color: '#7893A5', fontSize: 10, lineHeight: 1.45 } as const
