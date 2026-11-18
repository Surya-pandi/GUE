import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { videoNotificationDestination } from "@/lib/notification-routing";

export default async function OpenNotification({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, user, profile } = await requireUser();
  const { id } = await params;
  const { data: notice } = await supabase.from("notifications").select("notification_type,related_entity_id").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!notice) notFound();
  const student = profile.role === "student";
  const base = profile.role === "super_admin" ? "/admin/dashboard" : student ? "/student/dashboard" : "/institution/dashboard";
  const entity = notice.related_entity_id;
  if (entity && notice.notification_type === "saved_university") {
    redirect(student ? `${base}/saved?focus=${entity}#university-${entity}` : `${base}/interested-students?institution=${entity}`);
  }
  if (entity && notice.notification_type.startsWith("counselling_")) {
    const { data: appointment } = await supabase.from("counselling_appointments").select("institution_id,counsellor_id,status").eq("id", entity).maybeSingle();
    if (appointment) {
      let assignedCounsellor = false;
      if (appointment.counsellor_id && !student) {
        const { data: counsellor } = await supabase.from("counsellors").select("user_id").eq("id", appointment.counsellor_id).maybeSingle();
        assignedCounsellor = counsellor?.user_id === user.id;
      }
      redirect(videoNotificationDestination({ type: notice.notification_type, id: entity, institutionId: appointment.institution_id, status: appointment.status, student, counsellor: assignedCounsellor }));
    }
  }
  if (entity && ["booking", "reminder"].includes(notice.notification_type)) {
    for (const [table, section] of [["campus_visit_bookings", student ? "visits" : "visit-requests"], ["counselling_bookings", student ? "counselling" : "counselling-requests"]]) {
      const { data: booking } = await supabase.from(table).select("institution_id").eq("id", entity).maybeSingle();
      if (booking) redirect(`${base}/${section}?${student ? "" : `institution=${booking.institution_id}&`}booking=${entity}#booking-${entity}`);
    }
  }
  if (notice.notification_type === "enquiry") {
    const { data: enquiry } = entity ? await supabase.from("contact_enquiries").select("institution_id").eq("id", entity).maybeSingle() : { data: null };
    if (!enquiry && entity && !student) {
      const { data: university } = await supabase.from("institutions").select("id").eq("id", entity).maybeSingle();
      if (university) redirect(`${base}/enquiries?institution=${university.id}`);
    }
    redirect(`${base}/enquiries?${!student && enquiry?.institution_id ? `institution=${enquiry.institution_id}&` : ""}${enquiry ? `focus=${entity}#enquiry-${entity}` : ""}`);
  }
  if (entity && ["application", "verification"].includes(notice.notification_type)) redirect(`${base}/profile?institution=${entity}`);
  redirect(`${base}/notifications#notification-${id}`);
}
