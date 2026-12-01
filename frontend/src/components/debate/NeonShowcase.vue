<script setup lang="ts">
import ReportView from '../../views/ReportView.vue'
import { showcaseData } from '../../preview/showcase/showcaseDebate'
import { formatShowcaseData } from '../../debate/neonShowcase'

const props = defineProps<{ canSwitch?: boolean }>()
const emit = defineEmits<{ 'switch-source': [] }>()
const { detail, summary, annotations, verdict } = formatShowcaseData(showcaseData, showcaseData.detail.debate.user_stance)

function switchSource() {
  if (props.canSwitch !== false) emit('switch-source')
}
</script>

<template>
  <section class="showcase" aria-label="完整复盘示例">
    <ReportView
      :detail="detail"
      :summary="summary"
      :annotations="annotations"
      :verdict="verdict"
      :preview-verdict="verdict"
      source="showcase"
      preview
      :can-switch="canSwitch !== false"
      @switch-source="switchSource"
    />
  </section>
</template>

<style scoped>
.showcase { display: block; min-width: 0; }
</style>
