import { useMemo, useState, type ReactNode } from 'react'

import { EXPERT_REGISTRY, type ExpertRecord } from '../../../expert-registry.generated.js'
import { Modal } from '../ui/dialog.js'
import { ExpertPortrait } from '../ui/expert-avatar.js'
import { Icon } from '../ui/icons.js'
import { SegmentedControl } from '../ui/segmented-control.js'

const EXPERT_BY_ALIAS: ReadonlyMap<string, ExpertRecord> = new Map(
  EXPERT_REGISTRY.experts.map((expert) => [expert.alias, expert]),
)

function resolveTemplateExperts(expertsCopy: string): readonly ExpertRecord[] {
  return expertsCopy
    .split('·')
    .map((part) => EXPERT_BY_ALIAS.get(part.trim()))
    .filter((expert): expert is ExpertRecord => expert !== undefined)
}

export interface TaskTemplateEntry {
  readonly id: string
  readonly category: '市场调研' | '选品与竞品' | '合规与法务' | '内容本地化' | '供应链测算'
  readonly title: string
  readonly duration: string
  readonly experts: string
  readonly description: string
  readonly prompt: string
}

const TEMPLATE_CATEGORIES = ['全部', '市场调研', '选品与竞品', '合规与法务', '内容本地化', '供应链测算'] as const

type TemplateCategoryFilter = (typeof TEMPLATE_CATEGORIES)[number]

/** Stitch 2.7 (`app_04`) curated cross-border seller workflow templates. */
export const TASK_TEMPLATES: readonly TaskTemplateEntry[] = [
  {
    id: 'de-competitor-breakdown',
    category: '市场调研',
    title: '德国站竞品格局拆解',
    duration: '约 18 分钟',
    experts: '望野 · 听澜',
    description: '抓取类目前 20 名价格带、销量分布与核心差评聚类，生成可验收报告。',
    prompt: '帮我做德国站竞品格局拆解：抓取类目前 20 名价格带、销量分布与核心差评聚类，生成可验收报告。',
  },
  {
    id: 'eu-epr-weee-check',
    category: '合规与法务',
    title: 'EU EPR 与 WEEE 前置核查',
    duration: '约 10 分钟',
    experts: '律衡',
    description: '对照最新欧盟法规核查包装、电池与电子电器注册要求，输出整改清单。',
    prompt: '帮我做 EU EPR 与 WEEE 前置核查：对照最新欧盟法规核查包装、电池与电子电器注册要求，输出整改清单。',
  },
  {
    id: 'de-listing-manual-audit',
    category: '内容本地化',
    title: '德语 Listing 与说明书审校',
    duration: '约 12 分钟',
    experts: '译境',
    description: '将中文产品卖点改写为地道德语表达，并核对广告宣称是否符合本地规范。',
    prompt: '帮我做德语 Listing 与说明书审校：将中文产品卖点改写为地道德语表达，并核对广告宣称是否符合本地规范。',
  },
  {
    id: '90d-negative-review-triage',
    category: '选品与竞品',
    title: '90 天低星差评归因诊断',
    duration: '约 15 分钟',
    experts: '听澜',
    description: '按外观、结构、包装与物流维度聚类差评，给出工程与文案优先改进项。',
    prompt: '帮我做 90 天低星差评归因诊断：按外观、结构、包装与物流维度聚类差评，给出工程与文案优先改进项。',
  },
  {
    id: 'eu-warehouse-fob-calc',
    category: '供应链测算',
    title: '欧洲仓备货与 FOB 测算',
    duration: '约 18 分钟',
    experts: '知量',
    description: '结合近 60 天销量波动与海运周期，测算安全库存水位与资金占用。',
    prompt: '帮我做欧洲仓备货与 FOB 测算：结合近 60 天销量波动与海运周期，测算安全库存水位与资金占用。',
  },
  {
    id: 'tiktok-eu-creator-outreach',
    category: '市场调研',
    title: 'TikTok 欧洲区达人建联',
    duration: '约 12 分钟',
    experts: '望野 · 译境',
    description: '筛选匹配品类的垂类达人名单，生成多语种邀约 Brief 与寄样跟进邮件。',
    prompt: '帮我做 TikTok 欧洲区达人建联：筛选匹配品类的垂类达人名单，生成多语种邀约 Brief 与寄样跟进邮件。',
  },
]

/** Task templates modal (`app_04`) allowing category/keyword filtering before drafting a new task. */
export function TaskTemplatesModal({ open, onClose, onSelect }: {
  readonly open: boolean
  readonly onClose: () => void
  readonly onSelect: (prompt: string) => void
}): ReactNode {
  const [category, setCategory] = useState<TemplateCategoryFilter>('全部')
  const [query, setQuery] = useState('')

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return TASK_TEMPLATES.filter((entry) => {
      if (category !== '全部' && entry.category !== category) return false
      if (keyword === '') return true
      return entry.title.toLowerCase().includes(keyword)
        || entry.description.toLowerCase().includes(keyword)
        || entry.experts.toLowerCase().includes(keyword)
        || entry.category.toLowerCase().includes(keyword)
    })
  }, [category, query])

  if (!open) return null

  return <Modal onClose={onClose} label="任务模板库" className="task-templates-modal">
    <div className="task-templates-head">
      <div className="task-templates-head-copy">
        <span className="task-templates-breadcrumb">新任务 / 模板库</span>
        <h2>任务模板库</h2>
        <p className="task-templates-subtitle">选一个常见场景直接开始，或由你补充具体要求后交办专家</p>
      </div>
      <button type="button" className="task-templates-close" aria-label="关闭模板库" onClick={onClose}>
        <Icon name="close" size={14} />
      </button>
    </div>

    <div className="task-templates-toolbar">
      <label className="task-templates-search">
        <Icon name="search" size={14} />
        <input
          type="search"
          aria-label="搜索模板名称或专家"
          placeholder="搜索模板名称或专家"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <button type="button" className="sg-button" onClick={onClose}>空白新建任务</button>
    </div>

    <SegmentedControl
      className="task-templates-cats"
      roleMode="tablist"
      label="模板分类"
      value={category}
      onChange={setCategory}
      options={TEMPLATE_CATEGORIES.map((cat) => ({
        value: cat,
        label: cat === '全部' ? `全部 ${String(TASK_TEMPLATES.length)}` : cat,
      }))}
    />

    {filtered.length === 0
      ? <div className="task-templates-empty">
        <p>没有匹配的模板，换个关键词试试。</p>
        <button type="button" className="text-button" onClick={() => { setQuery(''); setCategory('全部') }}>清空筛选</button>
      </div>
      : <div className="task-templates-grid">
        {filtered.map((tpl) => <article key={tpl.id} className="task-template-card">
          <div className="task-template-meta">
            <span className="task-template-tag">{tpl.category}</span>
            <span className="task-template-time">{tpl.duration}</span>
          </div>
          <h3>{tpl.title}</h3>
          <p className="task-template-desc">{tpl.description}</p>
          <div className="task-template-foot">
            <span className="task-template-experts" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {resolveTemplateExperts(tpl.experts).map((expert) => (
                <ExpertPortrait key={expert.id} expertId={expert.id} alias={expert.alias} fallbackUrl={expert.avatar} size={24} />
              ))}
              <span>{tpl.experts}</span>
            </span>
            <button type="button" className="primary-button" onClick={() => onSelect(tpl.prompt)}>使用模板</button>
          </div>
        </article>)}
      </div>}
  </Modal>
}
