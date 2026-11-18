// @ts-ignore Deno resolves npm: dependencies when deploying the Edge Function.
import nodemailer from "npm:nodemailer@10.4.0";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const from = Deno.env.get("EMAIL_FROM");
  const smtpHost = Deno.env.get("SMTP_HOST");
  const smtpPort = Number(Deno.env.get("SMTP_PORT") || "465");
  const smtpUser = Deno.env.get("SMTP_USER");
  const smtpPass = Deno.env.get("SMTP_PASS");
  const workerSecret = Deno.env.get("REMINDER_WORKER_SECRET");
  const siteUrl = (Deno.env.get("GUXPO_SITE_URL") || "https://guxpo.com").replace(/\/$/, "");
  if (!workerSecret || request.headers.get("x-worker-secret") !== workerSecret) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
  if (!serviceKey || !supabaseUrl || !from || !smtpHost || !smtpUser || !smtpPass || !Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) return Response.json({ error: "Reminder SMTP service is not configured." }, { status: 503, headers: corsHeaders });

  const transporter = nodemailer.createTransport({
    host: smtpHost, port: smtpPort, secure: smtpPort === 465, requireTLS: smtpPort !== 465,
    auth: { user: smtpUser, pass: smtpPass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    tls: { minVersion: "TLSv1.2" },
  });
  try { await transporter.verify(); }
  catch { transporter.close(); return Response.json({ error: "Reminder SMTP connection or authentication failed." }, { status: 503, headers: corsHeaders }); }

  const claimedResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/claim_counselling_reminders`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!claimedResponse.ok) { transporter.close(); return Response.json({ error: "Reminder queue could not be claimed." }, { status: 503, headers: corsHeaders }); }
  const claims = await claimedResponse.json() as Array<{
    delivery_id: string; appointment_id: string; recipient_user_id: string; reminder_kind: "confirmation" | "ten_minute"; recipient_email: string;
    student_name: string; university_name: string; counsellor_name: string; starts_at: string; room_name: string; timezone: string;
  }>;

  let sent = 0;
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
  for (const item of claims) {
    const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeStyle: "short", timeZone: item.timezone }).format(new Date(item.starts_at));
    const joinUrl = `${siteUrl}/counselling/join/${item.appointment_id}`;
    const isReminder = item.reminder_kind === "ten_minute";
    const heading = isReminder ? "Your session starts in 10 minutes" : "Your GUXPO counselling appointment is confirmed";
    const subject = isReminder ? "GUXPO counselling starts in 10 minutes" : "GUXPO video counselling appointment confirmed";
    const text = `Hello,\n\n${isReminder ? "Your GUXPO video counselling session starts in 10 minutes." : "Your 60-minute GUXPO video counselling appointment is confirmed."}\nUniversity: ${item.university_name}\nStudent: ${item.student_name}\nCounsellor: ${item.counsellor_name}\nTime: ${when} (${item.timezone})\n\n${isReminder ? "Check your camera and microphone, then join" : "Join securely"} here: ${joinUrl}\n\nGUXPO · Global Universities Expo`;
    const html = `<div style="font-family:Arial,sans-serif;color:#173347;max-width:600px;margin:auto"><p style="font-weight:700;color:#173e4a">GUXPO · Global Universities Expo</p><h1 style="font-size:22px">${heading}</h1><p>${isReminder ? "Check your camera and microphone before joining your private counselling session." : "Your private 60-minute video counselling appointment has been confirmed."}</p><p><strong>${escapeHtml(item.university_name)}</strong><br/>Student: ${escapeHtml(item.student_name)}<br/>Counsellor: ${escapeHtml(item.counsellor_name)}<br/>${escapeHtml(when)} (${escapeHtml(item.timezone)}) · 60 minutes</p><p><a href="${escapeHtml(joinUrl)}" style="display:inline-block;background:#2455cc;color:white;padding:12px 18px;border-radius:8px;text-decoration:none">Join video counselling</a></p></div>`;
    let ok = false;
    let failure = "SMTP delivery failed.";
    try {
      await transporter.sendMail({
        from, to: item.recipient_email, subject, text, html,
        messageId: `<counselling-${item.reminder_kind}-${item.delivery_id}@guxpo.com>`,
      });
      ok = true;
    } catch (error) { failure = error instanceof Error ? error.message.slice(0, 500) : failure; }
    const updateUrl = `${supabaseUrl}/rest/v1/counselling_reminder_deliveries?id=eq.${item.delivery_id}`;
    const now = Date.now();
    const update = await fetch(updateUrl, {
      method: "PATCH",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(ok
        ? { status: "sent", sent_at: new Date().toISOString(), locked_until: null, last_error: null }
        : { status: "failed", available_at: new Date(now + 60_000).toISOString(), locked_until: null, last_error: failure }),
    });
    if (ok && update.ok) sent++;
  }
  transporter.close();
  return Response.json({ processed: claims.length, sent }, { headers: corsHeaders });
});
