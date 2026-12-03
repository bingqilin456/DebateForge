<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { siteConfig } from '../config/siteConfig'

const metricsRef = ref<HTMLElement | null>(null)
const displayValues = ref<number[]>(siteConfig.metrics.map(() => 0))
let observer: IntersectionObserver | null = null
let animated = false

function runCountUp() {
  if (animated) return
  animated = true
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (prefersReduced) {
    displayValues.value = siteConfig.metrics.map((m) => m.value)
    return
  }

  const duration = 850
  const start = performance.now()
  const targets = siteConfig.metrics.map((m) => m.value)

  function frame(now: number) {
    const t = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - t, 3)
    displayValues.value = targets.map((target) => Math.round(target * eased))
    if (t < 1) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

onMounted(() => {
  if (!metricsRef.value || typeof IntersectionObserver === 'undefined') {
    displayValues.value = siteConfig.metrics.map((m) => m.value)
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        runCountUp()
        observer?.disconnect()
      }
    },
    { threshold: 0.2 },
  )
  observer.observe(metricsRef.value)
})

onUnmounted(() => {
  observer?.disconnect()
})

const specs = [
  {
    code: '01 · 安全与权限',
    title: '账号安全与私有数据隔离',
    desc: '按公网生产环境标准做好基础安全防护，而不是只能本地跑的演示脚本。',
    points: [
      '使用 Argon2id 加密密码，配合服务端 Session 与安全 Cookie',
      '所有写入接口强制校验 Origin 与 CSRF 防护',
      '全接口校验当前用户权限，越权访问他人私有资源一律返回 404',
      '前端禁止使用 v-html 防止 XSS，后端 SQL 全部参数化查询',
    ],
  },
  {
    code: '02 · 自带模型加密',
    title: '自带大模型加密托管（BYOK）',
    desc: '支持 DeepSeek、OpenAI GPT、火山方舟豆包及任意兼容 OpenAI 协议的 HTTPS 接口。',
    points: [
      '用户 API Key 仅在服务端使用主密钥加密后存入数据库',
      '前端全程不展示明文 Key，仅显示用户自定义别名',
      '支持主模型切换、连通性一键测试与多席裁判模型配置',
    ],
  },
  {
    code: '03 · 计分与隐私规则',
    title: '严谨的 ELO 计分与公开控制',
    desc: '核心计分和隐私规则全部由后端强校验，杜绝刷分与隐私泄露风险。',
    points: [
      '只有完整完赛的正式对局才结算一次 ELO（平局 0 分，模拟局不计分）',
      '思辨道场每题仅首次答对加 5 分；赛后修订重评不影响原局分',
      '自定义辩题与复盘默认私密，撤回公开后分享链接立即失效返回 404',
    ],
  },
  {
    code: '04 · 工程与测试',
    title: '务实的技术选型与全栈测试',
    desc: '不盲目堆砌 Redis、消息队列或 K8s，用清晰简洁的架构保证稳定性和可维护性。',
    points: [
      '101 个 Go 业务文件 + 121 个 Go 测试文件（含并发竞态检测）',
      '87 个前端源文件 + 50 个 Vitest 单测 + 17 个 Playwright 端到端测试',
      '在独立 MySQL 测试库跑通全部 33 份迁移脚本与双账号权限隔离测试',
    ],
  },
]
</script>

<template>
  <section id="engineering" class="ed-band">
    <div class="ed-container">
      <div class="ledger-chapter" data-reveal>
        <div class="ed-index">
          <span class="ed-index__num">04</span>
          <span class="ed-index__bar" />
          <span>ENGINEERING · 工程与安全亮点</span>
        </div>
        <h2 class="ed-heading">所有指标都对应真实源码，经得起代码审查与面试追问</h2>
      </div>

      <!-- Swiss Broadsheet Ruled Metrics Strip (Zero SaaS boxes) -->
      <div ref="metricsRef" class="ledger-metrics" data-reveal="delay-1">
        <article v-for="(metric, idx) in siteConfig.metrics" :key="metric.en" class="m-col">
          <div class="m-en">{{ metric.en }}</div>
          <div class="m-figure">
            <span class="m-num">{{ displayValues[idx] }}</span>
            <span class="m-unit">{{ metric.suffix }}</span>
          </div>
          <div class="m-label">{{ metric.label }}</div>
          <p class="m-desc">{{ metric.detail }}</p>
        </article>
      </div>

      <!-- Ruled 2x2 Broadsheet Specification Matrix -->
      <div class="spec-matrix" data-reveal="delay-2">
        <article v-for="item in specs" :key="item.code" class="spec-cell">
          <div class="spec-cell__code">{{ item.code }}</div>
          <h3 class="spec-cell__title">{{ item.title }}</h3>
          <p class="spec-cell__desc">{{ item.desc }}</p>
          <ul class="spec-cell__list">
            <li v-for="(pt, pIdx) in item.points" :key="pt">
              <span class="spec-idx">0{{ pIdx + 1 }}</span>
              <span>{{ pt }}</span>
            </li>
          </ul>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.ledger-chapter {
  margin-bottom: 22px;
}

/* 4-Column Ruled Newspaper Metrics */
.ledger-metrics {
  display: grid;
  grid-template-columns: repeat(1, minmax(0, 1fr));
  border-top: 2px solid var(--df-ink);
  border-bottom: 1px solid var(--df-ink);
  margin-bottom: clamp(32px, 4.5vw, 48px);
}

@media (min-width: 600px) {
  .ledger-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1024px) {
  .ledger-metrics {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.m-col {
  padding: 24px 20px 22px;
  border-bottom: 1px solid var(--df-rule);
}

@media (min-width: 600px) {
  .m-col {
    border-right: 1px solid var(--df-rule);
  }
  .m-col:nth-child(2n) {
    border-right: none;
  }
}

@media (min-width: 1024px) {
  .m-col {
    border-bottom: none;
    border-right: 1px solid var(--df-rule);
  }
  .m-col:nth-child(2n) {
    border-right: 1px solid var(--df-rule);
  }
  .m-col:last-child {
    border-right: none;
  }
}

.m-en {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--df-muted);
}

.m-figure {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin-top: 10px;
}

.m-num {
  font-family: var(--df-font-serif);
  font-size: clamp(42px, 4.6vw, 56px);
  font-weight: 900;
  line-height: 1;
  letter-spacing: -0.04em;
  color: var(--df-ink);
}

.m-unit {
  font-size: 16px;
  font-weight: 700;
  color: var(--df-pro);
}

.m-label {
  margin-top: 8px;
  font-size: 15px;
  font-weight: 700;
  color: var(--df-ink);
}

.m-desc {
  margin: 5px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--df-muted);
}

/* Ruled 2x2 Editorial Specification Matrix */
.spec-matrix {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  border-top: 1px solid var(--df-rule);
}

@media (min-width: 820px) {
  .spec-matrix {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.spec-cell {
  padding: 26px 0;
  border-bottom: 1px solid var(--df-rule);
  display: flex;
  flex-direction: column;
}

@media (min-width: 820px) {
  .spec-cell {
    padding: 28px 32px 28px 0;
  }
  .spec-cell:nth-child(2n) {
    padding: 28px 0 28px 32px;
    border-left: 1px solid var(--df-rule);
  }
}

.spec-cell__code {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--df-pro);
  margin-bottom: 10px;
}

.spec-cell__title {
  margin: 0 0 8px;
  font-family: var(--df-font-serif);
  font-size: 21px;
  font-weight: 700;
  color: var(--df-ink);
}

.spec-cell__desc {
  margin: 0 0 16px;
  font-size: 13.8px;
  line-height: 1.72;
  color: var(--df-body);
}

.spec-cell__list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.spec-cell__list li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13.2px;
  line-height: 1.58;
  color: var(--df-ink-soft);
}

.spec-idx {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  color: var(--df-pro);
  margin-top: 2px;
  flex-shrink: 0;
}
</style>
