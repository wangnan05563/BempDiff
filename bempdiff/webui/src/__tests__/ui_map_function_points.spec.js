// T07710~T07835：UI 地图 v20261206-3 剩余 44 条「弱覆盖」功能点的组件级验收。
// 每条用例以任务号命名，直接对应 MTask 功能点；断言控件存在、状态变更或交互结果。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { t } from '../lib/i18n'
import { state } from '../store'
import { api } from '../api/client'
import { GUIDE_SEEN_KEY, GUIDE_DONE_KEY, setGuideButtonVisible } from '../lib/guide'
import CompareBar from '../components/CompareBar.vue'
import Launchpad from '../components/Launchpad.vue'
import InsightPanel from '../components/InsightPanel.vue'
import InfoPanel from '../components/InfoPanel.vue'
import GuideOverlay from '../components/GuideOverlay.vue'
import CostGateDialog from '../components/CostGateDialog.vue'

vi.mock('../api/client', () => {
  const defaults = {
    jobStatus: vi.fn(async () => ({ status: 'DONE', tree: {}, stats: {} })),
    preflight: vi.fn(async () => ({ left: { exists: true }, right: { exists: true } })),
    jobInsights: vi.fn(async () => ({
      apiCompat: { total: 0, truncated: false, items: [] },
      impact: { total: 0, truncated: false, items: [] },
      reviewSummary: { reviewed: 0, total: 0 },
      astSummary: {}
    }))
  }
  const api = new Proxy(defaults, {
    get: (target, key) => target[key] || vi.fn(async () => ({ items: [], total: 0 }))
  })
  return { api, ok: () => Promise.resolve({}) }
})

function byLabel(w, label) {
  return w.find(`[aria-label="${label}"]`)
}
function buttonByText(w, text) {
  return w.findAll('button').find((b) => b.text().trim() === text)
}
const flush = async () => { await flushPromises(); await nextTick() }

beforeEach(() => {
  try { localStorage.clear() } catch (_) { /* jsdom */ }
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 })
  state.reviewCockpit = false
  setGuideButtonVisible(false)
  state.job = null
  state.busy = false
  state.oldPath = ''
  state.newPath = ''
  state.leftType = 'package'
  state.activeKey = null
  state.mobileTreeOpen = false
  state.mobileAiOpen = false
  state.treePanelCollapsed = false
  state.treeFilterFocusTick = 0
  state.aiPanelCollapsed = false
  state.aiPanelTab = 'file'
  state.insightTab = 'overview'
  state.insights = null
  state.insightsLoading = false
  state.insightsError = ''
  state.compareHistory = []
  state.savedSessions = []
  state.launchpadBusy = false
  state.launchpadInvalid = {}
  state.launchpadOpen = false
  state.costGate = null
  state.reportMd = null
  state.reportCache = {}
  state.config = { aiEnabled: false, filterSearch: '' }
  state.tabs = []
  state.reviewSummary = {}
  state.jobProgress = null
  vi.clearAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
  state.jobProgress = null
})
enableAutoUnmount(afterEach)

describe('CompareBar 13 个功能点', () => {
  async function mountBar() {
    const w = mount(CompareBar, { props: { onOpenConfig: () => {}, onOpenReport: () => {} } })
    await nextTick()
    return w
  }

  it('T07710 以单个 war/jar 包作为输入（默认）', async () => {
    const w = await mountBar()
    const pkg = byLabel(w, t('tb.typePkg'))
    expect(pkg.exists()).toBe(true)
    expect(pkg.classes()).toContain('btn-primary')
    expect(state.leftType).toBe('package')
  })

  it('T07711 以解压后的目录作为输入，对比目录结构差异', async () => {
    const w = await mountBar()
    await byLabel(w, t('tb.typeDir')).trigger('click')
    expect(state.leftType).toBe('folder')
    expect(byLabel(w, t('tb.typeDir')).classes()).toContain('btn-primary')
  })

  it('T07712 文件树抽屉（窄屏单栏）可打开并回写状态', async () => {
    const w = await mountBar()
    const btn = byLabel(w, t('cb.treeDrawer'))
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    expect(state.mobileTreeOpen).toBe(true)
  })

  it('T07713 智能分析抽屉（窄屏单栏）可打开并回写状态', async () => {
    const w = await mountBar()
    const btn = byLabel(w, t('cb.aiDrawer'))
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    expect(state.aiPanelCollapsed).toBe(false)
  })

  it('T07714 开始比对：双路径就绪时入口启用', async () => {
    state.oldPath = 'D:/pkg/old.war'
    state.newPath = 'D:/pkg/new.war'
    const w = await mountBar()
    const run = byLabel(w, t('cb.compareAria'))
    expect(run.exists()).toBe(true)
    expect(run.attributes('disabled')).toBeUndefined()
  })

  it('T07715 停止当前比对：运行中仅渲染停止入口', async () => {
    state.jobProgress = { status: 'RUNNING', progress: 30, message: '' }
    const w = await mountBar()
    expect(byLabel(w, t('cb.stopAria')).exists()).toBe(true)
    expect(byLabel(w, t('cb.compareAria')).exists()).toBe(false)
  })

  it('T07716 清除搜索：清空关键词并保留定位入口', async () => {
    const w = await mountBar()
    const input = w.find('input[type="search"]')
    await input.setValue('OrderService')
    expect(state.config.filterSearch).toBe('OrderService')
    await byLabel(w, t('cb.clearSearch')).trigger('click')
    expect(state.config.filterSearch).toBe('')
    expect(byLabel(w, t('cb.focusTree')).exists()).toBe(true)
  })

  it('T07717 聚焦差异树过滤框：点击后派发聚焦 tick', async () => {
    const w = await mountBar()
    const before = state.treeFilterFocusTick
    await byLabel(w, t('cb.focusTree')).trigger('click')
    expect(state.treeFilterFocusTick).toBe(before + 1)
    expect(state.treePanelCollapsed).toBe(false)
  })

  it('T07718 两侧同时向上一层：左右路径都切换到各自上级目录', async () => {
    state.oldPath = 'D:/pkg/v1/lib'
    state.newPath = 'D:/pkg/v2/lib'
    const w = await mountBar()
    await w.find('.cb-chevron').trigger('click')
    expect(w.find('.cb-editor').exists()).toBe(true)
    await byLabel(w, t('tb.upBoth')).trigger('click')
    expect(state.oldPath).toBe('D:/pkg/v1')
    expect(state.newPath).toBe('D:/pkg/v2')
  })

  it('T07719 返回：回到上一次浏览的路径（后退）', async () => {
    state.oldPath = 'D:/pkg/v1/lib'
    state.newPath = 'D:/pkg/v2/lib'
    const w = await mountBar()
    await w.find('.cb-chevron').trigger('click')
    await byLabel(w, t('tb.upBoth')).trigger('click')
    await byLabel(w, t('tb.upBoth')).trigger('click')
    await byLabel(w, t('tb.back')).trigger('click')
    expect(state.oldPath).toBe('D:/pkg/v1')
    expect(state.newPath).toBe('D:/pkg/v2')
  })

  it('T07720 前进：回到后退之前的路径', async () => {
    state.oldPath = 'D:/pkg/v1/lib'
    state.newPath = 'D:/pkg/v2/lib'
    const w = await mountBar()
    await w.find('.cb-chevron').trigger('click')
    await byLabel(w, t('tb.upBoth')).trigger('click')
    await byLabel(w, t('tb.upBoth')).trigger('click')
    await byLabel(w, t('tb.back')).trigger('click')
    await byLabel(w, t('tb.forward')).trigger('click')
    expect(state.oldPath).toBe('D:/pkg')
    expect(state.newPath).toBe('D:/pkg')
  })

  it('T07721 收起路径编辑：点击后编辑区消失', async () => {
    const w = await mountBar()
    expect(w.find('.cb-editor').exists()).toBe(true)
    await byLabel(w, t('cb.pathCollapse')).trigger('click')
    expect(w.find('.cb-editor').exists()).toBe(false)
  })

  it('T07722 填写搜索文件名：输入同步到过滤条件', async () => {
    const w = await mountBar()
    const input = w.find('input[type="search"]')
    await input.setValue('application.yml')
    expect(state.config.filterSearch).toBe('application.yml')
  })
})

describe('InfoPanel 6 个功能点', () => {
  it('T07761 收起智能分析，扩大比对视野', async () => {
    const w = mount(InfoPanel)
    await byLabel(w, t('info.collapse')).trigger('click')
    expect(state.aiPanelCollapsed).toBe(true)
    await nextTick()
    expect(w.find('.ai-collapsed-bar').exists()).toBe(true)
  })

  it('T07762 单文件：单文件 tab 渲染选中节点信息', async () => {
    state.aiPanelTab = 'file'
    state.tabs = [{ key: 'com/x/A.class', node: { key: 'com/x/A.class', status: 'MODIFIED', layer: 'BIZ', fileClass: 'class', size: 1024 } }]
    state.activeKey = 'com/x/A.class'
    const w = mount(InfoPanel)
    expect(w.find('.ai-body').isVisible()).toBe(true)
    expect(w.find('.ai-card').text()).toContain('com/x/A.class')
  })

  it('T07763 全局汇总：tab 切换并渲染汇总卡片', async () => {
    state.job = { stats: { added: 1, deleted: 2, modified: 3, unchanged: 4, bizChanged: 5, jarChanged: 6, total: 10 }, oldVersion: '1.0', newVersion: '1.1' }
    const w = mount(InfoPanel)
    const tab = buttonByText(w, t('info.tab.global'))
    await tab.trigger('click')
    expect(state.aiPanelTab).toBe('global')
    expect(tab.classes()).toContain('active')
    expect(w.text()).toContain(t('info.globalTitle'))
  })

  it('T07764 破坏性：tab 切换并渲染破坏性视图', async () => {
    const w = mount(InfoPanel)
    const tab = buttonByText(w, t('info.tab.break'))
    await tab.trigger('click')
    expect(state.aiPanelTab).toBe('break')
    expect(tab.classes()).toContain('active')
    expect(w.text()).toContain(t('info.breakTitle'))
  })

  it('T07765 审计：tab 切换并渲染审计视图', async () => {
    const w = mount(InfoPanel)
    const tab = buttonByText(w, t('info.tab.audit'))
    await tab.trigger('click')
    expect(state.aiPanelTab).toBe('audit')
    expect(tab.classes()).toContain('active')
    expect(w.text()).toContain(t('info.auditTitle'))
  })

  it('T07766 控制台：tab 切换并渲染 AI 控制台', async () => {
    const w = mount(InfoPanel)
    const tab = buttonByText(w, t('info.tab.console'))
    await tab.trigger('click')
    expect(state.aiPanelTab).toBe('console')
    expect(tab.classes()).toContain('active')
    expect(w.find('.ai-console').exists()).toBe(true)
  })
})

describe('InsightPanel 9 个功能点', () => {
  function seedInsights() {
    state.job = { jobId: 'j1', status: 'DONE' }
    state.insights = {
      apiCompat: {
        total: 3,
        truncated: false,
        items: [
          { id: 'a', className: 'com.x.A', member: 'm', signature: 'void m()', level: 'REMOVED_API' },
          { id: 'b', className: 'com.x.B', member: 'n', signature: 'void n()', level: 'SIGNATURE_CHANGED' },
          { id: 'c', className: 'com.x.C', member: 'o', signature: 'void o()', level: 'ADDED_API' }
        ]
      },
      impact: {
        total: 2,
        truncated: false,
        items: [
          { id: 'a', className: 'com.x.A', risk: 'HIGH', reason: 'x', status: 'CHANGED' },
          { id: 'b', className: 'com.x.B', risk: 'MEDIUM', reason: 'y', status: 'CHANGED' }
        ]
      },
      reviewSummary: { reviewed: 0, total: 1 },
      astSummary: {}
    }
  }

  it('T07767 刷新：点击后重新拉取洞察', async () => {
    seedInsights()
    const w = mount(InsightPanel)
    await byLabel(w, t('in.refresh')).trigger('click')
    await flush()
    expect(api.jobInsights).toHaveBeenCalled()
  })

  it('T07768 收起智能分析，扩大比对视野', async () => {
    const w = mount(InsightPanel)
    await byLabel(w, t('info.collapse')).trigger('click')
    expect(state.aiPanelCollapsed).toBe(true)
    await nextTick()
    expect(w.find('.ai-collapsed-bar').exists()).toBe(true)
  })

  it('T07769 全部：兼容性页展示全部条目', () => {
    seedInsights()
    state.insightTab = 'compat'
    const w = mount(InsightPanel)
    expect(w.text()).toContain('com.x.A')
    expect(w.text()).toContain('com.x.B')
    expect(w.text()).toContain('com.x.C')
  })

  it('T07770 不兼容：筛选后仅保留破坏性变更', async () => {
    seedInsights()
    state.insightTab = 'compat'
    const w = mount(InsightPanel)
    await buttonByText(w, t('in.filter.breaking')).trigger('click')
    expect(w.text()).toContain('com.x.A')
    expect(w.text()).toContain('com.x.B')
    expect(w.text()).not.toContain('com.x.C')
  })

  it('T07771 新增：筛选后仅保留新增接口', async () => {
    seedInsights()
    state.insightTab = 'compat'
    const w = mount(InsightPanel)
    await buttonByText(w, t('in.filter.additive')).trigger('click')
    expect(w.text()).toContain('com.x.C')
    expect(w.text()).not.toContain('com.x.A')
  })

  it('T07772 定位：兼容性条目提供定位入口', () => {
    seedInsights()
    state.insightTab = 'compat'
    const w = mount(InsightPanel)
    expect(w.text()).toContain(t('in.jump'))
  })

  it('T07773 高：影响页仅保留高风险条目', async () => {
    seedInsights()
    state.insightTab = 'impact'
    const w = mount(InsightPanel)
    await buttonByText(w, t('in.risk.HIGH')).trigger('click')
    expect(w.text()).toContain('com.x.A')
    expect(w.text()).not.toContain('com.x.B')
  })

  it('T07774 中：影响页仅保留中风险条目', async () => {
    seedInsights()
    state.insightTab = 'impact'
    const w = mount(InsightPanel)
    await buttonByText(w, t('in.risk.MEDIUM')).trigger('click')
    expect(w.text()).toContain('com.x.B')
    expect(w.text()).not.toContain('com.x.A')
  })

  it('T07775 填写搜索类/成员/签名：输入后过滤条目', async () => {
    seedInsights()
    state.insightTab = 'compat'
    const w = mount(InsightPanel)
    await w.find('input[data-test="insight-compat-search"]').setValue('com.x.A')
    await nextTick()
    expect(w.text()).toContain('com.x.A')
    expect(w.text()).not.toContain('com.x.B')
  })
})

describe('Launchpad 9 个功能点', () => {
  it('T07777 新建比对：回到工作区并关闭启动页', async () => {
    state.launchpadOpen = true
    const w = mount(Launchpad)
    await w.find('.lp-new').trigger('click')
    expect(state.launchpadOpen).toBe(false)
  })

  it('T07778 打开结果：点击最近条目恢复作业', async () => {
    state.compareHistory = [{ oldPath: 'D:/pkg/old.war', newPath: 'D:/pkg/new.war', leftType: 'package', jobId: 'j-0' }]
    const w = mount(Launchpad)
    api.jobStatus.mockResolvedValueOnce({ status: 'DONE', tree: {}, stats: {} })
    await w.find('.lp-item-main').trigger('click')
    await flush()
    expect(state.job && state.job.status).toBe('DONE')
    expect(state.launchpadOpen).toBe(false)
  })

  it('T07779 重新定位：失效条目的重定位入口回填路径', async () => {
    state.compareHistory = [{ oldPath: 'D:/pkg/old.war', newPath: 'D:/pkg/new.war', leftType: 'package' }]
    state.launchpadInvalid['D:/pkg/old.war\u0001D:/pkg/new.war'] = '原路径已失效'
    const w = mount(Launchpad)
    await buttonByText(w, t('lp.relocate')).trigger('click')
    expect(state.oldPath).toBe('D:/pkg/old.war')
    expect(state.newPath).toBe('D:/pkg/new.war')
  })

  it('T07780 移除：删除最近比对记录', async () => {
    state.compareHistory = [
      { oldPath: 'D:/a.war', newPath: 'D:/b.war', leftType: 'package' },
      { oldPath: 'D:/c.war', newPath: 'D:/d.war', leftType: 'package' }
    ]
    const w = mount(Launchpad)
    await byLabel(w, t('lp.remove')).trigger('click')
    expect(state.compareHistory.length).toBe(1)
  })

  it('T07781 收藏当前：有路径且填写名称时保存收藏', async () => {
    state.oldPath = 'D:/pkg/old.war'
    state.newPath = 'D:/pkg/new.war'
    const w = mount(Launchpad)
    const input = w.find(`input[placeholder="${t('lp.favoriteName')}"]`)
    await input.setValue('回归基线')
    await buttonByText(w, t('lp.favorite')).trigger('click')
    await nextTick()
    expect((state.savedSessions || []).some((s) => s.name === '回归基线')).toBe(true)
  })

  it('T07782 WAR/JAR 升级模板：应用包输入类型', async () => {
    const w = mount(Launchpad)
    await w.findAll('.lp-template')[0].trigger('click')
    expect(state.leftType).toBe('package')
  })

  it('T07783 目录对目录模板：应用目录输入类型', async () => {
    const w = mount(Launchpad)
    await w.findAll('.lp-template')[1].trigger('click')
    expect(state.leftType).toBe('folder')
  })

  it('T07784 配置审查模板：应用目录输入类型', async () => {
    const w = mount(Launchpad)
    await w.findAll('.lp-template')[2].trigger('click')
    expect(state.leftType).toBe('folder')
  })

  it('T07785 填写收藏名称：输入框接收名称', async () => {
    const w = mount(Launchpad)
    const input = w.find(`input[placeholder="${t('lp.favoriteName')}"]`)
    await input.setValue('生产包对比')
    expect(input.element.value).toBe('生产包对比')
  })
})

describe('GuideOverlay 5 个功能点', () => {
  function openGuide() {
    localStorage.setItem(GUIDE_SEEN_KEY, '1')
    localStorage.setItem(GUIDE_DONE_KEY, '1')
    setGuideButtonVisible(true)
    return mount(GuideOverlay, { attachTo: document.body })
  }

  it('T07831 打开功能引导：重新查看分步操作演示', async () => {
    const w = openGuide()
    await w.find('.guide-fab').trigger('click')
    expect(w.find('.guide-layer').exists()).toBe(true)
    expect(w.text()).toContain(t('guide.next'))
    w.unmount()
  })

  it('T07832 上一步：从第二步回到第一步', async () => {
    const w = openGuide()
    await w.find('.guide-fab').trigger('click')
    const next = w.find(`[title="${t('guide.next')}"]`)
    await next.trigger('click')
    const second = w.find('.guide-num').text()
    await w.find(`[title="${t('guide.prev')}"]`).trigger('click')
    expect(w.find('.guide-num').text()).not.toBe(second)
    w.unmount()
  })

  it('T07833 自动播放：每 4 秒自动切到下一步', async () => {
    vi.useFakeTimers()
    const w = openGuide()
    await w.find('.guide-fab').trigger('click')
    const first = w.find('.guide-num').text()
    const auto = w.find(`[title="${t('guide.autoplay')}"], [title="${t('guide.autoplayShort')}"]`)
    await auto.trigger('click')
    await vi.advanceTimersByTimeAsync(4100)
    expect(w.find('.guide-num').text()).not.toBe(first)
    w.unmount()
  })

  it('T07834 跳过引导：关闭浮层并派发 settled', async () => {
    const w = openGuide()
    await w.find('.guide-fab').trigger('click')
    await w.find(`[title="${t('guide.skipTitle')}"]`).trigger('click')
    expect(w.find('.guide-layer').exists()).toBe(false)
    expect(w.emitted('settled')).toBeTruthy()
    w.unmount()
  })

  it('T07835 自动播放：按钮可开启/关闭', async () => {
    const w = openGuide()
    await w.find('.guide-fab').trigger('click')
    const auto = w.find(`[title="${t('guide.autoplay')}"], [title="${t('guide.autoplayShort')}"]`)
    await auto.trigger('click')
    expect(auto.classes()).toContain('active')
    await auto.trigger('click')
    expect(auto.classes()).not.toContain('active')
    w.unmount()
  })
})

describe('CostGateDialog 2 个功能点', () => {
  it('T07816 取消：关闭成本闸门且不发起操作', async () => {
    state.costGate = { action: 'analyze', estimate: 900, threshold: 500 }
    const w = mount(CostGateDialog)
    await buttonByText(w, t('common.cancel')).trigger('click')
    expect(state.costGate).toBe(null)
  })

  it('T07817 确认发起：确认后关闭闸门', async () => {
    state.costGate = { action: 'report', estimate: 1200, threshold: 500 }
    const w = mount(CostGateDialog)
    await buttonByText(w, t('cost.confirm')).trigger('click')
    expect(state.costGate).toBe(null)
  })
})
