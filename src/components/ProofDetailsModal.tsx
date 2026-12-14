import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useCurrentAccount, useCurrentNetwork, useDAppKit } from '@mysten/dapp-kit-react'
import { Check, Copy, ExternalLink, Leaf, LoaderCircle, ShieldCheck, Snowflake, X } from 'lucide-react'
import { Transaction } from '@mysten/sui/transactions'
import { useLanguage } from '../i18n/LanguageContext'
import type { SuiNetwork } from '../lib/suiClient'
import { isSupabaseConfigured } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { PURITY_REGISTRY_ID, SUI_PACKAGE_ID, WALRUS_AGGREGATOR_URL } from '../lib/suiConfig'
import { verifyActProofLive, type ProofVerification } from '../lib/proofVerifier'
import type { PurityAct, PurityCategory } from '../types/purity'

type Props = {
  open: boolean
  onClose: () => void
  proofSha256?: string | null
  impactBadge?: string | null
  walrusBlobId?: string | null
  suiTxDigest?: string | null
  network?: SuiNetwork
  authorSuiAddress?: string | null
  verified?: boolean
  upvotes?: number
  isUpvoted?: boolean
  onUpvote?: () => void | Promise<void>
  actId?: string
  category?: PurityCategory
  act?: PurityAct
}

const modalSurface = {
  width: 'min(100% - 28px, 460px)',
  maxHeight: 'min(86vh, 650px)',
  overflowY: 'auto' as const,
  padding: 22,
  border: '1px solid #BAE6FD',
  borderRadius: 26,
  background: 'rgba(255,255,255,.98)',
  boxShadow: '0 30px 90px rgba(8,38,62,.28)',
}

function explorerTransactionUrl(network: SuiNetwork, digest: string) {
  return `https://suiscan.xyz/${network}/tx/${encodeURIComponent(digest)}`
}

function walrusBlobUrl(blobId: string) {
  return `${WALRUS_AGGREGATOR_URL.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(blobId)}`
}

function parseSuiAmount(amount: string) {
  const [whole, fraction = ''] = amount.split('.')
  return BigInt(whole || '0') * 1_000_000_000n + BigInt(fraction.padEnd(9, '0').slice(0, 9) || '0')
}

async function hashActId(id: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(value: string) {
  if (!/^[a-f\d]{64}$/i.test(value)) throw new Error('sui.proofInvalid')
  return Array.from({ length: value.length / 2 }, (_, index) => Number.parseInt(value.slice(index * 2, index * 2 + 2), 16))
}

export default function ProofDetailsModal({
  open,
  onClose,
  proofSha256,
  impactBadge,
  walrusBlobId,
  suiTxDigest,
  network: savedNetwork,
  authorSuiAddress,
  verified = false,
  upvotes = 0,
  isUpvoted = false,
  onUpvote,
  actId,
  category,
  act,
}: Props) {
  const { t } = useLanguage()
  const { session, openAuthModal } = useAuth()
  const account = useCurrentAccount()
  const activeNetwork = useCurrentNetwork() as SuiNetwork
  const dAppKit = useDAppKit()
  const network = savedNetwork || activeNetwork
  const [copied, setCopied] = useState(false)
  const [tipAmount, setTipAmount] = useState('0.05')
  const [tipping, setTipping] = useState(false)
  const [tipMessage, setTipMessage] = useState('')
  const [tipError, setTipError] = useState(false)
  const [anchorBusy, setAnchorBusy] = useState(false)
  const [anchorMessage, setAnchorMessage] = useState('')
  const [anchorDigest, setAnchorDigest] = useState<string | null>(null)
  const [anchorError, setAnchorError] = useState(false)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveMessage, setArchiveMessage] = useState('')
  const [proofCheckBusy, setProofCheckBusy] = useState(false)
  const [proofResult, setProofResult] = useState<ProofVerification | null>(null)
  const [activeWalrusBlobId, setActiveWalrusBlobId] = useState(walrusBlobId ?? null)

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !tipping) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose, open, tipping])

  useEffect(() => {
    if (open) {
      setCopied(false)
      setTipMessage('')
      setTipError(false)
      setAnchorMessage('')
      setAnchorDigest(null)
      setAnchorError(false)
      setArchiveMessage('')
      setProofResult(null)
      setActiveWalrusBlobId(walrusBlobId ?? null)
    }
  }, [open, walrusBlobId])

  const verifyProof = async () => {
    if (!act || proofCheckBusy) return
    setProofCheckBusy(true)
    setProofResult(null)
    try {
      setProofResult(await verifyActProofLive({ ...act, walrus_blob_id: activeWalrusBlobId }))
    } catch {
      setProofResult({ status: 'failed', checks: [], verifiedAt: new Date().toISOString(), latencyMs: 0 })
    } finally {
      setProofCheckBusy(false)
    }
  }

  const retryArchive = async () => {
    if (!actId || archiveBusy) return
    if (!session) {
      openAuthModal('general')
      return
    }
    const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_ANON_KEY } = import.meta.env
    const apiKey = VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || VITE_SUPABASE_ANON_KEY?.trim()
    if (!VITE_SUPABASE_URL || !apiKey) {
      setArchiveMessage('sui.proofVerifier.archiveUnavailable')
      return
    }
    setArchiveBusy(true)
    setArchiveMessage('')
    try {
      const response = await fetch(`${VITE_SUPABASE_URL.replace(/\/$/, '')}/functions/v1/walrus-retry-archive`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ actId }),
        signal: AbortSignal.timeout(20_000),
      })
      const payload = await response.json().catch(() => ({})) as { walrusBlobId?: string }
      if (!response.ok || !payload.walrusBlobId) throw new Error('archive_failed')
      setActiveWalrusBlobId(payload.walrusBlobId)
      setArchiveMessage('sui.proofVerifier.archiveDone')
    } catch {
      setArchiveMessage('sui.proofVerifier.archiveFailed')
    } finally {
      setArchiveBusy(false)
    }
  }

  const copyFingerprint = async () => {
    if (!proofSha256) return
    try {
      await navigator.clipboard.writeText(proofSha256)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  const tipAuthor = async () => {
    if (!account || !authorSuiAddress || tipping || account.address.toLowerCase() === authorSuiAddress.toLowerCase()) return
    setTipping(true)
    setTipMessage('')
    setTipError(false)
    try {
      if (activeNetwork !== 'testnet' || !/^0x[a-f\d]{1,64}$/i.test(SUI_PACKAGE_ID) || !/^0x[a-f\d]{1,64}$/i.test(PURITY_REGISTRY_ID)) throw new Error('tip_unavailable')
      const transaction = new Transaction()
      const [coin] = transaction.splitCoins(transaction.gas, [parseSuiAmount(tipAmount)])
      const actHash = await hashActId(actId || authorSuiAddress)
      transaction.moveCall({
        target: `${SUI_PACKAGE_ID}::purity::tip_yeti_act`,
        arguments: [
          transaction.object(PURITY_REGISTRY_ID),
          coin,
          transaction.pure.address(authorSuiAddress),
          transaction.pure.string(actHash),
          transaction.object('0x6'),
        ],
      })
      const result = await dAppKit.signAndExecuteTransaction({ transaction, network: 'testnet' })
      if (result.$kind !== 'Transaction' || !result.Transaction.status.success) throw new Error('tip_failed')
      setTipMessage(result.Transaction.digest)
    } catch {
      setTipError(true)
      setTipMessage('sui.tipFailed')
    } finally {
      setTipping(false)
    }
  }

  const anchorProof = async () => {
    if (!session) {
      openAuthModal('general')
      return
    }
    if (!account) {
      setAnchorError(true)
      setAnchorMessage('sui.walletRequired')
      return
    }
    if (!actId || !category || !proofSha256 || !activeWalrusBlobId || anchorBusy) return
    if (activeNetwork !== 'testnet') {
      await dAppKit.switchNetwork('testnet')
      setAnchorError(false)
      setAnchorMessage('sui.anchorSwitching')
      return
    }
    if (!/^0x[a-f\d]{1,64}$/i.test(SUI_PACKAGE_ID) || !/^0x[a-f\d]{1,64}$/i.test(PURITY_REGISTRY_ID)) {
      setAnchorError(true)
      setAnchorMessage('sui.anchorUnavailable')
      return
    }
    setAnchorBusy(true)
    setAnchorMessage('')
    setAnchorError(false)
    try {
      const transaction = new Transaction()
      const actHash = await hashActId(actId)
      transaction.moveCall({
        target: `${SUI_PACKAGE_ID}::purity::anchor_purity_proof`,
        arguments: [
          transaction.object(PURITY_REGISTRY_ID),
          transaction.pure.string(actHash),
          transaction.pure.vector('u8', hexToBytes(proofSha256)),
          transaction.pure.string(activeWalrusBlobId),
          transaction.pure.string(category),
          transaction.object('0x6'),
        ],
      })
      const result = await dAppKit.signAndExecuteTransaction({ transaction, network: 'testnet' })
      if (result.$kind !== 'Transaction' || !result.Transaction.status.success) throw new Error('anchor_failed')
      const digest = result.Transaction.digest
      const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_ANON_KEY } = import.meta.env
      const apiKey = VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || VITE_SUPABASE_ANON_KEY?.trim()
      if (!isSupabaseConfigured || !apiKey) throw new Error('anchor_sync_failed')
      const response = await fetch(`${VITE_SUPABASE_URL!.replace(/\/$/, '')}/functions/v1/sui-record-anchor`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'anchor_act', actId, txDigest: digest }),
      })
      if (!response.ok) throw new Error('anchor_sync_failed')
      setAnchorDigest(digest)
      setAnchorMessage('sui.anchorSaved')
    } catch {
      setAnchorError(true)
      setAnchorMessage('sui.anchorFailed')
    } finally {
      setAnchorBusy(false)
    }
  }

  const canTip = Boolean(account && authorSuiAddress && account.address.toLowerCase() !== authorSuiAddress.toLowerCase() && activeNetwork === 'testnet')
  const visibleDigest = anchorDigest || suiTxDigest

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-testid="proof-details-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="proof-details-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          style={{ position: 'fixed', inset: 0, zIndex: 130, display: 'grid', placeItems: 'center', padding: 14, background: 'rgba(8,38,62,.5)', backdropFilter: 'blur(8px)' }}
          onMouseDown={(event) => { if (event.target === event.currentTarget && !tipping) onClose() }}
        >
          <motion.section
            initial={{ y: 24, scale: .96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 12, scale: .98, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            style={modalSurface}
          >
            <header style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
              <span style={{ width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: 13, color: '#087CAD', background: '#DDF5FF' }}><ShieldCheck size={20} /></span>
              <div style={{ flex: 1 }}>
                <h2 id="proof-details-title" style={{ margin: 0, color: '#0C2D48', font: '600 22px Fredoka, sans-serif' }}>{t('sui.proofTitle')}</h2>
                <span style={{ color: verified ? '#15755E' : '#7893A5', fontSize: 10, fontWeight: 800 }}>{verified ? t('sui.proofVerified') : t('sui.notVerified')}</span>
              </div>
              <button type="button" aria-label={t('sui.close')} onClick={onClose} disabled={tipping} style={iconButton}><X size={17} /></button>
            </header>

            {proofSha256 && <section style={cardStyle}>
              <strong style={sectionLabel}>{t('sui.proofFingerprint')}</strong>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <code style={{ flex: 1, overflowWrap: 'anywhere', color: '#315E78', fontSize: 10, lineHeight: 1.5 }}>{proofSha256}</code>
                <button type="button" onClick={() => void copyFingerprint()} aria-label={t('sui.copy')} title={t('sui.copy')} style={iconButton}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>
              </div>
              {copied && <span role="status" style={{ color: '#15755E', fontSize: 10 }}>{t('sui.fingerprintCopied')}</span>}
            </section>}

            {impactBadge && <div style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: 8, color: '#15755E', background: 'rgba(236,253,245,.9)', borderColor: '#B9EBD8' }}>
              <Leaf size={16} aria-hidden="true" />
              <div><strong style={sectionLabel}>{t('sui.proofImpact')}</strong><div style={{ fontSize: 12, fontWeight: 800 }}>{impactBadge}</div></div>
            </div>}

            {activeWalrusBlobId && <a href={walrusBlobUrl(activeWalrusBlobId)} target="_blank" rel="noreferrer" style={linkRow}>
              <span><strong style={sectionLabel}>{t('sui.walrus')}</strong><code style={{ display: 'block', color: '#476B8A', fontSize: 10, marginTop: 3 }}>{activeWalrusBlobId}</code></span><ExternalLink size={15} />
            </a>}

            {!activeWalrusBlobId && actId && <section style={cardStyle}>
              <strong style={sectionLabel}>{t('sui.proofVerifier.archiveTitle')}</strong>
              <p style={{ margin: 0, color: '#7893A5', fontSize: 10, lineHeight: 1.45 }}>{t('sui.proofVerifier.archiveHint')}</p>
              <button type="button" onClick={() => void retryArchive()} disabled={archiveBusy} style={{ ...tipButton, width: '100%', opacity: archiveBusy ? .7 : 1 }}>
                {archiveBusy ? <LoaderCircle size={14} className="spin-soft" /> : <Leaf size={14} />}{archiveBusy ? t('sui.proofVerifier.archiveWorking') : t('sui.proofVerifier.archiveAction')}
              </button>
              {archiveMessage && <p role="status" style={{ margin: 0, color: archiveMessage.endsWith('Done') ? '#15755E' : '#B54758', fontSize: 10 }}>{t(archiveMessage)}</p>}
            </section>}

            {act && <section data-testid="proof-verifier" style={{ ...cardStyle, marginTop: 4 }}>
              <strong style={sectionLabel}>{t('sui.proofVerifier.title')}</strong>
              <p style={{ margin: 0, color: '#7893A5', fontSize: 10, lineHeight: 1.45 }}>{t('sui.proofVerifier.hint')}</p>
              <button type="button" data-testid="proof-verify-button" onClick={() => void verifyProof()} disabled={proofCheckBusy || !activeWalrusBlobId || !suiTxDigest} style={{ ...tipButton, width: '100%', opacity: proofCheckBusy ? .7 : 1 }}>
                {proofCheckBusy ? <LoaderCircle size={14} className="spin-soft" /> : <ShieldCheck size={14} />}{proofCheckBusy ? t('sui.proofVerifier.checking') : t('sui.proofVerifier.action')}
              </button>
              {proofResult && <div role="status" data-testid="proof-verify-receipt" data-status={proofResult.status} style={{ display: 'grid', gap: 6, padding: 10, border: `1px solid ${proofResult.status === 'verified' ? '#A8E4CA' : '#D7EDF7'}`, borderRadius: 12, background: proofResult.status === 'verified' ? '#F0FDF7' : '#F8FDFF' }}>
                <strong style={{ color: proofResult.status === 'verified' ? '#15755E' : '#476B8A', fontSize: 11 }}>{t(`sui.proofVerifier.status.${proofResult.status}`)} · {proofResult.latencyMs} ms</strong>
                {(['walrus', 'sui', 'metadata'] as const).map((id) => {
                  const check = proofResult.checks.find((item) => item.id === id)
                  return <span key={id} data-testid={`proof-check-${id}`} data-passed={Boolean(check?.passed)} style={{ display: 'flex', alignItems: 'center', gap: 6, color: check?.passed ? '#15755E' : '#7893A5', fontSize: 10 }}>
                    {check?.passed ? <Check size={13} /> : <X size={13} />}{t(`sui.proofVerifier.checks.${id}`)}: {t(`sui.proofVerifier.result.${check?.passed ? 'pass' : 'fail'}`)}
                  </span>
                })}
                {proofResult.verifiedAt && <small style={{ color: '#7893A5', fontSize: 9 }}>{t('sui.proofVerifier.checkedAt')}: {new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(new Date(proofResult.verifiedAt))}</small>}
              </div>}
            </section>}

            {visibleDigest && <a href={explorerTransactionUrl(anchorDigest ? 'testnet' : network, visibleDigest)} target="_blank" rel="noreferrer" style={linkRow}>
              <span><strong style={sectionLabel}>{t('sui.transaction')}</strong><code style={{ display: 'block', color: '#476B8A', fontSize: 10, marginTop: 3 }}>{visibleDigest}</code></span><ExternalLink size={15} />
            </a>}

            {!visibleDigest && actId && <section style={{ ...cardStyle, marginBottom: 12 }}>
              <strong style={sectionLabel}>{t('sui.anchorTitle')}</strong>
              <p style={{ margin: 0, color: '#7893A5', fontSize: 10, lineHeight: 1.45 }}>{t('sui.anchorHint')}</p>
              <button type="button" onClick={() => void anchorProof()} disabled={anchorBusy || !proofSha256 || !activeWalrusBlobId} style={{ ...tipButton, width: '100%', opacity: anchorBusy || !proofSha256 || !activeWalrusBlobId ? .62 : 1 }}>
                <ShieldCheck size={14} />{anchorBusy ? t('sui.anchorWorking') : t('sui.anchorAction')}
              </button>
          {(!proofSha256 || !activeWalrusBlobId) && <small style={{ color: '#7893A5' }}>{t('sui.anchorNeedsArchive')}</small>}
              {anchorMessage && <p role={anchorError ? 'alert' : 'status'} style={{ margin: 0, color: anchorError ? '#B54758' : '#15755E', fontSize: 10 }}>{t(anchorMessage)}</p>}
            </section>}

            {onUpvote && <button type="button" aria-pressed={isUpvoted} onClick={() => void onUpvote()} style={{ ...upvoteButton, color: isUpvoted ? '#087CAD' : '#476B8A' }}>
              <Snowflake size={15} fill={isUpvoted ? 'currentColor' : 'none'} />{isUpvoted ? t('pure') : t('stayPure')}<span style={{ marginLeft: 'auto' }}>{upvotes.toLocaleString()}</span>
            </button>}

            {authorSuiAddress && <section style={{ ...cardStyle, marginBottom: 0 }}>
              <strong style={sectionLabel}>{t('sui.tip')}</strong>
              {canTip ? <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, minHeight: 40, padding: '0 10px', border: '1px solid #C8E8F6', borderRadius: 12, color: '#476B8A', fontSize: 10, fontWeight: 700 }}>
                  <span>{t('sui.tipAmount')}</span>
                  <select value={tipAmount} onChange={(event) => setTipAmount(event.target.value)} style={{ border: 0, background: 'transparent', color: '#0C2D48', fontWeight: 800 }}>
                    <option value="0.05">0.05 SUI</option><option value="0.1">0.1 SUI</option><option value="0.25">0.25 SUI</option>
                  </select>
                </label>
                <button type="button" onClick={() => void tipAuthor()} disabled={tipping} style={{ ...tipButton, opacity: tipping ? .72 : 1 }}><Snowflake size={14} />{tipping ? t('common.loading') : t('sui.tip')}</button>
              </div> : account && authorSuiAddress && account.address.toLowerCase() === authorSuiAddress.toLowerCase() ? <p style={{ margin: '7px 0 0', color: '#7893A5', fontSize: 10 }}>{t('sui.tipSelf')}</p> : account && authorSuiAddress && activeNetwork !== 'testnet' ? <button type="button" onClick={() => dAppKit.switchNetwork('testnet')} style={{ ...tipButton, width: '100%', marginTop: 8 }}>{t('sui.switchNetwork', { network: t('sui.networkTestnet') })}</button> : <p style={{ margin: '7px 0 0', color: '#7893A5', fontSize: 10 }}>{t('sui.walletRequired')}</p>}
              {tipMessage && <p role={tipError ? 'alert' : 'status'} style={{ margin: '8px 0 0', color: tipError ? '#B54758' : '#15755E', fontSize: 10 }}>{tipError ? t('sui.tipFailed') : <>{t('sui.tipSent')} · <a href={explorerTransactionUrl('testnet', tipMessage)} target="_blank" rel="noreferrer" style={{ color: '#087CAD', fontWeight: 800 }}>{t('sui.transactionLink')}<ExternalLink size={10} /></a></>}</p>}
            </section>}
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

const cardStyle = { display: 'grid', gap: 7, marginBottom: 10, padding: 12, border: '1px solid #D7EDF7', borderRadius: 15, background: '#F8FDFF' } as const
const sectionLabel = { color: '#476B8A', fontSize: 10, fontWeight: 800 } as const
const iconButton = { width: 32, height: 32, display: 'grid', placeItems: 'center', border: '1px solid #D4ECF7', borderRadius: 10, background: '#fff', color: '#55758B', flex: 'none' } as const
const linkRow = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, padding: 12, border: '1px solid #D7EDF7', borderRadius: 15, background: '#F8FDFF', color: '#087CAD', textDecoration: 'none' } as const
const tipButton = { minHeight: 40, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, flex: 1, padding: '0 12px', border: 0, borderRadius: 12, background: 'linear-gradient(135deg,#38BDF8,#0EA5E9)', color: '#fff', fontSize: 11, fontWeight: 800 } as const
const upvoteButton = { width: '100%', minHeight: 40, display: 'inline-flex', alignItems: 'center', gap: 7, marginBottom: 10, padding: '0 12px', border: '1px solid #D7EDF7', borderRadius: 13, background: '#fff', fontSize: 11, fontWeight: 800 } as const
