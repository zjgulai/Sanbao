/**
 * Stitch SageOS 2.7 视觉基线的**单一归一化口径**。
 *
 * ## 为什么需要归一化
 *
 * 线上 Stitch 画板导出为 HTML 时会引用两个共享文件（`tailwind.config.js` 与
 * `sage-craft.css`），下载得到的字节里它们是**内联**的，并带两个导出标记：
 *
 * - `data-stitch-original-src` / `data-stitch-original-href`：记录该内联块原本来自哪个共享文件；
 * - `data-stitch-vh`：记录把 `h-screen` 之类视口相对类**字面量化**成像素的映射（`A===B`）。
 *
 * 于��「线上原始字节」与「本地导出字节」在结构上等价但字节不同：实测 133 屏
 * 原始字节 sha256 交集为 **0/133**，按本模块归一化后交集为 **133/133**。
 *
 * ## 口径必须只有一个家
 *
 * 归一化规则写在本文件里，**同步器与门禁都从这里取**，不得各写一份——两份规则会漂移，
 * 而漂移时没有任何仪器会说话（`docs/pitfalls-playbook.md` P-07）。
 */

/** 导出标记：记录内联块来源的 `src` / `href` 属性。 */
const ORIGINAL_MARKER = / data-stitch-original-(?:src|href)="[^"]*"/g

/** 视口字面量化标记：`A===B;…`，记录被替换前的类名。 */
const VIEWPORT_MARKER = / data-stitch-vh="([^"]*)"/g

/**
 * 把导出标记里的 `A===B` 映射按 `A` → `B` 还原，并剥掉标记本身。
 *
 * 顺序有讲究：必须先还原映射再剥标记，否则会被当成普通属性留下残迹。
 * @param {string} html 原始 HTML 字节
 * @returns {string} 归一化后的 HTML
 */
export function normalizeStitchHtml(html) {
  let out = html.replace(ORIGINAL_MARKER, '')
  for (const group of out.matchAll(VIEWPORT_MARKER)) {
    for (const pair of group[1].split(';')) {
      if (!pair.includes('===')) continue
      const [before, after] = pair.split('===', 2)
      out = out.split(before).join(after)
    }
  }
  return out.replace(VIEWPORT_MARKER, '')
}

/**
 * 抽出一份画板里内联的共享块（`tailwind.config.js` 与 `sage-craft.css`）。
 *
 * **必须在归一化前提取**：共享块靠 `data-stitch-original-src` / `data-stitch-original-href`
 * 标记识别，而归一化会把标记剥掉。每屏除这两个共享块外还有**屏特有**的 `<style>`
 * （实测每屏 1–18 个），它们不属于共享内容。
 *
 * 归一化之后 133 屏的这两个共享块各自只有**一个**唯一内容（实测 `tailwind-config` 块
 * 133/133 同一 hash）。共享块只存一份、单屏只存差异，可把基线体积从 7.55 MB 降到 4.8 MB。
 * @param {string} html 原始（未归一化）HTML 字节
 * @returns {{tailwindConfig: string|null, craftCss: string|null}}
 */
export function extractSharedBlocks(html) {
  const tailwind = /<script[^>]*data-stitch-original-src="[^"]*"[^>]*>([\s\S]*?)<\/script>/.exec(html)
  const craft = /<style[^>]*data-stitch-original-href="[^"]*"[^>]*>([\s\S]*?)<\/style>/.exec(html)
  return {
    tailwindConfig: tailwind === null ? null : tailwind[1],
    craftCss: craft === null ? null : craft[1],
  }
}

/**
 * 把两个共享块从单屏 HTML 里摘掉，留下「本屏特有」的部分。
 *
 * 摘除与 `extractSharedBlocks` 对称：剥掉后拼回共享块能还原原文件。
 * @param {string} html 原始（未归一化）HTML 字节
 * @returns {string} 去掉共享块后的 HTML
 */
export function stripSharedBlocks(html) {
  return html
    .replace(/(<script[^>]*data-stitch-original-src="[^"]*"[^>]*>)([\s\S]*?)(<\/script>)/, '$1$3')
    .replace(/(<style[^>]*data-stitch-original-href="[^"]*"[^>]*>)([\s\S]*?)(<\/style>)/, '$1$3')
}
