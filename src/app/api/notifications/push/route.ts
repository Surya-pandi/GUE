import { NextResponse } from "next/server";
import { z } from "zod";
import { session } from "@/lib/auth";
import { validPushEndpoint } from "@/lib/push-endpoint";

const subscriptionSchema = z.object({ endpoint: z.string().max(2048).refine(validPushEndpoint), keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }) });
export async function POST(request: Request) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const subscription = subscriptionSchema.parse(await request.json());
    const { error } = await current.supabase.from("web_push_subscriptions").upsert({ user_id: current.user.id, endpoint: subscription.endpoint, ...subscription.keys }, { onConflict: "user_id,endpoint" });
    if (error) return NextResponse.json({ error: "Notifications could not be enabled. Ask the administrator to complete notification setup." }, { status: 503 });
    return NextResponse.json({ enabled: true });
  } catch { return NextResponse.json({ error: "This browser's push subscription is not supported." }, { status: 400 }); }
}
export async function DELETE(request: Request) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const { endpoint } = z.object({ endpoint: z.string().max(2048) }).parse(await request.json());
    const { error } = await current.supabase.from("web_push_subscriptions").delete().eq("user_id", current.user.id).eq("endpoint", endpoint);
    return NextResponse.json({ disabled: !error }, { status: error ? 503 : 200 });
  } catch { return NextResponse.json({ error: "Invalid subscription." }, { status: 400 }); }
}
