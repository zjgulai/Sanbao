/**
 * 探针退出链：保证「必须执行的收尾」不被「可能失败的写入」挡住。
 *
 * 为什么独立成模块（2026-10-20 窗口探针泄漏票）：
 *
 * 四个窗口探针的 `finish()` 原来都把 `writeFileSync(1, …)` 直接放在退出链里：
 *
 *     writeFileSync(1, result)          // ← 管道对端消失时这里同步抛 EPIPE
 *     window.destroy()                  // ← 不执行
 *     app.quit() / app.exit()           // ← 不执行
 *
 * 父进程（vitest worker）被强杀后，探针的 stdout 管道对端消失。探针跑到 watchdog
 * 触发 `finish()` 时，第一步写就 EPIPE，于是 `window.destroy()` 与退出全部跳过，
 * Electron 主进程留在 NSApplication run loop，`ppid` 变 1，成为孤儿。
 *
 * 实测（同一票，两臂判别）：断管道后 experts probe 在 watchdog 55s 之后仍存活
 * >10 分钟，`S` 状态、0.0% CPU、fd1/fd2 对端已消失；对照臂 0 孤儿。
 *
 * 设计约束：**退出路径不得依赖任何 I/O。** 写结果失败要把失败记进结果，
 * 但销毁窗口与退出必须无条件执行。这不是「加个 try/catch 就完了」——
 * 若把 destroy 也放进同一个 try，一处失败仍会吞掉后面的退出。
 *
 * 为什么放在 test/support 且是 .mjs：探针以 Electron 主进程直接跑 .mjs，
 * 不经 tsc；同时 `probe-exit.spec.ts` 直接 import 本文件，让反向自测
 * 检的正是探针实际走的这条路（P-74：判据的执行路径与验证路径必须同一）。
 */

/**
 * @param {object} steps
 * @param {() => void} [steps.writeStdout] 写结果到 stdout；允许抛（管道可能已断）
 * @param {() => void} [steps.writeFiles]  写结果文件；允许抛（磁盘可能不可写）
 * @param {() => void} [steps.destroy]     销毁窗口；**不允许**抛后阻断退出
 * @param {(code: number) => void} steps.exit 退出；必须被调用
 * @param {number} [steps.code]            退出码
 * @returns {{ failures: string[] }} 写失败的描述。**退出一定发生**，即使 failures 非空。
 */
export function exitProbe({ writeStdout, writeFiles, destroy, exit, code = 0 }) {
  const failures = []
  // 写结果：失败要记录，但不能挡住收尾。分开调用，一处失败不影响另一处。
  for (const [name, step] of [['stdout', writeStdout], ['files', writeFiles]]) {
    if (typeof step !== 'function') continue
    try {
      step()
    } catch (error) {
      failures.push(`${name}: ${String(error?.code ?? error?.name ?? 'Error')}`)
    }
  }
  // 收尾：任何一个失败都不能阻止 exit。
  try {
    if (typeof destroy === 'function') destroy()
  } catch {
    // 窗口可能已被销毁；这不是退出失败。
  }
  // 最后一件事永远是退出。它自己失败则无从挽回，但调用点已尽力。
  try {
    exit(code)
  } catch {
    // Electron 未初始化时 app.exit 不可用；调用方（process.exit）兜底。
  }
  return { failures }
}

/**
 * 让探针的 stdio 在被父进程断开时仍能退出。
 *
 * 观测（2026-10-21，两轮不同源码版本的串行对照；**不是同源的严格 A/B**，
 * 因为两轮的探针摘要与旗标未同时记录，见票据的降级说明）：
 *
 * | 条件 | stdout-only 臂耗时 | 结果 |
 * |---|---|---|
 * | 挂监听   |   6150ms | code=0 正常退出 |
 * | 不挂监听 | 120030ms | 父侧 SIGKILL，未退出 |
 *
 * 机制（每条都有出处，不含训练记忆）：
 * 1. `writeFileSync(1, …)` 抛的是**同步** EPIPE——已被 exitProbe 接住。
 * 2. `child.stdout.pipe(process.stdout)`（src/main/runtime/host-process.ts:198）在目的流被
 *    destroy 后，会触发**异步** `'error'`。
 * 3. **`pipe()` 确实会注册内部 error 监听**（仓内 pinned Electron Framework 内嵌
 *    `node:internal/streams/readable`：`prependListener(dest, 'error', onerror)`）。
 *    但 onerror 先 unpipe、移除自身；dest 无**剩余**监听时 `errorOrDestroy` / 重新
 *    emit，内嵌 `events.js` 在无 'error' 监听时 throw。所以它不负责「应用已处理」。
 * 4. Electron runtime **自带**默认 `uncaughtException` handler（内嵌
 *    `browser_init.js`）：`listenerCount('uncaughtException') > 1` 时什么都不做，
 *    否则 `dialog.showErrorBox("A JavaScript error occurred in the main process", …)`。
 *    它弹框但**不负责退出**。
 *
 * 所以这不是「观测」而是**修复**：探针的 stdio 断了，探针仍应退出。
 *
 * **它确实改变了错误处理路径，必须如实说**：注册 'error' 监听后，该事件不再走
 * Electron 默认 handler 的 `showErrorBox`，也就不会再有那个同步模态框。这不是
 * 「不 swallow」——监听器本身不重抛，它就是让这条错误从「未处理」变成「已处理」。
 * 这是有意的行为改变，不是纯观测。
 *
 * @param {{ onError?: (stream: 'stdout' | 'stderr', code: string) => void }} [options]
 * @returns {() => void} 卸载函数（测试用）
 */
export function guardProbeStdio({ onError } = {}) {
  const removers = []
  for (const name of ['stdout', 'stderr']) {
    const stream = process[name]
    if (stream === undefined || typeof stream.on !== 'function') continue
    const handler = (error) => {
      try {
        onError?.(name, String(error?.code ?? 'unknown'))
      } catch {
        // 记录本身失败不影响退出。
      }
    }
    stream.on('error', handler)
    removers.push(() => { try { stream.off('error', handler) } catch { /* 已移除 */ } })
  }
  return () => { for (const remove of removers) remove() }
}
