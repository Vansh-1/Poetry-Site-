import { expect, test, type Page, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const INITIAL_POEM = 'Raat ki siyahi mein teri yaadein ghulti rahi,\ndil ne har dhadkan par tera naam likh daala.'

async function installApiMocks(page: Page) {
  const state = {
    writerAuthenticated: false,
    poem: INITIAL_POEM,
    writes: [] as Array<{ method: string; body: unknown; cookie: string; secretHeader: string | undefined }>,
    notes: [] as Array<{ name: string; message: string }>,
    messageStatus: 201,
  }

  await page.route('https://www.googletagmanager.com/**', (route: Route) => route.fulfill({ status: 200, body: '' }))
  await page.route('**/api/content', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ englishMicro: '', hinglishMicro: '', hinglishShayari: state.poem }),
      })
    }

    const body = request.postDataJSON()
    state.writes.push({
      method: request.method(),
      body,
      cookie: request.headers().cookie || '',
      secretHeader: request.headers()['x-writer-secret'],
    })
    if (request.method() === 'DELETE') state.poem = ''
    if (request.method() === 'PUT') state.poem = (body as { hinglishShayari: string }).hinglishShayari
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' })
  })

  await page.route('**/api/auth', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ authenticated: state.writerAuthenticated }),
      })
    }
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as { secret: string }
      if (body.secret !== 'correct-writer-key') {
        return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"bad key"}' })
      }
      state.writerAuthenticated = true
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'set-cookie': 'writer_session=test-session; Path=/api; HttpOnly; SameSite=Strict' },
        body: '{"authenticated":true}',
      })
    }
    state.writerAuthenticated = false
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"authenticated":false}' })
  })

  await page.route('**/api/messages', async (route: Route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' })
    }
    if (state.messageStatus === 201) {
      state.notes.push(route.request().postDataJSON() as { name: string; message: string })
      return route.fulfill({ status: 201, contentType: 'application/json', body: '{"success":true}' })
    }
    return route.fulfill({ status: state.messageStatus, contentType: 'application/json', body: '{"error":"rate limited"}' })
  })

  return state
}

test('public page has SEO metadata and keeps writer controls private', async ({ page }) => {
  await installApiMocks(page)
  await page.goto('/')

  await expect(page).toHaveTitle('Poetry & Shayari by Vansh')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /poetry and shayari/i)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hindi and English poetry for the things left unsaid')
  await expect(page.getByRole('heading', { name: 'Update your lines' })).toHaveCount(0)
  await expect(page.getByText('A shayari by Vansh')).toBeVisible()
})

test('writer login, save, delete, and sign-out use the session cookie', async ({ page }) => {
  const state = await installApiMocks(page)
  await page.goto('/?editor=1')

  await expect(page).toHaveTitle('Writer access | Poetry & Shayari by Vansh')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow')
  const poemEditor = page.getByLabel('First line becomes the title. Leave a blank line between pieces.')
  await expect(poemEditor).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Save shayari' })).toBeDisabled()

  const key = page.getByRole('textbox', { name: 'Writer key' })
  await key.fill('wrong-key')
  await page.getByRole('button', { name: 'Unlock editing' }).click()
  await expect(page.getByRole('alert')).toHaveText('That writer key is incorrect.')
  await expect(poemEditor).toBeDisabled()

  await key.fill('correct-writer-key')
  await page.getByRole('button', { name: 'Unlock editing' }).click()
  await expect(poemEditor).toBeEnabled()

  await poemEditor.fill('A changed title\nA changed couplet')
  await page.getByRole('button', { name: 'Save shayari' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Saved to database' })).toBeVisible()
  expect(state.writes.at(-1)?.method).toBe('PUT')
  expect(state.writes.at(-1)?.body).toEqual({ hinglishShayari: 'A changed title\nA changed couplet' })
  expect(state.writes.at(-1)?.cookie).toContain('writer_session=test-session')
  expect(state.writes.at(-1)?.secretHeader).toBeUndefined()

  await page.getByRole('button', { name: 'Delete all shayari' }).click()
  await expect(page.getByText('No shayari is available yet.')).toBeVisible()
  expect(state.writes.at(-1)?.method).toBe('DELETE')

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(poemEditor).toBeDisabled()
  expect(state.writerAuthenticated).toBe(false)
})

test('message form validates, reports rate limits, and confirms successful sends', async ({ page }) => {
  const state = await installApiMocks(page)
  await page.goto('/')

  const note = page.getByRole('textbox', { name: 'Your note' })
  await note.fill('   ')
  await page.getByRole('button', { name: 'Send note' }).click()
  await expect(page.getByRole('alert')).toHaveText('Write a few words before sending.')
  expect(state.notes).toHaveLength(0)

  state.messageStatus = 429
  await note.fill('A note that should be rate limited')
  await page.getByRole('button', { name: 'Send note' }).click()
  await expect(page.getByRole('alert')).toHaveText('Too many notes were sent. Try again later.')
  expect(state.notes).toHaveLength(0)

  state.messageStatus = 201
  await page.getByLabel('Name (optional)').fill('Reader')
  await page.getByRole('button', { name: 'Send note' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Your note was sent.' })).toBeVisible()
  expect(state.notes).toEqual([{ name: 'Reader', message: 'A note that should be rate limited' }])
})

test('mobile layouts at 320, 375, and 390 pixels have no horizontal overflow', async ({ page }) => {
  await installApiMocks(page)
  await page.goto('/')

  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
    }))
    expect(dimensions.page, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport)
  }

  for (const link of await page.locator('.site-nav a').all()) {
    const rect = await link.boundingBox()
    expect(rect?.height).toBeGreaterThanOrEqual(44)
  }
})

test('keyboard skip link works and the public page passes axe checks', async ({ page }) => {
  await installApiMocks(page)
  await page.goto('/')

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main-content')).toBeInViewport()

  const results = await new AxeBuilder({ page }).analyze()
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([])
})

test('writer screen passes axe checks before sign-in', async ({ page }) => {
  await installApiMocks(page)
  await page.goto('/?editor=1')
  await expect(page.getByRole('heading', { name: 'Update your lines' })).toBeVisible()

  const results = await new AxeBuilder({ page }).analyze()
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([])
})

test('production page resources stay within a lightweight budget', async ({ page }) => {
  await installApiMocks(page)
  await page.goto('/')
  await page.getByRole('heading', { level: 1 }).waitFor()

  const metrics = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    return {
      resourceCount: resources.length,
      encodedBytes: resources.reduce((total, resource) => total + resource.encodedBodySize, 0),
      imageCount: resources.filter((resource) => /\.(png|jpe?g|webp|avif|gif)(\?|$)/i.test(resource.name)).length,
    }
  })
  expect(metrics.resourceCount).toBeLessThanOrEqual(12)
  expect(metrics.encodedBytes).toBeLessThan(350_000)
  expect(metrics.imageCount).toBe(0)
})
