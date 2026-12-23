import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RULES, loadExtraRules, scanDiff } from './scan-secrets.js'

// Fixtures are assembled at runtime so this file never contains a detectable secret.
const fakeToken = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'
const privateIp = ['10', '1', '2', '3'].join('.')
const privateHost = 'db.build.' + 'internal'

function diffAdding(...lines) {
  return ['+++ b/src/example.ts', `@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join('\n')
}

test('flags a fake token with file and line', () => {
  const findings = scanDiff(diffAdding('const ok = 1', `const t = "${fakeToken}"`), RULES)
  assert.deepEqual(findings, [{ file: 'src/example.ts', line: 2, rule: 'GitHub token' }])
})

test('flags IP addresses and private hostnames', () => {
  const rules = scanDiff(diffAdding(`host=${privateIp}`, `curl https://${privateHost}/x`), RULES).map((f) => f.rule)
  assert.deepEqual(rules, ['IP address', 'private hostname'])
})

test('flags private keys', () => {
  const header = '-----BEGIN ' + 'RSA PRIVATE KEY-----'
  assert.equal(scanDiff(diffAdding(header), RULES)[0].rule, 'private key')
})

test('ignores placeholders, documentation IPs, versions and removed lines', () => {
  const diff = [
    diffAdding('listen on 127.0.0.1', 'example 203.0.113.7', 'version 1.2.3', 'host YOUR_HOST.example.com', 'token = process.env.TOKEN'),
    '+++ b/src/other.ts',
    '@@ -1 +0,0 @@',
    `-${fakeToken}`,
  ].join('\n')
  assert.deepEqual(scanDiff(diff, RULES), [])
})

test('allow marker suppresses a line', () => {
  assert.deepEqual(scanDiff(diffAdding(`ip ${privateIp} // secret-scan:allow`), RULES), [])
})

test('extra owner patterns come from the environment', () => {
  const rules = [...RULES, ...loadExtraRules({ EXTRA_SECRET_PATTERNS: 'acme-corp\n\nproject-[a-z]+-x' })] // secret-scan:allow (synthetic fixtures)
  const findings = scanDiff(diffAdding('see Acme-Corp docs'), rules)
  assert.equal(findings[0].rule, 'owner pattern #1')
})

test('an added line starting with "++ " is scanned, not parsed as a file header', () => {
  const diff = ['+++ b/src/example.ts', '@@ -0,0 +1,2 @@', `+++ "${fakeToken}"`, '+ok'].join('\n')
  assert.deepEqual(scanDiff(diff, RULES), [{ file: 'src/example.ts', line: 1, rule: 'GitHub token' }])
})

test('file headers of later files are still recognised', () => {
  const diff = [
    '+++ b/a.ts', '@@ -1 +1 @@', '-old', '+new',
    '+++ b/b.ts', '@@ -0,0 +1 @@', `+x = "${privateIp}"`,
  ].join('\n')
  assert.deepEqual(scanDiff(diff, RULES), [{ file: 'b.ts', line: 1, rule: 'IP address' }])
})

test('flags quoted and env-style credentials and sk- keys', () => {
  const secret = 'Zx9' + 'Qw8Er7Ty6Ui5'
  const lines = [`GITHUB_TOKEN: "${secret}"`, `{"accessToken": "${secret}"}`, `client_secret = '${secret}'`, `API_TOKEN=${secret}`, 'k=sk-' + 'proj-' + 'abcdefghijklmnopqrstuv']
  assert.equal(scanDiff(diffAdding(...lines), RULES).length, lines.length)
})

test('does not flag common non-secrets', () => {
  const lines = ['cp .env.local x', 'settings.local.json', 'repo.private', 'config.internal', 'Chrome/120.0.0.0', 'TOKEN=$TOKEN', 'GITHUB_TOKEN: ${{ secrets.X }}']
  assert.deepEqual(scanDiff(diffAdding(...lines), RULES), [])
})

test('invalid owner pattern error does not echo the pattern', () => {
  assert.throws(() => loadExtraRules({ EXTRA_SECRET_PATTERNS: 'acme(' }), (e) => !e.message.includes('acme'))
})
