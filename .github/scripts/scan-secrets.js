// Scans the lines a change adds for secrets and private infrastructure details.
// Usage: node .github/scripts/scan-secrets.js <base-ref>   (scans `git diff <base-ref>...HEAD`)
// Extra owner-specific patterns come from the EXTRA_SECRET_PATTERNS environment
// variable (one regular expression per line), fed from a repository secret.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ALLOW_MARKER = 'secret-scan:allow'
const SKIPPED_FILES = new Set(['package-lock.json'])

const octet = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)'
const ipv4 = new RegExp(`(?<![\\w.])${octet}(?:\\.${octet}){3}(?![\\w]|\\.\\d)`, 'g')
const PUBLIC_DOC_IPS = [/^127\./, /^0\.0\.0\.0$/, /^255\.255\.255\.255$/, /^192\.0\.2\./, /^198\.51\.100\./, /^203\.0\.113\./]

export const RULES = [
  { name: 'private key', pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  { name: 'GitHub token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/ },
  { name: 'AWS access key id', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Slack token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'API key', pattern: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/ },
  { name: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'JSON web token', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/ },
  {
    name: 'hard-coded credential',
    pattern: /\b(?:password|passwd|secret|token|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s$<{][^"'\s]{11,}["']/i,
  },
  { name: 'URL with embedded credentials', pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]{3,}@[^\s/]+/i },
  {
    name: 'private hostname',
    pattern: /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:internal|intranet|lan|corp|home\.arpa|local|private)\b(?![-\w])/i,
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
    .map((source, index) => ({ name: `owner pattern #${index + 1}`, pattern: new RegExp(source, 'i') }))
}

export function scanLine(line, rules) {
  if (line.includes(ALLOW_MARKER)) return []
  return rules
    .filter((rule) => (rule.test ? rule.test(line) : rule.pattern.test(line)))
    .map((rule) => rule.name)
}

// Returns { file, line, rule } findings for the lines added in a unified diff.
export function scanDiff(diff, rules) {
  const findings = []
  let file = null
  let lineNumber = 0
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) {
      file = raw === '+++ /dev/null' ? null : raw.slice(6)
      continue
    }
    const hunk = /^@@ -\S+ \+(\d+)/.exec(raw)
    if (hunk) {
      lineNumber = Number(hunk[1])
      continue
    }
    if (!file || raw.startsWith('---')) continue
    if (raw.startsWith('+')) {
      if (!SKIPPED_FILES.has(file)) {
        for (const rule of scanLine(raw.slice(1), rules)) findings.push({ file, line: lineNumber, rule })
      }
      lineNumber++
    } else if (raw.startsWith(' ')) {
      lineNumber++
    }
  }
  return findings
}

function main() {
  const base = process.argv[2]
  if (!base) {
    console.error('Usage: node .github/scripts/scan-secrets.js <base-ref>')
    process.exit(2)
  }
  const diff = execFileSync('git', ['diff', '--unified=0', '--no-color', '--no-ext-diff', `${base}...HEAD`], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
