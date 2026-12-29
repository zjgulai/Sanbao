import { describe, expect, it } from 'vitest'
import { editContextMenuTemplate, sageMenuTemplate } from '../src/main/shell/app-menu.js'

const actions = { openSettings: () => {}, newTask: () => {}, openHelp: () => {} }
const labels = (items: ReadonlyArray<{ label?: string }>) => items.map(i => i.label)

describe('Sage application menu (ADR-0451 / ADR-0733 Loop 18)', () => {
  it('has the seven macOS top-level menus in Chinese, including 视图, 会话, and 帮助', () => {
    expect(labels(sageMenuTemplate(actions))).toEqual(['Sage', '文件', '编辑', '视图', '会话', '窗口', '帮助'])
  })
  it('exposes full screen under 视图, navigation/stop under 会话, and settings under Sage with ⌘,', () => {
    const t = sageMenuTemplate(actions)
    const view = t[3]!.submenu as Array<{ role?: string, label?: string, accelerator?: string }>
    expect(view.some(i => i.role === 'togglefullscreen' && i.label === '进入全屏')).toBe(true)
    expect(view.some(i => i.label === '切换侧边栏' && i.accelerator === 'CmdOrCtrl+\\')).toBe(true)
    expect(view.some(i => i.label === '全局搜索' && i.accelerator === 'CmdOrCtrl+K')).toBe(true)
    const session = t[4]!.submenu as Array<{ label?: string, accelerator?: string }>
    expect(session.some(i => i.label === '上一页' && i.accelerator === 'CmdOrCtrl+[')).toBe(true)
    expect(session.some(i => i.label === '下一页' && i.accelerator === 'CmdOrCtrl+]')).toBe(true)
    expect(session.some(i => i.label === '停止生成' && i.accelerator === 'CmdOrCtrl+.')).toBe(true)
    const sage = t[0]!.submenu as Array<{ accelerator?: string, label?: string }>
    expect(sage.find(i => i.label === '设置…')?.accelerator).toBe('CmdOrCtrl+,')
  })
  it('keeps developer tools out of the packaged menu and routes 帮助 to 帮助与诊断', () => {
    const all = JSON.stringify(sageMenuTemplate(actions))
    expect(all).not.toContain('toggleDevTools')
    expect(all).toContain('Sage 帮助与诊断')
  })
})

describe('right-click edit menu (桌面审计 F-005 / ADR-0733 Loop 18)', () => {
  const flags = { canUndo: true, canRedo: false, canCut: true, canCopy: true, canPaste: true, canDelete: true, canSelectAll: true, canEditRichly: false }
  it('offers the Chinese edit roles on an editable field and respects edit flags', () => {
    const t = editContextMenuTemplate({ isEditable: true, selectionText: '', editFlags: flags })
    expect(t.map(i => i.label).filter(Boolean)).toEqual(['撤销', '重做', '剪切', '复制', '粘贴', '全选'])
    expect(t.find(i => i.role === 'redo')?.enabled).toBe(false)
  })
  it('offers 复制, side-chat, and long-term memory on a text selection without Inspect when packaged, and nothing on empty space', () => {
    const selectionMenu = editContextMenuTemplate({ isEditable: false, selectionText: '一段文字', editFlags: flags })
    expect(selectionMenu.map(i => i.label)).toEqual(['复制', '在侧边抽屉追问此段', '存为长期记忆'])
    expect(selectionMenu.some(i => /inspect|检查元素/iu.test(i.label ?? ''))).toBe(false)
    expect(editContextMenuTemplate({ isEditable: false, selectionText: '  ', editFlags: flags })).toEqual([])
  })
})
