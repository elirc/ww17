/*
 * What this file does:
 * Persists versioned health score configs and deactivates prior versions per tenant.
 * What calls it:
 * src/repositories/prisma/prisma-repository-factory.ts.
 * What it calls:
 * Prisma healthScoreConfig and healthScoreComponent queries.
 * One thing a junior engineer would likely get wrong when writing something similar:
 * Updating config rows in place and losing historical versions needed to explain past score calculations.
 */

import { Prisma, type PrismaClient } from "@prisma/client";
import type { HealthScoreConfigRepository } from "@/repositories/contracts";

export function createPrismaHealthScoreConfigRepository(
  prisma: PrismaClient,
): HealthScoreConfigRepository {
  return {
    async getActiveByTenant(context) {
      const config = await prisma.healthScoreConfig.findFirst({
        where: { tenantId: context.tenantId, isActive: true },
        include: { components: { orderBy: { orderIndex: "asc" } } },
        orderBy: { version: "desc" },
      });

      if (!config) {
        throw new Error(
          `Missing active health score config for ${context.tenantId}`,
        );
      }

      return {
        id: config.id,
        tenantId: config.tenantId,
        version: config.version,
        isActive: config.isActive,
        createdAt: config.createdAt.toISOString(),
        components: config.components.map((component) => ({
          signalType: component.signalType,
          label: component.label,
          weightPercent: component.weightPercent,
          direction: component.direction,
          floorValue: component.floorValue,
          targetValue: component.targetValue,
          orderIndex: component.orderIndex,
        })),
      };
    },
    async upsertActiveByTenant(context, input) {
      const config = await prisma.$transaction(async (tx) => {
        const previous = await tx.healthScoreConfig.findFirst({
          where: { tenantId: context.tenantId },
          orderBy: { version: "desc" },
        });
        await tx.healthScoreConfig.updateMany({
          where: { tenantId: context.tenantId, isActive: true },
          data: { isActive: false },
        });

        return tx.healthScoreConfig.create({
          data: {
            tenantId: context.tenantId,
            version: (previous?.version ?? 0) + 1,
            isActive: true,
            components: {
              createMany: {
                data: input.components.map((component) => ({
                  signalType: component.signalType,
                  label: component.label,
                  weightPercent: component.weightPercent,
                  direction: component.direction,
                  floorValue: component.floorValue,
                  targetValue: component.targetValue,
                  orderIndex: component.orderIndex,
                })),
              },
            },
          },
          include: { components: { orderBy: { orderIndex: "asc" } } },
        });
      });

      return {
        id: config.id,
        tenantId: config.tenantId,
        version: config.version,
        isActive: config.isActive,
        createdAt: config.createdAt.toISOString(),
        components: config.components.map((component) => ({
          signalType: component.signalType,
          label: component.label,
          weightPercent: component.weightPercent,
          direction: component.direction,
          floorValue: component.floorValue,
          targetValue: component.targetValue,
          orderIndex: component.orderIndex,
        })),
      };
    },
    async publishActiveByTenant(context, input, snapshots, audit) {
      const config = await prisma.$transaction(async (tx) => {
        const previous = await tx.healthScoreConfig.findFirst({
          where: { tenantId: context.tenantId },
          orderBy: { version: "desc" },
        });
        await tx.healthScoreConfig.updateMany({
          where: { tenantId: context.tenantId, isActive: true },
          data: { isActive: false },
        });
        const created = await tx.healthScoreConfig.create({
          data: {
            tenantId: context.tenantId,
            version: (previous?.version ?? 0) + 1,
            isActive: true,
            components: {
              createMany: {
                data: input.components.map((component) => ({
                  signalType: component.signalType,
                  label: component.label,
                  weightPercent: component.weightPercent,
                  direction: component.direction,
                  floorValue: component.floorValue,
                  targetValue: component.targetValue,
                  orderIndex: component.orderIndex,
                })),
              },
            },
          },
          include: { components: { orderBy: { orderIndex: "asc" } } },
        });
        await tx.accountHealthSnapshot.deleteMany({
          where: { tenantId: context.tenantId },
        });
        await tx.accountHealthSnapshot.createMany({
          data: snapshots.map((snapshot) => ({
            id: snapshot.id,
            tenantId: context.tenantId,
            accountId: snapshot.accountId,
            overallScore: snapshot.overallScore,
            status: snapshot.status,
            calculatedAt: new Date(snapshot.calculatedAt),
            breakdownJson: snapshot.breakdown as Prisma.InputJsonValue,
          })),
        });
        await tx.auditLog.create({
          data: {
            id: audit.id,
            tenantId: context.tenantId,
            actorUserId: audit.actorUserId,
            entityType: audit.entityType,
            entityId: created.id,
            action: audit.action,
            metadata: audit.metadata as Prisma.InputJsonValue,
            createdAt: new Date(audit.createdAt),
          },
        });
        return created;
      });
      return {
        id: config.id,
        tenantId: config.tenantId,
        version: config.version,
        isActive: config.isActive,
        createdAt: config.createdAt.toISOString(),
        components: config.components.map((component) => ({
          signalType: component.signalType,
          label: component.label,
          weightPercent: component.weightPercent,
          direction: component.direction,
          floorValue: component.floorValue,
          targetValue: component.targetValue,
          orderIndex: component.orderIndex,
        })),
      };
    },
  };
}
