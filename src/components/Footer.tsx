import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import { LOGO_WALRUS_BLOB_ID, SUI_PACKAGE_ID, WALRUS_AGGREGATOR_URL } from '../lib/suiConfig'
import OnChainLedgerModal from './OnChainLedgerModal'

export default function Footer({ onStartTour }: { onStartTour?: () => void }) {
  const { t } = useLanguage()
  const packageReady = /^0x[a-fA-F0-9]{1,64}$/.test(SUI_PACKAGE_ID)
  const walrusUrl = LOGO_WALRUS_BLOB_ID
    ? `${WALRUS_AGGREGATOR_URL.replace(/\/$/, '')}/v1/blobs/${encodeURIComponent(LOGO_WALRUS_BLOB_ID)}`
    : 'https://docs.wal.app/'

  return (
    <footer data-testid="onchain-footer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap', margin: '30px 0 20px', padding: '14px 16px', border: '1px solid rgba(186,230,253,.9)', borderRadius: 20, background: 'rgba(255,255,255,.76)', color: '#476B8A', fontSize: 10 }}>
      <strong style={{ color: '#0C2D48' }}>{t('sui.onchainFooter.title')}</strong>
      {packageReady ? <a href={`https://suiscan.xyz/testnet/package/${encodeURIComponent(SUI_PACKAGE_ID)}`} target="_blank" rel="noreferrer" style={footerLink}>{t('sui.onchainFooter.package')} · {`${SUI_PACKAGE_ID.slice(0, 7)}…${SUI_PACKAGE_ID.slice(-5)}`} <ExternalLink size={11} /></a> : <span style={footerPill}>{t('sui.onchainFooter.packagePending')}</span>}
      <a href={walrusUrl} target="_blank" rel="noreferrer" style={footerLink}>{t('sui.onchainFooter.walrus')} <ExternalLink size={11} /></a>
      <span style={footerPill}><ShieldCheck size={12} />{t('sui.onchainFooter.pq')}</span>
      <OnChainLedgerModal />
      {onStartTour && <button data-testid="judge-tour-start" type="button" className="soft-button" onClick={onStartTour} style={footerLink}>{t('judgeTour.start')}</button>}
    </footer>
  )
}

const footerLink = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 10px', border: '1px solid #CDEAF7', borderRadius: 999, background: 'rgba(240,249,255,.8)', color: '#087CAD', fontWeight: 800, textDecoration: 'none' } as const
const footerPill = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 10px', border: '1px solid #D1ECF8', borderRadius: 999, background: 'rgba(255,255,255,.8)', color: '#476B8A', fontWeight: 800 } as const
