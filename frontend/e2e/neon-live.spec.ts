import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

async function signIn(page: Page, origin: string) {
  const username = `neon_${randomUUID().slice(0, 8)}`
  const password = randomUUID()
  const registration = await page.request.post('/api/v1/auth/register', { headers: { Origin: origin }, data: { username, password } })
  expect(registration.status()).toBe(201)
  await page.goto('/#topics')
  await page.getByLabel('用户名', { exact: true }).fill(username)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.locator('[data-topic-id="1"] input')).toBeVisible()
}

test('Neon 首批：四轮、双边批注、持久化重评、示例隔离和跨账号不可读', async ({ browser, page, baseURL }) => {
  test.skip(process.env.SIYIGE_BROWSER_NEON !== '1', '仅在固定隔离 MySQL + Fake 批注和复盘环境运行')
  test.setTimeout(90_000)
  await signIn(page, baseURL!)
  await page.locator('[data-topic-id="1"] input').check()
  await page.locator('input[value="con"]').check()
  await page.getByRole('button', { name: '创建会话', exact: true }).click()
  await expect(page.getByText('已完成 0 / 4 轮')).toBeVisible()
  await expect(page.getByRole('list', { name: '单场轮次' }).getByRole('listitem')).toHaveCount(4)
  const route = new URL(page.url()).hash
  const debateId = route.replace('#debate=', '')
  for (let round = 1; round <= 4; round++) {
    const input = page.locator('#first-content')
    await input.fill(`第${round}轮。我提出一项可检验的判断标准，并给出适用范围。`)
    if (round === 2) await input.press('Control+Enter')
    else await page.getByRole('button', { name: '发送交锋', exact: true }).click()
    await expect(page.locator('.message')).toHaveCount(round * 2)
    if (round === 2) {
      await page.reload()
      await expect(page.locator('.message')).toHaveCount(4)
    }
  }
  await expect(page.locator('#first-content')).toHaveCount(0)
  await expect(page.locator('.message.assistant [data-annotation-markers-entry]').first()).toBeVisible()
  await page.getByRole('button', { name: '查看本场复盘' }).click()
  await page.getByRole('button', { name: '生成复盘', exact: true }).click()
  await expect(page.locator('[data-review-panel]')).toContainText('训练')
  await page.getByRole('button', { name: '修订并重评', exact: true }).first().click()
  const rewrite = '将判断标准改成可以逐项核对的条件，同时说明何时适用。'
  await page.getByLabel('改写原句').fill(rewrite)
  await page.getByRole('button', { name: '提交改写' }).click()
  await expect(page.locator('[data-training-repractice-item]')).toContainText(rewrite)
  await page.reload()
  await expect(page.locator('[data-training-repractice-item]')).toContainText(rewrite)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '菜单', exact: true }).click()
  await page.locator('[data-view-tab="review"]').click()
  await expect(page.getByRole('region', { name: '示例复盘', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '返回本场', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${route}$`))
  await expect(page.locator('[data-training-repractice-item]')).toContainText(rewrite)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const visitor = await browser.newContext({ baseURL })
  try {
    const otherPage = await visitor.newPage()
    await signIn(otherPage, baseURL!)
    expect((await otherPage.request.get(`/api/v1/debates/${debateId}`)).status()).toBe(404)
    expect((await otherPage.request.get(`/api/v1/debates/${debateId}/repractice`)).status()).toBe(404)
  } finally {
    await visitor.close()
  }
})

test('Neon 第二批：模型配置落库，新练习局走本地辅助并按已完成轮次更新', async ({ page, baseURL }) => {
  test.skip(process.env.SIYIGE_BROWSER_NEON_SECOND !== '1', '仅在固定隔离 MySQL 和个人模型测试开关已启用时运行')
  await signIn(page, baseURL!)
  await page.getByRole('button', { name: '接入模型', exact: true }).click()
  const settings = page.getByRole('region', { name: '模型连接设置' })
  await expect(settings.getByText('本地演示', { exact: true })).toBeVisible()
  await settings.getByLabel('服务商').selectOption('deepseek')
  await settings.getByLabel('模型 ID').fill('synthetic-model')
  await settings.getByLabel('显示别名').fill('隔离测试模型')
  const key = randomUUID().replaceAll('-', '')
  await settings.getByLabel('API Key').fill(key)
  await settings.getByRole('button', { name: '保存配置' }).click()
  await expect(settings.getByText('连接待验证')).toBeVisible()
  await expect(settings.getByLabel('API Key')).toHaveValue('')
  const modelResponse = await page.request.get('/api/v1/settings/model')
  expect(modelResponse.status()).toBe(200)
  expect(await modelResponse.text()).not.toContain(key)
  // 联调只验证保存和读取，移除合成配置后才允许发送发言，避免外部服务调用。
  await settings.getByRole('button', { name: '停用个人模型' }).click()
  await settings.getByRole('button', { name: '确认停用' }).click()
  await expect(settings.getByText('本地演示', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)

  await page.locator('[data-topic-id="1"] input').check()
  await page.getByLabel('交锋难度').selectOption('national')
  await page.getByLabel('使用本地演示开练习局（不计正式积分）').check()
  await page.getByRole('button', { name: '创建会话', exact: true }).click()
  await expect(page).toHaveURL(/#debate=[1-9]\d*$/)
  const id = new URL(page.url()).hash.replace('#debate=', '')
  const url = `/api/v1/debates/${id}`
  const created = await page.request.get(url)
  expect((await created.json()).data.debate).toMatchObject({ practice: true, difficulty: 'national' })
  const before = await page.request.get(`${url}/arena`)
  expect((await before.json()).data).toMatchObject({ practice: true, rounds: [] })
  await page.getByRole('button', { name: 'AI 队友代打本轮', exact: true }).click()
  await expect(page.locator('#first-content')).not.toHaveValue('')
  expect((await (await page.request.get(url)).json()).data.turns).toHaveLength(0)
  await page.getByRole('button', { name: '发送交锋', exact: true }).click()
  await expect(page.locator('.message')).toHaveCount(2)
  const after = (await (await page.request.get(`${url}/arena`)).json()).data
  expect(after.rounds).toHaveLength(1)
  expect(after.rounds[0]).toMatchObject({ round_no: 1, source: 'local' })
  await page.reload()
  await expect(page.locator('.message')).toHaveCount(2)
  expect((await (await page.request.get(`${url}/arena`)).json()).data.rounds).toEqual(after.rounds)
})

test('Neon 第三批：杯赛练手、跨账号裁判使用与撤回、五维演示裁决刷新恢复', async ({ browser, page, baseURL }) => {
  test.skip(process.env.SIYIGE_BROWSER_NEON_THIRD !== '1', '仅在固定隔离 MySQL 和 Fake／个人模型测试服务中运行')
  test.setTimeout(90_000)
  const mutationHeaders = async (actor: Page) => {
    const session = await actor.request.get('/api/v1/auth/me')
    expect(session.status()).toBe(200)
    return { Origin: baseURL!, 'X-CSRF-Token': (await session.json()).data.csrf_token as string }
  }
  await signIn(page, baseURL!)
  const ownerHeaders = await mutationHeaders(page)
  const modelIds: string[] = []
  for (const [provider, alias] of [['deepseek', '合成深度裁判'], ['openai', '合成评语裁判']]) {
    const key = randomUUID().replaceAll('-', '')
    const saved = await page.request.post('/api/v1/judges/models', { headers: ownerHeaders, data: {
      provider, alias, api_key: key, model: 'synthetic-model',
    } })
    expect(saved.status()).toBe(201)
    const savedModel = await saved.text()
    expect(savedModel).not.toContain(key)
    modelIds.push(JSON.parse(savedModel).data.id)
  }
  const choices = (await (await page.request.get('/api/v1/judges/models')).json()).data.items
  expect(choices.map((item: { alias: string }) => item.alias)).toEqual(expect.arrayContaining(['合成深度裁判', '合成评语裁判']))
  const createdJudge = await page.request.post('/api/v1/judges', {
    headers: ownerHeaders, data: { name: '隔离样本裁判', role: '优先看证据与主张之间的关系' },
  })
  expect(createdJudge.status()).toBe(201)
  const judge = (await createdJudge.json()).data
  expect(judge.public).toBe(false)
  const judgePath = `/api/v1/judges/${judge.id}`
  const visitor = await browser.newContext({ baseURL })
  try {
    const guest = await visitor.newPage()
    await signIn(guest, baseURL!)
    const guestHeaders = await mutationHeaders(guest)
    const guestModels = (await (await guest.request.get('/api/v1/judges/models')).json()).data.items
    expect(guestModels.map((item: { id: string }) => item.id)).toEqual(['demo'])
    expect((await guest.request.get(judgePath)).status()).toBe(404)
    expect((await page.request.post(`${judgePath}/visibility`, { headers: ownerHeaders, data: { public: true } })).status()).toBe(200)
    expect((await guest.request.get(judgePath)).status()).toBe(200)
    const judges = (await (await guest.request.get('/api/v1/judges')).json()).data.items
    expect(judges.filter((item: { official: boolean }) => item.official)).toHaveLength(3)
    await expect(guest.getByLabel('当前 ELO')).toHaveText('ELO 1420')
    await guest.getByRole('button', { name: '按我的 ELO 智能匹配难度' }).click()
    await expect(guest.locator('[data-cup-stage="quarter"]')).toHaveAttribute('aria-pressed', 'true')
    await guest.locator('[data-cup-stage="final"]').click()
    await guest.locator('[data-topic-id="1"] input').check()
    await guest.getByRole('button', { name: '创建会话', exact: true }).click()
    await expect(guest).toHaveURL(/#debate=[1-9]\d*$/)
    const id = new URL(guest.url()).hash.replace('#debate=', '')
    const debatePath = `/api/v1/debates/${id}`
    expect((await (await guest.request.get(debatePath)).json()).data.debate).toMatchObject({
      cup_stage: 'final', practice: true, difficulty: 'national',
    })
    for (let round = 1; round <= 4; round++) {
      await guest.locator('#first-content').fill(`第${round}轮。主张应该由可核验的证据与清楚的条件支撑。`)
      await guest.getByRole('button', { name: '发送交锋', exact: true }).click()
      await expect(guest.locator('.message')).toHaveCount(round * 2)
    }
    const response = await guest.request.post(`${debatePath}/verdict`, {
      headers: guestHeaders, data: { seats: [
        { judge_id: judge.id, model_id: 'demo' },
        { judge_id: judges.find((item: { official: boolean }) => item.official).id, model_id: 'demo' },
      ] },
    })
    expect(response.ok()).toBe(true)
    const verdict = (await response.json()).data
    expect(verdict.score.user).toHaveLength(5)
    expect(verdict.score.assistant).toHaveLength(5)
    expect(verdict.elo_delta ?? null).toBeNull()
    expect((await page.request.post(`${judgePath}/visibility`, { headers: ownerHeaders, data: { public: false } })).status()).toBe(200)
    expect((await guest.request.get(judgePath)).status()).toBe(404)
    await guest.reload()
    await guest.getByText('五维评分与裁判团', { exact: true }).click()
    await expect(guest.getByLabel('五维评分', { exact: true })).toBeVisible()
    await expect(guest.getByLabel('当前 ELO')).toHaveText('ELO 1420')
    expect((await (await guest.request.get(`${debatePath}/verdict`)).json()).data.score).toEqual(verdict.score)
  } finally {
    await visitor.close()
    for (const modelId of modelIds) {
      await page.request.post(`/api/v1/judges/models/${modelId}/remove`, { headers: ownerHeaders, data: {} })
    }
  }
})


test('N4 五页 Fake 联调', async ({ browser, page, baseURL }) => {
  test.skip(process.env.SIYIGE_BROWSER_NEON_N4 !== '1', '仅运行于固定隔离库及 Fake 服务')
  test.setTimeout(90_000)
  page.setDefaultTimeout(5000)
  const origin = baseURL!
  const guestContext = await browser.newContext({ baseURL: origin })
  const guest = await guestContext.newPage()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tab = (name: string) => page.locator(`[data-view-tab="${name}"]`)
  const overflowRoutes: string[] = ['#topics', '#review', '#dojo', '#history']
  const tag = randomUUID().slice(0, 6)
  const failures: string[] = []
  async function check(name: string, run: () => Promise<void>) {
    try {
      await test.step(name, run)
      console.log(`通过：${name}`)
    } catch (error) {
      failures.push(`${name}\n${String(error)}`)
    }
  }
  const report = () => page.locator('[data-view="report"]')
  try {
    await check('A 双账号注册登录', async () => {
      await signIn(page, origin)
      await signIn(guest, origin)
      const owner = (await (await page.request.get('/api/v1/auth/me')).json()).data.user
      const visitor = (await (await guest.request.get('/api/v1/auth/me')).json()).data.user
      expect(owner.id).not.toBe(visitor.id)
    })

    let debateId = ''
    await check('B 杯赛匹配、自定义辩手和辩题弹窗开赛', async () => {
      await expect(page.locator('[data-cup-stage]')).toHaveCount(4)
      await button('按我的 ELO 智能匹配难度').click()
      await expect(page.locator('[data-cup-stage="quarter"]')).toHaveAttribute('aria-pressed', 'true')
      await button('自定义 AI 辩手').click()
      const modal = page.locator('.arco-modal')
      await modal.getByLabel('辩手名称').fill(`验收辩手${tag}`)
      await modal.getByLabel('风格标签').fill('证据')
      await modal.getByLabel('辩手人设').fill('优先核对证据与主张的关系。')
      await modal.getByRole('button', { name: '创建并选用' }).click()
      await expect(page.locator('select[name="ai_style"]')).toHaveValue(/^custom-\d+$/)
      await button('自定义新辩题').click()
      await modal.getByLabel('辩题', { exact: true }).fill(`资料可追溯性验收${tag}`)
      await modal.getByLabel('辩题背景').fill('讨论学校是否应要求辩论选手公开证据来源。')
      await modal.getByRole('button', { name: '创建并开始辩论' }).click()
      await expect(page).toHaveURL(/#debate=\d+$/)
      debateId = new URL(page.url()).hash.split('=')[1]!
      const detail = await page.request.get(`/api/v1/debates/${debateId}`)
      expect((await detail.json()).data.debate).toMatchObject({
        neon_topic_id: expect.any(String), neon_opponent_id: expect.any(String), total_rounds: 4,
      })
      expect((await guest.request.get(`/api/v1/debates/${debateId}`)).status()).toBe(404)
    })

    const path = () => `/api/v1/debates/${debateId}`
    await check('C 竞技场重开、四轮 SSE、辅助栏和完赛跳转', async () => {
      const original = debateId
      await button('重开本局').click()
      await expect(page).not.toHaveURL(new RegExp(`#debate=${original}$`))
      await expect(page).toHaveURL(/#debate=\d+$/)
      debateId = new URL(page.url()).hash.split('=')[1]!
      overflowRoutes.push(`#debate=${debateId}`, `#review=${debateId}`)
      expect((await page.request.get(`/api/v1/debates/${original}`)).status()).toBe(200)
      await button('开始计时').click()
      await expect(button('暂停计时')).toBeVisible()
      await button('暂停计时').click()
      const hints = page.locator('.tactical-hints')
      if (!await hints.evaluate(node => (node as HTMLDetailsElement).open)) await hints.locator('summary').click()
      await button('AI 重新生成').click()
      await button('填入草稿').click()
      await expect(page.locator('#first-content')).not.toHaveValue('')
      for (let round = 1; round <= 4; round++) {
        const input = page.locator('#first-content')
        await input.fill(`第${round}轮。既然三位赢家都采用同一办法，所有人理应照做。我提出的证据应能被逐项复核。`)
        const stream = page.waitForResponse(res => res.url().endsWith('/turns/stream'))
        if (round === 2) await input.press('Control+Enter')
        else await button('发送交锋').click()
        expect((await stream).headers()['content-type']).toContain('text/event-stream')
        await expect(page.locator('.message.assistant')).toHaveCount(round)
        if (round === 1) {
          await expect(page.getByLabel('双方实时气势')).toBeVisible()
          await page.getByRole('tab', { name: '交锋图谱' }).click()
          await expect(page.getByRole('button', { name: '第 1 轮争点' })).toBeVisible()
          await page.getByRole('tab', { name: 'AI 进度' }).click()
          await page.locator('summary').filter({ hasText: '开发者模式' }).click()
          await expect(page.getByText('收到首段 SSE 回复', { exact: false })).toBeVisible()
        }
      }
      await expect(page.locator('#first-content')).toHaveCount(0)
      await expect(page.locator('[data-annotation-markers-entry]').first()).toBeVisible()
      await page.locator('.masthead-actions .showcase-button').click()
      await expect(page.getByRole('region', { name: '完整复盘示例' })).toBeVisible()
      await tab('debate').click()
      await page.getByRole('link', { name: '查看本场深度复盘' }).click()
      await expect(page).toHaveURL(new RegExp(`#review=${debateId}$`))
    })

    await check('D 复盘示例、裁决重评、Markdown 与双账号撤回', async () => {
      await expect(page).toHaveURL(new RegExp(`#review=${debateId}$`))
      await expect(report()).toBeVisible()
      await report().locator('[data-report-toggle-source]').click()
      await button('当前对局').click()
      await expect(report()).toBeVisible()
      const generate = button('生成复盘')
      if (await generate.isVisible()) await generate.click()
      await button('自定义 AI 裁判风格').click()
      const dialog = page.locator('dialog[open][data-judge-pool]')
      const judge = `验收裁判${tag}`
      await dialog.getByLabel('裁判名称').fill(judge)
      await dialog.getByLabel('评判风格').fill('逐项核对证据与主张之间的关系。')
      await dialog.getByRole('button', { name: '新增私密裁判' }).click()
      await expect(dialog.getByText(judge, { exact: true })).toBeVisible()
      await dialog.getByRole('button', { name: '关闭' }).click()
      const selected = page.locator('.judge-choice input:checked')
      if (await selected.count() === 3) await selected.last().uncheck()
      await page.getByRole('checkbox', { name: judge }).check()
      await button('启动裁决').click()
      await expect(page.getByRole('img', { name: '五维思辨能力雷达图' })).toBeVisible()
      const verdict = (await (await page.request.get(`${path()}/verdict`)).json()).data
      expect(verdict.score.user).toHaveLength(5)
      expect(verdict.elo_delta ?? null).toBeNull()
      await page.getByRole('button', { name: '修订并重评' }).first().click()
      const rewrite = '应核对所有案例，不能仅凭三个赢家将结论推广给所有人。'
      await page.getByLabel('改写原句').fill(rewrite)
      await page.getByRole('button', { name: '提交改写' }).click()
      await expect(page.locator('[data-training-repractice-item]').first()).toContainText(rewrite)
      const exportLink = page.locator('[data-report-export]')
      const downloadReady = page.waitForEvent('download')
      await exportLink.click()
      const download = await downloadReady
      expect(download.suggestedFilename()).toMatch(/\.md$/)
      const markdown = await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8')
      expect(markdown).toContain(`资料可追溯性验收${tag}`)
      const confirm = page.locator('dialog[open]').getByRole('button', { name: '确认公开' })
      if (!await confirm.isVisible()) await page.locator('[data-report-publish]').click()
      await confirm.click()
      const published = page.getByRole('link', { name: '查看公开复盘' })
      await expect(published).toBeVisible()
      const share = (await published.getAttribute('href'))!.split('=')[1]
      const publicPath = `/api/v1/public/reports/${share}`
      expect((await guest.request.get(publicPath)).status()).toBe(200)
      await page.locator('[data-report-withdraw]').click()
      await expect(page.getByText('已撤回公开，原链接已失效。')).toBeVisible()
      expect((await guest.request.get(publicPath)).status()).toBe(404)
    })

    await check('E 道场奖励、历史出题与薄弱技法', async () => {
      await tab('dojo').click()
      const elo = page.getByLabel('当前 ELO')
      await expect(elo).toHaveText('ELO 1420')
      await button('稻草人谬误').click()
      await expect(page.getByText('回答正确！+5 ELO')).toBeVisible()
      await expect(elo).toHaveText('ELO 1425')
      await button('AI 按历史对局出题').click()
      await expect(page.getByText('历史对局 · 辩词摘录')).toBeVisible()
      await button('AI 总结我的薄弱技法').click()
      const quote = await page.getByLabel('我的薄弱技法').locator('blockquote').innerText()
      expect(quote.trim()).not.toBe('')
      expect('既然三位赢家都采用同一办法，所有人理应照做。我提出的证据应能被逐项复核。').toContain(quote.replace(/^第[1-4]轮。/, ''))
    })

    await check('F 个人中心头像昵称、ELO 曲线和两类分页', async () => {
      const session = (await (await page.request.get('/api/v1/auth/me')).json()).data
      const headers = { Origin: origin, 'X-CSRF-Token': session.csrf_token as string }
      for (let i = 0; i < 9; i++) {
        const created = await page.request.post('/api/v1/debates', {
          headers, data: { topic_id: '1', user_stance: 'pro', ai_style: 'logical', practice: true },
        })
        expect(created.status()).toBe(201)
      }
      await tab('history').click()
      await expect(page.locator('.elo-chart')).toBeVisible()
      await page.locator('[data-edit-profile]').click()
      const edit = page.locator('#profile-edit-form')
      await edit.getByLabel('昵称', { exact: true }).fill(`验收用户${tag}`)
      await edit.getByLabel('印章文字').fill('验收')
      const save = edit.getByRole('button', { name: '保存资料' })
      await expect(save).toBeDisabled()
      await edit.getByLabel('印章文字').fill('验')
      await save.click()
      await expect(page.locator('.account-identity')).toContainText(`验收用户${tag}`)
      await expect(page.locator('.account-identity .portrait')).toHaveText('验')
      await page.locator('[data-edit-profile]').click()
      await edit.getByRole('radio', { name: '图片' }).check()
      const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 32
        const context = canvas.getContext('2d')!
        context.fillStyle = '#9e2a2b'
        context.fillRect(0, 0, 32, 32)
        return canvas.toDataURL('image/png').split(',')[1]!
      })
      await edit.getByLabel('头像图片').setInputFiles({
        name: 'neon-avatar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
      })
      await edit.getByRole('button', { name: '保存资料' }).click()
      await expect(page.locator('.account-identity .portrait img')).toBeVisible()
      const ranking = await page.request.get('/api/v1/leaderboard?page=1')
      expect(ranking.status()).toBe(200)
      expect((await ranking.json()).data.total, '隔离库需预置足够的榜单账号以检查第二页').toBeGreaterThanOrEqual(11)
      const leaderboard = page.locator('#eloLeaderboardDetails')
      await leaderboard.locator('summary').click()
      const links = leaderboard.getByRole('link', { name: /^查看主页/ })
      await expect(links).toHaveCount(10)
      await page.getByRole('navigation', { name: '排行榜分页' }).getByRole('button', { name: '下一页' }).click()
      await expect(leaderboard.getByText(/第 2 \/ \d+ 页/)).toBeVisible()
      await links.first().click()
      await expect(page).toHaveURL(/#profile=\d+$/)
      await expect(page.getByRole('region', { name: '公开主页' })).toBeVisible()
      await tab('history').click()
      await expect(page.locator('[data-profile-history-id]')).toHaveCount(10)
      await page.getByRole('region', { name: '历史辩论记录' }).getByRole('button', { name: '下一页' }).click()
      await expect(page.locator('[data-profile-history-id]')).toHaveCount(1)
    })
  } finally {
    try {
      await check('G 实际视口横向溢出检查', async () => {
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 900 })
          for (const route of overflowRoutes) {
            await page.goto(`/${route}`)
            const view = route.startsWith('#debate=') ? '.arena-route'
              : route === '#review' ? '[aria-label="完整复盘示例"]'
                : route.startsWith('#review=') ? '[data-view="report"], [aria-label="完整复盘示例"]'
                : `[data-view="${route.slice(1)}"]`
            await expect.soft(page.locator(view).first()).toBeVisible()
            expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px ${route}`).toBeLessThanOrEqual(width)
          }
        }
        const menu = button('菜单')
        await menu.click()
        await expect(tab('topics')).toBeVisible()
        await menu.click()
        await expect(tab('topics')).toBeHidden()
      })
    } finally {
      await guestContext.close()
    }
  }
  expect(failures, failures.join('\n\n')).toEqual([])
})
