<script setup lang="ts">
import { ref } from 'vue'
import { ArrowUpRight, Check, Copy, Github, Mail, MessageCircle } from 'lucide-vue-next'
import { siteConfig } from '../config/siteConfig'

const copiedKey = ref<string | null>(null)
let copyTimer: number | null = null

async function copyText(key: string, value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const input = document.createElement('textarea')
    input.value = value
    input.style.position = 'fixed'
    input.style.opacity = '0'
    document.body.appendChild(input)
    input.select()
    document.execCommand('copy')
    document.body.removeChild(input)
  }
  copiedKey.value = key
  if (copyTimer !== null) window.clearTimeout(copyTimer)
  copyTimer = window.setTimeout(() => {
    copiedKey.value = null
  }, 2200)
}
</script>

<template>
  <section id="creator" class="ed-band ed-band--colophon">
    <div class="ed-container">
      <div class="colophon-head" data-reveal>
        <div class="ed-index">
          <span class="ed-index__num">05</span>
          <span class="ed-index__bar" />
          <span>ABOUT · 关于作者</span>
        </div>
        <h2 class="ed-heading">{{ siteConfig.author.storyTitle }}</h2>
      </div>

      <div class="colophon-grid" data-reveal="delay-1">
        <!-- Left Essay (subtracted redundant tech-stack pill cloud!) -->
        <div class="colophon-essay">
          <div class="essay-body">
            <p v-for="p in siteConfig.author.storyParagraphs" :key="p">{{ p }}</p>
          </div>

          <div class="essay-actions">
            <a
              :href="siteConfig.links.liveDemo"
              target="_blank"
              rel="noopener noreferrer"
              class="ed-btn ed-btn--pro"
            >
              <span>打开思弈阁线上体验</span>
              <ArrowUpRight :size="15" />
            </a>
            <a
              :href="siteConfig.links.github"
              target="_blank"
              rel="noopener noreferrer"
              class="ed-btn ed-btn--line"
            >
              <Github :size="15" />
              <span>GitHub 仓库</span>
            </a>
          </div>
        </div>

        <!-- Right Author Colophon Ledger -->
        <aside class="author-ledger">
          <div class="author-id">
            <span class="author-stamp" aria-hidden="true">冰</span>
            <div>
              <div class="author-title-row">
                <h3>{{ siteConfig.author.nickname }}</h3>
                <span>@{{ siteConfig.author.handle }}</span>
              </div>
              <div class="author-sub">{{ siteConfig.author.role }}</div>
            </div>
          </div>

          <div class="contact-ledger">
            <button
              type="button"
              class="c-row"
              @click="copyText('email', siteConfig.author.email)"
            >
              <Mail :size="15" class="c-ico" />
              <span class="c-meta">
                <span class="c-k">电子邮箱</span>
                <strong class="c-v">{{ siteConfig.author.email }}</strong>
              </span>
              <span class="c-act" :class="{ 'is-done': copiedKey === 'email' }">
                <Check v-if="copiedKey === 'email'" :size="13" />
                <Copy v-else :size="13" />
                <span>{{ copiedKey === 'email' ? '已复制' : '复制' }}</span>
              </span>
            </button>

            <button
              type="button"
              class="c-row"
              @click="copyText('wechat', siteConfig.author.wechat)"
            >
              <MessageCircle :size="15" class="c-ico" />
              <span class="c-meta">
                <span class="c-k">微信号</span>
                <strong class="c-v">{{ siteConfig.author.wechat }}</strong>
              </span>
              <span class="c-act" :class="{ 'is-done': copiedKey === 'wechat' }">
                <Check v-if="copiedKey === 'wechat'" :size="13" />
                <Copy v-else :size="13" />
                <span>{{ copiedKey === 'wechat' ? '已复制' : '复制' }}</span>
              </span>
            </button>

            <a
              :href="siteConfig.links.github"
              target="_blank"
              rel="noopener noreferrer"
              class="c-row"
            >
              <Github :size="15" class="c-ico" />
              <span class="c-meta">
                <span class="c-k">GitHub 仓库</span>
                <strong class="c-v">bingqilin456/DebateForge</strong>
              </span>
              <span class="c-act">
                <ArrowUpRight :size="13" />
                <span>访问</span>
              </span>
            </a>
          </div>

          <p class="author-foot-note">
            线上环境支持 BYOK 接入个人大模型 Key，直接体验完整四轮流式辩论、行内批注与多模型裁判团。
          </p>
        </aside>
      </div>

      <footer class="colophon-bar">
        <div class="colophon-brand">
          <span class="df-seal" aria-hidden="true">{{ siteConfig.brand.seal }}</span>
          <span><strong>{{ siteConfig.brand.nameZh }}</strong> · {{ siteConfig.brand.nameEn }}</span>
        </div>
        <div class="colophon-sign">
          <span>Crafted by {{ siteConfig.author.nickname }} (@{{ siteConfig.author.handle }})</span>
          <span>·</span>
          <span>Go + CloudWeGo Eino + Vue 3</span>
        </div>
      </footer>
    </div>
  </section>
</template>

<style scoped>
.ed-band--colophon {
  padding-top: clamp(44px, 5vw, 64px);
  padding-bottom: 40px;
}

.colophon-head {
  padding-bottom: 18px;
  border-bottom: 1px solid var(--df-rule);
  margin-bottom: 24px;
}

.colophon-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 32px;
}

@media (min-width: 920px) {
  .colophon-grid {
    grid-template-columns: minmax(0, 1.18fr) minmax(320px, 0.88fr);
    gap: 52px;
  }
}

.colophon-essay {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.essay-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.essay-body p {
  margin: 0;
  font-size: 15.5px;
  line-height: 1.88;
  color: var(--df-ink-soft);
}

.essay-stack {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.stack-item {
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 600;
  padding: 4px 9px;
  border: 1px solid var(--df-rule);
  background: var(--df-surface);
  color: var(--df-ink);
}

.essay-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: auto;
  padding-top: 6px;
}

/* Right Author Ledger */
.author-ledger {
  padding-top: 22px;
  border-top: 2px solid var(--df-ink);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

@media (min-width: 920px) {
  .author-ledger {
    padding-top: 0;
    padding-left: 34px;
    border-top: none;
    border-left: 1px solid var(--df-rule);
  }
}

.author-id {
  display: flex;
  align-items: center;
  gap: 14px;
}

.author-stamp {
  width: 48px;
  height: 48px;
  border-radius: 3px;
  background: var(--df-ink);
  color: #fdfcf9;
  font-family: var(--df-font-serif);
  font-size: 22px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--df-pro);
  flex-shrink: 0;
}

.author-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.author-title-row h3 {
  margin: 0;
  font-family: var(--df-font-serif);
  font-size: 22px;
  color: var(--df-ink);
}

.author-title-row span {
  font-family: var(--df-font-mono);
  font-size: 12px;
  color: var(--df-muted);
}

.author-sub {
  margin-top: 3px;
  font-size: 13px;
  color: var(--df-body);
}

.contact-ledger {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--df-rule);
}

.c-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 12px 4px;
  border: none;
  border-bottom: 1px solid var(--df-rule-subtle);
  background: transparent;
  text-align: left;
  transition: background-color 140ms ease;
}

.c-row:hover {
  background: rgba(255, 255, 255, 0.7);
}

.c-ico {
  color: var(--df-muted);
  flex-shrink: 0;
}

.c-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.c-k {
  font-size: 11px;
  color: var(--df-muted);
}

.c-v {
  font-family: var(--df-font-mono);
  font-size: 12.5px;
  color: var(--df-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-act {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: 1px solid var(--df-rule);
  background: var(--df-pure);
  font-size: 11px;
  font-weight: 600;
  color: var(--df-ink);
  flex-shrink: 0;
}

.c-act.is-done {
  border-color: var(--df-jade);
  background: var(--df-jade-light);
  color: var(--df-jade);
}

.author-foot-note {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--df-muted);
}

/* Footer */
.colophon-bar {
  margin-top: 52px;
  padding-top: 20px;
  border-top: 2px solid var(--df-ink);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12.5px;
  color: var(--df-muted);
}

.colophon-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--df-ink);
}

.colophon-brand .df-seal {
  width: 24px;
  height: 24px;
  font-size: 13px;
}

.colophon-sign {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-family: var(--df-font-mono);
  font-size: 11.5px;
}
</style>
