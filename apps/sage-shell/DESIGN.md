---
version: alpha
name: Sage Desktop
description: Task-oriented editorial desktop studio unifying 5 triadic themes (palette × typography × 53 employee portraits), atmospheric floating chrome, hairline tonal elevation, WCAG AA/high-contrast accessibility, and Chromium 136+ CSS primitives.
colors:
  primary: "#111111"
  on-primary: "#ffffff"
  primary-hover: "#2b2b2b"
  brand: "#c81e34"
  unread: "#c8102e"
  on-brand: "#ffffff"
  canvas: "#fbfaf7"
  sidebar: "#f3f0ea"
  surface: "#ffffff"
  raised: "#f4f0e8"
  overlay: "#ece8e0"
  ink: "#111111"
  muted: "#4f4a43"
  faint: "#656058"
  quaternary: "#9a948b"
  border: "#dfd9ce"
  border-tertiary: "#ebe6dd"
  success: "#246e4f"
  warning: "#8d520e"
  danger: "#a83e3e"
  success-soft: "#edf6f1"
  warning-soft: "#fbf4e9"
  danger-soft: "#faeded"
  disabled: "#f4f0e8"
  disabled-text: "#656058"
  divider-hairline: "#f0ebe2"
  action-pressed: "#d2cbbe"
  tag-text: "#6b3f2e"
  dark-canvas: "#0e0d0c"
  dark-sidebar: "#161412"
  dark-surface: "#1a1815"
  dark-raised: "#221f1b"
  dark-overlay: "#2b2722"
  dark-ink: "#f3f0ea"
  dark-muted: "#bdb6aa"
  dark-quaternary: "#6e685f"
  dark-primary: "#f3f0ea"
  dark-on-primary: "#111111"
  dark-brand: "#f25f71"
  dark-success: "#5bb98c"
  dark-warning: "#e0a458"
  dark-danger: "#f28b8b"
  dark-success-soft: "#17261f"
  dark-warning-soft: "#282015"
  dark-danger-soft: "#2a1919"
  # ADR-0653 follow-up (2026-12-16): the dark surface was missing 6 keys that the
  # prototype dark block already defines. Values are measured from the prototype
  # [data-sage-style="fashion-editorial"].dark block — not chosen.
  dark-border: "#342f29"
  dark-border-tertiary: "#25221d"
  dark-faint: "#9c9589"
  dark-on-brand: "#111111"
  dark-primary-hover: "#dcd7ce"
  dark-unread: "#f25f71"
  dark-disabled: "#221f1b"
  dark-disabled-text: "#9c9589"
  dark-divider-hairline: "#25221d"
  dark-action-pressed: "#c8c0b4"
  dark-tag-text: "#e8b4bc"
typography:
  display-lg:
    fontFamily: "Manrope"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.025em
    fontFeature: '"kern" 1, "liga" 1'
  headline-page:
    fontFamily: "Manrope"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.02em
    fontFeature: '"kern" 1, "liga" 1'
  headline-section:
    fontFamily: "Manrope"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.012em
  body-md:
    fontFamily: "Manrope"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 24px
  body-sm:
    fontFamily: "Manrope"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
  caption-sm:
    fontFamily: "Manrope"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.01em
    fontFeature: '"tnum" 1'
  badge-xs:
    fontFamily: "Manrope"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.02em
    fontFeature: '"tnum" 1'
  mono-code:
    fontFamily: "Cousine"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 19px
    fontFeature: '"tnum" 1'
rounded:
  control: 6px
  block: 10px
  card: 14px
  pill: 999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
    padding: "{spacing.sm} {spacing.lg}"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
  button-primary-dark:
    backgroundColor: "{colors.dark-primary}"
    textColor: "{colors.dark-on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
    padding: "{spacing.sm} {spacing.lg}"
  badge-unread:
    backgroundColor: "{colors.unread}"
    textColor: "{colors.on-brand}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  badge-brand:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.on-brand}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  card-static:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.card}"
    padding: "{spacing.lg}"
  card-raised:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.block}"
    padding: "{spacing.md}"
  surface-canvas:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.faint}"
    typography: "{typography.caption-sm}"
  surface-sidebar:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.muted}"
    typography: "{typography.body-sm}"
  surface-overlay:
    backgroundColor: "{colors.overlay}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
  surface-border:
    backgroundColor: "{colors.border}"
    textColor: "{colors.ink}"
  surface-border-subtle:
    backgroundColor: "{colors.border-tertiary}"
    textColor: "{colors.ink}"
  surface-dark-canvas:
    backgroundColor: "{colors.dark-canvas}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.body-md}"
  surface-dark-sidebar:
    backgroundColor: "{colors.dark-sidebar}"
    textColor: "{colors.dark-muted}"
    typography: "{typography.body-sm}"
  surface-dark-card:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.lg}"
  surface-dark-raised:
    backgroundColor: "{colors.dark-raised}"
    textColor: "{colors.dark-muted}"
    rounded: "{rounded.block}"
    padding: "{spacing.md}"
  surface-dark-overlay:
    backgroundColor: "{colors.dark-overlay}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.body-sm}"
  status-success:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.success}"
    typography: "{typography.badge-xs}"
  status-warning:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.warning}"
    typography: "{typography.badge-xs}"
  status-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.danger}"
    typography: "{typography.badge-xs}"
  status-dark-brand:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-brand}"
    typography: "{typography.badge-xs}"
  status-dark-success:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-success}"
    typography: "{typography.badge-xs}"
  status-dark-warning:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-warning}"
    typography: "{typography.badge-xs}"
  status-dark-danger:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-danger}"
    typography: "{typography.badge-xs}"
  tag-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-dark-success:
    backgroundColor: "{colors.dark-success-soft}"
    textColor: "{colors.dark-success}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-dark-warning:
    backgroundColor: "{colors.dark-warning-soft}"
    textColor: "{colors.dark-warning}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-dark-danger:
    backgroundColor: "{colors.dark-danger-soft}"
    textColor: "{colors.dark-danger}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  rule-emphasis:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.headline-section}"
  page-title-block:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.headline-page}"
  hero-title-block:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.display-lg}"
  code-block:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    typography: "{typography.mono-code}"
    rounded: "{rounded.block}"
    padding: "{spacing.md}"
  dialog-modal:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.card}"
    padding: "{spacing.xl}"
  dialog-modal-dark:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.card}"
    padding: "{spacing.xl}"
  composer-box:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.card}"
    padding: "{spacing.md} {spacing.lg}"
  chat-user-bubble:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.card}"
    padding: "{spacing.md} {spacing.lg}"
  popover-menu:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.block}"
    padding: "{spacing.sm}"
  action-dock:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.card}"
    padding: "{spacing.md} {spacing.lg}"
  spacer-section:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    padding: "{spacing.xl} {spacing.2xl}"
---

# Sage Desktop Design System (2.7)

## Overview

Sage is a task-oriented executive desktop workstation crafted for **cross-border e-commerce outbound teams** (Amazon, TikTok Shop, Shopify, ERP sync, and listing/ad compliance): a calm, minimalist editorial studio where sellers delegate multi-marketplace operations, audit grounded evidence, and authorize high-stakes writes with zero ambiguity.

Its physical material reference (default **`fashion-editorial` / 时尚 · 编辑**) is an architectural monograph printed on Warm Alabaster stock (`#fbfaf7`) paired with Anodized Obsidian dark surfaces (`#0e0d0c`): generous margin cadence, hairline internal dividers instead of nested cages, high-contrast Graphite ink (`#111111`), and a restrained Crimson-Vermilion editorial signal (`#c8102e` unread / `#c81e34` brand accent / `#f25f71` dark brand) reserved strictly for active attention markers, risk cues, and unread counts.

Figma (`dnmr3E1NLP19pX3X3ZSRxo`, `Sage App 设计`) defines the functional floor and locked left navigation topology. This `DESIGN.md` (aligned with Google Stitch v0.4.0, distilled from `Sage Store App v1.3`, and verified against `resolveSageStyleTokens('fashion-editorial', 'light' | 'dark')` by `test/product-app/desktop-design-md-sync.spec.ts`) is the normative token and craft contract.

## Colors

All color tokens live exclusively in [theme-tokens.ts](src/product/theme-tokens.ts) and [theme-paints.ts](src/product/theme-paints.ts); shipped stylesheets NEVER declare raw hex, `rgb()`, `hsl()`, or linear-gradient literals, and NEVER redeclare `--sage-*` variables outside the token owner.

### Semantic Palette (Default `fashion-editorial`)

- **Obsidian Graphite (`#111111`) / Pure Paper (`#ffffff`)**: Primary CTA fill (`primary`) and foreground (`on-primary`), stepping to Charcoal Hover (`#2b2b2b`) on pointer hover; in dark mode inverted cleanly to Warm Parchment (`#f3f0ea`) with Obsidian ink (`#111111`).
- **Editorial Crimson (`#c81e34`) / Vermilion Unread (`#c8102e`) / Dark Rose Signal (`#f25f71`)**: Brand accent and unread indicator reserved for high-salience markers, active badges, and editorial rules.
- **Warm Alabaster (`#fbfaf7`) / Linen Rail (`#f3f0ea`) / Pure Sheet (`#ffffff`) / Stone Raised (`#f4f0e8`) / Warm Sand (`#ece8e0`)**: Light tonal substrate ladder separating Level 0 canvas from Level 1 cards and nested controls.
- **Anodized Espresso (`#0e0d0c`) / Dark Rail (`#161412`) / Obsidian Card (`#1a1815`) / Warm Charcoal Raised (`#221f1b`) / Smoked Overlay (`#2b2722`)**: Hue-matched dark tonal ladder eliminating cold-navy bleed.
- **Quaternary Ink (`#9a948b` / `#6e685f` dark)**: Dedicated token for disabled text and placeholders — NEVER simulate disabled text with `opacity: 0.4`.
- **Botanical Pine (`#246e4f` / `#5bb98c`) · Amber Ochre (`#8d520e` / `#e0a458`) · Terracotta Alert (`#a83e3e` / `#f28b8b`) + Soft Tints (`success-soft` `#edf6f1` / `#17261f`, `warning-soft` `#fbf4e9` / `#282015`, `danger-soft` `#faeded` / `#2a1919`)**: Semantic status colors and Tag 18 / inline alert substrates meeting WCAG AA across all light and dark surfaces.

### Triadic 5-Theme System (Palette × Typography × 53 Employee Portraits)

Sage ships five complete triadic visual identities plus light/dark resolution (10 coherent surfaces; legacy `dark` stays only as a compatibility alias):

| Style ID | 中文名 | Canvas / Ink Character | Signature Accent | Paired Font Family | Paired 53-Expert Portrait Pack | Corner Identity (`--sage-radius`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `fashion-editorial` (default) | 时尚 · 编辑 | Warm alabaster `#fbfaf7` / Editorial charcoal `#0e0d0c` | Brand `#c81e34` / Unread `#c8102e` + Graphite `#111111` | `Manrope` + `Noto Sans SC` | `collage` (`assets/experts/themed-avatars/collage/`) | `10px` (tailored architectural editorial) |
| `sage` | 标准 · 稳重 | Crisp white `#ffffff` / Midnight navy `#0f151c` | Slate blue `#396397` / `#4a76ad` | `Manrope` + `Noto Sans SC` | `photo` (`assets/experts/themed-avatars/photo/`) | `14px` |
| `sharp-electric` | 新锐 · 电光 | Crisp white `#ffffff` / Deep violet-black `#0b0a14` | Electric indigo `#5b3df5` + Acid lime `#c6f432` | `Space Grotesk` + `Noto Sans SC` | `iso` (`assets/experts/themed-avatars/iso/`) | `18px` |
| `comfortable-legible` | 舒适 · 易读 | Paper white `#ffffff` / Pine-slate `#0c1416` | Deep teal `#0f5e6b` / `#2a7f8d` | `Atkinson Hyperlegible` + `Noto Sans SC` | `flat` (`assets/experts/themed-avatars/flat/`) | `12px` |
| `minimal-focus` | 极简 · 专注 | Pure paper `#ffffff` / Matte carbon `#0a0a0a` | Pure black `#111111` + Vermilion signal `#ff5b1f` | `Geist` + `Cousine` + `Noto Sans SC` | `line` (`assets/experts/themed-avatars/line/`) | `7px` |

### Tonal Hierarchy, Mixing & Contrast Rules

- **Primary Hover Discipline**: Solid primary CTAs (`.primary-button`, `.sg-button`, `.login-primary`, `.send-button`) MUST stay solid high-contrast on hover/press across all 5 themes via `color-mix(in oklab, var(--sage-primary) ...)` — NEVER revert to a pale `--sage-action-hover` wash.
- **Neutral User Bubbles**: Chat user bubbles use `--sage-bubble` / `--sage-ink` across all themes so conversation turns never compete with primary CTA buttons.
- **Perceptual Color Mixing (`in oklab`)**: All dynamic washes and translucent tints use `color-mix(in oklab, ...)` with an explicit solid fallback declared before `@supports` enhancement. Strictly ban `color-mix(in oklch, ...)` on neutrals or low-chroma greys (Chromium bug `565837690`).
- **Inverted-Border Ban**: `--sage-border-tertiary` and `--sage-divider-hairline` MUST ALWAYS stay visually quieter than `--sage-border` and `--sage-divider`.
- **WCAG AA + High-Contrast + Forced Colors**: Every active foreground/background pair across all 5 triadic themes AND the legacy `dark` compatibility alias (`DARK_MODE_STYLE`, ADR-0641) MUST meet `>= 4.5:1` for text/links/semantic indicators and `>= 3.0:1` for interactive borders (`border`, `brand-border`, `focus`, `field-border`). `@media (prefers-contrast: more)` elevates hairlines, borders, and opaque floating surfaces; `@media (forced-colors: active)` switches focus indicators to `outline: 2px solid Highlight` and preserves switches and status dots via system color tokens.

## Typography

Seven strict desktop font sizes at `standard` scale: `11 / 12 / 13 / 14 / 16 / 20 / 28 px` mapped 1:1 to Dynamic Type tokens `--sage-fs-xs / sm / body-sm / body / section / page / display` keyed on `:root[data-sage-text-scale="compact" | "standard" | "large" | "x-large"]` (persisted via `sage.settings.v1` `accessibility` family; `compact` = `10 / 11 / 12 / 12.5 / 14.5 / 18 / 25 px` with a `10px` floor; `large` = `12 / 13 / 14.5 / 16 / 18 / 22 / 30 px`; `x-large` = `13 / 15 / 16 / 18 / 20 / 25 / 34 px`). All 12 desktop stylesheets consume `var(--sage-fs-*)` exclusively with zero bare `font-size: Npx` literals outside avatar-initial frames (ratcheted by `desktop-design-scale.spec.ts`, ADR-0640). Under `large` and `x-large`, prose adopts unitless `1.5` leading, headings use `1.28–1.4`, and single-line controls unlock `height: auto; min-height: 36px` so scaled glyphs never clip vertically. Avatar initials inside circular/squircle frames scale proportionally with avatar size and sit outside text hierarchy. Per-theme Latin packs (`Manrope`, `Space Grotesk`, `Atkinson Hyperlegible`, `Geist` + `Cousine`) load via `SAGE_STYLE_FONT_CSS` ([fonts.ts](src/product/fonts.ts)) and yield whenever `data-font-style="serif"` is active.

- **Role & Optical Tracking Mapping**:
  - `28px` (`-0.025em`): Home greeting (`home-hero-title`), first-run display H1, KPI hero numerals.
  - `20px` (`-0.02em`): Every page H1 (`PageHeader`, settings pane H1).
  - `16px` (`-0.012em`): Section `<h2>`, card group titles, dialog headers.
  - `14px` (`0`): Body copy, chat markdown prose (NEVER apply negative letter-spacing to CJK body prose), primary buttons, sidebar top-level items.
  - `13px` (`0`): Page subtitles, secondary buttons, controls, compact descriptions, table cells.
  - `12px` (`+0.01em` for labels/meta): Technical metadata, helper lines, code blocks, segmented tabs, timestamps.
  - `11px` (`+0.02em`): Badges, keyboard hints, compact counts (`tabular-nums`).
- **CJK + Latin Optical Precision**:
  - Enable `font-kerning: normal` and `font-optical-sizing: auto` at `.sage-desktop`; apply `hanging-punctuation: first allow-end last` to prose and display titles.
  - Apply `text-box: trim-both cap alphabetic` to single-line controls (badges, tabs, buttons, sidebar rows, chips, menu items, page titles, avatar initials) so uppercase Latin and CJK glyphs center optically beside SVG icons. Never apply `text-box` to multi-line body paragraphs.
  - Apply `align-items: baseline` to mixed-size inline text rows (page title + count, KPI value + unit, task metadata, inbox heads) and `inline-flex; align-items: center; gap: 6px` to icon+label card headings.
  - Apply `font-variant-numeric: tabular-nums` to ALL counters, live timers (`.sage-tech-inline`), progress ratios (`.sage-tone-badge`), version ratios, tokens, quotas, prices, dates/times, citations, and tables.
  - Keep standard chat reading width capped at `72ch` (`780px` column; `96ch` / `1080px` in `wide` mode).

## Layout & Spacing

- **Plain Source-Ordered Cascade**: [styles.ts](src/product/app/desktop/styles.ts) composes sheets in deterministic source order (`base -> overhaul -> lifecycle -> sidebar -> ui -> shell [styles-mcp, styles-static-surface, styles-craft] -> workspace -> session -> session-editorial`) without `@layer` blocks.
- **Spacing Scale**: Strict 4px baseline grid: `4 / 8 / 12 / 16 / 24 / 32 px`. Inline controls gap `4–8px`; card padding `12–16px` (`var(--sage-density-card-padding)`); section gaps `24–32px`.
- **Shell, Viewport & Scroll Discipline**:
  - Lock document root (`html, body`) to `height: 100%; overflow: hidden; overscroll-behavior: none` so macOS rubber-banding never detaches the fixed title bar or bottom composer.
  - Apply `overscroll-behavior: contain` to all inner scroll containers (`.product-surface`, `.sidebar-primary`, `.conversation`, `.artifact-rail-scroll-body`, drawers, popovers, dialogs, reasoning bodies).
  - Standard left navigation rail: `256px` (`<=950px: 185px` → `<=860px: 52px` icon rail, `⌘\` expands; locked category topology — never reorder or rename sidebar groups); right rail narrow drawer threshold `1100px`.
  - Scroll stability: `scrollbar-gutter: stable` on primary scrolling regions; `.conversation` uses `scroll-behavior: auto` so programmatic stream-follow and history-prepend compensation stay `instant` without stutter, reserving `behavior: 'smooth'` strictly for explicit user click on the scroll-to-bottom pill.
  - Top-Line & Narrow/200% Zoom Discipline (`FRONTEND_ENGINEERING_ALIGNMENT.md §1.2`): Abolish the standalone `42px` full-row `.shell-topline` bar; instead render the `Zone 0` status capsule (`已就绪` / `待配置模型凭证` + notification bell) inline at the top-right of `PageHeader` on the 11 core level-1 list pages (`A01 / 15 / 15b / 48 / 54 / 27 / 39 / A14 / A15 / A17 / 57`) without adding extra topbar height. `.experts-page` / `.partition-page` own single-container flex scrolling (`flex: 1 1 auto; min-height: 0`) so scrolled cards never overlap status pills or spawn double scrollbars. Below `700px` (including `200%` zoom at `1280px`), `.sg-page-header-text` and `.sg-page-header-actions` reset `flex: 0 1 auto; width: 100%` so column stacking never inherits a `260px` vertical height void.
- **Cross-Border E-Commerce Editorial Craft**:
  - **Multi-Currency & SKU Precision**: All marketplace metrics (`USD / EUR / GBP / JPY`, SKU/ASIN/VAT/ROAS, lowercase `credits`, timestamps) use `tabular-nums` (`font-variant-numeric: tabular-nums`) and right-align numeric table columns so financial and compliance audits scan effortlessly. Always write `credits` in lowercase (never `Credits`).
  - **Restrained Luxury Whitespace**: Keep operational prose capped at `72ch`, separate sections with `24–32px` breathing room and `border-tertiary` hairlines rather than nested boxes, and strip marketing badges or decorative gradients from seller workspaces.

## Elevation & Depth

Follow the **One-Means-Per-Block** rule (`一档阴影 · 一个区块只用边框或阴影之一`): resting surfaces never combine a border and a drop shadow, and three distinct luminance/material layers govern depth:

1. **Level 0 · Substrate Canvas (`--sage-canvas`, transparent chat turns)**: Reading flow, home empty canvas, open assistant replies, section wrappers separated solely by generous spacing and hairline rules.
2. **Level 1 · Tonal Resting Cards (`--sage-surface` & `--sage-raised`, `box-shadow: none`)**: Static list rows, workspace cards, expert cards, settings groups, chat trace disclosures. Separated by tonal contrast + crisp `1px` outer border (`--sage-border`) with zero shadow.
3. **Level 2 · Floating Atmospheric Glass (`backdrop-filter: blur(14px) saturate(1.12)`, `--sage-shadow`)**: Applied strictly to floating overlays (`.session-header`, `.sage-action-dock`, `.sage-side-chat-drawer`, `.composer-advanced-popover`, `.ws-card-menu`, command palette, popovers, dialogs). Always declare opaque `background: var(--sage-surface)` before `@supports` translucent `color-mix(in oklab, ...)` and revert to opaque under `prefers-reduced-transparency: reduce` and `prefers-contrast: more`.
4. **Scrim Tiers**:
   - **Modal Backdrop**: `65%` scrim + `backdrop-filter: blur(8px)` (`padding-bottom: 6vh` optical centering).
   - **Edge-Pinned Detail Drawer Scrim**: `24%` full-viewport scrim (`bg-ink/25`), zero blur, paired with a `rounded-none`, zero-shadow, `1px` left-bordered drawer (`min(400px, 100vw)`).

## Shapes

Four discrete radius tokens govern every surface across all five themes (`ADR-0642` eliminates legacy `3px` square-box overrides):

- **Tier 1 · Controls (`6px`, `{rounded.control}`)**: Text inputs, selects, textareas, primary/secondary/ghost buttons, icon buttons, dialog close buttons, compact inline badges.
- **Tier 2 · Floating Menus, Popovers & Nested Blocks (`10px`, `{rounded.block}`)**: Context menus (`.small-menu`, `.usage-menu`, `.composer-slash-menu`, `.model-selector-menu`, `.composer-advanced-popover`, `.ws-card-menu`, `.sg-popover`), chat L1/L2 trace cards, code blocks, markdown table wrappers, reasoning disclosures, and the tactile `.send-button`.
- **Tier 3 · Elevated Dialogs, Composer & User Bubbles (`14px`, `{rounded.card}`)**: All modal, confirmation, and inline dialogs (`.sg-dialog`, `.settings-modal`, `.knowledge-dialog`, `.automation-dialog`, `.search-dialog`, `.mcp-form`, `.mcp-discard`, `.sg-kickoff-card`, `.usage-card[role="dialog"]`), `.sage-side-chat-drawer`, `.sage-action-dock`, `.small-menu.account-menu`, `.sg-account-menu`, main chat `.composer`, and user turn bubbles (`.sage-chat-user-bubble`, `.user-message > span`).
- **Tier 4 · Semantic Pills & Chips (`999px`, `{rounded.pill}`)**: Context entry chips (`.composer-entry`), prompt suggestion chips, scroll-to-bottom pill, steer button, citation chips, status badges, facet chips, and switches.

Theme-identity resting card corners consume `var(--sage-radius)` (`10px` `fashion-editorial` / `14px` `sage` / `18px` `sharp-electric` / `12px` `comfortable-legible` / `7px` `minimal-focus`), while elevated modal dialogs, main composer boxes, user chat bubbles (`14px`), floating menus (`10px`), and semantic pills (`999px`) preserve invariant architectural roundness across every theme.

## Components

- **Modal & Confirmation Dialog Anatomy (`ADR-0642`)**: Every modal and confirmation dialog (`.sg-dialog`, `.settings-modal`, `.knowledge-dialog`, `.automation-dialog`, `.mcp-form`, `.sg-confirm-dialog`, `.sg-kickoff-card`) uses `14px` rounded corners, `24px` outer padding, `1px solid var(--sage-border)` framing, atmospheric shadow (`--sage-shadow`), a structured header row (`padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline)`), an `overscroll-behavior: contain` body, and a grounded right-aligned action footer (`padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline)`) over a frosted optical-centered backdrop (`padding-bottom: 6vh`).
- **Action Hierarchy**: Maximum **one** solid primary button (`--sage-primary` / `--sage-primary-text`) per header/card section; secondary actions use outlined `--sage-surface` or quiet `.text-button` with unambiguous spacing (`gap: 8px`).
- **Action Dock & Trust Calibration (Wave 4 / ADR-0639)**: Urgent approvals, clarifications, estimate reviews, delivery acceptance, and quota pauses live inside `.sage-action-dock` with tone-matched `3px` left rule (`danger` / `warning` / `brand`), explicit textual risk badge (`risk.badgeLabel`) alongside queue counter (`第 1 / N 项`), visible `<Checkbox>` grant scopes, automatic focus entry on activation, synchronous `inFlightRef` double-click protection, and 2-step arming + visual action separation (`.control-actions--high-risk`) for `high`-risk operations. When tool results carry observed URLs, `CiteStrip` explicitly separates `已核验` (`data-cite-trust="verified"`) from `模型外链` (`data-cite-trust="unverified"`). Composer surfaces a first-class Plan toggle, resolved `resolveExpertToolPolicy` autonomy tier badge, fork-with-summary exit on locked experts, adaptive multiline message editing, inline plan step tuning, seller-readable MCP disclosures, secondary facet filters with unified clear-all across Tasks/Knowledge/Deliverables, and decoupled sidebar workspace fold chevrons.
- **Controls, Icons & Pickers**: Multi-option filters use underline tabs (`.page-tabs`) with full roving `handleTablistKeyDown` keyboard support or connected segments (`.sg-segmented`). Every UI glyph uses `<Icon>` SVG assets with size-compensated stroke weight (`12px: 2.0` / `14px: 1.75` / `16px: 1.6` / `>=18px: 1.5`) so small icons never look hair-thin next to text.
- **Sealed Multi-Theme Assets**: Built-in 53-expert avatars (`5 × 53 = 265` WebPs) and 5-theme OFL WOFF2 font binaries are build-sealed and served strictly by exact allowlist lookup under `dsh-app://app/assets/...`.

## Do's and Don'ts

- **Do** validate every static view, dialog, and live Chat turn across light and dark modes of `fashion-editorial` plus all five theme styles at `1440px`, `1024px`, and `800px`.
- **Do** keep `styles-static-surface.ts` (`< 260`), `styles-session.ts` (`< 240`), `styles-workspace.ts` (`< 240`), `ui/styles-craft.ts` (`< 220`), and every file in `desktop/` (`< 800`) under line budgets.
- **Do** preserve `outline: 2px solid transparent; box-shadow: 0 0 0 2px var(--sage-focus)` on `:focus-visible` (plus explicit `outline: 2px solid Highlight` under `forced-colors: active`) so keyboard focus renders a single crisp ring and survives high-contrast forced colors.
- **Do** guard every pointer scrub/drag with a dead-zone (`4px` mouse / `8px` touch), `hasPointerCapture` check, `onLostPointerCapture`, and `window.blur` cleanup.
- **Don't** mutate, reorder, or rename left sidebar navigation categories or lock-protected frozen admission manifests (`2026-11-26-billing-accounts-asset-admission.json`, `2026-11-26-billing-accounts-desktop-surface-map.json`).
- **Don't** hide non-`read` connection/error banners (`.desktop-read[data-desktop-read="blocked"|"unavailable"|"loading"]`) or silence failed mode switches.
- **Don't** apply `scroll-behavior: smooth` globally to `.conversation`, nest bordered cards inside bordered cards, ship orphan CSS classes, or write `color-mix(in oklch, ...)` on greyscale tones.
- **Don't** write API keys, tokens, or secrets into `DESIGN.md`, `assets/stitch-design-system/`, or any repository file.

## Motion, Interaction Feel & Resilience

- **Purposeful Deceleration & Native CSS Springs (D5)**: Unified `var(--sage-motion)` (`160ms cubic-bezier(0.22, 1, 0.36, 1)`) for opacity/color fades paired with calibrated native Chromium `linear()` springs (`240ms` dialog/popover/drawer entrance, `180ms` tactile press & switch knobs) and `@starting-style` + `allow-discrete` interruptible transitions. Never import runtime animation libraries or use `transition: all`.
- **Touch Tolerance & Progressive Rendering**: Interactive controls declare `touch-action: manipulation`; compact `<= 28px` icon/chip buttons expand effective hit-slop (`inset: -6px` via `::before`) to `>= 36px`, `@media (pointer: coarse)` raises targets to `44px`, narrow (`<= 760px`) tab/stage strips apply `scroll-snap-type: x proximity`, task rows use `content-visibility: auto`, tool tables preview the first 50 rows with full CSV export, and long markdown replies keep O(1) block-memoized streaming even with global `[1]..[N]` citations.
- **Zero-Idle-Frame Invariant (`sage-idle-render`)**: ZERO infinite CSS animations or autonomous `requestAnimationFrame` loops may run while idle (`productFrames <= 2` over 60s). Streaming pulse/blink stays gated strictly on `[data-executing="true"]`.
- **Hysteresis, Persistence & Continuity (Wave 3 / ADR-0638 + Closure / ADR-0642)**: Scroll anchoring uses dual thresholds (`48px` engage / `120px` release) with rAF-throttled scroll checks; sidebar hovercards use enter (`350ms`) + exit (`180ms`) hysteresis and `role="tooltip"`; page navigation preserves per-page scroll position; main persists window geometry atomically (`window-state.v1`, `0600`) with multi-display `workArea` clamping while per-matter unsent drafts, command recents, and sidebar fold state persist across both renderer reloads (`session-window-bag`) and full app cold restarts (`sage.settings.v1` `uiSession` family, zero `localStorage`); live streaming replies mount inside a deterministic `t{N}:answer` `.sage-node-slot` so settling into durable history reconciles DOM nodes in place without losing text selection; active sends surface an immediate `.pending-send-echo` status bubble, background outages retain readable transcripts in `stale-offline` read-only mode with automatic reconnect sync, >4s settling delays preserve streamed replies in `settling-stale` with an inline resync control, low-risk local toggles expose `data-pending="true"` optimistic feedback with refusal rollback, sidebar menus/modals obey a single mutually-exclusive `SidebarOverlay` FSM, and React `DesktopErrorBoundary` protects the renderer root.
- **Reduced Motion**: `@media (prefers-reduced-motion: reduce)` collapses transitions, animations, and smooth scrolling immediately.

## Voice & Content Strategy

- **User-First Framing**: Answer what happened, what it means for the user, and what single action follows. Keep copy direct, restrained, and concrete.
- **Zero Internal Jargon**: NEVER expose `DSH`, `Harness`, `Host`, `Matter`, `Session`, `Playbook`, `Trigger`, `Issue`, `Token`, `Qoder`, `matterRef`, `draftId`, `sessionId`, `requestId`, `playbookRef`, `回读`, or `投影` in visible user-facing text. Machine reason codes stay inside `data-reason` or collapsed `[data-tech-detail="true"]` blocks; write refusals route through `explainRefusal`.
- **Honest State Containers**: Every async, empty, or error surface renders via `StatePanel` or visible `.desktop-read` / `.shell-status` with explicit retry controls — never impersonate failures as empty lists or hide blocked banners.

## Implementation Role Aliases (Electron CSS Variables)

The shipped desktop shell consumes semantic CSS variables named `--sage-<role>`.
The roles below are **not additional colours**; each resolves to an existing token in this
document, so a theme change in the palette propagates automatically. `raised` and `faint`
are restated as `disabled` / `disabled-text` because disabled surfaces must stay solid
(never `opacity`) and must clear WCAG AA text contrast on their own background.

| Shell role | Resolves to | Note |
| --- | --- | --- |
| `primary-text` | `on-primary` | naming difference only |
| `unread-text` | `on-brand` | naming difference only |
| `focus` | `ink` | already defined in the prototype root block |
| `bubble` | `sidebar` | row hover surface |
| `highlight` | `ink` | inverted text surface |
| `divider` | `border` | 1px separator |
| `divider-hairline` | own token | weaker than `border`; see colors |
| `brand-border` | `brand` | brand-tinted outline |
| `action` | `overlay` | secondary control fill |
| `action-hover` | `border` | secondary control hover |
| `action-pressed` | own token | secondary control press |
| `action-text` | `ink` | secondary control label |
| `brand-action` | `ink` | solid primary CTA fill |
| `brand-action-hover` | `primary-hover` | solid primary CTA hover |
| `tag-text` | own token | editorial tag ink |
| `disabled` | `raised` | solid disabled fill (never opacity) |
| `disabled-text` | `faint` | AA >= 4.5:1 against `disabled` |
| `accent` | `brand` | second signal colour for the editorial theme |
| `attachment` | `overlay` | attachment chip fill |
| `link` | `ink` | inline link ink |
| `field-border` | `ink` | focused field border |
| `canvas-tertiary` | `faint` | tertiary ink on canvas |

## Extracted Patterns & Surface Contracts (2.7)

The following five normative contracts were extracted from the 81-screen desktop/tablet prototype audit and `sage-craft.css` so every future screen and code surface stays consistent:

1. **Locked Left Navigation Rail & Responsive Collapse (`256px` / `185px` / `52px`)**:
   - **Exact Category Topology**: `42px` Electron drag header (`no-drag` buttons) → `*新任务` (`h-[36px]`, `rounded-block` `10px`, `surface` + `1px` border, `500 ink`, `⌘N`) & `搜索 ⌘K` → `工作` (`工作流` [确定性交付入口，无未读红点角标], `进行中 6`, `收件 9`, `成果`) → `资源` (`专家`, `知识中心`, `扩展`, `自动化`) → `工作区` + `全部任务` (`展开显示 · 另 N 个`, strictly **below `资源 / 自动化`**) → `44px` bottom-left `账号与设置` (`28px` avatar + `账号与设置` + `本期已用 1,180 credits`). Standard nav rows are `h-[34px]`, `px-[10px]`, `rounded-control` (`6px`), `14px` (active = `overlay` bg + `500 ink`).
   - **Responsive Shell Tiers**:
     - `>=1100px` (`1440px` / `1280px`): `256px` full sidebar + main workspace + optional `311px` right rail.
     - `<=1100px` (`1024px` `app-narrow-session-1024`): Right rail collapses behind a top-right `进度与成果` button (`aria-expanded="false|true"`) that opens a `300px` slide-over drawer (`inert + visibility: hidden` when closed).
     - `<=950px`: Left rail narrows to `185px`.
     - `<=860px` (`800px` compact rail): `52px` icon-only rail (`w-[52px]`, `⌘\` expands) where every icon link AND the bottom circular avatar trigger MUST carry explicit `title` and `aria-label="账号与设置"`.
     - `<=700px`: Drawer / `157px` narrow adaptation.
   - **Sidebar-less Exceptions**: Only `01 登录`, `02 首次引导`, and `83 四类通用异常态` omit `<aside>`.
   - **Placeholder Convention**: Unsettled commercial pricing, registration counts, and credits hold figures MUST be clearly marked as placeholders in spec/mock data and never hard-coded as final billing commitments.
2. **Settings Dual-Rail Shell & Interactive Control Semantics**:
   - **Active Highlight Separation**: Inside any Settings subpage (`210px` inner settings nav + `max-w-[820px..840px]` detail pane), the main `256px` sidebar highlights ONLY bottom-left `账号与设置` — never a `工作` item (`收件` / `进行中`).
   - **Accessible Interactive Primitives**:
     - Toggle switches MUST be `<button type="button" role="switch" aria-checked="true|false" aria-label="...">` (enterprise-locked switches add `disabled aria-disabled="true" cursor-not-allowed` with solid `--sage-raised` track + `--sage-faint` knob — never `opacity`).
     - Theme cards, routing strategy cards, and segmented controls MUST use `role="radiogroup"` + `<button type="button" role="radio" aria-checked="true|false">`.
     - Filter chip groups MUST use `<button type="button" aria-pressed="true|false">`.
     - Native `<select>` controls MUST use `pl-md pr-2xl py-xs` so the dropdown chevron never crowds option text.
3. **Status Pill Vertical Padding Floor (`py-xs`)**:
   - Bordered status pills (`已保存`, `使用中`, `已连接`, `低风险只读`, `高危写入`, `企业策略已锁定`, `当前设备`) MUST use `py-xs` (`4px`) vertical padding — never `py-0` — to prevent glyph-to-border crowding and contrast measurement artifacts.
4. **5-Theme Contrast Calibration & Dynamic Type `x-large` (`13–34px`)**:
   - High-chroma light accents (e.g. `minimal-focus` `#b53508` on `#efefef`, `fashion-editorial` `#c81e34` on `#f3f0ea`) are calibrated to `>= 4.5:1` WCAG AA across all resting substrates; every theme loads `Manrope` + `Noto Sans SC` fallback alongside its paired Latin face.
   - Under `x-large` (`13 / 15 / 16 / 18 / 20 / 25 / 34 px`), prose uses unitless `line-height: 1.5` and single-line controls unlock `min-height: 36px; height: auto` (`.ctrl-xlarge`) so scaled glyphs never clip.
5. **Offline Resilience & Honest State Containers**:
   - Background network outages transition sessions to `stale-offline` read-only mode with a visible status banner, preserved local draft footer (`本地草稿 · 本期 1,180 credits`), and explicit retry action (`app-session-offline-resilience`); empty, offline, permission-denied, and quota states render honestly via `StatePanel` (`app-empty-error-states`).
6. **Button Hierarchy, Tag 18, Switch & Icon Geometry (v1.3 Gap-Fill)**:
   - **Buttons (3-Level Height Lock + `whitespace-nowrap`)**: `36px` (`h-9`, PageHeader top-right primary action), `32px` (`h-8`, standard Primary/Secondary/Text buttons, `px-4` / `px-3`, `13px/18px 500`, max 1 solid Primary per screen/section), and `28px` (`h-7`, compact inline/toolbar actions). Every single-line button enforces `whitespace-nowrap` and `text-box: trim-both cap alphabetic`. Disabled buttons use solid `--sage-disabled` (`#f4f0e8` / `#221f1b`) bg + `--sage-disabled-text` (`#656058` / `#9c9589`) with `text-box: trim-both cap alphabetic` compressed optical height (never `opacity: 0.4`).
   - **Tag 18 (`Tag`)**: `18px` height (`rounded-pill` `999px`, `px-2`, `11px 500`) across 7 semantic variants (`neutral`, `info`, `success`, `warning`, `danger`, `outline`, `emphasis`).
   - **Switch**: `36 × 22px` pill (`role="switch"`, `rounded-pill`, `1px` border, `14px` knob, `140ms` transition); On = `primary` fill + white knob; Off = `raised` fill + `faint` knob.
   - **IconTile / IconButton / StepMarker**: `IconTile 36px` (`rounded-block` `10px`), `IconButton 28px` (`rounded-control` `6px`), `StepMarker 20px` (`rounded-pill`).
   - **Lowercase `credits` Hard Constraint**: All UI copy, badges, sidebars, and quote cards MUST write `credits` in lowercase (never `Credits`).
7. **StatePanel, Toast & Three-Location Failure Feedback (v1.3 Gap-Fill)**:
   - **Read failure (`A14b`)**: Full-area `StatePanel` (`44px` icon tile `rounded-card` `14px` → `16px/24px 600` title → `13px/22px muted` description → max 2 buttons, e.g. `"扩展暂时无法读取"` + `"重试"`). Never impersonate a read failure as an empty list.
   - **Refresh failure (`A14c`)**: Keep existing list intact and show an inline top banner with `"重试"`.
   - **List operation failure (`A20b`)**: Bottom-right `Toast` (`44px` height, `rounded-card` `14px`, `--sage-shadow`) naming the target object + `"重试"`. Undo toasts auto-dismiss after `5s`; failure toasts use `danger` fill and do NOT auto-dismiss (`×` close).
   - **Drawer operation failure (`A21b`)**: Inline `12px/18px danger` text directly below the action button — never spawn a Toast.
   - **Pre-launch blank exception**: Market Workflows (`市场·工作流`) and Market Extension Packs (`市场·扩展包`) leave the grid blank before launch without a `StatePanel`.
8. **Edge-Pinned Detail Drawer (`5.2` / `8.6`, LL 12-03 Exception)**:
   - `fixed` (`top/right/bottom: 0`, `z-index: 45`), width `min(400px, 100vw)`, **right-angle corners (`rounded-none`), zero shadow, `1px` left `border`**.
   - Full-viewport scrim (`bg-ink/25`) covers top bar and sidebar; click scrim or press `Esc` to close; focus moves into the drawer on open (`role="dialog" aria-modal="true"`).
   - Body padding `44px 24px 32px`; title `16px/24px 600 ink`, subtitle `12px faint`; price box uses `sidebar` bg, `rounded-block` (`10px`), `padding: 12px 14px`, price `14px 500 ink`.
   - Three content variants: Own Workflow (`筹备中` primary `"登记需求"`), Market Workflow (`认证供应商` + intro + `"使用"` + price/deliverables/required materials), and Extension (Header `IconTile 36 + Name 16/24 600 + *Category · Version · Source 12 faint + Close` → 1-line intro `12/18 muted` → flat `1px border-tertiary` sections for `此扩展包贡献的能力` [Extension Pack] / `账号与授权凭据状态 → 暴露的外部服务工具 → 关联知识库 → 最近操作与折叠诊断` [Connector] / `运行声明需要的能力（依赖）` [Skill] → Permission / Version history collapsed).
9. **5-Row Quote Card (`5.3`, Cross-Platform Parity)**:
   - Card `max-w-[680px]`, `padding: 16px 18px`, `1px` border, `rounded-block` (`10px`); title `"需要你确认 · 工作流报价"` (never mention `"Sage Store"` in App session body).
   - `88px 1fr` grid (`dt faint`, `dd ink`, `13px`): `交付物`, `本次依据`, `预计消耗`, `credits ⓘ` (explains compliant-only billing, 3-day appeal window, placeholder hold price), `报价有效`.
   - Actions: `"✓ 使用"` (Primary) + `"看详情"` (Secondary) + `"不用了"` (Text button).
10. **4-Step Progress Bar & Mid-Run Cancellation (`5.4`, `5.7`)**:
    - Task layout: Main column `max-w-[760px]` + Right rail `311px` (`<=1100px` collapses to overlay drawer with `inert + visibility: hidden` when closed; task title `16px/24px 600`).
    - 4 fixed steps: `上传资料` → `确认报价` → `逐张审核` → `交付与验收` (`done`, `awaiting_user`, `running`, `queued`).
    - Running (`A07`) exposes right-side text button `"取消运行"`. Cancelled (`A07b`) delivers & bills reviewed items per quote, leaves unreviewed items unbilled, returns held credits, and displays status tag `"已取消 · 交付 N 张"`.
11. **Audit Report Card & 460px Appeal Modal (`5.5`, `5.6`)**:
    - Report card displays `内容审核报告 · N 张图`, summary tags (`不符合 N · 无法判断 N · 未计费 N`), `"下载汇总表"`, category filter tabs, `rounded-block` (`10px`) thumbnail strip with issue count badges, numbered issue list (including `不合格 · 未计费` for unanalyzable images), `"展开符合的 N 项"`, and disclaimer `"依据平台规则库，不构成法律意见"`.
    - Appeal modal (`460px` width, `padding: 20px`, `rounded-card` `14px`, `1px` border, no shadow, frosted backdrop `65% + blur 8`) includes image selection chips, `"没查到的结果定义"` single-select chips (`结论判错` / `漏掉问题` / `依据引用错误` / `报告无法打开` / `其他`; reason required when `其他`), 3-line reason textarea, `"附图"`, and `"取消"` / `"提交申诉"` (Primary `32px`); initial focus on title, `Esc` returns focus to `"申诉"`.
12. **Unified Extension & Market Card + Page Skeleton (`8.1`–`8.5`)**:
    - **Page Skeleton (`8.5`)**: Both Own and Market views share `"扩展管理"` (`20px/28px 600`), top tabs converged to `市场 / 扩展包 / 连接器 / 技能` (no `智能体`), and a restrained `12px faint` boundary note (`内置基础工具在「账号与设置 › 工具目录」查看策略，知识库在「知识中心」管理`). Category bar `h-[38px] p-[3px] rounded-block (10px) 1px border bg-raised` (active item `h-[30px] rounded-control 6px 600 ink`, count `12px faint tabular-nums`) + Refresh + Search `260×32`. Grid `repeat(auto-fill, minmax(268px, 1fr))`, `gap: 14px`.
    - **Card Skeleton (`8.1`, `8.4`)**: `surface` bg, `1px` border, `rounded-card` (`14px`), `padding: 16px`, `gap: 8px`, `min-h-[152px]`; entire card is NOT clickable (only `"查看详情"` and action buttons are interactive); no hover bg change; selected card uses `1px brand/primary` border + `inset 1px`.
    - **Card Content Density (`8.4`)**: R1 Header (`IconTile 36 + Name 14/20 600 + Vendor 11/16 faint + Tag 18` + top-right Switch or `"安装"`; Market extension pack omits vendor) → R2 Intro (`13/20 muted`, max 2 lines) → R3 Single-line `12px faint tabular-nums` metadata strip (Extension Pack: `系统内置/市场扩展包 · 贡献能力`; Connector: `MCP/API/Webhook · 已验证账号`; Skill: `通用办公技能/跨境岗位技能 · 已选择 ≠ 已加载`; Market Workflows: `价格` / `交付物` / `需要的资料`, `12/18`) → R4 Footer (`border-t border-tertiary pt-[10px]`, `"查看详情"` left text button `32px` + `"免费试用 / 使用 / 登记需求"` right Secondary `32px`). Credentials, permissions, and source URL NEVER appear on cards (they belong in the Detail Drawer).
13. **Typography Alignment Table (`8.7`)**:
    - Page Title `20/28 600 ink`; Section/Drawer/Task Title `16/24 600 ink`; Card Name `14/20 600 ink`; Card Desc `13/20 muted` (Drawer 1-line intro `12/18`); Vendor/Meta `11/16 faint`; Card Tag `Tag 18 11 500`; Spec Row `12/18 label faint / value ink`; `"查看详情"` `13 500 muted`; Category Tab `13` (`600 ink` active); Card Button `13px` (`32px` height).
14. **Cross-Layer Architecture Alignment (Experts, Knowledge Hierarchy, Tool Directory & Runtime Intersection)**:
    - **Extension Taxonomy & Expert Unification**: Extensions strictly use `扩展包 / 连接器 / 技能` (zero `智能体` category in Extensions); `27 专家目录` unifies `53 位跨境主题专家与自建/团队专家`.
    - **Theme Expert 3-Part Assembly (`33`)**: Present `岗位 SOP 职责` + `岗位默认知识库（支持按角色沉淀 · 解绑不删库）` + `声明取用的扩展能力（技能 / 连接器 / 内置工具 · 关联技能名不等于已加载）` using flat `border-t border-border-tertiary` sections without nested boxes.
    - **Knowledge Accumulation Hierarchy (`39`)**: Maintain dual category (`本地库 / 外部连接（按需查询）`) and surface `岗位角色库 / 组织域库 / 业务域库` in `12px` metadata rows and drawer ownership fields.
    - **Tool Directory & Runtime Intersection (`42` / `76`)**: Permissions bind to atomic objects (`知识库 / 连接器 / 技能 / 内置工具`). `76 工具目录` distinguishes `Sage 系统内置工具（查文件 / 联网搜索 / 内置脚本与模板）` vs `来自扩展包/连接器的外部工具` and preserves `全局已注册 ≠ 当前任务可执行`. At every task runtime, compute `组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界` and record it in the audit ledger.


## Craft & De-Noising Addendum (v2.7 — Zero-Tampering Refinement)

> **Scope & Non-Regression:** Additive craft rules distilled from full-canvas refinement. These rules **do not** alter existing tokens (`theme-tokens.ts` / `theme-paints.ts`), the 5-theme triad matrix, 7-tier Dynamic Type (`--sage-fs-*`), 4-tier radii (`6 / 10 / 14 / 999px`), `256px` locked sidebar topology, `72ch / 780px` reading column, stylesheet cascade order (no `@layer`), file LOC budgets, or real-state / UI-T14–T18 contracts.

### 1. Borderless Trajectory & Zero Box-in-Box（无边框轨迹与去套娃边框）
- **Flat Execution Traces:** Session auxiliary traces (deep thinking, knowledge retrieval coverage, skill load receipts, tool technical details) MUST render as borderless flat disclosures aligned with `.sage-tech-detail-flat` (`styles-session-editorial.ts`): zero outer box border and zero shadow, anchored by a `2px` muted left rail, a single-line summary (`tabular-nums` duration/counts), and hairline-separated expandable details. Keep primary visual weight (~80%) on expert prose and actionable conclusions.
- **Zero Box-in-Box:** Level 1 static cards (home suggestions, attention aggregation card, extension rows, factual metric grids) MUST carry `box-shadow: none` and a single `1px solid var(--sage-border)` outer edge. Internal subdivisions MUST use `1px solid var(--sage-border-tertiary)` — strictly softer than `--sage-border` (**Inverted-Border Ban**) — and NEVER nest secondary bordered sub-cards inside static cards.

### 2. Single-Line Metadata Strip & Micro-Pill Restraint（单行元数据条与微胶囊收敛）
- **No Pill Stacking:** High-density headers and control footers (content review status bars, Composer bindings row, extension list rows) MUST NOT stack 4+ colored full-size pills horizontally.
- **Metadata Collapse:** Secondary attributes (version, source channel, tool count, baseline revision, timestamps) MUST collapse into a single-line `var(--sage-fs-sm)` (`12px`) `var(--sage-faint)` dot-separated strip or hairline-aligned metadata row. All numbers, versions, line numbers, queue ratios (`1 / N`), and relative timestamps MUST enforce `font-variant-numeric: tabular-nums` with optical baseline alignment.
- **Pill Padding Floor & Primary Action Cap:** Reserve `999px` pills strictly for high-signal semantic status and enforce `padding-block >= 4px` (no edge-touching glyphs, no wrapping inside pills). Each header or card region MUST contain at most **one** solid primary button; secondary actions step down to subtle outline or ghost treatments.

### 3. 400px Docked Drawer Flat Sectioning（400px 贴边抽屉扁平分段）
- **Docked Geometry:** Right-side detail drawers remain full-height docked at `400px` width (never centered modal overlays), separated from the main pane by a left `1px solid var(--sage-border)` + restrained `var(--sage-shadow)`. Pair a frosted sticky header with a sticky right-aligned action footer separated by `1px solid var(--sage-border-tertiary)` (max one solid primary button; destructive/uninstall actions isolated on the left).
- **Editorial Sectioning (No Nested Boxes):** Inside `24px` horizontal padding, divide drawer content (overview, tool inventory, permission boundaries, connection diagnostics) with `1px solid var(--sage-border-tertiary)` horizontal hairlines and `var(--sage-fs-xs)` / `var(--sage-fs-sm)` muted section labels rather than nested cards.
- **Narrow-Column Form Hygiene:** Form inputs, selectors, and credential fields use Tier 1 `6px` radius on the `4px / 8px` vertical grid (`16–20px` between field groups). Masked secrets, endpoints, ports, and quotas render in monospace (`Cousine`, `12px`, `tabular-nums`) with safe wrapping (`overflow-wrap: anywhere`) to guarantee zero horizontal overflow within `400px`.
- **Destructive Isolation:** Disconnect, revoke-credential, and uninstall controls MUST be separated from standard configuration by `>= 24px` whitespace and a `1px` divider, staying visually quiet until `:hover` or 2-step arming.

### 4. Dark-Mode Safe Highlighting & Contrast Guardrails（深色安全高亮与跨主题对比防线）
- **Luminance Steps over Bright Lines:** Across all 5 dark bases (`#0e0d0c`, `#0f151c`, `#0b0a14`, `#0c1416`, `#0a0a0a`) and Legacy Dark, establish hierarchy via subtle surface luminance steps (`canvas -> surface -> --sage-raised`) and subdued dark dividers strictly obeying Inverted-Border Ban. NEVER use bright-white inner dividers, neon outer glows, or decorative gradients.
- **Dark-Safe Semantic Highlights & Inline Diffs:** Citation hit highlights (`occurrenceRefs`) and content-review inline Diffs (add/delete) in dark mode MUST use low-luminance translucent semantic fills (muted amber / muted crimson / muted pine) paired with a `2px` left locator rail, maintaining foreground text contrast `>= 4.5:1`.
- **Inference Separation & Missing Values:** Model-inference blocks (`⚠️ 模型推断` under split query/compute contracts) MUST separate physically from backend factual metrics via `var(--sage-raised)` fill + a `3px` soft-amber left bar. Missing metrics (`"-"`) and honest state copy remain neutral and legible — NEVER coerced to `0` or styled as fatal crashes.
- **Disabled States & Theme Edge Guards:** NEVER use `opacity` (e.g., `opacity: 0.4`) for disabled, `missing_connector`, or `unauthorized` controls; use solid `var(--sage-raised)` fill + `var(--sage-faint)` ink (`>= 4.5:1` text, `>= 3.0:1` interactive borders). On `sharp-electric` light (`#ffffff`), Acid lime (`#c6f432`) MUST NEVER serve as foreground text or thin border stroke (badge fill with dark ink only).

### Quick Audit Gate（验收速查表）
| Check | Hard Requirement | Forbidden Pattern |
|---|---|---|
| Trajectory & Cards | `.sage-tech-detail-flat` (`2px` rail) + Level 1 zero-shadow outer `1px` border | Box-in-box bordered sub-cards; shadows on static cards |
| Dividers (Light & Dark) | `--sage-border-tertiary` strictly softer than `--sage-border` | Inner divider brighter than outer frame (Inverted-Border Ban) |
| Pills & Metadata | Single-line `12px` metadata strip; pills `padding-block >= 4px` | 4+ stacked colored pills; text touching pill edges or wrapping |
| Numbers & Alignment | `tabular-nums` on all metrics, counts, versions, line numbers, times | Proportional numerals jumping columns or misaligned baselines |
| Disabled & Contrast | Solid `--sage-raised` + `--sage-faint`; text `>= 4.5:1`, border `>= 3.0:1` | `opacity: 0.4` disabled states; `#c6f432` text on `#ffffff`; neutral `oklch` `color-mix` |

### 5. UI-T14–T18 Presentation & State-Machine Contracts（表现层契约与状态机规范）
- **Global Guardrails (Query/Compute Separation & No Silent Success):**
  1. **Strict DTO Fidelity:** UI MUST render backend DTO numeric values verbatim; NEVER compute ROI, profit margins, or FX conversions client-side.
  2. **Enum-Driven State:** Component states (`Success`, `Loading`, `Disabled`) MUST derive strictly from business enums (e.g., `operationState`), NEVER from LLM prose literals (`verdict`, `status: "done"`).
  3. **Markdown Action Circuit Breaker:** Any action-like link (`app://*`) emitted inside `remark/rehype` Markdown AST MUST be stripped or downgraded to inert plain text.
  4. **No Silent Success (`状态待核定`):** Prior to receiving a remote `revisionId`, even if HTTP returns `200`, action controls and status pills MUST display **状态待核定** (amber/neutral) and MUST NOT display green `已修改` / `已批准`.
- **UI-T14 / UI-T15 (`tool-results.ts` & `BusinessActionGroup` / `ActionDock`):**
  - Lenient Zod parsing for `table` and `key-values` DTOs with safe defaults (`align`, `format`) rather than refusing render.
  - On parse/projection exceptions, map to `type: 'fallback'` with sanitized raw payload in collapsed `techDetail` (`.sage-tech-detail-flat`) — never swallow errors.
  - `actions[]` disabled/unauthorized states route through solid `--sage-raised` + `--sage-faint` intercept styling (zero `opacity`).
- **UI-T16 (Commerce Diagnostics Card):**
  - Split card layout: top factual `traffic / funnel / spend` metrics vs. bottom `⚠️ 模型推断` analysis section.
  - When `spend.state === 'missing'`, render `"-"` or explicit placeholder text — NEVER coerce to `0` or blank to prevent false ROI interpretation.
- **UI-T17 (Market Insights Card):**
  - Visual framing driven by `evidenceLevel`: `high_confidence` (standard green rail), `supported_by_cases` (`N=<count>` badge), `speculative` (amber warning banner + explicit `纯推测`), `conflict` (two-column source comparison).
  - Clicking `occurrenceRefs` scrolls to and highlights the matching source snippet in viewport; when out of viewport, surface an explicit **查看原文档** fallback prompt.
- **UI-T18 (`review-reports-section.tsx` Audit Anti-False-Positive):**
  - Top verdict shows green **审核通过** ONLY when `riskSummary === 'no_known_risk' && coverageState === 'complete'`; partial coverage renders **已检查范围内未发现** (amber).
  - Replacements MUST target exact `occurrenceRefs` (`location + revisionId`) rather than `String.prototype.replace` by `quote`.
  - After clicking **采用全部**, lock into loading/pending until `newPackageRevisionId` arrives via polling/event, then transition to **待复核**.

## Architecture & Decision Registry

Authoritative specs, historical ADRs, Stitch design-system exports, and runtime gates remain linked from their single owners:

- Baseline architecture & gate table: [docs/architecture.md](../../docs/architecture.md), [ADR-0491](../../docs/adr/ADR-0491.md), [ADR-0542](../../docs/adr/ADR-0542.md), [ADR-0587](../../docs/adr/ADR-0587.md), [ADR-0589](../../docs/adr/ADR-0589.md).
- Static, session, Wave 1–4, Track 4 & Full-Closure craft specifications: [static surface spec](../../docs/specs/2026-12-01-static-shell-uiux-mece-upgrade-spec.md), [desktop reuse spec](../../docs/specs/2026-11-26-billing-accounts-desktop-reuse-spec.md), [full closure & Stitch redesign spec](../../docs/specs/2026-12-08-sage-full-closure-and-stitch-redesign-spec.md), [Figma alignment ADR-0631](../../docs/adr/ADR-0631.md), [Wave 1 ADR-0635](../../docs/adr/ADR-0635.md), [Wave 2 ADR-0636](../../docs/adr/ADR-0636.md), [Wave 2.5 ADR-0637](../../docs/adr/ADR-0637.md), [Wave 3 ADR-0638](../../docs/adr/ADR-0638.md), [Wave 4 ADR-0639](../../docs/adr/ADR-0639.md), [Track 4A ADR-0640](../../docs/adr/ADR-0640.md), [Track 4B ADR-0641](../../docs/adr/ADR-0641.md), [Full Closure & Stitch Dialog Redesign ADR-0642](../../docs/adr/ADR-0642.md), [UI/UX Waves Roadmap](../../docs/plans/2026-12-07-sage-uiux-craft-waves-plan.md), [Full Closure Execution Tickets](../../docs/plans/2026-12-08-sage-full-closure-and-stitch-redesign-tickets.md), [Stitch design assets](../../assets/stitch-design-system/README.md).
- Automated lint script: run `pnpm run design:lint` (wraps `npx --yes @google/design.md@0.4.0 lint apps/sage-shell/DESIGN.md`; kept outside offline `pnpm run gate` so local CI stays network-independent).
- Asset & bundle budget lineage: [ADR-0544](../../docs/adr/ADR-0544.md), [ADR-0545](../../docs/adr/ADR-0545.md), [ADR-0592](../../docs/adr/ADR-0592.md), [ADR-0599](../../docs/adr/ADR-0599.md), [ADR-0608](../../docs/adr/ADR-0608.md).
- Guardrail suites: `test/theme-tokens.spec.ts`, `test/style-matrix.spec.ts`, `test/theme-a2.spec.ts`, `test/product-app/desktop-design-scale.spec.ts`, `test/product-app/desktop-design-md-sync.spec.ts`, `test/product-app/desktop-static-surface-scale.spec.ts`, `test/product-app/desktop-copy-voice.spec.ts`, `test/product-app/desktop-orphan-classes.spec.ts`.
