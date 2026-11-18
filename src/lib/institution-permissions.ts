export const BOOKING_MANAGEMENT_PERMISSION = "bookings";

const sectionPermissions: Record<string, string> = {
  profile: "profile",
  courses: "courses",
  gallery: "media",
  schedule: BOOKING_MANAGEMENT_PERMISSION,
  "counselling-requests": BOOKING_MANAGEMENT_PERMISSION,
  "visit-requests": BOOKING_MANAGEMENT_PERMISSION,
  enquiries: "enquiries",
  "interested-students": "enquiries",
  counsellors: "staff",
};

const ownerOnlySections = new Set(["staff"]);

export function canAccessInstitutionSection(
  section: string,
  isOwner: boolean,
  permissions: ReadonlySet<string>,
) {
  if (isOwner) return true;
  if (ownerOnlySections.has(section)) return false;
  const requiredPermission = sectionPermissions[section];
  return !requiredPermission || permissions.has(requiredPermission);
}

export function canManageInstitutionSection(
  section: string,
  permissions: ReadonlySet<string>,
) {
  if (ownerOnlySections.has(section)) return false;
  const requiredPermission = sectionPermissions[section];
  return !requiredPermission || permissions.has(requiredPermission);
}
