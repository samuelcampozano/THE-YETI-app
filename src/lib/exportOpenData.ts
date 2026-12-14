import { requireSupabase } from './supabase'

export type OpenImpactAct = {
  id: string
  author_name: string
  location: string | null
  category: string
  upvotes: number
  created_at: string
  proof_sha256: string | null
  walrus_blob_id: string | null
  sui_tx_digest: string | null
}

export type OpenImpactSummary = {
  total: number
  neighborhoods: number
  walrusPercent: number
  suiPercent: number
  neighborhoodsByCount: Array<{ label: string; count: number }>
  categoriesByCount: Array<{ label: string; count: number }>
}

const columns = 'id,author_name,location,category,upvotes,created_at,proof_sha256,walrus_blob_id,sui_tx_digest'

export async function fetchOpenImpactData(): Promise<OpenImpactAct[]> {
  const client = requireSupabase()
  const rows: OpenImpactAct[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('purity_acts').select(columns).order('created_at', { ascending: false }).range(offset, offset + pageSize - 1)
    if (error) throw error
    const page = (data ?? []) as OpenImpactAct[]
    rows.push(...page)
    if (page.length < pageSize) return rows
  }
}

function neighborhood(location: string | null) {
  if (!location?.trim()) return 'Manta'
  const value = location.toLocaleLowerCase()
  const names = ['el murciélago', 'tarqui', 'los esteros', 'san mateo', 'barbasquillo', 'universitaria', 'malecón escénico', 'malecón', 'santa marianita', 'piedra larga', 'umiña']
  const match = names.find((name) => value.includes(name))
  return match ? match.replace(/(^|\s)\S/g, (letter) => letter.toLocaleUpperCase()) : location.split(',')[0].trim()
}

export function summarizeOpenImpactData(rows: OpenImpactAct[]): OpenImpactSummary {
  const tally = (items: string[]) => Object.entries(items.reduce<Record<string, number>>((counts, label) => {
    counts[label] = (counts[label] ?? 0) + 1
    return counts
  }, {})).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  const count = rows.length
  return {
    total: count,
    neighborhoods: new Set(rows.map((row) => neighborhood(row.location))).size,
    walrusPercent: count ? Math.round(rows.filter((row) => Boolean(row.walrus_blob_id)).length / count * 100) : 0,
    suiPercent: count ? Math.round(rows.filter((row) => Boolean(row.sui_tx_digest)).length / count * 100) : 0,
    neighborhoodsByCount: tally(rows.map((row) => neighborhood(row.location))),
    categoriesByCount: tally(rows.map((row) => row.category)),
  }
}

function download(filename: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadOpenImpactJson(rows: OpenImpactAct[]) {
  download('yetipure-verified-impact.json', `${JSON.stringify(rows, null, 2)}\n`, 'application/json;charset=utf-8')
}

export function downloadOpenImpactCsv(rows: OpenImpactAct[]) {
  const fields: Array<keyof OpenImpactAct> = ['id', 'author_name', 'location', 'category', 'upvotes', 'created_at', 'proof_sha256', 'walrus_blob_id', 'sui_tx_digest']
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
  const csv = [fields.map(escape).join(','), ...rows.map((row) => fields.map((field) => escape(row[field])).join(','))].join('\r\n')
  download('yetipure-verified-impact.csv', `\uFEFF${csv}\r\n`, 'text/csv;charset=utf-8')
}
