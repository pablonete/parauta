const MAX_APPS = 3
const MAX_URL_LENGTH = 2048
const UNSAFE = /[\s<>"'`\\]/

function isAppUrl(candidate: string): boolean {
  if (candidate.length > MAX_URL_LENGTH || UNSAFE.test(candidate)) return false
  try {
    const url = new URL(candidate)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

export type AppSegment = { kind: 'text'; text: string } | { kind: 'app'; url: string }

// An embedded app is a line holding only an https link. Any other line, and any
// other link, stays plain text.
export function parseAppBody(text: string): AppSegment[] {
  const segments: AppSegment[] = []
  let pending: string[] = []
  let apps = 0
  const flush = () => {
    if (pending.length) segments.push({ kind: 'text', text: pending.join('\n') })
    pending = []
  }
  for (const line of text.split('\n')) {
    const candidate = line.trim()
    if (apps < MAX_APPS && isAppUrl(candidate)) {
      flush()
      segments.push({ kind: 'app', url: new URL(candidate).href })
      apps++
    } else {
      pending.push(line)
    }
  }
  flush()
  return segments
}
