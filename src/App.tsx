import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Button, Heading, Text } from '@primer/react'
import PageDrawing, { type DrawingExport } from './PageDrawing'
import { exportTextSelectionPng } from './drawing-export'
import { selectPlugin } from './plugins/registry'

// The server's limit on images per comment.
const MAX_ATTACHMENTS = 10
import {
  parseRepositoryReference,
  readAdded,
  readHidden,
  visibleNotebooks,
  writeAdded,
  writeHidden,
} from './notebook-prefs'

export interface Notebook {
  id: string
  name: string
  description: string | null
  issueCount: number | null
  topics?: string[]
}

export interface Page {
  number: number
  title: string
  state: string
  body?: string
  labels: { name: string; color: string | null }[]
  assignee: { login: string; avatarUrl: string | null } | null
  updatedAt: string
}

function quoteText(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
}

export interface PageComment {
  id: number
  body: string
  author: string | null
  createdAt: string
}

interface TextCommentDraft {
  selectedText: string
  body: string
  screenshot: string
}

type State =
  | { status: 'loading' }
  | { status: 'locked'; message: string }
  | { status: 'error'; message: string }
  | { status: 'ready'; notebooks: Notebook[] }

const STORAGE_NAME = 'parauta.access'

// Kept in memory too, so a browser that blocks storage still works until reload.
let memoryToken: string | null = null

function readStoredToken() {
  try {
    return localStorage.getItem(STORAGE_NAME) ?? memoryToken
  } catch {
    return memoryToken
  }
}

function storeToken(token: string | null) {
  memoryToken = token
  try {
    if (token) localStorage.setItem(STORAGE_NAME, token)
    else localStorage.removeItem(STORAGE_NAME)
  } catch {
    // Storage is blocked: the in-memory copy is used instead.
  }
}

async function errorMessage(response: Response) {
  try {
    const body = (await response.json()) as { error?: unknown }
    if (typeof body.error === 'string') return body.error
  } catch {
    // Falls back to the status below.
  }
  return `Request failed (${response.status})`
}

export interface RecentIssue {
  notebookId: string
  notebookName: string
  number: number
  title: string
  updatedAt: string
}

type Loaded<T> = Exclude<State, { status: 'ready' }> | { status: 'ready'; data: T }

async function loadJson<T>(path: string, signal: AbortSignal): Promise<Loaded<T>> {
  const token = readStoredToken()
  const response = await fetch(path, {
    signal,
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  })
  const isJson = response.headers.get('content-type')?.includes('application/json')
  if (!isJson) {
    throw new Error(
      'The Parauta server did not answer. When using "npm run dev", also run "npm run dev:server".',
    )
  }
  if (response.status === 401) {
    return {
      status: 'locked',
      message: token
        ? 'That access token was not accepted.'
        : 'Enter the access token of this Parauta server.',
    }
  }
  if (response.status === 429) {
    throw new Error('GitHub rate limit reached. Try again in a few minutes.')
  }
  if (!response.ok) throw new Error(await errorMessage(response))
  return { status: 'ready', data: (await response.json()) as T }
}

async function lookupNotebook(id: string): Promise<Notebook> {
  const token = readStoredToken()
  const response = await fetch(`/api/notebooks/${id}`, {
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  })
  if (response.status === 404) throw new Error('That repository was not found or has no issues.')
  if (response.status === 401) throw new Error('The access token was not accepted.')
  if (response.status === 429) throw new Error('GitHub rate limit reached. Try again in a few minutes.')
  if (!response.ok) throw new Error(await errorMessage(response))
  const body = (await response.json()) as Partial<Notebook>
  return {
    id,
    name: body.name ?? id,
    description: body.description ?? null,
    issueCount: Array.isArray((body as { issues?: unknown }).issues)
      ? (body as { issues: unknown[] }).issues.length
      : (body.issueCount ?? null),
    topics: Array.isArray(body.topics) ? body.topics.filter((topic) => typeof topic === 'string') : [],
  }
}

function AddNotebookForm({ onAdd }: { onAdd: (notebook: Notebook) => void }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const id = parseRepositoryReference(url)
    if (!id) {
      setError('Paste a GitHub repository URL, like https://github.com/owner/repo.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      onAdd(await lookupNotebook(id))
      setUrl('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not add the notebook.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="notebook-status" onSubmit={submit}>
      <label htmlFor="notebook-url">Add a notebook by URL</label>
      <div className="token-row">
        <input
          id="notebook-url"
          className="token-input"
          type="text"
          inputMode="url"
          placeholder="https://github.com/owner/repo"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          autoComplete="off"
        />
        <Button type="submit" variant="primary" disabled={busy}>Add</Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}

function AccessTokenForm({ message, onSubmit }: { message: string; onSubmit: (token: string) => void }) {
  const [token, setToken] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (token.trim()) onSubmit(token.trim())
  }
  return (
    <form className="notebook-status" onSubmit={submit}>
      <p role="alert">{message}</p>
      <label htmlFor="access-token">Access token</label>
      <div className="token-row">
        <input
          id="access-token"
          className="token-input"
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
        />
        <Button type="submit" variant="primary">Unlock</Button>
      </div>
    </form>
  )
}

function useApi<T>(path: string) {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    loadJson<T>(path, controller.signal)
      .then(setState)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          message:
            error instanceof SyntaxError
              ? 'The server sent an unexpected response.'
              : error instanceof Error
                ? error.message
                : 'Unknown error',
        })
      })
    return () => controller.abort()
  }, [path, attempt])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  return { state, reload }
}

function formatUpdated(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { dateStyle: 'medium' })
}

function pageIsNewer(a: Page, b: Page) {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
}

function PageMeta({ page }: { page: Page }) {
  return (
    <>
      {page.labels.length > 0 && (
        <ul className="label-list" role="list" aria-label="Labels">
          {page.labels.map((label) => (
            <li
              key={label.name}
              className="label-chip"
              style={label.color ? { borderColor: `#${label.color}` } : undefined}
            >
              {label.name}
            </li>
          ))}
        </ul>
      )}
      {page.assignee && (
        <p className="page-assignee">
          {page.assignee.avatarUrl ? (
            <img className="avatar" src={page.assignee.avatarUrl} alt="" width={20} height={20} />
          ) : (
            <span className="avatar avatar-initial" aria-hidden="true">
              {page.assignee.login.charAt(0).toUpperCase()}
            </span>
          )}
          <span>
            <span className="visually-hidden">Assigned to </span>
            {page.assignee.login}
          </span>
        </p>
      )}
    </>
  )
}

// randomUUID is missing on plain HTTP origins.
function newRequestId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

const REPLY_MIN_HEIGHT = 64
const REPLY_DEFAULT_HEIGHT = 96

const REPLY_HANDLE_HEIGHT = 28

// The whole dock (handle included) never exceeds half the viewport.
function clampReplyHeight(value: number, viewportHeight: number) {
  const max = Math.max(REPLY_MIN_HEIGHT, Math.floor(viewportHeight / 2) - REPLY_HANDLE_HEIGHT)
  return Math.min(Math.max(value, REPLY_MIN_HEIGHT), max)
}

// Lists the numbered comments pinned on the drawing, with each position as a
// percentage of the image from its top-left corner. With several images (the
// screen was rotated), each position also says which image it refers to.
function pinListing(pins: DrawingExport['pins'], imageCount: number) {
  if (pins.length === 0) return ''
  const lines = pins.map(
    ({ number, text, x, y, image }) =>
      `${number}. ${text.replace(/\s*\n\s*/g, ' ')} (${imageCount > 1 ? `image ${image}, ` : ''}${Math.round(x * 100)}% from left, ${Math.round(y * 100)}% from top)`,
  )
  return `Numbered comments on the drawing:\n\n${lines.join('\n')}`
}

function ReplyInput({
  notebookId,
  pageNumber,
  textComments,
  drawing,
  onPosted,
  onClearTextComments,
  onRemoveTextComment,
  insertRef,
}: {
  notebookId: string
  pageNumber: number
  textComments: TextCommentDraft[]
  drawing: DrawingExport | null
  onPosted: () => void
  onClearTextComments: () => void
  onRemoveTextComment: (index: number) => void
  insertRef: { current: ((text: string) => void) | null }
}) {
  const [requestedHeight, setRequestedHeight] = useState(REPLY_DEFAULT_HEIGHT)
  const [viewportHeight, setViewportHeight] = useState(() => window.innerHeight)
  const [text, setText] = useState('')
  const [previewOpen, setPreviewOpen] = useState(false)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [replyBackTo, setReplyBackTo] = useState<string | null>(null)
  // The same payload keeps its request id, so retrying a failed post never
  // duplicates the comment; a changed payload gets a new one.
  const lastRequest = useRef<{ fingerprint: string; id: string } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuOpenRef = useRef(false)
  useEffect(() => {
    menuOpenRef.current = menuOpen
  }, [menuOpen])
  const inputRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const ref = insertRef
    ref.current = (value) => {
      setText((current) => (current && !current.endsWith('\n') ? `${current}\n` : current) + value)
      inputRef.current?.focus()
    }
    return () => {
      ref.current = null
    }
  }, [insertRef])
  const cancelPreviewRef = useRef<HTMLButtonElement>(null)
  const previewDialogRef = useRef<HTMLElement>(null)
  const height = clampReplyHeight(requestedHeight, viewportHeight)
  const maxHeight = clampReplyHeight(Infinity, viewportHeight)
  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--reply-height', `${height}px`)
    return () => {
      root.style.removeProperty('--reply-height')
    }
  }, [height])
  const [targetVersion, setTargetVersion] = useState(0)
  useEffect(() => {
    let cancelled = false
    const token = readStoredToken()
    fetch(`/api/repos/${notebookId}/issues/${pageNumber}/reply-back`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    })
      .then(async (response) => {
        if (!response.ok) return null
        const data = (await response.json()) as { assignee?: unknown } | null
        return typeof data?.assignee === 'string' ? data.assignee : null
      })
      .catch(() => null)
      .then((assignee) => {
        if (!cancelled) setReplyBackTo(assignee)
      })
    return () => {
      cancelled = true
    }
  }, [notebookId, pageNumber, targetVersion])
  const setHeight = (value: number) => setRequestedHeight(clampReplyHeight(value, window.innerHeight))
  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const startY = event.clientY
    const startHeight = height
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const move = (moveEvent: PointerEvent) => setHeight(startHeight + startY - moveEvent.clientY)
    const stop = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', stop)
      target.removeEventListener('pointercancel', stop)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', stop)
    target.addEventListener('pointercancel', stop)
  }
  const onHandleKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowUp') setHeight(height + 24)
    else if (event.key === 'ArrowDown') setHeight(height - 24)
    else return
    event.preventDefault()
  }
  useEffect(() => {
    if (!previewOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (!posting) cancelPreviewRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (posting) return
        if (menuOpenRef.current) {
          setMenuOpen(false)
          return
        }
        setPreviewOpen(false)
        inputRef.current?.focus()
        return
      }
      if (event.key === 'Tab') {
        const dialog = previewDialogRef.current
        const focusable = dialog?.querySelectorAll<HTMLElement>('button:not([disabled])')
        if (!dialog || !focusable?.length) {
          event.preventDefault()
          dialog?.focus()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (!dialog.contains(document.activeElement)) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target.focus()
        } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [previewOpen, posting])
  const postReply = async (replyBack: boolean) => {
    if ((!text.trim() && textComments.length === 0 && !drawing) || posting || (replyBack && !replyBackTo)) return
    setPosting(true)
    setError(null)
    setMenuOpen(false)
    try {
      const token = readStoredToken()
      const commentBlocks = textComments.map(
        ({ selectedText, body }, index) => `**Comment ${index + 1}**\n\n${quoteText(selectedText)}\n\n${body}`,
      )
      const replyBody = [text.trim(), ...commentBlocks, drawing ? pinListing(drawing.pins, drawing.imageCount) : ''].filter(Boolean).join('\n\n')
      const drawingImages = drawing ? await drawing.exportPng() : []
      // The server accepts a limited number of images; comments past it keep their text only.
      const screenshotSlots = Math.max(0, MAX_ATTACHMENTS - drawingImages.length)
      const attachments = [
        ...textComments.flatMap(({ screenshot }, index) =>
          index < screenshotSlots
            ? [{ contentType: 'image/png', data: screenshot, alt: `Screenshot for in-place comment ${index + 1}` }]
            : [],
        ),
        ...drawingImages.map((data, index) => ({
          contentType: 'image/png',
          data,
          alt: drawingImages.length > 1 ? `Drawing ${index + 1}` : 'Drawing',
        })),
      ]
      const send = (withImages: boolean) => {
        let payload: { body: string; requestId?: string; attachments?: typeof attachments } = { body: replyBody }
        if (withImages) {
          const fingerprint = JSON.stringify([replyBody, attachments])
          if (lastRequest.current?.fingerprint !== fingerprint) {
            lastRequest.current = { fingerprint, id: newRequestId() }
          }
          payload = { body: replyBody, requestId: lastRequest.current.id, attachments }
        }
        return fetch(
          `/api/repos/${notebookId}/issues/${pageNumber}/${replyBack ? 'reply-back' : withImages ? 'comments/images' : 'comments'}`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(payload),
          },
        )
      }
      let response = await send(attachments.length > 0)
      // Without gh on the server, selection screenshots are skipped but the reply still posts.
      if (response.status === 501 && drawingImages.length === 0) response = await send(false)
      if (!response.ok) throw new Error(await errorMessage(response))
      const result = replyBack ? ((await response.json()) as { assigned?: boolean; assignee?: string }) : null
      setNotice(
        result && result.assigned === false
          ? `Your reply was posted, but the issue could not be assigned back to ${result.assignee ?? replyBackTo}. Assign it manually; do not post the reply again.`
          : null,
      )
      lastRequest.current = null
      setText('')
      onClearTextComments()
      setPreviewOpen(false)
      inputRef.current?.focus()
      onPosted()
      setTargetVersion((value) => value + 1)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not post reply.')
    } finally {
      setPosting(false)
    }
  }
  const defaultReplyBack = replyBackTo !== null
  const pinCount = drawing?.pins.length ?? 0
  const drawingCount = drawing?.hasStrokes || drawing?.hasImage ? 1 : 0
  const textCount = textComments.length + (text.trim() ? 1 : 0)
  const feedbackCount = textCount + drawingCount + pinCount
  return (
    <div className="reply-dock">
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize reply input"
        aria-valuemin={REPLY_MIN_HEIGHT}
        aria-valuemax={maxHeight}
        aria-valuenow={height}
        tabIndex={0}
        className="reply-handle"
        onPointerDown={startDrag}
        onKeyDown={onHandleKey}
      />
      <textarea
        ref={inputRef}
        aria-label="Reply"
        className="reply-input"
        placeholder="Write a reply…"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          // Cells copied from a spreadsheet carry text and an image; keep the text
          if (event.clipboardData.types.includes('text/plain')) return
          const files = Array.from(event.clipboardData.files)
          if (!files.some((file) => file.type.startsWith('image/'))) return
          const target = document.getElementById('drawing-paste')
          if (!target) return
          event.preventDefault()
          target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: event.clipboardData }))
        }}
      />
      {feedbackCount > 0 && (
        <p className="reply-counter">
          <span aria-hidden="true">{feedbackCount} 💬</span>
          <span className="visually-hidden">
            Feedback in this reply: {[
              textCount > 0 && `${textCount} ${textCount === 1 ? 'text comment' : 'text comments'}`,
              drawingCount > 0 && '1 drawing',
              pinCount > 0 && `${pinCount} ${pinCount === 1 ? 'numbered comment' : 'numbered comments'}`,
            ].filter(Boolean).join(' and ')}
          </span>
        </p>
      )}
      <Button
        className="reply-preview-button"
        disabled={feedbackCount === 0 || posting}
        onClick={() => {
          setError(null)
          setMenuOpen(false)
          setPreviewOpen(true)
        }}
      >
        Preview reply
      </Button>
      {notice && (
        <p role="alert" className="reply-notice">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </p>
      )}
      {previewOpen && (
        <div className="reply-preview-backdrop">
          <section
            ref={previewDialogRef}
            className="reply-preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reply-preview-title"
            tabIndex={-1}
          >
            <h2 id="reply-preview-title">Preview reply</h2>
            <div className="reply-preview-scroll">
            {text.trim() && <pre className="reply-preview-text">{text}</pre>}
            {textComments.map((comment, index) => (
              <section key={`${index}:${comment.selectedText}`} className="reply-text-comment">
                <h3>Text comment</h3>
                <p className="reply-text-comment-number">Comment {index + 1}</p>
                <blockquote>{comment.selectedText}</blockquote>
                <p>{comment.body}</p>
                <img
                  className="reply-text-comment-image"
                  src={`data:image/png;base64,${comment.screenshot}`}
                  alt={`Screenshot for in-place comment ${index + 1}`}
                />
                <Button size="small" disabled={posting} onClick={() => onRemoveTextComment(index)}>
                  Remove comment {index + 1}
                </Button>
              </section>
            ))}
            {textComments.length > MAX_ATTACHMENTS - (drawing?.imageCount ?? 0) && (
              <p>Only the first {Math.max(0, MAX_ATTACHMENTS - (drawing?.imageCount ?? 0))} comments get a screenshot; the others are posted as text only. Remove comments to attach more.</p>
            )}
            {drawing && (
              <section className="reply-text-comment">
                <h3>Drawing</h3>
                <p>
                  {drawing.hasImage
                    ? 'The pasted screenshot is attached with your drawing and comments.'
                    : 'The drawing is attached as an image over the page text.'}
                </p>
                {drawing.blackFrames && <p>The video host does not allow reading frames, so the video appears black in the image.</p>}
                {drawing.pins.length > 0 && <pre className="reply-preview-text">{pinListing(drawing.pins, drawing.imageCount)}</pre>}
              </section>
            )}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="reply-preview-actions">
              <Button
                ref={cancelPreviewRef}
                onClick={() => {
                  setMenuOpen(false)
                  setPreviewOpen(false)
                  inputRef.current?.focus()
                }}
                disabled={posting}
              >
                Cancel
              </Button>
              <div className="reply-split">
                <Button
                  variant="primary"
                  onClick={() => postReply(defaultReplyBack)}
                  disabled={posting}
                >
                  {posting ? 'Posting…' : defaultReplyBack ? 'Reply back' : 'Post reply'}
                </Button>
                <Button
                  variant="primary"
                  aria-label="Choose how to reply"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((open) => !open)}
                  disabled={posting}
                >
                  ▾
                </Button>
                {menuOpen && (
                  <div role="menu" aria-label="Reply options" className="reply-menu">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!replyBackTo}
                      onClick={() => postReply(true)}
                    >
                      Reply back{replyBackTo ? ` to ${replyBackTo}` : ''}
                    </button>
                    <button type="button" role="menuitem" onClick={() => postReply(false)}>
                      Reply
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function PageView({
  notebook,
  notebooks,
  page,
  pages,
  onOpenNotebook,
  onOpenPage,
  onBack,
}: {
  notebook: Notebook
  notebooks: Notebook[]
  page: Page
  pages: Page[]
  onOpenNotebook: (id: string) => void
  onOpenPage: (number: number) => void
  onBack: () => void
}) {
  const repos = notebooks.some((item) => item.id === notebook.id) ? notebooks : [notebook, ...notebooks]
  const issues = pages.some((item) => item.number === page.number) ? pages : [page, ...pages]
  const { state: commentsState, reload: reloadComments } = useApi<PageComment[]>(
    `/api/notebooks/${notebook.id}/issues/${page.number}/comments`,
  )
  const comments = commentsState.status === 'ready' ? commentsState.data : []
  const [selectedCommentId, setSelectedCommentId] = useState<number | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [commentsPanelOpen, setCommentsPanelOpen] = useState(false)
  const [textComments, setTextComments] = useState<TextCommentDraft[]>([])
  const [selection, setSelection] = useState<{ text: string; left: number; top: number } | null>(null)
  const [drawingPage, setDrawingPage] = useState<string | number | null>(null)
  const [drawingExport, setDrawingExport] = useState<DrawingExport | null>(null)
  const [drawingVersion, setDrawingVersion] = useState(0)
  const handleExportChange = useCallback(
    (next: DrawingExport | null) => setDrawingExport(next),
    [],
  )
  const drawing = drawingPage === (selectedCommentId ?? 'description')
  const [commentDraft, setCommentDraft] = useState('')
  const [commentPopupOpen, setCommentPopupOpen] = useState(false)
  const [capturingTextComment, setCapturingTextComment] = useState(false)
  const captureCancelled = useRef(false)
  const [textCommentCaptureError, setTextCommentCaptureError] = useState<string | null>(null)
  const pageBodyRef = useRef<HTMLDivElement>(null)
  const historySummaryRef = useRef<HTMLElement>(null)
  const commentsPanelTriggerRef = useRef<HTMLButtonElement>(null)
  const commentsPanelRef = useRef<HTMLElement>(null)
  const selectedComment = comments.find((comment) => comment.id === selectedCommentId)
  const pluginSelection = selectPlugin(notebook.topics)
  const insertRef = useRef<((text: string) => void) | null>(null)
  const insertReplyText = (value: string) => insertRef.current?.(value)
  const [pluginBusy, setPluginBusy] = useState(false)
  const renderBody = (text: string, isDescription = false) =>
    pluginSelection.kind === 'plugin'
      ? <pluginSelection.plugin.Content text={text} onReplyText={insertReplyText} onBusyChange={setPluginBusy} isDescription={isDescription} />
      : text
  const selectHistoryEntry = (id: number | null) => {
    setSelectedCommentId(id)
    setDrawingPage(null)
    setHistoryOpen(false)
    historySummaryRef.current?.focus()
  }
  const historyCount =
    commentsState.status === 'ready'
      ? ` (${comments.length} ${comments.length === 1 ? 'comment' : 'comments'})`
      : ''
  const commentCount = commentsState.status === 'ready' ? ` (${comments.length})` : ''

  useEffect(() => {
    if (!commentsPanelOpen) return
    const previousBodyOverflow = document.body.style.overflow
    const previousDocumentOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    commentsPanelRef.current?.focus()
    const handlePanelKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCommentsPanelOpen(false)
        commentsPanelTriggerRef.current?.focus()
        return
      }
      if (event.key === 'Tab') {
        const panel = commentsPanelRef.current
        const focusable = panel?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), summary, [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        if (!panel || !focusable?.length) {
          event.preventDefault()
          panel?.focus()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (!panel.contains(document.activeElement)) {
          event.preventDefault()
          const target = event.shiftKey ? last : first
          target.focus()
          return
        }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', handlePanelKeyDown)
    return () => {
      window.removeEventListener('keydown', handlePanelKeyDown)
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousDocumentOverflow
    }
  }, [commentsPanelOpen])

  const closeCommentsPanel = () => {
    setCommentsPanelOpen(false)
    commentsPanelTriggerRef.current?.focus()
  }

  const selectionRangeRef = useRef<Range | null>(null)
  const commentPopupOpenRef = useRef(false)
  const popupHeightRef = useRef(320)
  const commentPopupRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    commentPopupOpenRef.current = commentPopupOpen
  }, [commentPopupOpen])
  const placeSelection = (range: Range, popupOpen = commentPopupOpenRef.current) => {
    const rect = range.getBoundingClientRect()
    const popupHeight = popupOpen ? popupHeightRef.current : 52
    return {
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)),
      top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - popupHeight - 8)),
    }
  }
  useLayoutEffect(() => {
    const popup = commentPopupRef.current
    const range = selectionRangeRef.current
    if (!commentPopupOpen || !popup || !range) return
    popupHeightRef.current = popup.offsetHeight
    const position = placeSelection(range, true)
    setSelection((current) => (current ? { ...current, ...position } : current))
  }, [commentPopupOpen])
  useEffect(() => {
    const handleSelectionChange = () => {
      if (commentPopupOpenRef.current) return
      const currentSelection = window.getSelection()
      const body = pageBodyRef.current
      const clear = () => {
        selectionRangeRef.current = null
        setSelection(null)
      }
      if (!currentSelection?.rangeCount || !body) return clear()
      const range = currentSelection.getRangeAt(0).cloneRange()
      if (!range.intersectsNode(body)) return clear()
      // Drags often end in the reply dock; keep only the part inside the page text.
      if (!body.contains(range.startContainer)) range.setStart(body, 0)
      if (!body.contains(range.endContainer)) range.setEnd(body, body.childNodes.length)
      // The author line of a history comment is not part of the commented text.
      const authorLine = body.querySelector('.page-comment-author')
      if (authorLine && range.intersectsNode(authorLine)) {
        if (range.comparePoint(authorLine, authorLine.childNodes.length) > 0) return clear()
        range.setStartAfter(authorLine)
      }
      const selectedText = range.toString().trim()
      if (!selectedText) return clear()
      selectionRangeRef.current = range
      setCommentDraft('')
      setTextCommentCaptureError(null)
      setSelection({ text: selectedText, ...placeSelection(range) })
    }
    document.addEventListener('selectionchange', handleSelectionChange)
    return () => document.removeEventListener('selectionchange', handleSelectionChange)
  }, [])
  const hasSelection = selection !== null
  useEffect(() => {
    if (!hasSelection) return
    const reposition = () => {
      const range = selectionRangeRef.current
      if (!range) return
      const position = placeSelection(range)
      setSelection((current) =>
        current && (current.left !== position.left || current.top !== position.top)
          ? { ...current, ...position }
          : current,
      )
    }
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    return () => {
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
    }
  }, [hasSelection])
  useEffect(() => {
    if (!selection) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        captureCancelled.current = true
        setSelection(null)
        setCommentDraft('')
        setCommentPopupOpen(false)
        setTextCommentCaptureError(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [selection])
  const addTextComment = async () => {
    const body = commentDraft.trim()
    const range = selectionRangeRef.current
    const pageBody = pageBodyRef.current
    if (!body || !selection || !range || !pageBody || capturingTextComment) return
    setTextCommentCaptureError(null)
    captureCancelled.current = false
    setCapturingTextComment(true)
    try {
      const screenshot = await exportTextSelectionPng(pageBody, range)
      if (captureCancelled.current) return
      setTextComments((current) => [...current, { selectedText: selection.text, body, screenshot }])
      setCommentDraft('')
      setSelection(null)
      setCommentPopupOpen(false)
      window.getSelection()?.removeAllRanges()
    } catch (failure) {
      setTextCommentCaptureError(failure instanceof Error ? failure.message : 'Could not capture the selected text.')
    } finally {
      setCapturingTextComment(false)
    }
  }

  return (
    <article aria-label={`Page #${page.number}`} className="notebook-section">
      <header className="page-header">
        <Button onClick={onBack}>← Pages</Button>
        <div className="page-nav">
          <select
            aria-label="Repository"
            className="page-select"
            value={notebook.id}
            onChange={(event) => onOpenNotebook(event.target.value)}
          >
            {repos.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
          <select
            aria-label="Issue"
            className="page-select"
            value={page.number}
            onChange={(event) => onOpenPage(Number(event.target.value))}
          >
            {issues.map((item) => (
              <option key={item.number} value={item.number}>#{item.number} {item.title}</option>
            ))}
          </select>
        </div>
        <Text as="p" className="notebook-meta page-number">#{page.number}</Text>
        <Heading as="h2" className="page-heading">{page.title}</Heading>
        <PageMeta page={page} />
        <details open={historyOpen} className="history-dropdown">
          <summary
            ref={historySummaryRef}
            onClick={(event) => {
              event.preventDefault()
              setHistoryOpen((open) => !open)
            }}
          >
            History{historyCount}
          </summary>
          <div className="history-options">
            <button
              type="button"
              className="history-option"
              aria-pressed={selectedCommentId === null}
              onClick={() => selectHistoryEntry(null)}
            >
              Description
            </button>
            {comments.map((comment) => (
              <button
                key={comment.id}
                type="button"
                className="history-option"
                aria-pressed={selectedCommentId === comment.id}
                onClick={() => selectHistoryEntry(comment.id)}
              >
                <span className="history-author">{comment.author ?? 'Unknown author'}</span>
                <time dateTime={comment.createdAt}>{formatUpdated(comment.createdAt)}</time>
              </button>
            ))}
          </div>
        </details>
        {!commentsPanelOpen && commentsState.status === 'loading' && (
          <p role="status" className="history-status">Loading comments…</p>
        )}
        {!commentsPanelOpen && commentsState.status === 'locked' && (
          <p role="alert" className="history-status">Could not load comments: {commentsState.message}</p>
        )}
        {!commentsPanelOpen && commentsState.status === 'error' && (
          <div className="history-status">
            <p role="alert">Could not load comments: {commentsState.message}</p>
            <Button size="small" onClick={reloadComments}>Try again</Button>
          </div>
        )}
        <Button
          ref={commentsPanelTriggerRef}
          className="comments-panel-trigger"
          aria-controls="comments-panel"
          aria-expanded={commentsPanelOpen}
          onClick={() => setCommentsPanelOpen(true)}
        >
          Comments{commentCount}
        </Button>
        {commentsPanelOpen && (
          <>
            <button
              type="button"
              className="comments-panel-backdrop"
              aria-label="Close comments panel"
              tabIndex={-1}
              onClick={closeCommentsPanel}
            />
            <aside
              id="comments-panel"
              ref={commentsPanelRef}
              className="comments-panel"
              role="dialog"
              aria-label="Comments panel"
              aria-modal="true"
              tabIndex={-1}
            >
              <header className="comments-panel-header">
                <Heading as="h3" className="comments-panel-title">
                  Comments{commentCount}
                </Heading>
                <Button className="comments-panel-close" onClick={closeCommentsPanel}>
                  Close comments
                </Button>
              </header>
              {commentsState.status === 'loading' && (
                <p role="status">Loading comments…</p>
              )}
              {commentsState.status === 'locked' && (
                <p role="alert">Could not load comments: {commentsState.message}</p>
              )}
              {commentsState.status === 'error' && (
                <div>
                  <p role="alert">Could not load comments: {commentsState.message}</p>
                  <Button size="small" onClick={reloadComments}>Try again</Button>
                </div>
              )}
              {commentsState.status === 'ready' && comments.length === 0 && (
                <p>No comments yet.</p>
              )}
              {comments.map((comment) => (
                <details key={comment.id} className="comment-entry">
                  <summary>
                    <span className="history-author">{comment.author ?? 'Unknown author'}</span>
                    <time dateTime={comment.createdAt}>{formatUpdated(comment.createdAt)}</time>
                  </summary>
                  <div className="comment-entry-body">
                    {comment.body || 'No comment text.'}
                  </div>
                </details>
              ))}
            </aside>
          </>
        )}
      </header>
      {pluginSelection.kind === 'notice' && <p role="status" className="plugin-notice">{pluginSelection.message}</p>}
      <PageDrawing key={`${selectedCommentId ?? 'description'}:${drawingVersion}`} markingDisabled={pluginBusy} onExportChange={handleExportChange} onModeChange={(mode) => setDrawingPage(mode === 'read' ? null : (selectedCommentId ?? 'description'))}>
        <div ref={pageBodyRef} className="page-body">
          {selectedComment ? (
            <>
              <p className="page-comment-author">Comment by {selectedComment.author ?? 'Unknown author'}</p>
              {renderBody(selectedComment.body || 'No comment text.')}
            </>
          ) : (
            renderBody(page.body?.trim() || 'No description.', true)
          )}
        </div>
      </PageDrawing>
      {selection && !drawing && (
        <div className="text-comment-anchor" style={{ left: selection.left, top: selection.top }}>
          {!commentPopupOpen && (
            <Button
              className="text-comment-trigger"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setCommentPopupOpen(true)}
            >
              Comment on selected text
            </Button>
          )}
          {commentPopupOpen && (
            <div ref={commentPopupRef} className="text-comment-popup" role="dialog" aria-label="Comment on selected text">
              <p className="text-comment-quote">{selection.text}</p>
              <label htmlFor="selected-text-comment">Comment</label>
              <textarea
                id="selected-text-comment"
                autoFocus
                disabled={capturingTextComment}
                value={commentDraft}
                onChange={(event) => setCommentDraft(event.target.value)}
              />
              {textCommentCaptureError && <p role="alert">{textCommentCaptureError}</p>}
              <div className="text-comment-actions">
                <Button size="small" disabled={capturingTextComment} onClick={() => { setSelection(null); setCommentDraft(''); setCommentPopupOpen(false); setTextCommentCaptureError(null) }}>
                  Cancel
                </Button>
                <Button size="small" variant="primary" disabled={!commentDraft.trim() || capturingTextComment} onClick={addTextComment}>
                  {capturingTextComment ? 'Capturing…' : 'Add comment'}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      <ReplyInput
        key={`${notebook.id}#${page.number}`}
        notebookId={notebook.id}
        pageNumber={page.number}
        textComments={textComments}
        drawing={drawingExport}
        onPosted={() => {
          reloadComments()
          setDrawingPage(null)
          setDrawingVersion((value) => value + 1)
        }}
        insertRef={insertRef}
        onClearTextComments={() => setTextComments([])}
        onRemoveTextComment={(index) => setTextComments((current) => current.filter((_, position) => position !== index))}
      />
    </article>
  )
}

function NotebookView({
  notebook,
  notebooks,
  pageNumber,
  onOpenNotebook,
  onOpenPage,
  onBack,
}: {
  notebook: Notebook
  notebooks: Notebook[]
  pageNumber: number | null
  onOpenNotebook: (id: string) => void
  onOpenPage: (number: number | null) => void
  onBack: () => void
}) {
  const { state, reload } = useApi<Page[]>(`/api/notebooks/${notebook.id}/issues`)
  const pages =
    state.status === 'ready'
      ? state.data.filter((issue) => issue.state === 'open').sort(pageIsNewer)
      : []
  const current =
    pageNumber === null || state.status !== 'ready'
      ? null
      : (state.data.find((issue) => issue.number === pageNumber) ?? null)
  if (current) {
    return (
      <PageView
        key={`${notebook.id}:${current.number}`}
        notebook={notebook}
        notebooks={notebooks}
        page={current}
        pages={pages}
        onOpenNotebook={onOpenNotebook}
        onOpenPage={onOpenPage}
        onBack={() => onOpenPage(null)}
      />
    )
  }
  return (
    <section aria-labelledby="pages-heading" className="notebook-section">
      <Button onClick={onBack}>← Notebooks</Button>
      <Heading as="h2" id="pages-heading" className="notebook-heading page-heading">
        {notebook.name}
      </Heading>
      <div role="status" className="notebook-status">
        {state.status === 'loading' && 'Loading pages…'}
        {state.status === 'ready' && pages.length === 0 && 'No open pages in this notebook.'}
      </div>
      {state.status === 'locked' && (
        <div className="notebook-status">
          <p role="alert">{state.message}</p>
          <Button onClick={onBack}>Back to notebooks</Button>
        </div>
      )}
      {state.status === 'error' && (
        <div className="notebook-status">
          <p role="alert">Could not load pages: {state.message}</p>
          <Button onClick={reload}>Try again</Button>
        </div>
      )}
      {pages.length > 0 && (
        <ul className="notebook-list" role="list">
          {pages.map((page) => (
            <li key={page.number} className="notebook-card page-card">
              <Text as="p" className="notebook-meta page-number">#{page.number}</Text>
              <Heading as="h3" className="notebook-name">
                <button type="button" className="notebook-open" onClick={() => onOpenPage(page.number)}>
                  {page.title}
                </button>
              </Heading>
              <PageMeta page={page} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default function App() {
  const [opened, setOpened] = useState<Notebook | null>(null)
  const [pageNumber, setPageNumber] = useState<number | null>(null)
  // Extra: when the recent issues can't load, the notebooks still show.
  const { state: recentState, reload: reloadRecent } = useApi<RecentIssue[]>('/api/recent-issues')
  const { state, reload: reloadNotebooks } = useApi<Notebook[]>('/api/notebooks')
  const reload = () => {
    reloadNotebooks()
    reloadRecent()
  }
  const [hiddenIds, setHiddenIds] = useState(readHidden)
  const [added, setAdded] = useState(readAdded)

  const hide = (id: string) => {
    const next = [...hiddenIds, id]
    setHiddenIds(next)
    writeHidden(next)
  }
  const restore = (id: string) => {
    const next = hiddenIds.filter((value) => value.toLowerCase() !== id.toLowerCase())
    setHiddenIds(next)
    writeHidden(next)
  }
  const addNotebook = (notebook: Notebook) => {
    restore(notebook.id)
    const next = [...added.filter((item) => item.id.toLowerCase() !== notebook.id.toLowerCase()), notebook]
    setAdded(next)
    writeAdded(next)
  }
  const backfillTried = useRef(new Set<string>())
  useEffect(() => {
    // Entries saved before topics were stored need them for plugins to activate.
    for (const item of added.filter((entry) => !entry.topics && !backfillTried.current.has(entry.id))) {
      backfillTried.current.add(item.id)
      lookupNotebook(item.id).then(
        (found) =>
          setAdded((current) => {
            const next = current.map((entry) => (entry.id === item.id ? { ...entry, topics: found.topics } : entry))
            writeAdded(next)
            return next
          }),
        () => undefined,
      )
    }
  }, [added])
  const hiddenLower = new Set(hiddenIds.map((id) => id.toLowerCase()))
  const recentShown =
    recentState.status === 'ready' && Array.isArray(recentState.data)
      ? recentState.data
          .filter(
            (issue) =>
              typeof issue?.notebookId === 'string' &&
              typeof issue.number === 'number' &&
              typeof issue.title === 'string' &&
              !hiddenLower.has(issue.notebookId.toLowerCase()),
          )
          .slice(0, 5)
      : []
  const { shown, hidden } =
    state.status === 'ready'
      ? visibleNotebooks(state.data, added, hiddenIds)
      : { shown: [], hidden: [] }

  return (
    <main className="app-shell">
      <header className="home-header">
        <Heading as="h1" className="home-title">Parauta</Heading>
        <Text as="p" className="home-subtitle">A notebook for every GitHub issue.</Text>
      </header>
      {opened ? (
        <NotebookView
          key={opened.id}
          notebook={opened}
          notebooks={shown}
          pageNumber={pageNumber}
          onOpenNotebook={(id) => {
            const next = shown.find((item) => item.id === id)
            if (next) {
              setOpened(next)
              setPageNumber(null)
            }
          }}
          onOpenPage={setPageNumber}
          onBack={() => {
            setOpened(null)
            setPageNumber(null)
          }}
        />
      ) : (
      <>
      {recentShown.length > 0 && (
        <section aria-labelledby="recent-heading" className="notebook-section">
          <Heading as="h2" id="recent-heading" className="notebook-heading">Recently updated</Heading>
          <ul className="notebook-list" role="list">
            {recentShown.map((issue) => (
              <li key={`${issue.notebookId}#${issue.number}`} className="notebook-card">
                <Heading as="h3" className="notebook-name">{issue.title}</Heading>
                <Text as="p" className="notebook-meta">
                  {issue.notebookName} #{issue.number}
                  {formatUpdated(issue.updatedAt) && ` · ${formatUpdated(issue.updatedAt)}`}
                </Text>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="notebooks-heading" className="notebook-section">
        <Heading as="h2" id="notebooks-heading" className="notebook-heading">Notebooks</Heading>
        {state.status !== 'locked' && readStoredToken() && (
          <Button
            onClick={() => {
              storeToken(null)
              reload()
            }}
          >
            Forget access token
          </Button>
        )}
        <div role="status" className="notebook-status">
          {state.status === 'loading' && 'Loading notebooks…'}
          {state.status === 'ready' && shown.length === 0 && 'No notebooks yet.'}
        </div>
        {state.status === 'locked' && (
          <AccessTokenForm
            message={state.message}
            onSubmit={(token) => {
              storeToken(token)
              reload()
            }}
          />
        )}
        {state.status === 'error' && (
          <div className="notebook-status">
            <p role="alert">Could not load notebooks: {state.message}</p>
            <Button onClick={reload}>Try again</Button>
          </div>
        )}
        {state.status === 'ready' && shown.length > 0 && (
          <ul className="notebook-list" role="list">
            {shown.map((notebook) => (
              <li key={notebook.id} className="notebook-card">
                <Heading as="h3" className="notebook-name">
                  <button type="button" className="notebook-open" onClick={() => setOpened(notebook)}>
                    {notebook.name}
                  </button>
                </Heading>
                {notebook.description && (
                  <Text as="p" className="notebook-description">{notebook.description}</Text>
                )}
                {notebook.issueCount !== null && (
                  <Text as="p" className="notebook-meta">
                    {notebook.issueCount} {notebook.issueCount === 1 ? 'page' : 'pages'}
                  </Text>
                )}
                <Button size="small" onClick={() => hide(notebook.id)} aria-label={`Hide ${notebook.name}`}>
                  Hide
                </Button>
              </li>
            ))}
          </ul>
        )}
        {state.status === 'ready' && hidden.length > 0 && (
          <details className="notebook-status">
            <summary>Hidden notebooks ({hidden.length})</summary>
            <ul className="notebook-list" role="list">
              {hidden.map((notebook) => (
                <li key={notebook.id} className="notebook-card">
                  <Heading as="h3" className="notebook-name">{notebook.name}</Heading>
                  <Button size="small" onClick={() => restore(notebook.id)} aria-label={`Show ${notebook.name}`}>
                    Show
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {state.status === 'ready' && <AddNotebookForm onAdd={addNotebook} />}
      </section>
      </>
      )}
    </main>
  )
}
