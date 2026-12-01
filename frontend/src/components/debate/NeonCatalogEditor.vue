<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Modal } from '@arco-design/web-vue'
import { createNeonCatalogApi, neonCategoryLabels } from '../../api/neonCatalog'
import type { ApiClient } from '../../api/client'
import type { DebateDifficulty, NeonOpponent, NeonOpponentDraft, NeonTopic, NeonTopicCategory, NeonTopicDraft } from '../../types/api'
import { CUSTOM_TOPIC_BACKGROUND_MAX_CHARS, CUSTOM_TOPIC_TITLE_MAX_CHARS } from '../../shared/limits'

const props = defineProps<{ client: ApiClient; topics: NeonTopic[]; opponents: NeonOpponent[]; disabled: boolean; showManagement: boolean }>()
const emit = defineEmits<{
  changed: []
  'topic-created': [topic: NeonTopic, difficulty: DebateDifficulty]
  'opponent-created': [opponent: NeonOpponent]
}>()
const editorKind = defineModel<'topics' | 'opponents'>('editorKind')
const published = ref(false)
const topicDifficulty = ref<DebateDifficulty>('beginner')
const savedItem = ref<NeonTopic | NeonOpponent>()
watch(editorKind, kind => {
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
const difficultyOptions: { value: DebateDifficulty; label: string }[] = [
  { value: 'beginner', label: '入门' },
  { value: 'varsity', label: '校队' },
  { value: 'national', label: '国赛级' },
]
const canSaveTopic = computed(() => !!topicDraft.value.title.trim() && [...topicDraft.value.title].length <= CUSTOM_TOPIC_TITLE_MAX_CHARS
  && [...topicDraft.value.background].length <= CUSTOM_TOPIC_BACKGROUND_MAX_CHARS)
function validField(value: string, max: number) { return !!value.trim() && [...value].length <= max }
const canSaveOpponent = computed(() => validField(opponentDraft.value.name, 40)
  && validField(opponentDraft.value.tag, 30) && validField(opponentDraft.value.persona, 1000))

function emptyTopic(): NeonTopicDraft { return { title: '', background: '', category: 'technology' } }
function emptyOpponent(): NeonOpponentDraft { return { name: '', tag: '', difficulty: 'beginner', persona: '' } }
function editTopic(item?: NeonTopic) {
  editTopicId.value = item?.id
  published.value = item?.public ?? false
  if (item) editorKind.value = 'topics'
  topicDraft.value = item ? { title: item.title, background: item.background, category: item.category } : emptyTopic()
}
function editOpponent(item?: NeonOpponent) {
  editOpponentId.value = item?.id
  published.value = item?.public ?? false
  if (item) editorKind.value = 'opponents'
  opponentDraft.value = item ? { name: item.name, tag: item.tag, difficulty: item.difficulty, persona: item.persona } : emptyOpponent()
}

async function mutate(action: () => Promise<unknown>, success: string) {
  if (pending.value || props.disabled) return
  pending.value = true
  message.value = ''
  error.value = ''
  try {
    await action()
    message.value = success
    emit('changed')
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : '保存失败，请重试。'
  } finally {
    pending.value = false
  }
}

async function save() {
  const kind = editorKind.value
  if (!kind || pending.value || props.disabled || !(kind === 'topics' ? canSaveTopic.value : canSaveOpponent.value)) return
  pending.value = true
  error.value = ''
  const catalog = createNeonCatalogApi(props.client)
  const editing = kind === 'topics' ? !!editTopicId.value : !!editOpponentId.value
  try {
    const item = savedItem.value ?? (kind === 'topics'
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
  return mutate(() => isTopic ? catalog.topicVisibility(item.id, !item.public) : catalog.opponentVisibility(item.id, !item.public),
    item.public ? '已撤回公开。' : '已公开。')
}

function toggleVisibility(item: NeonTopic | NeonOpponent) {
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
</script>

<template>
  <details v-if="showManagement && (ownTopics.length || ownOpponents.length)" class="catalog-editor">
    <summary>管理自定义辩题与 AI 辩手</summary>
    <div class="editor-tabs">
      <button type="button" :aria-pressed="kind === 'topics'" @click="kind = 'topics'">我的辩题</button>
      <button type="button" :aria-pressed="kind === 'opponents'" @click="kind = 'opponents'">我的 AI 辩手</button>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="error" class="management-error" role="alert">{{ error }}</p>
    <template v-if="kind === 'topics'">
      <ul v-if="ownTopics.length" class="catalog-list">
        <li v-for="topic in ownTopics" :key="topic.id">{{ topic.title }} · {{ topic.public ? '公开' : '私密' }}
          <button type="button" :disabled="pending || disabled" @click="editTopic(topic)">编辑</button>
          <button type="button" :disabled="pending || disabled" @click="toggleVisibility(topic)">{{ topic.public ? '撤回' : '公开' }}</button>
        </li>
      </ul>
    </template>
    <template v-else>
      <ul v-if="ownOpponents.length" class="catalog-list">
        <li v-for="opponent in ownOpponents" :key="opponent.id">{{ opponent.name }} · {{ opponent.public ? '公开' : '私密' }}
          <button type="button" :disabled="pending || disabled" @click="editOpponent(opponent)">编辑</button>
          <button type="button" :disabled="pending || disabled" @click="toggleVisibility(opponent)">{{ opponent.public ? '撤回' : '公开' }}</button>
        </li>
      </ul>
    </template>
  </details>
  <Modal :visible="!!editorKind" modal-class="neon-catalog-modal"
    :title="editorKind === 'topics' ? (editTopicId ? '编辑辩题' : '自定义新辩题') : (editOpponentId ? '编辑 AI 辩手' : '自定义 AI 辩手')"
    width="min(560px, calc(100vw - 24px))" :footer="false" :closable="!pending" :mask-closable="!pending" :esc-to-close="!pending" @cancel="closeEditor">
    <form v-if="editorKind" @submit.prevent="save">
      <fieldset :disabled="pending || disabled || !!savedItem">
        <template v-if="editorKind === 'topics'">
          <div class="field">
            <label for="topic-title">辩题</label>
            <input id="topic-title" v-model="topicDraft.title" required />
          </div>
          <div class="field">
            <span id="topic-category-label" class="field-label">分类</span>
            <div class="chip-group" role="radiogroup" aria-labelledby="topic-category-label">
              <button v-for="[value, label] in topicCategories" :key="value" type="button" class="chip"
                :class="{ active: topicDraft.category === value }" role="radio"
                :aria-checked="topicDraft.category === value" @click="topicDraft.category = value">{{ label }}</button>
            </div>
          </div>
          <div class="field">
            <label for="topic-background">辩题背景</label>
            <textarea id="topic-background" v-model="topicDraft.background" rows="3"></textarea>
          </div>
          <div v-if="!editTopicId" class="field">
            <span id="topic-difficulty-label" class="field-label">交锋难度</span>
            <div class="chip-group" role="radiogroup" aria-labelledby="topic-difficulty-label">
              <button v-for="option in difficultyOptions" :key="option.value" type="button" class="chip"
                :class="{ active: topicDifficulty === option.value }" role="radio"
                :aria-checked="topicDifficulty === option.value" @click="topicDifficulty = option.value">{{ option.label }}</button>
            </div>
          </div>
        </template>
        <template v-else>
          <div class="field">
            <label for="opponent-name">辩手名称</label>
            <input id="opponent-name" v-model="opponentDraft.name" required />
          </div>
          <div class="field">
            <label for="opponent-tag">风格标签</label>
            <input id="opponent-tag" v-model="opponentDraft.tag" required />
          </div>
          <div class="field">
            <span id="opponent-difficulty-label" class="field-label">难度</span>
            <div class="chip-group" role="radiogroup" aria-labelledby="opponent-difficulty-label">
              <button v-for="option in difficultyOptions" :key="option.value" type="button" class="chip"
                :class="{ active: opponentDraft.difficulty === option.value }" role="radio"
                :aria-checked="opponentDraft.difficulty === option.value" @click="opponentDraft.difficulty = option.value">{{ option.label }}</button>
            </div>
          </div>
          <div class="field">
            <label for="opponent-persona">辩手人设</label>
            <textarea id="opponent-persona" v-model="opponentDraft.persona" rows="3" required></textarea>
          </div>
        </template>
      </fieldset>
      <label class="visibility"><input v-model="published" type="checkbox" :disabled="pending || disabled" /> 公开给其他用户选用</label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="editor-actions">
        <button type="button" :disabled="pending" @click="closeEditor">取消</button>
        <button class="submit" type="submit" :disabled="pending || disabled || !(editorKind === 'topics' ? canSaveTopic : canSaveOpponent)">
          {{ pending ? '保存中…' : editTopicId || editOpponentId ? '保存' : editorKind === 'topics' ? '创建并开始辩论' : '创建并选用' }}
        </button>
      </div>
    </form>
  </Modal>
  <Modal :visible="!!visibilityTarget" modal-class="neon-catalog-modal" title="确认公开" :footer="false"
    width="min(400px, calc(100vw - 24px))" :mask-closable="!pending" :esc-to-close="!pending" @cancel="visibilityTarget = undefined">
    <div class="visibility-confirm">
      <p>公开「{{ visibilityTarget && 'title' in visibilityTarget ? visibilityTarget.title : visibilityTarget?.name }}」后，其他账号可以查看和选用。内容仍可随时撤回。</p>
      <div class="editor-actions">
        <button type="button" :disabled="pending" @click="visibilityTarget = undefined">取消</button>
        <button class="submit" type="button" :disabled="pending" @click="confirmVisibility">确认公开</button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.catalog-editor { margin: 1rem 0; padding: 14px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
summary { cursor: pointer; color: var(--df-ink); font: 600 13px/1.5 var(--df-font-body); }
.editor-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0; padding: 3px; border-radius: 999px; background: var(--df-stone-100); }
button { min-height: 32px; padding: 6px 10px; border: 1px solid transparent; border-radius: 9px; background: transparent; color: var(--df-stone-700); font: 600 12px/16px var(--df-font-body); cursor: pointer; transition: color .15s, background-color .15s, border-color .15s; }
button:hover:not(:disabled) { color: var(--df-ink); background: var(--df-stone-50); }
button[aria-pressed="true"] { border-color: var(--df-stone-200); color: var(--df-ink); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
button:disabled { opacity: 0.55; cursor: default; }
.catalog-list { display: grid; gap: 8px; padding-inline-start: 22px; overflow-wrap: anywhere; font-size: 12px; line-height: 1.7; }
.catalog-list small { display: block; }
fieldset { display: grid; gap: 10px; min-width: 0; padding: 0; margin: 0; border: 0; }
.visibility { display: flex; align-items: center; gap: 7px; margin-top: 14px; color: var(--df-stone-600); font-size: 12px; }
.visibility input { width: 15px; height: 15px; accent-color: var(--df-pro); }
.editor-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.editor-actions button { min-height: 38px; padding: 8px 14px; border: 1px solid var(--df-stone-200); border-radius: 10px; background: var(--df-surface); }
.editor-actions .submit { border-color: var(--df-pro); color: white; background: var(--df-pro); }
.editor-actions .submit:hover:not(:disabled) { background: var(--df-red-700); }
.field { display: grid; gap: 6px; min-width: 0; }
.field label, .field-label { color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.chip-group { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { min-height: 32px; padding: 6px 12px; border: 1px solid var(--df-stone-200); border-radius: 999px; background: var(--df-card-bg); color: var(--df-stone-600); font: 600 12px/16px var(--df-font-body); }
.chip:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); }
.chip.active { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
input, textarea { width: 100%; min-height: 42px; padding: 9px 12px; border: 1px solid var(--df-stone-300); border-radius: 10px; background: var(--df-card-bg); color: var(--df-ink); font: 400 14px/1.5 var(--df-font-body); transition: border-color .15s, box-shadow .15s; }
input:hover:not(:disabled), textarea:hover:not(:disabled) { border-color: var(--df-stone-400); }
input:focus, textarea:focus { outline: 0; border-color: var(--df-pro); box-shadow: 0 0 0 3px rgb(201 59 43 / .12); }
.visibility-confirm { display: grid; gap: 6px; color: var(--df-stone-600); font-size: 13px; line-height: 1.7; }
.visibility-confirm p { margin: 0; }
.management-error { margin: 0; padding: 9px 12px; border-radius: 9px; color: var(--df-pro); background: var(--df-pro-light); font-size: 12px; line-height: 1.6; }
:global(.neon-catalog-modal .arco-modal) { border-radius: var(--df-card-radius); border: 1px solid var(--df-card-border); box-shadow: var(--df-card-shadow); }
:global(.neon-catalog-modal .arco-modal-header) { padding: 18px 20px 8px; }
:global(.neon-catalog-modal .arco-modal-content) { padding: 12px 20px 20px; }
</style>
