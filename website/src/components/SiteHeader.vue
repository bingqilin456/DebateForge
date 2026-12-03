<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { ArrowUpRight, Github, Menu, X } from 'lucide-vue-next'
import { siteConfig } from '../config/siteConfig'

const progress = ref(0)
const scrolled = ref(false)
const mobileOpen = ref(false)
const activeSection = ref('stage')
const overDarkBand = ref(false)

const navItems = [
  { id: 'stage', label: '交互演示', code: '01' },
  { id: 'pillars', label: '核心功能', code: '02' },
  { id: 'architecture', label: '技术架构', code: '03' },
  { id: 'engineering', label: '工程亮点', code: '04' },
  { id: 'creator', label: '关于作者', code: '05' },
]

function updateScroll() {
  const scrollTop = window.scrollY
  const docHeight = document.documentElement.scrollHeight - window.innerHeight
  progress.value = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0
  scrolled.value = scrollTop > 16

  // Smoothly invert sticky header when intersecting the dark Sumi-Ink blueprint band
  const archEl = document.getElementById('architecture')
  if (archEl) {
    const rect = archEl.getBoundingClientRect()
    overDarkBand.value = rect.top <= 58 && rect.bottom > 58
  } else {
    overDarkBand.value = false
  }

  // Force activate last nav item when user reaches page bottom
  if (scrollTop + window.innerHeight >= document.documentElement.scrollHeight - 28) {
    activeSection.value = navItems[navItems.length - 1].id
    return
  }

  const offset = 130
  for (let i = navItems.length - 1; i >= 0; i--) {
    const el = document.getElementById(navItems[i].id)
    if (el && el.getBoundingClientRect().top <= offset) {
      activeSection.value = navItems[i].id
      break
    }
  }
}

function jumpTo(id: string) {
  mobileOpen.value = false
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onMounted(() => {
  updateScroll()
  window.addEventListener('scroll', updateScroll, { passive: true })
})

onUnmounted(() => {
  window.removeEventListener('scroll', updateScroll)
})
</script>

<template>
  <header
    class="site-header"
    :class="{ 'is-scrolled': scrolled, 'is-dark': overDarkBand }"
  >
    <div class="clash-progress" aria-hidden="true">
      <div class="clash-progress__fill" :style="{ width: `${progress}%` }" />
    </div>

    <div class="ed-container header-bar">
      <a href="#top" class="brand" aria-label="思弈阁 DebateForge 返回顶部">
        <span class="df-seal" aria-hidden="true">{{ siteConfig.brand.seal }}</span>
        <span class="brand-lockup">
          <span class="brand-zh">{{ siteConfig.brand.nameZh }}</span>
          <span class="brand-en">{{ siteConfig.brand.nameEn }}</span>
        </span>
      </a>

      <nav class="nav-strip" aria-label="主导航">
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="nav-link"
          :class="{ 'is-active': activeSection === item.id }"
          @click="jumpTo(item.id)"
        >
          <span class="nav-num">{{ item.code }}</span>
          <span>{{ item.label }}</span>
        </button>
      </nav>

      <div class="header-cta">
        <a
          :href="siteConfig.links.github"
          target="_blank"
          rel="noopener noreferrer"
          class="hdr-link"
          aria-label="查看 GitHub 仓库"
        >
          <Github :size="15" />
          <span class="gh-text">GitHub</span>
        </a>
        <a
          :href="siteConfig.links.liveDemo"
          target="_blank"
          rel="noopener noreferrer"
          class="hdr-demo"
        >
          <span>在线体验</span>
          <ArrowUpRight :size="13" />
        </a>
        <button
          type="button"
          class="menu-btn"
          :aria-expanded="mobileOpen"
          aria-label="打开或关闭菜单"
          @click="mobileOpen = !mobileOpen"
        >
          <X v-if="mobileOpen" :size="18" />
          <Menu v-else :size="18" />
        </button>
      </div>
    </div>

    <div v-if="mobileOpen" class="mobile-sheet">
      <div class="ed-container mobile-sheet__inner">
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="mobile-link"
          :class="{ 'is-active': activeSection === item.id }"
          @click="jumpTo(item.id)"
        >
          <span class="nav-num">{{ item.code }}</span>
          <span>{{ item.label }}</span>
        </button>
        <div class="mobile-actions">
          <a
            :href="siteConfig.links.github"
            target="_blank"
            rel="noopener noreferrer"
            class="ed-btn ed-btn--line ed-btn--sm"
          >
            <Github :size="14" />
            <span>GitHub 源码</span>
          </a>
          <a
            :href="siteConfig.links.liveDemo"
            target="_blank"
            rel="noopener noreferrer"
            class="ed-btn ed-btn--pro ed-btn--sm"
          >
            <span>在线体验</span>
            <ArrowUpRight :size="14" />
          </a>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
.site-header {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  background: rgba(246, 243, 236, 0.9);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--df-rule-subtle);
  transition: background-color 220ms ease, border-color 220ms ease, color 220ms ease;
}

.site-header.is-scrolled {
  background: rgba(253, 252, 249, 0.95);
  border-bottom-color: var(--df-rule);
}

/* Inverted Sumi-Ink mode when scrolling over Architecture Band */
.site-header.is-dark {
  background: rgba(20, 20, 19, 0.93);
  border-bottom-color: var(--df-noir-rule);
}

.clash-progress {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
}

.clash-progress__fill {
  height: 100%;
  background: linear-gradient(90deg, var(--df-pro) 0%, var(--df-ink) 50%, var(--df-con) 100%);
  transition: width 90ms linear;
}

.site-header.is-dark .clash-progress__fill {
  background: linear-gradient(90deg, var(--df-pro) 0%, #f3efe6 50%, #60a5fa 100%);
}

.header-bar {
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.brand-lockup {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
}

.brand-zh {
  font-family: var(--df-font-serif);
  font-size: 17px;
  font-weight: 700;
  color: var(--df-ink);
  transition: color 200ms ease;
}

.site-header.is-dark .brand-zh {
  color: var(--df-noir-text);
}

.brand-en {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: var(--df-muted);
  display: none;
}

.site-header.is-dark .brand-en {
  color: var(--df-noir-muted);
}

@media (min-width: 640px) {
  .brand-en {
    display: inline;
  }
}

.nav-strip {
  display: none;
  align-items: center;
  gap: 22px;
}

@media (min-width: 960px) {
  .nav-strip {
    display: flex;
  }
}

.nav-link {
  position: relative;
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 5px 0;
  border: none;
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  color: var(--df-muted);
  transition: color 160ms ease;
}

.site-header.is-dark .nav-link {
  color: var(--df-noir-muted);
}

.nav-link:hover,
.nav-link.is-active {
  color: var(--df-ink);
}

.site-header.is-dark .nav-link:hover,
.site-header.is-dark .nav-link.is-active {
  color: var(--df-noir-text);
}

.nav-link.is-active {
  font-weight: 600;
}

.nav-link.is-active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1.5px;
  background: var(--df-pro);
}

.nav-num {
  font-family: var(--df-font-mono);
  font-size: 10px;
  color: var(--df-faint);
}

.nav-link.is-active .nav-num {
  color: var(--df-pro);
}

.header-cta {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* Understated header links so Hero CTAs remain primary focal point */
.hdr-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 9px;
  border-radius: 3px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--df-body);
  transition: color 160ms ease;
}

.hdr-link:hover {
  color: var(--df-ink);
}

.site-header.is-dark .hdr-link {
  color: var(--df-noir-muted);
}

.site-header.is-dark .hdr-link:hover {
  color: var(--df-noir-text);
}

.hdr-demo {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 11px;
  border-radius: 3px;
  border: 1px solid var(--df-ink);
  font-size: 12px;
  font-weight: 600;
  color: var(--df-ink);
  transition: all 160ms ease;
}

.hdr-demo:hover {
  background: var(--df-pro);
  border-color: var(--df-pro);
  color: #ffffff;
}

.site-header.is-dark .hdr-demo {
  border-color: var(--df-noir-text);
  color: var(--df-noir-text);
}

.site-header.is-dark .hdr-demo:hover {
  background: var(--df-pro);
  border-color: var(--df-pro);
  color: #ffffff;
}

.gh-text {
  display: none;
}

@media (min-width: 640px) {
  .gh-text {
    display: inline;
  }
}

.menu-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 3px;
  border: 1px solid var(--df-rule);
  background: transparent;
  color: var(--df-ink);
}

.site-header.is-dark .menu-btn {
  border-color: var(--df-noir-rule);
  color: var(--df-noir-text);
}

@media (min-width: 960px) {
  .menu-btn {
    display: none;
  }
}

.mobile-sheet {
  border-top: 1px solid var(--df-rule);
  background: var(--df-surface);
}

.site-header.is-dark .mobile-sheet {
  border-top-color: var(--df-noir-rule);
  background: var(--df-noir);
}

.mobile-sheet__inner {
  padding-block: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.mobile-link {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 6px;
  border: none;
  border-bottom: 1px solid var(--df-rule-subtle);
  background: transparent;
  text-align: left;
  font-size: 14px;
  color: var(--df-body);
}

.site-header.is-dark .mobile-link {
  border-bottom-color: var(--df-noir-rule);
  color: var(--df-noir-text);
}

.mobile-link.is-active {
  color: var(--df-pro);
  font-weight: 700;
}

.mobile-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 12px;
}
</style>
