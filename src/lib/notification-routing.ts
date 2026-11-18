export function videoNotificationDestination({ type, id, institutionId, status, student, counsellor = false }: {
  type: string; id: string; institutionId: string; status: string; student: boolean; counsellor?: boolean;
}) {
  if (["counselling_started", "counselling_ten_minute"].includes(type) && status === "confirmed") return `/counselling/join/${id}`;
  if (student) return `/student/dashboard/counselling#appointment-${id}`;
  if (counsellor) return `/counsellor/dashboard?appointment=${id}#appointment-${id}`;
  return `/institution/dashboard/counselling-requests?institution=${institutionId}#appointment-${id}`;
}
