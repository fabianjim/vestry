import { expect, test, type Page } from '@playwright/test'
import { demoReport, demoStats, overview } from '../src/utils/insights.fixtures'

/** Visible elements that extend past the viewport, outside an intentional [data-scroll-x] region. */
function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const describe = (el: Element) => {
      const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''
      return `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 4).join('.')} "${name}"`
    }
    const offenders: string[] = []
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('[data-scroll-x], .sr-only')) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || style.opacity === '0') continue
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const scrollsSideways = ['auto', 'scroll'].includes(style.overflowX) && el.scrollWidth > el.clientWidth + 1
      if (rect.right > width + 1 || rect.left < -1 || scrollsSideways) offenders.push(describe(el))
    }
    return offenders.slice(0, 10)
  })
}

// Each run saves a screenshot per page and project under test-results for review.
async function check(page: Page, name: string) {
  await page.waitForLoadState('networkidle')
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true })
  expect(await horizontalOverflow(page), `${name} overflows horizontally`).toEqual([])
}

test.describe('public pages', () => {
  for (const [name, path] of [['landing', '/'], ['login', '/login'], ['updates', '/updates'], ['product', '/product']]) {
    test(`${name} fits the viewport`, async ({ page }) => {
      await page.goto(path)
      await check(page, name)
    })
  }
})

test.describe('workspace pages', () => {
  test.beforeEach(async ({ page }) => {
    const response = await page.request.post('/api/auth/login', { data: { username: 'demo', password: 'demo' } })
      .catch(() => null)
    test.skip(!response?.ok(), 'Demo login needs the local API (make dev).')
  })

  for (const name of ['dashboard', 'analysis', 'transactions', 'journal', 'insights']) {
    test(`${name} fits the viewport`, async ({ page }) => {
      await page.goto(`/${name}`)
      await page.locator('main').waitFor()
      await check(page, name)
    })
  }

  test('the insights report fills the page, moves between cards and goes back', async ({ page }, info) => {
    // without motion, each check sees the card at rest
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/insights')
    await page.getByRole('heading', { name: 'Patterns across your entries' }).waitFor()
    const openReport = page.getByRole('button', { name: 'Open full report' })
    test.skip(!(await openReport.isVisible().catch(() => false)), 'Needs a saved demo report from hindsight.')
    await openReport.click()
    const counter = page.getByText(/^\d+ of \d+$/)
    await counter.waitFor()
    const count = Number((await counter.textContent())!.split(' of ')[1])
    for (let card = 1; card <= count; card++) {
      await expect(counter).toHaveText(`${card} of ${count}`)
      await check(page, `insights-card-${card}`)
      // the page under the report never scrolls; on wide screens the card itself fits too
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).toBe('hidden')
      if (info.project.name !== 'phone') {
        const scrolls = await page.locator('[aria-hidden="false"]').evaluate(el => el.scrollHeight > el.clientHeight + 1 ? `${el.scrollHeight - el.clientHeight}px over` : false)
        expect(scrolls, `card ${card} scrolls`).toBe(false)
      }
      await page.keyboard.press('ArrowRight')
    }
    await page.getByRole('button', { name: '← Back' }).click()
    await expect(counter).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open full report' })).toBeVisible()
  })

  test('the keys keep working after an arrow click reaches the closing page', async ({ page }) => {
    await page.route(/\/api\/insights\/availability/, route => route.fulfill({ json: { available: true } }))
    await page.route(/\/api\/insights\/stats/, route => route.fulfill({ json: demoStats }))
    await page.route(/\/api\/insights(\?.*)?$/, route => route.fulfill({ json: overview() }))
    await page.route(/\/api\/insights\/reports\/\d{4}/, route => route.fulfill({ json: demoReport }))
    await page.goto('/insights')
    await page.getByRole('button', { name: 'Open full report' }).click()
    const counter = page.locator('span[aria-live]')
    await expect(counter).toHaveText('1 of 4')
    for (const card of [2, 3, 4]) {
      await page.getByRole('button', { name: 'Next behavior' }).click()
      await expect(counter).toHaveText(`${card} of 4`)
    }
    await page.getByRole('button', { name: 'End of report' }).click()
    const closing = page.getByRole('heading', { name: 'Check back tomorrow' })
    await expect(closing).toBeVisible()
    await page.keyboard.press('ArrowLeft')
    await expect(counter).toHaveText('4 of 4')
    await page.keyboard.press('ArrowRight')
    await expect(closing).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(closing).toHaveCount(0)
  })
})

test.describe('phone interactions', () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'Phone-only layout.')
    const response = await page.request.post('/api/auth/login', { data: { username: 'demo', password: 'demo' } })
      .catch(() => null)
    test.skip(!response?.ok(), 'Demo login needs the local API (make dev).')
  })

  test('transaction filters open on tap and narrow the list', async ({ page }) => {
    await page.goto('/transactions')
    const rows = page.locator('main li')
    await rows.first().waitFor()
    await page.getByRole('button', { name: 'Type' }).tap()
    await page.getByRole('checkbox').first().check()
    await page.screenshot({ path: test.info().outputPath('transactions-filter.png') })
    expect(await horizontalOverflow(page)).toEqual([])
    await expect(rows.filter({ hasText: 'SELL' })).toHaveCount(0)
    await expect(rows.filter({ hasText: 'BUY' }).first()).toBeVisible()
  })

  test('relationship graph scrolls with one finger and zooms with two', async ({ page, context }) => {
    await page.goto('/analysis')
    const svg = page.locator('section[aria-label="Holding Relationships"] svg')
    await svg.scrollIntoViewIfNeeded()
    const cdp = await context.newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
    const zoom = () => svg.locator('> g').getAttribute('transform')
    const box = (await svg.boundingBox())!

    const scrolled = await page.evaluate(() => scrollY)
    await touch('touchStart', [[box.x + 20, box.y + 40]])
    for (let i = 1; i <= 10; i++) await touch('touchMove', [[box.x + 20, box.y + 40 + i * 15]])
    await touch('touchEnd', [])
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(scrolled)
    expect(await zoom()).toBeNull()

    const center = (await svg.boundingBox())!
    const [x, y] = [center.x + center.width / 2, center.y + center.height / 2]
    await touch('touchStart', [[x - 20, y], [x + 20, y]])
    for (let i = 1; i <= 5; i++) await touch('touchMove', [[x - 20 - i * 4, y], [x + 20 + i * 4, y]])
    await touch('touchEnd', [])
    await expect.poll(zoom).toContain('scale(')
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1)
  })

  test('journal calendar scrolls on vertical swipes and selects on sideways drags', async ({ page, context }) => {
    await page.goto('/journal')
    const calendar = page.locator('[data-calendar-date]')
    await calendar.first().waitFor()
    const cdp = await context.newCDPSession(page)
    const swipe = async (from: { x: number; y: number }, dx: number, dy: number) => {
      const point = (i: number) => [{ x: from.x + dx * i / 10, y: from.y + dy * i / 10, id: 0 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) })
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(i) })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const center = async (index: number) => {
      const box = (await calendar.nth(index).boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }

    const scrolled = await page.evaluate(() => scrollY)
    await swipe(await center(14), 0, -150)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scrolled)
    expect(new URL(page.url()).search).toBe('')

    const start = await center(7)
    const end = await center(9)
    await swipe(start, end.x - start.x, 0)
    await expect.poll(() => new URL(page.url()).search).not.toBe('')
  })

  test('tab bar navigates between workspace pages', async ({ page }) => {
    await page.goto('/dashboard')
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Journal' }).tap()
    await expect(page).toHaveURL(/\/journal$/)
  })
})
