import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const repository = fileURLToPath(new URL('../..', import.meta.url))
const run = promisify(execFile)
const compose = (...args) => run('./scripts/dev-up', args, {
  cwd: repository,
  timeout: 90_000
})

async function openAccount(browser, baseURL) {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  const sockets = []
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== '/api/chat/ws') return
    const connection = { open: false, frames: [] }
    sockets.push(connection)
    socket.on('framereceived', ({ payload }) => {
      for (const line of String(payload).split('\n').filter(Boolean)) {
        try {
          const message = JSON.parse(line)
          connection.open = true
          connection.frames.push(message)
        } catch {
          // Only application JSON messages enter the assertions.
        }
      }
    })
    socket.on('close', () => { connection.open = false })
  })

  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === baseURL || url.origin === 'http://127.0.0.1:9000'
      ? route.continue()
      : route.abort()
  })
  await page.addInitScript(() => {
    window.observedCommunityToasts = []
    const seen = new WeakSet()
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue
          const selector = '.el-notification, .notification-toast'
          const toasts = node.matches(selector)
            ? [node]
            : node.querySelectorAll(selector)
          for (const toast of toasts) {
            if (seen.has(toast)) continue
            seen.add(toast)
            const content = toast.querySelector('.el-notification__content, .toast-message')
            window.observedCommunityToasts.push(content?.textContent ?? '')
          }
        }
      }
    }).observe(document, { childList: true, subtree: true })
  })

  const suffix = randomBytes(5).toString('hex')
  const username = `smoke_${suffix}`
  const password = `Local!A1${randomBytes(9).toString('hex')}`
  const created = await page.request.post('/api/auth/register', {
    data: { username, email: `${username}@example.test`, password }
  })
  expect(created.ok(), 'Register disposable smoke account').toBe(true)
  await page.goto('/login')
  await page.getByLabel('用户名或邮箱').fill(username)
  await page.getByLabel('密码', { exact: true }).fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL(/\/home$/)

  return { context, page, username, sockets, active: () => sockets.filter(socket => socket.open) }
}

async function api(page, path, data) {
  const result = await page.evaluate(async ({ path, data }) => {
    const token = localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token')
    const response = await fetch(path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    })
    const body = await response.json()
    return { status: response.status, data: body.data, message: body.message }
  }, { path, data })
  expect(result.status, `${path} ${result.message ?? ''}`).toBe(data === undefined ? 200 : 201)
  return result.data
}

async function readResource(page, id, contents) {
  const metadata = await api(page, `/api/resources/${id}/proxy-download`)
  expect(metadata.total_chunks).toBe(1)
  const chunkUrl = `${metadata.chunk_base_url}/chunk_0`
  expect(new URL(chunkUrl).origin).toBe('http://127.0.0.1:9000')
  const chunk = await page.evaluate(async url => {
    const response = await fetch(url)
    return { status: response.status, text: await response.text() }
  }, chunkUrl)
  expect(chunk).toEqual({ status: 200, text: contents })
}

function matchingToasts(page, title) {
  return page.evaluate(value => window.observedCommunityToasts.filter(text => text.includes(value)), title)
}

test('two accounts share a single realtime connection each and keep data after restarts', async ({ browser, baseURL }) => {
  const alice = await openAccount(browser, baseURL)
  const bob = await openAccount(browser, baseURL)
  const marker = randomBytes(5).toString('hex')
  const articleTitle = `Smoke article ${marker}`
  const resourceTitle = `Smoke resource ${marker}`
  const snippetTitle = `Smoke code ${marker}`
  const contents = `Synthetic resource ${marker}\n`
  const chat = `Smoke chat ${marker}`

  try {
    for (const account of [alice, bob]) {
      await expect.poll(() => account.active().length).toBe(1)
      expect(account.sockets).toHaveLength(1)
    }

    const { categories } = await api(alice.page, '/api/articles/categories')
    expect(categories.length).toBeGreaterThan(0)
    const article = await api(alice.page, '/api/articles', {
      title: articleTitle,
      content: `Article body ${marker}`,
      category_ids: [categories[0].id],
      status: 1
    })
    await expect.poll(() => matchingToasts(bob.page, articleTitle)).toHaveLength(1)
    await bob.page.getByRole('link', { name: '📦 资源中心' }).click()
    await expect(bob.page.getByRole('heading', { name: '资源中心' })).toBeVisible()

    // Exercise the real SPA file picker, chunk upload and resource publication.
    await alice.page.getByRole('link', { name: '📦 资源中心' }).click()
    await alice.page.getByRole('button', { name: '上传资源' }).click()
    await alice.page.getByPlaceholder('请输入资源标题').fill(resourceTitle)
    const uploadInput = alice.page.locator('.el-form-item').filter({ hasText: '上传文件' }).locator('input[type=file]')
    await uploadInput.setInputFiles({
      name: `${marker}.txt`, mimeType: 'text/plain', buffer: Buffer.from(contents)
    })
    const published = alice.page.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/resources' && response.request().method() === 'POST'
    )
    await alice.page.getByRole('button', { name: '发布资源' }).click()
    const publication = await published
    expect(publication.status()).toBe(201)
    const { resource_id: resourceId } = (await publication.json()).data
    await expect(alice.page).toHaveURL(new RegExp(`/resources/${resourceId}$`))
    await expect.poll(() => matchingToasts(bob.page, resourceTitle)).toHaveLength(1)
    await bob.page.getByRole('link', { name: '📱 首页' }).click()
    await expect(bob.page).toHaveURL(/\/home$/)

    const snippet = await api(alice.page, '/api/code/snippets', {
      title: snippetTitle, language: 'javascript', code: 'console.log("synthetic")', is_public: true
    })

    const notifications = [
      ['new_article', articleTitle],
      ['new_resource', resourceTitle],
      ['new_code', snippetTitle]
    ]
    for (const [, title] of notifications) {
      await expect.poll(() => matchingToasts(bob.page, title)).toHaveLength(1)
    }

    await readResource(bob.page, resourceId, contents)
    for (const account of [alice, bob]) {
      await account.page.getByRole('navigation').getByRole('link', { name: '💬 聊天室', exact: true }).click()
      await expect(account.page.getByText('已连接', { exact: true })).toBeVisible()
      await expect.poll(() => account.active().length).toBe(1)
    }
    expect(bob.sockets).toHaveLength(1)
    expect(alice.sockets).toHaveLength(1)
    for (const [type, title] of notifications) {
      const frames = bob.sockets.flatMap(socket => socket.frames)
      expect(frames.filter(frame => frame.type === type && JSON.stringify(frame.data).includes(title))).toHaveLength(1)
      expect(await matchingToasts(bob.page, title)).toHaveLength(1)
    }

    await alice.page.getByPlaceholder(/输入消息内容/).fill(chat)
    await alice.page.getByRole('button', { name: '发送', exact: true }).click()
    await expect(bob.page.getByText(chat, { exact: true })).toBeVisible()

    await compose('stop', 'api')
    await expect.poll(() => bob.active().length).toBe(0)
    await compose('up', '--detach', '--wait', '--wait-timeout', '60', 'api')
    for (const account of [alice, bob]) {
      await expect(account.page.getByText('已连接', { exact: true })).toBeVisible()
      await expect.poll(() => account.active().length).toBe(1)
    }

    await bob.page.getByRole('button', { name: /返回/ }).click()
    await expect(bob.page).toHaveURL(/\/home$/)
    await bob.page.getByTitle(bob.username, { exact: true }).click()
    await bob.page.getByRole('button', { name: '退出登录' }).click()
    await expect(bob.page).toHaveURL(/\/login$/)
    await expect.poll(() => bob.active().length).toBe(0)
    await expect.poll(() => bob.page.evaluate(() =>
      localStorage.getItem('auth_token') || sessionStorage.getItem('auth_token')
    )).toBeNull()
    const bobConnections = bob.sockets.length

    await compose('down')
    await compose('up', '--detach', '--wait', '--wait-timeout', '60')
    await alice.page.reload()
    await expect(alice.page.getByText(chat, { exact: true })).toBeVisible()
    expect((await api(alice.page, `/api/articles/${article.article_id}`)).title).toBe(articleTitle)
    expect((await api(alice.page, `/api/resources/${resourceId}`)).title).toBe(resourceTitle)
    expect((await api(alice.page, `/api/code/snippets/${snippet.id}`)).title).toBe(snippetTitle)
    await readResource(alice.page, resourceId, contents)
    expect(bob.sockets).toHaveLength(bobConnections)
  } finally {
    await Promise.all([alice.context.close(), bob.context.close()])
  }
})
