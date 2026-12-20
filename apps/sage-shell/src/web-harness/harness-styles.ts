export const HARNESS_STYLES_CSS = `
html, body, #sage-desktop-root {
  height: 100%;
  margin: 0;
  padding: 0;
}
.sage-wh-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background: var(--sage-canvas);
  color: var(--sage-ink);
}
.sage-wh-bar {
  flex: 0 0 auto;
  min-height: 32px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  background: var(--sage-sidebar);
  border-bottom: 1px solid var(--sage-border);
  color: var(--sage-ink);
  font-size: 12px;
  line-height: 1.3;
  z-index: 60;
}
.sage-wh-brand {
  font-weight: 600;
  color: var(--sage-brand);
  white-space: nowrap;
}
.sage-wh-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.sage-wh-label {
  color: var(--sage-faint);
  font-size: 11px;
  white-space: nowrap;
}
.sage-wh-select,
.sage-wh-btn {
  min-height: 24px;
  padding: 2px 8px;
  border: 1px solid var(--sage-border);
  border-radius: 6px;
  background: var(--sage-surface);
  color: var(--sage-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.sage-wh-select:focus-visible,
.sage-wh-btn:focus-visible {
  outline: 2px solid var(--sage-focus);
  outline-offset: 1px;
}
.sage-wh-btn[data-active="true"] {
  background: var(--sage-primary);
  color: var(--sage-primary-text);
  border-color: var(--sage-primary);
}
.sage-wh-spacer {
  flex: 1 1 auto;
}
.sage-wh-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  position: relative;
  overflow: hidden;
  background: var(--sage-canvas);
}
.sage-wh-canvas {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  position: relative;
}
.sage-wh-canvas[data-onion-blink="true"] > :not(.sage-wh-onion-overlay) {
  opacity: 0 !important;
}
.sage-wh-onion-overlay {
  position: absolute;
  inset: 0;
  z-index: 55;
  pointer-events: none;
  overflow: hidden;
  user-select: none;
}
.sage-wh-onion-img {
  display: block;
  width: 100%;
  height: auto;
  max-width: none;
  pointer-events: none;
}
.sage-wh-canvas > .sage-desktop:not(.sage-wh-overlay-host) {
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
}
.sage-wh-overlay-host {
  position: fixed;
  inset: 0;
  z-index: 50;
  pointer-events: none;
  background: transparent;
}
.sage-wh-overlay-host .sg-dialog-backdrop,
.sage-wh-overlay-host .sg-toast {
  pointer-events: auto;
}
.sage-wh-intake-portal {
  margin: 12px 0;
}
.s83-matrix {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  overflow: auto;
  background: var(--sage-canvas);
  color: var(--sage-ink);
}
.s83-matrix-main {
  width: min(960px, 100%);
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.s83-matrix-head {
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.s83-matrix-head h1 {
  margin: 0;
  font-size: var(--sage-fs-title, 20px);
}
.s83-matrix-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
@media (max-width: 820px) {
  .s83-matrix-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
.sage-wh-stage {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  overflow: auto;
  background: var(--sage-raised);
}
.sage-wh-iframe {
  border: 1px solid var(--sage-border);
  border-radius: 12px;
  background: var(--sage-canvas);
  box-shadow: var(--sage-shadow);
  flex: 0 0 auto;
}
.sage-wh-restore-pill {
  position: fixed;
  left: 12px;
  right: auto;
  bottom: 12px;
  z-index: 80;
  min-height: 28px;
  padding: 4px 10px;
  border: 1px solid var(--sage-border);
  border-radius: 999px;
  background: var(--sage-surface);
  color: var(--sage-ink);
  box-shadow: var(--sage-shadow);
  font-size: 12px;
  cursor: pointer;
}
.sage-wh-55b-wrap {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  overflow: auto;
}
`
