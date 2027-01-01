import type { ComponentType } from 'react'
import AppContent from './AppContent'
import CommonsContent from './CommonsContent'
import DiagramContent from './DiagramContent'
import VideoContent from './VideoContent'

export interface PagePluginProps {
  text: string
  // Appends text to the host's reply box; the host still owns posting.
  onReplyText?: (text: string) => void
  // True while the plugin is still loading content that moves the page, so marks would land wrongly.
  onBusyChange?: (busy: boolean) => void
  // True for the issue description; plugin commands are only read there.
  isDescription?: boolean
}

export interface PagePlugin {
  id: string
  Content: ComponentType<PagePluginProps>
}

// Topics only select an entry of this registry; they never load code.
const PLUGINS: PagePlugin[] = [
  { id: 'commons', Content: CommonsContent },
  { id: 'diagram', Content: DiagramContent },
  { id: 'video', Content: VideoContent },
  { id: 'app', Content: AppContent },
]

const TOPIC_PREFIX = 'parauta-plugin-'

export type PluginSelection =
  | { kind: 'standard' }
  | { kind: 'plugin'; plugin: PagePlugin }
  | { kind: 'notice'; message: string }

export function selectPlugin(topics: readonly string[] | undefined): PluginSelection {
  const declared = [...new Set((topics ?? []).filter((topic) => topic.startsWith(TOPIC_PREFIX)))]
  if (declared.length === 0) return { kind: 'standard' }
  if (declared.length > 1) {
    return { kind: 'notice', message: `This repository declares more than one page plugin (${declared.join(', ')}). Showing the standard page.` }
  }
  const plugin = PLUGINS.find((item) => `${TOPIC_PREFIX}${item.id}` === declared[0])
  if (!plugin) return { kind: 'notice', message: `This repository declares an unknown page plugin (${declared[0]}). Showing the standard page.` }
  return { kind: 'plugin', plugin }
}
