const API_URL = 'https://commons.wikimedia.org/w/api.php'
const MAX_QUERY_LENGTH = 200
const MAX_RESULTS = 5
const VIDEO_PATH = /\.(?:mp4|webm|ogv|m4v|mov)$/i

export interface CommonsVideoResult {
  title: string
  url: string
  pageUrl: string | null
  license: string | null
}

export function parseCommonsCommand(text: string): { query: string | null; text: string } {
  const lines = text.split('\n')
  const index = lines.findIndex((line) => /^\s*commons\s*:/i.test(line))
  if (index < 0) return { query: null, text }
  const query = lines[index].replace(/^\s*commons\s*:/i, '').trim()
  lines.splice(index, 1)
  return { query, text: lines.join('\n') }
}

export function buildCommonsSearchUrl(query: string): string {
  const url = new URL(API_URL)
  url.search = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `filetype:video ${query}`,
    gsrnamespace: '6',
    gsrlimit: '20',
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    format: 'json',
    origin: '*',
  }).toString()
  return url.href
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeMediaUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'upload.wikimedia.org' || url.username || url.password) return null
    return VIDEO_PATH.test(url.pathname) ? url.href : null
  } catch {
    return null
  }
}

function safePageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname === 'commons.wikimedia.org' ? url.href : null
  } catch {
    return null
  }
}

function plainMetadata(value: unknown): string | null {
  if (!isRecord(value) || typeof value.value !== 'string') return null
  const text = value.value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, 120) : null
}

function rank(page: Record<string, unknown>): number {
  return typeof page.index === 'number' ? page.index : Number.MAX_SAFE_INTEGER
}

export function parseCommonsVideoResults(payload: unknown): CommonsVideoResult[] {
  if (!isRecord(payload)) throw new Error('The media source returned an invalid response.')
  if (isRecord(payload.error)) throw new Error('The media source could not complete the search.')
  const query = payload.query
  if (!isRecord(query)) throw new Error('The media source returned an invalid response.')
  if (query.pages === undefined) return []
  if (!isRecord(query.pages)) throw new Error('The media source returned an invalid response.')

  return Object.values(query.pages)
    .filter(isRecord)
    .sort((a, b) => rank(a) - rank(b))
    .flatMap((page) => {
      if (typeof page.title !== 'string' || !Array.isArray(page.imageinfo)) return []
      const info = page.imageinfo[0]
      if (!isRecord(info)) return []
      const url = safeMediaUrl(info.url)
      if (!url) return []
      const metadata = isRecord(info.extmetadata) ? info.extmetadata : {}
      return [{
        title: page.title.replace(/^File:/, ''),
        url,
        pageUrl: safePageUrl(info.descriptionurl),
        license: plainMetadata(metadata.LicenseShortName),
      }]
    })
    .slice(0, MAX_RESULTS)
}

export const COMMONS_QUERY_LIMIT = MAX_QUERY_LENGTH
