import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { maskEmail, sanitizeMetadata, sanitizeText } from "@/lib/pii-sanitizer";

export type MembershipEventInput = {
  userId?: string | null;
  email?: string | null;
  eventType: string;
  status?: string | null;
  planCode?: string | null;
  planName?: string | null;
  billingType?: string | null;
  amount?: number | null;
  currency?: string | null;
  source: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
  note?: string | null;
  metadata?: Record<string, unknown> | null;
  dedupeKey?: string | null; // stored in metadata.dedupe_key to avoid duplicates on webhook retries
};

export async function logMembershipEvent(input: MembershipEventInput) {
  try {
    const admin = createAdminClient();
    const metadata = { ...(input.metadata || {}) } as Record<string, unknown>;
    if (input.dedupeKey) metadata.dedupe_key = input.dedupeKey;

    if (input.dedupeKey) {
      const { data: existing } = await admin
        .from("app_membership_events")
        .select("id")
        .eq("event_type", input.eventType)
        .contains("metadata", { dedupe_key: input.dedupeKey })
        .limit(1)
        .maybeSingle();
      if (existing?.id) return { ok: true as const, deduped: true as const };
    }

    const row = {
      user_id: input.userId || null,
      email: input.email ? maskEmail(String(input.email).toLowerCase()) : null,
      event_type: input.eventType,
      status: input.status ?? null,
      plan_code: input.planCode ?? null,
      plan_name: input.planName ?? null,
      billing_type: input.billingType ?? null,
      amount: typeof input.amount === "number" && Number.isFinite(input.amount) ? input.amount : null,
      currency: input.currency ?? null,
      source: input.source,
      actor_user_id: input.actorUserId || null,
      actor_email: input.actorEmail ? maskEmail(String(input.actorEmail).toLowerCase()) : null,
      note: sanitizeText(input.note),
      metadata: sanitizeMetadata(metadata),
    };
    const { error } = await admin.from("app_membership_events").insert(row);
    if (error) {
      // Table may not exist yet in prod; never break main flow.
      console.warn("[membership-events] insert failed", error.message);
      return { ok: false as const, error: error.message };
    }
    return { ok: true as const, deduped: false as const };
  } catch (e: any) {
    console.warn("[membership-events] unexpected", e?.message || e);
    return { ok: false as const, error: e?.message || "unknown" };
  }
}
