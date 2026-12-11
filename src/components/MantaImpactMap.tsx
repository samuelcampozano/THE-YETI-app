import { useMemo, useState } from 'react'
import { ChevronDown, MapPin, X } from 'lucide-react'
import { useLanguage } from '../i18n/LanguageContext'
import type { PurityAct } from '../types/purity'

export type LocationKey = 'murcielago' | 'tarqui' | 'esteros' | 'sanMateo' | 'barbasquillo' | 'universitaria' | 'malecon' | 'centro'
type Props = { acts: PurityAct[]; activeLocation: LocationKey | null; onSelectLocation: (location: LocationKey) => void; onClearLocation: () => void }

const places: Array<{ id: LocationKey; x: number; y: number; textX: number; textY: number; anchor?: 'start' | 'end' }> = [
  { id: 'sanMateo', x: 72, y: 63, textX: 85, textY: 66 },
  { id: 'barbasquillo', x: 228, y: 104, textX: 242, textY: 107 },
  { id: 'murcielago', x: 355, y: 139, textX: 369, textY: 142 },
  { id: 'malecon', x: 442, y: 164, textX: 456, textY: 167 },
  { id: 'tarqui', x: 518, y: 188, textX: 504, textY: 191, anchor: 'end' },
  { id: 'esteros', x: 590, y: 205, textX: 576, textY: 208, anchor: 'end' },
  { id: 'universitaria', x: 282, y: 199, textX: 268, textY: 202, anchor: 'end' },
  { id: 'centro', x: 385, y: 220, textX: 399, textY: 223 },
]

export function getMantaLocationKey(location: string | null | undefined): LocationKey {
  const value = (location ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (value.includes('san mateo')) return 'sanMateo'
  if (value.includes('barbasquillo')) return 'barbasquillo'
  if (value.includes('murcielago')) return 'murcielago'
  if (value.includes('malecon') || value.includes('malecón')) return 'malecon'
  if (value.includes('tarqui') || value.includes('mercado')) return 'tarqui'
  if (value.includes('esteros')) return 'esteros'
  if (value.includes('universitaria')) return 'universitaria'
  return 'centro'
}

export default function MantaImpactMap({ acts, activeLocation, onSelectLocation, onClearLocation }: Props) {
  const { t } = useLanguage()
  const [expanded, setExpanded] = useState(() => typeof window !== 'undefined' && window.innerWidth > 640)
  const counts = useMemo(() => {
    const result = new Map<LocationKey, number>()
    for (const act of acts) {
      const key = getMantaLocationKey(act.location)
      result.set(key, (result.get(key) ?? 0) + 1)
    }
    return result
  }, [acts])

  return (
    <section data-testid="manta-impact-map" className="manta-map-card" style={cardStyle}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontFamily: 'Fredoka, sans-serif', fontSize: 19 }}>{t('mantaMap.title')}</h2>
          {expanded && <p style={{ margin: '3px 0 0', color: '#63829a', fontSize: 11 }}>{t('mantaMap.subtitle')}</p>}
        </div>
        <button type="button" className="soft-button" aria-expanded={expanded} aria-controls="manta-map-graphic" onClick={() => setExpanded((value) => !value)} style={toggleStyle}>
          <MapPin size={14} aria-hidden="true" />{expanded ? t('mantaMap.collapse') : t('mantaMap.expand')}<ChevronDown size={14} aria-hidden="true" style={{ transform: expanded ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />
        </button>
      </header>

      {activeLocation && <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
        <span data-testid="manta-map-active-filter" style={activeStyle}>{t('mantaMap.selected', { place: t(`mantaMap.places.${activeLocation}`) })}</span>
        <button data-testid="manta-map-clear" type="button" onClick={onClearLocation} aria-label={t('mantaMap.clear')} className="soft-button" style={{ ...toggleStyle, minHeight: 28, padding: '4px 8px' }}><X size={13} />{t('mantaMap.clear')}</button>
      </div>}

      {expanded && <div id="manta-map-graphic" style={{ overflow: 'hidden', marginTop: 8, borderRadius: 18, background: 'linear-gradient(110deg,#effaff,#f8fdff 62%,#e8f8ff)' }}>
        <svg viewBox="0 0 680 248" role="group" aria-label={t('mantaMap.mapLabel')} style={{ display: 'block', width: '100%', height: 'auto', minHeight: 174 }}>
          <defs>
            <linearGradient id="manta-water" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#d4f1ff" /><stop offset="1" stopColor="#b7e8fb" /></linearGradient>
            <filter id="manta-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          </defs>
          <rect width="680" height="248" fill="url(#manta-water)" />
          <path d="M0 16 C78 24 99 52 146 61 C194 71 200 91 246 91 C291 91 303 122 345 121 C385 120 397 147 442 151 C485 154 497 177 537 178 C580 180 594 201 638 205 C655 207 668 215 680 222 L680 248 L0 248Z" fill="#f5fbef" stroke="#a9d7b1" strokeWidth="3" />
          <path d="M0 29 C85 36 104 64 151 72 C197 81 204 102 250 101 C298 101 309 133 351 132 C392 131 404 158 448 162 C489 166 503 188 542 190 C585 191 601 213 644 217" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".8" />
          <path d="M16 209 C134 188 209 222 307 205 S493 224 655 192" fill="none" stroke="#cde9dc" strokeWidth="2" strokeDasharray="4 7" />
          <style>{'@keyframes manta-pulse{0%,100%{opacity:.18;transform:scale(.86)}50%{opacity:.38;transform:scale(1.15)}}.manta-pin-pulse{transform-box:fill-box;transform-origin:center;animation:manta-pulse 2.8s ease-in-out infinite}g[role="button"]:focus-visible circle:first-of-type{stroke:#075985;stroke-width:2}'}</style>
          <text x="26" y="232" fill="#6c9cb2" fontSize="10" fontWeight="700" letterSpacing="1.4">{t('mantaMap.pacific')}</text>
          <text x="555" y="34" fill="#698b72" fontSize="10" fontWeight="700">MANTA</text>
          {places.map((place) => {
            const count = counts.get(place.id) ?? 0
            const selected = activeLocation === place.id
            return <g key={place.id} role="button" tabIndex={0} aria-label={t('mantaMap.filter', { place: t(`mantaMap.places.${place.id}`) }) + ` · ${t('mantaMap.acts', { count })}`} aria-pressed={selected} data-testid="manta-map-pin" data-location={place.id} onClick={() => onSelectLocation(place.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectLocation(place.id) } }} style={{ cursor: 'pointer', outline: 'none' }}>
              <circle cx={place.x} cy={place.y} r={selected ? 18 : 14} fill="#38bdf8" opacity=".2" className="manta-pin-pulse" />
              <circle cx={place.x} cy={place.y} r={selected ? 9 : 7} fill={selected ? '#0284c7' : '#0ea5e9'} stroke="#fff" strokeWidth="3" filter="url(#manta-glow)" />
              <circle cx={place.x} cy={place.y} r="2.2" fill="#fff" />
              {count > 0 && <g><circle cx={place.x + 12} cy={place.y - 11} r="9" fill="#10b981" stroke="#fff" strokeWidth="2" /><text x={place.x + 12} y={place.y - 8} textAnchor="middle" fill="#fff" fontSize="8" fontWeight="800">{count}</text></g>}
              <text x={place.textX} y={place.textY} textAnchor={place.anchor ?? 'start'} fill="#315d75" fontSize="9" fontWeight={selected ? '800' : '600'}>{t(`mantaMap.places.${place.id}`)}</text>
            </g>
          })}
        </svg>
      </div>}
    </section>
  )
}

const cardStyle = { padding: '13px 16px 15px', margin: '0 0 12px', border: '1px solid #c5e9fb', borderRadius: 22, background: 'rgba(255,255,255,.82)', boxShadow: '0 10px 28px rgba(56,152,193,.08)' } as const
const toggleStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 34, padding: '6px 11px', border: '1px solid #c5e9fb', borderRadius: 999, background: '#fff', color: '#087cad', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' } as const
const activeStyle = { display: 'inline-flex', alignItems: 'center', padding: '5px 10px', borderRadius: 999, background: '#eaf8ff', color: '#087cad', fontSize: 11, fontWeight: 800 } as const
