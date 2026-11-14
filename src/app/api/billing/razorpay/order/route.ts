import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { z } from "zod";
import { session } from "@/lib/auth";
import { UNIVERSITY_PLAN, razorpayAuth, razorpayConfigured } from "@/lib/razorpay";

const institutionIdSchema = z.string().uuid();

function serviceDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Payment storage is not configured.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function POST(request: Request) {
  const current = await session();
  if (!current) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  if (current.profile.role !== "institution_owner")
    return NextResponse.json({ error: "Only the institution owner can purchase this plan." }, { status: 403 });
  if (!razorpayConfigured())
    return NextResponse.json({ error: "Razorpay is not configured on the server." }, { status: 503 });

  try {
    const payload = await request.json();
    const parsed = institutionIdSchema.safeParse(payload?.institutionId);
    if (!parsed.success) return NextResponse.json({ error: "Choose a valid institution." }, { status: 400 });

    const { data: institution, error: institutionError } = await current.supabase
      .from("institutions")
      .select("id,name,owner_user_id")
      .eq("id", parsed.data)
      .eq("owner_user_id", current.user.id)
      .maybeSingle();
    if (institutionError || !institution)
      return NextResponse.json({ error: "This institution is not linked to your account." }, { status: 404 });

    const { keyId, authorization } = razorpayAuth();
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: UNIVERSITY_PLAN.amount,
        currency: UNIVERSITY_PLAN.currency,
        receipt: `gue-${crypto.randomUUID()}`,
        notes: {
          institution_id: institution.id,
          plan: "university-100-day",
        },
      }),
      cache: "no-store",
    });
    const order = await response.json().catch(() => null);
    if (!response.ok || typeof order?.id !== "string") {
      const providerError = order?.error;
      const description =
        typeof providerError?.description === "string"
          ? providerError.description
          : null;
      console.error("Razorpay order creation was rejected", {
        status: response.status,
        code: providerError?.code,
        reason: providerError?.reason,
        description,
      });

      const error =
        response.status === 401
          ? "Razorpay rejected the server credentials. Check that the key ID and secret belong to the same Test or Live mode."
          : response.status === 400 && description
            ? `Razorpay rejected this order: ${description}`
            : "Razorpay could not create an order. Check the server logs and Razorpay account settings, then try again.";
      return NextResponse.json({ error }, { status: 502 });
    }

    const { error: insertError } = await serviceDb()
      .from("institution_payments")
      .insert({
        institution_id: institution.id,
        owner_user_id: current.user.id,
        razorpay_order_id: order.id,
        amount_paise: UNIVERSITY_PLAN.amount,
        status: "created",
      });
    if (insertError) {
      console.error("Could not store Razorpay order", insertError.message);
      return NextResponse.json({ error: "The payment could not be prepared. Please try again." }, { status: 500 });
    }

    return NextResponse.json({
      key: keyId,
      orderId: order.id,
      amount: UNIVERSITY_PLAN.amount,
      amountRupees: UNIVERSITY_PLAN.amountRupees,
      currency: UNIVERSITY_PLAN.currency,
      institutionName: institution.name,
      email: current.user.email || "",
    });
  } catch (error) {
    console.error("Razorpay order creation failed", error);
    return NextResponse.json({ error: "The payment service is unavailable. Please try again." }, { status: 503 });
  }
}
