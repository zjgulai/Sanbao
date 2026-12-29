/** Wave D7 (ADR-0727): Settings/Models 70b/Tools 76/Security 69/Lockscreen 69b/Diagnostics 73/Updater 78/Enterprise 77-81. */
export const SAGE_WAVE_D7_SYSTEM_CSS = `.sage-desktop{
.d7-card{background:var(--sage-surface);border:1px solid var(--sage-border);border-radius:12px;box-shadow:none}
.settings-models-list.d7-card{gap:0;padding:0;overflow:hidden}
.settings-models-list.d7-card .settings-models-row,.d7-row{padding:12px 16px}
:is(.d7-list,.d7-tl,.d7-sl,.d7-ot){list-style:none;margin:0;padding:0;display:flex;flex-flow:column;border:0;box-shadow:none}
ul.d7-card.d7-list{border:1px solid var(--sage-border);overflow:hidden}
.d7-row{display:flex;align-items:center;justify-content:space-between;gap:12px;border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;background:transparent;box-shadow:none}
.d7-row .partition-row-main{flex:1;min-width:0}
.d7-btn{background:var(--sage-brand-action);border-color:var(--sage-brand-action);color:var(--sage-seal-ink)}
.d7-btn:hover:not(:disabled){background:var(--sage-brand-action-hover);border-color:var(--sage-brand-action-hover);color:var(--sage-seal-ink)}
.d7-btn:disabled{background:var(--sage-disabled);border-color:var(--sage-disabled);color:var(--sage-disabled-text)}
.d7-sg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:8px}
.d7-sc{padding:16px;border-radius:12px;box-shadow:none}
.d7-sr{margin-top:8px}
.d7-sc2{width:100%;flex-flow:row;align-items:center;justify-content:space-between;padding:10px 14px;border-color:var(--sage-divider-hairline);box-shadow:none}
.d7-sc.is-selected,.d7-sc2.is-selected{border-color:var(--sage-brand-border);background:var(--sage-raised);box-shadow:none}
.d7-sc2c{display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;min-width:0}
.d7-mb{z-index:var(--z-modal)}
.sg-dialog.settings-modal.d7-m70{box-sizing:border-box;width:520px;max-width:calc(100vw - 32px);padding:0;border-radius:16px;background:var(--sage-s4);border:1px solid var(--sage-s4-border);box-shadow:var(--sage-shadow);overflow:hidden;z-index:var(--z-modal)}
.d7-m70b{box-sizing:border-box;width:100%;display:flex;flex-flow:column;gap:16px;padding:20px 24px;border-radius:16px;background:var(--sage-s4)}
.d7-m70b form{display:flex;flex-flow:column;gap:14px}
.d7-qbar{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:4px;border-radius:10px;background:var(--sage-raised)}
.d7-qbtn{min-height:32px;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:var(--sage-muted);font-size:var(--sage-fs-sm);font-weight:500;cursor:pointer}
.d7-qbtn.is-selected{background:var(--sage-surface);color:var(--sage-ink);font-weight:600;box-shadow:var(--sage-shadow-card)}
.d7-in,.d7-lin{width:100%;min-height:36px;padding:8px 12px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-body-sm)}
.d7-in::placeholder,.d7-lin::placeholder{color:var(--sage-faint)}
.d7-in:focus-visible,.d7-lin:focus-visible{outline:none;box-shadow:0 0 0 2px var(--sage-focus);background:var(--sage-surface)}
.d7-lr{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.d7-kb{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:500}
.d7-mf{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--sage-divider-hairline)}
.d7-mt{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.d7-tc{border:1px solid var(--sage-border);border-radius:8px;padding:6px 12px;background:var(--sage-surface);color:var(--sage-ink)}
.d7-ma{display:inline-flex;align-items:center;gap:8px;margin-left:auto}
.d7-th h2{margin:0;font-size:var(--sage-fs-page);line-height:1.3;font-weight:600;color:var(--sage-ink)}
.d7-tip{display:flex;flex-flow:column;gap:6px}
.d7-tip p{margin:0;font-size:var(--sage-fs-sm);color:var(--sage-ink)}
.d7-tb{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding-bottom:12px;border-bottom:1px solid var(--sage-divider-hairline)}
.d7-ts{flex:1 1 200px;min-width:160px}
.d7-rt{display:inline-flex;align-items:center;min-height:32px;padding:4px 12px;border:1px solid var(--sage-border);border-radius:999px;background:var(--sage-surface);color:var(--sage-muted);cursor:pointer}
.d7-rt.is-selected{border-color:var(--sage-danger);background:var(--sage-danger-soft);color:var(--sage-ink)}
.d7-tr{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--sage-divider-hairline)}
.d7-tm{display:inline-flex;align-items:center;gap:12px;flex-shrink:0}
.d7-to{font-size:var(--sage-fs-xs);color:var(--sage-faint);white-space:nowrap}
.d7-pw{padding:10px 12px;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-sm);overflow-wrap:anywhere}
.d7-lt{border:1px solid var(--sage-border);border-radius:8px;padding:4px 12px;color:var(--sage-ink)}
.d7-sl .settings-observed-row{border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;padding:12px 0}
.d7-lo{position:fixed;inset:0;z-index:var(--z-lockscreen);display:grid;place-items:center;padding:24px;background:var(--sage-scrim);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.sage-lockscreen-card{box-sizing:border-box;width:440px;max-width:calc(100vw - 32px);padding:28px 24px;border-radius:16px;background:var(--sage-s4);border:1px solid var(--sage-s4-border);box-shadow:var(--sage-shadow);display:flex;flex-flow:column;align-items:center;gap:12px;text-align:center}
.d7-li{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:999px;background:var(--sage-raised);color:var(--sage-ink)}
.d7-ltl{margin:0;font-size:var(--sage-fs-section);font-weight:600;color:var(--sage-ink)}
.d7-ls{margin:0;font-size:var(--sage-fs-sm);color:var(--sage-warning)}
.d7-ln{margin:0;font-size:var(--sage-fs-body-sm);line-height:1.6;color:var(--sage-muted)}
.d7-lf{width:100%;display:flex;flex-flow:column;gap:10px;margin-top:4px}
.d7-lin,.d7-lsub{min-height:40px}
.d7-lsub{width:100%}
.d7-lc,.d7-fn{margin:0;font-size:var(--sage-fs-xs);color:var(--sage-faint)}
.d7-fn{margin-top:8px;text-align:center}
.d7-pt{width:100%;height:4px;margin-top:10px;border-radius:999px;background:var(--sage-raised);overflow:hidden}
.d7-pf{height:100%;border-radius:999px;background:var(--sage-brand);transition:width var(--sage-motion)}
.d7-eh{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.d7-eh h1{margin:0}
.d7-ec{border:1px solid var(--sage-border);border-radius:8px;padding:6px 12px;color:var(--sage-ink)}
.d7-et{padding-bottom:4px}
.d7-af{min-height:30px;padding:4px 12px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-sm);cursor:pointer}
.d7-af.is-selected{background:var(--sage-brand-action);color:var(--sage-seal-ink);font-weight:500}
.d7-ps{display:flex;flex-flow:column;gap:12px}
.d7-pg{display:grid;grid-template-columns:repeat(auto-fit,minmax(156px,1fr));gap:10px}
.d7-pk{display:flex;flex-flow:column;gap:4px;padding:14px 16px;border:0;border-radius:10px;background:var(--sage-raised);box-shadow:none}
.d7-pkl,.d7-otm{font-size:var(--sage-fs-xs);color:var(--sage-muted)}
.d7-pkv{font-size:var(--sage-fs-section);font-weight:600;color:var(--sage-ink);font-variant-numeric:tabular-nums}
.d7-pks{font-size:var(--sage-fs-xs);color:var(--sage-faint);font-variant-numeric:tabular-nums}
.d7-ptw{width:100%;overflow-x:auto;border:0}
.d7-ptb{margin:0;border:0}
.d7-ptb :is(th,td){border:0;border-bottom:1px solid var(--sage-divider-hairline);padding:10px 14px}
.d7-ha{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;flex-shrink:0;border-radius:999px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-body-sm);font-weight:600}
.d7-ot{margin-top:8px}
.d7-os{display:grid;grid-template-columns:20px minmax(0,1fr) auto;align-items:start;gap:12px;padding:12px 0;border-bottom:1px solid var(--sage-divider-hairline)}
.d7-or{display:flex;flex-flow:column;align-items:center;gap:4px;padding-top:6px;height:100%}
.d7-ol{width:1px;flex:1;min-height:18px;background:var(--sage-divider-hairline)}
.d7-err3{display:flex;flex-flow:column;gap:8px;padding-top:4px;border:0}
.d7-err3-reason{margin:0;font-size:var(--sage-fs-body-sm);font-weight:500;color:var(--sage-ink)}
.d7-err3-safety{margin:0;padding:8px 12px;border:0;border-radius:8px;background:var(--sage-raised);font-size:var(--sage-fs-sm);color:var(--sage-muted)}
.d7-err3-action{display:flex;align-items:center;gap:8px;padding-top:4px}
.d7-sthead{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.d7-stbar{display:flex;width:100%;height:8px;border:0;border-radius:999px;background:var(--sage-raised);overflow:hidden;margin-bottom:12px}
.d7-stseg-conv{height:100%;background:var(--sage-brand)}
.d7-stseg-snap{height:100%;background:var(--sage-warning)}
.d7-stseg-cache{height:100%;background:var(--sage-border)}
.d7-stdot{display:inline-block;width:8px;height:8px;border-radius:999px;flex-shrink:0}
.d7-offbadge{display:inline-flex;align-items:center;padding:4px 8px;border:0;border-radius:999px;background:var(--sage-raised);color:var(--sage-muted);font-size:var(--sage-fs-xs);font-weight:500;white-space:nowrap}
:is(.d7-row,.d7-tr,.d7-sl .settings-observed-row,.d7-os,.d7-ptb tbody tr:last-child td):last-child{border-bottom:0}
}
@media(max-width:720px){.sage-desktop .d7-sg{grid-template-columns:1fr}.sage-desktop .d7-qbar{grid-template-columns:repeat(2,minmax(0,1fr))}}`
