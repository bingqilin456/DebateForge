<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Modal } from '@arco-design/web-vue'
import { createNeonCatalogApi, neonCategoryLabels } from '../../api/neonCatalog'
import type { ApiClient } from '../../api/client'
import type { DebateDifficulty, NeonOpponent, NeonOpponentDraft, NeonTopic, NeonTopicCategory, NeonTopicDraft } from '../../types/api'
import { CUSTOM_TOPIC_BACKGROUND_MAX_CHARS, CUSTOM_TOPIC_TITLE_MAX_CHARS } from '../../shared/limits'
import ArenaIcon from './ArenaIcon.vue'

const props = defineProps<{ client: ApiClient; topics: NeonTopic[]; opponents: NeonOpponent[]; disabled: boolean; showManagement: boolean }>()
const emit = defineEmits<{
  changed: []
  'topic-created': [topic: NeonTopic, difficulty: DebateDifficulty]
  'opponent-created': [opponent: NeonOpponent]
  'topic-removed': [id: string]
  'opponent-removed': [id: string]
}>()
const editorKind = defineModel<'topics' | 'opponents'>('editorKind')
const published = ref(false)
const topicDifficulty = ref<DebateDifficulty>('beginner')
const savedItem = ref<NeonTopic | NeonOpponent>()
const confirmDeleteKey = ref<string>()
watch(editorKind, kind => {
  confirmDeleteKey.value = undefined
  if (!kind) {
    editTopic()
    editOpponent()
    savedItem.value = undefined
    error.value = ''
    published.value = false
    topicDifficulty.value = 'beginner'
  }
})
const kind = ref<'topics' | 'opponents'>('topics')
const pending = ref(false)
const error = ref('')
const message = ref('')
const visibilityTarget = ref<NeonTopic | NeonOpponent>()
const editTopicId = ref<string>()
const editOpponentId = ref<string>()
const topicDraft = ref<NeonTopicDraft>(emptyTopic())
const opponentDraft = ref<NeonOpponentDraft>(emptyOpponent())
const ownTopics = computed(() => props.topics.filter(item => item.owned))
const ownOpponents = computed(() => props.opponents.filter(item => item.owned))
const topicCategories = Object.entries(neonCategoryLabels) as [NeonTopicCategory, string][]
const difficultyOptions: { value: DebateDifficulty; label: string; hint: string }[] = [
  { value: 'beginner', label: '入门', hint: '600–800 字' },
  { value: 'varsity', label: '校队', hint: '800–1100 字' },
  { value: 'national', label: '国赛级', hint: '1000–1400 字' },
]
const difficultyLabelMap: Record<DebateDifficulty, string> = {
  beginner: '入门',
  varsity: '校队',
  national: '国赛级',
}
const topicTitleCount = computed(() => [...topicDraft.value.title].length)
const topicBackgroundCount = computed(() => [...topicDraft.value.background].length)
const opponentNameCount = computed(() => [...opponentDraft.value.name].length)
const opponentTagCount = computed(() => [...opponentDraft.value.tag].length)
const opponentPersonaCount = computed(() => [...opponentDraft.value.persona].length)
const canSaveTopic = computed(() => !!topicDraft.value.title.trim() && topicTitleCount.value <= CUSTOM_TOPIC_TITLE_MAX_CHARS
  && topicBackgroundCount.value <= CUSTOM_TOPIC_BACKGROUND_MAX_CHARS)
function validField(value: string, max: number) { return !!value.trim() && [...value].length <= max }
const canSaveOpponent = computed(() => validField(opponentDraft.value.name, 40)
  && validField(opponentDraft.value.tag, 30) && validField(opponentDraft.value.persona, 1000))
const isEditing = computed(() => editorKind.value === 'topics' ? !!editTopicId.value : !!editOpponentId.value)
const modalTitle = computed(() => editorKind.value === 'topics'
  ? (editTopicId.value ? '编辑辩题' : '自定义新辩题')
  : (editOpponentId.value ? '编辑 AI 辩手' : '自定义 AI 辩手'))
const modalSubtitle = computed(() => {
  if (isEditing.value) return '修改后会用于后续新开对局，不影响已有历史对局快照。'
  return editorKind.value === 'topics'
    ? '拟定正反可辩的议题与背景，创建后即可直接进入竞技场。'
    : '设定辩手流派、交锋强度与人设，打造专属陪练对手。'
})

function emptyTopic(): NeonTopicDraft { return { title: '', background: '', category: 'technology' } }
function emptyOpponent(): NeonOpponentDraft { return { name: '', tag: '', difficulty: 'beginner', persona: '' } }
function editTopic(item?: NeonTopic) {
  confirmDeleteKey.value = undefined
  savedItem.value = undefined
  error.value = ''
  editTopicId.value = item?.id
  published.value = item?.public ?? false
  if (item) editorKind.value = 'topics'
  topicDraft.value = item ? { title: item.title, background: item.background, category: item.category } : emptyTopic()
}
function editOpponent(item?: NeonOpponent) {
  confirmDeleteKey.value = undefined
  savedItem.value = undefined
  error.value = ''
  editOpponentId.value = item?.id
  published.value = item?.public ?? false
  if (item) editorKind.value = 'opponents'
  opponentDraft.value = item ? { name: item.name, tag: item.tag, difficulty: item.difficulty, persona: item.persona } : emptyOpponent()
}

function resetToCreate() {
  if (editorKind.value === 'topics') editTopic()
  else if (editorKind.value === 'opponents') editOpponent()
}

function itemDeleteKey(item: NeonTopic | NeonOpponent) {
  return `${'title' in item ? 'topic' : 'opponent'}:${item.id}`
}

async function mutate(action: () => Promise<unknown>, success: string) {
  if (pending.value || props.disabled) return false
  pending.value = true
  message.value = ''
  error.value = ''
  try {
    await action()
    message.value = success
    emit('changed')
    return true
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '保存失败，请重试。'
    return false
  } finally {
    pending.value = false
  }
}

async function save() {
  const activeKind = editorKind.value
  if (!activeKind || pending.value || props.disabled || !(activeKind === 'topics' ? canSaveTopic.value : canSaveOpponent.value)) return
  pending.value = true
  error.value = ''
  const catalog = createNeonCatalogApi(props.client)
  const editing = activeKind === 'topics' ? !!editTopicId.value : !!editOpponentId.value
  try {
    const item = savedItem.value ?? (activeKind === 'topics'
      ? await catalog.saveTopic(topicDraft.value, editTopicId.value)
      : await catalog.saveOpponent(opponentDraft.value, editOpponentId.value))
    savedItem.value = item
    if (item.public !== published.value) {
      if ('title' in item) await catalog.topicVisibility(item.id, published.value)
      else await catalog.opponentVisibility(item.id, published.value)
    }
    editorKind.value = undefined
    if (editing) emit('changed')
    else if ('title' in item) emit('topic-created', { ...item, public: published.value }, topicDifficulty.value)
    else emit('opponent-created', { ...item, public: published.value })
  } catch (failure) {
    const detail = failure instanceof Error ? failure.message : '保存失败，请重试。'
    error.value = savedItem.value ? `内容已保存，公开状态更新失败。 ${detail}` : detail
  } finally {
    pending.value = false
  }
}

function closeEditor() {
  if (pending.value) return
  if (savedItem.value) emit('changed')
  editorKind.value = undefined
}

function applyVisibility(item: NeonTopic | NeonOpponent) {
  const isTopic = 'title' in item
  const catalog = createNeonCatalogApi(props.client)
  confirmDeleteKey.value = undefined
  return mutate(() => isTopic ? catalog.topicVisibility(item.id, !item.public) : catalog.opponentVisibility(item.id, !item.public),
    item.public ? '已撤回公开。' : '已公开。')
}

function toggleVisibility(item: NeonTopic | NeonOpponent) {
  confirmDeleteKey.value = undefined
  if (item.public) {
    void applyVisibility(item)
    return
  }
  visibilityTarget.value = item
}

function confirmVisibility() {
  const item = visibilityTarget.value
  if (!item) return
  visibilityTarget.value = undefined
  void applyVisibility(item)
}

function requestDelete(item: NeonTopic | NeonOpponent) {
  confirmDeleteKey.value = itemDeleteKey(item)
}

async function confirmDelete(item: NeonTopic | NeonOpponent) {
  const isTopic = 'title' in item
  const catalog = createNeonCatalogApi(props.client)
  const ok = await mutate(
    () => isTopic ? catalog.removeTopic(item.id) : catalog.removeOpponent(item.id),
    isTopic ? '已删除自定义辩题。' : '已删除自定义 AI 辩手。',
  )
  if (!ok) return
  confirmDeleteKey.value = undefined
  if (isTopic) {
    if (editTopicId.value === item.id) editTopic()
    emit('topic-removed', item.id)
  } else {
    if (editOpponentId.value === item.id) editOpponent()
    emit('opponent-removed', item.id)
  }
}
</script>

<template>
  <details v-if="showManagement && (ownTopics.length || ownOpponents.length)" class="catalog-editor" data-catalog-management>
    <summary class="catalog-summary">
      <span class="summary-main">
        <span class="summary-icon" aria-hidden="true"><ArenaIcon name="library" :size="15" /></span>
        <span>
          <strong>管理自定义辩题与 AI 辩手</strong>
          <small>支持编辑内容、切换公开状态或删除自定义条目</small>
        </span>
      </span>
      <span class="summary-right">
        <span class="count-pill">辩题 {{ ownTopics.length }}</span>
        <span class="count-pill">辩手 {{ ownOpponents.length }}</span>
        <ArenaIcon name="chevron-down" :size="15" class="summary-chevron" />
      </span>
    </summary>
    <div class="catalog-body">
      <div class="editor-tabs" role="tablist" aria-label="自定义目录分类">
        <button type="button" :aria-pressed="kind === 'topics'" @click="kind = 'topics'">我的辩题 ({{ ownTopics.length }})</button>
        <button type="button" :aria-pressed="kind === 'opponents'" @click="kind = 'opponents'">我的 AI 辩手 ({{ ownOpponents.length }})</button>
      </div>
      <p v-if="message" class="management-status" role="status">{{ message }}</p>
      <p v-if="error && !editorKind" class="management-error" role="alert">{{ error }}</p>
      <template v-if="kind === 'topics'">
        <ul v-if="ownTopics.length" class="catalog-list">
          <li v-for="topic in ownTopics" :key="topic.id" class="catalog-row" :data-custom-topic-row="topic.id">
            <div class="row-main">
              <div class="row-head">
                <strong class="row-title">{{ topic.title }}</strong>
                <span class="row-pill">{{ neonCategoryLabels[topic.category] }}</span>
                <span class="status-pill" :class="topic.public ? 'is-public' : 'is-private'">
                  {{ topic.public ? '已公开' : '仅本人可见' }}
                </span>
              </div>
              <p v-if="topic.background" class="row-excerpt">{{ topic.background }}</p>
            </div>
            <div class="row-actions">
              <template v-if="confirmDeleteKey === itemDeleteKey(topic)">
                <span class="delete-hint">确定删除？</span>
                <button type="button" class="action-btn is-danger-solid" :data-confirm-delete-topic="topic.id" :disabled="pending || disabled" @click="confirmDelete(topic)">确认删除</button>
                <button type="button" class="action-btn" :disabled="pending" @click="confirmDeleteKey = undefined">取消</button>
              </template>
              <template v-else>
                <button type="button" class="action-btn" :disabled="pending || disabled" @click="editTopic(topic)">
                  <ArenaIcon name="pencil" :size="12" />编辑
                </button>
                <button type="button" class="action-btn" :disabled="pending || disabled" @click="toggleVisibility(topic)">
                  <ArenaIcon :name="topic.public ? 'lock' : 'globe'" :size="12" />{{ topic.public ? '撤回' : '公开' }}
                </button>
                <button type="button" class="action-btn is-danger" :data-delete-topic="topic.id" :disabled="pending || disabled" @click="requestDelete(topic)">
                  <ArenaIcon name="trash-2" :size="12" />删除
                </button>
              </template>
            </div>
          </li>
        </ul>
        <p v-else class="catalog-empty">还没有创建自定义辩题。</p>
      </template>
      <template v-else>
        <ul v-if="ownOpponents.length" class="catalog-list">
          <li v-for="opponent in ownOpponents" :key="opponent.id" class="catalog-row" :data-custom-opponent-row="opponent.id">
            <div class="row-main">
              <div class="row-head">
                <strong class="row-title">{{ opponent.name }}</strong>
                <span class="row-pill">{{ difficultyLabelMap[opponent.difficulty] }}</span>
                <span class="row-tag">{{ opponent.tag }}</span>
                <span class="status-pill" :class="opponent.public ? 'is-public' : 'is-private'">
                  {{ opponent.public ? '已公开' : '仅本人可见' }}
                </span>
              </div>
              <p class="row-excerpt">{{ opponent.persona }}</p>
            </div>
            <div class="row-actions">
              <template v-if="confirmDeleteKey === itemDeleteKey(opponent)">
                <span class="delete-hint">确定删除？</span>
                <button type="button" class="action-btn is-danger-solid" :data-confirm-delete-opponent="opponent.id" :disabled="pending || disabled" @click="confirmDelete(opponent)">确认删除</button>
                <button type="button" class="action-btn" :disabled="pending" @click="confirmDeleteKey = undefined">取消</button>
              </template>
              <template v-else>
                <button type="button" class="action-btn" :disabled="pending || disabled" @click="editOpponent(opponent)">
                  <ArenaIcon name="pencil" :size="12" />编辑
                </button>
                <button type="button" class="action-btn" :disabled="pending || disabled" @click="toggleVisibility(opponent)">
                  <ArenaIcon :name="opponent.public ? 'lock' : 'globe'" :size="12" />{{ opponent.public ? '撤回' : '公开' }}
                </button>
                <button type="button" class="action-btn is-danger" :data-delete-opponent="opponent.id" :disabled="pending || disabled" @click="requestDelete(opponent)">
                  <ArenaIcon name="trash-2" :size="12" />删除
                </button>
              </template>
            </div>
          </li>
        </ul>
        <p v-else class="catalog-empty">还没有创建自定义 AI 辩手。</p>
      </template>
    </div>
  </details>

  <Modal
    :visible="!!editorKind"
    modal-class="neon-catalog-modal"
    width="min(580px, calc(100vw - 24px))"
    align-center
    :footer="false"
    :closable="!pending"
    :mask-closable="!pending"
    :esc-to-close="!pending"
    @cancel="closeEditor"
  >
    <template #title>
      <div class="modal-header-block">
        <span class="modal-icon-badge" :class="editorKind === 'topics' ? 'is-topic' : 'is-opponent'">
          <ArenaIcon :name="editorKind === 'topics' ? 'book-open' : 'user-plus'" :size="17" />
        </span>
        <div class="modal-title-text">
          <span class="modal-heading">{{ modalTitle }}</span>
          <span class="modal-subtitle">{{ modalSubtitle }}</span>
        </div>
      </div>
    </template>
    <form v-if="editorKind" class="catalog-form" @submit.prevent="save">
      <div v-if="isEditing" class="editing-banner">
        <span>正在编辑已有条目</span>
        <button type="button" class="banner-link" :disabled="pending" @click="resetToCreate">改为新建</button>
      </div>
      <fieldset :disabled="pending || disabled || !!savedItem">
        <template v-if="editorKind === 'topics'">
          <div class="field">
            <div class="field-header">
              <label for="topic-title">辩题 <span class="required-dot" aria-hidden="true">*</span></label>
              <span class="char-counter" :class="{ 'is-over': topicTitleCount > CUSTOM_TOPIC_TITLE_MAX_CHARS }">
                {{ topicTitleCount }} / {{ CUSTOM_TOPIC_TITLE_MAX_CHARS }}
              </span>
            </div>
            <input
              id="topic-title"
              v-model="topicDraft.title"
              placeholder="例如：大学阶段应当先广泛探索，还是尽早专注单一方向？"
              required
            />
          </div>
          <div class="field">
            <span id="topic-category-label" class="field-label">主题分类</span>
            <div class="chip-group" role="radiogroup" aria-labelledby="topic-category-label">
              <button v-for="[value, label] in topicCategories" :key="value" type="button" class="chip"
                :class="{ active: topicDraft.category === value }" role="radio"
                :aria-checked="topicDraft.category === value" @click="topicDraft.category = value">{{ label }}</button>
            </div>
          </div>
          <div class="field">
            <div class="field-header">
              <label for="topic-background">辩题背景 <span class="optional-tag">选填</span></label>
              <span class="char-counter" :class="{ 'is-over': topicBackgroundCount > CUSTOM_TOPIC_BACKGROUND_MAX_CHARS }">
                {{ topicBackgroundCount }} / {{ CUSTOM_TOPIC_BACKGROUND_MAX_CHARS }}
              </span>
            </div>
            <textarea
              id="topic-background"
              v-model="topicDraft.background"
              rows="3"
              placeholder="补充现实语境、核心争议焦点或正反双方可切入的边界条件。"
            ></textarea>
          </div>
          <div v-if="!editTopicId" class="field">
            <span id="topic-difficulty-label" class="field-label">初始交锋难度</span>
            <div class="difficulty-grid" role="radiogroup" aria-labelledby="topic-difficulty-label">
              <button v-for="option in difficultyOptions" :key="option.value" type="button" class="difficulty-card"
                :class="{ active: topicDifficulty === option.value }" role="radio"
                :aria-checked="topicDifficulty === option.value" @click="topicDifficulty = option.value">
                <strong>{{ option.label }}</strong>
                <small>{{ option.hint }}</small>
              </button>
            </div>
          </div>
        </template>
        <template v-else>
          <div class="field-row">
            <div class="field">
              <div class="field-header">
                <label for="opponent-name">辩手名称 <span class="required-dot" aria-hidden="true">*</span></label>
                <span class="char-counter" :class="{ 'is-over': opponentNameCount > 40 }">{{ opponentNameCount }} / 40</span>
              </div>
              <input
                id="opponent-name"
                v-model="opponentDraft.name"
                placeholder="例如：严苛逻辑控"
                required
              />
            </div>
            <div class="field">
              <div class="field-header">
                <label for="opponent-tag">风格标签 <span class="required-dot" aria-hidden="true">*</span></label>
                <span class="char-counter" :class="{ 'is-over': opponentTagCount > 30 }">{{ opponentTagCount }} / 30</span>
              </div>
              <input
                id="opponent-tag"
                v-model="opponentDraft.tag"
                placeholder="例如：前提追问 · 归谬压迫"
                required
              />
            </div>
          </div>
          <div class="field">
            <span id="opponent-difficulty-label" class="field-label">交锋强度</span>
            <div class="difficulty-grid" role="radiogroup" aria-labelledby="opponent-difficulty-label">
              <button v-for="option in difficultyOptions" :key="option.value" type="button" class="difficulty-card"
                :class="{ active: opponentDraft.difficulty === option.value }" role="radio"
                :aria-checked="opponentDraft.difficulty === option.value" @click="opponentDraft.difficulty = option.value">
                <strong>{{ option.label }}</strong>
                <small>{{ option.hint }}</small>
              </button>
            </div>
          </div>
          <div class="field">
            <div class="field-header">
              <label for="opponent-persona">辩手人设 <span class="required-dot" aria-hidden="true">*</span></label>
              <span class="char-counter" :class="{ 'is-over': opponentPersonaCount > 1000 }">{{ opponentPersonaCount }} / 1000</span>
            </div>
            <textarea
              id="opponent-persona"
              v-model="opponentDraft.persona"
              rows="4"
              placeholder="描述这位 AI 辩手的论证习惯、追问方式与攻防偏好，例如：偏好拆解隐含前提，要求每个判断给出反例与边界。"
              required
            ></textarea>
          </div>
        </template>
      </fieldset>

      <label class="visibility-card" :class="{ 'is-public': published }">
        <span class="visibility-copy">
          <span class="visibility-title">
            <ArenaIcon :name="published ? 'globe' : 'lock'" :size="14" />
            <strong>公开给其他用户选用</strong>
            <span class="status-pill" :class="published ? 'is-public' : 'is-private'">
              {{ published ? '公开到广场' : '仅本人可见' }}
            </span>
          </span>
          <small>{{ published ? '保存后会展示在公共大厅，可随时撤回公开或删除。' : '默认仅当前账号可见，开启后其他辩手也能选用。' }}</small>
        </span>
        <span class="switch-control">
          <input v-model="published" type="checkbox" :disabled="pending || disabled" />
          <span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>
        </span>
      </label>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>

      <div class="editor-actions">
        <button type="button" class="btn-secondary" :disabled="pending" @click="closeEditor">取消</button>
        <button
          class="submit"
          type="submit"
          :disabled="pending || disabled || !(editorKind === 'topics' ? canSaveTopic : canSaveOpponent)"
        >
          <ArenaIcon :name="isEditing ? 'check' : 'plus-circle'" :size="14" />
          {{ pending ? '保存中…' : isEditing ? '保存修改' : editorKind === 'topics' ? '创建并开始辩论' : '创建并选用' }}
        </button>
      </div>

      <section
        v-if="editorKind === 'topics' ? ownTopics.length : ownOpponents.length"
        class="modal-manage"
        :aria-label="editorKind === 'topics' ? '我的自定义辩题' : '我的自定义 AI 辩手'"
        data-modal-catalog-manage
      >
        <div class="modal-manage-head">
          <h4>{{ editorKind === 'topics' ? '我的自定义辩题' : '我的自定义 AI 辩手' }}</h4>
          <span>{{ editorKind === 'topics' ? ownTopics.length : ownOpponents.length }} 项</span>
        </div>
        <div class="modal-manage-list">
          <template v-if="editorKind === 'topics'">
            <div v-for="topic in ownTopics" :key="topic.id" class="modal-manage-row" :class="{ 'is-active': editTopicId === topic.id }">
              <div class="manage-info">
                <div class="manage-title-line">
                  <strong :title="topic.title">{{ topic.title }}</strong>
                  <span class="status-pill" :class="topic.public ? 'is-public' : 'is-private'">{{ topic.public ? '已公开' : '私密' }}</span>
                </div>
                <span class="manage-meta">{{ neonCategoryLabels[topic.category] }}<template v-if="topic.background"> · {{ topic.background }}</template></span>
              </div>
              <div class="manage-actions">
                <template v-if="confirmDeleteKey === itemDeleteKey(topic)">
                  <button type="button" class="mini-btn is-danger-solid" :data-modal-confirm-delete-topic="topic.id" :disabled="pending || disabled" @click="confirmDelete(topic)">确认删除</button>
                  <button type="button" class="mini-btn" :disabled="pending" @click="confirmDeleteKey = undefined">取消</button>
                </template>
                <template v-else>
                  <button type="button" class="mini-btn" :disabled="pending || disabled" @click="editTopic(topic)">编辑</button>
                  <button type="button" class="mini-btn" :disabled="pending || disabled" @click="toggleVisibility(topic)">{{ topic.public ? '撤回' : '公开' }}</button>
                  <button type="button" class="mini-btn is-danger" :data-modal-delete-topic="topic.id" :disabled="pending || disabled" @click="requestDelete(topic)">删除</button>
                </template>
              </div>
            </div>
          </template>
          <template v-else>
            <div v-for="opponent in ownOpponents" :key="opponent.id" class="modal-manage-row" :class="{ 'is-active': editOpponentId === opponent.id }">
              <div class="manage-info">
                <div class="manage-title-line">
                  <strong :title="opponent.name">{{ opponent.name }}</strong>
                  <span class="status-pill" :class="opponent.public ? 'is-public' : 'is-private'">{{ opponent.public ? '已公开' : '私密' }}</span>
                </div>
                <span class="manage-meta">{{ difficultyLabelMap[opponent.difficulty] }} · {{ opponent.tag }}</span>
              </div>
              <div class="manage-actions">
                <template v-if="confirmDeleteKey === itemDeleteKey(opponent)">
                  <button type="button" class="mini-btn is-danger-solid" :data-modal-confirm-delete-opponent="opponent.id" :disabled="pending || disabled" @click="confirmDelete(opponent)">确认删除</button>
                  <button type="button" class="mini-btn" :disabled="pending" @click="confirmDeleteKey = undefined">取消</button>
                </template>
                <template v-else>
                  <button type="button" class="mini-btn" :disabled="pending || disabled" @click="editOpponent(opponent)">编辑</button>
                  <button type="button" class="mini-btn" :disabled="pending || disabled" @click="toggleVisibility(opponent)">{{ opponent.public ? '撤回' : '公开' }}</button>
                  <button type="button" class="mini-btn is-danger" :data-modal-delete-opponent="opponent.id" :disabled="pending || disabled" @click="requestDelete(opponent)">删除</button>
                </template>
              </div>
            </div>
          </template>
        </div>
      </section>
    </form>
  </Modal>

  <Modal
    :visible="!!visibilityTarget"
    modal-class="neon-catalog-modal"
    width="min(420px, calc(100vw - 24px))"
    align-center
    :footer="false"
    :mask-closable="!pending"
    :esc-to-close="!pending"
    @cancel="visibilityTarget = undefined"
  >
    <template #title>
      <div class="modal-header-block">
        <span class="modal-icon-badge is-jade">
          <ArenaIcon name="globe" :size="16" />
        </span>
        <div class="modal-title-text">
          <span class="modal-heading">确认公开到广场</span>
          <span class="modal-subtitle">公开后随时可以撤回或删除</span>
        </div>
      </div>
    </template>
    <div class="visibility-confirm">
      <p>公开「{{ visibilityTarget && 'title' in visibilityTarget ? visibilityTarget.title : visibilityTarget?.name }}」后，其他账号可以在大厅查看并选用。内容仍可随时撤回公开。</p>
      <div class="editor-actions">
        <button type="button" class="btn-secondary" :disabled="pending" @click="visibilityTarget = undefined">取消</button>
        <button class="submit" type="button" :disabled="pending" @click="confirmVisibility">确认公开</button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
/* 底部自定义管理卡片 */
.catalog-editor {
  border: 1px solid var(--df-card-border);
  border-radius: var(--df-card-radius);
  background: var(--df-card-bg);
  box-shadow: var(--df-card-shadow);
  overflow: hidden;
}
.catalog-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 15px 18px;
  cursor: pointer;
  list-style: none;
  transition: background-color .15s;
}
.catalog-summary::-webkit-details-marker { display: none; }
.catalog-summary:hover { background: var(--df-inset-bg); }
.summary-main { display: flex; align-items: center; gap: 10px; min-width: 0; }
.summary-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: 1px solid var(--df-amber-200);
  color: var(--df-amber-800);
  background: var(--df-gold-light);
  flex: none;
}
.summary-main strong { display: block; color: var(--df-ink); font-size: 14px; font-weight: 700; line-height: 1.35; }
.summary-main small { display: block; color: var(--df-stone-500); font-size: 12px; line-height: 1.45; }
.summary-right { display: inline-flex; align-items: center; gap: 6px; }
.count-pill {
  padding: 3px 9px;
  border: 1px solid var(--df-stone-200);
  border-radius: 999px;
  color: var(--df-stone-600);
  background: var(--df-inset-bg);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.summary-chevron { color: var(--df-stone-400); transition: transform .18s ease; }
.catalog-editor[open] .summary-chevron { transform: rotate(180deg); }
.catalog-body {
  display: grid;
  gap: 12px;
  padding: 14px 18px 18px;
  border-top: 1px solid var(--df-inset-border);
}
.editor-tabs {
  display: inline-flex;
  justify-self: start;
  flex-wrap: wrap;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--df-stone-200);
  border-radius: 999px;
  background: var(--df-inset-bg);
}
.editor-tabs button {
  min-height: 30px;
  padding: 5px 12px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--df-stone-600);
  font: 600 12px/16px var(--df-font-body);
  cursor: pointer;
  transition: color .15s, background-color .15s, border-color .15s, box-shadow .15s;
}
.editor-tabs button:hover:not(:disabled) { color: var(--df-ink); }
.editor-tabs button[aria-pressed="true"] {
  border-color: var(--df-stone-200);
  color: var(--df-ink);
  background: var(--df-surface);
  box-shadow: var(--df-shadow-sm);
}
.management-status {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--df-jade) 25%, transparent);
  border-radius: 10px;
  color: var(--df-jade);
  background: var(--df-jade-light);
  font-size: 12px;
  font-weight: 600;
}
.management-error, .form-error {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid var(--df-red-200);
  border-radius: 10px;
  color: var(--df-pro);
  background: var(--df-pro-light);
  font-size: 12px;
  line-height: 1.6;
}
.catalog-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.catalog-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 12px 14px;
  border: 1px solid var(--df-inset-border);
  border-radius: 12px;
  background: var(--df-inset-bg);
  transition: border-color .15s, background-color .15s;
}
.catalog-row:hover { border-color: var(--df-stone-300); background: var(--df-surface); }
.row-main { display: grid; gap: 4px; flex: 1 1 260px; min-width: 0; }
.row-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.row-title { color: var(--df-ink); font-size: 13.5px; font-weight: 700; overflow-wrap: anywhere; }
.row-pill {
  padding: 1px 7px;
  border: 1px solid var(--df-stone-200);
  border-radius: 999px;
  color: var(--df-stone-600);
  background: var(--df-surface);
  font-size: 11px;
  font-weight: 600;
}
.row-tag { color: var(--df-con); font-size: 11px; font-weight: 600; }
.row-excerpt {
  margin: 0;
  color: var(--df-stone-500);
  font-size: 12px;
  line-height: 1.55;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.row-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; flex: none; }
.delete-hint { color: var(--df-pro); font-size: 11.5px; font-weight: 600; margin-right: 2px; }
.catalog-empty { margin: 0; color: var(--df-stone-400); font-size: 12px; padding: 6px 2px; }

.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
}
.status-pill.is-public { color: var(--df-jade); background: var(--df-jade-light); }
.status-pill.is-private { color: var(--df-stone-500); background: var(--df-stone-100); }

.action-btn, .mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px solid var(--df-stone-200);
  border-radius: 8px;
  color: var(--df-stone-700);
  background: var(--df-surface);
  font: 600 12px/1 var(--df-font-body);
  cursor: pointer;
  transition: color .15s, background-color .15s, border-color .15s;
}
.action-btn { min-height: 30px; padding: 5px 10px; }
.mini-btn { min-height: 26px; padding: 4px 8px; font-size: 11px; }
.action-btn:hover:not(:disabled), .mini-btn:hover:not(:disabled) {
  border-color: var(--df-stone-300);
  color: var(--df-ink);
  background: var(--df-stone-50);
}
.action-btn.is-danger, .mini-btn.is-danger {
  border-color: color-mix(in srgb, var(--df-red-200) 80%, transparent);
  color: var(--df-pro);
  background: var(--df-surface);
}
.action-btn.is-danger:hover:not(:disabled), .mini-btn.is-danger:hover:not(:disabled) {
  border-color: var(--df-pro);
  background: var(--df-pro-light);
}
.action-btn.is-danger-solid, .mini-btn.is-danger-solid {
  border-color: var(--df-pro);
  color: #fff;
  background: var(--df-pro);
}
.action-btn.is-danger-solid:hover:not(:disabled), .mini-btn.is-danger-solid:hover:not(:disabled) {
  background: var(--df-red-700);
}
button:disabled { opacity: 0.5; cursor: not-allowed; }

/* 弹窗头部 */
.modal-header-block { display: flex; align-items: center; gap: 11px; text-align: left; }
.modal-icon-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  flex: none;
}
.modal-icon-badge.is-topic {
  border: 1px solid var(--df-red-200);
  color: var(--df-pro);
  background: var(--df-pro-light);
}
.modal-icon-badge.is-opponent {
  border: 1px solid var(--df-blue-200);
  color: var(--df-con);
  background: var(--df-con-light);
}
.modal-icon-badge.is-jade {
  border: 1px solid color-mix(in srgb, var(--df-jade) 28%, transparent);
  color: var(--df-jade);
  background: var(--df-jade-light);
}
.modal-title-text { display: grid; gap: 2px; min-width: 0; }
.modal-heading { color: var(--df-ink); font: 700 17px/1.3 var(--df-font-serif); }
.modal-subtitle { color: var(--df-stone-500); font: 400 12px/1.4 var(--df-font-body); }

/* 表单主体 */
.catalog-form { display: grid; gap: 14px; }
.editing-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--df-amber-200);
  border-radius: 10px;
  color: var(--df-amber-900);
  background: var(--df-gold-light);
  font-size: 12px;
  font-weight: 600;
}
.banner-link {
  padding: 2px 8px;
  border: 1px solid var(--df-amber-300);
  border-radius: 999px;
  color: var(--df-amber-900);
  background: var(--df-surface);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
fieldset { display: grid; gap: 13px; min-width: 0; padding: 0; margin: 0; border: 0; }
.field-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
@media (min-width: 520px) {
  .field-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.field { display: grid; gap: 6px; min-width: 0; }
.field-header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.field label, .field-label { color: var(--df-stone-700); font-size: 12.5px; font-weight: 650; }
.required-dot { color: var(--df-pro); }
.optional-tag { margin-left: 4px; color: var(--df-stone-400); font-size: 11px; font-weight: 500; }
.char-counter { color: var(--df-stone-400); font: 500 11px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.char-counter.is-over { color: var(--df-pro); font-weight: 700; }

input, textarea {
  width: 100%;
  min-height: 40px;
  padding: 9px 12px;
  border: 1px solid var(--df-stone-200);
  border-radius: 11px;
  background: var(--df-inset-bg);
  color: var(--df-ink);
  font: 400 13.5px/1.55 var(--df-font-body);
  transition: border-color .15s, background-color .15s, box-shadow .15s;
}
textarea { resize: vertical; min-height: 88px; }
input::placeholder, textarea::placeholder { color: var(--df-stone-400); font-size: 12.5px; }
input:hover:not(:disabled), textarea:hover:not(:disabled) { border-color: var(--df-stone-300); }
input:focus, textarea:focus {
  outline: 0;
  border-color: var(--df-pro);
  background: var(--df-surface);
  box-shadow: 0 0 0 3px rgb(201 59 43 / .12);
}

.chip-group { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  min-height: 32px;
  padding: 6px 13px;
  border: 1px solid var(--df-stone-200);
  border-radius: 999px;
  background: var(--df-inset-bg);
  color: var(--df-stone-600);
  font: 600 12px/16px var(--df-font-body);
  cursor: pointer;
  transition: color .15s, background-color .15s, border-color .15s;
}
.chip:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-surface); }
.chip.active {
  border-color: var(--df-pro);
  color: var(--df-pro);
  background: var(--df-pro-light);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--df-pro) 22%, transparent);
}

.difficulty-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.difficulty-card {
  display: grid;
  gap: 2px;
  padding: 9px 10px;
  border: 1px solid var(--df-stone-200);
  border-radius: 11px;
  background: var(--df-inset-bg);
  color: var(--df-stone-700);
  text-align: left;
  cursor: pointer;
  transition: border-color .15s, background-color .15s, box-shadow .15s;
}
.difficulty-card strong { font-size: 12.5px; font-weight: 700; color: var(--df-ink); }
.difficulty-card small { font-size: 11px; color: var(--df-stone-500); font-variant-numeric: tabular-nums; }
.difficulty-card:hover:not(:disabled) { border-color: var(--df-stone-300); background: var(--df-surface); }
.difficulty-card.active {
  border-color: var(--df-pro);
  background: var(--df-pro-light);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-pro) 14%, transparent);
}
.difficulty-card.active strong { color: var(--df-pro); }

/* 可见性卡片与开关 */
.visibility-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--df-inset-border);
  border-radius: 12px;
  background: var(--df-inset-bg);
  cursor: pointer;
  transition: border-color .15s, background-color .15s;
}
.visibility-card:hover { border-color: var(--df-stone-300); }
.visibility-card.is-public {
  border-color: color-mix(in srgb, var(--df-jade) 32%, transparent);
  background: color-mix(in srgb, var(--df-jade-light) 55%, var(--df-inset-bg));
}
.visibility-copy { display: grid; gap: 3px; min-width: 0; }
.visibility-title { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; color: var(--df-ink); font-size: 12.5px; }
.visibility-title .arena-icon { color: var(--df-stone-500); }
.visibility-card.is-public .visibility-title .arena-icon { color: var(--df-jade); }
.visibility-copy small { color: var(--df-stone-500); font-size: 11.5px; line-height: 1.5; }
.switch-control { position: relative; flex: none; display: inline-flex; align-items: center; }
.switch-control input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  min-height: 0;
  margin: 0;
  padding: 0;
  opacity: 0;
  cursor: pointer;
}
.switch-track {
  position: relative;
  display: inline-block;
  width: 38px;
  height: 22px;
  border-radius: 999px;
  background: var(--df-stone-300);
  transition: background-color .18s ease;
}
.switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(28, 25, 23, .28);
  transition: transform .18s ease;
}
.switch-control input:checked + .switch-track { background: var(--df-jade); }
.switch-control input:checked + .switch-track .switch-thumb { transform: translateX(16px); }
.switch-control input:focus-visible + .switch-track { outline: 2px solid var(--df-pro); outline-offset: 2px; }

/* 底部操作栏 */
.editor-actions { display: flex; justify-content: flex-end; gap: 8px; padding-top: 2px; }
.btn-secondary, .submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 38px;
  padding: 8px 16px;
  border-radius: 10px;
  font: 600 13px/1 var(--df-font-body);
  cursor: pointer;
  transition: color .15s, background-color .15s, border-color .15s, box-shadow .15s;
}
.btn-secondary {
  border: 1px solid var(--df-stone-200);
  color: var(--df-stone-700);
  background: var(--df-surface);
}
.btn-secondary:hover:not(:disabled) { border-color: var(--df-stone-300); color: var(--df-ink); background: var(--df-inset-bg); }
.submit {
  border: 1px solid var(--df-pro);
  color: #fff;
  background: var(--df-pro);
  box-shadow: 0 1px 2px rgba(201, 59, 43, .22);
}
.submit:hover:not(:disabled) { background: var(--df-red-700); border-color: var(--df-red-700); }

/* 弹窗内嵌快捷管理列表 */
.modal-manage {
  display: grid;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--df-inset-border);
}
.modal-manage-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.modal-manage-head h4 { margin: 0; color: var(--df-ink); font-size: 12.5px; font-weight: 700; }
.modal-manage-head span { color: var(--df-stone-400); font-size: 11px; font-variant-numeric: tabular-nums; }
.modal-manage-list {
  display: grid;
  gap: 6px;
  max-height: 190px;
  overflow-y: auto;
  padding-right: 2px;
}
.modal-manage-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--df-inset-border);
  border-radius: 10px;
  background: var(--df-inset-bg);
}
.modal-manage-row.is-active {
  border-color: var(--df-amber-300);
  background: var(--df-gold-light);
}
.manage-info { display: grid; gap: 2px; min-width: 0; flex: 1; }
.manage-title-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
.manage-title-line strong {
  color: var(--df-ink);
  font-size: 12.5px;
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.manage-meta {
  color: var(--df-stone-500);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.manage-actions { display: inline-flex; align-items: center; gap: 4px; flex: none; }

.visibility-confirm { display: grid; gap: 14px; color: var(--df-stone-600); font-size: 13px; line-height: 1.7; }
.visibility-confirm p { margin: 0; }

/* 暗夜模式适配 */
:global(:root[data-theme='dark']) .editor-tabs button[aria-pressed="true"] {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
}
:global(:root[data-theme='dark']) .switch-track { background: #4a443e; }
:global(:root[data-theme='dark']) .switch-thumb { background: #f3efe8; }
:global(:root[data-theme='dark']) .submit,
:global(:root[data-theme='dark']) .action-btn.is-danger-solid,
:global(:root[data-theme='dark']) .mini-btn.is-danger-solid {
  border-color: var(--app-pro);
  color: #fff;
  background: var(--app-pro);
}
:global(:root[data-theme='dark']) .submit:hover:not(:disabled),
:global(:root[data-theme='dark']) .action-btn.is-danger-solid:hover:not(:disabled),
:global(:root[data-theme='dark']) .mini-btn.is-danger-solid:hover:not(:disabled) {
  border-color: #b43e2f;
  background: #b43e2f;
}
</style>

<style>
.neon-catalog-modal .arco-modal {
  border-radius: var(--df-radius-2xl);
  border: 1px solid var(--df-card-border);
  background: var(--df-surface);
  box-shadow: var(--df-shadow-xl);
  overflow: hidden;
}
.neon-catalog-modal .arco-modal-header {
  height: auto;
  padding: 18px 22px 14px;
  border-bottom: 1px solid var(--df-inset-border);
  align-items: flex-start;
}
.neon-catalog-modal .arco-modal-title {
  text-align: left;
  justify-content: flex-start;
}
.neon-catalog-modal .arco-modal-close-btn {
  margin-top: 2px;
}
.neon-catalog-modal .arco-modal-body {
  padding: 18px 22px 22px;
  max-height: min(76vh, 680px);
  overflow-y: auto;
}
</style>
