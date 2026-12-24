import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const MAX_ATTACHMENTS = 10
export const MAX_BODY_CHARS = 60_000
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const MAX_ATTACHMENTS_REQUEST_BYTES = 20 * 1024 * 1024
const GH_TIMEOUT_MS = 60_000

export class AttachmentError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'AttachmentError'
    this.status = status
  }
}

const imageTypes = {
  'image/png': { extension: 'png', signature: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { extension: 'jpg', signature: [0xff, 0xd8, 0xff] },
  'image/gif': { extension: 'gif', signature: [0x47, 0x49, 0x46, 0x38] },
}

const requestIdPattern = /^[\w-]{8,64}$/

export function isValidRequestId(value) {
  return typeof value === 'string' && requestIdPattern.test(value)
}

const markerPrefix = (requestId) => `<!-- parauta-request:${requestId}:`

// The marker also names the user, so another user's comment with the same
// request id is never mistaken for this user's.
const userTag = (userId) => createHash('sha256').update(String(userId)).digest('hex').slice(0, 16)
// Comments posted before markers named a user came from the single-user
// server, so only the default user accepts them (keeps retries across the
// upgrade from duplicating a comment).
const LOCAL_USER = 'local'
const markerPattern = (requestId, userId) =>
  new RegExp(
    `${markerPrefix(requestId)}[0-9a-f]{16}(?::${userTag(userId)}${userId === LOCAL_USER ? ')?' : ')'} -->`,
  )

// The marker holds the request id and a fingerprint of the draft, so a reused
// id with different content is detected instead of returning the old comment.
function fingerprint(body, attachments) {
  const hash = createHash('sha256').update(body)
  for (const attachment of attachments) {
    hash.update('\0').update(attachment.alt).update('\0').update(attachment.data)
  }
  return hash.digest('hex').slice(0, 16)
}

const markerFor = (requestId, userId, body, attachments) =>
  `${markerPrefix(requestId)}${fingerprint(body, attachments)}:${userTag(userId)} -->`
const legacyMarkerFor = (requestId, body, attachments) =>
  `${markerPrefix(requestId)}${fingerprint(body, attachments)} -->`

const imagePattern = /!\[[^\]]*\]\([^)\s]+[^)]*\)|<img\b/g
const countImages = (text) => text.match(imagePattern)?.length ?? 0

// Validates the JSON attachments and decodes them. Files are checked by their
// magic bytes so the declared type can't be spoofed.
export function parseAttachments(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    throw new AttachmentError(400, 'attachments must be a non-empty array')
  }
  if (attachments.length > MAX_ATTACHMENTS) {
    throw new AttachmentError(400, `At most ${MAX_ATTACHMENTS} attachments are allowed`)
  }
  return attachments.map((item, index) => {
    const type = Object.hasOwn(imageTypes, item?.contentType)
      ? imageTypes[item.contentType]
      : undefined
    if (!type) {
      throw new AttachmentError(400, `Attachment ${index + 1} must be a PNG, JPEG or GIF image`)
    }
    if (typeof item.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)) {
      throw new AttachmentError(400, `Attachment ${index + 1} must be base64 encoded`)
    }
    const data = Buffer.from(item.data, 'base64')
    if (data.length === 0 || data.length > MAX_ATTACHMENT_BYTES) {
      throw new AttachmentError(413, `Attachment ${index + 1} must be at most 10 MB`)
    }
    if (!type.signature.every((byte, position) => data[position] === byte)) {
      throw new AttachmentError(400, `Attachment ${index + 1} is not a valid image`)
    }
    // '#' separates the alt text in `--attach`, so it can't appear in it.
    const alt =
      (typeof item.alt === 'string' ? item.alt : '')
        .replace(/[#\r\n[\]()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100) || `Image ${index + 1}`
    return { data, alt, extension: type.extension }
  })
}

function defaultRunGh(args, { token, cwd }) {
  return new Promise((resolve, reject) => {
    execFile(
      'gh',
      args,
      { cwd, timeout: GH_TIMEOUT_MS, env: { ...process.env, GH_TOKEN: token } },
      (error) => {
        if (!error) return resolve()
        reject(Object.assign(new Error('gh failed'), { code: error.code }))
      },
    )
  })
}

// Posts a comment with images using `gh issue comment --attach`, because the
// GitHub REST API has no documented image upload endpoint.
//
// Retrying must never duplicate the comment, even when gh fails after the
// comment was created. Every comment carries a hidden marker with the
// client's request id and the user: it is looked up before posting and again
// after a failure. Calls by the same user with the same id that overlap share
// a single attempt; other users' calls never do.
export function createAttachmentPoster({ github, tokenProvider, runGh = defaultRunGh }) {
  const inFlight = new Map()

  async function findExisting(owner, repo, number, requestId, userId) {
    const comments = await github.listRecentComments(owner, repo, number)
    const pattern = markerPattern(requestId, userId)
    return comments.find((comment) => pattern.test(comment.body)) ?? null
  }

  // gh posts the comment with the images uploaded so far and then fails on
  // the first image that doesn't upload, so a comment can be incomplete.
  const hasAllImages = (comment, body, attachments) =>
    countImages(comment.body) >= countImages(body) + attachments.length

  async function post({ owner, repo, number, body, attachments, requestId, userId, getToken }) {
    const marker = markerFor(requestId, userId, body, attachments)
    const existing = await findExisting(owner, repo, number, requestId, userId)
    if (existing) {
      const accepted =
        existing.body.includes(marker) ||
        (userId === LOCAL_USER &&
          existing.body.includes(legacyMarkerFor(requestId, body, attachments)))
      if (!accepted) {
        throw new AttachmentError(
          409,
          'This requestId was already used for a different draft. Use a new requestId.',
        )
      }
      if (hasAllImages(existing, body, attachments)) {
        return { comment: existing, duplicate: true }
      }
      await github.deleteComment(owner, repo, existing.id)
    }

    const token = await getToken()
    const directory = await mkdtemp(path.join(tmpdir(), 'parauta-'))
    try {
      const bodyFile = path.join(directory, 'body.md')
      await writeFile(bodyFile, `${body}\n\n${marker}`.trim())
      const args = [
        'issue',
        'comment',
        String(number),
        '--repo',
        `${owner}/${repo}`,
        '--body-file',
        bodyFile,
      ]
      // Unguessable names: gh rewrites body references to attached files
      // instead of appending the image, which would break the image count.
      const prefix = randomUUID()
      for (const [index, attachment] of attachments.entries()) {
        const file = `${prefix}-${index + 1}.${attachment.extension}`
        await writeFile(path.join(directory, file), attachment.data)
        args.push('--attach', `${file}#${attachment.alt}`)
      }
      let failed = false
      try {
        await runGh(args, { token, cwd: directory })
      } catch (error) {
        // Nothing was posted without gh, so the client can safely post text only.
        if (error?.code === 'ENOENT') {
          throw new AttachmentError(
            501,
            'Posting images needs the gh CLI, which is not installed on this server.',
          )
        }
        failed = true
      }
      // Whether gh succeeded or not, the marker tells what GitHub holds.
      let created = null
      try {
        created = await findExisting(owner, repo, number, requestId, userId)
      } catch {
        // Handled below.
      }
      if (created && hasAllImages(created, body, attachments)) {
        return { comment: created, duplicate: false }
      }
      if (created) {
        // Partial upload: remove it so the retry posts a complete comment.
        try {
          await github.deleteComment(owner, repo, created.id)
        } catch {
          // The retry deletes it, since it is still incomplete.
        }
        throw new AttachmentError(
          502,
          'Some images failed to upload and the partial comment was removed. Retry with the same requestId.',
        )
      }
      throw new AttachmentError(
        502,
        failed
          ? 'Uploading the images failed. Retry with the same requestId; it will not duplicate the comment.'
          : 'The comment could not be confirmed. Retry with the same requestId; it will not duplicate the comment.',
      )
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }

  // `userId` and `getToken` identify the caller; the single-user server uses
  // one fixed id and the shared token provider.
  function postComment({ userId = LOCAL_USER, getToken = tokenProvider, ...input }) {
    if (input.body.length > MAX_BODY_CHARS) {
      throw new AttachmentError(400, 'body is too long')
    }
    const key = `${userId}:${input.owner}/${input.repo}#${input.number}:${input.requestId}`
    const running = inFlight.get(key)
    if (running) return running
    const promise = post({ ...input, userId, getToken }).finally(() => inFlight.delete(key))
    inFlight.set(key, promise)
    return promise
  }

  // Whether this user already posted a comment with the request id.
  postComment.find = ({ userId = LOCAL_USER, owner, repo, number, requestId }) =>
    findExisting(owner, repo, number, requestId, userId)
  return postComment
}
