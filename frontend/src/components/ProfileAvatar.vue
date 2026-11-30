<script setup lang="ts">
import { computed } from 'vue'
import type { ProfileIdentity } from '../api/profile'

const props = defineProps<{ profile: ProfileIdentity; size?: 'small' | 'rank' | 'large'; seed?: string }>()

// 六种东方雅色：朱砂 / 黛蓝 / 松石 / 琥珀 / 紫檀 / 玄墨。
// 按稳定标识取模，避免同一榜单里出现一整列相同的暗红方块。
const TONES = [
  { from: '#C94232', to: '#8E2A20', ring: '#E8B4A8' },
  { from: '#3E5F8A', to: '#1F3457', ring: '#AFC4E0' },
  { from: '#2F847B', to: '#17524C', ring: '#A6D6CE' },
  { from: '#C08A3E', to: '#875A20', ring: '#E8CD9C' },
  { from: '#7C4B60', to: '#4C2B3A', ring: '#D9B6C6' },
  { from: '#45464B', to: '#1D1E22', ring: '#C2C3C8' },
]

const tone = computed(() => {
  const key = props.seed || props.profile.nickname || props.profile.avatar_seal || '0'
  let hash = 0
  for (const char of key) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1000003
  }
  return TONES[hash % TONES.length]!
})

const style = computed(() => ({
  '--portrait-from': tone.value.from,
  '--portrait-to': tone.value.to,
  '--portrait-ring': tone.value.ring,
}))
</script>

<template>
  <span class="portrait" :class="size" :style="style">
    <img v-if="profile.avatar_kind === 'image'" :src="profile.avatar_image" alt="" loading="lazy" />
    <span v-else aria-hidden="true">{{ profile.avatar_seal }}</span>
  </span>
</template>

<style scoped>
.portrait {
  width: 50px;
  height: 50px;
  display: inline-grid;
  place-items: center;
  flex: none;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 10px;
  background: linear-gradient(145deg, var(--portrait-from, #C94232) 0%, var(--portrait-to, #8E2A20) 100%);
  color: #fff;
  font: 700 24px var(--app-serif);
  vertical-align: middle;
  text-shadow: 0 1px 2px rgb(0 0 0 / .28);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / .22), 0 1px 2px rgb(58 42 30 / .18);
}
.portrait.small { width: 30px; height: 30px; border-radius: 7px; font-size: 16px; }
.portrait.rank { width: 36px; height: 36px; border-radius: 9px; font-size: 19px; }
.portrait.large { width: 64px; height: 64px; font-size: 32px; }
.portrait img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
</style>
