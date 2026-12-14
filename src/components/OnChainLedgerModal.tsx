import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Download, ExternalLink, LoaderCircle, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { fetchSuiLedger, suiPackageUrl, suiRegistryUrl, suiTransactionUrl, suiWalrusUrl, type SuiLedgerSnapshot } from '../lib/suiLedger'
import { PACKAGE_ID, PURITY_REGISTRY_ID } from '../lib/suiConfig'
import { downloadOpenImpactCsv, downloadOpenImpactJson, fetchOpenImpactData, summarizeOpenImpactData, type OpenImpactAct } from '../lib/exportOpenData'

type Props = { compact?: boolean }

const cardStyle = {
  border: '1px solid #CDEAF7',
  borderRadius: 16,
  background: 'rgba(255,255,255,.9)',
  padding: 13,
  minWidth: 0,
}

const linkStyle = {
  color: '#087CAD',
  fontWeight: 800,
  textDecoration: 'none',
  overflowWrap: 'anywhere' as const,
}

function shortAddress(value: string) {
  return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value
}

function formatSui(mist: string, language: string) {
  try {
    const sui = Number(BigInt(mist)) / 1_000_000_000
    return `${new Intl.NumberFormat(language, { maximumFractionDigits: 4 }).format(sui)} SUI`
  } catch {
    return '0 SUI'
  }
}

export default function OnChainLedgerModal({ compact = false }: Props) {
  const { language, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const [snapshot, setSnapshot] = useState<SuiLedgerSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [activeTab, setActiveTab] = useState<'ledger' | 'data'>('ledger')
  const [impactRows, setImpactRows] = useState<OpenImpactAct[] | null>(null)
  const [impactLoading, setImpactLoading] = useState(false)
  const [impactFailed, setImpactFailed] = useState(false)

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setFailed(false)
    void fetchSuiLedger().then((data) => {
      if (active) setSnapshot(data)
    }).catch(() => {
      if (active) setFailed(true)
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  const refresh = async () => {
    setLoading(true)
    setFailed(false)
    try {
      setSnapshot(await fetchSuiLedger(true))
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  const loadOpenData = async (force = false) => {
    if (impactRows && !force) return
    setImpactLoading(true)
    setImpactFailed(false)
    try {
      setImpactRows(await fetchOpenImpactData())
    } catch {
      setImpactFailed(true)
    } finally {
      setImpactLoading(false)
    }
  }

  const selectTab = (tab: 'ledger' | 'data') => {
    setActiveTab(tab)
    if (tab === 'data') void loadOpenData()
  }

  const dateTime = (value: string) => {
    try {
      return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
    } catch {
      return value
    }
  }

  return (
    <>
      <button
        type="button"
        className="soft-button"
        data-testid="onchain-ledger-trigger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        style={compact
          ? { display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 34, padding: '6px 11px', border: '1px solid #B9E5F7', borderRadius: 999, background: 'rgba(255,255,255,.82)', color: '#087CAD', fontSize: 11, fontWeight: 850, whiteSpace: 'nowrap' }
          : { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 10px', border: '1px solid #B9E5F7', borderRadius: 999, background: 'rgba(240,249,255,.84)', color: '#087CAD', fontSize: 10, fontWeight: 850, whiteSpace: 'nowrap' }}
      >
        <ShieldCheck size={14} aria-hidden="true" />
        {t(compact ? 'suiLedger.tenOfTen' : 'suiLedger.open')}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            data-testid="onchain-ledger-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="onchain-ledger-title"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false) }}
            style={{ position: 'fixed', inset: 0, zIndex: 150, display: 'grid', placeItems: 'center', padding: 14, background: 'rgba(8,38,62,.5)', backdropFilter: 'blur(8px)' }}
          >
            <motion.section
              initial={{ y: 22, scale: .97, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 1 }}
              exit={{ y: 12, scale: .98, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 28 }}
              style={{ width: 'min(100%, 620px)', maxHeight: 'min(88vh, 760px)', overflowY: 'auto', padding: 20, border: '1px solid #BAE6FD', borderRadius: 26, background: 'rgba(255,255,255,.98)', boxShadow: '0 30px 90px rgba(8,38,62,.28)', color: '#0C2D48' }}
            >
              <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
                <div>
                  <h2 id="onchain-ledger-title" style={{ margin: 0, fontSize: 21, letterSpacing: '-.04em' }}>{t('suiLedger.title')}</h2>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 7, padding: '5px 8px', border: '1px solid #CDEAF7', borderRadius: 999, background: '#F0F9FF', color: '#087CAD', fontSize: 10, fontWeight: 800 }}>
                    <ShieldCheck size={12} aria-hidden="true" />{t('suiLedger.pqReady')}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="soft-button" data-testid="onchain-ledger-refresh" onClick={() => void refresh()} disabled={loading} aria-label={t('suiLedger.refresh')} title={t('suiLedger.refresh')} style={{ width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: 13 }}>
                    {loading ? <LoaderCircle size={16} className="spin-soft" /> : <RefreshCw size={16} />}
                  </button>
                  <button type="button" className="soft-button" onClick={() => setOpen(false)} aria-label={t('suiLedger.close')} style={{ width: 38, height: 38, display: 'grid', placeItems: 'center', borderRadius: 13 }}><X size={17} /></button>
                </div>
              </header>

              <div role="tablist" aria-label={t('sui.openData.dataTab')} style={{ display: 'flex', gap: 6, padding: 4, marginBottom: 14, border: '1px solid #D7EDF7', borderRadius: 14, background: '#F0F9FF' }}>
                <button type="button" role="tab" aria-selected={activeTab === 'ledger'} onClick={() => selectTab('ledger')} data-testid="open-data-ledger-tab" style={tabStyle(activeTab === 'ledger')}>{t('sui.openData.ledgerTab')}</button>
                <button type="button" role="tab" aria-selected={activeTab === 'data'} onClick={() => selectTab('data')} data-testid="open-data-tab" style={tabStyle(activeTab === 'data')}>{t('sui.openData.dataTab')}</button>
              </div>

              {activeTab === 'ledger' && <>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 9, marginBottom: 15 }}>
                <div data-testid="ledger-metric-anchored" style={cardStyle}>
                  <small style={metricLabel}>{t('suiLedger.anchoredProofs')}</small>
                  <strong style={metricValue}>{snapshot?.totalProofs ?? '—'}</strong>
                </div>
                <div data-testid="ledger-metric-walrus" style={cardStyle}>
                  <small style={metricLabel}>{t('suiLedger.walrusBlobs')}</small>
                  <strong style={metricValue}>{snapshot?.walrusBlobs ?? '—'}</strong>
                </div>
                <div data-testid="ledger-metric-tips" style={cardStyle}>
                  <small style={metricLabel}>{t('suiLedger.suiTips')}</small>
                  <strong style={metricValue}>{snapshot?.totalTips ?? '—'}</strong>
                  <small style={{ ...metricLabel, marginTop: 4 }}>{t('suiLedger.totalTipAmount')}: {formatSui(snapshot?.totalTipsMist ?? '0', language)}</small>
                </div>
              </div>

              <section aria-label={t('suiLedger.package')} style={{ ...cardStyle, marginBottom: 9 }}>
                <div style={smallLabel}>{t('suiLedger.package')}</div>
                <a href={suiPackageUrl()} target="_blank" rel="noreferrer" style={{ ...linkStyle, fontSize: 10 }}>
                  {PACKAGE_ID} <ExternalLink size={11} aria-hidden="true" />
                </a>
                <div style={{ ...smallLabel, marginTop: 9 }}>{t('suiLedger.registry')}</div>
                <a href={suiRegistryUrl()} target="_blank" rel="noreferrer" style={{ ...linkStyle, fontSize: 10 }}>
                  {PURITY_REGISTRY_ID} <ExternalLink size={11} aria-hidden="true" />
                </a>
                <div data-testid="ledger-badge-owners" style={{ ...smallLabel, marginTop: 8, marginBottom: 0 }}>
                  {t('suiLedger.badgeOwners')}: {snapshot?.badgeOwners ?? '—'}
                </div>
              </section>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '16px 1px 9px' }}>
                <h3 style={{ margin: 0, fontSize: 14 }}>{t('suiLedger.recentEvents')}</h3>
              </div>
              {loading && !snapshot && <p role="status" style={statusStyle}>{t('suiLedger.loading')}</p>}
              {failed && !snapshot && <div role="status" style={statusStyle}><p style={{ margin: '0 0 9px' }}>{t('suiLedger.unavailable')}</p><button type="button" className="soft-button" onClick={() => void refresh()}>{t('suiLedger.refresh')}</button></div>}
              {snapshot && snapshot.events.length === 0 && <p style={statusStyle}>{t('suiLedger.emptyEvents')}</p>}
              <div style={{ display: 'grid', gap: 8 }}>
                {snapshot?.events.slice(0, 12).map((event) => (
                  <article key={`${event.digest}-${event.kind}`} data-testid="onchain-ledger-event" style={{ ...cardStyle, padding: 11 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: 11 }}>{t(event.kind === 'proof' ? 'suiLedger.proofAnchored' : 'suiLedger.tipSent')}</strong>
                      <time style={{ color: '#6A879B', fontSize: 9, whiteSpace: 'nowrap' }}>{dateTime(event.timestamp)}</time>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7, color: '#52758B', fontSize: 10 }}>
                      <span>{t('suiLedger.transaction')}: {shortAddress(event.digest)}</span>
                      {event.category && <span>· {t('suiLedger.post')}: {t(`categories.${event.category}`)}</span>}
                      {event.amountMist && <span>· {formatSui(event.amountMist, language)}</span>}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
                      <span style={{ color: '#638196', fontSize: 9 }}>{shortAddress(event.sender)}</span>
                      <div style={{ display: 'flex', gap: 9 }}>
                        {event.walrusBlobId && <a data-testid="onchain-ledger-walrus-link" href={suiWalrusUrl(event.walrusBlobId)} target="_blank" rel="noreferrer" style={linkStyle}>{t('sui.onchainFooter.walrus')} <ExternalLink size={10} /></a>}
                        <a data-testid="onchain-ledger-tx-link" href={suiTransactionUrl(event.digest)} target="_blank" rel="noreferrer" style={linkStyle}>{t('suiLedger.transaction')} <ExternalLink size={10} /></a>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              </>}

              {activeTab === 'data' && <section data-testid="open-impact-data" style={{ display: 'grid', gap: 10 }}>
                {impactLoading && !impactRows && <p role="status" style={statusStyle}>{t('sui.openData.loading')}</p>}
                {impactFailed && !impactRows && <div role="alert" style={statusStyle}><p style={{ margin: '0 0 8px' }}>{t('sui.openData.unavailable')}</p><button type="button" className="soft-button" onClick={() => void loadOpenData(true)}>{t('suiLedger.refresh')}</button></div>}
                {impactRows && impactRows.length === 0 && <p style={statusStyle}>{t('sui.openData.empty')}</p>}
                {impactRows && impactRows.length > 0 && (() => {
                  const summary = summarizeOpenImpactData(impactRows)
                  const renderBars = (title: string, rows: Array<{ label: string; count: number }>, category = false) => {
                    const max = Math.max(1, ...rows.map((row) => row.count))
                    return <section style={cardStyle}>
                      <strong style={smallLabel}>{title}</strong>
                      <div style={{ display: 'grid', gap: 9 }}>
                        {rows.map((row) => <div key={row.label} data-testid={category ? 'open-data-category' : 'open-data-neighborhood'}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4, color: '#476B8A', fontSize: 10 }}><span>{category ? t(`categories.${row.label}`) : row.label}</span><strong>{row.count}</strong></div>
                          <div aria-hidden="true" style={{ height: 7, overflow: 'hidden', borderRadius: 99, background: '#E6F5FC' }}><div style={{ width: `${Math.max(5, row.count / max * 100)}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#7DD3FC,#0EA5E9)' }} /></div>
                        </div>)}
                      </div>
                    </section>
                  }
                  return <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                      <div style={cardStyle}><small style={metricLabel}>{t('sui.openData.totalActs')}</small><strong style={metricValue}>{summary.total}</strong></div>
                      <div style={cardStyle}><small style={metricLabel}>{t('sui.openData.neighborhoods')}</small><strong style={metricValue}>{summary.neighborhoods}</strong></div>
                      <div style={cardStyle}><small style={metricLabel}>{t('sui.openData.walrusRate')}</small><strong style={metricValue}>{summary.walrusPercent}%</strong></div>
                      <div style={cardStyle}><small style={metricLabel}>{t('sui.openData.suiRate')}</small><strong style={metricValue}>{summary.suiPercent}%</strong></div>
                    </div>
                    {renderBars(t('sui.openData.byNeighborhood'), summary.neighborhoodsByCount)}
                    {renderBars(t('sui.openData.byCategory'), summary.categoriesByCount, true)}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button type="button" data-testid="open-data-json-export" onClick={() => downloadOpenImpactJson(impactRows)} style={exportButton}><Download size={14} />{t('sui.openData.downloadJson')}</button>
                      <button type="button" data-testid="open-data-csv-export" onClick={() => downloadOpenImpactCsv(impactRows)} style={exportButton}><Download size={14} />{t('sui.openData.downloadCsv')}</button>
                    </div>
                  </>
                })()}
              </section>}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

const metricLabel = { display: 'block', color: '#62839A', fontSize: 9, lineHeight: 1.3, fontWeight: 750 } as const
const metricValue = { display: 'block', marginTop: 5, color: '#0C2D48', fontSize: 22, lineHeight: 1, letterSpacing: '-.05em' } as const
const smallLabel = { color: '#62839A', fontSize: 9, fontWeight: 800, marginBottom: 4 } as const
const statusStyle = { margin: 0, padding: 14, border: '1px solid #CDEAF7', borderRadius: 14, background: '#F4FBFF', color: '#52758B', fontSize: 12 } as const
const tabStyle = (active: boolean) => ({ flex: 1, minHeight: 36, border: 0, borderRadius: 10, background: active ? '#fff' : 'transparent', color: active ? '#087CAD' : '#62839A', boxShadow: active ? '0 2px 7px rgba(12,45,72,.08)' : 'none', fontSize: 11, fontWeight: 800 })
const exportButton = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 38, padding: '0 12px', border: '1px solid #B9E5F7', borderRadius: 12, background: '#F0F9FF', color: '#087CAD', fontSize: 10, fontWeight: 800 } as const
