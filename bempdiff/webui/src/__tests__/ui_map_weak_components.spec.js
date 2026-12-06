// T08581~：UI 地图 v20261206-3 六个「弱覆盖」组件的渲染级验收。
// 目的：让 CompareBar / Launchpad / InsightPanel / InfoPanel / GuideOverlay / CostGateDialog
// 的功能点不再只靠 i18n 静态接线，而是真实挂载组件并断言控件存在、可交互。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { t } from '../lib/i18n'
import { state } from '../store'
import {
  GUIDE_SEEN_KEY, GUIDE_DONE_KEY, setGuideButtonVisible
} from '../lib/guide'
import CompareBar from '../components/CompareBar.vue'
import Launchpad from '../components/Launchpad.vue'
import InsightPanel from '../components/InsightPanel.vue'
import InfoPanel from '../components/InfoPanel.vue'
import GuideOverlay from '../components/GuideOverlay.vue'
import CostGateDialog from '../components/CostGateDialog.vue'

// 组件挂载时可能触发历史/会话/洞察加载；统一 mock 后端，避免真实网络与用例间串扰。
vi.mock('../api/client', () => {
  const ok = () => Promise.resolve({})
  return {
    api: new Proxy({}, {
      get: () => vi.fn(() => Promise.resolve({ items: [], total: 0 }))
    }),
    ok
  }
})

function byLabel(w, label) {
  return w.find(`[aria-label="${label}"]`)
}

beforeEach(() => {
  try { localStorage.clear() } catch (_) { /* jsdom 正常 */ }
  // jsdom 默认 1024px 会触发 AI 面板自动收起；放大视口保证面板内容渲染
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 })
  state.reviewCockpit = false
  setGuideButtonVisible(false)
  state.job = null
  state.busy = false
  state.busyText = ''
  state.oldPath = ''
  state.newPath = ''
  state.leftType = 'pkg'
  state.activeKey = null
  state.mobileTreeOpen = false
  state.mobileAiOpen = false
  state.treePanelCollapsed = false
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
  state.costGate = null
  state.reportMd = null
  state.reportCache = {}
  state.config = { aiEnabled: false }
  state.tabs = []
  state.reviewSummary = {}
})

describe('CompareBar（新版工作区单行比对栏）', () => {
  function mountBar() {
    return mount(CompareBar, {
      props: { onOpenConfig: () => {}, onOpenReport: () => {} }
    })
  }

  it('搜索框占位、清除与定位差异树按钮可用', async () => {
    const w = mountBar()
    const input = w.find('input[type="search"]')
    expect(input.exists()).toBe(true)
    expect(input.attributes('placeholder')).toBe(t('cb.searchPlaceholder'))
    await input.setValue('OrderService')
    await nextTick()
    const clear = byLabel(w, t('cb.clearSearch'))
    expect(clear.exists()).toBe(true)
    await clear.trigger('click')
    expect(input.element.value).toBe('')
    expect(byLabel(w, t('cb.focusTree')).exists()).toBe(true)
  })

  it('路径编辑收起、前进/后退/上一层与输入类型切换均渲染', async () => {
    const w = mountBar()
    // 展开路径编辑后，前进/后退/上一层/收起才渲染
    const expand = byLabel(w, t('cb.pathExpand'))
    if (expand.exists()) await expand.trigger('click')
    expect(byLabel(w, t('tb.back')).exists()).toBe(true)
    expect(byLabel(w, t('tb.forward')).exists()).toBe(true)
    expect(byLabel(w, t('tb.upBoth')).exists()).toBe(true)
    const pkg = byLabel(w, t('tb.typePkg'))
    const dir = byLabel(w, t('tb.typeDir'))
    expect(pkg.exists()).toBe(true)
    expect(dir.exists()).toBe(true)
    await dir.trigger('click')
    expect(state.leftType).toBe('folder')
  })

  it('比对/停止按钮与窄屏树、AI 抽屉入口存在', () => {
    const w = mountBar()
    expect(byLabel(w, t('cb.compareAria')).exists()).toBe(true)
    expect(byLabel(w, t('cb.treeDrawer')).exists()).toBe(true)
    expect(byLabel(w, t('cb.aiDrawer')).exists()).toBe(true)
    // 运行中只渲染「停止」按钮（与开始比对互斥）
    state.jobProgress = { status: 'RUNNING', progress: 10, message: '' }
    const w2 = mountBar()
    expect(byLabel(w2, t('cb.stopAria')).exists()).toBe(true)
    expect(byLabel(w2, t('cb.compareAria')).exists()).toBe(false)
    state.jobProgress = null
  })
})

describe('Launchpad（工作台启动页）', () => {
  it('新建比对、三个模板入口与收藏输入框', () => {
    const w = mount(Launchpad)
    expect(w.text()).toContain(t('lp.title'))
    expect(w.text()).toContain(t('lp.new'))
    expect(w.text()).toContain(t('lp.template.war'))
    expect(w.text()).toContain(t('lp.template.folder'))
    expect(w.text()).toContain(t('lp.template.config'))
    const fav = w.find(`input[placeholder="${t('lp.favoriteName')}"]`)
    expect(fav.exists()).toBe(true)
    expect(w.text()).toContain(t('lp.favorite'))
  })

  it('最近比对条目提供打开、移除、重新定位入口', () => {
    state.job = { jobId: 'j-1' }
    state.compareHistory = [{
      oldPath: 'D:/pkg/old.war', newPath: 'D:/pkg/new.war', leftType: 'pkg',
      timestamp: Date.now(), jobId: 'j-0'
    }]
    state.launchpadInvalid['D:/pkg/old.war\u0001D:/pkg/new.war'] = '原路径已失效'
    const w = mount(Launchpad)
    expect(byLabel(w, t('lp.remove')).exists()).toBe(true)
    expect(w.text()).toContain(t('lp.relocate'))
    expect(w.text()).toContain(t('lp.reopen'))
  })
})

describe('InsightPanel（智能分析面板）', () => {
  function seedInsights() {
    state.job = { jobId: 'j1', status: 'DONE' }
    state.insights = {
      apiCompat: {
        total: 2,
        truncated: false,
        items: [
          { id: 'a', className: 'com.x.A', member: 'm', signature: 'void m()', level: 'REMOVED_API' },
          { id: 'b', className: 'com.x.B', member: 'n', signature: 'void n()', level: 'SIGNATURE_CHANGED' }
        ]
      },
      impact: { total: 1, truncated: false, items: [{ id: 'a', className: 'com.x.A', risk: 'HIGH', reason: 'x', status: 'CHANGED' }] },
      reviewSummary: { reviewed: 0, total: 1 },
      astSummary: {}
    }
  }

  it('兼容性页：搜索、全部/不兼容/新增筛选与定位入口', async () => {
    seedInsights()
    state.insightTab = 'compat'
    const w = mount(InsightPanel)
    expect(w.find('input[data-test="insight-compat-search"]').exists()).toBe(true)
    expect(w.text()).toContain(t('in.filter.all'))
    expect(w.text()).toContain(t('in.filter.breaking'))
    expect(w.text()).toContain(t('in.filter.additive'))
    expect(w.text()).toContain(t('in.jump'))
    await w.findAll('button').find((b) => b.text() === t('in.filter.additive')).trigger('click')
    expect(w.text()).not.toContain('com.x.A')
    expect(w.text()).toContain(t('in.noCompat'))
  })

  it('影响分析页：风险等级筛选与定位入口', async () => {
    seedInsights()
    state.insightTab = 'impact'
    const w = mount(InsightPanel)
    expect(w.text()).toContain(t('in.risk.HIGH'))
    expect(w.text()).toContain(t('in.risk.MEDIUM'))
    expect(w.text()).toContain(t('in.jump'))
    expect(w.text()).toContain('com.x.A')
  })

  it('刷新与收起按钮存在，收起后显示展开条', async () => {
    const w = mount(InsightPanel)
    expect(byLabel(w, t('in.refresh')).exists()).toBe(true)
    const collapse = byLabel(w, t('info.collapse'))
    expect(collapse.exists()).toBe(true)
    await collapse.trigger('click')
    expect(state.aiPanelCollapsed).toBe(true)
    await w.vm.$nextTick()
    expect(w.find('.ai-collapsed-bar').exists()).toBe(true)
  })
})

describe('InfoPanel（文件信息 / 审计面板）', () => {
  it('单文件、全局汇总、破坏性、审计、控制台五个 tab 可切换', async () => {
    const w = mount(InfoPanel)
    for (const label of ['info.tab.file', 'info.tab.global', 'info.tab.break', 'info.tab.audit', 'info.tab.console']) {
      expect(w.text()).toContain(t(label))
    }
    const globalTab = w.findAll('button').find((b) => b.text() === t('info.tab.global'))
    await globalTab.trigger('click')
    expect(globalTab.classes()).toContain('active')
  })

  it('收起智能分析后显示展开条', async () => {
    const w = mount(InfoPanel)
    const collapse = byLabel(w, t('info.collapse'))
    expect(collapse.exists()).toBe(true)
    await collapse.trigger('click')
    expect(state.aiPanelCollapsed).toBe(true)
    await w.vm.$nextTick()
    expect(w.find('.ai-collapsed-bar').exists()).toBe(true)
  })
})

describe('GuideOverlay（功能引导）', () => {
  it('常驻引导按钮可打开浮层，展示上一步/自动播放/跳过/下一步', async () => {
    localStorage.setItem(GUIDE_SEEN_KEY, '1')
    localStorage.setItem(GUIDE_DONE_KEY, '1')
    setGuideButtonVisible(true)
    const w = mount(GuideOverlay, { attachTo: document.body })
    const fab = w.find('.guide-fab')
    expect(fab.exists()).toBe(true)
    await fab.trigger('click')
    expect(w.find(`[title="${t('guide.prev')}"]`).exists()).toBe(true)
    expect(w.find(`[title="${t('guide.autoplay')}"], [title="${t('guide.autoplayShort')}"]`).exists()).toBe(true)
    expect(w.find(`[title="${t('guide.skipTitle')}"]`).exists()).toBe(true)
    expect(w.text()).toContain(t('guide.next'))
    w.unmount()
  })

  it('自动播放可切换，跳过会关闭浮层并派发 settled', async () => {
    localStorage.setItem(GUIDE_SEEN_KEY, '1')
    localStorage.setItem(GUIDE_DONE_KEY, '1')
    setGuideButtonVisible(true)
    const w = mount(GuideOverlay, { attachTo: document.body })
    await w.find('.guide-fab').trigger('click')
    const auto = w.find(`[title="${t('guide.autoplay')}"], [title="${t('guide.autoplayShort')}"]`)
    expect(auto.exists()).toBe(true)
    await auto.trigger('click')
    expect(auto.classes()).toContain('active')
    await w.find(`[title="${t('guide.skipTitle')}"]`).trigger('click')
    expect(w.emitted('settled')).toBeTruthy()
    w.unmount()
  })
})

describe('CostGateDialog（AI 成本闸门）', () => {
  it('超过阈值时展示预估/阈值与合规说明，确认后关闭', async () => {
    state.costGate = { action: 'report', estimate: 1200, threshold: 500 }
    const w = mount(CostGateDialog)
    expect(w.text()).toContain(t('cost.title'))
    expect(w.text()).toContain(t('cost.chars', { n: (2400).toLocaleString() }))
    expect(w.text()).toContain(t('cost.compliance'))
    const buttons = w.findAll('button')
    expect(buttons.some((b) => b.text().includes(t('cost.confirm')))).toBe(true)
    expect(buttons.some((b) => b.text().includes(t('common.cancel')))).toBe(true)
    await buttons.find((b) => b.text().includes(t('cost.confirm'))).trigger('click')
    expect(state.costGate).toBe(null)
  })

  it('取消走 cancelCostGate 并关闭', async () => {
    state.costGate = { action: 'analyze', estimate: 900, threshold: 500 }
    const w = mount(CostGateDialog)
    await w.findAll('button').find((b) => b.text().includes(t('common.cancel'))).trigger('click')
    expect(state.costGate).toBe(null)
  })
})

