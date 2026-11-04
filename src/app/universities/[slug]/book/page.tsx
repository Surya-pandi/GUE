import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { institution, Params, scalar } from "@/lib/data";
import { ActionForm } from "@/components/action-form";
import { Field, Textarea } from "@/components/ui";
import { autoCounsellingAction } from "@/app/actions";
import { VisitRequestForm } from "@/components/visit-request-form";

export const metadata = { title: "Book a conversation or campus visit" };

export default async function Book({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Params>;
}) {
  const { supabase } = await requireUser(["student"]);
  const c = await institution((await params).slug);
  if (!c) notFound();
  const kind =
    scalar(await searchParams, "kind") === "visit" ? "visit" : "counselling";
  const { data: slots, error } =
    kind === "counselling"
      ? await supabase
          .from("counselling_slots")
          .select("*")
          .eq("institution_id", c.id)
          .eq("status", "open")
          .gt("starts_at", new Date().toISOString())
          .order("starts_at")
          .limit(100)
      : { data: null, error: null };
  if (error) throw new Error("Availability could not be loaded.");

  return (
    <div className="container">
      <div className="form-card wide">
        <p className="eyebrow">{c.name}</p>
        <h1>
          {kind === "visit"
            ? "Picture yourself on campus."
            : "Let’s start a conversation."}
        </h1>
        <p>
          {kind === "visit"
            ? "Choose any future date and time for your visit. The university will review and confirm your request."
            : "Choose a date in India Standard Time (IST). We will automatically confirm the earliest free university slot that does not overlap your other counselling sessions."}
        </p>
        {kind === "counselling" ? (
          <ActionForm
            action={autoCounsellingAction}
            submit="Find a free slot & book"
          >
            <input type="hidden" name="institution" value={c.id} />
            <Field label="Preferred date (IST)" name="date" type="date" required />
            <Textarea label="What would you like to ask? (optional)" name="notes" />
            <p className="form-note">
              Submitting reserves a time immediately. Your confirmed time appears
              in your counselling dashboard. The university will add a Google
              Meet link there before your session. If no slot is free, choose
              another date.
            </p>
            <Link className="text-link" href="/student/dashboard/counselling">
              View my counselling bookings
            </Link>
          </ActionForm>
        ) : (
          <VisitRequestForm institutionId={c.id} />
        )}
        <Link className="text-link" href={`/universities/${c.slug}`}>
          ← Back to university
        </Link>
      </div>
    </div>
  );
}
