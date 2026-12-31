import { test, expect, _electron as electron } from '@playwright/test'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createFixture } from '../fixture'

function digest(path: string): string {
  return existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : 'absent'
}

test('Electron CDP: isolated real IPC apply is functional and leaves the real config untouched', async () => {
  const fixture = createFixture()
  fixture.addThread({ id: 'settled' })
  fixture.addThread({ id: 'running', state: 'running' })
  const realConfig = join(homedir(), '.codex', 'config.toml')
  const realBefore = digest(realConfig)
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    app = await electron.launch({
      args: ['.'],
      cwd: resolve('.'),
      env: {
        ...process.env,
        ...fixture.env,
        SWITCHBOARD_TEST_HIDDEN: '1',
      },
    })
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await expect(page.getByRole('heading', { name: 'Codex / ORCA 通道控制' })).toBeVisible()
    await expect(page.locator('.metric').nth(2).locator('.value')).toHaveText('2')
    expect(await page.evaluate(() => typeof (window as unknown as { require?: unknown }).require)).toBe('undefined')
    await page.getByRole('button', { name: '一键应用' }).click()
    await expect(page.locator('.notice').first()).toContainText('已切换到 custom')
    await expect(page.locator('.notice').first()).toContainText('跳过 1 条正在运行的线程')
    await expect(page.locator('.metric').nth(1).locator('.value')).toHaveText('1')
    await expect(page.locator('.metric').nth(2).locator('.value')).toHaveText('1')
    expect(readFileSync(fixture.configPath, 'utf8')).toContain('model_provider = "custom"')
    await page.getByRole('button', { name: '一键应用' }).click()
    await expect(page.locator('.notice').first()).toContainText('没有需要修改的项目')
    expect(errors).toEqual([])
    expect(digest(realConfig)).toBe(realBefore)
  } finally {
    if (app) await app.close()
    fixture.cleanup()
  }
})

test('Packaged Windows EXE: CDP smoke test uses the same isolated apply flow', async () => {
  const executablePath = resolve('release/win-unpacked/Codex ORCA Switchboard.exe')
  test.skip(process.platform !== 'win32' || !existsSync(executablePath), 'Packaged Windows executable is not available')
  const fixture = createFixture()
  fixture.addThread({ id: 'packaged-settled' })
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    app = await electron.launch({
      executablePath,
      args: [],
      env: { ...process.env, ...fixture.env, SWITCHBOARD_TEST_HIDDEN: '1' },
    })
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await expect(page.getByRole('heading', { name: 'Codex / ORCA 通道控制' })).toBeVisible()
    await page.getByRole('button', { name: '一键应用' }).click()
    await expect(page.locator('.notice').first()).toContainText('已切换到 custom')
    expect(readFileSync(fixture.configPath, 'utf8')).toContain('model_provider = "custom"')
    expect(errors).toEqual([])
  } finally {
    if (app) await app.close()
    fixture.cleanup()
  }
})

test('Packaged Windows EXE: CC Switch loopback HTTP routing works through the real UI and IPC', async () => {
  const executablePath = resolve('release/win-unpacked/Codex ORCA Switchboard.exe')
  test.skip(process.platform !== 'win32' || !existsSync(executablePath), 'Packaged Windows executable is not available')
  const fixture = createFixture()
  fixture.addThread({ id: 'packaged-loopback' })
  const listener = createServer((socket) => { socket.end() })
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined
  try {
    listener.listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const address = listener.address()
    if (!address || typeof address === 'string') throw new Error('Missing test listener address')
    const baseUrl = `http://127.0.0.1:${address.port}/v1`
    writeFileSync(fixture.configPath, readFileSync(fixture.configPath, 'utf8').replace('https://qcode.invalid/openai', baseUrl))
    app = await electron.launch({
      executablePath,
      args: [],
      env: { ...process.env, ...fixture.env, SWITCHBOARD_TEST_HIDDEN: '1' },
    })
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await expect(page.locator('#base-url')).toHaveValue(baseUrl)
    await page.getByRole('button', { name: '一键应用' }).click()
    await expect(page.locator('.notice').first()).toContainText('已切换到 custom')
    expect(readFileSync(fixture.configPath, 'utf8')).toContain(`base_url = "${baseUrl}"`)
    expect(errors).toEqual([])
  } finally {
    if (app) await app.close()
    fixture.cleanup()
    if (listener.listening) await new Promise<void>((resolve, reject) => listener.close((error) => { if (error) reject(error); else resolve() }))
  }
})
