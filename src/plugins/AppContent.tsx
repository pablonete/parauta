import type { PagePluginProps } from './registry'
import { parseAppBody } from './parse-app-body'

function AppBlock({ url, onComment }: { url: string; onComment?: (text: string) => void }) {
  return (
    <figure className="app-figure">
      {/* No allow-same-origin: the app runs in an opaque origin and cannot reach Parauta's page, storage or token. */}
      <iframe
        className="app-frame"
        title={`Embedded app: ${url}`}
        src={url}
        sandbox="allow-scripts allow-forms allow-popups"
        referrerPolicy="no-referrer"
        loading="lazy"
      />
      {onComment && (
        <button type="button" className="app-comment-button" onClick={() => onComment(`Re ${url}: `)}>
          Comment on this app
        </button>
      )}
      <figcaption>
        <a href={url} rel="noopener noreferrer" target="_blank">Open app in a new tab</a>
      </figcaption>
    </figure>
  )
}

export default function AppContent({ text, onReplyText }: PagePluginProps) {
  return (
    <>
      {parseAppBody(text).map((segment, index) =>
        segment.kind === 'text' ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <AppBlock key={index} url={segment.url} onComment={onReplyText} />
        ),
      )}
    </>
  )
}
