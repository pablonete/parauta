import { useEffect, useLayoutEffect, useState } from 'react'
import type { PagePluginProps } from './registry'
import VideoContent from './VideoContent'
import {
  buildCommonsSearchUrl,
  COMMONS_QUERY_LIMIT,
  parseCommonsCommand,
  parseCommonsVideoResults,
  type CommonsVideoResult,
} from './parse-commons-media'

type SearchState =
  | { query: string; status: 'ready'; results: CommonsVideoResult[] }
  | { query: string; status: 'error'; message: string }

function searchErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'The search request failed.'
}

const settled = new Map<string, SearchState>()

export default function CommonsContent({ text, onReplyText, onBusyChange, isDescription }: PagePluginProps) {
  const command = isDescription ? parseCommonsCommand(text) : { query: null, text }
  const query = command.query
  const [search, setSearch] = useState<SearchState | null>(() => (query === null ? null : settled.get(query) ?? null))
  const queryError = query === null
    ? null
    : !query.trim()
      ? 'Add search terms after “commons:” to search Wikimedia Commons.'
      : query.length > COMMONS_QUERY_LIMIT
        ? `Keep Wikimedia Commons searches to ${COMMONS_QUERY_LIMIT} characters or fewer.`
        : null

  const currentSearch = search?.query === query ? search : null
  const busy = query !== null && queryError === null && !currentSearch
  useLayoutEffect(() => {
    onBusyChange?.(busy)
    return () => onBusyChange?.(false)
  }, [busy, onBusyChange])

  useEffect(() => {
    if (query === null || queryError !== null || settled.has(query)) return

    const controller = new AbortController()
    fetch(buildCommonsSearchUrl(query), { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`The media source returned HTTP ${response.status}.`)
        return response.json()
      })
      .then((payload: unknown) => {
        if (!controller.signal.aborted) {
          const ready: SearchState = { query, status: 'ready', results: parseCommonsVideoResults(payload) }
          settled.set(query, ready)
          setSearch(ready)
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) return
        setSearch({ query, status: 'error', message: searchErrorMessage(error) })
      })
    return () => controller.abort()
  }, [query, queryError])

  const multiple = currentSearch?.status === 'ready' && currentSearch.results.length > 1
  return (
    <>
      {query !== null && (
        <section className="commons-search" aria-labelledby="commons-search-title">
          <h2 id="commons-search-title">Wikimedia Commons videos</h2>
          {queryError && <p role="alert">Could not search Wikimedia Commons: {queryError}</p>}
          {!queryError && !currentSearch && <p role="status" aria-busy="true">Searching Wikimedia Commons…</p>}
          {currentSearch?.status === 'error' && <p role="alert">Could not search Wikimedia Commons: {currentSearch.message}</p>}
          {currentSearch?.status === 'ready' && currentSearch.results.length === 0 && (
            <p role="status">No videos found for “{query}”. Try another search.</p>
          )}
          {currentSearch?.status === 'ready' && currentSearch.results.map((result) => (
            <article className="commons-result" key={result.url}>
              <h3>
                {result.pageUrl
                  ? <a href={result.pageUrl} target="_blank" rel="noopener noreferrer">{result.title}</a>
                  : result.title}
              </h3>
              {result.license && <p className="commons-license">License: {result.license}</p>}
              <VideoContent
                text={result.url}
                onReplyText={onReplyText && ((reply) => onReplyText(multiple ? `${result.title} ${reply}` : reply))}
              />
            </article>
          ))}
        </section>
      )}
      <VideoContent text={command.text} onReplyText={onReplyText} />
    </>
  )
}
