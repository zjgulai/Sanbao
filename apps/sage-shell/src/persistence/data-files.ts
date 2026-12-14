/**
 * ADR-0580: one literal home per data-file path. Every `dir/file` relative path under the Sage
 * data root is registered here exactly once; construction sites import the constant instead of
 * repeating the literal. The registry is append-mostly: renaming a path is a data-migration
 * decision, never a casual edit. The writer-per-file registry is AW-06b scope; this module is
 * the path convergence half.
 */

export const DATA_FILES = Object.freeze({
  acceptanceDecisions: 'acceptance/decisions.v1',
  analyticsMetrics: 'analytics/metrics.json',
  approvalsCapabilityLeases: 'approvals/capability-leases.v1.json',
  approvalsGrants: 'approvals/grants.v1',
  authorityInstanceSecretsVault: 'authority/instance-secrets.vault.json',
  authoritySessionVault: 'authority/session-vault.sealed.v1',
  automationDefinitions: 'automation/definitions.v1',
  automationRuns: 'automation/runs.v1',
  automationsSchedules: 'automations/schedules.json',
  billingPriceBook: 'billing/price-book.json',
  billingRecords: 'billing/records.json',
  c07Authorization: 'authority/c07-authorization.v1.json',
  collaborationIndex: 'collaboration/index.json',
  commerceStores: 'commerce/stores.json',
  configTrialOrganizationPolicyTemplate: 'config/trial-organization-policy.template.json',
  connectorsRegistry: 'connectors/registry.json',
  connectorsSecretVault: 'connectors/secrets.sealed.v1',
  domainScheduleBindings: 'domain/schedule-bindings.json',
  domainScheduleState: 'domain/schedule-state.v1',
  domainTickets: 'domain/tickets.v1',
  domainWatchSources: 'domain/watch-sources.json',
  domainWatchState: 'domain/watch-state.v1',
  domainWebhookSources: 'domain/webhook-sources.json',
  expertsCustomExperts: 'experts/custom-experts.json',
  expertsTeams: 'experts/teams.json',
  evalsGoldenCandidates: 'evals/golden-candidates.v1.json',
  extensionsAgents: 'extensions/agents.json',
  extensionsConnectors: 'extensions/connectors.json',
  extensionsMarketSources: 'extensions/market-sources.json',
  extensionsMcpMetadata: 'extensions/mcp-metadata.json',
  extensionsMcpOAuth: 'extensions/mcp-oauth.v1',
  extensionsOperationReceipts: 'extensions/operation-receipts.json',
  extensionsSkills: 'extensions/skills.json',
  feedbackFeedback: 'feedback/feedback.json',
  inboxChannels: 'inbox/channels.json',
  inboxMessages: 'inbox/messages.json',
  knowledgeBasesIndex: 'knowledge/bases/index.json',
  knowledgeArtifactLineage: 'knowledge/artifact-lineage.json',
  knowledgeExpertBindings: 'knowledge/expert-bindings.json',
  knowledgeGraphEdges: 'knowledge/graph-edges.json',
  knowledgeGraphEntities: 'knowledge/graph-entities.json',
  ledgerSqliteDatabase: 'data/ledger/ledger-v1.sqlite3',
  recallIndexSqliteDatabase: 'data/recall/recall-index-v1.sqlite3',
  logsPluginInstall: 'logs/plugin-install.log',
  mattersAdmin: 'matters/admin.json',
  mattersArtifacts: 'matters/artifacts.json',
  mattersCommerceToolResults: 'matters/commerce-tool-results.json',
  mattersEditDrafts: 'matters/edit-drafts.json',
  mattersExcelWriteback: 'matters/excel-writeback.json',
  mattersFileReferences: 'matters/file-references.json',
  mattersFlowRuns: 'matters/flow-runs.json',
  mattersGoals: 'matters/goals.json',
  mattersListingRework: 'matters/listing-rework.json',
  mattersOutcomes: 'matters/outcomes.json',
  mattersPlans: 'matters/plans.json',
  mattersReviewFindings: 'matters/review-findings.json',
  mattersReviewReports: 'matters/review-reports.json',
  mattersReviews: 'matters/reviews.json',
  mattersSpecs: 'matters/specs.json',
  matterLinksWorkspacePaths: 'matter-links/workspace-paths.json',
  memoryCandidates: 'memory/candidates.json',
  memoryItems: 'memory/items.json',
  memoryL2Drafts: 'memory/l2-drafts.json',
  memoryProposals: 'memory/proposals.json',
  memorySettings: 'memory/settings.json',
  modelRoutingPolicy: 'model-routing/policy.json',
  notificationsRecords: 'notifications/records.v1',
  observabilityTokenLimitAlerts: 'observability/token-limit-alerts.json',
  observabilityTokenLimits: 'observability/token-limits.json',
  organizationPolicy: 'organization-policy.json',
  playbooksPlaybooks: 'playbooks/playbooks.json',
  playbooksRuns: 'playbooks/runs.json',
  preferencesDisplayPrefs: 'preferences/display.prefs',
  preferencesEmbeddingConfig: 'preferences/embedding-config.json',
  preferencesRuntimeCapabilities: 'preferences/runtime-capabilities.json',
  preferencesSettings: 'preferences/settings.v1',
  preferencesWindowState: 'preferences/window-state.v1',
  preferencesWorkspaceMeta: 'preferences/workspace-meta.v1',
  repoWikiIndex: 'knowledge/repo-wiki/index.json',
  rootMigrationBackup: 'root-migration-backup.json',
  rootOwner: 'root-owner.json',
  rootOwnerLock: 'root-owner-lock.json',
  schemaSealManifest: 'data/schema-seal.v1.json',
  sessionsBindings: 'sessions/bindings.json',
  sessionsBriefs: 'sessions/briefs.json',
  sessionsContextBindings: 'sessions/context-bindings.json',
  sessionsEdits: 'sessions/edits.json',
  sessionsInputSelections: 'sessions/input-selections.json',
  sessionsMessageFlags: 'sessions/message-flags.json',
  sessionsSideChats: 'sessions/side-chats.json',
  workspaceRulesRules: 'workspace-rules/rules.json',
} as const)

export type DataFileKey = keyof typeof DATA_FILES

/**
 * ADR-0581: one writer per data file. The writer is the module that owns the write
 * implementation — the file where the canonical-write call physically lives. A module that
 * merely receives the path through deps, constructs it at a wiring site, or only reads the
 * file is not the writer. The sentinel `'read-only'` marks files the application never
 * writes: externally declared configuration and install-time templates.
 *
 * What this registry is: a declared, gate-checked attribution — the gate verifies coverage,
 * staleness and that the writer module still carries a write signal, and the writer set as a
 * whole is closed (no module outside it may use canonical-write helpers). What it is not:
 * a static proof of per-file exclusivity — deps-injected paths make that a review-time
 * property, and the gate says so honestly instead of pretending otherwise.
 */
export const DATA_FILE_WRITERS = Object.freeze({
  acceptanceDecisions: 'main/matter/acceptance-store.ts',
  analyticsMetrics: 'main/commerce/qoder-domain-stores.ts',
  approvalsCapabilityLeases: 'main/authority/scoped-capability-lease.ts',
  approvalsGrants: 'main/authority/approval-grants.ts',
  authorityInstanceSecretsVault: 'main/authority/sealed-credential-store.ts',
  authoritySessionVault: 'main/authority/token-vault-persistence.ts',
  automationDefinitions: 'main/domain/automation-store.ts',
  automationRuns: 'main/domain/automation-store.ts',
  automationsSchedules: 'main/commerce/qoder-domain-stores.ts',
  billingPriceBook: 'main/commerce/billing-store.ts',
  billingRecords: 'main/commerce/billing-store.ts',
  c07Authorization: 'main/security/c07-ledger.ts',
  collaborationIndex: 'persistence/collaboration-store.ts',
  commerceStores: 'main/commerce/store-partition-vault.ts',
  configTrialOrganizationPolicyTemplate: 'read-only',
  connectorsRegistry: 'main/extensions/connector-registry.ts',
  connectorsSecretVault: 'main/extensions/connector-secret-vault.ts',
  domainScheduleBindings: 'main/domain/schedule-source.ts',
  domainScheduleState: 'main/domain/schedule-source.ts',
  domainTickets: 'main/domain/ticket-store.ts',
  domainWatchSources: 'main/domain/watch-source.ts',
  domainWatchState: 'main/domain/watch-source.ts',
  domainWebhookSources: 'main/domain/webhook-source.ts',
  expertsCustomExperts: 'main/extensions/expert-directory-store.ts',
  expertsTeams: 'main/extensions/expert-directory-store.ts',
  evalsGoldenCandidates: 'main/domain/auto-golden-eval-harvester.ts',
  extensionsAgents: 'main/extensions/extensions.ts',
  extensionsConnectors: 'main/extensions/extensions.ts',
  extensionsMarketSources: 'main/market/market-sources-store.ts',
  extensionsMcpMetadata: 'main/extensions/mcp-metadata-store.ts',
  extensionsMcpOAuth: 'main/extensions/mcp-oauth.ts',
  extensionsOperationReceipts: 'main/extensions/operation-receipt-store.ts',
  extensionsSkills: 'main/extensions/extensions.ts',
  feedbackFeedback: 'main/session/feedback.ts',
  inboxChannels: 'main/inbox/inbox-channel-store.ts',
  inboxMessages: 'main/inbox/inbox-message-store.ts',
  knowledgeBasesIndex: 'main/knowledge/knowledge-store.ts',
  knowledgeArtifactLineage: 'main/knowledge/artifact-lineage-registry.ts',
  knowledgeExpertBindings: 'main/knowledge/expert-kb-bindings.ts',
  knowledgeGraphEdges: 'main/knowledge/graph-store.ts',
  knowledgeGraphEntities: 'main/knowledge/graph-store.ts',
  ledgerSqliteDatabase: 'persistence/ledger-sqlite-store.ts',
  recallIndexSqliteDatabase: 'persistence/recall-index-sqlite.ts',
  logsPluginInstall: 'main/extensions/plugin-install.ts',
  mattersAdmin: 'main/matter/matter-admin.ts',
  mattersArtifacts: 'main/matter/artifacts.ts',
  mattersCommerceToolResults: 'main/commerce/commerce-session-bridge.ts',
  mattersEditDrafts: 'main/session/edit-drafts.ts',
  mattersExcelWriteback: 'main/files/excel-diff-engine.ts',
  mattersFileReferences: 'main/workspace/workspace-files.ts',
  mattersFlowRuns: 'main/commerce/qoder-domain-stores.ts',
  mattersGoals: 'main/commerce/qoder-domain-stores.ts',
  mattersListingRework: 'main/commerce/commerce-session-bridge.ts',
  mattersOutcomes: 'main/commerce/qoder-domain-stores.ts',
  mattersPlans: 'main/session/plans.ts',
  mattersReviewFindings: 'main/matter/review-store.ts',
  mattersReviewReports: 'main/matter/review-store.ts',
  mattersReviews: 'main/commerce/qoder-domain-stores.ts',
  mattersSpecs: 'main/commerce/qoder-domain-stores.ts',
  matterLinksWorkspacePaths: 'main/matter/matter-workspace-links.ts',
  memoryCandidates: 'main/memory/memory-candidate-store.ts',
  memoryItems: 'main/memory/memory-store.ts',
  memoryL2Drafts: 'main/memory/tiered-memory-vault.ts',
  memoryProposals: 'main/knowledge/proposal-store.ts',
  memorySettings: 'main/memory/memory-store.ts',
  modelRoutingPolicy: 'main/settings/model-routing.ts',
  notificationsRecords: 'main/notification/notification-store.ts',
  observabilityTokenLimitAlerts: 'main/observability/token-limit-store.ts',
  observabilityTokenLimits: 'main/observability/token-limit-store.ts',
  organizationPolicy: 'main/authority/organization-policy-reconcile.ts',
  playbooksPlaybooks: 'main/knowledge/playbook-store.ts',
  playbooksRuns: 'main/knowledge/playbook-store.ts',
  preferencesDisplayPrefs: 'main/settings/preferences.ts',
  preferencesEmbeddingConfig: 'main/knowledge/embedding-config-store.ts',
  preferencesRuntimeCapabilities: 'main/runtime/runtime-capabilities-store.ts',
  preferencesSettings: 'main/settings/settings.ts',
  preferencesWindowState: 'main/shell/window-state.ts',
  preferencesWorkspaceMeta: 'main/workspace/workspace-mutations.ts',
  repoWikiIndex: 'main/knowledge/repo-wiki-store.ts',
  rootMigrationBackup: 'main/shell/root-migration.ts',
  rootOwner: 'main/authority/root-owner.ts',
  rootOwnerLock: 'main/shell/root-migration.ts',
  schemaSealManifest: 'main/migration/seal-aware-migrator.ts',
  sessionsBindings: 'main/session/session-channel.ts',
  sessionsBriefs: 'main/commerce/qoder-domain-stores.ts',
  sessionsContextBindings: 'main/session/context-bindings-store.ts',
  sessionsEdits: 'main/session/session-edits.ts',
  sessionsInputSelections: 'main/session/input-selections.ts',
  sessionsMessageFlags: 'main/session/message-flags.ts',
  sessionsSideChats: 'main/session/side-chats.ts',
  workspaceRulesRules: 'main/workspace/workspace-rules-store.ts',
} as const)

/**
 * ADR-0582 (AW-06c): shared root configuration layers written with mutually disjoint row partitions.
 * Each row names `<writerModule>:<partition>` in `SHARED_ROOT_FILE_WRITERS` so shared YAML/JSON patch
 * files never lose their closed writer attribution.
 */
export const SHARED_ROOT_FILE_WRITERS = Object.freeze({
  localPatchExtensions: 'main/extensions/extensions.ts',
  localPatchMcp: 'main/extensions/mcp.ts',
  localPatchPluginInstall: 'main/extensions/plugin-install.ts',
  localPatchRuntimeCapabilities: 'main/runtime/runtime-capabilities-store.ts',
} as const)

/**
 * ADR-0582 (AW-06c): per-id dynamic stores and non-data-root locations (e.g. `electron/logs`) that
 * still use canonical writes inside the closed writer set.
 */
export const DYNAMIC_OR_NON_DATA_ROOT_WRITERS = Object.freeze({
  automationDeliverablesByDefId: 'main/main-domain-wiring.ts',
  downloadsSanitizedReportsByMatter: 'main/workspace/downloads-report-sniffer.ts',
  draftRecordsById: 'main/matter/draft-store.ts',
  editDraftBackupsById: 'main/session/edit-draft-backups.ts',
  matterClipperInboxByMatter: 'main/shell/matter-clipper-window.ts',
  pendingInputsByMatter: 'main/session/pending-inputs.ts',
  knowledgeNotebooksByBaseId: 'main/knowledge/knowledge-store.ts',
  electronBootHealthLog: 'main/shell/safe-mode.ts',
  storeReadonlyRefreshArtifactsByMatter: 'main/commerce/store-data-refresh-pipeline.ts',
  trialOrganizationPolicy: 'main/authority/trial-mode.ts',
  offscreenThumbnailsBySha: 'main/knowledge/offscreen-thumbnail-worker.ts',
  spreadsheetArtifactVersionsByMatter: 'main/files/formula-preserving-patcher.ts',
  workspaceMemoryMarkdown: 'main/memory/workspace-memory-md.ts',
} as const)

/**
 * ADR-0581 -> ADR-0582: UNENUMERATED_DATA_FILE_WRITERS has been drained to zero in AW-06c.
 * Kept as a shrink-only empty list for structural continuity with the gate invariant.
 */
export const UNENUMERATED_DATA_FILE_WRITERS = Object.freeze([
])
