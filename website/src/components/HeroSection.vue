<script setup lang="ts">
import { ArrowDown, ArrowUpRight, Github } from 'lucide-vue-next'
import { siteConfig } from '../config/siteConfig'
import MiniDebateStage from './MiniDebateStage.vue'

function scrollToStage() {
  document.getElementById('interactive-demo')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <section id="stage" class="ed-band ed-band--hero">
    <div id="top" />
    <div class="ed-container">
      <!-- Broadsheet Masthead (tightened so live stage opens higher on viewport) -->
      <div class="masthead" data-reveal>
        <div class="masthead__meta">
          <span class="meta-stack">GO 1.27 · CLOUDWEGO EINO · VUE 3 · MYSQL 8</span>
          <span class="meta-live">线上环境已部署 · 支持自带模型 Key</span>
        </div>

        <div class="masthead__grid">
          <div class="masthead__left">
            <h1 class="display-title">
              让思想在<span class="clash-word"><span class="cw-pro">交</span><span class="cw-con">锋</span></span>中<br />
              不断进化。
            </h1>

            <p class="display-lead">
              {{ siteConfig.brand.subtitle }}
            </p>

            <!-- Unified 2-button system + subtle inline jump link (zero orphan button row on mobile) -->
            <div class="hero-cta-row">
              <div class="hero-cta-pair">
                <a
                  :href="siteConfig.links.liveDemo"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="ed-btn ed-btn--pro"
                >
                  <span>进入线上体验</span>
                  <ArrowUpRight :size="15" />
                </a>
                <a
                  :href="siteConfig.links.github"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="ed-btn ed-btn--line"
                >
                  <Github :size="15" />
                  <span>GitHub 源码</span>
                </a>
              </div>
              <button type="button" class="stage-jump-link" @click="scrollToStage">
                <span>免部署直接体验下方演示</span>
                <ArrowDown :size="14" />
              </button>
            </div>
          </div>

          <aside class="spec-rail" aria-label="项目概览">
            <div class="spec-rail__head">
              <span class="vertical-seal" aria-hidden="true">思弈</span>
              <div class="spec-rail__caption">
                <span class="spec-mono">项目概览 · 2026</span>
                <strong>AI 多智能体辩论训练平台</strong>
              </div>
            </div>

            <dl class="spec-table">
              <div class="spec-row">
                <dt>核心玩法</dt>
                <dd>四轮双边辩论 · 思弈杯晋级赛 · 思辨道场</dd>
              </div>
              <div class="spec-row">
                <dt>AI 架构</dt>
                <dd>Eino 驱动 AI 辩手、教练批注与多模型裁判团</dd>
              </div>
              <div class="spec-row">
                <dt>工程规模</dt>
                <dd>33 份 MySQL 迁移脚本 · 188 个自动化测试</dd>
              </div>
              <div class="spec-row">
                <dt>安全防护</dt>
                <dd>自带 Key 加密存储 · Argon2id · 私有数据隔离</dd>
              </div>
            </dl>
          </aside>
        </div>
      </div>

      <!-- Compact Section 01 Intro -->
      <div id="interactive-demo" class="ledger-intro" data-reveal>
        <div class="ed-index">
          <span class="ed-index__num">01</span>
          <span class="ed-index__bar" />
          <span class="ed-index__en">INTERACTIVE DEMO</span>
          <span class="ed-index__sep">·</span>
          <span class="ed-index__zh">免部署交互演示</span>
        </div>
        <span class="demo-guide-cue">无需登录 · 可直接切换辩题、推进四轮、点击彩色批注</span>
      </div>

      <MiniDebateStage />
    </div>
  </section>
</template>

<style scoped>
.masthead {
  margin-bottom: clamp(28px, 3.6vw, 42px);
}

.masthead__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 16px;
  padding-bottom: 10px;
  border-bottom: 2px solid var(--df-ink);
  margin-bottom: clamp(20px, 3vw, 30px);
  font-family: var(--df-font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--df-muted);
}

.meta-vol {
  color: var(--df-ink);
  font-weight: 700;
}

.meta-live {
  color: var(--df-jade);
  font-weight: 700;
}

.masthead__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

@media (min-width: 1024px) {
  .masthead__grid {
    grid-template-columns: minmax(0, 1.38fr) minmax(300px, 0.78fr);
    gap: 48px;
    align-items: start;
  }
}

.display-title {
  margin: 0 0 18px;
  font-family: var(--df-font-serif);
  font-size: clamp(40px, 5.6vw, 68px);
  font-weight: 900;
  line-height: 1.16;
  letter-spacing: -0.028em;
  color: var(--df-ink);
}

/* Confrontation word treatment: clean red/blue dual tone + gapped underline BELOW descenders */
.clash-word {
  position: relative;
  display: inline-block;
  padding-bottom: 6px;
}

.cw-pro {
  color: var(--df-pro);
}

.cw-con {
  color: var(--df-con);
}

.clash-word::before,
.clash-word::after {
  content: '';
  position: absolute;
  bottom: 0;
  height: 2.5px;
}

.clash-word::before {
  left: 2px;
  width: calc(50% - 4px);
  background: var(--df-pro);
}

.clash-word::after {
  right: 2px;
  width: calc(50% - 4px);
  background: var(--df-con);
}

.display-lead {
  margin: 0 0 22px;
  max-width: 610px;
  font-size: clamp(14.5px, 1.3vw, 16px);
  line-height: 1.78;
  color: var(--df-body);
}

.hero-cta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 18px;
}

.hero-cta-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  width: 100%;
}

@media (min-width: 540px) {
  .hero-cta-pair {
    display: inline-flex;
    width: auto;
  }
}

.stage-jump-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 2px;
  border: none;
  border-bottom: 1px dashed var(--df-muted);
  background: transparent;
  font-size: 13px;
  font-weight: 600;
  color: var(--df-body);
  transition: color 150ms ease, border-color 150ms ease;
}

.stage-jump-link:hover {
  color: var(--df-pro);
  border-bottom-color: var(--df-pro);
}

/* Hairline Ruled Monograph Spec Rail (compact on mobile so live stage rises closer to fold) */
.spec-rail {
  display: none;
}

@media (min-width: 768px) {
  .spec-rail {
    display: block;
    padding-top: 16px;
    border-top: 1px solid var(--df-ink);
  }
}

@media (min-width: 1024px) {
  .spec-rail {
    padding-top: 2px;
    padding-left: 28px;
    border-top: none;
    border-left: 1px solid var(--df-rule);
  }
}

.spec-rail__head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--df-rule);
  margin-bottom: 6px;
}

.vertical-seal {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  writing-mode: vertical-rl;
  padding: 5px 4px;
  border-radius: 2px;
  background: var(--df-pro);
  color: #fdfcf9;
  font-family: var(--df-font-serif);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.14em;
  line-height: 1;
  user-select: none;
}

.spec-rail__caption {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.spec-mono {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--df-muted);
}

.spec-rail__caption strong {
  font-family: var(--df-font-serif);
  font-size: 15px;
  color: var(--df-ink);
}

.spec-table {
  margin: 0;
  display: flex;
  flex-direction: column;
}

.spec-row {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px solid var(--df-rule-subtle);
  font-size: 12.6px;
  line-height: 1.48;
}

.spec-row:last-child {
  border-bottom: none;
}

.spec-row dt {
  font-weight: 600;
  color: var(--df-muted);
}

.spec-row dd {
  margin: 0;
  color: var(--df-ink-soft);
}

.ledger-intro {
  scroll-margin-top: 66px;
  margin-bottom: 10px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 14px;
}

.ledger-intro .ed-index {
  margin-bottom: 0;
}

.demo-guide-cue {
  font-size: 12px;
  color: var(--df-muted);
}

.ed-index__sep {
  opacity: 0.4;
  display: none;
}

.ed-index__en {
  display: none;
}

@media (min-width: 520px) {
  .ed-index__en,
  .ed-index__sep {
    display: inline;
  }
}
</style>
