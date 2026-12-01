<script setup lang="ts">
import { computed } from 'vue'
import { parseInlineMarkdown, parseMarkdownBlocks } from '../utils/markdown'

const props = withDefaults(defineProps<{
  content?: string
  inline?: boolean
}>(), {
  content: '',
  inline: false,
})

const tokens = computed(() => parseInlineMarkdown(props.content))
const blocks = computed(() => parseMarkdownBlocks(props.content))
</script>

<template>
  <span v-if="inline" class="safe-markdown is-inline" data-markdown="inline">
    <template v-for="(token, index) in tokens" :key="index">
      <code v-if="token.code">{{ token.text }}</code>
      <strong v-else-if="token.bold"><em v-if="token.italic">{{ token.text }}</em><template v-else>{{ token.text }}</template></strong>
      <em v-else-if="token.italic">{{ token.text }}</em>
      <template v-else>{{ token.text }}</template>
    </template>
  </span>
  <div v-else class="safe-markdown" data-markdown="block">
    <template v-for="(block, blockIndex) in blocks" :key="blockIndex">
      <p v-if="block.type === 'paragraph'">
        <template v-for="(line, lineIndex) in block.lines" :key="lineIndex">
          <template v-for="(token, tokenIndex) in parseInlineMarkdown(line)" :key="tokenIndex">
            <code v-if="token.code">{{ token.text }}</code>
            <strong v-else-if="token.bold"><em v-if="token.italic">{{ token.text }}</em><template v-else>{{ token.text }}</template></strong>
            <em v-else-if="token.italic">{{ token.text }}</em>
            <template v-else>{{ token.text }}</template>
          </template>
          <br v-if="lineIndex < block.lines.length - 1" />
        </template>
      </p>
      <ul v-else-if="block.type === 'unordered-list'">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
          <template v-for="(token, tokenIndex) in parseInlineMarkdown(item)" :key="tokenIndex">
            <code v-if="token.code">{{ token.text }}</code>
            <strong v-else-if="token.bold"><em v-if="token.italic">{{ token.text }}</em><template v-else>{{ token.text }}</template></strong>
            <em v-else-if="token.italic">{{ token.text }}</em>
            <template v-else>{{ token.text }}</template>
          </template>
        </li>
      </ul>
      <ol v-else :start="block.start">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
          <template v-for="(token, tokenIndex) in parseInlineMarkdown(item)" :key="tokenIndex">
            <code v-if="token.code">{{ token.text }}</code>
            <strong v-else-if="token.bold"><em v-if="token.italic">{{ token.text }}</em><template v-else>{{ token.text }}</template></strong>
            <em v-else-if="token.italic">{{ token.text }}</em>
            <template v-else>{{ token.text }}</template>
          </template>
        </li>
      </ol>
    </template>
  </div>
</template>

<style scoped>
.safe-markdown { min-width: 0; overflow-wrap: anywhere; }
.safe-markdown.is-inline { display: inline; white-space: pre-wrap; }
.safe-markdown p { margin: 0 0 .65em; white-space: pre-wrap; }
.safe-markdown > :last-child { margin-bottom: 0; }
.safe-markdown ul, .safe-markdown ol { margin: .35em 0 .65em; padding-inline-start: 1.4em; }
.safe-markdown li { margin: .2em 0; }
.safe-markdown code {
  padding: 1px 5px;
  border: 1px solid var(--df-inset-border);
  border-radius: 4px;
  color: var(--df-ink);
  background: var(--df-inset-bg);
  font-family: var(--df-font-mono);
  font-size: .92em;
}
.safe-markdown strong { font-weight: 700; }
</style>
