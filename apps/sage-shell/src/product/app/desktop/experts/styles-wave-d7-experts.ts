/** Wave D7 (ADR-0727): Atelier 3.0 polish for 27/28/32/32b/33. */
export const SAGE_WAVE_D7_EXPERTS_CSS = `.sage-desktop{` +
`:is(.sg-assistant-card,.team-chain-banner,.team-section-card,.sg-profile-assembly-card,.expert-card.sg-employee-card){border:1px solid var(--sage-border);border-radius:12px;background:var(--sage-surface);box-shadow:none}` +
`:is(.experts-filter-pill,.experts-domain-pill,.sg-assistant-chat,.team-edit-flow-btn){border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink)}` +
`:is(.experts-domain-dot-btn,.experts-filters .experts-filter-tab,.experts-filter-count,.experts-filter-pill,.experts-domain-pill,.sg-assistant-chat,.expert-card .expert-role-caption,.expert-card .sg-trait,.team-chain-node,.team-chain-seal,.team-stack-seal,.team-chain-arrow,.team-chain-caption,.team-edit-flow-btn,.wizard-step-btn,.wizard-step-sep,.wizard-step-note,.sg-collab-seal-avatar,.sg-collab-seal-meta small){font-size:var(--sage-fs-xs)}` +
`:is(.experts-tabs-row,.experts-subfilters,.wizard-sandbox-meta,.wizard-foot-row){display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}` +
`:is(.experts-segmented,.expert-domain-dot,.team-seal-stack,.team-chain-arrow,.wizard-progress-rail,.sg-collab-seal-avatar){flex:none}` +
`:is(.experts-filter-count,.experts-group-count,.expert-turn-tag){font-variant-numeric:tabular-nums}` +
`.experts-header-block{gap:14px;padding:20px 24px 0}` +
`.experts-header.sg-page-header{align-items:center;gap:12px 16px}` +
`.experts-header-actions{gap:10px;.sg-status-dot{white-space:nowrap;flex:none;color:var(--sage-muted);font-size:var(--sage-fs-xs)}.experts-search{width:210px;input{height:32px;min-height:32px;padding:4px 12px 4px 32px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);box-shadow:none;&:focus{background:var(--sage-surface);box-shadow:0 0 0 1px var(--sage-focus)}}}.sg-create{height:32px;min-height:32px;padding:4px 14px;border:0;border-radius:8px;background:var(--sage-primary);color:var(--sage-primary-text);font-weight:500;&:hover:not(:disabled){background:color-mix(in oklab,var(--sage-primary) 88%,var(--sage-primary-text))}}}` +
`.experts-tabs-row{gap:12px 16px}` +
`.experts-domain-dots{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap}` +
`.experts-domain-dot-btn,.team-edit-flow-btn,.wizard-step-btn{display:inline-flex;align-items:center;height:28px;min-height:28px;border:0;font-weight:500;white-space:nowrap}` +
`.experts-domain-dot-btn{gap:6px;padding:0 10px;border-radius:999px;background:none;color:var(--sage-muted);transition:background var(--spring-pill),color var(--spring-pill);&:hover:not(:disabled){background:var(--sage-raised);color:var(--sage-ink)}&[aria-pressed="true"]{background:var(--sage-raised);color:var(--sage-ink);font-weight:600}}` +
`.expert-domain-dot{width:6px;height:6px;border-radius:999px;background:var(--sage-muted);&[data-seal-domain="1"]{background:var(--sage-d1)}&[data-seal-domain="2"]{background:var(--sage-d2)}&[data-seal-domain="3"]{background:var(--sage-d3)}&[data-seal-domain="4"]{background:var(--sage-d4)}&[data-seal-domain="5"]{background:var(--sage-d5)}&[data-seal-domain="6"]{background:var(--sage-d6)}}` +
`.experts-subfilters{gap:10px 16px;padding-bottom:10px;border-bottom:1px solid var(--sage-divider-hairline)}` +
`.experts-filters.sg-tabs{gap:14px;.experts-filter-tab{min-height:28px;padding:0 0 6px;border-bottom-width:1.5px}}` +
`.experts-filter-count{min-width:16px;padding:1px 6px}` +
`.experts-filter-pill,.experts-domain-pill{height:28px;min-height:28px}` +
`.experts-body{gap:20px;padding:20px 24px 32px}` +
`.sg-assistant-card{gap:16px;padding:14px 18px}` +
`.sg-assistant-avatar{width:36px;height:36px;border-radius:8px;background:var(--sage-primary);color:var(--sage-primary-text);font-size:var(--sage-fs-body)}` +
`.sg-assistant-chat{height:30px;min-height:30px;padding:0 14px;font-weight:500;&:hover:not(:disabled){background:var(--sage-overlay)}}` +
`.experts-group-title{font-size:var(--sage-fs-body);font-weight:600}` +
`.experts-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}` +
`.expert-card{&.sg-employee-card{gap:14px;padding:16px;cursor:pointer;&:hover{border-color:var(--sage-brand-border)}}:is(.expert-directory-avatar,.expert-avatar,.expert-avatar-initial).expert-mineral-seal{width:28px;height:28px;border-radius:8px}.expert-avatar-initial.expert-mineral-seal{font-size:var(--sage-fs-sm)}.expert-card-head-row{display:flex;align-items:center;gap:6px;min-width:0}.expert-role-heading{font-size:var(--sage-fs-body);line-height:20px;font-weight:600;color:var(--sage-ink)}.expert-role-caption{line-height:17px;color:var(--sage-muted)}.expert-mission{font-size:var(--sage-fs-body-sm);line-height:1.5;font-weight:400;color:var(--sage-muted)}.expert-traits{gap:0;padding-top:2px;margin:0;min-height:0}.sg-trait{display:inline-flex;align-items:center;padding:0;border:0;border-radius:0;background:none;color:var(--sage-faint);font-weight:400;line-height:1.35;&:not(:last-child)::after{content:'·';margin-inline:6px}}.expert-actions{padding-top:12px;border-top:1px solid var(--sage-divider-hairline);:is(.sg-button,.expert-chat-button){min-height:28px;height:28px;padding:0 12px;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-xs);font-weight:500;box-shadow:none;&:disabled{background:var(--sage-disabled);color:var(--sage-disabled-text)}}}&:hover .expert-actions .expert-chat-button:not(:disabled){background:var(--sage-overlay)}.expert-runtime-tag{border:0;background:var(--sage-raised);color:var(--sage-muted);font-weight:500;font-variant-numeric:tabular-nums;&[data-runtime-state="runnable"]{background:var(--sage-success-soft);color:var(--sage-success)}}}` +
`.team-page-root{gap:16px;.partition-list{display:flex;flex-flow:column;gap:0;margin:0;padding:0}.team-row,.team-members .matter-row{border:0;border-bottom:1px solid var(--sage-divider-hairline);border-radius:0;background:none;box-shadow:none;&:last-child{border-bottom:0}}.team-row{display:flex;align-items:center;gap:12px;padding:12px 0;margin:0}.team-members{flex-basis:100%;margin:8px 0 0;padding:8px 12px;border:0;border-radius:10px;background:var(--sage-raised);display:flex;flex-flow:column;gap:4px;.matter-row{padding:6px 0}}.team-create-form{padding:14px 16px;border:0;border-radius:10px;background:var(--sage-raised)}.team-create-field input,.team-member-picker{border:0;border-radius:8px;background:var(--sage-surface);color:var(--sage-ink);box-shadow:none}.team-member-picker{padding:12px}.team-lead-badge{border:0;background:var(--sage-brand-soft);color:var(--sage-tag-text);font-weight:500}.switch-pill{width:36px;height:22px;padding:3px;border:0;&::after{width:16px;height:16px}&[aria-checked="true"]::after{transform:translateX(14px)}}}` +
`.team-chain-banner{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:14px 18px}` +
`.team-chain-track{display:flex;align-items:center;gap:8px;flex-wrap:wrap}` +
`.team-chain-node{display:inline-flex;align-items:center;gap:6px;padding:4px 8px 4px 4px;border-radius:10px;background:var(--sage-raised);color:var(--sage-ink);font-weight:500}` +
`.team-chain-seal,.team-stack-seal,.sg-collab-seal-avatar{display:inline-flex;align-items:center;justify-content:center;border-radius:8px;font-weight:600;flex:none;width:24px;height:24px}` +
`.team-stack-seal{box-shadow:0 0 0 2px var(--sage-surface);&+.team-stack-seal{margin-inline-start:-6px}}` +
`.team-seal-stack,.team-row-actions,.wizard-foot-btns,.sg-collab-seal-item,.wizard-step-item{display:inline-flex;align-items:center}` +
`.team-chain-arrow,.wizard-step-sep{color:var(--sage-faint)}` +
`.team-chain-caption,.wizard-step-note{color:var(--sage-muted)}` +
`.team-section-card{padding:16px 20px}` +
`.team-row-actions,.wizard-foot-btns,.sg-collab-seal-item{gap:8px}` +
`.team-row-actions{flex-wrap:wrap;margin-left:auto}` +
`.team-edit-flow-btn{padding:0 12px;&:hover:not(:disabled){background:var(--sage-overlay)}}` +
`.wizard-progress-rail{width:100%;height:3px;background:var(--sage-raised);overflow:hidden}` +
`.wizard-progress-fill{display:block;height:100%;background:var(--sage-brand);transition:width var(--sage-motion)}` +
`.wizard-stepper{display:flex;flex-wrap:wrap;align-items:center;gap:6px;list-style:none;margin:0;padding:0}` +
`.wizard-step-item{gap:6px;&[data-step-state="done"] .wizard-step-btn{color:var(--sage-success)}}` +
`.wizard-step-btn{padding:0 10px;border-radius:999px;background:none;color:var(--sage-muted);&[aria-current="step"]{background:var(--sage-brand-soft);color:var(--sage-tag-text);font-weight:600}}` +
`.wizard-step-note{margin:0;padding:0;border:0;background:none}` +
`.sage-wizard-modal :is(input:not([type="checkbox"]):not([type="radio"]),textarea,select){width:100%;border:0;border-radius:8px;background:var(--sage-raised);color:var(--sage-ink);padding:8px 12px;box-shadow:none;&:focus{background:var(--sage-surface);box-shadow:0 0 0 1px var(--sage-focus)}}` +
`.wizard-boundary-block{border-top:1px solid var(--sage-divider-hairline);padding-top:12px;margin-top:12px}` +
`.wizard-sandbox-input-row{display:flex;align-items:center;gap:8px;margin-top:8px;input{flex:1 1 260px;max-width:none}}` +
`.wizard-sandbox-reply{margin-top:14px;padding:16px 18px;border:0;border-radius:10px;background:var(--sage-canvas);display:flex;flex-flow:column;gap:10px}` +
`.wizard-sandbox-prompt-pillow{padding:8px 12px;border:0;border-radius:10px;background:var(--sage-raised);color:var(--sage-ink);font-size:var(--sage-fs-body-sm)}` +
`.wizard-sandbox-meta{gap:8px}` +
`.wizard-sandbox-body{margin:0;font-size:var(--sage-fs-body);line-height:1.65;color:var(--sage-ink)}` +
`.sg-profile-hero{gap:16px;padding:16px 0 20px;border-bottom:1px solid var(--sage-divider-hairline);:is(.expert-avatar,.expert-avatar-initial).expert-mineral-seal{width:44px;height:44px;border-radius:8px;font-size:18px;flex:none}}` +
`.sg-profile-assembly-card,.sg-assembly-part,.sg-collab-section{display:flex;flex-flow:column;gap:10px}` +
`.sg-profile-assembly-card{gap:12px;padding:18px 20px}` +
`.sg-assembly-part,.sg-collab-section{border:0;border-radius:10px;background:var(--sage-raised)}` +
`.sg-assembly-part{padding:14px 16px;gap:8px}` +
`.sg-collab-section{padding:16px 18px}` +
`.sg-collab-seal-row{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:10px}` +
`.sg-collab-seal-item{padding:8px 10px;border:0;border-radius:10px;background:var(--sage-surface)}` +
`.sg-collab-seal-avatar{width:28px;height:28px}` +
`.sg-collab-seal-meta{display:flex;flex-flow:column;min-width:0;strong{font-size:var(--sage-fs-body-sm);font-weight:500;line-height:1.3;color:var(--sage-ink)}small{color:var(--sage-muted);line-height:1.25}}}` +
`@media (min-width:768px){.sage-desktop .experts-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}` +
`@media (min-width:1024px){.sage-desktop .experts-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}` +
`:root .sage-desktop.sage-desktop{.sage-modal-frosted-backdrop:has(>.sage-wizard-modal){left:0;z-index:var(--z-modal);background:var(--sage-scrim);backdrop-filter:blur(8px)}.sage-wizard-modal{width:min(660px,calc(100vw - 32px));max-height:min(900px,calc(100dvh - 48px));background:var(--sage-s4);border:1px solid var(--sage-s4-border);border-radius:16px;box-shadow:none;&[data-step="6"]{width:min(820px,calc(100vw - 32px))}.sg-card{border:0;border-radius:0;background:none;padding:0;box-shadow:none}.sage-wizard-preview-details .sg-card{border-radius:10px;background:var(--sage-raised);padding:14px 16px;margin-top:8px}}}`
