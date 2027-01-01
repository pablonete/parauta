import { useRef } from 'react'
import type { PagePluginProps } from './registry'
import { formatTimestamp, parseVideoBody } from './parse-video-body'

function VideoBlock({ url, onComment }: { url: string; onComment?: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  return (
    <figure className="video-figure">
      <video ref={video} className="video-player" controls
        preload="metadata"
        playsInline
        // Lets the drawing export read the frame; hosts without CORS are retried without it.
        crossOrigin="anonymous"
        onError={(event) => {
          // Only a failed first load is retried; a later error is not a CORS problem.
          if (event.currentTarget.crossOrigin && event.currentTarget.readyState === 0) {
            event.currentTarget.removeAttribute('crossorigin')
            event.currentTarget.load()
          }
        }}
        src={url}
      >
        <a href={url} rel="noopener noreferrer" target="_blank">Open video</a>
      </video>
      {onComment && (
        <button
          type="button"
          className="video-comment-button"
          onClick={() => onComment(`${formatTimestamp(video.current?.currentTime ?? 0)} `)}
        >
          Comment at current time
        </button>
      )}
      <figcaption>
        <a href={url} rel="noopener noreferrer" target="_blank">Open video in a new tab</a>
      </figcaption>
    </figure>
  )
}

export default function VideoContent({ text, onReplyText }: PagePluginProps) {
  return (
    <>
      {parseVideoBody(text).map((segment, index) =>
        segment.kind === 'text' ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <VideoBlock key={index} url={segment.url} onComment={onReplyText} />
        ),
      )}
    </>
  )
}
