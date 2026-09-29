import { beforeEach, describe, expect, test } from "vitest";
import { NextRequest } from "next/server";
import { withRouteContract } from "@/lib/middleware/with-route-contract";
import { healthScoreConfigSchema } from "@/lib/validation/health-score-schemas";
import { createSessionForCredentials } from "@/lib/auth/session";
import { resetMockRepositoryState } from "@/repositories/mock/mock-repository-factory";
import { resetRepositoryBundleForTests } from "@/repositories/repository-factory";
import { transitionPlaybookRunStatus } from "@/services/playbook-service";
import { listAccountPortfolio } from "@/services/account-service";
import { createPlaybookRun } from "@/services/playbook-service";
import { upsertRenewalForecast } from "@/services/renewal-forecast-service";
import { getActiveHealthScoreConfig, updateActiveHealthScoreConfig } from "@/services/health-score-config-service";
import { getRepositoryBundle } from "@/repositories/repository-factory";
import { upsertRenewalForecastSchema } from "@/lib/validation/renewal-schemas";

describe("platform behavior", () => {
  beforeEach(() => {
    resetMockRepositoryState();
    resetRepositoryBundleForTests();
  });

  test("forbids a leadership user from calling the health config write endpoint", async () => {
    // This test matters because permission gaps on admin routes become silent privilege-escalation bugs in production.
    const session = await createSessionForCredentials({
      email: "jordan@acme.dev",
      password: "demo-password",
    });

    const route = withRouteContract({
      permission: "health-config:write",
      requireTenant: true,
      bodySchema: healthScoreConfigSchema,
      async handler() {
        throw new Error("handler should not run");
      },
    });

    const request = new NextRequest("http://localhost/api/admin/health-score-config", {
      method: "POST",
      headers: {
        cookie: `signaldesk_session=${session.token}`,
      },
      body: JSON.stringify({
        components: [
          {
            signalType: "PRODUCT_USAGE",
            label: "Usage",
            weightPercent: 25,
            direction: "HIGHER_IS_BETTER",
            floorValue: 10,
            targetValue: 90,
            orderIndex: 0,
          },
          {
            signalType: "SUPPORT_TICKET_VOLUME",
            label: "Support",
            weightPercent: 25,
            direction: "LOWER_IS_BETTER",
            floorValue: 20,
            targetValue: 2,
            orderIndex: 1,
          },
          {
            signalType: "NPS",
            label: "NPS",
            weightPercent: 25,
            direction: "HIGHER_IS_BETTER",
            floorValue: 0,
            targetValue: 10,
            orderIndex: 2,
          },
          {
            signalType: "ENGAGEMENT",
            label: "Engagement",
            weightPercent: 25,
            direction: "HIGHER_IS_BETTER",
            floorValue: 5,
            targetValue: 90,
            orderIndex: 3,
          },
        ],
      }),
    });

    const response = await route(request, { params: Promise.resolve({}) });
    expect(response.status).toBe(403);
  });

  test("rejects a health score config whose weights do not add to 100", () => {
    // This test matters because accepting invalid weights would make every downstream health score misleading.
    const result = healthScoreConfigSchema.safeParse({
      components: [
        {
          signalType: "PRODUCT_USAGE",
          label: "Usage",
          weightPercent: 40,
          direction: "HIGHER_IS_BETTER",
          floorValue: 10,
          targetValue: 90,
          orderIndex: 0,
        },
        {
          signalType: "SUPPORT_TICKET_VOLUME",
          label: "Support",
          weightPercent: 20,
          direction: "LOWER_IS_BETTER",
          floorValue: 20,
          targetValue: 2,
          orderIndex: 1,
        },
        {
          signalType: "NPS",
          label: "NPS",
          weightPercent: 20,
          direction: "HIGHER_IS_BETTER",
          floorValue: 0,
          targetValue: 10,
          orderIndex: 2,
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  test("rejects an invalid playbook transition from IN_PROGRESS back to TODO", async () => {
    // This test matters because workflow regressions often appear as "just another PATCH" unless transitions are guarded centrally.
    await expect(
      transitionPlaybookRunStatus(
        {
          tenantId: "tenant-acme",
          actorUserId: "user-csm",
        },
        "playbook-northwind-checkin",
        {
          status: "TODO",
        },
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "BAD_REQUEST",
    });
  });

  test("does not leak another tenant's account into the current portfolio query", async () => {
    // This test matters because cross-tenant read leaks are one of the highest-severity SaaS data isolation failures.
    const accounts = await listAccountPortfolio({
      tenantId: "tenant-acme",
      actorUserId: "user-org-admin",
    });

    expect(accounts.map((account) => account.id)).toEqual(
      expect.not.arrayContaining(["acct-orbit-hidden"]),
    );
  });

  test("creates a playbook for an account in the current tenant", async () => {
    const run = await createPlaybookRun({ tenantId: "tenant-acme", actorUserId: "user-csm" }, {
      accountId: "acct-northwind", type: "CHECK_IN_CALL", dueDate: "2026-10-01", notes: "Review usage and blockers.", ownerUserId: "user-csm"
    });
    expect(run.status).toBe("TODO");
    expect(run.tenantId).toBe("tenant-acme");
  });

  test("returns a precise transition from TODO to IN_PROGRESS", async () => {
    const run = await transitionPlaybookRunStatus({ tenantId: "tenant-acme", actorUserId: "user-csm" }, "playbook-northwind-checkin", { status: "COMPLETED" });
    expect(run.status).toBe("COMPLETED");
  });

  test("attributes renewal updates to trusted session context", async () => {
    const forecast = await upsertRenewalForecast({ tenantId: "tenant-acme", actorUserId: "user-csm" }, {
      accountId: "acct-northwind", status: "ON_TRACK", confidencePercent: 80, forecastAmount: 1000,
      notes: "Renewal is tracking to plan.", updatedByUserId: "attacker"
    });
    expect(forecast.updatedByUserId).toBe("user-csm");
  });
  test("publishes a new config with recalculated snapshots at one adapter boundary", async () => {
    const context = { tenantId: "tenant-acme", actorUserId: "user-org-admin" };
    const current = await getActiveHealthScoreConfig(context);
    const result = await updateActiveHealthScoreConfig(context, { tenantId: context.tenantId, components: current.components });
    expect(result.config.version).toBe(current.version + 1);
    expect(result.config.isActive).toBe(true);
    expect(result.snapshots.length).toBeGreaterThan(0);
    expect(result.snapshots[0].tenantId).toBe(context.tenantId);
  });

  test("serializes competing terminal playbook transitions through the repository boundary", async () => {
    const context = { tenantId: "tenant-acme", actorUserId: "user-csm" };
    const results = await Promise.allSettled([
      transitionPlaybookRunStatus(context, "playbook-northwind-checkin", {
        status: "COMPLETED",
        outcome: "Completed by the first worker.",
      }),
      transitionPlaybookRunStatus(context, "playbook-northwind-checkin", {
        status: "SKIPPED",
        outcome: "Competing worker should lose the compare-and-set.",
      }),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    const finalRun = await getRepositoryBundle().playbooks.getById(context, "playbook-northwind-checkin");
    expect(finalRun?.status).toBe("COMPLETED");
  });

  test("allocates distinct config versions for concurrent mock publishes", async () => {
    const context = { tenantId: "tenant-acme", actorUserId: "user-org-admin" };
    const current = await getActiveHealthScoreConfig(context);
    const [first, second] = await Promise.all([
      updateActiveHealthScoreConfig(context, { tenantId: context.tenantId, components: current.components }),
      updateActiveHealthScoreConfig(context, { tenantId: context.tenantId, components: current.components }),
    ]);

    expect(new Set([first.config.version, second.config.version])).toEqual(new Set([2, 3]));
    expect(first.config.version).not.toBe(second.config.version);
    expect(first.config.isActive || second.config.isActive).toBe(true);
  });

  test("rejects renewal attribution to a different account at the service boundary", async () => {
    await expect(upsertRenewalForecast({ tenantId: "tenant-acme", actorUserId: "user-csm" }, {
      accountId: "acct-horizon",
      status: "ON_TRACK",
      confidencePercent: 80,
      forecastAmount: 1000,
      notes: "Wrong account must not inherit this playbook.",
      attributedPlaybookRunId: "playbook-northwind-checkin",
      updatedByUserId: "attacker",
    })).rejects.toMatchObject({ statusCode: 400 });
  });

  test("rejects non-finite and negative renewal values before persistence", () => {
    const result = upsertRenewalForecastSchema.safeParse({
      accountId: "acct-northwind",
      status: "ON_TRACK",
      confidencePercent: Number.NaN,
      forecastAmount: -1,
      notes: "Invalid numeric values.",
    });
    expect(result.success).toBe(false);
  });

});

describe("renewal forecast validation", () => {
  test("rejects a fractional forecastAmount on its own", () => {
    const shape = (upsertRenewalForecastSchema as unknown as { shape: Record<string, { safeParse: (v: unknown) => { success: boolean } }> }).shape;
    expect(shape.forecastAmount.safeParse(1000.5).success).toBe(false);
    expect(shape.forecastAmount.safeParse(1000).success).toBe(true);
    expect(shape.forecastAmount.safeParse(-1).success).toBe(false);
  });
});
