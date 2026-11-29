import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const projectRoot = dirname(fileURLToPath(import.meta.url)).replace(/[\\/]scripts$/, '')
const viteCli = resolve(projectRoot, 'node_modules/vite/bin/vite.js')
const playwrightCli = resolve(projectRoot, 'node_modules/@playwright/test/cli.js')
const browserCache = resolve(projectRoot, 'node_modules/.cache/ms-playwright')
const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH || browserCache }
const server = spawn(process.execPath, [viteCli, 'preview', '--host', '127.0.0.1', '--strictPort'], {
  cwd: projectRoot,
  env,
  stdio: 'inherit',
})

function waitForExit(child) {
  return new Promise((resolveExit) => {
    child.once('exit', (code) => resolveExit(code ?? 1))
  })
}

async function main() {
  let ready = false
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (server.exitCode !== null) throw new Error('Vite preview server exited before it was ready')
    try {
      const response = await fetch('http://127.0.0.1:4173')
      if (response.ok) {
        ready = true
        break
      }
    } catch {
      await delay(250)
    }
  }
  if (!ready) throw new Error('Vite preview server did not become ready')

  const tests = spawn(process.execPath, [playwrightCli, 'test'], {
    cwd: projectRoot,
    env,
    stdio: 'inherit',
  })
  return waitForExit(tests)
}

try {
  process.exitCode = await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Browser tests failed')
  process.exitCode = 1
} finally {
  server.kill('SIGTERM')
  await Promise.race([waitForExit(server), delay(3000)])
}
