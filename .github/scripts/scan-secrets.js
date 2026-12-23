// Scans the lines a change adds for secrets and private infrastructure details.
// Usage: node .github/scripts/scan-secrets.js <base-ref>   (scans `git diff <base-ref>...HEAD`)
// Extra owner-specific patterns come from the EXTRA_SECRET_PATTERNS environment
// variable (one regular expression per line), fed from a repository secret.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ALLOW_MARKER = 'secret-scan:allow'
// Lockfiles are only checked for token-like rules; versions and hosts there are noise.
const LOCKFILES = new Set(['package-lock.json'])
const LOCKFILE_SKIPPED_RULES = new Set(['IP address', 'private hostname'])
const CHUNK = 4000

const octet = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)'
const ipv4 = new RegExp(`(?<![\\w.]|[A-Za-z]\\/)${octet}(?:\\.${octet}){3}(?![\\w]|\\.\\d)`, 'g')
const PUBLIC_DOC_IPS = [/^127\./, /^0\.0\.0\.0$/, /^255\.255\.255\.255$/, /^192\.0\.2\./, /^198\.51\.100\./, /^203\.0\.113\./]

export const RULES = [
  { name: 'private key', pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  { name: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { name: 'AWS access key id', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Slack token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'API key', pattern: /\b(?:(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|sk-(?:proj-|ant-)[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{32,})/ },
  { name: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'JSON web token', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/ },
  {
    name: 'hard-coded credential',
    pattern: /(?:password|passwd|secret|token|api[_-]?key|access[_-]?key)[\w-]*["']?\s*[:=]\s*["'][^"'\s$<{][^"'\s]{11,}["']/i,
  },
  {
    name: 'hard-coded credential in an env-style assignment',
    pattern: /^\s*(?:-\s+)?(?:export\s+)?[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|ACCESS_?KEY)[A-Z0-9_]*\s*=\s*(?!\d+(?:\s|$))[^\s"'$<{(][^\s"'(]{11,}(?:\s+#.*)?\s*$/,
  },
  { name: 'URL with embedded credentials', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]{3,}@[^\s/]+/i },
  {
    name: 'private hostname',
    pattern: /(?<![\w.-])[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:internal|intranet|lan|corp|home\.arpa|local|private)(?![\w-]|\.\w)/i,
  },
  {
    name: 'IP address',
    test: (line) =>
      [...line.matchAll(ipv4)].some(([ip]) => !PUBLIC_DOC_IPS.some((doc) => doc.test(ip))),
  },
]

export function loadExtraRules(env = process.env) {
  return (env.EXTRA_SECRET_PATTERNS ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((source, index) => {
      try {
        return { name: `owner pattern #${index + 1}`, pattern: new RegExp(source, 'i') }
      } catch {
        // Never echo the pattern: it may itself be private.
        throw new Error(`EXTRA_SECRET_PATTERNS pattern #${index + 1} is not a valid regular expression`)
      }
    })
}

// Very long lines are scanned in overlapping windows to bound regular expression time.
export function scanLine(line, rules) {
  if (line.includes(ALLOW_MARKER)) return []
  const windows = []
  if (line.length <= CHUNK * 2) windows.push(line)
  else for (let i = 0; i < line.length; i += CHUNK / 2) windows.push(line.slice(i, i + CHUNK))
  return rules
    .filter((rule) => windows.some((w) => (rule.test ? rule.test(w) : rule.pattern.test(w))))
    .map((rule) => rule.name)
}

// Returns { file, line, rule } findings for the lines added in a unified diff.
// Hunk line counts decide what is content, so an added line that starts with
// "++ " is never mistaken for a "+++" file header.
export function scanDiff(diff, rules) {
  const findings = []
  let file = null
  let lineNumber = 0
  let oldLeft = 0
  let newLeft = 0
  for (const raw of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (raw.startsWith('+')) {
        if (file) {
          const lockfile = LOCKFILES.has(file)
          for (const rule of scanLine(raw.slice(1), rules)) {
            if (!(lockfile && LOCKFILE_SKIPPED_RULES.has(rule))) findings.push({ file, line: lineNumber, rule })
          }
        }
        lineNumber++
        newLeft--
      } else if (raw.startsWith('-')) {
        oldLeft--
      } else if (raw.startsWith(' ')) {
        lineNumber++
        oldLeft--
        newLeft--
      }
      continue
    }
    if (raw.startsWith('+++ ')) {
      file = raw === '+++ /dev/null' ? null : raw.slice(6).replace(/\t.*$/, '')
      continue
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
    if (hunk) {
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1])
      lineNumber = Number(hunk[2])
      newLeft = hunk[3] === undefined ? 1 : Number(hunk[3])
    }
  }
  return findings
}

// Never lets git's output reach an error message: it may contain the secret.
export function readDiff(base, { maxBuffer = 256 * 1024 * 1024 } = {}) {
  try {
    return execFileSync(
      'git',
      ['-c', 'core.quotePath=false', 'diff', '--text', '--unified=0', '--no-color', '--no-ext-diff', `${base}...HEAD`],
      { encoding: 'utf8', maxBuffer, stdio: ['ignore', 'pipe', 'ignore'] },
    )
  } catch (error) {
    throw new Error(`git diff failed (${error?.code ?? `status ${error?.status ?? 'unknown'}`}); the diff was not scanned`)
  }
}

function main() {
  const base = process.argv[2]
  if (!base) {
    console.error('Usage: node .github/scripts/scan-secrets.js <base-ref>')
    process.exit(2)
  }
  const diff = readDiff(base)
  const findings = scanDiff(diff, [...RULES, ...loadExtraRules()])
  // Report location and rule only, never the matched text, so logs do not republish it.
  for (const { file, line, rule } of findings) {
    console.error(`::error file=${file},line=${line}::Possible ${rule}. Remove it or use a placeholder.`)
  }
  if (findings.length > 0) {
    console.error(`Secret scan failed: ${findings.length} finding(s). Add "${ALLOW_MARKER}" to a line only for a false positive.`)
    process.exit(1)
  }
  console.log('Secret scan passed.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    // Only the message: error objects can carry the diff.
    console.error(error instanceof Error ? error.message : 'Secret scan failed unexpectedly')
    process.exit(2)
  }
}
