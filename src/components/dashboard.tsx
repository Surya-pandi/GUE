import { SessionJoinLink } from "@/components/session-join-link";
import { counsellingSessionState } from "@/lib/video-session-access";
import { StudentSummary, type StudentSummaryData } from "@/components/student-summary";
import { SessionStatusRefresh } from "@/components/session-status-refresh";
import { DashboardNavigation } from "@/components/dashboard-navigation";
import { dashboardDescriptions, dashboardNavigationGroup } from "@/components/dashboard-descriptions";
import "@/app/dashboard.css";
import { CourseSelection } from "@/components/course-selection";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import {
  LayoutDashboard,
  Heart,
  CalendarDays,
  GitCompareArrows,
  Bell,
  UserRound,
  Settings,
  Building2,
  BookOpen,
  Image,
  Users,
  FileCheck,
  MessageSquare,
  ScrollText,
  ShieldCheck,
  CreditCard,
  ArrowUpRight,
  LogOut,
  Archive,
} from "lucide-react";
import { requireUser } from "@/lib/auth";
import { PageTitle, Empty, Field, Select, Textarea } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/interactive";
import { UniversityCard } from "@/components/university-card";
import { manageAction, logoutAction } from "@/app/actions";
import { streams, facilities } from "@/lib/config";
import { Params, scalar, Institution } from "@/lib/data";
import { safeExternal, uuid } from "@/lib/validation";
import { canAccessInstitutionSection, canManageInstitutionSection } from "@/lib/institution-permissions";
import { CourseEditor } from "@/components/course-editor";
import { ScheduleForm } from "@/components/schedule-form";
import { isMissingSchedulingTable, isMissingHostSessionSchema } from "@/lib/scheduling-schema";
import { CounsellingSetupNotice } from "@/components/counselling-setup-notice";
import { UploadForm } from "@/components/upload-form";
import {
  universitySteps,
  mediaCategories,
  availableSetupStep,
  type UniversitySetup,
} from "@/lib/university-setup";
import {
  saveUniversitySetupProfileAction,
  finishUniversitySetupAction,
} from "@/app/actions";
import { AdminListingControl } from "@/components/admin-listing-control";
import { AdminDeleteControl } from "@/components/admin-delete-control";
import { RazorpayPlanButton } from "@/components/razorpay-plan-button";
import {
  confirmCounsellingAction,
  decideCampusVisitAction,
  studentConfirmCampusVisitAction,
  inviteCounsellorAction,
  manageVideoCounsellingAction,
  submitCounsellingFeedbackAction,
  updateCounsellorAction,
  markAllNotificationsReadAction,
  saveUniversityCounsellingPolicyAction,
  saveCounsellingHolidayAction,
  saveCounsellorExceptionAction,
  reassignVideoCounsellingAction,
} from "@/app/actions";
import {
  adminLogoutAction,
  retryStorageCleanupAction,
} from "@/app/admin/actions";
type Role = "student" | "institution" | "admin";
type ManagedInstitution = Institution & {
  verification_notes: string;
  owner_user_id: string;
  subscription_expires_at: string | null;
  subscription_paid_at: string | null;
};
const menus = {
  student: [
    ["", "Overview", LayoutDashboard],
    ["/universities", "Explore universities", Building2],
    ["/courses", "Explore courses", BookOpen],
    ["saved", "Saved universities", Heart],
    ["counselling", "My video sessions", CalendarDays],
    ["visits", "My campus visits", CalendarDays],
    ["profile", "My profile", UserRound],
    ["notifications", "My notifications", Bell],
    ["settings", "Account settings", Settings],
  ],
  institution: [
    ["", "Overview", LayoutDashboard],
    ["profile", "Institution profile", Building2],
    ["courses", "Courses", BookOpen],
    ["gallery", "Gallery & tours", Image],
    ["schedule", "Availability", CalendarDays],
    ["counsellors", "Manage counsellors", Users],
    ["counselling-requests", "Counselling requests", CalendarDays],
    ["visit-requests", "Visit requests", CalendarDays],
    ["enquiries", "Enquiries", MessageSquare],
    ["interested-students", "Interested students", Heart],
    ["staff", "Staff management", Users],
    ["notifications", "Notifications", Bell],
    ["billing", "Plan & billing", CreditCard],
    ["settings", "Account settings", Settings],
  ],
  admin: [
    ["", "Overview", LayoutDashboard],
    ["applications", "Institution applications", FileCheck],
    ["institutions", "Institutions", Building2],
    ["removed", "Removed universities", Archive],
    ["students", "Students", Users],
    ["catalog", "Course catalog", BookOpen],
    ["enquiries", "Enquiries", MessageSquare],
    ["counselling-reports", "Counselling reports", CalendarDays],
    ["audit", "Audit logs", ScrollText],
    ["settings", "Platform settings", Settings],
  ],
};
function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([name, value]) => (
        <input type="hidden" name={name} value={value} key={name} />
      ))}
    </>
  );
}
function Status({ value }: { value: string }) {
  return (
    <span className={`status ${value}`}>{value.replaceAll("_", " ")}</span>
  );
}
function check(error: { message: string; code?: string } | null) {
  if (error) {
    console.error("Dashboard query failed:", error.code, error.message);
    throw new Error("Dashboard data could not be loaded. Please try again.");
  }
}
export async function Dashboard({
  role,
  section = "",
  p = {},
}: {
  role: Role;
  section?: string;
  p?: Params;
}) {
  const s = await requireUser(
    role === "admin"
      ? ["super_admin"]
      : role === "institution"
        ? ["institution_owner", "institution_staff", "super_admin"]
        : ["student"],
  );
  if (role === "institution" && section === "documents")
    redirect("/institution/dashboard/gallery");
  const menu = menus[role];
  if (!menu.some((item) => item[0] === section)) notFound();
  const base = `/${role}/dashboard`;
  const { supabase, user, profile } = s;
  let institution: ManagedInstitution | null = null;
  let institutionPermissions = new Set<string>();
  if (role === "institution") {
    const { data: memberships, error: membershipError } = await supabase
      .from("institution_staff")
      .select("institution_id,permissions")
      .eq("user_id", user.id)
      .eq("status", "active");
    check(membershipError);
    const memberIds = (memberships || []).map((m) => m.institution_id);
    const requested = scalar(p, "institution");
    if (requested && !uuid.safeParse(requested).success) notFound();
    let institutionQuery = supabase
      .from("institutions")
      .select("*,courses(*),institution_reviews(notes)");
    if (profile.role !== "super_admin")
      institutionQuery = memberIds.length
        ? institutionQuery.or(
            `owner_user_id.eq.${user.id},id.in.(${memberIds.join(",")})`,
          )
        : institutionQuery.eq("owner_user_id", user.id);
    if (requested) institutionQuery = institutionQuery.eq("id", requested);
    const { data, error } = await institutionQuery
      .order("created_at")
      .limit(30);
    check(error);
    const candidates = (data || []).map((i) => ({
      ...i,
      verification_notes: i.institution_reviews?.notes || "",
    }));
    institution = (candidates.find((i) => i.id === requested) ||
      candidates.find((i) => i.owner_user_id === user.id) ||
      candidates[0] ||
      null) as ManagedInstitution | null;
    institutionPermissions = new Set(
      memberships?.find((membership) => membership.institution_id === institution?.id)?.permissions || [],
    );
    if (
      institution &&
      section !== "billing" &&
      (!institution.subscription_expires_at ||
        new Date(institution.subscription_expires_at).getTime() <= Date.now())
    ) {
      redirect(`/institution/dashboard/billing?institution=${institution.id}`);
    }
  }
  const institutionOwner = profile.role === "super_admin" || institution?.owner_user_id === user.id;
  if (role === "institution" && institution && !institutionOwner) {
    if (!canAccessInstitutionSection(section, institutionOwner, institutionPermissions)) {
      redirect(`${base}?institution=${institution.id}`);
    }
  }
  const visibleMenu = role === "institution" && !institutionOwner
    ? menu.filter(([path]) => {
        const sectionPath = String(path);
        return canManageInstitutionSection(sectionPath, institutionPermissions);
      })
    : menu;
  const page = Math.max(1, Math.min(10000, Number(scalar(p, "page")) || 1));
  const start = (page - 1) * 20;
  let content: React.ReactNode;
  const instId = institution?.id || "";
  const instHidden = { institution_id: instId };
  let setup: UniversitySetup | null = null;
  if (
    role === "institution" &&
    institution?.owner_user_id === user.id &&
    profile.role !== "super_admin"
  ) {
    const { data, error } = await supabase.rpc("university_setup_status", {
      institution: instId,
    });
    check(error);
    setup = data as UniversitySetup;
  }
  const buildingProfile = Boolean(setup && !setup.complete);
  const resumeStep = setup ? availableSetupStep(setup) : 0;
  const currentStep = universitySteps.findIndex(
    (step) => step.path === section,
  );
  const stepUrl = (index: number) =>
    `${base}/${universitySteps[index].path}?institution=${instId}`;
  if (buildingProfile && section === "") {
    const paymentSuccess =
      scalar(p, "payment") === "success" ? "&payment=success" : "";
    redirect(`${stepUrl(resumeStep)}${paymentSuccess}`);
  }
  const pager = (count: number) =>
    count > 20 ? (
      <nav className="pagination">
        {page > 1 && (
          <Link
            href={`${base}/${section}?page=${page - 1}&institution=${instId}&q=${encodeURIComponent(scalar(p, "q"))}`}
          >
            Previous
          </Link>
        )}
        <span>
          Page {page} of {Math.ceil(count / 20)}
        </span>
        {page * 20 < count && (
          <Link
            href={`${base}/${section}?page=${page + 1}&institution=${instId}&q=${encodeURIComponent(scalar(p, "q"))}`}
          >
            Next
          </Link>
        )}
      </nav>
    ) : null;
  if (role === "institution" && !institution) {
    content = (
      <>
        <Empty title="Your institution’s story starts here">
          Submit an application to begin creating your university profile.
        </Empty>
        <Link href="/register/institution" className="button">
          Register an institution
        </Link>
      </>
    );
  } else if (role === "institution" && section === "billing") {
    const expiry = institution?.subscription_expires_at
      ? new Date(institution.subscription_expires_at)
      : null;
    const remainingDays = expiry
      ? Math.max(0, Math.ceil((expiry.getTime() - Date.now()) / 86_400_000))
      : 0;
    const canPurchase = Boolean(
      institution &&
        institution.owner_user_id === user.id &&
        profile.role === "institution_owner",
    );
    content = (
      <section className="record plan-billing-card" id="plan-purchase">
        <span className="pill">UNIVERSITY PLAN</span>
        <h2>{institution?.name || "Your university"}</h2>
        <p>
          {institution?.subscription_paid_at && remainingDays > 0 && expiry
            ? `Your plan is active for ${remainingDays} more ${remainingDays === 1 ? "day" : "days"}, through ${new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(expiry)}.`
            : "Activate the 100-day plan to publish your university listing and use the university dashboard."}
        </p>
        {institution && canPurchase ? (
          <RazorpayPlanButton institutionId={institution.id} />
        ) : institution ? (
          <p className="alert">
            Ask the institution owner to purchase or renew the university plan.
          </p>
        ) : null}
      </section>
    );
  } else if (section === "") {
    let counts: { label: string; value: number; href?: string }[] = [];
    if (role === "student") {
      for (const [table, label] of [["saved_institutions", "Saved universities"]]) {
        const { count, error } = await supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("student_id", user.id);
        check(error);
        counts.push({ label, value: count || 0 });
      }
    } else if (role === "institution") {
      for (const [table, label] of [["courses", "Listed courses"]]) {
        const { count, error } = await supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("institution_id", instId);
        check(error);
        counts.push({ label, value: count || 0 });
      }
    } else {
      for (const [table, label] of [
        ["profiles", "Registered students"],
        ["institutions", "Institution applications"],
      ]) {
        let q = supabase
          .from(table)
          .select("id", { count: "exact", head: true });
        if (table === "profiles") q = q.eq("role", "student");
        const { count, error } = await q;
        check(error);
        counts.push({ label, value: count || 0 });
      }
      for (const status of ["approved", "pending"]) {
        const { count, error } = await supabase
          .from("institutions")
          .select("id", { count: "exact", head: true })
          .eq("verification_status", status)
          .is("removed_at", null);
        check(error);
        counts.push({
          label:
            status === "approved"
              ? "Published universities"
              : "Setup in progress",
          value: count || 0,
        });
      }
    }
    if (role !== "admin") {
      const [appointments, notices] = await Promise.all([
        supabase.from("counselling_appointments").select("id", { count: "exact", head: true }).eq(role === "student" ? "student_id" : "institution_id", role === "student" ? user.id : instId).eq("status", "confirmed"),
        supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null),
      ]);
      if (!appointments.error) counts.push({ label: "Confirmed sessions", value: appointments.count || 0, href: `${base}/${role === "student" ? "counselling" : "counselling-requests"}${instId ? `?institution=${instId}` : ""}` });
      if (!notices.error) counts.push({ label: "Unread updates", value: notices.count || 0, href: `${base}/notifications${instId ? `?institution=${instId}` : ""}` });
    }
    content = (
      <>
        {role !== "admin" && (
          <section className="workspace-welcome" aria-label="Your next step">
            <div>
              <span className="workspace-kicker">{role === "student" ? "MAKE YOUR NEXT MOVE" : "YOUR ADMISSIONS WORKSPACE"}</span>
              <h2>{role === "student" ? "Find your next opportunity" : "Make time for your next conversation"}</h2>
              <p>{role === "student"
                ? "Find universities you love, compare your options, and connect with an admissions team."
                : "Publish your availability, manage appointments, and connect with students."}</p>
              <Link className="button" href={role === "student" ? "/universities" : `${base}/schedule?institution=${instId}`}>
                {role === "student" ? "Explore universities" : "Manage availability"} <ArrowUpRight size={18} />
              </Link>
            </div>
          </section>
        )}
        {role === "admin" && (
          <div className="admin-overview-banner">
            <div>
              <span className="admin-chip">
                <ShieldCheck size={14} /> PLATFORM OPERATIONS
              </span>
              <h2>Your platform at a glance</h2>
              <p>
                Review what’s waiting. Manage what’s live. Keep your university
                community moving forward.
              </p>
            </div>
            <Link href={`${base}/applications`} className="admin-primary-link">
              View university registrations <ArrowUpRight size={20} />
            </Link>
          </div>
        )}
        {institution && (
          <div className="alert">
            {institution.name} ·{" "}
            <Status value={institution.verification_status} />
            <p>
              {institution.verification_notes ||
                (institution.verification_status === "approved"
                  ? "Your university is published. Keep your courses and photos up to date."
                  : "Complete setup to publish your university automatically.")}
            </p>
          </div>
        )}
        <div className="metrics">
          {counts.map((c) => role !== "admin" ? (
            <Link key={c.label} className="metric workspace-metric"
              href={c.href || (role === "student" ? `${base}/saved` : `${base}/courses?institution=${instId}`)}>
              <span className="workspace-metric-top">{c.label === "Confirmed sessions" ? <CalendarDays size={19} /> : c.label === "Unread updates" ? <Bell size={19} /> : role === "student" ? <Heart size={19} /> : <BookOpen size={19} />}<ArrowUpRight size={16} /></span>
              <strong>{c.value}</strong>
              <span>{c.label}</span>
              <small>View details</small>
            </Link>
          ) : (
            <div key={c.label} className="metric">
              <strong>{c.value}</strong>
              <span>{c.label}</span>
            </div>
          ))}
        </div>
        {role !== "admin" && (
          <section className="workspace-shortcuts" aria-label="Quick actions">
            {(role === "student" ? [
              { title: "My counselling sessions", text: "Review bookings, reschedule, and join calls.", href: `${base}/counselling`, icon: CalendarDays },
              { title: "Compare your shortlist", text: "See your options side by side.", href: "/compare", icon: GitCompareArrows },
              { title: "Build your profile", text: "Keep your details up to date.", href: `${base}/profile`, icon: UserRound },
              { title: "Stay in the loop", text: "Read your account updates.", href: `${base}/notifications`, icon: Bell },
            ] : [
              { title: "Counselling appointments", text: "Review bookings and start a video session.", href: `${base}/counselling-requests?institution=${instId}`, icon: CalendarDays },
              { title: "Courses & fees", text: "Keep your programmes and fees current.", href: `${base}/courses?institution=${instId}`, icon: BookOpen },
              { title: "Counselling team", text: "Invite counsellors and manage their profiles.", href: `${base}/counsellors?institution=${instId}`, icon: Users },
              { title: "Student enquiries", text: "Review questions from prospective students.", href: `${base}/enquiries?institution=${instId}`, icon: MessageSquare },
            ]).map(({ title, text, href, icon: Icon }) => (
              <Link href={href} key={title}><Icon size={21} /><strong>{title}</strong><span>{text}</span><ArrowUpRight className="shortcut-arrow" size={17} /></Link>
            ))}
          </section>
        )}
        {role === "admin" && (
          <div className="admin-shortcuts">
            <Link href={`${base}/institutions`}>
              <Building2 />
              <strong>University directory</strong>
              <span>Review, manage, or remove listings</span>
              <ArrowUpRight />
            </Link>
            <Link href={`${base}/students`}>
              <Users />
              <strong>Student community</strong>
              <span>View registered student accounts</span>
              <ArrowUpRight />
            </Link>
          </div>
        )}
      </>
    );
  } else if (section === "saved") {
    let savedQuery = supabase.from("saved_institutions").select("id,institution_id,institutions(*,courses(*))", { count: "exact" }).eq("student_id", user.id);
    const savedFocus = scalar(p, "focus");
    if (uuid.safeParse(savedFocus).success) savedQuery = savedQuery.eq("institution_id", savedFocus);
    const { data, count, error } = await savedQuery.order("created_at", { ascending: false }).range(start, start + 19);
    check(error);
    content = (
      <>
        {data?.length ? (
          <div className="university-grid listing-grid">
            {data.map((row) => (
              <div key={row.id} id={`university-${row.institution_id}`}>
                {row.institutions ? (
                  <UniversityCard
                    university={row.institutions as unknown as Institution}
                  />
                ) : (
                  <p>This institution is currently unavailable.</p>
                )}
                <ActionForm action={manageAction} submit="Remove from saved">
                  <Hidden
                    values={{
                      operation: "save",
                      institution_id: row.institution_id,
                      remove: "true",
                    }}
                  />
                </ActionForm>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="Leave room for possibilities">
            Save a university from its profile and come back to it here.
          </Empty>
        )}
        <Link className="text-link" href="/compare">
          Compare your selections →
        </Link>
        {pager(count || 0)}
      </>
    );
  } else if (section === "profile" && role === "student") {
    const { data: interests, error } = await supabase
      .from("student_interests")
      .select("*")
      .eq("student_id", user.id)
      .maybeSingle();
    check(error);
    content = (
      <div className="form-card wide">
        <Link className="text-link" href="/student/details">
          Edit academic details and parent’s number →
        </Link>
        <ActionForm action={manageAction}>
          <Hidden values={{ operation: "profile" }} />
          <div className="form-grid">
            <Field
              label="Full name"
              name="full_name"
              defaultValue={profile.full_name}
              required
            />
            <Field
              label="Phone (optional)"
              name="phone"
              type="tel"
              defaultValue={profile.phone}
            />
            <Field
              label="Education level (optional)"
              name="education_level"
              defaultValue={profile.education_level}
            />
            <Field
              label="District (optional)"
              name="district"
              defaultValue={profile.district ?? ""}
              placeholder="e.g. Coimbatore"
            />
            <Field
              label="Preferred states, separated by commas (optional)"
              name="preferred_states"
              defaultValue={interests?.preferred_states.join(", ")}
            />
            <Field
              label="Maximum budget in INR (optional)"
              name="preferred_budget_max"
              type="number"
              min={0}
              defaultValue={interests?.preferred_budget_max || ""}
            />
          </div>
          <p>Preferred streams (optional)</p>
          <div className="tags">
            {streams.map((stream) => (
              <label className="check" key={stream}>
                <input
                  type="checkbox"
                  name="preferred_streams"
                  value={stream}
                  defaultChecked={interests?.preferred_streams.includes(stream)}
                />
                {stream}
              </label>
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              name="email_notifications"
              defaultChecked={profile.email_notifications}
            />
            Send me account update emails
          </label>
        </ActionForm>
      </div>
    );
  } else if (section === "profile" && institution) {
    content = (
      <div className="form-card wide">
        <p className="alert">
          Your profile changes appear automatically once your university setup
          is complete.
        </p>
        <ActionForm
          action={
            buildingProfile ? saveUniversitySetupProfileAction : manageAction
          }
          submit={
            buildingProfile ? "Save and continue to courses →" : "Save profile"
          }
        >
          <Hidden values={{ operation: "institution", ...instHidden }} />
          <Field
            label="Institution name"
            name="name"
            defaultValue={institution.name}
            required
          />
          <Textarea
            label="Institution overview"
            name="description"
            defaultValue={institution.description}
            required={buildingProfile}
          />
          <div className="form-grid">
            <Field
              label="City"
              name="city"
              defaultValue={institution.city}
              required
            />
            <Field
              label="State"
              name="state"
              defaultValue={institution.state}
              required
            />
            <Field
              label="Address"
              name="address"
              defaultValue={institution.address}
              required={buildingProfile}
            />
            <Field
              label="Phone"
              name="phone"
              defaultValue={institution.phone}
              required={buildingProfile}
            />
            <Field
              label="Website (HTTPS)"
              name="website_url"
              type="url"
              defaultValue={institution.website_url}
            />
          </div>
          <p>Facilities</p>
          <div className="tags">
            {facilities.map((f) => (
              <label className="check" key={f}>
                <input
                  type="checkbox"
                  name="facilities"
                  value={f}
                  defaultChecked={institution!.facilities.includes(f)}
                />
                {f}
              </label>
            ))}
          </div>
          <Textarea
            label="Hostel details"
            name="hostel_details"
            defaultValue={institution.hostel_details}
          />
          <Textarea
            label="Admission process"
            name="admission_process"
            defaultValue={institution.admission_process}
          />
        </ActionForm>
      </div>
    );
  } else if (section === "courses") {
    const { data: categories, error } = await supabase
      .from("course_categories")
      .select("name")
      .eq("enabled", true);
    check(error);
    content = (
      <>
        <CourseSelection
          institutionId={instId}
          categories={categories?.map((category) => category.name) || streams}
          existing={institution?.courses || []}
          continueSetup={buildingProfile}
        />
        {institution?.courses.map((c) => (
          <CourseEditor
            key={c.id}
            course={c}
            institutionId={instId}
            categories={categories?.map((x) => x.name) || streams}
          />
        ))}
      </>
    );
  } else if (section === "counselling" && role === "student") {
    const { data: appointments, error } = await supabase
      .from("counselling_appointments")
      .select("id,institution_id,counsellor_id,starts_at,ends_at,status,student_notes,meeting_ended_at,live_ends_at,counsellors(full_name,photo_url,department,specialization)")
      .eq("student_id", user.id)
      .order("starts_at", { ascending: false });
    if (isMissingHostSessionSchema(error)) {
      console.error("Apply migration 042_host_started_counselling.sql to enable host-started sessions.");
      return <CounsellingSetupNotice />;
    }
    check(error);
    const institutionIds = [...new Set((appointments || []).map((item) => item.institution_id))];
    const appointmentIds = (appointments || []).map((item) => item.id);
    const [{ data: institutions, error: institutionsError }, { data: feedback, error: feedbackError }] = await Promise.all([
      institutionIds.length ? supabase.from("institutions").select("id,name,slug,cover_image_path").in("id", institutionIds) : Promise.resolve({ data: [], error: null }),
      appointmentIds.length ? supabase.from("counselling_feedback").select("appointment_id").in("appointment_id", appointmentIds) : Promise.resolve({ data: [], error: null }),
    ]);
    check(institutionsError);
    check(feedbackError);
    const institutionById = new Map((institutions || []).map((item) => [item.id, item]));
    const feedbackIds = new Set((feedback || []).map((item) => item.appointment_id));
    const now = Date.now();
    const upcoming = (appointments || []).filter((item) => counsellingSessionState(item, now) !== "closed").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const elapsed = (appointments || []).filter(item => item.status === "confirmed" && counsellingSessionState(item, now) === "closed");
    const completed = (appointments || []).filter((item) => item.status === "completed");
    const cancelled = (appointments || []).filter((item) => item.status === "cancelled" || item.status === "no_show");
    const card = (appointment: NonNullable<typeof appointments>[number]) => {
      const university = institutionById.get(appointment.institution_id);
      const counsellor = Array.isArray(appointment.counsellors) ? appointment.counsellors[0] : appointment.counsellors;
      const state = counsellingSessionState(appointment, now);
      return (
        <article className="record booking-card" id={`appointment-${appointment.id}`} key={appointment.id}>
          <div className="record-top"><h3>{university?.name || "Video counselling"}</h3><Status value={appointment.status} /></div>
          <p><LocalTime value={appointment.starts_at} /> · 60 minutes</p>
          {!counsellor && <p>Hosted by the university team</p>}
          {counsellor && <p>Counsellor: {counsellor.full_name}{counsellor.department ? ` · ${counsellor.department}` : ""}</p>}
          {appointment.student_notes && <p>Your notes: {appointment.student_notes}</p>}
          {university?.slug && <Link className="text-link" href={`/universities/${university.slug}`}>View university profile</Link>}
          {state !== "closed" && <p><SessionJoinLink appointment={appointment} /></p>}
          {state === "ready" && new Date(appointment.starts_at).getTime() > now && (
            <div className="inline-actions">
              {university?.slug && <Link className="button secondary" href={`/universities/${university.slug}/availability?kind=counselling&reschedule=${appointment.id}`}>Reschedule</Link>}
              <ActionForm action={manageVideoCounsellingAction} submit="Cancel appointment">
                <Hidden values={{ appointment_id: appointment.id, operation: "cancel" }} />
              </ActionForm>
            </div>
          )}
          {state === "closed" && <p>This session is closed. {university?.slug && <Link className="button secondary" href={`/universities/${university.slug}/availability?kind=counselling`}>Request a new video session</Link>}</p>}
          {appointment.status === "completed" && !feedbackIds.has(appointment.id) && (
            <ActionForm action={submitCounsellingFeedbackAction} submit="Send feedback">
              <Hidden values={{ appointment_id: appointment.id }} />
              <Select label="Session rating" name="rating" options={["5","4","3","2","1"]} />
              <Textarea label="Comments (optional)" name="comments" />
            </ActionForm>
          )}
        </article>
      );
    };
    content = (appointments || []).length ? (
      <div>
        <h2>Upcoming</h2>{upcoming.length ? upcoming.map(card) : <p>No upcoming sessions.</p>}
        {elapsed.length > 0 && <><h2>Past sessions</h2>{elapsed.map(card)}</>}
        <h2>Completed</h2>{completed.length ? completed.map(card) : <p>No completed sessions yet.</p>}
        <h2>Cancelled and missed</h2>{cancelled.length ? cancelled.map(card) : <p>No cancelled or missed sessions.</p>}
      </div>
    ) : <Empty title="No counselling sessions yet">Choose a university and book a 60-minute video session. Your university session and joining link will appear here.</Empty>;
    const legacyBookingId = scalar(p, "booking");
    if (uuid.safeParse(legacyBookingId).success) {
      const { data: legacyBooking } = await supabase.from("counselling_bookings").select("id,starts_at,ends_at,status,student_enquiry").eq("id", legacyBookingId).eq("student_id", user.id).maybeSingle();
      if (legacyBooking) content = <><article className="record booking-card" id={`booking-${legacyBooking.id}`}><div className="record-top"><h3>Counselling booking</h3><Status value={legacyBooking.status} /></div><p><LocalTime value={legacyBooking.starts_at} /> to <LocalTime value={legacyBooking.ends_at} /></p><p>{legacyBooking.student_enquiry}</p></article>{content}</>;
    }
  } else if (section === "counselling-requests" && role === "institution") {
    const { data: bookings, error } = await supabase
      .from("counselling_bookings")
      .select("*")
      .eq("institution_id", instId)
      .order("starts_at", { ascending: true });
    check(error);
    const { data: openCounsellingSlots, error: openSlotsError } = await supabase
      .from("counselling_slots")
      .select("id,starts_at,ends_at")
      .eq("institution_id", instId)
      .eq("status", "open")
      .gt("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(100);
    check(openSlotsError);
    const studentIds = [...new Set((bookings || []).map((booking) => booking.student_id))];
    const { data: students, error: studentsError } = studentIds.length
      ? await supabase.from("profiles").select("id,full_name,phone").in("id", studentIds)
      : { data: [], error: null };
    check(studentsError);
    const studentById = new Map((students || []).map((student) => [student.id, student]));
    const { data: videoBookings, error: videoError } = await supabase.from("counselling_appointments")
      .select("id,student_id,starts_at,ends_at,status,student_notes,counsellor_id,meeting_ended_at,live_ends_at,counsellors(full_name)")
      .eq("institution_id", instId).order("starts_at", { ascending: false });
    check(videoError);
    const { data: videoStudents, error: videoStudentError } = await supabase.rpc("university_student_details", { institution: instId, source: "video" });
    const videoStudentById = new Map<string, StudentSummaryData>(((videoStudents || []) as StudentSummaryData[]).map(student => [student.student_id, student]));
    if (videoStudentError) console.error("University student details lookup failed:", videoStudentError.code);
    const { data: roster, error: rosterError } = await supabase.from("counsellors")
      .select("id,full_name").eq("institution_id", instId).eq("status", "active");
    check(rosterError);
    const videoContent = <div className="booking-list">{videoBookings?.map((appointment) => {
      const host = Array.isArray(appointment.counsellors) ? appointment.counsellors[0] : appointment.counsellors;
      const student = videoStudentById.get(appointment.student_id);
      return <article className="record booking-card" key={appointment.id} id={`appointment-${appointment.id}`}>
        <div className="record-top"><h3>{student?.full_name || "Student video appointment"}</h3><Status value={appointment.status} /></div>
        <p><LocalTime value={appointment.starts_at} /> to <LocalTime value={appointment.ends_at} /></p>
        <p>Host: {host?.full_name || "University team"}</p>
        {student ? <StudentSummary student={student} /> : <p>Student details are temporarily unavailable.</p>}
        {appointment.student_notes && <p>Student notes: {appointment.student_notes}</p>}
        {counsellingSessionState(appointment) === "closed" && <p>This session is closed. The student must request a new video session.</p>}
        {counsellingSessionState(appointment) !== "closed" && <>
          {!appointment.counsellor_id && <SessionJoinLink appointment={appointment} />}
          {counsellingSessionState(appointment) === "ready" && new Date(appointment.starts_at).getTime() > Date.now() && <ActionForm action={reassignVideoCounsellingAction} submit="Save assignment">
            <Hidden values={{ appointment_id: appointment.id }} />
            <label className="field"><span>Counsellor (optional)</span><select name="counsellor_id" defaultValue={appointment.counsellor_id || "university"}>
              <option value="university">University team (no counsellor assigned)</option>
              {appointment.counsellor_id && !roster?.some((person) => person.id === appointment.counsellor_id) && <option value={appointment.counsellor_id} disabled>{host?.full_name || "Assigned counsellor"} (inactive)</option>}
              {roster?.map((person) => <option key={person.id} value={person.id}>{person.full_name}</option>)}
            </select></label>
          </ActionForm>}
        </>}
      </article>;
    })}</div>;
    content = bookings?.length ? (
      <div className="booking-list">
        {bookings.map((booking) => {
          const student = studentById.get(booking.student_id);
          return (
            <article className="record booking-card" key={booking.id} id={`booking-${booking.id}`}>
              <div className="record-top"><h3>{student?.full_name || "Student counselling request"}</h3><Status value={booking.status} /></div>
              <p><LocalTime value={booking.starts_at} /> to <LocalTime value={booking.ends_at} /></p>
              {student?.phone && <p>Student phone: <a href={`tel:${student.phone}`}>{student.phone}</a></p>}
              {booking.student_enquiry && <p>{booking.student_enquiry}</p>}
              {(booking.status === "pending" || booking.status === "reschedule_requested") && (
                <ActionForm action={confirmCounsellingAction} submit="Confirm appointment time">
                  <Hidden values={{ booking_id: booking.id }} />
                  <label className="field">
                    <span>Keep the requested time or choose another published time</span>
                    <select name="new_slot" defaultValue="">
                      <option value="">Keep the student’s requested time</option>
                      {(openCounsellingSlots || []).filter((slot) => slot.id !== booking.slot_id).map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(slot.starts_at))} IST
                        </option>
                      ))}
                    </select>
                  </label>
                </ActionForm>
              )}
            </article>
          );
        })}
      </div>
    ) : <Empty title="No counselling requests">Student requests for your published online counselling times will appear here.</Empty>;
    content = <>{videoContent}{bookings?.length ? content : !videoBookings?.length ? content : null}</>;
  } else if (section === "visits" && role === "student") {
    const { data: bookings, error } = await supabase
      .from("campus_visit_bookings")
      .select("*")
      .eq("student_id", user.id)
      .order("created_at", { ascending: false });
    check(error);
    const slotIds = [...new Set((bookings || []).map((booking) => booking.slot_id))];
    const institutionIds = [...new Set((bookings || []).map((booking) => booking.institution_id))];
    const [{ data: slots, error: slotsError }, { data: institutions, error: institutionsError }] = await Promise.all([
      slotIds.length ? supabase.from("campus_visit_slots").select("id,starts_at,ends_at").in("id", slotIds) : Promise.resolve({ data: [], error: null }),
      institutionIds.length ? supabase.from("institutions").select("id,name,slug").in("id", institutionIds) : Promise.resolve({ data: [], error: null }),
    ]);
    check(slotsError);
    check(institutionsError);
    const slotById = new Map((slots || []).map((slot) => [slot.id, slot]));
    const institutionById = new Map((institutions || []).map((item) => [item.id, item]));
    content = bookings?.length ? (
      <div className="booking-list">
        {bookings.map((booking) => {
          const slot = slotById.get(booking.slot_id);
          const institution = institutionById.get(booking.institution_id);
          return (
            <article className="record booking-card" key={booking.id} id={`booking-${booking.id}`}>
              <div className="record-top">
                <h3>{institution?.name || "Campus visit"}</h3>
                <Status value={booking.status} />
              </div>
              {slot && <p><LocalTime value={slot.starts_at} /> to <LocalTime value={slot.ends_at} /></p>}
              <p>{booking.visitor_count} {booking.visitor_count === 1 ? "visitor" : "visitors"}</p>
              {booking.student_notes && <p>{booking.student_notes}</p>}
              {booking.status === "confirmed" && (
                booking.student_confirmed_at ? <p className="booking-confirmed-note">You have confirmed your attendance.</p> : (
                  <ActionForm action={studentConfirmCampusVisitAction} submit="Confirm my visit">
                    <Hidden values={{ booking_id: booking.id }} />
                  </ActionForm>
                )
              )}
              {institution && <Link className="text-link" href={`/universities/${institution.slug}`}>View university</Link>}
            </article>
          );
        })}
      </div>
    ) : <Empty title="No campus visits yet">When you request a visit, you can track its confirmation here.</Empty>;
  } else if (section === "visit-requests" && role === "institution") {
    const { data: bookings, error } = await supabase
      .from("campus_visit_bookings")
      .select("*")
      .eq("institution_id", instId)
      .order("created_at", { ascending: false });
    check(error);
    const slotIds = [...new Set((bookings || []).map((booking) => booking.slot_id))];
    const studentIds = [...new Set((bookings || []).map((booking) => booking.student_id))];
    const [{ data: slots, error: slotsError }, { data: students, error: studentsError }] = await Promise.all([
      slotIds.length ? supabase.from("campus_visit_slots").select("id,starts_at,ends_at").in("id", slotIds) : Promise.resolve({ data: [], error: null }),
      studentIds.length ? supabase.from("profiles").select("id,full_name,phone").in("id", studentIds) : Promise.resolve({ data: [], error: null }),
    ]);
    check(slotsError);
    check(studentsError);
    const slotById = new Map((slots || []).map((slot) => [slot.id, slot]));
    const studentById = new Map((students || []).map((student) => [student.id, student]));
    content = bookings?.length ? (
      <div className="booking-list">
        {bookings.map((booking) => {
          const slot = slotById.get(booking.slot_id);
          const student = studentById.get(booking.student_id);
          return (
            <article className="record booking-card" key={booking.id} id={`booking-${booking.id}`}>
              <div className="record-top">
                <h3>{student?.full_name || "Student campus visit"}</h3>
                <Status value={booking.status} />
              </div>
              {slot && <p><LocalTime value={slot.starts_at} /> to <LocalTime value={slot.ends_at} /></p>}
              <p>{booking.visitor_count} {booking.visitor_count === 1 ? "visitor" : "visitors"}</p>
              {student?.phone && <p>Student phone: <a href={`tel:${student.phone}`}>{student.phone}</a></p>}
              {booking.student_notes && <p>{booking.student_notes}</p>}
              {booking.status === "pending" && (
                <ActionForm action={decideCampusVisitAction} submit="Confirm campus visit">
                  <Hidden values={{ booking_id: booking.id, decision: "confirmed" }} />
                </ActionForm>
              )}
              {booking.student_confirmed_at && <p className="booking-confirmed-note">Student confirmed attendance.</p>}
            </article>
          );
        })}
      </div>
    ) : <Empty title="No campus visit requests">Student visit requests will appear here for your team to confirm.</Empty>;
  } else if (section === "schedule") {
    const [{ data: counsellors, error: counsellorError }, { data: visits, error: visitError }, { data: university, error: universityError }, { data: templateHours, error: templateError }] = await Promise.all([
      supabase.from("counsellors").select("id,status").eq("institution_id", instId),
      supabase.from("campus_visit_slots").select("*").eq("institution_id", instId).gt("ends_at", new Date().toISOString()).order("starts_at").limit(100),
      supabase.from("institutions").select("counselling_timezone,counselling_min_notice_minutes,counselling_max_advance_days").eq("id", instId).maybeSingle(),
      supabase.from("institution_counselling_weekly_hours").select("weekday,starts_at,ends_at").eq("institution_id", instId).order("weekday"),
    ]);
    check(counsellorError);
    check(visitError);
    check(universityError);
    const { data: exceptions, error: exceptionsError } = await supabase.from("institution_counselling_blocks")
      .select("id,starts_at,ends_at,reason").eq("institution_id", instId)
      .gt("ends_at", new Date().toISOString()).order("starts_at");
    if (isMissingSchedulingTable(templateError) || isMissingSchedulingTable(exceptionsError)) {
      console.error("Scheduling setup required: apply Supabase migrations 039 and 040, then 041. Missing tables:", templateError?.code, exceptionsError?.code);
      content = <section className="form-card wide" role="status">
        <h2>Availability setup is not complete</h2>
        <p>The scheduling update has not been installed on the database yet. Please contact the site administrator to finish setup before publishing availability.</p>
        <p>Your existing appointments have not been changed.</p>
        <Link className="button secondary" href={`${base}/counselling-requests?institution=${instId}`}>View existing appointments</Link>
      </section>;
    } else {
    check(exceptionsError);
    check(templateError);
    const { data: publiclyBookable, error: visibilityError } = await supabase.rpc("is_public", { i: instId });
    check(visibilityError);
    const scheduleToday = new Intl.DateTimeFormat("en-CA", { timeZone: university?.counselling_timezone || "Asia/Kolkata" }).format(new Date());
    const availabilityPreview = await Promise.all(Array.from({ length: 7 }, async (_, index) => {
      const day = new Date(`${scheduleToday}T12:00:00Z`);
      day.setUTCDate(day.getUTCDate() + index);
      const date = day.toISOString().slice(0, 10);
      const { data, error } = await supabase.rpc("counselling_available_times", { institution: instId, requested_date: date });
      return { date, count: error ? null : (data || []).length };
    }));
    const activeCounsellors = (counsellors || []).filter((counsellor) => counsellor.status === "active");

    const currentHours = templateHours?.length
      ? { starts_at: String(templateHours[0].starts_at).slice(0, 5), ends_at: String(templateHours[0].ends_at).slice(0, 5) }
      : null;
    const availableWeekdays = (templateHours || []).map((row) => row.weekday);
    const blockedByWindow = new Map<string, { starts_at: string; ends_at: string; reason: string; exceptionIds: string[] }>();
    for (const exception of exceptions || []) {
      const key = `${exception.starts_at}|${exception.ends_at}|${exception.reason}`;
      const group: { starts_at: string; ends_at: string; reason: string; exceptionIds: string[] } = blockedByWindow.get(key) || {
        starts_at: exception.starts_at,
        ends_at: exception.ends_at,
        reason: exception.reason,
        exceptionIds: [],
      };
      group.exceptionIds.push(exception.id);
      blockedByWindow.set(key, group);
    }
    content = (
      <ScheduleForm
        key={`${currentHours?.starts_at || ""}-${currentHours?.ends_at || ""}-${availableWeekdays.join(",")}`}
        institutionId={instId}
        publiclyBookable={!!publiclyBookable}
        availabilityPreview={availabilityPreview}
        minNoticeMinutes={university?.counselling_min_notice_minutes ?? 15}
        maxAdvanceDays={university?.counselling_max_advance_days ?? 180}
        counsellingTimezone={university?.counselling_timezone || "Asia/Kolkata"}
        activeCounsellorCount={activeCounsellors.length}
        currentHours={currentHours}
        availableWeekdays={availableWeekdays}
        blockedTimes={[...blockedByWindow.values()]}
        visitSlots={visits || []}
      />
    );
    }
  } else if (section === "interested-students" && role === "institution") {
    const { data, error } = await supabase.rpc("university_student_details", { institution: instId, source: "favourites" });
    const students = (data || []) as StudentSummaryData[];
    content = error ? <Empty title="Student details are not available yet">Please ask the administrator to finish the student engagement update.</Empty> : students.length ? <div className="booking-list">
      {students.map(student => <article className="record" key={student.student_id} id={`student-${student.student_id}`}>
        <div className="record-top"><h3>{student.full_name || "Student"}</h3><span className="pill">Saved your university</span></div>
        <StudentSummary student={student} /><p className="subtle">Saved on <LocalTime value={student.interacted_at} /></p>
      </article>)}
    </div> : <Empty title="No interested students yet">When a student saves your university, their details will appear here.</Empty>;
  } else if (section === "notifications") {
    const { data, count, error } = await supabase
      .from("notifications")
      .select("*", { count: "exact" })
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .range(start, start + 19);
    check(error);
    content = (
      <>
        {data?.some((n) => !n.read_at) && <form action={markAllNotificationsReadAction} className="inline-actions"><button className="button secondary" type="submit">Mark all as read</button></form>}
        {data?.length ? (
          data.map((n) => (
            <article className="record" key={n.id} id={`notification-${n.id}`}>
              <h3><Link href={`/notifications/${n.id}`} prefetch={false}>{n.title}</Link></h3>
              <p>{n.message}</p>
              <Link className="text-link" href={`/notifications/${n.id}`} prefetch={false}>View details</Link>
              <p className="subtle">
                <LocalTime value={n.created_at} />
              </p>
              {!n.read_at && (
                <ActionForm action={manageAction} submit="Mark as read">
                  <Hidden
                    values={{ operation: "read_notification", id: n.id }}
                  />
                </ActionForm>
              )}
            </article>
          ))
        ) : (
          <Empty title="You’re all caught up">
            Account updates will appear here.
          </Empty>
        )}
        {pager(count || 0)}
      </>
    );
  } else if (section === "counsellors" && role === "institution") {
    const isInstitutionOwner = profile.role === "super_admin" || institution?.owner_user_id === user.id;
    const canManage = isInstitutionOwner || institutionPermissions.has("staff");
    if (!canManage) redirect(`${base}?institution=${instId}`);
    const canManageBookings = isInstitutionOwner || institutionPermissions.has("bookings");
    const { data: counsellors, error } = await supabase.from("counsellors")
      .select("id,user_id,full_name,email,photo_url,phone,designation,department,specialization,status,counsellor_working_hours(weekday,starts_at,ends_at,break_starts_at,break_ends_at,timezone)")
      .eq("institution_id", instId).order("full_name");
    check(error);
    const { data: appointments, error: appointmentError } = await supabase.from("counselling_appointments")
      .select("id,counsellor_id,student_id,starts_at,ends_at,status")
      .eq("institution_id", instId).order("starts_at").limit(300);
    check(appointmentError);
    const [{ data: policy, error: policyError }, { data: holidays, error: holidayError }] = await Promise.all([
      supabase.from("institutions").select("counselling_timezone,counselling_min_notice_minutes,counselling_max_advance_days").eq("id", instId).maybeSingle(),
      supabase.from("counselling_holidays").select("id,holiday_date,reason").eq("institution_id", instId).order("holiday_date").limit(100),
    ]);
    check(policyError);
    check(holidayError);
    const studentIds = [...new Set((appointments || []).map((appointment) => appointment.student_id))];
    const { data: students } = studentIds.length ? await supabase.from("profiles").select("id,full_name").in("id", studentIds) : { data: [] };
    const studentName = new Map((students || []).map((student) => [student.id, student.full_name]));
    content = (
      <>
        <div className="form-card wide">
          <h2>University booking rules</h2>
          <ActionForm action={saveUniversityCounsellingPolicyAction} submit="Save booking rules">
            <Hidden values={{ institution_id: instId }} />
            <div className="form-grid">
              <Field label="Timezone (IANA name)" name="timezone" defaultValue={policy?.counselling_timezone || "Asia/Kolkata"} required />
              <Field label="Minimum booking notice (minutes)" name="min_notice_minutes" type="number" min={0} max={10080} defaultValue={policy?.counselling_min_notice_minutes ?? 15} required />
              <Field label="Maximum advance booking (days)" name="max_advance_days" type="number" min={1} max={730} defaultValue={policy?.counselling_max_advance_days ?? 180} required />
            </div>
          </ActionForm>
        </div>
        <div className="form-card wide">
          <h2>University holidays</h2>
          <p>Bookings are unavailable for the whole university on these dates.</p>
          <ActionForm action={saveCounsellingHolidayAction} submit="Add or update holiday">
            <Hidden values={{ institution_id: instId }} />
            <div className="form-grid"><Field label="Holiday date" name="holiday_date" type="date" required /><Field label="Reason" name="reason" /></div>
          </ActionForm>
          {holidays?.map((holiday) => <p key={holiday.id}>{holiday.holiday_date} · {holiday.reason}</p>)}
        </div>
        <div className="form-card wide">
          <h2>Invite a counsellor</h2>
          <p>They receive a secure Supabase invitation to set their own password. Existing accounts are not duplicated.</p>
          <ActionForm action={inviteCounsellorAction} submit="Invite counsellor">
            <Hidden values={{ institution_id: instId }} />
            <div className="form-grid">
              <Field label="Full name" name="full_name" required />
              <Field label="Email address" name="email" type="email" required />
              <Field label="Phone" name="phone" />
              <Field label="Designation" name="designation" />
              <Field label="Department" name="department" />
              <Field label="Specialization" name="specialization" />
              <Field label="Profile photo URL" name="photo_url" type="url" />
            </div>
          </ActionForm>
        </div>
        <h2>Counsellor roster</h2>
        {counsellors?.length ? counsellors.map((counsellor) => {
          const assigned = (appointments || []).filter((appointment) => appointment.counsellor_id === counsellor.id);
          return (
            <article className="record" key={counsellor.id}>
              <div className="record-top">
                <div>{counsellor.photo_url && <img src={counsellor.photo_url} alt="" width="56" height="56" style={{ objectFit: "cover", borderRadius: "50%" }} />}<h3>{counsellor.full_name}</h3><p>{counsellor.designation} · {counsellor.department}</p><p>{counsellor.email} · {counsellor.phone}</p><p>{counsellor.specialization}</p></div>
                <Status value={counsellor.status} />
              </div>
              <p>Availability: {counsellor.counsellor_working_hours?.length ? counsellor.counsellor_working_hours.map((hour) => `${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][hour.weekday]} ${String(hour.starts_at).slice(0,5)}–${String(hour.ends_at).slice(0,5)}${hour.break_starts_at ? ` (break ${String(hour.break_starts_at).slice(0,5)}–${String(hour.break_ends_at).slice(0,5)})` : ""}`).join(" · ") : "No weekly hours set"}</p>
              <p>{assigned.length} appointment{assigned.length === 1 ? "" : "s"} assigned</p>
              <details><summary>Block unavailable time</summary>
                <ActionForm action={saveCounsellorExceptionAction} submit="Save blocked time">
                  <Hidden values={{ counsellor_id: counsellor.id, timezone: counsellor.counsellor_working_hours?.[0]?.timezone || policy?.counselling_timezone || "Asia/Kolkata" }} />
                  <div className="form-grid"><Field label="Starts at (university local time)" name="starts_at" type="datetime-local" required /><Field label="Ends at (university local time)" name="ends_at" type="datetime-local" required /><Field label="Reason" name="reason" /></div>
                </ActionForm>
              </details>
              <details><summary>Edit profile and status</summary>
                <ActionForm action={updateCounsellorAction} submit="Save counsellor profile">
                  <Hidden values={{ institution_id: instId, counsellor_id: counsellor.id }} />
                  <div className="form-grid">
                    <Field label="Full name" name="full_name" defaultValue={counsellor.full_name} required />
                    <Field label="Phone" name="phone" defaultValue={counsellor.phone} />
                    <Field label="Designation" name="designation" defaultValue={counsellor.designation} />
                    <Field label="Department" name="department" defaultValue={counsellor.department} />
                    <Field label="Specialization" name="specialization" defaultValue={counsellor.specialization} />
                    <Field label="Photo URL" name="photo_url" type="url" defaultValue={counsellor.photo_url || ""} />
                    <Select label="Account status" name="status" options={["active", "inactive"]} defaultValue={counsellor.status} />
                  </div>
                </ActionForm>
              </details>
              {assigned.length > 0 && <details><summary>Appointments</summary>{assigned.map((appointment) => (
                <div key={appointment.id} id={`appointment-${appointment.id}`}><p>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: policy?.counselling_timezone || "Asia/Kolkata" }).format(new Date(appointment.starts_at))} · {studentName.get(appointment.student_id) || "Student"} · {appointment.status}</p>
                  {canManageBookings && counsellors?.some((other) => other.status === "active" && other.id !== counsellor.id) && appointment.status === "confirmed" && new Date(appointment.starts_at).getTime() > Date.now() && (
                    <ActionForm action={reassignVideoCounsellingAction} submit="Reassign appointment">
                      <Hidden values={{ appointment_id: appointment.id }} />
                      <Select label="Assign to active counsellor" name="counsellor_id" options={(counsellors || []).filter((other) => other.status === "active" && other.id !== counsellor.id).map((other) => `${other.id}::${other.full_name}`)} />
                    </ActionForm>
                  )}
                </div>
              ))}</details>}
            </article>
          );
        }) : <Empty title="No counsellors yet">Invite your first university counsellor. Their account and dashboard are created through the secure invitation flow.</Empty>}
      </>
    );
  } else if (section === "staff") {
    const { data, error } = await supabase
      .from("institution_staff")
      .select("*")
      .eq("institution_id", instId)
      .limit(100);
    check(error);
    content = (
      <>
        <div className="form-card wide">
          <h3>Add or update a colleague</h3>
          <p>
            The colleague must already have a verified account. Only the owner
            or an administrator may manage access.
          </p>
          <ActionForm action={manageAction} submit="Save staff access">
            <Hidden values={{ operation: "staff", ...instHidden }} />
            <Field label="Colleague email" name="email" type="email" required />
            <Field label="Designation" name="designation" />
            <Select
              label="Status"
              name="status"
              options={["active", "inactive"]}
            />
            <p>Permissions</p>
            <div className="tags">
              {[
                ["profile", "Profile"],
                ["courses", "Courses"],
                ["media", "Gallery"],
                ["documents", "Documents"],
                ["bookings", "Availability"],
                ["enquiries", "Enquiries"],
              ].map(([permission, label]) => (
                <label className="check" key={permission}>
                  <input
                    type="checkbox"
                    name="permissions"
                    value={permission}
                    defaultChecked={permission === "enquiries" || permission === "bookings"}
                  />
                  {label}
                </label>
              ))}
            </div>
          </ActionForm>
        </div>
        {data?.map((staff) => (
          <div className="record" key={staff.id}>
            <h3>{staff.designation || "Staff member"}</h3>
            <p>
              {staff.user_id} · {staff.status}
            </p>
            <p>{staff.permissions.map((permission: string) => permission === "bookings" ? "availability" : permission).join(", ")}</p>
          </div>
        ))}
      </>
    );
  } else if (section === "documents" || section === "gallery") {
    const documents = section === "documents";
    const { data, error } = await supabase
      .from(
        documents ? "institution_verification_documents" : "university_media",
      )
      .select("*")
      .eq("institution_id", instId)
      .order("created_at", { ascending: false })
      .limit(100);
    check(error);
    content = (
      <>
        {documents ? (
          <UploadForm
            institutionId={instId}
            kind="document"
            continueSetup={buildingProfile}
          />
        ) : (
          <div className="gallery-upload-grid">
            {mediaCategories.map((category) => (
              <section key={category.value} className="gallery-upload-category">
                <UploadForm
                  institutionId={instId}
                  kind="media"
                  category={category.value}
                  categoryLabel={category.label}
                  continueSetup={buildingProfile}
                  uploadedCount={
                    data?.filter(
                      (item) => item.media_category === category.value,
                    ).length || 0
                  }
                />
                <p className="gallery-upload-count">
                  {data?.filter(
                    (item) => item.media_category === category.value,
                  ).length || 0}{" "}
                  photos uploaded
                  {" / 3 minimum - "}
                  {Math.max(
                    0,
                    3 -
                      (data?.filter(
                        (item) => item.media_category === category.value,
                      ).length || 0),
                  ) > 0
                    ? `${Math.max(0, 3 - (data?.filter((item) => item.media_category === category.value).length || 0))} more needed`
                    : "Requirement met"}
                </p>
              </section>
            ))}
          </div>
        )}
        {data?.map((item) => (
          <div className="record" key={item.id}>
            <h3>{item.document_type || item.alt_text}</h3>
            {!documents && (
              <span className="eyebrow">
                {mediaCategories.find(
                  (category) => category.value === item.media_category,
                )?.label || item.media_category}
              </span>
            )}
            <p>
              {item.review_status ||
                (item.is_published
                  ? "Ready for display on the published university profile"
                  : "Apply the automatic-photo migration to enable this photo")}
            </p>
            {documents && (
              <a
                className="text-link"
                href={`/api/documents/${item.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View private document ↗
              </a>
            )}
          </div>
        ))}
        {!documents && (
          <div className="form-card wide">
            <h3>Add a virtual tour</h3>
            <ActionForm action={manageAction} submit="Save virtual tour">
              <Hidden values={{ operation: "tour", ...instHidden }} />
              <Field label="Tour title" name="title" required />
              <Field
                label="Google Maps, YouTube, or Matterport HTTPS URL"
                name="tour_url"
                type="url"
                required
              />
            </ActionForm>
          </div>
        )}
      </>
    );
  } else if (
    section === "applications" ||
    section === "institutions" ||
    section === "removed"
  ) {
    let q = supabase
      .from("institutions")
      .select("*,institution_reviews(notes)", { count: "exact" });
    if (section === "applications") q = q.eq("verification_status", "pending");
    q =
      section === "removed"
        ? q.not("removed_at", "is", null)
        : q.is("removed_at", null);
    const search = scalar(p, "q")
      .trim()
      .replace(/[%_\\]/g, "")
      .slice(0, 100);
    if (search) q = q.ilike("name", `%${search}%`);
    const { data, count, error } = await q
      .order("created_at", { ascending: false })
      .range(start, start + 19);
    check(error);
    content = (
      <>
        <form className="admin-search" action={`${base}/${section}`}>
          <label>
            <span>Find a university</span>
            <input
              name="q"
              defaultValue={scalar(p, "q")}
              placeholder="Search by university name"
            />
          </label>
          <button className="button" type="submit">
            Search
          </button>
          <Link href={`${base}/${section}`}>Clear</Link>
          <span>{count || 0} results</span>
        </form>
        {data?.length ? (
          data.map((i) => (
            <article className="record" key={i.id}>
              <div className="record-top">
                <h3>{i.name}</h3>
                <Status
                  value={i.removed_at ? "removed" : i.verification_status}
                />
              </div>
              <p>
                {i.city}, {i.state} · {i.official_email}
              </p>
              <Link className="text-link" href={`/admin/review/${i.id}`}>
                View university details →
              </Link>
              {!i.removed_at && (
                <Link
                  className="text-link admin-edit-link"
                  href={`/institution/dashboard/profile?institution=${i.id}`}
                >
                  Manage university profile <ArrowUpRight size={14} />
                </Link>
              )}
              <AdminListingControl
                id={i.id}
                name={i.name}
                removed={Boolean(i.removed_at)}
              />
              <AdminDeleteControl id={i.id} name={i.name} kind="institution" />
            </article>
          ))
        ) : (
          <Empty
            title={
              section === "removed"
                ? "No removed universities"
                : "No universities found"
            }
          >
            {section === "removed"
              ? "Universities removed from discovery appear here and can be restored to the directory."
              : "Try another search or return when institutions have submitted applications."}
          </Empty>
        )}
        {pager(count || 0)}
      </>
    );
  } else if (section === "students") {
    let studentQuery = supabase
      .from("profiles")
      .select("id,full_name,created_at", { count: "exact" })
      .eq("role", "student");
    const studentSearch = scalar(p, "q")
      .trim()
      .replace(/[%_\\]/g, "")
      .slice(0, 100);
    if (studentSearch)
      studentQuery = studentQuery.ilike("full_name", `%${studentSearch}%`);
    const { data, count, error } = await studentQuery
      .order("created_at", { ascending: false })
      .range(start, start + 19);
    check(error);
    const { data: deletionRequests, error: requestsError } = await supabase
      .from("account_deletion_requests")
      .select("user_id")
      .eq("status", "pending")
      .in(
        "user_id",
        (data || []).map((row) => row.id),
      );
    check(requestsError);
    const requestingDeletion = new Set(
      (deletionRequests || []).map((row) => row.user_id),
    );
    content = (
      <>
        <form className="admin-search" action={`${base}/students`}>
          <label>
            <span>Find a student</span>
            <input
              name="q"
              defaultValue={scalar(p, "q")}
              placeholder="Search by student name"
            />
          </label>
          <button className="button" type="submit">
            Search
          </button>
          <Link href={`${base}/students`}>Clear</Link>
          <span>{count || 0} students</span>
        </form>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Account reference</th>
                <th>Registered</th>
                <th>Account management</th>
              </tr>
            </thead>
            <tbody>
              {data?.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.full_name || "Student"}
                    {requestingDeletion.has(row.id) && (
                      <span className="status pending">Deletion requested</span>
                    )}
                  </td>
                  <td>{row.id}</td>
                  <td>
                    <LocalTime value={row.created_at} />
                  </td>
                  <td>
                    <AdminDeleteControl
                      id={row.id}
                      name={row.full_name || row.id}
                      kind="student"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.length && (
          <Empty title="No students found">
            Try another name or return when students have registered.
          </Empty>
        )}
        {pager(count || 0)}
      </>
    );
  } else if (section === "enquiries") {
    let q = supabase.from("contact_enquiries").select("*", { count: "exact" });
    if (role === "institution") q = q.eq("institution_id", instId);
    if (role === "student") q = q.eq("student_id", user.id);
    const enquiryFocus = scalar(p, "focus");
    if (uuid.safeParse(enquiryFocus).success) q = q.eq("id", enquiryFocus);
    const { data, count, error } = await q
      .order("created_at", { ascending: false })
      .range(start, start + 19);
    check(error);
    content = (
      <>
        {data?.length ? (
          data.map((e) => (
            <div className="record" key={e.id} id={`enquiry-${e.id}`}>
              <div className="record-top">
                <h3>{e.subject}</h3>
                <Status value={e.status} />
              </div>
              <p>
                {e.name} · <a href={`mailto:${e.email}`}>{e.email}</a>
              </p>
              <p style={{ whiteSpace: "pre-line" }}>{e.message}</p>
              {role !== "student" && e.status !== "resolved" && (
                <ActionForm action={manageAction} submit="Mark resolved">
                  <Hidden values={{ operation: "enquiry_status", id: e.id }} />
                </ActionForm>
              )}
            </div>
          ))
        ) : (
          <Empty title="No enquiries yet">
            Messages sent to your team will appear here.
          </Empty>
        )}
        {pager(count || 0)}
      </>
    );
  } else if (section === "catalog") {
    const { data, error } = await supabase
      .from("course_categories")
      .select("*")
      .order("name");
    check(error);
    content = (
      <>
        <div className="form-card">
          <ActionForm action={manageAction} submit="Save category">
            <Hidden values={{ operation: "category" }} />
            <Field
              label="Category name (same name updates existing)"
              name="name"
              required
            />
            <label className="check">
              <input type="checkbox" name="enabled" defaultChecked />
              Enabled
            </label>
          </ActionForm>
        </div>
        {data?.map((c) => (
          <div className="record" key={c.id}>
            <h3>{c.name}</h3>
            <p>{c.enabled ? "Enabled" : "Disabled"}</p>
          </div>
        ))}
      </>
    );
  } else if (section === "audit") {
    const { data, count, error } = await supabase
      .from("audit_logs")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(start, start + 19);
    check(error);
    content = (
      <>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Entity</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {data?.map((log) => (
                <tr key={log.id}>
                  <td>
                    <LocalTime value={log.created_at} />
                  </td>
                  <td>{log.action}</td>
                  <td>{log.actor_user_id}</td>
                  <td>
                    {log.entity_type} · {log.entity_id}
                  </td>
                  <td>{log.metadata?.reason || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {pager(count || 0)}
      </>
    );
  } else if (section === "counselling-reports" && role === "admin") {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    const fromDate = scalar(p, "from") || monthStart;
    const toDate = scalar(p, "to") || today;
    const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
    const { data, error } = dateFormat.test(fromDate) && dateFormat.test(toDate)
      ? await supabase.rpc("admin_video_counselling_report", { from_date: fromDate, to_date: toDate })
      : { data: null, error: { message: "Choose valid report dates." } };
    check(error);
    const reportRows = (data || []) as Array<{ institution_id: string; institution_name: string; counsellor_id: string; counsellor_name: string; total: number; today: number; upcoming: number; completed: number; cancelled: number; no_show: number }>;
    const totals = reportRows.reduce((sum, row) => ({
      total: sum.total + Number(row.total), today: sum.today + Number(row.today), upcoming: sum.upcoming + Number(row.upcoming),
      completed: sum.completed + Number(row.completed), cancelled: sum.cancelled + Number(row.cancelled), no_show: sum.no_show + Number(row.no_show),
    }), { total: 0, today: 0, upcoming: 0, completed: 0, cancelled: 0, no_show: 0 });
    content = (
      <>
        <form method="get" className="form-grid">
          <label className="field"><span>From</span><input type="date" name="from" defaultValue={fromDate} required /></label>
          <label className="field"><span>To</span><input type="date" name="to" defaultValue={toDate} required /></label>
          <button className="button" type="submit">Filter report</button>
        </form>
        <div className="metrics">
          {[["Total bookings", totals.total], ["Today", totals.today], ["Upcoming", totals.upcoming], ["Completed", totals.completed], ["Cancelled", totals.cancelled], ["No-show", totals.no_show]].map(([label, value]) => <div className="metric" key={String(label)}><strong>{value}</strong><span>{label}</span></div>)}
        </div>
        <h2>University and counsellor results</h2>
        {reportRows.length ? <div className="table-wrap"><table><thead><tr><th>University</th><th>Counsellor</th><th>Total</th><th>Upcoming</th><th>Completed</th><th>Cancelled</th><th>No-show</th></tr></thead><tbody>{reportRows.map((row) => <tr key={`${row.institution_id}-${row.counsellor_id}`}><td>{row.institution_name}</td><td>{row.counsellor_name}</td><td>{row.total}</td><td>{row.upcoming}</td><td>{row.completed}</td><td>{row.cancelled}</td><td>{row.no_show}</td></tr>)}</tbody></table></div> : <Empty title="No counselling bookings in this period">Choose another date range or wait for appointments to be booked.</Empty>}
      </>
    );
  } else if (section === "settings" && role === "admin") {
    const { data, error } = await supabase
      .from("platform_settings")
      .select("*")
      .single();
    check(error);
    const { data: requests, error: e2 } = await supabase
      .from("account_deletion_requests")
      .select("*")
      .eq("status", "pending")
      .limit(100);
    check(e2);
    content = (
      <>
        <div className="form-card wide">
          <ActionForm action={manageAction} submit="Save platform policy">
            <Hidden values={{ operation: "settings" }} />
            <Field
              label="Student cancellation cutoff (hours)"
              name="cancellation_hours"
              type="number"
              min={0}
              max={168}
              defaultValue={data?.cancellation_hours}
            />
            <Field
              label="Record retention policy (days; manual enforcement)"
              name="retention_days"
              type="number"
              min={30}
              defaultValue={data?.retention_days}
            />
          </ActionForm>
        </div>
        <h2>Account deletion requests</h2>
        {requests?.map((r) => (
          <div className="record" key={r.id}>
            <p>User reference: {r.user_id}</p>
            <p>
              Review retention obligations and process the deletion through the
              secured operator procedure.
            </p>
          </div>
        ))}
      </>
    );
  } else if (section === "settings") {
    content = (
      <>
        <div className="record">
          <h3>Account security</h3>
          <p>{user.email}</p>
          <Link className="text-link" href="/forgot-password">
            Send a password recovery email →
          </Link>
          <form action={logoutAction} style={{ marginTop: 20 }}>
            <button className="button secondary">Log out</button>
          </form>
        </div>
        <div className="record">
          <h3>Request account deletion</h3>
          <p>
            The team will review your request, confirm your identity, and handle
            any required record retention. This does not immediately delete your
            account.
          </p>
          <ActionForm action={manageAction} submit="Request deletion">
            <Hidden values={{ operation: "delete_account" }} />
          </ActionForm>
        </div>
      </>
    );
  } else
    content = (
      <Empty title="Nothing here yet">
        New information will appear when available.
      </Empty>
    );
  return (
    <div
      className={`container dashboard modern-dashboard ${role === "admin" ? "admin-workspace" : role === "student" ? "portal-workspace student-workspace" : "portal-workspace"}`}
    >
      {role === "institution" &&
        institution &&
        institution.owner_user_id !== user.id &&
        (!institution.subscription_paid_at ||
          !institution.subscription_expires_at ||
          new Date(institution.subscription_expires_at).getTime() <= Date.now()) && (
          <aside className="subscription-reminder" aria-label="University plan reminder">
            <span className="subscription-reminder-icon"><CreditCard size={19} /></span>
            <div className="subscription-reminder-copy">
              <strong>Your university profile is hidden from students</strong>
              <p>
                Activate or renew the 100-day plan to make your profile visible
                and keep using the university workspace.
              </p>
              <Link href={`${base}/billing?institution=${institution.id}#plan-purchase`}>
                View plan and contact the owner
                <ArrowUpRight size={16} />
              </Link>
            </div>
          </aside>
        )}
      <DashboardNavigation
        key={`${role}-${instId}-${section}`}
        role={role === "admin" ? "Administration" : role === "student" ? "Student workspace" : "University workspace"}
        name={profile.full_name || "Your account"}
        items={visibleMenu.map(([path, label, Icon]) => {
          const I = Icon as typeof LayoutDashboard;
          return { href: String(path).startsWith("/") ? String(path) : `${base}${path ? "/" + path : ""}${instId ? "?institution=" + instId : ""}`, label: String(label), active: section === path, group: dashboardNavigationGroup(String(path), role), icon: <I size={18} aria-hidden="true" /> };
        })}
        account={<form action={role === "admin" ? adminLogoutAction : logoutAction}><button type="submit" aria-label="Sign out"><LogOut size={17} /></button></form>}
      />
      <div className="dashboard-main">
        {["counselling", "counselling-requests"].includes(section) && <SessionStatusRefresh />}
        <div className="workspace-page-bar"><span>{role === "admin" ? "Administration" : institution?.name || "My workspace"} <span aria-hidden="true">/</span> <strong>{String(menu.find(item => item[0] === section)?.[1] || "Overview")}</strong></span><span className="workspace-date">{new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date())}</span></div>
        <PageTitle
          eyebrow={
            section
              ? role === "admin"
                ? "PLATFORM MANAGEMENT"
                : "YOUR WORKSPACE"
              : undefined
          }
          title={
            section
              ? String(menu.find((m) => m[0] === section)?.[1] || "Dashboard")
              : `Welcome, ${profile.full_name.split(" ")[0] || "there"}.`
          }
        >
          {section ? dashboardDescriptions[section] || "Manage your information and stay up to date."
            : role === "admin" ? "Your universities, community, and platform activity in one place."
            : role === "student" ? "Your shortlist, appointments, and next steps at a glance."
            : "Your university, appointments, and latest updates at a glance."}
        </PageTitle>
        {buildingProfile && setup && (
          <section
            className="university-setup"
            aria-label="University profile setup"
          >
            <p className="eyebrow">BUILD YOUR UNIVERSITY PROFILE</p>
            <h2>
              {currentStep >= 0
                ? `Step ${currentStep + 1} of ${universitySteps.length}`
                : "Complete your setup"}
            </h2>
            <p>
              Each completed step takes you to the next section automatically.
              Your progress is saved, and you can return to any section.
            </p>
            <ol className="setup-steps">
              {universitySteps.map((step, index) => (
                <li
                  key={step.path}
                  className={
                    index === currentStep
                      ? "current"
                      : setup[step.path]
                        ? "done"
                        : ""
                  }
                >
                  {
                    <Link
                      href={stepUrl(index)}
                      aria-current={index === currentStep ? "step" : undefined}
                    >
                      <span>{setup[step.path] ? "✓" : index + 1}</span>
                      {step.label}
                    </Link>
                  }
                </li>
              ))}
            </ol>
            {currentStep >= 0 && <p>{universitySteps[currentStep].help}</p>}
          </section>
        )}
        {role === "institution" &&
          setup?.complete &&
          scalar(p, "setup") === "complete" && (
            <p className="alert success" role="status">
              Profile setup complete. Your workspace is ready. Your university
              is now available to students.
            </p>
          )}
        {role === "admin" && scalar(p, "deleted") === "1" && (
          <p className="alert success" role="status">
            The record was permanently deleted.
            {scalar(p, "cleanup") === "pending"
              ? " Some uploaded files still need cleanup. Use the file cleanup control below or in Removed universities."
              : ""}
          </p>
        )}
        {role === "admin" &&
          (section === "removed" || scalar(p, "cleanup") === "pending") && (
            <AdminCleanup />
          )}
        {role === "institution" &&
          scalar(p, "payment") === "success" && (
            <p className="alert success" role="status">
              Payment confirmed. Your 100-day university plan is active.
            </p>
          )}
        {content}
        {buildingProfile && setup && currentStep >= 0 && (
          <nav className="setup-actions" aria-label="Profile setup navigation">
            {currentStep > 0 && (
              <Link
                className="button secondary"
                href={stepUrl(currentStep - 1)}
              >
                ← Back
              </Link>
            )}
            {currentStep > 0 && currentStep < universitySteps.length - 1 && (
              <Link className="button" href={stepUrl(currentStep + 1)}>
                Next: {universitySteps[currentStep + 1].label} →
              </Link>
            )}
            {currentStep === universitySteps.length - 1 && (
              <ActionForm
                action={finishUniversitySetupAction}
                submit="Finish setup and open dashboard →"
              >
                <Hidden values={instHidden} />
              </ActionForm>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
async function AdminCleanup() {
  const { supabase } = await requireUser(["super_admin"]);
  const { count, error } = await supabase
    .from("admin_storage_cleanup")
    .select("id", { count: "exact", head: true });
  if (error)
    return (
      <p className="alert">
        Apply migration 008_admin_deletion.sql to enable permanent deletion and
        file cleanup.
      </p>
    );
  if (!count) return null;
  return (
    <div className="record">
      <h3>{count} uploaded files awaiting cleanup</h3>
      <p>
        Database records have been deleted. Retry cleanup to permanently remove
        any remaining uploaded files. Each run processes up to 100 files.
      </p>
      <ActionForm
        action={retryStorageCleanupAction}
        submit="Retry file cleanup"
      />
    </div>
  );
}
