<script setup lang="ts">
import { USERNAME_MIN_CHARS, USERNAME_MAX_CHARS, PASSWORD_MIN_CHARS, PASSWORD_MAX_CHARS } from '../../shared/limits'
import { computed, onUnmounted, ref, useId } from 'vue'
import { Alert, Button, Input } from '@arco-design/web-vue'
import { ApiError } from '../../api/client'
import { authState, type AuthState } from '../../auth/state'
import { normalizeCredentials, validateCredentials } from '../../auth/credentials'
import type { User } from '../../types/api'
import ArenaIcon from '../debate/ArenaIcon.vue'

const props = defineProps<{ mode: 'login' | 'register', auth?: AuthState }>()
const emit = defineEmits<{
  authenticated: [user: User]
  registered: [user: User]
  'switch-mode': []
}>()
const auth = props.auth ?? authState
const id = useId()
const username = ref('')
const password = ref('')
const submitting = ref(false)
const errorMessage = ref('')
const successMessage = ref('')
const busy = computed(() => submitting.value || auth.state.pending)
const isLogin = computed(() => props.mode === 'login')
let active = true

onUnmounted(() => {
  active = false
  password.value = ''
})

async function submit() {
  // 同步置位，防止 DOM 尚未更新 disabled 时连续 Enter/点击发出两个请求。
  if (busy.value) return
  errorMessage.value = ''
  successMessage.value = ''
  const input = { username: username.value, password: password.value }
  const error = validateCredentials(input)
  if (error) { errorMessage.value = error; return }
  submitting.value = true
  try {
    const credentials = normalizeCredentials(input)
    if (isLogin.value) {
      const user = await auth.login(credentials)
      if (active) { successMessage.value = '登录成功。'; emit('authenticated', user) }
    } else {
      const user = await auth.register(credentials)
      if (active) { successMessage.value = '注册成功，请登录。'; emit('registered', user) }
    }
  } catch (error) {
    if (active) errorMessage.value = error instanceof ApiError ? error.message : '操作失败，请稍后手动重试。'
  } finally {
    // 请求结束无论成功失败都清空组件密码；只向父组件发送公开 User。
    password.value = ''
    submitting.value = false
  }
}
</script>

<template>
  <div class="auth-shell">
    <section class="auth-card" :aria-labelledby="`${id}-heading`">
      <header class="auth-brand">
        <span class="brand-seal" aria-hidden="true">弈</span>
        <div>
          <div class="brand-line"><strong>思弈阁</strong><span>DebateForge</span></div>
          <p>在每一次交锋里，把观点说得更清楚。</p>
        </div>
      </header>

      <div class="auth-heading">
        <span>{{ isLogin ? '欢迎回来' : '从第一场开始' }}</span>
        <h2 :id="`${id}-heading`">{{ isLogin ? '登录后继续训练' : '创建你的思弈阁账号' }}</h2>
        <p class="auth-intro">{{ isLogin ? '你的历史对局、复盘和公开记录都在这里。' : '只需要一个用户名和密码，不收集联系方式。' }}</p>
      </div>

      <form novalidate :aria-busy="busy" @submit.prevent="submit">
        <div class="auth-field">
          <label :for="`${id}-username`">用户名</label>
          <Input v-model="username" :disabled="busy" size="large" :input-attrs="{
            id: `${id}-username`, name: 'username', autocomplete: 'username',
            'aria-describedby': `${id}-username-help`, 'aria-invalid': Boolean(errorMessage),
          }" />
          <p :id="`${id}-username-help`" class="auth-help">{{ USERNAME_MIN_CHARS }}–{{ USERNAME_MAX_CHARS }} 个字符，可用英文字母、数字或下划线；登录时不区分大小写。</p>
        </div>
        <div class="auth-field">
          <label :for="`${id}-password`">密码</label>
          <Input v-model="password" type="password" :disabled="busy" size="large" :input-attrs="{
            id: `${id}-password`, name: 'password', autocomplete: isLogin ? 'current-password' : 'new-password',
            'aria-describedby': `${id}-password-help`, 'aria-invalid': Boolean(errorMessage),
          }" />
          <p :id="`${id}-password-help`" class="auth-help">{{ PASSWORD_MIN_CHARS }}–{{ PASSWORD_MAX_CHARS }} 个字符，支持中文和表情；首尾空格也会保留。</p>
        </div>
        <Alert v-if="errorMessage" class="auth-feedback" type="error" :title="errorMessage" role="alert" />
        <Alert v-if="successMessage" class="auth-feedback" type="success" :title="successMessage" role="status" />
        <Button class="auth-submit" type="primary" html-type="submit" size="large" long :loading="busy" :disabled="busy">
          {{ busy ? '正在处理…' : isLogin ? '登录思弈阁' : '创建账号' }}
        </Button>
        <Button class="auth-switch" type="text" html-type="button" :disabled="busy" @click="emit('switch-mode')">
          {{ isLogin ? '还没有账号？去注册' : '已有账号？去登录' }}
        </Button>
      </form>

      <div class="auth-divider"><span>或者先看看</span></div>
      <a class="auth-example" href="#review">
        <span class="example-icon"><ArenaIcon name="sparkles" :size="17" /></span>
        <span><strong>免登录先看完整复盘示例</strong><small>四轮辩词、五维雷达、裁判分票和逐句改写一次看全。</small></span>
        <span class="example-arrow" aria-hidden="true">→</span>
      </a>
    </section>
    <p class="auth-privacy"><ArenaIcon name="shield-alert" :size="13" />登录信息只用于保存你的训练记录；请勿在辩词中输入个人敏感信息。</p>
  </div>
</template>

<style scoped>
.auth-shell { display: grid; gap: 14px; width: 100%; max-width: 440px; margin-inline: auto; }
.auth-card { position: relative; width: 100%; padding: 30px 30px 26px; overflow: hidden; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); color: var(--df-ink); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.auth-card::before { content: ""; position: absolute; inset: 0 0 auto; height: 5px; background: linear-gradient(90deg, var(--df-pro), var(--df-amber-500), var(--df-jade)); }
.auth-brand { display: flex; align-items: center; gap: 12px; padding-bottom: 20px; border-bottom: 1px solid var(--df-stone-100); }
.brand-seal { display: grid; place-items: center; flex: none; width: 38px; height: 38px; border-radius: 10px; color: var(--df-surface); background: var(--df-pro); box-shadow: var(--df-shadow-sm); font: 700 19px var(--df-font-serif); }
.brand-line { display: flex; align-items: center; gap: 7px; }
.brand-line strong { color: var(--df-ink); font: 700 16px var(--df-font-serif); letter-spacing: .03em; }
.brand-line span { padding: 1px 6px; border: 1px solid var(--df-stone-200); border-radius: 4px; color: var(--df-stone-600); background: var(--df-stone-50); font-size: 11px; font-weight: 600; }
.auth-brand p { margin: 4px 0 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.55; }
.auth-heading { margin: 22px 0 22px; }
.auth-heading > span { color: var(--df-pro); font-size: 11px; font-weight: 700; letter-spacing: .08em; }
.auth-heading h2 { margin: 4px 0 5px; color: var(--df-ink); font: 700 24px/1.35 var(--df-font-serif); }
.auth-intro { margin: 0; color: var(--df-stone-500); font-size: 13px; line-height: 1.65; }
.auth-field { margin-bottom: 18px; }
.auth-field label { display: block; margin-bottom: 8px; color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.auth-field :deep(.arco-input-wrapper) { min-height: 44px; border: 1px solid var(--df-stone-300); border-radius: 11px; background: var(--df-surface); transition: border-color .18s ease, box-shadow .18s ease; }
.auth-field :deep(.arco-input-wrapper:hover) { border-color: var(--df-stone-400); }
.auth-field :deep(.arco-input-focus) { border-color: var(--df-pro); box-shadow: 0 0 0 3px rgb(201 59 43 / .14); }
.auth-card :deep(.arco-btn-primary) { min-height: 44px; border-radius: 11px; background: var(--df-pro); font-weight: 600; }
.auth-card :deep(.arco-btn-primary:hover:not([disabled])) { background: var(--df-red-700); }
.auth-help { margin: 7px 0 0; color: var(--df-stone-600); font-size: 11px; line-height: 1.6; }
.auth-feedback { margin-bottom: 14px; border-radius: 9px; }
.auth-submit { box-shadow: var(--df-shadow-sm); }
.auth-switch { display: block; margin: 10px auto 0; color: var(--df-stone-600); font-size: 12px; }
.auth-divider { display: flex; align-items: center; gap: 9px; margin: 20px 0 12px; color: var(--df-stone-500); font-size: 11px; }
.auth-divider::before, .auth-divider::after { content: ""; flex: 1; height: 1px; background: var(--df-stone-100); }
.auth-example { display: flex; align-items: center; gap: 12px; padding: 13px 14px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); color: var(--df-jade); background: var(--df-inset-bg); box-shadow: none; text-decoration: none; transition: background-color .15s, border-color .15s; }
.auth-example:hover { border-color: var(--df-teal-200); background: var(--df-card-bg); }
.example-icon { display: grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9px; color: var(--df-surface); background: var(--df-jade); }
.auth-example > span:nth-child(2) { display: grid; gap: 3px; min-width: 0; }
.auth-example strong { color: var(--df-jade); font-size: 13px; }
.auth-example small { color: var(--df-teal-800); font-size: 11px; line-height: 1.55; }
.example-arrow { margin-left: auto; color: var(--df-jade); font-size: 16px; }
.auth-privacy { display: flex; align-items: flex-start; justify-content: center; gap: 6px; margin: 0; padding: 0 8px; color: var(--df-stone-600); font-size: 11px; line-height: 1.6; text-align: center; }
.auth-privacy .arena-icon { flex: none; margin-top: 1px; color: var(--df-gold); }
@media (max-width: 480px) {
  .auth-card { padding: 26px 20px 22px; }
  .auth-example small { display: none; }
}
</style>
