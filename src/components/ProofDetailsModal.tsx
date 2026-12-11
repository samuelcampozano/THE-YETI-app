import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useCurrentAccount, useCurrentNetwork, useDAppKit } from '@mysten/dapp-kit-react'
import { Check, Copy, ExternalLink, Leaf, ShieldCheck, Snowflake, X } from 'lucide-react'
import { Transaction } from '@mysten/sui/transactions'
import { useLanguage } from '../i18n/LanguageContext'
import type { SuiNetwork } from '../lib/suiClient'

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
  const aggregator = import.meta.env.VITE_WALRUS_AGGREGATOR_URL?.trim()
    || 'https://aggregator.walrus-testnet.walrus.space'
  return `${aggregator.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(blobId)}`
}

function parseSuiAmount(amount: string) {
  const [whole, fraction = ''] = amount.split('.')
  return BigInt(whole || '0') * 1_000_000_000n + BigInt(fraction.padEnd(9, '0').slice(0, 9) || '0')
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
}: Props) {
  const { t } = useLanguage()
  const account = useCurrentAccount()
  const activeNetwork = useCurrentNetwork() as SuiNetwork
  const dAppKit = useDAppKit()
  const network = savedNetwork || activeNetwork
  const [copied, setCopied] = useState(false)
  const [tipAmount, setTipAmount] = useState('0.01')
  const [tipping, setTipping] = useState(false)
  const [tipMessage, setTipMessage] = useState('')
  const [tipError, setTipError] = useState(false)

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
    }
  }, [open])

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
      const transaction = new Transaction()
      const [coin] = transaction.splitCoins(transaction.gas, [parseSuiAmount(tipAmount)])
      transaction.transferObjects([coin], authorSuiAddress)
      await dAppKit.signAndExecuteTransaction({ transaction, network })
      setTipMessage('sui.tipSent')
    } catch {
      setTipError(true)
      setTipMessage('sui.tipFailed')
    } finally {
      setTipping(false)
    }
  }

  const canTip = Boolean(account && authorSuiAddress && account.address.toLowerCase() !== authorSuiAddress.toLowerCase() && network === activeNetwork)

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

            {walrusBlobId && <a href={walrusBlobUrl(walrusBlobId)} target="_blank" rel="noreferrer" style={linkRow}>
              <span><strong style={sectionLabel}>{t('sui.walrus')}</strong><code style={{ display: 'block', color: '#476B8A', fontSize: 10, marginTop: 3 }}>{walrusBlobId}</code></span><ExternalLink size={15} />
            </a>}

            {suiTxDigest && <a href={explorerTransactionUrl(network, suiTxDigest)} target="_blank" rel="noreferrer" style={linkRow}>
              <span><strong style={sectionLabel}>{t('sui.transaction')}</strong><code style={{ display: 'block', color: '#476B8A', fontSize: 10, marginTop: 3 }}>{suiTxDigest}</code></span><ExternalLink size={15} />
            </a>}

            {onUpvote && <button type="button" aria-pressed={isUpvoted} onClick={() => void onUpvote()} style={{ ...upvoteButton, color: isUpvoted ? '#087CAD' : '#476B8A' }}>
              <Snowflake size={15} fill={isUpvoted ? 'currentColor' : 'none'} />{isUpvoted ? t('pure') : t('stayPure')}<span style={{ marginLeft: 'auto' }}>{upvotes.toLocaleString()}</span>
            </button>}

            {authorSuiAddress && <section style={{ ...cardStyle, marginBottom: 0 }}>
              <strong style={sectionLabel}>{t('sui.tip')}</strong>
              {canTip ? <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, minHeight: 40, padding: '0 10px', border: '1px solid #C8E8F6', borderRadius: 12, color: '#476B8A', fontSize: 10, fontWeight: 700 }}>
                  <span>{t('sui.tipAmount')}</span>
                  <select value={tipAmount} onChange={(event) => setTipAmount(event.target.value)} style={{ border: 0, background: 'transparent', color: '#0C2D48', fontWeight: 800 }}>
                    <option value="0.01">0.01 SUI</option><option value="0.05">0.05 SUI</option><option value="0.1">0.1 SUI</option>
                  </select>
                </label>
                <button type="button" onClick={() => void tipAuthor()} disabled={tipping} style={{ ...tipButton, opacity: tipping ? .72 : 1 }}><Snowflake size={14} />{tipping ? t('common.loading') : t('sui.tip')}</button>
              </div> : account && authorSuiAddress && network !== activeNetwork ? <button type="button" onClick={() => dAppKit.switchNetwork(network)} style={{ ...tipButton, width: '100%', marginTop: 8 }}>{t('sui.switchNetwork', { network: t(`sui.network${network === 'testnet' ? 'Testnet' : 'Mainnet'}`) })}</button> : <p style={{ margin: '7px 0 0', color: '#7893A5', fontSize: 10 }}>{t('sui.walletRequired')}</p>}
              {tipMessage && <p role={tipError ? 'alert' : 'status'} style={{ margin: '8px 0 0', color: tipError ? '#B54758' : '#15755E', fontSize: 10 }}>{t(tipMessage)}</p>}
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
