import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RULES, loadExtraRules, scanDiff } from './scan-secrets.js'

// Fixtures are assembled at runtime so this file never contains a detectable secret.
const fakeToken = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'
const privateIp = ['10', '1', '2', '3'].join('.')
const privateHost = 'build-box.' + 'internal'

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
  const rules = [...RULES, ...loadExtraRules({ EXTRA_SECRET_PATTERNS: 'acme-corp\n\nproject-[a-z]+-x' })]
  const findings = scanDiff(diffAdding('see Acme-Corp docs'), rules)
  assert.equal(findings[0].rule, 'owner pattern #1')
})
