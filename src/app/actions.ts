"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hourlySessionCount } from "@/lib/availability-dates";
import { db } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { serviceDb } from "@/lib/supabase/admin";
import { BOOKING_MANAGEMENT_PERMISSION } from "@/lib/institution-permissions";
import { config } from "@/lib/config";
import {
  accountDestination,
  isConnectionFailure,
  connectionMessage,
} from "@/lib/account-routing";
import {
  email,
  password,
  safeRedirect,
  safeExternal,
  tourHosts,
  uuid,
} from "@/lib/validation";
import type { ActionState } from "@/components/action-form";
const text = (f: FormData, key: string) => String(f.get(key) || "").trim();
function timestampWithTimezone(f: FormData, key: string, message: string) {
  const value = text(f, key);
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(new Date(value).getTime()))
    throw new Error(message);
  return value;
}
function localTimestampToUtc(value: string, timezone: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error("Choose a valid local date and time.");
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = desired;
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
    const difference = desired - represented;
    candidate += difference;
    if (difference === 0) return new Date(candidate).toISOString();
  }
  throw new Error("That local time is ambiguous or invalid in the university timezone.");
}
function failure(error: unknown): ActionState {
  if (isConnectionFailure(error)) return { error: connectionMessage };
  if (error instanceof z.ZodError)
    return { error: error.issues[0]?.message || "Please check the form." };
  return {
    error:
      error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.",
  };
}
function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}
export async function loginAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  let destination = "/dashboard";
  try {
    const supabase = await db();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.parse(text(f, "email")),
      password: String(f.get("password") || ""),
    });
    if (error)
      return {
        error: isConnectionFailure(error)
          ? connectionMessage
          : "We could not sign you in. Check your credentials and email verification.",
      };
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .single();
    check(profileError);
    if (!profile)
      throw new Error(
        "Your account profile could not be loaded. Please try again.",
      );
    destination = accountDestination(
      profile.role,
      data.user.user_metadata?.account_type === "counsellor"
        ? "counsellor"
        : text(f, "account_type") === "institution"
          ? "institution"
          : data.user.user_metadata?.account_type,
      text(f, "next"),
    );
  } catch (e) {
    return failure(e);
  }
  redirect(destination);
}
export async function registerAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  let destination = "/student/details";
  try {
    if (text(f, "website")) return { error: "Unable to submit this form." };
    if (text(f, "consent") !== "on")
      return { error: "Please acknowledge the privacy notice and terms." };
    const supabase = await db();
    const fullName = z.string().min(2).max(120).parse(text(f, "full_name"));
    const next =
      text(f, "account_type") === "institution"
        ? "/register/institution?step=application"
        : "/student/details";
    const { data, error } = await supabase.auth.signUp({
      email: email.parse(text(f, "email")),
      password: password.parse(String(f.get("password") || "")),
      options: {
        data: {
          full_name: fullName,
          account_type:
            text(f, "account_type") === "institution"
              ? "institution"
              : "student",
        },
        emailRedirectTo: `${config.url}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    check(error);
    if (!data.session)
      return {
        success:
          next === "/student/details"
            ? "Check your email to verify your account. After verification, you’ll complete your student profile."
            : "Check your email to verify your account. After verification, you’ll continue to your university application.",
      };
    destination = next;
  } catch (e) {
    return failure(e);
  }
  redirect(destination);
}
export async function saveStudentDetailsAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["student"]);
  try {
    const { error } = await supabase.rpc("save_student_details", {
      payload: Object.fromEntries(
        [
          "full_name",
          "year_passed",
          "marks",
          "cutoff",
          "phone",
          "parent_phone",
        ].map((key) => [key, text(f, key)]),
      ),
    });
    check(error);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/", "layout");
  redirect("/student/dashboard");
}

export async function forgotAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  try {
    const supabase = await db();
    const { error } = await supabase.auth.resetPasswordForEmail(
      email.parse(text(f, "email")),
      { redirectTo: `${config.url}/auth/callback?next=/reset-password` },
    );
    check(error);
    return {
      success:
        "If this email has an account, a recovery link will arrive shortly.",
    };
  } catch (e) {
    return failure(e);
  }
}
export async function resetAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser();
  try {
    const { error } = await supabase.auth.updateUser({
      password: password.parse(String(f.get("password") || "")),
    });
    check(error);
    return { success: "Password updated. You can return to your dashboard." };
  } catch (e) {
    return failure(e);
  }
}
export async function logoutAction() {
  const supabase = await db();
  await supabase.auth.signOut();
  redirect("/login");
}
export async function institutionAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser();
  try {
    const payload = Object.fromEntries(f);
    z.object({
      name: z.string().min(3).max(180),
      official_email: email,
      city: z.string().min(2),
      state: z.string().min(2),
      institution_type: z.enum([
        "University",
        "Private university",
        "Government university",
        "Deemed university",
      ]),
      representative_name: z.string().min(2),
      representative_designation: z.string().min(2),
      phone: z.string().min(8).max(30),
    }).parse(payload);
    if (text(f, "website_url") && !safeExternal(text(f, "website_url")))
      throw new Error("Enter a valid HTTPS website address.");
    const { error } = await supabase.rpc("submit_institution", { payload });
    check(error);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/institution/dashboard");
  redirect("/institution/dashboard");
}
const allowed = [
  "profile",
  "save",
  "read_notification",
  "delete_account",
  "institution",
  "course",
  "slot",
  "close_slot",
  "staff",
  "verify",
  "category",
  "settings",
  "enquiry_status",
  "tour",
] as const;
export async function manageAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser();
  try {
    const operation = z.enum(allowed).parse(text(f, "operation"));
    const payload: Record<string, unknown> = Object.fromEntries(f);
    for (const key of ["id", "institution_id"])
      if (payload[key]) uuid.parse(payload[key]);
    if (operation === "profile") {
      z.string().min(2).max(120).parse(payload.full_name);
      if (f.has("district")) {
        payload.district = z
          .string()
          .max(100, "District must be 100 characters or fewer.")
          .parse(text(f, "district"));
      }
      payload.email_notifications = text(f, "email_notifications") === "on";
      payload.preferred_streams = f.getAll("preferred_streams");
      payload.preferred_states = text(f, "preferred_states")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (operation === "institution") {
      payload.facilities = f.getAll("facilities");
      if (text(f, "website_url") && !safeExternal(text(f, "website_url")))
        throw new Error("Use a valid HTTPS website URL.");
    }
    if (operation === "course" && text(f, "remove") !== "true") {
      for (const quota of ["counselling", "management"]) {
        const min = text(f, `${quota}_fee_min`);
        const max = text(f, `${quota}_fee_max`);
        if (Boolean(min) !== Boolean(max))
          throw new Error(
            `Enter both From and To fees for the ${quota} quota, or leave both blank.`,
          );
        if (
          min &&
          (!Number.isFinite(Number(min)) ||
            !Number.isFinite(Number(max)) ||
            Number(min) < 0 ||
            Number(max) < Number(min) ||
            Number(max) > 1000000000)
        )
          throw new Error(
            `Check the ${quota} quota fee range. To must be at least From, and fees cannot be negative.`,
          );
      }
    }
    if (operation === "slot") {
      for (const key of ["starts_at", "ends_at"]) {
        if (!/(Z|[+-]\d{2}:\d{2})$/.test(text(f, key)))
          throw new Error("The selected time must include a time zone.");
        const date = new Date(text(f, key));
        if (!Number.isFinite(date.getTime()))
          throw new Error("Choose a valid date and time.");
        payload[key] = date.toISOString();
      }
      if (String(payload.starts_at) >= String(payload.ends_at))
        throw new Error("End time must be after start time.");
      if (
        text(f, "kind") === "counselling" &&
        new Date(String(payload.ends_at)).getTime() -
          new Date(String(payload.starts_at)).getTime() !==
          60 * 60 * 1000
      )
        throw new Error("Online counselling availability must be exactly 60 minutes.");
    }
    if (operation === "staff") {
      email.parse(payload.email);
      payload.permissions = f.getAll("permissions");
    }
    if (operation === "tour" && !safeExternal(text(f, "tour_url"), tourHosts))
      throw new Error("Use a Google Maps, YouTube, or Matterport HTTPS link.");
    if (operation === "category") payload.enabled = text(f, "enabled") === "on";
    const { error } = await supabase.rpc("manage_record", {
      operation,
      payload,
    });
    check(error);
    revalidatePath("/", "layout");
    return {
      success:
        operation === "save"
          ? "Your saved universities have been updated."
          : operation === "delete_account"
            ? "Your deletion request has been recorded for administrator review."
            : "Changes saved.",
    };
  } catch (e) {
    return failure(e);
  }
}
export async function saveUniversityDailyCounsellingHoursAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner", "institution_staff", "super_admin",
  ]);
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const selectedWeekdays = [...new Set(f.getAll("weekdays").map((value) =>
      z.coerce.number().int().min(0).max(6).parse(value),
    ))];
    const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
    const startsAt = selectedWeekdays.length ? time.parse(text(f, "starts_at")) : "";
    const endsAt = selectedWeekdays.length ? time.parse(text(f, "ends_at")) : "";
    if (selectedWeekdays.length && hourlySessionCount(startsAt, endsAt) < 1) throw new Error("Choose opening hours with room for at least one 60-minute appointment.");

    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", {
      i: institutionId,
      permission: BOOKING_MANAGEMENT_PERMISSION,
    });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to change this university's counselling hours.");

    const admin = serviceDb();
    const [{ data: university, error: universityError }, { data: counsellors, error: counsellorError }] = await Promise.all([
      admin.from("institutions").select("counselling_timezone").eq("id", institutionId).maybeSingle(),
      admin.from("counsellors").select("id").eq("institution_id", institutionId).eq("status", "active"),
    ]);
    check(universityError);
    check(counsellorError);
    if (!university) throw new Error("University not found.");

    const timezone = university.counselling_timezone || "Asia/Kolkata";
    const templateHours = selectedWeekdays.map((weekday) => ({
      institution_id: institutionId,
      weekday,
      starts_at: startsAt,
      ends_at: endsAt,
      timezone,
    }));
    const disabledWeekdays = Array.from({ length: 7 }, (_, weekday) => weekday)
      .filter((weekday) => !selectedWeekdays.includes(weekday));

    if (!counsellors?.length) {
      if (templateHours.length) {
        const { error } = await admin.from("institution_counselling_weekly_hours").upsert(templateHours, {
          onConflict: "institution_id,weekday",
        });
        check(error);
      }
      if (disabledWeekdays.length) {
        const { error } = await admin.from("institution_counselling_weekly_hours")
          .delete()
          .eq("institution_id", institutionId)
          .in("weekday", disabledWeekdays);
        check(error);
      }
      const { error: legacySlotsError } = await admin.from("counselling_slots")
        .update({ status: "closed" })
        .eq("institution_id", institutionId)
        .eq("status", "open")
        .gt("ends_at", new Date().toISOString());
      check(legacySlotsError);
      revalidatePath("/institution/dashboard", "layout");
      revalidatePath("/universities", "layout");
      return { success: "Weekly university availability saved. Students can book with the university; assign a counsellor only when needed." };
    }

    const counsellorIds = counsellors.map((counsellor) => counsellor.id);
    const { data: existingHours, error: existingHoursError } = await admin.from("counsellor_working_hours")
      .select("counsellor_id,weekday,break_starts_at,break_ends_at")
      .in("counsellor_id", counsellorIds);
    check(existingHoursError);
    const previousBreaks = new Map((existingHours || []).map((entry) => [`${entry.counsellor_id}:${entry.weekday}`, entry]));
    for (const weekday of selectedWeekdays) {
      for (const counsellorId of counsellorIds) {
        const previous = previousBreaks.get(`${counsellorId}:${weekday}`);
        if (previous?.break_starts_at && previous.break_ends_at &&
          (String(previous.break_starts_at).slice(0, 5) < startsAt || String(previous.break_ends_at).slice(0, 5) > endsAt)) {
          throw new Error("The new opening hours must include each saved break interval.");
        }
      }
    }

    if (templateHours.length) {
      const { error } = await admin.from("institution_counselling_weekly_hours").upsert(templateHours, {
        onConflict: "institution_id,weekday",
      });
      check(error);
    }
    if (disabledWeekdays.length) {
      const { error } = await admin.from("institution_counselling_weekly_hours")
        .delete()
        .eq("institution_id", institutionId)
        .in("weekday", disabledWeekdays);
      check(error);
    }

    const hours = counsellors.flatMap((counsellor) =>
      selectedWeekdays.map((weekday) => ({
        counsellor_id: counsellor.id,
        weekday,
        starts_at: startsAt,
        ends_at: endsAt,
        break_starts_at: previousBreaks.get(`${counsellor.id}:${weekday}`)?.break_starts_at || null,
        break_ends_at: previousBreaks.get(`${counsellor.id}:${weekday}`)?.break_ends_at || null,
        timezone,
      })),
    );
    if (hours.length) {
      const { error } = await admin.from("counsellor_working_hours").upsert(hours, {
        onConflict: "counsellor_id,weekday",
      });
      check(error);
    }
    if (disabledWeekdays.length) {
      const { error } = await admin.from("counsellor_working_hours")
        .delete()
        .in("counsellor_id", counsellorIds)
        .in("weekday", disabledWeekdays);
      check(error);
    }
    const { error: legacySlotsError } = await admin.from("counselling_slots")
      .update({ status: "closed" })
      .eq("institution_id", institutionId)
      .eq("status", "open")
      .gt("ends_at", new Date().toISOString());
    check(legacySlotsError);
    revalidatePath("/institution/dashboard", "layout");
    revalidatePath("/counsellor/dashboard", "layout");
    revalidatePath("/universities", "layout");
    return { success: `Counselling hours saved for ${selectedWeekdays.length} available day${selectedWeekdays.length === 1 ? "" : "s"} and ${counsellors.length} active counsellor${counsellors.length === 1 ? "" : "s"}.` };
  } catch (e) {
    return failure(e);
  }
}

export async function removeUniversityCounsellingBlockAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner", "institution_staff", "super_admin",
  ]);
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const exceptionIds = z.array(uuid).min(1).max(300).parse(f.getAll("exception_ids"));
    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", {
      i: institutionId,
      permission: BOOKING_MANAGEMENT_PERMISSION,
    });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to change this university's counselling hours.");

    const admin = serviceDb();
    const { error } = await admin.from("institution_counselling_blocks").delete()
      .in("id", exceptionIds).eq("institution_id", institutionId);
    check(error);
    revalidatePath("/institution/dashboard", "layout");
    revalidatePath("/universities", "layout");
    return { success: "The time is available for booking again." };
  } catch (e) {
    return failure(e);
  }
}

export async function blockUniversityCounsellingTimeAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner", "institution_staff", "super_admin",
  ]);
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", {
      i: institutionId,
      permission: BOOKING_MANAGEMENT_PERMISSION,
    });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to change this university's counselling hours.");

    const admin = serviceDb();
    const [{ data: university, error: universityError }, { data: counsellors, error: counsellorError }] = await Promise.all([
      admin.from("institutions").select("counselling_timezone").eq("id", institutionId).maybeSingle(),
      admin.from("counsellors").select("id").eq("institution_id", institutionId).eq("status", "active"),
    ]);
    check(universityError);
    check(counsellorError);
    if (!university) throw new Error("University not found.");


    const timezone = university.counselling_timezone || "Asia/Kolkata";
    const startsAt = localTimestampToUtc(text(f, "starts_at"), timezone);
    const endsAt = localTimestampToUtc(text(f, "ends_at"), timezone);
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      throw new Error("End time must be later than start time.");
    }
    if (new Date(startsAt).getTime() <= Date.now()) {
      throw new Error("Choose a future time to remove from availability.");
    }
    const reason = z.string().max(200).parse(text(f, "reason") || "University unavailable");
    const { error } = await admin.from("institution_counselling_blocks").insert({ institution_id: institutionId, starts_at: startsAt, ends_at: endsAt, reason });
    check(error);
    revalidatePath("/institution/dashboard", "layout");
    revalidatePath("/universities", "layout");
    return { success: "That time is removed from university availability. Existing bookings remain unchanged." };
  } catch (e) {
    return failure(e);
  }
}

export async function inviteCounsellorAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
    const { supabase } = await requireUser([
    "institution_owner", "institution_staff", "super_admin",
  ]);
  let invitedUserId: string | null = null;
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const fullName = z.string().min(2).max(120).parse(text(f, "full_name"));
    const address = email.parse(text(f, "email"));
    const phone = z.string().max(40).parse(text(f, "phone"));
    const designation = z.string().max(120).parse(text(f, "designation"));
    const department = z.string().max(120).parse(text(f, "department"));
    const specialization = z.string().max(300).parse(text(f, "specialization"));
    const photoUrl = z.union([z.literal(""), z.string().url().max(1000)]).parse(text(f, "photo_url"));
    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", {
      i: institutionId,
      permission: "staff",
    });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to invite counsellors for this university.");

    const admin = serviceDb();
    const { data: templateCounsellor, error: templateError } = await admin.from("counsellors")
      .select("id").eq("institution_id", institutionId).eq("status", "active").limit(1).maybeSingle();
    check(templateError);
    let templateHours: {
      weekday: number;
      starts_at: string;
      ends_at: string;
      break_starts_at: string | null;
      break_ends_at: string | null;
      timezone: string;
    }[] = [];
    if (templateCounsellor) {
      const { data, error } = await admin.from("counsellor_working_hours")
        .select("weekday,starts_at,ends_at,break_starts_at,break_ends_at,timezone")
        .eq("counsellor_id", templateCounsellor.id).order("weekday");
      check(error);
      templateHours = data || [];
    } else {
      const { data, error } = await admin.from("institution_counselling_weekly_hours")
        .select("weekday,starts_at,ends_at,timezone")
        .eq("institution_id", institutionId).order("weekday");
      check(error);
      templateHours = (data || []).map((hour) => ({
        ...hour,
        break_starts_at: null,
        break_ends_at: null,
      }));
    }
    const { data, error } = await admin.auth.admin.inviteUserByEmail(address, {
      redirectTo: `${config.url}/auth/callback?next=%2Fcounsellor%2Fdashboard`,
      data: { full_name: fullName, account_type: "counsellor" },
    });
    if (error || !data.user) {
      throw new Error(error?.message || "The counsellor invitation could not be sent.");
    }
    invitedUserId = data.user.id;
    const { error: profileError } = await admin.from("profiles").update({ role: "institution_staff", full_name: fullName }).eq("id", invitedUserId);
    check(profileError);
    const { error: staffError } = await admin.from("institution_staff").insert({
      institution_id: institutionId,
      user_id: invitedUserId,
      designation,
      permissions: ["bookings"],
      status: "active",
    });
    check(staffError);
    const { data: newCounsellor, error: counsellorError } = await admin.from("counsellors").insert({
      institution_id: institutionId,
      user_id: invitedUserId,
      full_name: fullName,
      email: address,
      phone,
      designation,
      department,
      specialization,
      photo_url: photoUrl || null,
    }).select("id").single();
    check(counsellorError);
    if (!newCounsellor) throw new Error("The counsellor profile could not be created.");
    if (templateHours?.length) {
      const { error: copiedHoursError } = await admin.from("counsellor_working_hours").upsert(
        templateHours.map((hour) => ({ ...hour, counsellor_id: newCounsellor.id })),
        { onConflict: "counsellor_id,weekday" },
      );
      check(copiedHoursError);
    }
    revalidatePath("/institution/dashboard");
    return { success: "Counsellor invited. They can securely set their password from the invitation email." };
  } catch (e) {
    if (invitedUserId) {
      try { await serviceDb().auth.admin.deleteUser(invitedUserId); } catch { /* The original error is more useful. */ }
    }
    return failure(e);
  }
}

export async function saveCounsellorHoursAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase, user } = await requireUser(["institution_staff"]);
  try {
    const counsellorId = uuid.parse(text(f, "counsellor_id"));
    const weekday = z.coerce.number().int().min(0).max(6).parse(text(f, "weekday"));
    const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
    const startsAt = time.parse(text(f, "starts_at"));
    const endsAt = time.parse(text(f, "ends_at"));
    const breakStartRaw = text(f, "break_starts_at");
    const breakEndRaw = text(f, "break_ends_at");
    const breakStartsAt = breakStartRaw ? time.parse(breakStartRaw) : null;
    const breakEndsAt = breakEndRaw ? time.parse(breakEndRaw) : null;
    const timezone = z.string().min(1).max(80).parse(text(f, "timezone") || "Asia/Kolkata");
    const { data: counsellor, error: counsellorError } = await supabase
      .from("counsellors").select("id").eq("id", counsellorId).eq("user_id", user.id).single();
    check(counsellorError);
    if (!counsellor) throw new Error("Counsellor profile not found.");
    const admin = serviceDb();
    const { error } = await admin.from("counsellor_working_hours").upsert({
      counsellor_id: counsellorId, weekday, starts_at: startsAt, ends_at: endsAt,
      break_starts_at: breakStartsAt, break_ends_at: breakEndsAt, timezone,
    }, { onConflict: "counsellor_id,weekday" });
    check(error);
    revalidatePath("/counsellor/dashboard");
    return { success: "Availability saved." };
  } catch (e) {
    return failure(e);
  }
}

export async function updateCounsellorAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["institution_owner", "institution_staff", "super_admin"]);
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const counsellorId = uuid.parse(text(f, "counsellor_id"));
    const status = z.enum(["active", "inactive"]).parse(text(f, "status"));
    const fullName = z.string().min(2).max(120).parse(text(f, "full_name"));
    const phone = z.string().max(40).parse(text(f, "phone"));
    const designation = z.string().max(120).parse(text(f, "designation"));
    const department = z.string().max(120).parse(text(f, "department"));
    const specialization = z.string().max(300).parse(text(f, "specialization"));
    const photoUrl = z.union([z.literal(""), z.string().url().max(1000)]).parse(text(f, "photo_url"));
    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", { i: institutionId, permission: "staff" });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to manage counsellors for this university.");
    const admin = serviceDb();
    const { data: counsellor, error } = await admin.from("counsellors").update({
      full_name: fullName, phone, designation, department, specialization,
      photo_url: photoUrl || null, status, updated_at: new Date().toISOString(),
    }).eq("id", counsellorId).eq("institution_id", institutionId).select("user_id").single();
    check(error);
    if (!counsellor) throw new Error("Counsellor not found in this university.");
    if (counsellor?.user_id) {
      const { error: staffError } = await admin.from("institution_staff").update({ status }).eq("institution_id", institutionId).eq("user_id", counsellor.user_id);
      check(staffError);
    }
    revalidatePath("/institution/dashboard");
    return { success: status === "active" ? "Counsellor profile updated and activated." : "Counsellor deactivated. Existing appointments remain assigned; no new sessions will be booked." };
  } catch (e) {
    return failure(e);
  }
}

export async function saveUniversityCounsellingPolicyAction(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireUser(["institution_owner", "institution_staff", "super_admin"]);
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const timezone = z.string().min(1).max(80).parse(text(f, "timezone"));
    try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date()); }
    catch { throw new Error("Enter a valid IANA timezone, such as Asia/Kolkata."); }
    const minNotice = z.coerce.number().int().min(0).max(10080).parse(text(f, "min_notice_minutes"));
    const maxAdvance = z.coerce.number().int().min(1).max(730).parse(text(f, "max_advance_days"));
    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", { i: institutionId, permission: "staff" });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to update this university’s counselling rules.");
    const { error } = await serviceDb().from("institutions").update({ counselling_timezone: timezone, counselling_min_notice_minutes: minNotice, counselling_max_advance_days: maxAdvance }).eq("id", institutionId);
    check(error);
    revalidatePath("/institution/dashboard");
    return { success: "Counselling booking rules saved." };
  } catch (e) { return failure(e); }
}

export async function saveCounsellingHolidayAction(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireUser(["institution_owner", "institution_staff", "super_admin"]);
  try {
    const institutionId = uuid.parse(text(f, "institution_id"));
    const holidayDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(text(f, "holiday_date"));
    const reason = z.string().max(200).parse(text(f, "reason"));
    const { data: canManage, error: permissionError } = await supabase.rpc("can_manage", { i: institutionId, permission: "staff" });
    check(permissionError);
    if (!canManage) throw new Error("You do not have permission to manage this university’s holidays.");
    const { error } = await serviceDb().from("counselling_holidays").upsert({ institution_id: institutionId, holiday_date: holidayDate, reason }, { onConflict: "institution_id,holiday_date" });
    check(error);
    revalidatePath("/institution/dashboard");
    return { success: "Counselling holiday saved." };
  } catch (e) { return failure(e); }
}

export async function reassignVideoCounsellingAction(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase } = await requireUser(["institution_owner", "institution_staff", "super_admin"]);
  try {
    const appointment = uuid.parse(text(f, "appointment_id"));
    const selection = text(f, "counsellor_id").split("::")[0];
    const newCounsellor = selection === "university" ? null : uuid.parse(selection);
    const { error } = await supabase.rpc("reassign_video_counselling", { appointment, new_counsellor: newCounsellor });
    check(error);
    revalidatePath("/institution/dashboard");
    revalidatePath("/counsellor/dashboard");
    return { success: "Appointment host updated. The student and host have been notified." };
  } catch (e) { return failure(e); }
}

export async function saveCounsellorExceptionAction(_: ActionState, f: FormData): Promise<ActionState> {
  const { supabase, user, profile } = await requireUser(["institution_owner", "institution_staff", "super_admin"]);
  try {
    const counsellorId = uuid.parse(text(f, "counsellor_id"));
    const { data: counsellor, error: counsellorError } = await supabase.from("counsellors").select("id,institution_id,user_id").eq("id", counsellorId).single();
    check(counsellorError);
    if (!counsellor) throw new Error("Counsellor not found.");
    if (profile.role !== "super_admin" && counsellor.user_id !== user.id) {
      const { data: canManage, error } = await supabase.rpc("can_manage", { i: counsellor.institution_id, permission: "staff" });
      check(error);
      if (!canManage) throw new Error("You cannot change this counsellor’s availability.");
    }
    const { data: institutionData } = await supabase.from("institutions").select("counselling_timezone").eq("id", counsellor.institution_id).maybeSingle();
    const timezone = z.string().min(1).max(80).parse(text(f, "timezone") || institutionData?.counselling_timezone || "Asia/Kolkata");
    const startsAt = localTimestampToUtc(text(f, "starts_at"), timezone);
    const endsAt = localTimestampToUtc(text(f, "ends_at"), timezone);
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) throw new Error("The unavailable period must end after it starts.");
    const reason = z.string().max(200).parse(text(f, "reason"));
    const { error } = await serviceDb().from("counselling_exceptions").insert({ counsellor_id: counsellorId, starts_at: startsAt, ends_at: endsAt, reason });
    check(error);
    revalidatePath("/counsellor/dashboard");
    revalidatePath("/institution/dashboard");
    return { success: "Unavailable time saved. Existing confirmed sessions are unchanged." };
  } catch (e) { return failure(e); }
}
export async function weeklyCampusVisitAvailabilityAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner",
    "institution_staff",
    "super_admin",
  ]);
  try {
    const institution = uuid.parse(text(f, "institution_id"));
    const weekdays = z.array(z.coerce.number().int().min(1).max(7)).min(1).max(7).parse(f.getAll("weekdays"));
    const opensAt = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).parse(text(f, "opens_at"));
    const closesAt = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).parse(text(f, "closes_at"));
    const capacity = z.coerce.number().int().min(1).max(200).parse(text(f, "capacity"));
    const weeks = z.coerce.number().int().min(1).max(8).parse(text(f, "weeks"));
    const { data, error } = await supabase.rpc("add_weekly_campus_visit_slots", {
      institution,
      weekdays: [...new Set(weekdays)],
      opens_at_local: opensAt,
      closes_at_local: closesAt,
      capacity,
      weeks,
    });
    check(error);
    revalidatePath("/institution/dashboard", "layout");
    return { success: `${data || 0} campus-visit windows added for the next ${weeks} week${weeks === 1 ? "" : "s"}.` };
  } catch (e) {
    return failure(e);
  }
}

export async function removeAvailabilitySlotAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner",
    "institution_staff",
    "super_admin",
  ]);
  try {
    const institution = uuid.parse(text(f, "institution_id"));
    const slot = uuid.parse(text(f, "id"));
    const kind = z.enum(["counselling", "visit"]).parse(text(f, "kind"));
    const { error } = await supabase.rpc("remove_availability_slot", {
      institution,
      slot,
      kind,
    });
    check(error);
    revalidatePath("/institution/dashboard", "layout");
    return { success: "Availability time removed." };
  } catch (e) {
    return failure(e);
  }
}

export async function requestCampusVisitAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["student"]);
  try {
    const institution = uuid.parse(text(f, "institution_id"));
    const requestedStartsAt = timestampWithTimezone(f, "requested_starts_at", "Choose a valid campus visit time.");
    const visitors = z.coerce.number().int().min(1).max(10).parse(text(f, "visitors"));
    const notes = z.string().max(2000).parse(text(f, "notes"));
    const { error } = await supabase.rpc("request_campus_visit", {
      institution,
      requested_starts_at: requestedStartsAt,
      visitors,
      notes,
    });
    check(error);
    revalidatePath("/student/dashboard", "layout");
    revalidatePath("/institution/dashboard", "layout");
  } catch (e) {
    return failure(e);
  }
  redirect("/student/dashboard/visits");
}

export async function requestCounsellingAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["student"]);
  try {
    const institution = uuid.parse(text(f, "institution_id"));
    const requestedStartsAt = text(f, "book_now") === "true" && !text(f, "reschedule_id")
      ? null
      : timestampWithTimezone(f, "requested_starts_at", "Choose a valid counselling time.");
    const notes = z.string().max(2000).parse(text(f, "notes"));
    const rescheduleId = text(f, "reschedule_id");
    const { error } = rescheduleId
      ? await supabase.rpc("manage_video_counselling", {
          appointment: uuid.parse(rescheduleId),
          operation: "reschedule",
          requested_start: requestedStartsAt,
        })
      : await supabase.rpc("book_video_counselling", {
          institution,
          requested_start: requestedStartsAt,
          notes,
        });
    check(error);
    revalidatePath("/student/dashboard", "layout");
    revalidatePath("/institution/dashboard", "layout");
  } catch (e) {
    return failure(e);
  }
  redirect("/student/dashboard/counselling");
}

export async function manageVideoCounsellingAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["student", "institution_staff", "institution_owner", "super_admin"]);
  try {
    const appointment = uuid.parse(text(f, "appointment_id"));
    const operation = z.enum(["cancel", "reschedule"]).parse(text(f, "operation"));
    const requestedStart = operation === "reschedule"
      ? timestampWithTimezone(f, "requested_start", "Choose a valid new appointment time.")
      : null;
    const { error } = await supabase.rpc("manage_video_counselling", {
      appointment,
      operation,
      requested_start: requestedStart,
    });
    check(error);
    revalidatePath("/student/dashboard", "layout");
    revalidatePath("/institution/dashboard", "layout");
    return { success: operation === "cancel" ? "Appointment cancelled." : "Appointment rescheduled with the university." };
  } catch (e) {
    return failure(e);
  }
}

export async function submitCounsellingFeedbackAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["student"]);
  try {
    const appointment = uuid.parse(text(f, "appointment_id"));
    const rating = z.coerce.number().int().min(1).max(5).parse(text(f, "rating"));
    const comments = z.string().max(2000).parse(text(f, "comments"));
    const { error } = await supabase.rpc("submit_counselling_feedback", { appointment, rating, comments });
    check(error);
    revalidatePath("/student/dashboard/counselling");
    return { success: "Thank you for your feedback." };
  } catch (e) {
    return failure(e);
  }
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("mark_my_notifications_read", { notification: null });
  check(error);
  revalidatePath("/student/dashboard/notifications");
  revalidatePath("/institution/dashboard/notifications");
}

export async function confirmCounsellingAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner",
    "institution_staff",
    "super_admin",
  ]);
  try {
    const booking = uuid.parse(text(f, "booking_id"));
    const newSlotValue = text(f, "new_slot");
    const newSlot = newSlotValue ? uuid.parse(newSlotValue) : null;
    const { error } = await supabase.rpc("change_booking", {
      kind: "counselling",
      booking,
      decision: "confirmed",
      response: "",
      new_slot: newSlot,
    });
    check(error);
    revalidatePath("/institution/dashboard", "layout");
    revalidatePath("/student/dashboard", "layout");
    return { success: newSlot
      ? "Counselling session confirmed at the new time. The student has been emailed and notified."
      : "Counselling session confirmed at the requested time. The student has been emailed and notified." };
  } catch (e) {
    return failure(e);
  }
}

export async function decideCampusVisitAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner",
    "institution_staff",
    "super_admin",
  ]);
  try {
    const booking = uuid.parse(text(f, "booking_id"));
    const decision = z.enum(["confirmed", "rejected"]).parse(text(f, "decision"));
    const { error } = await supabase.rpc("decide_campus_visit", { booking, decision });
    check(error);
    revalidatePath("/institution/dashboard", "layout");
    revalidatePath("/student/dashboard", "layout");
    return { success: decision === "confirmed" ? "Visit confirmed. The student has been emailed." : "Visit request declined. The student has been emailed." };
  } catch (e) {
    return failure(e);
  }
}

export async function studentConfirmCampusVisitAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["student"]);
  try {
    const booking = uuid.parse(text(f, "booking_id"));
    const { error } = await supabase.rpc("student_confirm_campus_visit", { booking });
    check(error);
    revalidatePath("/student/dashboard", "layout");
    revalidatePath("/institution/dashboard", "layout");
    return { success: "Your attendance is confirmed." };
  } catch (e) {
    return failure(e);
  }
}
export async function saveUniversitySetupProfileAction(
  state: ActionState,
  f: FormData,
): Promise<ActionState> {
  await requireUser(["institution_owner", "super_admin"]);
  for (const field of [
    "name",
    "description",
    "city",
    "state",
    "address",
    "phone",
  ]) {
    if (
      text(f, field).trim().length <
      (field === "description" ? 3 : field === "name" ? 2 : 1)
    )
      return {
        error:
          "Complete the university name, overview, city, state, address, and phone first.",
      };
  }
  f.set("operation", "institution");
  const saved = await manageAction(state, f);
  if (saved.error) return saved;
  const { supabase } = await requireUser(["institution_owner", "super_admin"]);
  let institution: string;
  try {
    institution = uuid.parse(text(f, "institution_id"));
    const { error } = await supabase.rpc("complete_university_setup_step", {
      institution,
      step: "profile",
    });
    check(error);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/institution/dashboard", "layout");
  redirect(`/institution/dashboard/courses?institution=${institution}`);
}

export async function saveCourseSelectionAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser([
    "institution_owner",
    "institution_staff",
    "super_admin",
  ]);
  let institution: string;
  let added = 0;
  try {
    institution = uuid.parse(text(f, "institution_id"));
    const choices = z
      .array(
        z.object({
          stream: z.string().trim().min(1).max(100),
          name: z.string().trim().min(2).max(180),
          degree_type: z.string().trim().min(1).max(100),
        }),
      )
      .min(1, "Select at least one course and degree.")
      .max(100)
      .parse(JSON.parse(text(f, "programmes") || "[]"));
    const programmes = choices.map((choice, index) => {
      const details: Record<string, string> = {};
      for (const key of [
        "duration",
        "eligibility",
        "description",
        "fee_period",
        "counselling_fee_min",
        "counselling_fee_max",
        "management_fee_min",
        "management_fee_max",
      ]) {
        details[key] = text(f, `programme_${index}_${key}`);
      }
      for (const quota of ["counselling", "management"]) {
        const min = details[`${quota}_fee_min`],
          max = details[`${quota}_fee_max`];
        if (
          Boolean(min) !== Boolean(max) ||
          (min &&
            (!Number.isFinite(Number(min)) ||
              !Number.isFinite(Number(max)) ||
              Number(min) < 0 ||
              Number(max) < Number(min) ||
              Number(max) > 1000000000))
        ) {
          throw new Error(
            `${choice.degree_type} ${choice.name}: enter a valid From/To range for ${quota} quota, or leave both blank.`,
          );
        }
      }
      return { ...choice, ...details };
    });
    const { data, error } = await supabase.rpc("save_course_selection", {
      institution,
      programmes,
    });
    check(error);
    added = Number(data || 0);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/", "layout");
  if (text(f, "continue_setup") === "true")
    redirect(`/institution/dashboard/gallery?institution=${institution}`);
  return {
    success: `${added} programme(s) saved. Existing programmes were kept unchanged. You can edit each programme below.`,
  };
}

export async function saveUniversitySetupCourseAction(
  state: ActionState,
  f: FormData,
): Promise<ActionState> {
  await requireUser(["institution_owner", "super_admin"]);
  f.set("operation", "course");
  const saved = await manageAction(state, f);
  if (saved.error) return saved;
  redirect(
    `/institution/dashboard/gallery?institution=${uuid.parse(text(f, "institution_id"))}`,
  );
}

export async function finishUniversitySetupAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser(["institution_owner", "super_admin"]);
  let institution: string;
  try {
    institution = uuid.parse(text(f, "institution_id"));
    const { error } = await supabase.rpc("complete_university_setup_step", {
      institution,
      step: "finish",
    });
    check(error);
  } catch (e) {
    return failure(e);
  }
  revalidatePath("/institution/dashboard", "layout");
  redirect(`/institution/dashboard?institution=${institution}&setup=complete`);
}

export async function enquiryAction(
  _: ActionState,
  f: FormData,
): Promise<ActionState> {
  const { supabase } = await requireUser();
  try {
    if (text(f, "website")) throw new Error("Unable to send this enquiry.");
    const payload = {
      subject: z.string().min(3).max(180).parse(text(f, "subject")),
      message: z.string().min(10).max(4000).parse(text(f, "message")),
      institution_id: text(f, "institution_id") || null,
    };
    const { error } = await supabase.rpc("submit_enquiry", { payload });
    check(error);
    return {
      success: "Your enquiry has been received. A team member will review it.",
    };
  } catch (e) {
    return failure(e);
  }
}
