
/**
 * Phase 12 — public health check: GET /api/health
 *
 * Minimal, honest, secret-free. Returns 200 only when the database
 * answers; 503 otherwise so uptime monitors can alert.
 *
 * The databaseTarget field identifies the configured DATABASE_URL
 * target without exposing credentials or the full connection string.
 *
 * Email/scheduler are reported as deployment facts and never cause
 * the database health probe to fail.
 */

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPlatformIntegrationStatus } from "@/lib/integrations/status";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();

  let database: "up" | "down" = "down";
  let databaseTarget: "new" | "old" | "unknown" = "unknown";

  // Identify the configured database target without exposing secrets.
  try {
    const databaseUrl = process.env.DATABASE_URL;

    if (databaseUrl) {
      const hostname = new URL(databaseUrl).hostname;

      if (hostname.includes("ep-sparkling-violet-bj3nowvg")) {
        databaseTarget = "new";
      } else if (hostname.includes("ep-rapid-firefly-be2955o4")) {
        databaseTarget = "old";
      }
    }
  } catch {
    databaseTarget = "unknown";
  }

  // Check database connectivity.
  try {
    await db.$queryRaw`SELECT 1`;
    database = "up";
  } catch {
    database = "down";
  }

  // Report non-sensitive integration status.
  let email: "configured" | "unconfigured" = "unconfigured";
  let scheduler: "external" | "internal-fallback" | "none" = "none";

  try {
    const status = getPlatformIntegrationStatus();

    email = status.email.configured ? "configured" : "unconfigured";

    scheduler = status.scheduler.internalSchedulerEnabled
      ? "internal-fallback"
      : status.scheduler.cronSecretConfigured
        ? "external"
        : "none";
  } catch {
    // Integration status must never break the health probe.
  }

  const ok = database === "up";

  return NextResponse.json(
    {
      ok,
      service: "manara-platform",
      time: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      databaseTarget,
      checks: {
        database,
        email,
        scheduler,
      },
    },
    {
      status: ok ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
