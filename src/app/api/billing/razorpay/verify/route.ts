import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { z } from "zod";
import { session } from "@/lib/auth";
import { UNIVERSITY_PLAN, razorpayAuth, razorpayConfigured } from "@/lib/razorpay";

const callbackSchema = z.object({
  institutionId: z.string().uuid(),
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
});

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
    return NextResponse.json({ error: "Only the institution owner can complete this payment." }, { status: 403 });
  if (!razorpayConfigured())
    return NextResponse.json({ error: "Razorpay is not configured on the server." }, { status: 503 });

  try {
    const parsed = callbackSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Payment details are incomplete." }, { status: 400 });
    const details = parsed.data;
    const { data: institution, error: institutionError } = await current.supabase
      .from("institutions")
      .select("id,owner_user_id")
      .eq("id", details.institutionId)
      .eq("owner_user_id", current.user.id)
      .maybeSingle();
    if (institutionError || !institution)
      return NextResponse.json({ error: "This institution is not linked to your account." }, { status: 404 });

    const admin = serviceDb();
    const { data: payment, error: paymentError } = await admin
      .from("institution_payments")
      .select("institution_id,owner_user_id,amount_paise,status")
      .eq("razorpay_order_id", details.razorpay_order_id)
      .maybeSingle();
    if (paymentError || !payment || payment.institution_id !== institution.id || payment.owner_user_id !== current.user.id)
      return NextResponse.json({ error: "The payment order could not be verified." }, { status: 400 });
    if (payment.status === "captured") return NextResponse.json({ ok: true });
    if (payment.status !== "created" || payment.amount_paise !== UNIVERSITY_PLAN.amount)
      return NextResponse.json({ error: "This payment order is not valid." }, { status: 400 });

    const { keyId, authorization } = razorpayAuth();
    const expectedSignature = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
      .update(`${details.razorpay_order_id}|${details.razorpay_payment_id}`)
      .digest();
    const receivedSignature = Buffer.from(details.razorpay_signature, "hex");
    if (expectedSignature.length !== receivedSignature.length || !timingSafeEqual(expectedSignature, receivedSignature))
      return NextResponse.json({ error: "Razorpay could not verify this payment." }, { status: 400 });

    let paymentResponse = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(details.razorpay_payment_id)}`,
      { headers: { Authorization: authorization }, cache: "no-store" },
    );
    let captured = await paymentResponse.json();
    if (
      paymentResponse.ok &&
      captured.order_id === details.razorpay_order_id &&
      captured.status === "authorized"
    ) {
      paymentResponse = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(details.razorpay_payment_id)}/capture`,
        {
          method: "POST",
          headers: {
            Authorization: authorization,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ amount: UNIVERSITY_PLAN.amount, currency: UNIVERSITY_PLAN.currency }),
          cache: "no-store",
        },
      );
      captured = await paymentResponse.json();
    }
    if (!paymentResponse.ok || captured.order_id !== details.razorpay_order_id || captured.status !== "captured" || captured.amount !== UNIVERSITY_PLAN.amount || captured.currency !== UNIVERSITY_PLAN.currency)
      return NextResponse.json({ error: "The payment has not been captured. If you were charged, contact support." }, { status: 402 });

    const { error: activationError } = await admin.rpc("activate_institution_payment", {
      order_id: details.razorpay_order_id,
      payment_id: details.razorpay_payment_id,
    });
    if (activationError) {
      console.error("Captured payment could not activate plan", activationError.message);
      return NextResponse.json({ error: "Payment was captured, but access could not be activated. Contact support with your payment ID." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Razorpay payment verification failed", error);
    return NextResponse.json({ error: "The payment could not be verified. Please contact support if you were charged." }, { status: 503 });
  }
}
