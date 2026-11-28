import "server-only";
import nodemailer from "nodemailer";
import * as webpush from "web-push";
import { serviceDb } from "@/lib/supabase/admin";
import { config } from "@/lib/config";
import { validPushEndpoint } from "@/lib/push-endpoint";

export async function deliverCounsellingAlerts(notice: string | null = null) {
  const db = serviceDb();
  const retry = { locked_until: null, available_at: new Date(Date.now() + 60_000).toISOString() };
  const email = async () => {
    if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.EMAIL_FROM) return;
    const { data, error } = await db.rpc("claim_counselling_start_emails", { notice });
    if (error) throw new Error("Session email queue unavailable");
    const port = Number(process.env.SMTP_PORT || 465);
    const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000 });
    try {
      const deadline = Date.now() + 35_000;
      for (const item of data || []) {
        if (Date.now() > deadline) break;
        try {
          await transport.sendMail({ from: process.env.EMAIL_FROM, to: item.recipient, subject: item.subject,
            text: item.body.replace("https://guxpo.com/counselling/join/", `${config.url.replace(/\/$/, "")}/counselling/join/`) });
          await db.from("email_outbox").update({ sent_at: new Date().toISOString(), locked_until: null }).eq("id", item.id);
        } catch { await db.from("email_outbox").update(retry).eq("id", item.id); }
      }
    } finally { transport.close(); }
  };
  const push = async () => {
    const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
    const privateKey = process.env.WEB_PUSH_PRIVATE_KEY;
    if (!publicKey || !privateKey) return;
    const { data, error } = await db.rpc("claim_counselling_push", { notice });
    if (error) throw new Error("Session push queue unavailable");
    await Promise.all((data || []).map(async (item: { id: string; endpoint: string; p256dh: string; auth: string; appointment_id: string; subscription_id: string }) => {
      try {
        if (!validPushEndpoint(item.endpoint)) throw new Error("Unsupported push endpoint");
        await webpush.sendNotification({ endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth } },
          JSON.stringify({ title: "Your video session is ready", body: "Your video session has started. Tap to join your private room.", url: `/counselling/join/${item.appointment_id}`, tag: `counselling-${item.appointment_id}` }),
          { vapidDetails: { publicKey, privateKey, subject: process.env.WEB_PUSH_SUBJECT || "mailto:info@guxpo.com" }, TTL: 300, urgency: "high", timeout: 5000 });
        await db.from("counselling_push_outbox").update({ sent_at: new Date().toISOString(), locked_until: null }).eq("id", item.id);
      } catch (error) {
        if (typeof error === "object" && error && "statusCode" in error && [404, 410].includes(Number(error.statusCode))) {
          await db.from("web_push_subscriptions").delete().eq("id", item.subscription_id);
        } else await db.from("counselling_push_outbox").update(retry).eq("id", item.id);
      }
    }));
  };
  const results = await Promise.allSettled([email(), push()]);
  for (const result of results) if (result.status === "rejected") console.error("Session alert delivery will be retried.");
}
