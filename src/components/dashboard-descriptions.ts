export const dashboardDescriptions: Record<string, string> = {
  "interested-students": "Students who saved your university, with their basic profile and contact details.",
  schedule:
    "Choose when students can meet your team and preview your published availability.",
  counselling:
    "Your appointments, waiting rooms, and live conversations in one place.",
  "counselling-requests":
    "Manage appointments and start a private video session when you’re ready.",
  counsellors:
    "Manage your counselling team, working hours, and session assignments.",
  visits: "Keep track of your upcoming campus visits and confirmations.",
  "visit-requests":
    "Review student visit requests and confirm their next campus experience.",
  saved: "Return to the universities you’re considering for your next step.",
  profile: "Keep your information accurate and up to date.",
  courses: "Manage programmes, admission requirements, and published fees.",
  gallery: "Give students a closer look at your campus and facilities.",
  notifications:
    "Review your latest updates, reminders, and session invitations.",
  staff: "Manage your university team and their workspace access.",
  billing: "Review your plan, access, and payment information.",
  settings: "Manage your account preferences and security.",
  applications: "Review incoming university registrations and setup progress.",
  institutions: "Find and manage universities across the platform.",
  students: "Find registered students and manage their accounts.",
  enquiries: "Review questions and follow up on new conversations.",
  "counselling-reports": "Track appointments and outcomes across universities.",
  catalog: "Organize the programme categories available across the platform.",
  audit: "Review account activity and administrative changes.",
  removed: "Review removed universities and restore eligible listings.",
};

export function dashboardNavigationGroup(path: string, role?: string) {
  if (role === "student") {
    if (path === "") return "";
    if (["/universities", "saved", "profile"].includes(path)) return "Manage";
    if (["counselling", "visits"].includes(path)) return "Appointments";
    return "Account & updates";
  }
  if (
    [
      "",
      "/universities",
      "saved",
      "institutions",
      "applications",
      "students",
      "counselling-reports",
    ].includes(path)
  )
    return "Workspace";
  if (
    [
      "schedule",
      "counselling",
      "counselling-requests",
      "visits",
      "visit-requests",
      "enquiries",
    ].includes(path)
  )
    return "Appointments";
  if (
    [
      "profile",
      "courses",
      "gallery",
      "counsellors",
      "staff",
      "catalog",
    ].includes(path)
  )
    return "Manage";
  return "Account & updates";
}
