const MAX_VIDEOS = 10
const MEDIA_URL = /^https:\/\/[^\s<>"'`]+\.(?:mp4|webm|ogv|m4v|mov)(?:[?#][^\s<>"'`]*)?$/i

export type VideoSegment = { kind: 'text'; text: string } | { kind: 'video'; url: string }

// A video is a line holding only an https link to a direct media file. Any other
// line, and any other link, stays plain text.
export function parseVideoBody(text: string): VideoSegment[] {
  const segments: VideoSegment[] = []
  let pending: string[] = []
  let videos = 0
  const flush = () => {
    if (pending.length) segments.push({ kind: 'text', text: pending.join('\n') })
    pending = []
  }
  for (const line of text.split('\n')) {
    const candidate = line.trim()
    if (videos < MAX_VIDEOS && MEDIA_URL.test(candidate)) {
      flush()
      segments.push({ kind: 'video', url: candidate })
      videos++
    } else {
      pending.push(line)
    }
  }
  flush()
  return segments
}

export function formatTimestamp(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}
