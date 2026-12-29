import { NextRequest, NextResponse } from "next/server";
import { processMpNotification, webhookSignatureValid } from "@/lib/mp-webhook";
import { sanitizeText } from "@/lib/pii-sanitizer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const url = new URL(req.url);
  const body = await req.json().catch(() => ({} as any));
  const topic = String(url.searchParams.get("topic") || url.searchParams.get("type") || body?.type || body?.topic || "");
  const id = String(url.searchParams.get("id") || url.searchParams.get("data.id") || body?.data?.id || body?.id || "");
  if (!id) return NextResponse.json({ ok: true, ignored: true });

  if (!webhookSignatureValid(req, id)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  try {
    const result = await processMpNotification({ topic, id, payload: body });
    if (!result.ok) return NextResponse.json({ ok: false, error: sanitizeText(result.error), event_key: result.event_key }, { status: 500 });
    return NextResponse.json(result);
  } catch (e: any) {
    console.error("[mp.webhook] unexpected:", sanitizeText(e?.message || String(e)));
    return NextResponse.json({ error: "webhook_error" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true });
}
