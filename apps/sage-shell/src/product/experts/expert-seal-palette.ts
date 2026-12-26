export type ExpertSealDomainId = 1 | 2 | 3 | 4 | 5 | 6

export interface ExpertSealDomainMeta {
  readonly id: ExpertSealDomainId
  readonly key: `D${ExpertSealDomainId}`
  readonly name: string
  readonly mineral: string
  readonly light: string
  readonly lightSoft: string
  readonly dark: string
  readonly darkSoft: string
}

const seal = (
  id: ExpertSealDomainId,
  name: string,
  mineral: string,
  light: string,
  lightSoft: string,
  dark: string,
  darkSoft: string,
): ExpertSealDomainMeta => ({ id, key: `D${id}`, name, mineral, light, lightSoft, dark, darkSoft })

export const EXPERT_SEAL_DOMAINS: Readonly<Record<ExpertSealDomainId, ExpertSealDomainMeta>> = {
  1: /* @__PURE__ */ seal(1, '枢机·统筹与经营域', '陶泥朱砂', '#B85A3A', '#F7EBE5', '#E07A57', '#2D1E18'),
  2: /* @__PURE__ */ seal(2, '格物·产品与选品域', '松烟青', '#2D6A5B', '#E9F3F0', '#66B8A3', '#162723'),
  3: /* @__PURE__ */ seal(3, '通济·供应与履约域', '琥珀檀', '#8A5A28', '#F7EFE6', '#D69E5C', '#292015'),
  4: /* @__PURE__ */ seal(4, '远航·渠道与增长域', '苔藓靛青', '#35597A', '#ECF1F6', '#78A5CC', '#17222C'),
  5: /* @__PURE__ */ seal(5, '守正·财务法务与体验域', '烟霞绛紫', '#7A3E54', '#F6ECF0', '#C9829B', '#281A20'),
  6: /* @__PURE__ */ seal(6, '灵枢·数据与运行底座域', '暖炭玄铁', '#4A5559', '#EEF1F2', '#95A5AB', '#1C2022'),
}

export function resolveExpertSealDomain(expertId: string): ExpertSealDomainId {
  const id = expertId.trim().toUpperCase()
  if (/^MGT-00[1-3]$/.test(id)) return 1
  if (/^AGT-0(?:0[1-9]|[1-4]\d|50)$/.test(id)) {
    const n = +id.slice(4)
    return n <= 5 ? 1 : n <= 13 ? 2 : n <= 20 ? 3 : n <= 35 ? 4 : n <= 44 ? 5 : 6
  }
  let h = 0
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return ((h % 6) + 1) as ExpertSealDomainId
}

export function resolveExpertSealMeta(expertId: string): ExpertSealDomainMeta {
  return EXPERT_SEAL_DOMAINS[resolveExpertSealDomain(expertId)]
}

export function listAll53ExpertSealIds(): readonly string[] {
  const ids: string[] = []
  for (let i = 1; i <= 3; i += 1) ids.push(`MGT-00${String(i)}`)
  for (let i = 1; i <= 50; i += 1) ids.push(`AGT-${String(i).padStart(3, '0')}`)
  return ids
}
