// @vitest-environment node

import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'vitest'

const script = new URL('./update.sh', import.meta.url)

async function runUpdater(mode) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'parauta-updater-'))
  const bin = path.join(directory, 'bin')
  const stateFile = path.join(directory, 'state')
  const logFile = path.join(directory, 'commands')
  await mkdir(bin)
  await writeFile(stateFile, 'old')

  const docker = `#!/bin/sh
printf '%s|%s\\n' "$*" "$PARAUTA_IMAGE" >> "$COMMAND_LOG"
case "$*" in
  "compose -f compose.yml ps -aq parauta") printf 'container-id\\n' ;;
  "inspect --format {{.Image}} container-id") printf 'sha256:old\\n' ;;
  "compose -f compose.yml pull parauta") exit 0 ;;
  "compose -f compose.yml up -d --no-deps parauta")
    if [ "$PARAUTA_IMAGE" = "sha256:old" ]; then
      printf 'old\\n' > "$STATE_FILE"
    else
      printf 'new\\n' > "$STATE_FILE"
    fi
    ;;
esac
`
  await writeFile(path.join(bin, 'docker'), docker)
  await writeFile(
    path.join(bin, 'curl'),
    `#!/bin/sh
if [ "$MODE" = "healthy" ] || [ "$(cat "$STATE_FILE")" = "old" ]; then
  printf '{"status":"ok"}\\n'
  exit 0
fi
exit 1
`,
  )
  await writeFile(path.join(bin, 'sleep'), '#!/bin/sh\nexit 0\n')
  for (const command of ['docker', 'curl', 'sleep']) {
    await chmod(path.join(bin, command), 0o755)
  }

  const result = spawnSync('sh', [script.pathname], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      MODE: mode,
      STATE_FILE: stateFile,
      COMMAND_LOG: logFile,
    },
  })
  const commands = await readFile(logFile, 'utf8')
  await rm(directory, { recursive: true, force: true })
  return { result, commands }
}

test('updater keeps a healthy new image', async () => {
  const { result, commands } = await runUpdater('healthy')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /update is healthy/)
  assert.doesNotMatch(commands, /sha256:old/)
})

test('updater restores the exact previous image when health checks fail', async () => {
  const { result, commands } = await runUpdater('unhealthy')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /restoring the previous image/)
  assert.match(result.stderr, /was restored and is healthy/)
  assert.match(commands, /sha256:old/)
})
