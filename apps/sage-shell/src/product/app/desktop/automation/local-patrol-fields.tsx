import type { ReactNode } from 'react'
import { FormField } from '../ui/form-field.js'

export const LOCAL_PATROL_SLUG = 'local-sense-gate-patrol'
export interface LocalPatrolDraft {
  readonly matterRef: string
  readonly skuCode: string
  readonly market: string
  readonly minInventoryCoveragePct: string
  readonly minMarginPct: string
}
export function isLocalPatrolDraftValid(draft: LocalPatrolDraft): boolean {
  return /^matter:[A-Za-z0-9_-]{1,128}$/u.test(draft.matterRef)
    && !!draft.skuCode.trim() && draft.skuCode.length <= 64
    && ['US', 'CA', 'EU', 'DE', 'UK', 'JP'].includes(draft.market)
    && [draft.minInventoryCoveragePct, draft.minMarginPct].every(value => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100)
}
export function localPatrolInputs(draft: LocalPatrolDraft) {
  return {
    localPatrolEnabled: true, matterRef: draft.matterRef.trim(), skuCode: draft.skuCode.trim(), market: draft.market,
    minInventoryCoveragePct: Number(draft.minInventoryCoveragePct), minMarginPct: Number(draft.minMarginPct),
  }
}
export function LocalPatrolFields({ draft, onChange, busy }: {
  readonly draft: LocalPatrolDraft
  readonly onChange: (draft: LocalPatrolDraft) => void
  readonly busy: boolean
}): ReactNode {
  const field = (key: keyof LocalPatrolDraft, label: string, numeric = false) => <FormField label={label} variant="mcp">
    <input aria-label={label} type={numeric ? 'number' : 'text'} value={draft[key]} disabled={busy}
      {...(numeric ? { min: 0, max: 100 } : {})} onChange={event => onChange({ ...draft, [key]: event.target.value })} />
  </FormField>
  return <>
    {field('matterRef', '本地巡检事项引用')}
    {field('skuCode', '本地巡检商品编码')}
    <FormField label="本地巡检站点" variant="mcp"><select aria-label="本地巡检站点" value={draft.market} disabled={busy}
      onChange={event => onChange({ ...draft, market: event.target.value })}>
      {['US', 'CA', 'EU', 'DE', 'UK', 'JP'].map(market => <option key={market} value={market}>{market}</option>)}
    </select></FormField>
    {field('minInventoryCoveragePct', '最低库存覆盖率', true)}
    {field('minMarginPct', '最低净毛利率', true)}
    <p className="page-note">只读取有权限且未过期的已核准指标。健康状态不调用模型。异常状态只提醒确认，不自动修改店铺。</p>
  </>
}
