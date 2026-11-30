#!/usr/bin/env node
/**
 * 标准知识库启动器
 *  1. 检查 Node.js 版本
 *  2. 首次运行时自动安装依赖
 *  3. 自动寻找空闲端口（5173 起，被占用则顺延）
 *  4. 启动 VitePress 本地服务，并在服务就绪后自动打开浏览器
 */

import { createServer } from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const docsDir = path.join(root, 'docs')
const isWin = process.platform === 'win32'

const START_PORT = Number(process.env.KB_PORT || 5173)
const MAX_TRIES = 40
const WAIT_MS = 180_000

const useColor = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code) => (s) => (useColor ? `\u001b[${code}m${s}\u001b[0m` : s)
const green = paint(32)
const yellow = paint(33)
const red = paint(31)
const cyan = paint(36)
const dim = paint(2)

const line = (s = '') => console.log(s)

function setTitle(t) {
  if (isWin) process.stdout.write(`\u001b]0;${t}\u0007`)
  else process.stdout.write(`\u001b]0;${t}\u0007`)
}

function fail(msg, hint) {
  line()
  line(red('  ✖ ' + msg))
  if (hint) line(dim('    ' + hint))
  line()
  process.exit(1)
}

function banner() {
  line()
  line(cyan('  ┌──────────────────────────────────────────────┐'))
  line(cyan('  │') + '          标 准 知 识 库  ·  Standards KB     ' + cyan('│'))
  line(cyan('  └──────────────────────────────────────────────┘'))
  line()
}

/** 找一个没有被占用的端口 */
async function findFreePort(start, tries) {
  for (let i = 0; i < tries; i++) {
    const port = start + i
    const ok = await new Promise((resolve) => {
      const srv = createServer()
      srv.unref()
      srv.once('error', () => resolve(false))
      srv.once('listening', () => srv.close(() => resolve(true)))
      srv.listen(port, '127.0.0.1')
    })
    if (ok) return port
  }
  fail(`从 ${start} 起的 ${tries} 个端口都被占用了`, '请关闭其他程序，或设置环境变量 KB_PORT 指定端口')
}

function checkNode() {
  const major = Number(process.versions.node.split('.')[0])
  if (major < 18) {
    fail(`当前 Node.js 版本过低（${process.versions.node}），需要 18 或更高版本`,
         '请到 https://nodejs.org/zh-cn 下载并安装 LTS 版本')
  }
}

function npmCommand() {
  if (isWin) return { cmd: 'npm.cmd', args: [] }
  return { cmd: 'npm', args: [] }
}

/** 首次运行安装依赖 */
function ensureDeps() {
  const vitepressBin = path.join(root, 'node_modules', 'vitepress', 'bin', 'vitepress.js')
  if (existsSync(vitepressBin)) return vitepressBin

  line(yellow('  ⏳ 第一次运行，正在安装依赖（约 1～3 分钟，需要联网）…'))
  line(dim('     如果卡住不动，请检查网络；国内网络可先执行： npm config set registry https://registry.npmmirror.com'))
  line()

  const { cmd } = npmCommand()
  let res = spawnSync(cmd, ['install', '--no-audit', '--no-fund'], {
    cwd: root,
    stdio: 'inherit',
    shell: isWin
  })

  if (res.error || res.status !== 0) {
    line()
    line(yellow('  ⚠ 使用 npm 安装失败，尝试改用 pnpm / npx …'))
    const pnpm = spawnSync(isWin ? 'pnpm.cmd' : 'pnpm', ['install'], {
      cwd: root, stdio: 'inherit', shell: isWin
    })
    if (pnpm.error || pnpm.status !== 0) {
      fail('依赖安装失败',
           '请确认已安装 Node.js（含 npm），并检查网络连接后重试；详见 README.md')
    }
  }

  if (!existsSync(vitepressBin)) {
    fail('依赖安装完成但未找到 VitePress', '请删除 node_modules 文件夹后重试，或参见 README.md')
  }
  line()
  line(green('  ✔ 依赖安装完成'))
  line()
  return vitepressBin
}

/** 轮询直到本地服务可访问 */
function waitForServer(url, timeout) {
  const deadline = Date.now() + timeout
  return new Promise((resolve) => {
    const attempt = () => {
      const req = http.get(url, { timeout: 3000 }, (res) => {
        res.resume()
        resolve(true)
      })
      req.on('timeout', () => req.destroy())
      req.on('error', () => {
        if (Date.now() > deadline) return resolve(false)
        setTimeout(attempt, 400)
      })
    }
    attempt()
  })
}

function openBrowser(url) {
  try {
    if (isWin) {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsVerbatimArguments: false }).unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    }
    return true
  } catch {
    return false
  }
}

async function main() {
  setTitle('标准知识库')
  banner()
  checkNode()
  const vitepressBin = ensureDeps()

  const port = await findFreePort(START_PORT, MAX_TRIES)
  const url = `http://127.0.0.1:${port}/`

  if (port !== START_PORT) {
    line(yellow(`  ℹ 端口 ${START_PORT} 已被占用，自动改用 ${port}`))
  }

  line(cyan('  ▶ 正在启动本地服务…'))
  line()

  const child = spawn(
    process.execPath,
    [vitepressBin, 'dev', docsDir, '--port', String(port), '--host', '127.0.0.1'],
    { cwd: root, stdio: 'inherit', env: { ...process.env } }
  )

  const cleanup = () => {
    try { child.kill() } catch {}
  }
  process.on('SIGINT', () => { cleanup(); process.exit(0) })
  process.on('SIGTERM', () => { cleanup(); process.exit(0) })
  child.on('exit', (code) => process.exit(code ?? 0))

  const ready = await waitForServer(url, WAIT_MS)
  if (!ready) {
    line()
    line(red('  ✖ 服务启动超时'))
    line(dim('    请把窗口里的报错信息发给管理员；也可以手动在浏览器打开 ' + url))
    line()
    return
  }

  line()
  line(green('  ✔ 知识库已启动'))
  line()
  line('     网址：' + cyan(url))
  line(dim('     （浏览器已自动打开；若没有，请复制上面的网址到浏览器地址栏）'))
  line()
  line(dim('     关闭本窗口即可停止服务。'))
  line()
  if (!process.env.KB_NO_OPEN) openBrowser(url)
}

main().catch((err) => {
  line()
  line(red('  ✖ 启动失败：' + (err?.message || err)))
  line()
  process.exit(1)
})
