<script setup lang="ts">
import { computed } from 'vue'

type IconName =
  | 'activity' | 'arrow-down' | 'arrow-right' | 'award' | 'book-open' | 'branch' | 'bug' | 'check'
  | 'chevron-down' | 'chevron-left' | 'chevron-right' | 'compass' | 'cpu' | 'crown' | 'download' | 'eye' | 'file-bar-chart-2' | 'gavel'
  | 'globe' | 'highlighter' | 'history' | 'layout-template' | 'library' | 'lightbulb' | 'menu' | 'mic'
  | 'microscope' | 'pause' | 'pencil' | 'play' | 'plus' | 'plus-circle' | 'refresh-cw' | 'rotate-ccw' | 'scale'
  | 'scan-text' | 'send' | 'shuffle' | 'sparkles' | 'swords' | 'terminal' | 'timer' | 'trophy'
  | 'user' | 'user-circle-2' | 'user-plus' | 'users' | 'volume-2' | 'volume-x' | 'wand-2' | 'wifi' | 'x' | 'zap'
  | 'bot' | 'shield-alert' | 'trash-2' | 'lock'

const props = withDefaults(defineProps<{ name: IconName; size?: number; strokeWidth?: number }>(), {
  size: 16,
  strokeWidth: 2,
})
const size = computed(() => `${props.size}px`)
</script>

<template>
  <svg
    class="arena-icon"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="props.strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-if="name === 'timer'">
      <line x1="10" y1="2" x2="14" y2="2" /><line x1="12" y1="2" x2="12" y2="5" />
      <circle cx="12" cy="13" r="8" /><polyline points="12 9 12 13 14.5 14.5" />
    </template>
    <template v-else-if="name === 'play'"><polygon points="6 3 20 12 6 21 6 3" /></template>
    <template v-else-if="name === 'pause'"><line x1="8" y1="5" x2="8" y2="19" /><line x1="16" y1="5" x2="16" y2="19" /></template>
    <template v-else-if="name === 'rotate-ccw'"><path d="M3 12a9 9 0 1 0 3-6.7" /><polyline points="3 3 3 9 9 9" /></template>
    <template v-else-if="name === 'refresh-cw'"><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.5 9a9 9 0 0 1 14.8-3.4L23 10M1 14l4.7 4.4A9 9 0 0 0 20.5 15" /></template>
    <template v-else-if="name === 'shuffle'"><polyline points="16 3 21 3 21 8" /><line x1="4" y1="20" x2="21" y2="3" /><polyline points="21 16 21 21 16 21" /><line x1="15" y1="15" x2="21" y2="21" /><line x1="4" y1="4" x2="9" y2="9" /></template>
    <template v-else-if="name === 'swords'"><polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" /><polyline points="9.5 6.5 14 2 16 4 11.5 8.5" /><polyline points="14.5 17.5 18 21 21 18 17.5 14.5" /></template>
    <template v-else-if="name === 'arrow-down'"><line x1="12" y1="5" x2="12" y2="19" /><polyline points="6 13 12 19 18 13" /></template>
    <template v-else-if="name === 'arrow-right'"><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></template>
    <template v-else-if="name === 'check'"><polyline points="20 6 9 17 4 12" /></template>
    <template v-else-if="name === 'users'"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></template>
    <template v-else-if="name === 'layout-template'"><rect x="3" y="3" width="18" height="18" rx="2" /><line x1="3" y1="9" x2="21" y2="9" /><line x1="9" y1="21" x2="9" y2="9" /></template>
    <template v-else-if="name === 'book-open'"><path d="M2 4.5A2.5 2.5 0 0 1 4.5 2H11v18H4.5A2.5 2.5 0 0 0 2 22Z" /><path d="M22 4.5A2.5 2.5 0 0 0 19.5 2H13v18h6.5A2.5 2.5 0 0 1 22 22Z" /></template>
    <template v-else-if="name === 'library'"><path d="M4 2v20M8 2v20M12 2v20M16 2v20M20 2v20" /><path d="M2 4h20M2 20h20" /></template>
    <template v-else-if="name === 'sparkles'"><path d="m12 3-1.5 4.5L6 9l4.5 1.5L12 15l1.5-4.5L18 9l-4.5-1.5L12 3Z" /><path d="m19 14-.8 2.2L16 17l2.2.8L19 20l.8-2.2L22 17l-2.2-.8L19 14ZM5 3l.6 1.4L7 5l-1.4.6L5 7l-.6-1.4L3 5l1.4-.6L5 3Z" /></template>
    <template v-else-if="name === 'bug'"><rect x="8" y="8" width="8" height="12" rx="4" /><path d="M12 8V4M8 12H4m16 0h-4M8 16H4m16 0h-4M8 20H6m12 0h-2M6 8l-2-2m14 2 2-2" /></template>
    <template v-else-if="name === 'mic'"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8" /></template>
    <template v-else-if="name === 'send'"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></template>
    <template v-else-if="name === 'download'"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></template>
    <template v-else-if="name === 'globe'"><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" /></template>
    <template v-else-if="name === 'plus'"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></template>
    <template v-else-if="name === 'plus-circle'"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></template>
    <template v-else-if="name === 'bot'"><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M12 4v4M8 13h.01M16 13h.01M8 17h8" /><path d="M2 12h2M20 12h2" /></template>
    <template v-else-if="name === 'branch'"><line x1="6" y1="3" x2="6" y2="15" /><circle cx="6" cy="3" r="2" /><circle cx="6" cy="15" r="2" /><path d="M6 15a6 6 0 0 0 6 6h3" /><circle cx="18" cy="21" r="2" /></template>
    <template v-else-if="name === 'compass'"><circle cx="12" cy="12" r="10" /><polygon points="16 8 14 14 8 16 10 10 16 8" /></template>
    <template v-else-if="name === 'history'"><path d="M3 12a9 9 0 1 0 3-6.7" /><polyline points="3 3 3 9 9 9" /><polyline points="12 7 12 12 15 14" /></template>
    <template v-else-if="name === 'file-bar-chart-2'"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><polyline points="14 2 14 8 20 8" /><line x1="8" y1="18" x2="8" y2="14" /><line x1="12" y1="18" x2="12" y2="11" /><line x1="16" y1="18" x2="16" y2="16" /></template>
    <template v-else-if="name === 'shield-alert'"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></template>
    <template v-else-if="name === 'user-circle-2'"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="10" r="3" /><path d="M6.5 19a6 6 0 0 1 11 0" /></template>
    <template v-else-if="name === 'user'"><circle cx="12" cy="7" r="4" /><path d="M5.5 21a6.5 6.5 0 0 1 13 0" /></template>
    <template v-else-if="name === 'user-plus'"><circle cx="9" cy="7" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" /></template>
    <template v-else-if="name === 'pencil'"><path d="m4 20 4.5-1L20 7.5 16.5 4 5 15.5 4 20Z" /><path d="m14.5 6 3.5 3.5" /></template>
    <template v-else-if="name === 'crown'"><path d="m3 6 4 4 5-7 5 7 4-4-2 13H5L3 6Z" /><line x1="5" y1="22" x2="19" y2="22" /></template>
    <template v-else-if="name === 'trophy'"><path d="M8 21h8M12 17v4M6 4h12v5a6 6 0 0 1-12 0V4Z" /><path d="M6 6H3v2a4 4 0 0 0 4 4M18 6h3v2a4 4 0 0 1-4 4" /></template>
    <template v-else-if="name === 'award'"><circle cx="12" cy="8" r="6" /><path d="m8.5 13.5-1 8 4.5-2 4.5 2-1-8" /></template>
    <template v-else-if="name === 'scale'"><path d="M12 3v18M5 6h14M5 6l-3 6a3 3 0 0 0 6 0L5 6ZM19 6l-3 6a3 3 0 0 0 6 0l-3-6ZM8 21h8" /></template>
    <template v-else-if="name === 'gavel'"><path d="m14 4 6 6M12 6l6 6M4 20l8-8M3 21h10M16 2l6 6-4 4-6-6 4-4Z" /></template>
    <template v-else-if="name === 'scan-text'"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" /><line x1="7" y1="9" x2="17" y2="9" /><line x1="7" y1="13" x2="17" y2="13" /><line x1="7" y1="17" x2="13" y2="17" /></template>
    <template v-else-if="name === 'microscope'"><path d="M6 18h8M3 22h18M14 18a6 6 0 0 0 6-6V8h-4M9 14a4 4 0 1 0 8 0M9 14V4h4l2 3-2 3H9" /><path d="M7 4h3" /></template>
    <template v-else-if="name === 'zap'"><polygon points="13 2 3 14 11 14 10 22 21 9 13 9 13 2" /></template>
    <template v-else-if="name === 'wand-2'"><path d="m15 4 5 5M13 6l5 5M3 21l9-9M4 4v4M2 6h4M19 16v4M17 18h4" /></template>
    <template v-else-if="name === 'eye'"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></template>
    <template v-else-if="name === 'volume-2'"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /></template>
    <template v-else-if="name === 'volume-x'"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><line x1="16" y1="9" x2="22" y2="15" /><line x1="22" y1="9" x2="16" y2="15" /></template>
    <template v-else-if="name === 'wifi'"><path d="M5 13a10 10 0 0 1 14 0M8 16a6 6 0 0 1 8 0M12 20h.01M2 9a15 15 0 0 1 20 0" /></template>
    <template v-else-if="name === 'menu'"><line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /></template>
    <template v-else-if="name === 'x'"><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></template>
    <template v-else-if="name === 'cpu'"><rect x="4" y="4" width="16" height="16" rx="2" /><rect x="9" y="9" width="6" height="6" /><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" /></template>
    <template v-else-if="name === 'terminal'"><polyline points="4 17 10 11 4 5" /><line x1="12" y1="19" x2="20" y2="19" /></template>
    <template v-else-if="name === 'activity'"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></template>
    <template v-else-if="name === 'highlighter'"><path d="m9 11 8-8 4 4-8 8-4-4Z" /><path d="m4 20 4.5-1 8-8M3 21h18" /></template>
    <template v-else-if="name === 'lightbulb'"><path d="M9 18h6M10 22h4" /><path d="M8.2 14.5A6 6 0 1 1 15.8 14.5c-.7.7-1.2 1.5-1.5 2.5h-4.6c-.3-1-.8-1.8-1.5-2.5Z" /></template>
    <template v-else-if="name === 'chevron-down'"><polyline points="6 9 12 15 18 9" /></template>
    <template v-else-if="name === 'chevron-left'"><polyline points="15 18 9 12 15 6" /></template>
    <template v-else-if="name === 'chevron-right'"><polyline points="9 18 15 12 9 6" /></template>
    <template v-else-if="name === 'trash-2'"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" /></template>
    <template v-else-if="name === 'lock'"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></template>
    <template v-else><path d="M14 3 4 13l7 7 10-10-7-7Z" /><path d="m4 13-2 2 7 7 2-2" /></template>
  </svg>
</template>

<style scoped>
.arena-icon { display: inline-block; flex: 0 0 auto; vertical-align: middle; }
</style>
