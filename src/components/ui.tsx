import Link from "next/link";
import { ArrowRight, Search, Compass, Building2, LogIn, CreditCard } from "lucide-react";
import { config } from "@/lib/config";
import { session } from "@/lib/auth";
import { logoutAction } from "@/app/actions";
import { PwaInstall } from "@/components/pwa-install";
import { NotificationPopups } from "@/components/notification-popups";
import { PasswordField } from "@/components/password-field";
import { GoBackButton } from "@/components/go-back-button";
import { NotificationBell } from "@/components/notification-bell";
export function Brand() {
  return (
    <Link href="/" className="brand" aria-label={`${config.name} home`}>
      {config.logo ? (
        <span className="brand-lockup">
          <span
            className={`brand-logo-frame ${config.logo === "/images/global-university-expo.png" ? "supplied-logo" : ""}`}
          >
            <img className="brand-logo" src={config.logo} alt={config.name} />
          </span>
        </span>
      ) : (
        <span className="brand-name">
          {config.name}
          <small>FIND YOUR WAY FORWARD</small>
        </span>
      )}
    </Link>
  );
}
export async function Header() {
  const s = await session();
  let unpaidInstitution: { id: string; name: string } | null = null;
  if (s?.profile.role === "institution_owner") {
    const { data } = await s.supabase
      .from("institutions")
      .select("id,name,subscription_expires_at,subscription_paid_at")
      .eq("owner_user_id", s.user.id)
      .order("created_at")
      .limit(30);
    const now = Date.now();
    const unpaid = (data || []).find(
      (institution) =>
        !institution.subscription_paid_at ||
        !institution.subscription_expires_at ||
        new Date(institution.subscription_expires_at).getTime() <= now,
    );
    if (unpaid) unpaidInstitution = { id: unpaid.id, name: unpaid.name };
  }
  return (
    <header className="site-header">
      <div className="container header-inner">
        <Brand />
        {!s && (
          <nav className="desktop-nav" aria-label="Main navigation">
            <span className="edition-nav-label">
              <span className="edition-tricolour" aria-hidden="true" />
              INDIAN EDITION
            </span>
            <Link href="/">Home</Link>
            <Link href="/how-it-works">How it works</Link>
            <Link href="/about">About</Link>
          </nav>
        )}
        <div className="header-actions">
          {s ? (
            <>
              {s.profile.role !== "super_admin" && <NotificationBell
                userId={s.user.id}
                href={s.profile.role === "student" ? "/student/dashboard/notifications" : "/institution/dashboard/notifications"}
                appointmentHref={s.profile.role === "student" ? "/student/dashboard/counselling" : s.user.user_metadata?.account_type === "counsellor" ? "/counsellor/dashboard" : "/institution/dashboard/counsellors"}
              />}
              <GoBackButton />
              <form action={logoutAction}>
                <button className="button small secondary" type="submit">
                  Log out
                </button>
              </form>
            </>
          ) : (
            <>
              <PwaInstall />
              <Link className="button header-login" href="/login">
                <LogIn size={16} aria-hidden="true" /> Log in
              </Link>
              <Link className="button header-register" href="/register">
                Register{" "}
                <span>
                  <ArrowRight size={15} aria-hidden="true" />
                </span>
              </Link>
            </>
          )}
        </div>
        {!s && (
          <details className="mobile-menu">
            <summary aria-label="Open navigation">Menu</summary>
            <nav aria-label="Mobile navigation">
              <span className="edition-nav-label">
                <span className="edition-tricolour" aria-hidden="true" />
                INDIAN EDITION
              </span>
              <Link href="/">Home</Link>
              <Link href="/how-it-works">How it works</Link>
              <Link href="/about">About</Link>
              <div className="mobile-auth-actions">
                <Link className="button header-login" href="/login">
                  <LogIn size={16} aria-hidden="true" /> Log in
                </Link>
                <Link className="button header-register" href="/register">
                  Register{" "}
                  <span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </span>
                </Link>
              </div>
            </nav>
          </details>
        )}
      </div>
      {s && s.profile.role !== "super_admin" && (
        <NotificationPopups
          userId={s.user.id}
          notificationsHref={s.profile.role === "student" ? "/student/dashboard/notifications" : "/institution/dashboard/notifications"}
        />
      )}
      {unpaidInstitution && (
        <aside className="subscription-reminder" aria-label="University plan reminder">
          <span className="subscription-reminder-icon"><CreditCard size={19} /></span>
          <div className="subscription-reminder-copy">
            <strong>{unpaidInstitution.name} needs a paid plan</strong>
            <p>
              Pay for the 100-day plan to keep this university profile visible
              to students and use the university workspace.
            </p>
            <Link href={`/institution/dashboard/billing?institution=${unpaidInstitution.id}#plan-purchase`}>
              View plan and pay <ArrowRight size={16} />
            </Link>
          </div>
        </aside>
      )}
    </header>
  );
}
export function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-top">
        <div>
          <Brand />
          <p>A clearer path from possibility to your next chapter.</p>
        </div>
        <div>
          <strong>Discover</strong>
          <Link href="/universities">Explore universities</Link>
          <Link href="/courses">Explore courses</Link>
          <Link href="/compare">Compare universities</Link>
        </div>
        <div>
          <strong>Get to know us</strong>
          <Link href="/about">About the platform</Link>
          <Link href="/for-institutions">For institutions</Link>
          <Link href="/contact">Contact us</Link>
        </div>
        <div>
          <strong>Plan your journey</strong>
          <Link href="/how-it-works">How it works</Link>
          <Link href="/courses">Find your study path</Link>
          <a href="mailto:info@guxpo.com">info@guxpo.com</a>
          <a href="mailto:director@guxpo.com">director@guxpo.com</a>
          <a href="tel:+919942477773">+91 99424 77773</a>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>
          © {new Date().getFullYear()} {config.name}
        </span>
        <span>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms of service</Link>
          <span>Made for your next chapter.</span>
        </span>
      </div>
    </footer>
  );
}
export function PageTitle({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {children && <div className="page-description">{children}</div>}
    </div>
  );
}
export function Empty({
  title = "Your next chapter is taking shape",
  children,
  icon = "university",
}: {
  title?: string;
  children: React.ReactNode;
  icon?: "university" | "search" | "compass";
}) {
  const Icon =
    icon === "search" ? Search : icon === "compass" ? Compass : Building2;
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={30} strokeWidth={1.4} />
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Field({
  label,
  name,
  type = "text",
  required = false,
  defaultValue,
  placeholder,
  min,
  max,
  autoComplete,
}: {
  label: string;
  name: string;
  type?: string;
  required?: boolean;
  defaultValue?: string | number;
  placeholder?: string;
  min?: string | number;
  max?: string | number;
  autoComplete?: string;
}) {
  if (type === "password") {
    return (
      <PasswordField
        label={label}
        name={name}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete={autoComplete}
      />
    );
  }
  return (
    <label className="field">
      <span>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
        min={min}
        max={max}
        maxLength={500}
        autoComplete={autoComplete ?? (type === "email" ? "email" : undefined)}
      />
    </label>
  );
}
export function Textarea({
  label,
  name,
  defaultValue,
  required = false,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea
        name={name}
        defaultValue={defaultValue}
        required={required}
        rows={4}
        maxLength={12000}
      />
    </label>
  );
}
export function Select({
  label,
  name,
  options,
  defaultValue,
  all,
}: {
  label: string;
  name: string;
  options: string[];
  defaultValue?: string;
  all?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select name={name} defaultValue={defaultValue}>
        {all && <option value="">{all}</option>}
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}
