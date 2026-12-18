interface GlobalWithSageWebAssetBase {
  __SAGE_WEB_ASSET_BASE__?: string
}

export function resolveProductAssetUrl(path: string): string {
  const base = (globalThis as unknown as GlobalWithSageWebAssetBase).__SAGE_WEB_ASSET_BASE__
  if (typeof base !== 'string' || base === '' || !path.startsWith('/assets/')) return path
  return `${base.replace(/\/+$/u, '')}${path}`
}
