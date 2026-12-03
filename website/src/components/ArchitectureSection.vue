<script setup lang="ts">
import { computed, ref } from 'vue'

interface ArchNode {
  id: string
  num: string
  step: string
  title: string
  en: string
  fileRef: string
  summary: string
  bullets: string[]
}

const nodes: ArchNode[] = [
  {
    id: 'claim',
    num: '01',
    step: '第 1 层 · 请求入口与防重机制',
    title: 'Gin 接口与防重认领层',
    en: 'API & IDEMPOTENCY',
    fileRef: 'backend/internal/debate/',
    summary:
      '流式发言与普通发言共用同一套防重机制，解决弱网重试、多标签页同时提交和并发冲突问题。',
    bullets: [
      '通过 client_request_id 防止重复提交，重试时直接返回已有结果',
      '通过版本号乐观锁 + 90 秒超时锁，避免并发写入冲突',
      '统一由数据库字段 debates.mode 控制赛制轮数，不在代码里写死',
    ],
  },
  {
    id: 'eino',
    num: '02',
    step: '第 2 层 · 多智能体核心编排',
    title: 'CloudWeGo Eino 编排引擎',
    en: 'EINO ORCHESTRATOR',
    fileRef: 'backend/internal/ai/adapter.go · stream.go',
    summary:
      '基于 CloudWeGo Eino v0.7 组织清晰克制的多智能体工作流，统一管理流式输出、JSON 格式校验与费用控制。',
    bullets: [
      '强制校验结构化 JSON 输出（json_object.go），异常时安全降级',
      '统一管理 Token 预算与试用额度（budget.go / trial_ledger.go）',
      '支持真实模型（BYOK）与免费本地模拟模式一键切换',
    ],
  },
  {
    id: 'agents',
    num: '03',
    step: '第 3 层 · 多智能体分工协作',
    title: '四大专职 AI 角色集群',
    en: 'SPECIALIZED AGENTS',
    fileRef: 'internal/ai/{stream,annotation,strategy,review}.go',
    summary:
      '不把所有任务塞进一个大 Prompt，而是拆成四个职责清晰、互相配合的专职 AI 角色。',
    bullets: [
      'AI 辩手（Debater）：按流派风格和当前轮次实时流式对抗发言',
      'AI 教练（Coach）：生成五类行内批注，按字符位置精准定位原文',
      '策略与裁判（Strategy / Jury）：提供赛前策略 + 多模型裁判团分票打分',
    ],
  },
  {
    id: 'byok',
    num: '04',
    step: '第 4 层 · 多模型路由与加密',
    title: '自带模型（BYOK）适配网关',
    en: 'BYOK MODEL ROUTER',
    fileRef: 'backend/internal/ai/custom.go',
    summary:
      '支持用户自带大模型 API Key（DeepSeek / OpenAI / 豆包火山方舟 / 兼容 OpenAI 协议的 HTTPS 接口），灵活可控。',
    bullets: [
      'API Key 仅在服务端主密钥加密存储，前端不展示明文、只显示别名',
      '裁判团每个席位可绑定不同模型，单个失败支持单独重试',
      '对外只返回统一错误提示，绝不暴露第三方接口原始报错堆栈',
    ],
  },
  {
    id: 'storage',
    num: '05',
    step: '第 5 层 · 数据持久化',
    title: 'MySQL + GORM 事务提交',
    en: 'MYSQL STORAGE',
    fileRef: 'backend/migrations/ (33 份 SQL 迁移)',
    summary:
      '技术选型务实克制，不盲目堆砌多余中间件；所有状态更新与流式结束信号都严格以数据库事务提交为准。',
    bullets: [
      '仅在数据库事务提交成功后才发送 SSE 结束事件（done）',
      '33 份独立版本迁移脚本，服务启动不自动建表，避免误改数据',
      '所有读写接口校验用户权限，越权访问他人私有数据一律返回 404',
    ],
  },
]

const selectedId = ref('eino')
const selectedNode = computed(() => nodes.find((n) => n.id === selectedId.value) || nodes[1])
</script>

<template>
  <!-- Full-bleed Sumi-Ink Architectural Drafting Blueprint -->
  <section id="architecture" class="ed-band ed-band--noir blueprint-band">
    <div class="ed-container">
      <div class="ed-head" data-reveal>
        <div>
          <div class="ed-index">
            <span class="ed-index__num">03</span>
            <span class="ed-index__bar" />
            <span>ARCHITECTURE · 多智能体架构</span>
          </div>
          <h2 class="ed-heading">拒绝「单 Prompt 玩具」<br />Go + Eino 生产级多智能体编排</h2>
        </div>
        <p class="ed-deck">
          点击下方任意节点，查看对应的 Go 后端模块路径、执行链路与并发控制机制。
        </p>
      </div>

      <div class="bp-layout" data-reveal="delay-1">
        <!-- Left True Orthogonal Architectural Diagram -->
        <div class="draft-board">
          <div class="draft-board__head">
            <span>系统架构与请求链路图</span>
            <span class="draft-legend">
              <i class="dl-pro" />主执行链路
              <i class="dl-con" />落库后返回 SSE done
            </span>
          </div>

          <div class="draft-shell">
            <!-- Continuous Vertical Dashed Cobalt SSE Return Rail connecting 05 Commit -> 01 -> Client -->
            <div class="sse-return-rail" aria-hidden="true">
              <span class="sse-return-rail__arrow">▲</span>
              <span class="sse-return-rail__line" />
              <span class="sse-return-rail__lbl">落库后回流 SSE done</span>
            </div>

            <div class="draft-canvas">
              <!-- Row 1: Client -> Claim Kernel (single clean request arrow; SSE return rides the dedicated blue rail) -->
              <div class="draft-row-top">
                <div class="client-station">
                  <span class="st-code">CLIENT</span>
                  <strong>Vue 3 前端</strong>
                  <span class="st-sub">SSE 消费 / 断流恢复</span>
                </div>

                <svg class="h-trace" viewBox="0 0 84 24" aria-hidden="true">
                  <line x1="2" y1="12" x2="75" y2="12" stroke="#c93b2b" stroke-width="1.4" />
                  <polygon points="74,8 82,12 74,16" fill="#c93b2b" />
                </svg>

                <button
                  type="button"
                  class="station"
                  :class="{ 'is-active': selectedId === nodes[0].id }"
                  @click="selectedId = nodes[0].id"
                >
                  <div class="station-top">
                    <span class="st-num">{{ nodes[0].num }}</span>
                    <span class="st-en">{{ nodes[0].en }}</span>
                    <span class="st-cue">{{ selectedId === nodes[0].id ? '当前查看' : '→' }}</span>
                  </div>
                  <strong>{{ nodes[0].title }}</strong>
                </button>
              </div>

              <!-- Directed Vertical Trace: Claim -> Eino (with solid mask behind label) -->
              <svg class="v-trace" viewBox="0 0 420 38" aria-hidden="true">
                <line x1="210" y1="0" x2="210" y2="30" stroke="#c93b2b" stroke-width="1.4" />
                <polygon points="206,29 210,37 214,29" fill="#c93b2b" />
                <rect x="219" y="8" width="184" height="18" fill="#141413" />
                <text x="224" y="21" class="trace-lbl">client_request_id · 90s Lease</text>
              </svg>

              <!-- Row 2: Eino Orchestrator Hub -->
              <button
                type="button"
                class="station station--hub"
                :class="{ 'is-active': selectedId === nodes[1].id }"
                @click="selectedId = nodes[1].id"
              >
                <div class="station-top">
                  <span class="st-num">{{ nodes[1].num }}</span>
                  <span class="st-en">{{ nodes[1].en }}</span>
                  <span class="st-cue">{{ selectedId === nodes[1].id ? '当前查看' : '点击查看 →' }}</span>
                </div>
                <strong>{{ nodes[1].title }}</strong>
                <span class="st-sub">统一编排 AI 辩手、教练批注、赛前策略与多模型裁判团</span>
              </button>

              <!-- Orthogonal Fork Trace: Eino -> (Agents | BYOK) with opaque label mask -->
              <svg class="fork-trace" viewBox="0 0 420 46" aria-hidden="true">
                <path d="M210,0 L210,21 L105,21 L105,38" fill="none" stroke="#c93b2b" stroke-width="1.35" />
                <polygon points="101,37 105,45 109,37" fill="#c93b2b" />
                <path d="M210,21 L315,21 L315,38" fill="none" stroke="#c93b2b" stroke-width="1.35" />
                <polygon points="311,37 315,45 319,37" fill="#c93b2b" />
                <rect x="120" y="10" width="180" height="19" fill="#141413" />
                <text x="210" y="23" text-anchor="middle" class="trace-lbl">Parallel &amp; Staged Dispatch</text>
              </svg>

              <!-- Row 3: Agents + BYOK -->
              <div class="draft-row-split">
                <button
                  type="button"
                  class="station"
                  :class="{ 'is-active': selectedId === nodes[2].id }"
                  @click="selectedId = nodes[2].id"
                >
                  <div class="station-top">
                    <span class="st-num">{{ nodes[2].num }}</span>
                    <span class="st-en">{{ nodes[2].en }}</span>
                    <span class="st-cue">{{ selectedId === nodes[2].id ? '当前查看' : '→' }}</span>
                  </div>
                  <strong>{{ nodes[2].title }}</strong>
                  <span class="st-sub">Debater · Coach · Strategy · Jury</span>
                </button>

                <button
                  type="button"
                  class="station"
                  :class="{ 'is-active': selectedId === nodes[3].id }"
                  @click="selectedId = nodes[3].id"
                >
                  <div class="station-top">
                    <span class="st-num">{{ nodes[3].num }}</span>
                    <span class="st-en">{{ nodes[3].en }}</span>
                    <span class="st-cue">{{ selectedId === nodes[3].id ? '当前查看' : '→' }}</span>
                  </div>
                  <strong>{{ nodes[3].title }}</strong>
                  <span class="st-sub">DeepSeek · OpenAI · 豆包 · HTTPS</span>
                </button>
              </div>

              <!-- Orthogonal Merge Trace -> MySQL Commit -->
              <svg class="fork-trace" viewBox="0 0 420 46" aria-hidden="true">
                <path d="M105,0 L105,21 L210,21 L210,38" fill="none" stroke="#c93b2b" stroke-width="1.35" />
                <path d="M315,0 L315,21 L210,21" fill="none" stroke="#c93b2b" stroke-width="1.35" />
                <polygon points="206,37 210,45 214,37" fill="#c93b2b" />
                <rect x="118" y="10" width="184" height="19" fill="#141413" />
                <text x="210" y="23" text-anchor="middle" class="trace-lbl">TX Commit → Emit SSE done</text>
              </svg>

              <!-- Row 4: Consistent Storage (clean uniform clickable station, no redundant text patch box) -->
              <button
                type="button"
                class="station"
                :class="{ 'is-active': selectedId === nodes[4].id }"
                @click="selectedId = nodes[4].id"
              >
                <div class="station-top">
                  <span class="st-num">{{ nodes[4].num }}</span>
                  <span class="st-en">{{ nodes[4].en }}</span>
                  <span class="st-cue">{{ selectedId === nodes[4].id ? '当前查看' : '→' }}</span>
                </div>
                <strong>{{ nodes[4].title }}</strong>
                <span class="st-sub">33 份版本迁移 · 确认提交后触发左侧 SSE done 结束推送</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Right Blueprint Specification Sheet -->
        <aside class="spec-sheet">
          <div class="spec-sheet__step">{{ selectedNode.step }}</div>
          <h3 class="spec-sheet__title">{{ selectedNode.title }}</h3>
          <code class="spec-sheet__file">{{ selectedNode.fileRef }}</code>
          <p class="spec-sheet__desc">{{ selectedNode.summary }}</p>

          <div class="spec-sheet__rule" />

          <div class="spec-sheet__k">核心实现与保障</div>
          <ul class="spec-sheet__list">
            <li v-for="(b, idx) in selectedNode.bullets" :key="b">
              <span class="spec-sheet__num">0{{ idx + 1 }}</span>
              <span>{{ b }}</span>
            </li>
          </ul>

          <div class="spec-sheet__pkgs">
            <span>后端五大核心模块</span>
            <div>
              <code>internal/ai</code>
              <code>internal/auth</code>
              <code>internal/debate</code>
              <code>internal/topic</code>
              <code>internal/platform</code>
            </div>
          </div>
        </aside>
      </div>
    </div>
  </section>
</template>

<style scoped>
.blueprint-band {
  background-image:
    linear-gradient(rgba(243, 239, 230, 0.032) 1px, transparent 1px),
    linear-gradient(90deg, rgba(243, 239, 230, 0.032) 1px, transparent 1px);
  background-size: 28px 28px;
}

.bp-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  align-items: stretch;
}

@media (min-width: 1000px) {
  .bp-layout {
    grid-template-columns: minmax(0, 1.32fr) minmax(320px, 0.88fr);
    gap: 28px;
  }
}

.draft-board {
  padding: 20px 22px 24px;
  border: 1px solid #35322d;
  border-radius: 2px;
  background: rgba(20, 20, 19, 0.86);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.draft-board__head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--df-noir-rule);
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  letter-spacing: 0.1em;
  color: var(--df-noir-muted);
}

.draft-legend {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.dl-pro,
.dl-con {
  display: inline-block;
  width: 14px;
  height: 2px;
  margin-right: -4px;
}

.dl-pro {
  background: var(--df-pro);
}

.dl-con {
  border-top: 2px dashed #60a5fa;
}

.draft-shell {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr);
  gap: 10px;
  align-items: stretch;
}

.sse-return-rail {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-block: 16px;
}

.sse-return-rail__arrow {
  font-size: 9px;
  line-height: 1;
  color: #60a5fa;
  margin-bottom: 2px;
}

.sse-return-rail__line {
  flex: 1;
  width: 0;
  border-left: 1.5px dashed #60a5fa;
  opacity: 0.85;
}

.sse-return-rail__lbl {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  writing-mode: vertical-rl;
  background: #141413;
  padding: 8px 3px;
  font-family: var(--df-font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  color: #93c5fd;
  white-space: nowrap;
}

.draft-canvas {
  display: flex;
  flex-direction: column;
}

.draft-row-top {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  align-items: center;
}

@media (min-width: 640px) {
  .draft-row-top {
    grid-template-columns: minmax(150px, 0.72fr) 72px minmax(0, 1.28fr);
    gap: 6px;
  }
}

.draft-row-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

@media (min-width: 640px) {
  .draft-row-split {
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
}

.client-station {
  padding: 12px 14px;
  border: 1px dashed #4a463f;
  border-radius: 2px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.st-code {
  font-family: var(--df-font-mono);
  font-size: 9.5px;
  letter-spacing: 0.12em;
  color: #60a5fa;
  font-weight: 700;
}

.client-station strong {
  font-size: 13.5px;
  color: var(--df-noir-text);
}

.h-trace {
  display: none;
  width: 100%;
  height: 26px;
}

@media (min-width: 640px) {
  .h-trace {
    display: block;
  }
}

.v-trace,
.fork-trace {
  width: 100%;
  height: 36px;
  display: block;
}

.trace-lbl {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  fill: #dbd5cb;
}

.st-cue {
  margin-left: auto;
  font-family: var(--df-font-mono);
  font-size: 10px;
  color: var(--df-noir-muted);
}

.station.is-active .st-cue {
  color: #f07668;
  font-weight: 700;
}

/* Monochrome Blueprint Stations: 0–2px sharp edges, only white + vermilion active */
.station {
  width: 100%;
  padding: 13px 15px;
  border-radius: 2px;
  border: 1px solid #35322d;
  background: #171614;
  color: var(--df-noir-text);
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 150ms ease, background-color 150ms ease;
}

.station:hover {
  border-color: #7c756a;
}

.station.is-active {
  background: #201e1c;
  border-color: var(--df-pro);
  box-shadow: inset 3px 0 0 var(--df-pro);
}

.station-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.st-num {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
  color: var(--df-pro);
}

.st-en {
  font-family: var(--df-font-mono);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  color: #c5beb3;
}

.station strong {
  font-size: 14px;
  color: var(--df-noir-text);
}

.st-sub {
  font-family: var(--df-font-mono);
  font-size: 11px;
  color: #c5beb3;
}

.station--commit {
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}

.commit-left {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.return-tag {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  color: #60a5fa;
  border: 1px dashed rgba(96, 165, 250, 0.45);
  padding: 3px 8px;
}

/* Right Spec Sheet */
.spec-sheet {
  padding: 24px 26px;
  border: 1px solid #35322d;
  border-radius: 2px;
  background: rgba(25, 24, 22, 0.92);
  display: flex;
  flex-direction: column;
}

.spec-sheet__step {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--df-pro);
  margin-bottom: 8px;
}

.spec-sheet__title {
  margin: 0 0 10px;
  font-family: var(--df-font-serif);
  font-size: 24px;
  color: var(--df-noir-text);
}

.spec-sheet__file {
  align-self: flex-start;
  font-family: var(--df-font-mono);
  font-size: 11.5px;
  color: var(--df-noir-text);
  border: 1px solid rgba(201, 59, 43, 0.55);
  background: rgba(201, 59, 43, 0.1);
  padding: 3px 9px;
  margin-bottom: 14px;
}

.spec-sheet__desc {
  margin: 0;
  font-size: 14px;
  line-height: 1.78;
  color: #d6d0c6;
}

.spec-sheet__rule {
  height: 1px;
  background: var(--df-noir-rule);
  margin-block: 18px;
}

.spec-sheet__k {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--df-noir-muted);
  margin-bottom: 12px;
}

.spec-sheet__list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.spec-sheet__list li {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 13.4px;
  line-height: 1.6;
  color: var(--df-noir-text);
}

.spec-sheet__num {
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--df-pro);
  margin-top: 2px;
  flex-shrink: 0;
}

.spec-sheet__pkgs {
  margin-top: auto;
  padding-top: 22px;
}

.spec-sheet__pkgs span {
  display: block;
  font-size: 11px;
  color: var(--df-noir-muted);
  margin-bottom: 8px;
}

.spec-sheet__pkgs div {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.spec-sheet__pkgs code {
  font-family: var(--df-font-mono);
  font-size: 11px;
  padding: 3px 8px;
  border: 1px solid #35322d;
  color: #e5dfd5;
}
</style>
