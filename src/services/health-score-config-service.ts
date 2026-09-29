/*
 * What this file does:
 * Owns retrieval and mutation of the active health score config and triggers downstream recalculation.
 * What calls it:
 * src/app/api/admin/health-score-config/route.ts.
 * What it calls:
 * The repository bundle, health-score-service, and audit-log-service.
 * One thing a junior engineer would likely get wrong when writing something similar:
 * Updating config rows without immediately considering the stale health snapshots they invalidate.
 */

import type { TenantScopedContext, UpsertHealthScoreConfigInput } from "@/repositories/contracts";
import { getRepositoryBundle } from "@/repositories/repository-factory";

export async function getActiveHealthScoreConfig(context: TenantScopedContext) {
  return getRepositoryBundle().healthScoreConfigs.getActiveByTenant(context);
}

export async function updateActiveHealthScoreConfig(
  context: TenantScopedContext,
  input: UpsertHealthScoreConfigInput,
) {
  const repositories = getRepositoryBundle();
  const [accounts, previous] = await Promise.all([
    repositories.accounts.listByTenant(context),
    repositories.healthScoreConfigs.getActiveByTenant(context),
  ]);
  const predicted = { ...previous, id: `pending-${context.tenantId}`, version: previous.version + 1, isActive: true, createdAt: new Date().toISOString(), components: input.components };
  const { calculateHealthSnapshot } = await import("@/lib/scoring/health-score-engine");
  const snapshots = accounts.map((account) => calculateHealthSnapshot(account, predicted));
  const audit = { id: `audit-${crypto.randomUUID()}`, tenantId: context.tenantId, actorUserId: context.actorUserId, entityType: "health_score_config", entityId: predicted.id, action: "health_score_config.updated", metadata: { version: predicted.version, componentCount: predicted.components.length }, createdAt: new Date().toISOString() };
  const config = await repositories.healthScoreConfigs.publishActiveByTenant(context, input, snapshots, audit);
  return { config, snapshots };
}

// ⚠️ SENIOR NOTE: Config updates and recalculation are intentionally coupled here. Separate them carelessly and your UI can show "new config, old scores" for a long time.
