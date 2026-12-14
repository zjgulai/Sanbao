/**
 * 8-Category Chinese Self-Healing Connector Diagnostics Card (`SAGE-W3-03`, `ADR-0668`).
 *
 * Maps raw connector errors into 8 seller-friendly Chinese remediation playbooks with 1-click
 * re-check (`onRecheck`), sealing raw technical identifiers inside `data-tech-detail="true"`.
 */
import type { CSSProperties, ReactNode } from 'react'

export type ConnectorDiagnosticCategoryKey =
  | 'auth_expired'
  | 'runtime_missing'
  | 'corp_tls_intercept'
  | 'private_network_blocked'
  | 'service_overloaded'
  | 'circuit_breaker_open'
  | 'manifest_unreachable'
  | 'workspace_unauthorized'

export type ConnectorDiagnosticLabelZh =
  | '凭证过期或未授权'
  | '本地运行环境缺失'
  | '企业网络证书拦截'
  | '私网地址安全阻断'
  | '服务繁忙或队列已满'
  | '连续失败自动熔断'
  | '服务清单不可达'
  | '工作区范围未授权'

export interface ConnectorDiagnosticClassification {
  readonly categoryKey: ConnectorDiagnosticCategoryKey
  readonly categoryLabelZh: ConnectorDiagnosticLabelZh
  readonly summaryZh: string
  readonly remediationStepsZh: readonly string[]
  readonly rawCode: string
}

interface DiagnosticRule {
  readonly key: ConnectorDiagnosticCategoryKey
  readonly labelZh: ConnectorDiagnosticLabelZh
  readonly pattern: RegExp
  readonly summaryZh: string
  readonly stepsZh: readonly string[]
}

const DIAGNOSTIC_RULES: readonly DiagnosticRule[] = Object.freeze([
  {
    key: 'corp_tls_intercept',
    labelZh: '企业网络证书拦截',
    pattern: /cert|tls|ssl|self[-_]?signed|unable_to_verify_leaf_signature|pkix/iu,
    summaryZh: '当前网络网关替换了安全证书，导致加密握手被本地安全策略拦截。',
    stepsZh: [
      '确认公司防火墙或代理软件是否已将根证书安装至系统钥匙串。',
      '切换至直连网络或将目标服务域名加入企业网关白名单后重新检测。',
    ],
  },
  {
    key: 'private_network_blocked',
    labelZh: '私网地址安全阻断',
    pattern: /ssrf|private[-_]?ip|169\.254|loopback[-_]?refused|host[-_]?refused|scheme[-_]?refused/iu,
    summaryZh: '目标地址指向内网保留网段或非加密协议，已被零信任外发守卫自动阻断。',
    stepsZh: [
      '检查连接地址是否误填为局域网内网地址或未启用加密传输协议。',
      '改用正式公网安全域名后点击重新检测。',
    ],
  },
  {
    key: 'workspace_unauthorized',
    labelZh: '工作区范围未授权',
    pattern: /path[-_]?jail|outside[-_]?workspace|workspace[-_]?not[-_]?authorized|scope[-_]?denied|symlink/iu,
    summaryZh: '连接器尝试访问未授权的工作区目录或符号链接路径，已被目录边界守卫拦截。',
    stepsZh: [
      '在工作区设置中确认目标文件夹已完成显式接入授权。',
      '移除指向工作区外部的软链接路径后重新检测。',
    ],
  },
  {
    key: 'circuit_breaker_open',
    labelZh: '连续失败自动熔断',
    pattern: /circuit|breaker|tripped|consecutive[-_]?fail|fuse/iu,
    summaryZh: '该连接器近期连续多次响应异常，系统已自动开启冷却熔断保护以防拖慢对话。',
    stepsZh: [
      '确认远端数据服务已恢复正常响应。',
      '点击下方「重新检测连接」手动发起探针以解除熔断状态。',
    ],
  },
  {
    key: 'runtime_missing',
    labelZh: '本地运行环境缺失',
    pattern: /enoent|command[-_]?not[-_]?found|runtime[-_]?missing|uvx|npx|node[-_]?missing|spawn/iu,
    summaryZh: '本机未找到启动该本地连接器所需的运行程序或脚本路径。',
    stepsZh: [
      '核对本机是否已安装对应的命令行运行工具且路径有效。',
      '若无需本地进程，建议改用官方云端直连预设模板。',
    ],
  },
  {
    key: 'auth_expired',
    labelZh: '凭证过期或未授权',
    pattern: /\b401\b|\b403\b|unauthori[sz]ed|reauth|oauth|token[-_]?expired|credential|forbidden|auth[-_]?fail/iu,
    summaryZh: '当前店铺或数据服务授权令牌已过期、被吊销或尚未完成登录绑定。',
    stepsZh: [
      '打开连接器编辑面板，重新发起账号授权或更新访问密钥。',
      '保存新凭据后点击「重新检测连接」核验账号状态。',
    ],
  },
  {
    key: 'service_overloaded',
    labelZh: '服务繁忙或队列已满',
    pattern: /\b429\b|\b502\b|\b503\b|\b504\b|rate[-_]?limit|queue[-_]?full|overload|etimedout|timeout|busy/iu,
    summaryZh: '远端数据服务当前请求排队较满或触发限流保护，暂时未能及时响应。',
    stepsZh: [
      '稍候片刻避开并发高峰，无需修改现有连接配置。',
      '点击「重新检测连接」确认服务恢复情况。',
    ],
  },
  {
    key: 'manifest_unreachable',
    labelZh: '服务清单不可达',
    pattern: /\b404\b|econnrefused|enotfound|manifest|unreachable|discovery|endpoint/iu,
    summaryZh: '无法从目标地址读取服务能力清单，域名可能拼写有误或服务尚未上线。',
    stepsZh: [
      '核对服务地址域名与路径后缀是否完整准确。',
      '确认网络连通后点击「重新检测连接」。',
    ],
  },
])

export const CONNECTOR_DIAGNOSTIC_CATEGORIES: readonly ConnectorDiagnosticLabelZh[] = Object.freeze(
  DIAGNOSTIC_RULES.map((r) => r.labelZh),
)

export function classifyConnectorDiagnostic(errorCodeOrMessage: string): ConnectorDiagnosticClassification {
  const raw = errorCodeOrMessage.trim() || 'unknown-connector-error'
  const matched = DIAGNOSTIC_RULES.find((rule) => rule.pattern.test(raw)) ?? DIAGNOSTIC_RULES[DIAGNOSTIC_RULES.length - 1]!
  return {
    categoryKey: matched.key,
    categoryLabelZh: matched.labelZh,
    summaryZh: matched.summaryZh,
    remediationStepsZh: matched.stepsZh,
    rawCode: raw,
  }
}

export function ConnectorSelfHealCard({
  errorCode,
  busy = false,
  onRecheck,
}: {
  readonly errorCode: string
  readonly busy?: boolean
  readonly onRecheck?: () => void
}): ReactNode {
  const diag = classifyConnectorDiagnostic(errorCode)
  const btnStyle: CSSProperties = busy
    ? {
      background: 'var(--sage-raised)',
      color: 'var(--sage-faint)',
      border: '1px solid var(--sage-border)',
      borderRadius: '10px',
      padding: '6px 12px',
      fontSize: 'var(--sage-fs-body-sm)',
      cursor: 'not-allowed',
    }
    : {
      background: 'var(--sage-action)',
      color: 'var(--sage-action-text)',
      border: '1px solid var(--sage-action)',
      borderRadius: '10px',
      padding: '6px 12px',
      fontSize: 'var(--sage-fs-body-sm)',
      cursor: 'pointer',
    }

  return (
    <section
      className="sage-connector-self-heal-card"
      role="alert"
      aria-label="连接异常自愈诊断"
      data-diagnostic-category={diag.categoryKey}
      style={{
        background: 'var(--sage-surface)',
        border: '1px solid var(--sage-border)',
        borderRadius: '14px',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 'var(--sage-fs-body)', color: 'var(--sage-ink)' }}>{diag.categoryLabelZh}</strong>
        <span
          style={{
            background: 'var(--sage-warning-soft)',
            color: 'var(--sage-warning)',
            borderRadius: '999px',
            padding: '4px 10px',
            fontSize: 'var(--sage-fs-sm)',
          }}
        >
          自愈指引
        </span>
      </header>

      <p style={{ margin: 0, fontSize: 'var(--sage-fs-body-sm)', color: 'var(--sage-muted)' }}>{diag.summaryZh}</p>

      <ol style={{ margin: '2px 0 4px 18px', padding: 0, fontSize: 'var(--sage-fs-body-sm)', color: 'var(--sage-ink)' }}>
        {diag.remediationStepsZh.map((step) => (
          <li key={step} style={{ marginBottom: '4px' }}>{step}</li>
        ))}
      </ol>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        {onRecheck !== undefined ? (
          <button
            type="button"
            aria-label="重新检测连接状态"
            disabled={busy}
            onClick={onRecheck}
            style={btnStyle}
          >
            {busy ? '正在重新检测…' : '重新检测连接'}
          </button>
        ) : null}

        <details className="sage-tech-detail-flat" data-tech-detail="true">
          <summary style={{ fontSize: 'var(--sage-fs-sm)', color: 'var(--sage-muted)', cursor: 'pointer' }}>诊断详情</summary>
          <code style={{ fontSize: 'var(--sage-fs-sm)' }}>{diag.rawCode}</code>
        </details>
      </div>
    </section>
  )
}
