---
version: 3.0-atelier
name: Sage Desktop Atelier
description: Business-oriented desktop workstation (ADR-0730 · Wave D8.8 default sage 商务 · 稳重 theme) unifying Cool Slate light and Midnight Slate dark surfaces, 5-level solid tonal surface ladder, deep slate-blue signal restraint, concentric 14px card radii, WCAG AA/high-contrast accessibility, and Chromium 136+ CSS primitives. Preserves Atelier 3.0 fashion-editorial (12px) as a built-in theme and Stitch 162-screen reference baseline.
colors:
  primary: "#0f172a"
  on-primary: "#f8fafc"
  primary-hover: "#1e293b"
  brand: "#396397"
  unread: "#396397"
  on-brand: "#ffffff"
  canvas: "#f8fafc"
  sidebar: "#eff3f7"
  surface: "#ffffff"
  raised: "#e8eef5"
  overlay: "#dde6f0"
  ink: "#0f172a"
  muted: "#3e4c5e"
  faint: "#556270"
  quaternary: "#94a3b8"
  border: "#e2e8f0"
  border-tertiary: "#e6ecf2"
  success: "#1f7a54"
  warning: "#b46914"
  danger: "#b53d24"
  success-soft: "#edf6f1"
  warning-soft: "#fbf4e9"
  danger-soft: "#faeded"
  disabled: "#ebf0f5"
  disabled-text: "#556270"
  divider-hairline: "#e6ecf2"
  action-pressed: "#cfdbe8"
  tag-text: "#2c507d"
  dark-canvas: "#111822"
  dark-sidebar: "#0b1017"
  dark-surface: "#17202e"
  dark-raised: "#1e293a"
  dark-overlay: "#253347"
  dark-ink: "#f1f5f9"
  dark-muted: "#b6c2d2"
  dark-faint: "#97a6ba"
  dark-quaternary: "#47586e"
  dark-primary: "#f1f5f9"
  dark-on-primary: "#0f172a"
  dark-primary-hover: "#e2e8f0"
  dark-brand: "#7aa5dc"
  dark-unread: "#7aa5dc"
  dark-on-brand: "#0f172a"
  dark-border: "#253245"
  dark-border-tertiary: "#1f2a3c"
  dark-success: "#3fb884"
  dark-warning: "#e29a3b"
  dark-danger: "#e86f54"
  dark-success-soft: "#142620"
  dark-warning-soft: "#272015"
  dark-danger-soft: "#291a1e"
  dark-disabled: "#1e293a"
  dark-disabled-text: "#97a6ba"
  dark-divider-hairline: "#1d2738"
  dark-action-pressed: "#2d3d54"
  dark-tag-text: "#b8d2f2"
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
  control: 8px
  block: 10px
  card: 14px
  modal: 16px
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
  button-primary-dark-hover:
    backgroundColor: "{colors.dark-primary-hover}"
    textColor: "{colors.dark-on-primary}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
    padding: "{spacing.sm} {spacing.lg}"
  button-pressed:
    backgroundColor: "{colors.action-pressed}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
  button-pressed-dark:
    backgroundColor: "{colors.dark-action-pressed}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
  button-disabled:
    backgroundColor: "{colors.disabled}"
    textColor: "{colors.disabled-text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
  button-disabled-dark:
    backgroundColor: "{colors.dark-disabled}"
    textColor: "{colors.dark-disabled-text}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
  badge-unread:
    backgroundColor: "{colors.unread}"
    textColor: "{colors.on-brand}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  badge-dark-unread:
    backgroundColor: "{colors.dark-unread}"
    textColor: "{colors.dark-on-brand}"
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
  input-placeholder:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.faint}"
    typography: "{typography.body-sm}"
  input-placeholder-dark:
    backgroundColor: "{colors.dark-canvas}"
    textColor: "{colors.dark-faint}"
    typography: "{typography.body-sm}"
  decorative-cue-quaternary:
    backgroundColor: "{colors.quaternary}"
    width: 2px
  decorative-cue-quaternary-dark:
    backgroundColor: "{colors.dark-quaternary}"
    width: 2px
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
  divider-hairline:
    backgroundColor: "{colors.divider-hairline}"
    textColor: "{colors.ink}"
  surface-dark-canvas:
    backgroundColor: "{colors.dark-canvas}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.body-md}"
  surface-dark-faint:
    backgroundColor: "{colors.dark-canvas}"
    textColor: "{colors.dark-faint}"
    typography: "{typography.caption-sm}"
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
  surface-dark-border:
    backgroundColor: "{colors.dark-border}"
    textColor: "{colors.dark-ink}"
  surface-dark-border-subtle:
    backgroundColor: "{colors.dark-border-tertiary}"
    textColor: "{colors.dark-ink}"
  divider-hairline-dark:
    backgroundColor: "{colors.dark-divider-hairline}"
    textColor: "{colors.dark-ink}"
  status-success:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.success}"
    typography: "{typography.badge-xs}"
  status-warning:
    backgroundColor: "{colors.warning}"
    width: 3px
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
  tag-editorial:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.tag-text}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-editorial-dark:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-tag-text}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    typography: "{typography.badge-xs}"
    rounded: "{rounded.pill}"
    padding: "{spacing.xs} {spacing.sm}"
  tag-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.ink}"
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
    rounded: "{rounded.modal}"
    padding: "{spacing.xl}"
  dialog-modal-dark:
    backgroundColor: "{colors.dark-surface}"
    textColor: "{colors.dark-ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.modal}"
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

# Sage Desktop Design System (3.0 Atelier)

## Overview

Sage is a task-oriented executive desktop workstation crafted for **cross-border e-commerce outbound teams** (Amazon, TikTok Shop, Shopify, ERP sync, and listing/ad compliance): a calm, minimalist editorial studio where sellers delegate multi-marketplace operations, audit grounded evidence, and authorize high-stakes writes with zero ambiguity.

Its default shipped business identity (**`sage` / 商务 · 稳重 · ADR-0730 Wave D8.8**) uses crisp cool-slate light stock (`#f8fafc` canvas / `#eff3f7` rail) paired with midnight-slate dark surfaces (`#111822` canvas / `#0b1017` rail): generous margin cadence, hairline internal dividers (`#e6ecf2` / `#1d2738`) instead of nested cages, high-contrast Slate Ink (`#0f172a` / `#f1f5f9` dark), `14px` card corners, and a restrained Slate Blue brand signal (`#396397` light / `#7aa5dc` dark) strictly adhering to the 92/6/2 color economy. The warm **`fashion-editorial` / 时尚 · 编辑 · Atelier 3.0** theme (`#fcfbf8` / `#12110f`, `#b85a3a` / `#e07a57`, `12px` card radius) remains a complete built-in theme and the Stitch 162-screen reference baseline.

Online Stitch SageOS (`projects/11167952065278097692`, 172 total boards = **162 App screens** + 3 Layer 0 spec boards + 5 Web archive + 2 Prototype) and `docs/design/DESIGN-3.0-ATELIER.md` (including its `ADR-0730` default business section) define the functional floor and locked left navigation topology. This `DESIGN.md` (aligned with Google Stitch v0.4.0, Atelier 3.0 single-source tokens, and verified against `resolveSageStyleTokens('sage' | 'fashion-editorial', 'light' | 'dark')` by `test/product-app/desktop-design-md-sync.spec.ts`) is the normative token and craft contract.

## Colors

All color tokens live exclusively in [theme-tokens.ts](src/product/theme-tokens.ts) and [theme-paints.ts](src/product/theme-paints.ts); shipped stylesheets NEVER declare raw hex, `rgb()`, `hsl()`, or linear-gradient literals, and NEVER redeclare `--sage-*` variables outside the token owner.

### Semantic Palette (Default `sage` · 商务 · 稳重 · ADR-0730)

- **Slate Ink (`#0f172a`) / Cool Canvas (`#f8fafc`)**: Primary CTA fill (`primary`) and foreground (`on-primary`), stepping to Slate Hover (`#1e293b`) on pointer hover; in dark mode inverted cleanly to Ice Slate (`#f1f5f9`) with Midnight Ink (`#0f172a`) and `#e2e8f0` hover.
- **Slate Blue (`#396397`) / Pure White (`#ffffff`) / Dark Slate Blue Signal (`#7aa5dc`)**: Brand accent and unread indicator reserved strictly for focus rings, active markers, and high-salience badges (`<= 2%` visual area); zero warm terracotta bleed on default `sage` surfaces.
- **Cool Slate 5-Level Ladder (`S0 #eff3f7` Rail / `S1 #f8fafc` Canvas / `S2 #ffffff` Sheet / `S3 #e8eef5` Tonal Well / `S4 #ffffff` Floating Stage + `#dde6f0` Overlay)**: Light tonal substrate ladder separating Level 0 canvas from Level 1 cards and nested controls, framed by `#e2e8f0` borders and `#e6ecf2` hairlines.
- **Midnight Slate 5-Level Ladder (`S0 #0b1017` Rail / `S1 #111822` Canvas / `S2 #17202e` Sheet / `S3 #1e293a` Tonal Well / `S4 #222f42` Floating Stage + `#253347` Overlay)**: Hue-matched cool midnight slate dark ladder framed by `#253245` borders, `#1f2a3c` subtle borders, and `#1d2738` hairlines.
- **Solid Disabled, Placeholder & Decorative Quaternary (`#ebf0f5` / `#556270` light; `#1e293a` / `#97a6ba` dark; placeholders use `faint` for WCAG AA; non-text quaternary `#94a3b8` / `#47586e`)**: Dedicated solid tokens for disabled controls and accessible placeholders — NEVER simulate disabled text with `opacity < 1`.
- **Unique Semantic Palette — Botanical Pine (`#1f7a54` / `#3fb884`) · Amber Ochre (`#b46914` / `#e29a3b`) · Terracotta Alert (`#b53d24` / `#e86f54`) + Soft Tints (`success-soft` `#edf6f1` / `#142620`, `warning-soft` `#fbf4e9` / `#272015`, `danger-soft` `#faeded` / `#291a1e`)**: Sole semantic status colors and Tag 18 / inline alert substrates across all 162 App screens.

### Triadic 5-Theme System (Palette × Typography × 53 Employee Portraits)

Sage ships five complete triadic visual identities plus light/dark resolution (10 coherent surfaces; legacy `dark` stays only as a compatibility alias):

| Style ID | 中文名 | Canvas / Ink Character | Signature Accent | Paired Font Family | Paired 53-Expert Portrait Pack | Corner Identity (`--sage-radius`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `sage` (default) | 商务 · 稳重 | Cool Slate `#f8fafc` / Midnight Slate `#111822` | Slate Blue `#396397` / `#7aa5dc` + Slate Ink `#0f172a` | `Manrope` + `Noto Sans SC` | `photo` (`assets/experts/themed-avatars/photo/`) | `14px` (ADR-0730 default business card) |
| `fashion-editorial` | 时尚 · 编辑 | Editorial Alabaster `#fcfbf8` / Anodized Obsidian `#12110f` | Terracotta `#b85a3a` / `#e07a57` + Warm Charcoal `#1c1917` | `Manrope` + `Noto Sans SC` | `collage` (`assets/experts/themed-avatars/collage/`) | `12px` (Atelier 3.0 & Stitch 162-screen baseline) |
| `sharp-electric` | 新锐 · 电光 | Crisp white `#ffffff` / Deep violet-black `#0b0a14` | Electric indigo `#5b3df5` + Acid lime `#c6f432` | `Space Grotesk` + `Noto Sans SC` | `iso` (`assets/experts/themed-avatars/iso/`) | `16px` |
| `comfortable-legible` | 舒适 · 易读 | Paper white `#ffffff` / Pine-slate `#0c1416` | Deep teal `#0f5e6b` / `#2a7f8d` | `Atkinson Hyperlegible` + `Noto Sans SC` | `flat` (`assets/experts/themed-avatars/flat/`) | `12px` |
| `minimal-focus` | 极简 · 专注 | Pure paper `#ffffff` / Matte carbon `#0a0a0a` | Pure black `#111111` + Vermilion signal `#ff5b1f` | `Geist` + `Cousine` + `Noto Sans SC` | `line` (`assets/experts/themed-avatars/line/`) | `7px` |

### Tonal Hierarchy, Mixing & Contrast Rules

- **Primary Hover Discipline**: Solid primary CTAs (`.primary-button`, `.sg-button`, `.login-primary`, `.send-button`) MUST stay solid high-contrast on hover/press across all 5 themes via `color-mix(in oklab, var(--sage-primary) ...)` — NEVER revert to a pale `--sage-action-hover` wash.
- **Neutral User Bubbles**: Chat user bubbles use `--sage-bubble` / `--sage-ink` across all themes so conversation turns never compete with primary CTA buttons.
- **Perceptual Color Mixing (`in oklab`)**: All dynamic washes and translucent tints use `color-mix(in oklab, ...)` with an explicit solid fallback declared before `@supports` enhancement. Strictly ban `color-mix(in oklch, ...)` on neutrals or low-chroma greys (Chromium bug `565837690`).
- **Inverted-Border Ban**: `--sage-border-tertiary` and `--sage-divider-hairline` MUST ALWAYS stay visually quieter than `--sage-border` and `--sage-divider`.
- **WCAG AA + High-Contrast + Forced Colors**: Every active foreground/background pair across all 5 triadic themes AND the legacy `dark` compatibility alias (`DARK_MODE_STYLE`, ADR-0641) MUST meet `>= 4.5:1` for text/links/semantic indicators and `>= 3.0:1` for interactive borders (`border`, `brand-border`, `focus`, `field-border`). `@media (prefers-contrast: more)` elevates hairlines, borders, and opaque floating surfaces; `@media (forced-colors: active)` switches focus indicators to `outline: 2px solid Highlight` and preserves switches and status dots via system color tokens.

## Typography

Seven strict desktop font sizes at `standard` scale: `11 / 12 / 13 / 14 / 16 / 20 / 28 px` mapped 1:1 to Dynamic Type tokens `--sage-fs-xs / sm / body-sm / body / section / page / display` keyed on `:root[data-sage-text-scale="compact" | "standard" | "large" | "x-large"]` (persisted via `sage.settings.v1` `accessibility` family; `compact` = `10 / 11 / 12 / 12.5 / 14.5 / 18 / 25 px` with a `10px` floor; `large` = `12 / 13 / 14.5 / 16 / 18 / 22 / 30 px`; `x-large` = `13 / 15 / 16 / 18 / 20 / 25 / 34 px`). All desktop stylesheets consume `var(--sage-fs-*)` exclusively with zero bare `font-size: Npx` literals outside avatar-initial frames (ratcheted by `desktop-design-scale.spec.ts`, ADR-0640). Under `large` and `x-large`, prose adopts unitless `1.5` leading, headings use `1.28–1.4`, and single-line controls unlock `height: auto; min-height: 36px` so scaled glyphs never clip vertically. Avatar initials inside circular/squircle frames scale proportionally with avatar size and sit outside text hierarchy. Per-theme Latin packs (`Manrope`, `Space Grotesk`, `Atkinson Hyperlegible`, `Geist` + `Cousine`) load via `SAGE_STYLE_FONT_CSS` ([fonts.ts](src/product/fonts.ts)) and yield whenever `data-font-style="serif"` is active.

- **Role & Optical Tracking Mapping**:
  - `28px` (`-0.025em`): Home greeting (`home-hero-title`), first-run display H1, KPI hero numerals.
  - `20px` (`-0.02em`): Every page H1 (`PageHeader`, settings pane H1).
  - `16px` (`-0.012em`): Section `<h2>`, card group titles, dialog headers.
  - `14px` (`0` / `+0.01em` CJK body): Body copy, chat markdown prose (NEVER apply negative letter-spacing to CJK body prose), primary buttons, sidebar top-level items.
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
  - Standard left navigation rail: `256px` (`<=950px: 185px` → `<=860px: 52px` icon rail, `⌘\` expands; locked category topology — never reorder or rename sidebar groups); right rail narrow drawer threshold `1100px`. Dual-stage layout ratios: `52+548+840` at `1440px`, `52+412+560` at `1024px` (`101b`), `52+748` at `800px`.
  - Scroll stability: `scrollbar-gutter: stable` on primary scrolling regions; `.conversation` uses `scroll-behavior: auto` so programmatic stream-follow and history-prepend compensation stay `instant` without stutter, reserving `behavior: 'smooth'` strictly for explicit user click on the scroll-to-bottom pill.
  - Top-Line & Narrow/200% Zoom Discipline (`FRONTEND_ENGINEERING_ALIGNMENT.md §1.2`): Abolish the standalone `42px` full-row `.shell-topline` bar; instead render the `Zone 0` status capsule (`已就绪` / `待配置模型凭证` + notification bell) inline at the top-right of `PageHeader` on the 11 core level-1 list pages (`A01 / 15 / 15b / 48 / 54 / 27 / 39 / A14 / A15 / A17 / 57`) without adding extra topbar height. `.experts-page` / `.partition-page` own single-container flex scrolling (`flex: 1 1 auto; min-height: 0`) so scrolled cards never overlap status pills or spawn double scrollbars. Below `700px` (including `200%` zoom at `1280px`), `.sg-page-header-text` and `.sg-page-header-actions` reset `flex: 0 1 auto; width: 100%` so column stacking never inherits a `260px` vertical height void.
- **Cross-Border E-Commerce Editorial Craft**:
  - **Multi-Currency & SKU Precision**: All marketplace metrics (`USD / EUR / GBP / JPY`, SKU/ASIN/VAT/ROAS, lowercase `credits`, timestamps) use `tabular-nums` (`font-variant-numeric: tabular-nums`) and right-align numeric table columns so financial and compliance audits scan effortlessly. Always write `credits` in lowercase (never `Credits`).
  - **Restrained Luxury Whitespace**: Keep operational prose capped at `72ch`, separate sections with `24–32px` breathing room and `border-tertiary` hairlines rather than nested boxes, and strip marketing badges or decorative gradients from seller workspaces.

## Elevation & Depth

Follow the **One-Means-Per-Block** rule (`一档阴影 · 一个区块只用边框或阴影之一`): resting surfaces never combine a border and a drop shadow, and three distinct luminance/material layers govern depth:

1. **Level 0 · Substrate Canvas (`--sage-canvas`, transparent chat turns)**: Reading flow, home empty canvas, open assistant replies, section wrappers separated solely by generous spacing and hairline rules.
2. **Level 1 · Tonal Resting Cards (`--sage-surface` & `--sage-raised`, `box-shadow: none`)**: Static list rows, workspace cards, expert cards, settings groups, chat trace disclosures. Separated by tonal contrast + crisp `1px` outer border (`--sage-border`) with zero shadow.
3. **Level 2 · Floating Atmospheric Stage (`--sage-s4`, `--sage-shadow`)**: Applied strictly to floating overlays (`.session-header`, `.sage-action-dock`, `.sage-side-chat-drawer`, `.composer-advanced-popover`, `.ws-card-menu`, command palette, popovers, dialogs). Always declare solid `background: var(--sage-s4)` before any subtle translucency and revert cleanly under `prefers-reduced-transparency: reduce` and `prefers-contrast: more`.
4. **Scrim Tiers**:
   - **Modal Backdrop (`z-50`)**: `48%` warm scrim + subtle blur (`padding-bottom: 6vh` optical centering).
   - **Edge-Pinned Detail Drawer Scrim (`z-40`)**: `24%` full-viewport warm scrim, zero blur, paired with a `rounded-none`, zero-shadow, `1px` left-bordered drawer (`min(400px, 100vw)`).

## Shapes

Five discrete concentric radius tokens govern every surface across Atelier 3.0 (`R_outer = R_inner + P` concentric tolerance `<= 1px`):

- **Tier 1 · Controls (`8px`, `{rounded.control}`)**: Text inputs, selects, textareas, primary/secondary/ghost buttons, icon buttons, dialog close buttons, compact inline badges.
- **Tier 2 · Floating Menus, Popovers & Nested Blocks (`10px`, `{rounded.block}`)**: Context menus (`.small-menu`, `.usage-menu`, `.composer-slash-menu`, `.model-selector-menu`, `.composer-advanced-popover`, `.ws-card-menu`, `.sg-popover`), chat L1/L2 trace cards, code blocks, markdown table wrappers, reasoning disclosures, and the tactile `.send-button`.
- **Tier 3 · Resting Cards, Composer & User Bubbles (`14px` default `sage`, `{rounded.card}`)**: Standard `S2` workspace/workflow/expert cards, `.sage-action-dock`, main chat `.composer`, and user turn bubbles (`.sage-chat-user-bubble`, `.user-message > span`).
- **Tier 4 · Elevated Modals & Command Surfaces (`16px`, `{rounded.modal}`)**: All centered modal, confirmation, add-model (`70b`), workspace lockscreen (`69b`), and `⌘K` dialogs (`.sg-dialog`, `.settings-modal`, `.knowledge-dialog`, `.automation-dialog`, `.search-dialog`, `.d7-m70b`, `.sage-lockscreen-card`, `.topup-confirm-modal`).
- **Tier 5 · Semantic Pills & Chips (`999px`, `{rounded.pill}`)**: Context entry chips (`.composer-entry`), prompt suggestion chips, scroll-to-bottom pill, steer button, citation chips, status badges, facet chips, human avatars, and switches.

Theme-identity resting card corners consume `var(--sage-radius)` (`14px` `sage` default / `12px` `fashion-editorial` / `16px` `sharp-electric` / `12px` `comfortable-legible` / `7px` `minimal-focus`), while elevated modals (`16px`), floating menus (`10px`), controls (`8px`), and semantic pills (`999px`) preserve invariant architectural roundness across every theme.

## Components

- **Modal & Confirmation Dialog Anatomy (`ADR-0642` / Atelier 3.0)**: Every modal and confirmation dialog (`.sg-dialog`, `.settings-modal`, `.knowledge-dialog`, `.automation-dialog`, `.mcp-form`, `.sg-confirm-dialog`, `.sg-kickoff-card`, `.d7-m70b`, `.sage-lockscreen-card`) uses `16px` rounded corners, `24px` outer padding, `1px solid var(--sage-s4-border)` framing, restrained `--sage-shadow`, a structured header row (`padding-bottom: 12px; border-bottom: 1px solid var(--sage-divider-hairline)`), an `overscroll-behavior: contain` body, and a grounded right-aligned action footer (`padding-top: 12px; border-top: 1px solid var(--sage-divider-hairline)`) over a frosted optical-centered backdrop (`padding-bottom: 6vh`).
- **Action Hierarchy**: Maximum **one** solid primary button (`--sage-primary` / `--sage-primary-text`) per header/card section; secondary actions use tonal `--sage-raised` or outlined `--sage-surface` or quiet `.text-button` with unambiguous spacing (`gap: 8px`).
- **Action Dock & Trust Calibration (Wave 4 / ADR-0639)**: Urgent approvals, clarifications, estimate reviews, delivery acceptance, and quota pauses live inside `.sage-action-dock` (`z-30`) with tone-matched `3px` left rule (`danger` / `warning` / `brand`), explicit textual risk badge (`risk.badgeLabel`) alongside queue counter (`第 1 / N 项`), visible `<Checkbox>` grant scopes, automatic focus entry on activation, synchronous `inFlightRef` double-click protection, and 2-step arming + visual action separation (`.control-actions--high-risk`) for `high`-risk operations. When tool results carry observed URLs, `CiteStrip` explicitly separates `已核验` (`data-cite-trust="verified"`) from `模型外链` (`data-cite-trust="unverified"`).
- **Controls, Icons & Pickers**: Multi-option filters use Sliding Pill segmented bars or underline tabs (`.page-tabs`) with full roving `handleTablistKeyDown` keyboard support. Every UI glyph uses `<Icon>` SVG assets with size-compensated stroke weight (`12px: 2.0` / `14px: 1.75` / `16px: 1.6` / `>=18px: 1.5`) so small icons never look hair-thin next to text.
- **Sealed Multi-Theme Assets**: Built-in 53-expert avatars (`5 × 53 = 265` WebPs) and 5-theme OFL WOFF2 font binaries are build-sealed and served strictly by exact allowlist lookup under `dsh-app://app/assets/...`.

## Do's and Don'ts

- **Do** validate every static view, dialog, and live Chat turn across light and dark modes of default `sage` (`商务 · 稳重`, zero warm/terracotta bleed), `fashion-editorial` (Stitch 162-screen reference baseline), and all five theme styles at `1440px`, `1024px`, and `800px`.
- **Do** keep `styles-static-surface.ts` (`< 260`), `styles-session.ts` (`< 240`), `styles-workspace.ts` (`< 240`), `ui/styles-craft.ts` (`< 220`), and every file in `desktop/` (`< 800`) under line budgets.
- **Do** preserve `outline: 2px solid transparent; box-shadow: 0 0 0 2px var(--sage-focus)` on `:focus-visible` (plus explicit `outline: 2px solid Highlight` under `forced-colors: active`) so keyboard focus renders a single crisp ring and survives high-contrast forced colors.
- **Do** guard every pointer scrub/drag with a dead-zone (`4px` mouse / `8px` touch), `hasPointerCapture` check, `onLostPointerCapture`, and `window.blur` cleanup.
- **Don't** mutate, reorder, or rename left sidebar navigation categories or lock-protected frozen admission manifests (`2026-11-26-billing-accounts-asset-admission.json`, `2026-11-26-billing-accounts-desktop-surface-map.json`).
- **Don't** hide non-`read` connection/error banners (`.desktop-read[data-desktop-read="blocked"|"unavailable"|"loading"]`) or silence failed mode switches.
- **Don't** apply `scroll-behavior: smooth` globally to `.conversation`, nest bordered cards inside bordered cards, ship orphan CSS classes, or write `color-mix(in oklch, ...)` on greyscale tones.
- **Don't** write API keys, tokens, or secrets into `DESIGN.md`, `assets/stitch-design-system/`, or any repository file.

## Motion, Interaction Feel & Resilience

- **Purposeful Deceleration & Native CSS Springs (D5 / Atelier 3.0)**: Unified `var(--sage-motion)` (`160ms cubic-bezier(0.2, 0, 0, 1)`) for opacity/color fades paired with calibrated native Chromium `linear()` spatial springs (`300ms --spring-stage` for Live Artifact Stage & modals, `180ms --spring-pill` for Sliding Pill & switch knobs, `90ms --tactile-press` for button press) and `@starting-style` + `allow-discrete` interruptible transitions. Never import runtime animation libraries or use `transition: all`.
- **Touch Tolerance & Progressive Rendering**: Interactive controls declare `touch-action: manipulation`; compact `<= 28px` icon/chip buttons maintain `>= 28×28px` hit targets (and expand hit-slop to `>= 36px` / `44px` on coarse pointers), narrow (`<= 760px`) tab/stage strips apply `scroll-snap-type: x proximity`, task rows use `content-visibility: auto`, tool tables preview the first 50 rows with full CSV export, and long markdown replies keep O(1) block-memoized streaming even with global `[1]..[N]` citations.
- **Zero-Idle-Frame Invariant (`sage-idle-render`)**: ZERO infinite CSS animations or autonomous `requestAnimationFrame` loops may run while idle (`productFrames <= 2` over 60s). Streaming pulse/blink stays gated strictly on `[data-executing="true"]`.
- **Hysteresis, Persistence & Continuity (Wave 3 / ADR-0638 + Closure / ADR-0642)**: Scroll anchoring uses dual thresholds (`48px` engage / `120px` release) with rAF-throttled scroll checks; sidebar hovercards use enter (`350ms`) + exit (`180ms`) hysteresis and `role="tooltip"`; page navigation preserves per-page scroll position; main persists window geometry atomically (`window-state.v1`, `0600`) with multi-display `workArea` clamping while per-matter unsent drafts, command recents, and sidebar fold state persist across both renderer reloads (`session-window-bag`) and full app cold restarts (`sage.settings.v1` `uiSession` family, zero `localStorage`); live streaming replies mount inside a deterministic `t{N}:answer` `.sage-node-slot` so settling into durable history reconciles DOM nodes in place without losing text selection; active sends surface an immediate `.pending-send-echo` status bubble, background outages retain readable transcripts in `stale-offline` read-only mode with automatic reconnect sync, >4s settling delays preserve streamed replies in `settling-stale` with an inline resync control, low-risk local toggles expose `data-pending="true"` optimistic feedback with refusal rollback, sidebar menus/modals obey a single mutually-exclusive `SidebarOverlay` FSM, and React `DesktopErrorBoundary` protects the renderer root.
- **Reduced Motion**: `@media (prefers-reduced-motion: reduce)` collapses transitions, animations, and smooth scrolling immediately.

## Voice & Content Strategy

- **User-First Framing**: Answer what happened, what it means for the user, and what single action follows. Keep copy direct, restrained, and concrete.
- **Zero Internal Jargon**: NEVER expose `DSH`, `Harness`, `Host`, `Matter`, `Session`, `Playbook`, `Trigger`, `Issue`, `Token`, `Qoder`, `Zone 0`, `sha256`, `amazon_sp_api`, `ADR-`, `ERR_`, `matterRef`, `draftId`, `sessionId`, `requestId`, `playbookRef`, `回读`, or `投影` in visible user-facing text. Machine reason codes stay inside `data-reason` or collapsed `[data-tech-detail="true"]` blocks; write refusals route through `explainRefusal`.
- **Honest State Containers**: Every async, empty, or error surface renders via `StatePanel` or visible `.desktop-read` / `.shell-status` with explicit retry controls — never impersonate failures as empty lists or hide blocked banners.

## Implementation Role Aliases (Electron CSS Variables)

The shipped desktop shell consumes semantic CSS variables named `--sage-<role>`.
The roles below are **not additional colours**; each resolves to an existing token in this
document, so a theme change in the palette propagates automatically. `disabled` and
`disabled-text` stay solid (never `opacity`) and clear WCAG AA text contrast on their own background.

| Shell role | Resolves to | Note |
| --- | --- | --- |
| `primary-text` | `on-primary` | naming difference only |
| `unread-text` | `on-brand` | naming difference only |
| `focus` | `brand` | Slate Blue focus ring in default `sage` (`#396397` / `#7aa5dc`); Terracotta in `fashion-editorial` (`#b85a3a` / `#e07a57`) |
| `bubble` | `sidebar` | user bubble / row hover surface |
| `highlight` | `ink` | inverted text surface |
| `divider` | `border` | 1px separator |
| `divider-hairline` | own token | weaker than `border`; see colors |
| `brand-border` | `brand` | brand-tinted outline |
| `action` | `raised` | tonal secondary control fill (`S3`) |
| `action-hover` | `overlay` | secondary control hover |
| `action-pressed` | own token | secondary control press |
| `action-text` | `ink` | secondary control label |
| `brand-action` | `ink` | solid primary CTA fill |
| `brand-action-hover` | `primary-hover` | solid primary CTA hover |
| `tag-text` | own token | editorial tag ink |
| `disabled` | own token | solid disabled fill (`#ebf0f5` / `#1e293a` default `sage`, never opacity) |
| `disabled-text` | own token | AA >= 4.5:1 against `disabled` (`#556270` / `#97a6ba` default `sage`) |
| `accent` | `brand` | second signal colour for Atelier 3.0 |
| `attachment` | `raised` | attachment chip fill |
| `link` | `ink` | inline link ink |
| `field-border` | `brand` | focused field border |
| `canvas-tertiary` | `faint` | tertiary ink on canvas |

## Extracted Patterns & Surface Contracts (Atelier 3.0 · 162 App Screens)

The following normative contracts cover all **162 App screens** (172 total Stitch nodes including 3 Layer 0 spec boards, 5 Web archive, and 2 Prototype) so every screen and code surface stays consistent:

1. **Locked Left Navigation Rail & Responsive Collapse (`256px` / `185px` / `52px`)**:
   - **Exact Category Topology**: `42px` Electron drag header (`no-drag` buttons) → `*新任务` (`h-[36px]`, `rounded-block` `10px`, `surface` + `1px` border, `500 ink`, `⌘N`) & `搜索 ⌘K` → `工作` (`工作流` [确定性交付入口，无未读红点角标], `进行中 6`, `收件 9`, `成果`) → `资源` (`专家`, `知识中心`, `扩展`, `自动化`) → `工作区` + `全部任务` (固定 3 项：`全部任务` + 2 个工作区条目, strictly **below `资源 / 自动化`**) → `44px` bottom-left `账号与设置` (`28px` pure-circle user avatar + `账号与设置` + `本期已用 1,180 credits`). Standard nav rows are `h-[34px]`, `px-[10px]`, `rounded-control` (`8px`), `14px` (active = `S2` floating card + `500 ink`).
   - **Responsive Shell Tiers**:
     - `>=1100px` (`1440px` / `1280px`): `256px` full sidebar + main workspace + optional right rail, or `52+548+840` dual-stage split.
     - `<=1100px` (`1024px` `101` / `101b`): Right rail collapses behind top-right `进度与成果`, or `52+412+560` compact dual-stage split (`101b`).
     - `<=950px`: Left rail narrows to `185px`.
     - `<=860px` (`800px` compact rail): `52px` icon-only rail (`w-[52px]`, `⌘\` expands; `x<78, y<38` traffic-light safe zone) where every icon link AND the bottom circular avatar trigger MUST carry explicit `title` and `aria-label`.
     - `<=700px`: Drawer / `157px` narrow adaptation.
   - **Sidebar-less Exceptions**: Only `01 登录`, `01b 启动安全门控`, `02 首次引导`, `83 四类通用异常态`, and `83b 首日零数据空状态规范矩阵` omit `<aside>`.
   - **Placeholder Convention**: Unsettled commercial pricing, registration counts, and credits hold figures MUST be clearly marked as placeholders in spec/mock data and never hard-coded as final billing commitments.
2. **Settings Dual-Rail Shell & Interactive Control Semantics**:
   - **Active Highlight Separation**: Inside any Settings subpage (`210px` inner settings nav with 12 locked items and `2×14px` Terracotta active bar + `max-w-[820px..840px]` detail pane), the main `256px` sidebar highlights ONLY bottom-left `账号与设置` — never a `工作` item (`收件` / `进行中`).
   - **Accessible Interactive Primitives**:
     - Toggle switches MUST be `<button type="button" role="switch" aria-checked="true|false" aria-label="...">` (enterprise-locked switches add `disabled aria-disabled="true" cursor-not-allowed` with solid `--sage-disabled` track + `--sage-disabled-text` knob — never `opacity`).
     - Theme cards, routing strategy cards, and segmented controls MUST use `role="radiogroup"` + `<button type="button" role="radio" aria-checked="true|false">`.
     - Filter chip groups MUST use `<button type="button" aria-pressed="true|false">`.
     - Native `<select>` controls MUST use `pl-md pr-2xl py-xs` so the dropdown chevron never crowds option text.
3. **Status Pill Vertical Padding Floor (`py-xs`)**:
   - Bordered status pills (`已保存`, `使用中`, `已连接`, `低风险只读`, `高危写入`, `企业策略已锁定`, `当前设备`) MUST use `py-xs` (`4px`) vertical padding — never `py-0` — to prevent glyph-to-border crowding and contrast measurement artifacts.
4. **5-Theme Contrast Calibration & Dynamic Type `x-large` (`13–34px`)**:
   - High-chroma light accents are calibrated to `>= 4.5:1` WCAG AA across all resting substrates; every theme loads `Manrope` + `Noto Sans SC` fallback alongside its paired Latin face.
   - Under `x-large` (`13 / 15 / 16 / 18 / 20 / 25 / 34 px`), prose uses unitless `line-height: 1.5` and single-line controls unlock `min-height: 36px; height: auto` (`.ctrl-xlarge`) so scaled glyphs never clip.
5. **Offline Resilience & Honest State Containers**:
   - Background network outages transition sessions to `stale-offline` read-only mode with a visible status banner, preserved local draft footer (`本地草稿 · 本期 1,180 credits`), and explicit retry action (`A12`); empty, offline, permission-denied, and quota states render honestly via `StatePanel` (`83` / `83b`).
6. **Button Hierarchy, Tag 18, Switch & Icon Geometry**:
   - **Buttons (3-Level Height Lock + `whitespace-nowrap`)**: `36px` (`h-9`, PageHeader top-right primary action), `32px` (`h-8`, standard Primary/Secondary/Text buttons, `px-4` / `px-3`, `13px/18px 500`, max 1 solid Primary per screen/section), and `28px` (`h-7`, compact inline/toolbar actions). Every single-line button enforces `whitespace-nowrap` and `text-box: trim-both cap alphabetic`. Disabled buttons use solid `--sage-disabled` (`#f1ede5` / `#201d19`) bg + `--sage-disabled-text` (`#6b655d` / `#8e867b`) (never `opacity < 1`).
   - **Tag 18 (`Tag`)**: `18px` height (`rounded-pill` `999px`, `px-2`, `11px 500`) across 7 semantic variants (`neutral`, `info`, `success`, `warning`, `danger`, `outline`, `emphasis`).
   - **Switch**: `36 × 22px` pill (`role="switch"`, `rounded-pill`, `1px` border, `14px` knob, `180ms --spring-pill`); On = `primary` fill + inverse knob; Off = `raised` fill + `faint` knob.
   - **IconTile / IconButton / StepMarker**: `IconTile 36px` (`rounded-block` `10px`), `IconButton 28px` (`rounded-control` `8px`, min `28×28px` hit target), `StepMarker 20px` (`rounded-pill`).
   - **Lowercase `credits` Hard Constraint**: All UI copy, badges, sidebars, and quote cards MUST write `credits` in lowercase (never `Credits`).
7. **StatePanel, Toast & Three-Location Failure Feedback**:
   - **Read failure (`A14b`)**: Full-area `StatePanel` (`44px` icon tile `rounded-card` `12px` → `16px/24px 600` title → `13px/22px muted` description → max 2 buttons, e.g. `"扩展暂时无法读取"` + `"重试"`). Never impersonate a read failure as an empty list.
   - **Refresh failure (`A14c`)**: Keep existing list intact and show an inline top banner with `"重试"`.
   - **List operation failure (`A20b`)**: Bottom-right `Toast` (`z-70`, `44px` height, `rounded-card` `12px`, `--sage-shadow`) naming the target object + `"重试"`. Undo toasts auto-dismiss after `5s`; failure toasts use `danger` fill and do NOT auto-dismiss (`×` close).
   - **Drawer operation failure (`A21b`)**: Inline `12px/18px danger` text directly below the action button — never spawn a Toast.
   - **Pre-launch blank exception**: Market Workflows (`市场·工作流`) and Market Extension Packs (`市场·扩展包`) leave the grid blank before launch without a `StatePanel`.
8. **Edge-Pinned Detail Drawer (`z-40`, LL 12-03 Exception)**:
   - `fixed` (`top/right/bottom: 0`, `z-index: 40`), width `min(400px, 100vw)`, **right-angle corners (`rounded-none`), zero shadow, `1px` left `border`**.
   - Full-viewport warm scrim (`24%`), zero blur, covers top bar and sidebar; click scrim or press `Esc` to close; focus moves into the drawer on open (`role="dialog" aria-modal="true"`).
   - Body padding `44px 24px 32px`; title `16px/24px 600 ink`, subtitle `12px faint`; price box uses `sidebar` bg, `rounded-block` (`10px`), `padding: 12px 14px`, price `14px 500 ink`.
   - Three content variants: Own Workflow (`筹备中` primary `"登记需求"`), Market Workflow (`认证供应商` + intro + `"使用"` + price/deliverables/required materials), and Extension (Header `IconTile 36 + Name 16/24 600 + *Category · Version · Source 12 faint + Close` → 1-line intro `12/18 muted` → flat `1px border-tertiary` sections for `此扩展包贡献的能力` [Extension Pack] / `账号与授权凭据状态 → 暴露的外部服务工具 → 关联知识库 → 最近操作与折叠诊断` [Connector] / `运行声明需要的能力（依赖）` [Skill] → Permission / Version history collapsed).
9. **5-Row Quote Card (`5.3`, Cross-Platform Parity)**:
   - Card `max-w-[680px]`, `padding: 16px 18px`, `1px` border, `rounded-block` (`10px`); title `"需要你确认 · 工作流报价"` (never mention `"Sage Store"` in App session body).
   - `88px 1fr` grid (`dt faint`, `dd ink`, `13px`): `交付物`, `本次依据`, `预计消耗`, `credits ⓘ` (explains compliant-only billing, 3-day appeal window, placeholder hold price), `报价有效`.
   - Actions: `"✓ 使用"` (Primary) + `"看详情"` (Secondary) + `"不用了"` (Text button).
10. **4-Step Progress Bar & Mid-Run Cancellation (`5.4`, `5.7`)**:
    - Task layout: Main column `max-w-[760px]` + Right rail `311px` (or `840px` Live Artifact Stage; `<=1100px` collapses to `52+412+560` or overlay drawer with `inert + visibility: hidden` when closed; task title `16px/24px 600`).
    - 4 fixed steps: `上传资料` → `确认报价` → `逐张审核` → `交付与验收` (`done`, `awaiting_user`, `running`, `queued`).
    - Running (`A07`) exposes right-side text button `"取消运行"`. Cancelled (`A07b`) delivers & bills reviewed items per quote, leaves unreviewed items unbilled, returns held credits, and displays status tag `"已取消 · 交付 N 张"`.
11. **Audit Report Card & 460px Appeal Modal (`5.5`, `5.6`)**:
    - Report card displays `内容审核报告 · N 张图`, summary tags (`不符合 N · 无法判断 N · 未计费 N`), `"下载汇总表"`, category filter tabs, `rounded-block` (`10px`) thumbnail strip with issue count badges, numbered issue list (including `不合格 · 未计费` for unanalyzable images), `"展开符合的 N 项"`, and disclaimer `"依据平台规则库，不构成法律意见"`.
    - Appeal modal (`460px` width, `padding: 20px`, `rounded-modal` `16px`, `1px` border, frosted backdrop `48%`) includes image selection chips, `"没查到的结果定义"` single-select chips (`结论判错` / `漏掉问题` / `依据引用错误` / `报告无法打开` / `其他`; reason required when `其他`), 3-line reason textarea, `"附图"`, and `"取消"` / `"提交申诉"` (Primary `32px`); initial focus on title, `Esc` returns focus to `"申诉"`.
12. **Unified Extension & Market Card + Page Skeleton (`8.1`–`8.5`)**:
    - **Page Skeleton (`8.5`)**: Both Own and Market views share `"扩展管理"` (`20px/28px 600`), top tabs converged to `市场 / 扩展包 / 连接器 / 技能` (no `智能体`), and a restrained `12px faint` boundary note (`内置基础工具在「账号与设置 › 工具目录」查看策略，知识库在「知识中心」管理`). Category bar `h-[38px] p-[3px] rounded-block (10px) 1px border bg-raised` (active item `h-[30px] rounded-control 8px 600 ink`, count `12px faint tabular-nums`) + Refresh + Search `260×32`. Grid `repeat(auto-fill, minmax(268px, 1fr))`, `gap: 14px`.
    - **Card Skeleton (`8.1`, `8.4`)**: `surface` bg, `1px` border, `rounded-card` (`12px`), `padding: 16px`, `gap: 8px`, `min-h-[152px]`; entire card is NOT clickable (only `"查看详情"` and action buttons are interactive); no hover bg change; selected card uses `1px brand/primary` border + `inset 1px`.
    - **Card Content Density (`8.4`)**: R1 Header (`IconTile 36 + Name 14/20 600 + Vendor 11/16 faint + Tag 18` + top-right Switch or `"安装"`; Market extension pack omits vendor) → R2 Intro (`13/20 muted`, max 2 lines) → R3 Single-line `12px faint tabular-nums` metadata strip (Extension Pack: `系统内置/市场扩展包 · 贡献能力`; Connector: `MCP/API/Webhook · 已验证账号`; Skill: `通用办公技能/跨境岗位技能 · 已选择 ≠ 已加载`; Market Workflows: `价格` / `交付物` / `需要的资料`, `12/18`) → R4 Footer (`border-t border-tertiary pt-[10px]`, `"查看详情"` left text button `32px` + `"免费试用 / 使用 / 登记需求"` right Secondary `32px`). Credentials, permissions, and source URL NEVER appear on cards (they belong in the Detail Drawer).
13. **Typography Alignment Table (`8.7`)**:
    - Page Title `20/28 600 ink`; Section/Drawer/Task Title `16/24 600 ink`; Card Name `14/20 600 ink`; Card Desc `13/20 muted` (Drawer 1-line intro `12/18`); Vendor/Meta `11/16 faint`; Card Tag `Tag 18 11 500`; Spec Row `12/18 label faint / value ink`; `"查看详情"` `13 500 muted`; Category Tab `13` (`600 ink` active); Card Button `13px` (`32px` height).
14. **Cross-Layer Architecture Alignment (Experts, Knowledge Hierarchy, Tool Directory & Runtime Intersection)**:
    - **Extension Taxonomy & Expert Unification**: Extensions strictly use `扩展包 / 连接器 / 技能` (zero `智能体` category in Extensions); `27 专家目录` unifies `53 位跨境主题专家与自建/团队专家`.
    - **Theme Expert 3-Part Assembly (`33`)**: Present `岗位 SOP 职责` + `岗位默认知识库（支持按角色沉淀 · 解绑不删库）` + `声明取用的扩展能力（技能 / 连接器 / 内置工具 · 关联技能名不等于已加载）` using flat `border-t border-border-tertiary` sections without nested boxes.
    - **Knowledge Accumulation Hierarchy (`39`)**: Maintain dual category (`本地库 / 外部连接（按需查询）`) and surface `岗位角色库 / 组织域库 / 业务域库` in `12px` metadata rows and drawer ownership fields.
    - **Tool Directory & Runtime Intersection (`42` / `76`)**: Permissions bind to atomic objects (`知识库 / 连接器 / 技能 / 内置工具`). `76 工具目录` distinguishes `Sage 系统内置工具（查文件 / 联网搜索 / 内置脚本与模板）` vs `来自扩展包/连接器的外部工具` and preserves `全局已注册 ≠ 当前任务可执行`. At every task runtime, compute `组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界` and record it in the audit ledger.

## Craft & De-Noising Addendum (Atelier 3.0 — Zero-Tampering Refinement)

> **Scope & Non-Regression:** Additive craft rules distilled from full-canvas refinement across all 162 App screens. These rules keep the Atelier 3.0 token single-source (`theme-tokens.ts` / `theme-paints.ts`), the 5-theme triad matrix, 7-tier Dynamic Type (`--sage-fs-*`), 5-tier concentric radii (`8 / 10 / 12 / 16 / 999px`), `256px` locked sidebar topology, `72ch / 780px` reading column, stylesheet cascade order (no `@layer`), file LOC budgets, and real-state / UI-T14–T18 contracts intact.

### 1. Borderless Trajectory & Zero Box-in-Box（无边框轨迹与去套娃边框）
- **Flat Execution Traces:** Session auxiliary traces (deep thinking, knowledge retrieval coverage, skill load receipts, tool technical details) MUST render as borderless flat disclosures aligned with `.sage-tech-detail-flat` (`styles-session-editorial.ts`): zero outer box border and zero shadow, anchored by a `2px` muted left rail, a single-line summary (`tabular-nums` duration/counts), and hairline-separated expandable details. Keep primary visual weight (~80%) on expert prose and actionable conclusions.
- **Zero Box-in-Box:** Level 1 static cards (home suggestions, attention aggregation card, extension rows, factual metric grids) MUST carry `box-shadow: none` and a single `1px solid var(--sage-border)` outer edge. Internal subdivisions MUST use `1px solid var(--sage-border-tertiary)` — strictly softer than `--sage-border` (**Inverted-Border Ban**) — and NEVER nest secondary bordered sub-cards inside static cards.

### 2. Single-Line Metadata Strip & Micro-Pill Restraint（单行元数据条与微胶囊收敛）
- **No Pill Stacking:** High-density headers and control footers (content review status bars, Composer bindings row, extension list rows) MUST NOT stack 4+ colored full-size pills horizontally.
- **Metadata Collapse:** Secondary attributes (version, source channel, tool count, baseline revision, timestamps) MUST collapse into a single-line `var(--sage-fs-sm)` (`12px`) `var(--sage-faint)` dot-separated strip or hairline-aligned metadata row. All numbers, versions, line numbers, queue ratios (`1 / N`), and relative timestamps MUST enforce `font-variant-numeric: tabular-nums` with optical baseline alignment.
- **Pill Padding Floor & Primary Action Cap:** Reserve `999px` pills strictly for high-signal semantic status and enforce `padding-block >= 4px` (no edge-touching glyphs, no wrapping inside pills). Each header or card region MUST contain at most **one** solid primary button; secondary actions step down to subtle outline or ghost treatments.

### 3. 400px Docked Drawer Flat Sectioning（400px 贴边抽屉扁平分段）
- **Docked Geometry:** Right-side detail drawers remain full-height docked at `400px` width (never centered modal overlays), separated from the main pane by a left `1px solid var(--sage-border)` with zero shadow (`rounded-none`, `z-40`). Pair a sticky header with a sticky right-aligned action footer separated by `1px solid var(--sage-border-tertiary)` (max one solid primary button; destructive/uninstall actions isolated on the left).
- **Editorial Sectioning (No Nested Boxes):** Inside `24px` horizontal padding, divide drawer content (overview, tool inventory, permission boundaries, connection diagnostics) with `1px solid var(--sage-border-tertiary)` horizontal hairlines and `var(--sage-fs-xs)` / `var(--sage-fs-sm)` muted section labels rather than nested cards.
- **Narrow-Column Form Hygiene:** Form inputs, selectors, and credential fields use Tier 1 `8px` radius on the `4px / 8px` vertical grid (`16–20px` between field groups). Masked secrets, endpoints, ports, and quotas render in monospace (`Cousine`, `12px`, `tabular-nums`) with safe wrapping (`overflow-wrap: anywhere`) to guarantee zero horizontal overflow within `400px`.
- **Destructive Isolation:** Disconnect, revoke-credential, and uninstall controls MUST be separated from standard configuration by `>= 24px` whitespace and a `1px` divider, staying visually quiet until `:hover` or 2-step arming.

### 4. Dark-Mode Safe Highlighting & Contrast Guardrails（深色安全高亮与跨主题对比防线）
- **Luminance Steps over Bright Lines:** Across all 5 dark bases (`#12110f`, `#0f151c`, `#0b0a14`, `#0c1416`, `#0a0a0a`) and Legacy Dark, establish hierarchy via subtle surface luminance steps (`canvas -> surface -> --sage-raised`) and subdued dark dividers strictly obeying Inverted-Border Ban. NEVER use bright-white inner dividers, neon outer glows, or decorative gradients.
- **Dark-Safe Semantic Highlights & Inline Diffs:** Citation hit highlights (`occurrenceRefs`) and content-review inline Diffs (add/delete) in dark mode MUST use low-luminance translucent semantic fills (muted amber / muted crimson / muted pine) paired with a `2px` left locator rail, maintaining foreground text contrast `>= 4.5:1`.
- **Inference Separation & Missing Values:** Model-inference blocks (`⚠️ 模型推断` under split query/compute contracts) MUST separate physically from backend factual metrics via `var(--sage-raised)` fill + a `3px` soft-amber left bar. Missing metrics (`"—"`) and honest state copy remain neutral and legible — NEVER coerced to `0` or styled as fatal crashes.
- **Disabled States & Theme Edge Guards:** NEVER use `opacity` (e.g., `opacity: 0.4`) for disabled, `missing_connector`, or `unauthorized` controls; use solid `var(--sage-disabled)` fill + `var(--sage-disabled-text)` ink (`>= 4.5:1` text, `>= 3.0:1` interactive borders). On `sharp-electric` light (`#ffffff`), Acid lime (`#c6f432`) MUST NEVER serve as foreground text or thin border stroke (badge fill with dark ink only).

### Quick Audit Gate（验收速查表）
| Check | Hard Requirement | Forbidden Pattern |
|---|---|---|
| Trajectory & Cards | `.sage-tech-detail-flat` (`2px` rail) + Level 1 zero-shadow outer `1px` border | Box-in-box bordered sub-cards; shadows on static cards |
| Dividers (Light & Dark) | `--sage-border-tertiary` strictly softer than `--sage-border` | Inner divider brighter than outer frame (Inverted-Border Ban) |
| Pills & Metadata | Single-line `12px` metadata strip; pills `padding-block >= 4px` | 4+ stacked colored pills; text touching pill edges or wrapping |
| Numbers & Alignment | `tabular-nums` on all metrics, counts, versions, line numbers, times | Proportional numerals jumping columns or misaligned baselines |
| Disabled & Contrast | Solid `--sage-disabled` + `--sage-disabled-text`; text `>= 4.5:1`, border `>= 3.0:1` | `opacity < 1` disabled states; `#c6f432` text on `#ffffff`; neutral `oklch` `color-mix` |

### 5. UI-T14–T18 Presentation & State-Machine Contracts（表现层契约与状态机规范）
- **Global Guardrails (Query/Compute Separation & No Silent Success):**
  1. **Strict DTO Fidelity:** UI MUST render backend DTO numeric values verbatim; NEVER compute ROI, profit margins, or FX conversions client-side.
  2. **Enum-Driven State:** Component states (`Success`, `Loading`, `Disabled`) MUST derive strictly from business enums (e.g., `operationState`), NEVER from LLM prose literals (`verdict`, `status: "done"`).
  3. **Markdown Action Circuit Breaker:** Any action-like link (`app://*`) emitted inside `remark/rehype` Markdown AST MUST be stripped or downgraded to inert plain text.
  4. **No Silent Success (`状态待核定`):** Prior to receiving a remote `revisionId`, even if HTTP returns `200`, action controls and status pills MUST display **状态待核定** (amber/neutral) and MUST NOT display green `已修改` / `已批准`.
- **UI-T14 / UI-T15 (`tool-results.ts` & `BusinessActionGroup` / `ActionDock`):**
  - Lenient Zod parsing for `table` and `key-values` DTOs with safe defaults (`align`, `format`) rather than refusing render.
  - On parse/projection exceptions, map to `type: 'fallback'` with sanitized raw payload in collapsed `techDetail` (`.sage-tech-detail-flat`) — never swallow errors.
  - `actions[]` disabled/unauthorized states route through solid `--sage-disabled` + `--sage-disabled-text` intercept styling (zero `opacity`).
- **UI-T16 (Commerce Diagnostics Card):**
  - Split card layout: top factual `traffic / funnel / spend` metrics vs. bottom `⚠️ 模型推断` analysis section.
  - When `spend.state === 'missing'`, render `"—"` or explicit placeholder text — NEVER coerce to `0` or blank to prevent false ROI interpretation.
- **UI-T17 (Market Insights Card):**
  - Visual framing driven by `evidenceLevel`: `high_confidence` (standard green rail), `supported_by_cases` (`N=<count>` badge), `speculative` (amber warning banner + explicit `纯推测`), `conflict` (two-column source comparison).
  - Clicking `occurrenceRefs` scrolls to and highlights the matching source snippet in viewport; when out of viewport, surface an explicit **查看原文档** fallback prompt.
- **UI-T18 (`review-reports-section.tsx` Audit Anti-False-Positive):**
  - Top verdict shows green **审核通过** ONLY when `riskSummary === 'no_known_risk' && coverageState === 'complete'`; partial coverage renders **已检查范围内未发现** (amber).
  - Replacements MUST target exact `occurrenceRefs` (`location + revisionId`) rather than `String.prototype.replace` by `quote`.
  - After clicking **采用全部**, lock into loading/pending until `newPackageRevisionId` arrives via polling/event, then transition to **待复核**.

## Tri-State Geometric Avatar Optical Syntax & CJK×Latin Micro-Typography

### Tri-State Geometric Avatar Optical Syntax (三态几何头像光学语法)
- **Human User (`999px` Pure Circle):** User avatars (e.g., `李`) MUST use `rounded-full` (`999px`) solid `#1C1917` fill with `#FCFBF8` ink, visually distinguishing human principals from AI specialists and tools.
- **53 Specialists (`8px` Mineral Seal Squircle):** All 53 cross-border specialist avatars use an `8px` rounded square (`rounded-[8px]`) in their 6-domain low-saturation mineral seal palette (`seal-pine`, `seal-terracotta`, `seal-amber`, `seal-mist`, `seal-moss`, `seal-charcoal`). Single CJK seal characters MUST apply `transform: translateY(-0.5px)` for optical vertical centering.
- **Extensions / Connectors / Organizations (`6px` Crisp Tool Square):** System extensions, connectors, and workspace/organization badges use a `6px` rounded square (`rounded-[6px]`) so object/tool geometry never collides with specialist seals or human circles.

### CJK × Latin Optical Kerning, Keycap Tactile Spec & Hit Targets
- **Optical Tracking:** Headings `-0.02em`; Chinese body copy `14px · +0.01em · line-height 1.72` (max measure `680px`); micro-eyebrow labels `11.5px · +0.06em`.
- **Tactile Keycaps (`⌘K` / `Esc` / `Shift+↵`):** Keyboard shortcut keycaps MUST render on solid `S3` (`#EFECE5` light / `#1F1C18` dark) with `1px solid` border and a `1px` solid bottom-lip bevel (`border-b-2` / `box-shadow: 0 1px 0 #DDD6CA`, ZERO gradients) in `font-mono tabular-nums`.
- **Minimum Icon Hit Target:** Every interactive icon button MUST maintain a minimum hit area of `28×28px` (`min-w-[28px] min-h-[28px]`) even when the inner `1.5px` stroke icon is `14–16px`.

## 9-Layer Z-Index Constitution & Canonical Fixture Ledger

### 9-Layer Z-Index Constitution (9 层 Z-Index 宪法)
Fixes the `z-40 < z-50` Portal-under-Modal bug by guaranteeing root-mounted Portals sit strictly above centered modals:
- **`z-0`**: 主画布 `S1`
- **`z-10`**: 冻结表头 / 粘性工具栏
- **`z-20`**: 侧栏 `S0` & 悬浮 Composer & `[↓ 回到最新]`
- **`z-30`**: Levitating ActionDock
- **`z-40`**: 贴边抽屉 `24%` 暖黑遮罩 & `400px` 贴边抽屉
- **`z-50`**: 居中模态 / `⌘K` `48%` 轻暖磨砂遮罩 & 模态本体
- **`z-60`**: 根级 Portal 浮层（下拉菜单 / `(i)` 说明气泡 / `@`/`/` 菜单 / 引用摘录卡 — **strictly above modal `z-50`**）
- **`z-70`**: 全局撤销 Toast & 更新胶囊
- **`z-80`**: 不可 `Esc` 安全锁屏模态（`69b`）

### 跨屏唯一标准数据台账（Canonical Fixture Ledger）
All 162 App screens, prototypes, and engineering specs MUST stay 100% consistent with these canonical values:
- **Credits 额度台账（全小写 `credits`，`tabular-nums`）**：企业配额 `8,000` / 本期已用 `1,180`（`14.8%`）/ 预留冻结 `120` / 可用 `6,820`；个人配额 `4,820`；申诉退费 `+40`
- **X1 德国站 19% VAT 核算台账**：售价 `€41.50` / 19% VAT `-€6.63`（净营收 `€34.87`）/ 采购 COGS `¥40.82 = €5.20` / 净利 `€9.66`
- **侧栏工作区分组**：固定 3 项（`全部任务` + 2 个工作区条目）

## Architecture & Decision Registry

Authoritative specs, historical ADRs, Stitch design-system exports, and runtime gates remain linked from their single owners:

- Baseline architecture & gate table: [docs/architecture.md](../../docs/architecture.md), [ADR-0491](../../docs/adr/ADR-0491.md), [ADR-0542](../../docs/adr/ADR-0542.md), [ADR-0587](../../docs/adr/ADR-0587.md), [ADR-0589](../../docs/adr/ADR-0589.md).
- Atelier 3.0 & Wave D1–D8.8 specifications: [Atelier 3.0 Design Constitution](../../docs/design/DESIGN-3.0-ATELIER.md), [static surface spec](../../docs/specs/2026-12-01-static-shell-uiux-mece-upgrade-spec.md), [desktop reuse spec](../../docs/specs/2026-11-26-billing-accounts-desktop-reuse-spec.md), [full closure & Stitch redesign spec](../../docs/specs/2026-12-08-sage-full-closure-and-stitch-redesign-spec.md), [Wave D1 ADR-0721](../../docs/adr/ADR-0721.md), [Wave D8 ADR-0728](../../docs/adr/ADR-0728.md), [Wave D8.8 ADR-0730](../../docs/adr/ADR-0730.md), [Stitch design assets](../../assets/stitch-design-system/README.md).
- Automated lint script: run `pnpm run design:lint` (wraps `npx --yes @google/design.md@0.4.0 lint apps/sage-shell/DESIGN.md`; kept outside offline `pnpm run gate` so local CI stays network-independent).
- Asset & bundle budget lineage: [ADR-0544](../../docs/adr/ADR-0544.md), [ADR-0545](../../docs/adr/ADR-0545.md), [ADR-0592](../../docs/adr/ADR-0592.md), [ADR-0599](../../docs/adr/ADR-0599.md), [ADR-0608](../../docs/adr/ADR-0608.md).
- Guardrail suites: `test/theme-tokens.spec.ts`, `test/style-matrix.spec.ts`, `test/theme-a2.spec.ts`, `test/product-app/desktop-design-scale.spec.ts`, `test/product-app/desktop-design-md-sync.spec.ts`, `test/product-app/desktop-static-surface-scale.spec.ts`, `test/product-app/desktop-copy-voice.spec.ts`, `test/product-app/desktop-orphan-classes.spec.ts`.
