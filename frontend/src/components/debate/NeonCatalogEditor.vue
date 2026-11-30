<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Modal } from '@arco-design/web-vue'
import { createNeonCatalogApi, neonCategoryLabels } from '../../api/neonCatalog'
import type { ApiClient } from '../../api/client'
import type { DebateDifficulty, NeonOpponent, NeonOpponentDraft, NeonTopic, NeonTopicDraft } from '../../types/api'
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
const editTopicId = ref<string>()
const editOpponentId = ref<string>()
const topicDraft = ref<NeonTopicDraft>(emptyTopic())
const opponentDraft = ref<NeonOpponentDraft>(emptyOpponent())
const ownTopics = computed(() => props.topics.filter(item => item.owned))
const ownOpponents = computed(() => props.opponents.filter(item => item.owned))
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

function toggleVisibility(item: NeonTopic | NeonOpponent) {
  const isTopic = 'title' in item
  const name = isTopic ? item.title : item.name
  if (!item.public && !window.confirm(`公开「${name}」后，其他账号可以查看和选用。确认公开？`)) return
  const catalog = createNeonCatalogApi(props.client)
  void mutate(() => isTopic ? catalog.topicVisibility(item.id, !item.public) : catalog.opponentVisibility(item.id, !item.public),
    item.public ? '已撤回公开。' : '已公开。')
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
  <Modal :visible="!!editorKind" :title="editorKind === 'topics' ? (editTopicId ? '编辑辩题' : '自定义新辩题') : (editOpponentId ? '编辑 AI 辩手' : '自定义 AI 辩手')"
    width="min(560px, calc(100vw - 24px))" :footer="false" :closable="!pending" :mask-closable="!pending" :esc-to-close="!pending" @cancel="closeEditor">
    <form v-if="editorKind" @submit.prevent="save">
      <fieldset :disabled="pending || disabled || !!savedItem">
        <template v-if="editorKind === 'topics'">
          <label>辩题 <input v-model="topicDraft.title" required /></label>
          <label>分类 <select v-model="topicDraft.category"><option v-for="(label, category) in neonCategoryLabels" :key="category" :value="category">{{ label }}</option></select></label>
          <label>辩题背景 <textarea v-model="topicDraft.background" rows="3"></textarea></label>
          <label v-if="!editTopicId">交锋难度
            <select v-model="topicDifficulty"><option value="beginner">入门</option><option value="varsity">校队</option><option value="national">国赛级</option></select>
          </label>
        </template>
        <template v-else>
          <label>辩手名称 <input v-model="opponentDraft.name" required /></label>
          <label>风格标签 <input v-model="opponentDraft.tag" required /></label>
          <label>难度 <select v-model="opponentDraft.difficulty"><option value="beginner">入门</option><option value="varsity">校队</option><option value="national">国赛级</option></select></label>
          <label>辩手人设 <textarea v-model="opponentDraft.persona" rows="3" required></textarea></label>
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
</template>

<style scoped>
.catalog-editor { margin: 1rem 0; border: 1px solid var(--app-border); border-radius: var(--app-radius-control); padding: 12px; }
summary { cursor: pointer; font-weight: 600; }
.editor-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
button { padding: 6px 10px; border: 1px solid var(--app-border); border-radius: var(--app-radius-control); background: var(--app-surface); color: var(--app-text); cursor: pointer; }
button[aria-pressed="true"] { border-color: var(--app-selected-border); background: var(--app-selected-bg); }
button:disabled { opacity: 0.55; cursor: default; }
.catalog-list { display: grid; gap: 6px; padding-inline-start: 22px; overflow-wrap: anywhere; }
.catalog-list small { display: block; }
fieldset { display: grid; gap: 8px; border: 0; min-width: 0; padding: 0; }
.visibility { display: flex; align-items: center; margin-top: 14px; }
.editor-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.submit { background: var(--app-text); color: white; }
label { display: grid; gap: 4px; }
input, select, textarea { border: 1px solid var(--app-input-border); border-radius: var(--app-radius-control); background: var(--app-surface); color: var(--app-text); padding: 6px; }
</style>
