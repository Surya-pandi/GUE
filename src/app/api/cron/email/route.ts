import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 60;

function renderEmail(body: string) {
  const escaped = body.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
  return `<div style="font-family:Arial,sans-serif;color:#173347;max-width:600px;margin:auto"><p style="font-weight:700;color:#173e4a">GUXPO · Global Universities Expo</p><div style="white-space:pre-line;line-height:1.7">${escaped}</div><p style="margin-top:28px;color:#667">You received this message from GUXPO.</p></div>`;
}

export async function GET(request: Request) {
  const expected = process.env.CRON_SECRET;
  const actualBytes = Buffer.from(request.headers.get("authorization") || "");
  const expectedBytes = Buffer.from(`Bearer ${expected || ""}`);
  if (!expected || actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes, expectedBytes))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || "465");
  const username = process.env.SMTP_USER;
  const password = process.env.SMTP_PASS;
  const from = process.env.EMAIL_FROM;
  const smtpConfigured = Boolean(host && Number.isInteger(port) && port >= 1 && port <= 65535 && username && password);
  if (!from || !process.env.SUPABASE_SERVICE_ROLE_KEY || !smtpConfigured)
    return NextResponse.json({ error: "SMTP email delivery is not configured." }, { status: 503 });

  const transporter = nodemailer.createTransport({
    host, port, secure: port === 465, requireTLS: port !== 465,
    pool: true, maxConnections: 2, maxMessages: 100,
    auth: { user: username, pass: password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    tls: { minVersion: "TLSv1.2" },
  });
  try { await transporter.verify(); }
  catch {
    transporter.close();
    return NextResponse.json({ error: "SMTP connection or authentication failed." }, { status: 503 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase.rpc("claim_emails");
  if (error) {
    transporter?.close();
    return NextResponse.json({ error: "Queue unavailable" }, { status: 503 });
  }
  let sent = 0;
  let processed = 0;
  const started = Date.now();
  for (const item of data || []) {
    if (Date.now() - started > 40000) break;
    processed++;
    let ok = false;
    try {
      await transporter.sendMail({ from, to: item.recipient, subject: item.subject, text: item.body, html: renderEmail(item.body) });
      ok = true;
    } catch {
      // The lease and exponential retry schedule preserve failed deliveries.
    }
    const { error: updateError } = await supabase.from("email_outbox").update(
      ok
        ? { sent_at: new Date().toISOString(), locked_until: null }
        : { locked_until: null, available_at: new Date(Date.now() + Math.min(86400, 60 * 2 ** item.attempts) * 1000).toISOString() },
    ).eq("id", item.id);
    if (ok && !updateError) sent++;
  }
  transporter.close();
  return NextResponse.json({ processed, sent });
}
