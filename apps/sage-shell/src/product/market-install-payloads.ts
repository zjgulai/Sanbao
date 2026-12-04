/** BR-65 / RG03: first-party curated skill install payloads — the single home for
 *  market catalog bundle content. The renderer uses it for detail previews; main
 *  resolves `catalogRef` installs from this same table, so curated bytes never
 *  travel the wire. User-picked bundles go through `sources` admission instead. */

export interface MarketSkillInstallPayload {
  readonly id: string
  readonly displayName: string
  readonly version: string
  readonly files: readonly { readonly path: string, readonly content: string }[]
}

interface CuratedSkillSource {
  readonly displayName: string
  readonly summary: string
  readonly steps: readonly [string, string, string]
}

function curatedFiles(id: string, name: string, summary: string, steps: readonly [string, string, string]): MarketSkillInstallPayload['files'] {
  return [{
    path: 'SKILL.md',
    content: [
      '---',
      `name: ${id}`,
      `description: ${summary}`,
      '---',
      '',
      `# ${name}`,
      '',
      '## Workflow',
      `1. ${steps[0]}`,
      `2. ${steps[1]}`,
      `3. ${steps[2]}`,
      '',
    ].join('\n'),
  }]
}

function curated(id: string, source: CuratedSkillSource): MarketSkillInstallPayload {
  return { id, displayName: source.displayName, version: '1.0.0', files: curatedFiles(id, source.displayName, source.summary, source.steps) }
}

const CURATED_SOURCES: Readonly<Record<string, CuratedSkillSource>> = {
  'tech-diagram': {
    displayName: '技术图表生成',
    summary: '将技术思路与业务链路整理为清晰的 Mermaid 或结构化架构图。',
    steps: ['拆解实体边界与数据流向', '生成可复验的 Mermaid/SVG 结构定义', '核对节点标签与图例完整性'],
  },
  'data-analyst-q': {
    displayName: '智能小Q-数据分析',
    summary: '分析销售、广告与退货表格数据并组织可执行诊断报告。',
    steps: ['核查数据口径、缺失值与时间窗口', '提炼关键指标异动与帕累托归因', '输出分优先级整改动作与预期影响'],
  },
  'frontend-design': {
    displayName: '前端设计',
    summary: '构思高可读界面布局、响应式栅格与组件交互状态。',
    steps: ['明确任务主路径与信息层级', '定义正常/空态/加载/错误四态布局', '输出遵守语义设计变量的实现方案'],
  },
  'create-plan': {
    displayName: '创建计划',
    summary: '将复杂目标拆解为带验收判据与依赖顺序的分步执行计划。',
    steps: ['界定交付物与约束红线', '拆分互不重叠的可验证工作步骤', '标注关键风险与回退方案'],
  },
  'code-analysis': {
    displayName: '代码分析',
    summary: '梳理模块调用链、复杂度瓶颈与潜在边界缺陷。',
    steps: ['定位入口与核心数据结构', '追踪跨层调用链与错误处理边界', '给出最小改动优化建议与测试点'],
  },
  'frontend-expert': {
    displayName: '前端开发专家',
    summary: '基于严格类型与无障碍规范实现可维护的前端组件。',
    steps: ['核对组件入参契约与键盘焦点序', '消除冗余状态与重渲染抖动', '补齐关键交互分支断言'],
  },
  'debug-helper': {
    displayName: '调试助手',
    summary: '按复现、缩小范围、定位根因、回归验证四步排查故障。',
    steps: ['构造最小稳定复现条件', '对照日志与状态转换定位根因', '先写失败断言再实施根因修复'],
  },
  'image-to-excel': {
    displayName: '夸克｜图片转 Excel',
    summary: '从报价单或装箱单截图中提取行列结构并整理为标准 CSV/表格。',
    steps: ['识别表头字段与货币/单位列', '逐行核对数值对齐与合计校验', '输出带表头说明的标准表格文件'],
  },
  'doc-ocr-parse': {
    displayName: '夸克｜图文解析识别',
    summary: '解析长图、说明书与合规证书关键条目并输出结构化摘要。',
    steps: ['提取证书编号、有效期与适用标准', '归并多页正文与警示条款', '标注模糊或待人工复核字段'],
  },
  'db-operations': {
    displayName: 'DB操作',
    summary: '编写带执行计划说明、只读优先且可回滚的 SQL 查询与迁移方案。',
    steps: ['确认表结构、索引与查询过滤条件', '优先给出只读验证查询与边界估算', '如需变更必须附带幂等回滚脚本'],
  },
  'skill-audit': {
    displayName: 'SKILL 审查',
    summary: '审查本地 SKILL.md 的触发描述、步骤闭环与越权指令风险。',
    steps: ['校验 YAML frontmatter 必填字段与命名规范', '扫描提示注入、硬编码路径或凭据泄漏', '给出精简触发词与可操作性改进建议'],
  },
}

export const MARKET_SKILL_INSTALL_PAYLOADS: Readonly<Record<string, MarketSkillInstallPayload>> = {
  'deep-research': {
    id: 'deep-research',
    displayName: '深入研究',
    version: '1.0.0',
    files: [{
      path: 'SKILL.md',
      content: [
        '---',
        'name: deep-research',
        'description: 围绕研究主题收集资料，验证来源并进行交叉比对，整理为有引用支持的研究报告。',
        '---',
        '',
        '# Deep Research',
        '',
        '## Decision Tree',
        '',
        '```',
        'Research question',
        '├─ Define scope and evidence needs',
        '├─ Gather and cross-check sources',
        '└─ Synthesize findings with citations',
        '```',
        '',
        '## Report Template',
        '',
        '```',
        '# Research report',
        '',
        '## Question and scope',
        '## Findings and supporting evidence',
        '```',
        '',
      ].join('\n'),
    }],
  },
  ...Object.fromEntries(Object.entries(CURATED_SOURCES).map(([id, source]) => [id, curated(id, source)])),
}
