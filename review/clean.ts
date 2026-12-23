import { rmSync } from 'node:fs'

export default function globalSetup() {
  rmSync('review-screenshots', { recursive: true, force: true })
}
