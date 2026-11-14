"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";

type OrderResponse = {
  key: string;
  orderId: string;
  amount: number;
  amountRupees: number;
  currency: string;
  institutionName: string;
  email: string;
  error?: string;
};

type CheckoutResult = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type CheckoutOptions = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill: { email: string };
  handler: (result: CheckoutResult) => void;
  modal: { ondismiss: () => void };
  theme: { color: string };
};

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => {
      open: () => void;
      on: (event: string, callback: (response: { error?: { description?: string } }) => void) => void;
    };
  }
}

async function loadCheckout() {
  if (window.Razorpay) return true;
  const existing = document.querySelector<HTMLScriptElement>("script[data-razorpay-checkout]");
  if (existing) {
    await new Promise<void>((resolve, reject) => {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Razorpay Checkout could not load.")), { once: true });
    });
    return Boolean(window.Razorpay);
  }
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Razorpay Checkout could not load."));
    document.body.appendChild(script);
  });
  return Boolean(window.Razorpay);
}

export function RazorpayPlanButton({ institutionId }: { institutionId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function pay() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (!(await loadCheckout()) || !window.Razorpay)
        throw new Error("Razorpay Checkout could not be loaded. Please try again.");
      const orderResponse = await fetch("/api/billing/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ institutionId }),
      });
      const order = (await orderResponse.json()) as OrderResponse;
      if (!orderResponse.ok) throw new Error(order.error || "Could not start payment.");

      const checkout = new window.Razorpay({
        key: order.key,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: "GLOBAL UNIVERSITY EXPO",
        description: `100-day university plan for ${order.institutionName}`,
        prefill: { email: order.email },
        theme: { color: "#16384a" },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (result) => {
          try {
            const verificationResponse = await fetch("/api/billing/razorpay/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ institutionId, ...result }),
            });
            const verification = await verificationResponse.json();
            if (!verificationResponse.ok) throw new Error(verification.error || "Payment could not be verified.");
            router.replace(
              `/institution/dashboard?institution=${encodeURIComponent(institutionId)}&payment=success`,
            );
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "Payment verification failed.");
          } finally {
            setBusy(false);
          }
        },
      });
      checkout.on("payment.failed", (response) => {
        setMessage(response.error?.description || "Payment did not go through. You can try again.");
        setBusy(false);
      });
      checkout.open();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start payment.");
      setBusy(false);
    }
  }

  return (
    <div className="plan-purchase">
      <div className="plan-purchase-price">
        <span>100-day university plan</span>
        <strong>₹59,000</strong>
        <small>One-time payment · Listing and dashboard access</small>
      </div>
      <button className="button" type="button" onClick={pay} disabled={busy}>
        {busy ? "Preparing secure checkout…" : "Pay with Razorpay"}
        {!busy && <ArrowRight size={17} />}
      </button>
      <p className="plan-purchase-note"><ShieldCheck size={15} /> Secure checkout. Access starts after payment is confirmed.</p>
      {message && <p className="plan-purchase-message" role="status">{message}</p>}
    </div>
  );
}
