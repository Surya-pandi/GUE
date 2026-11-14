import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  UserRound,
  Compass,
  Check,
  Building2,
  ShieldCheck,
} from "lucide-react";

export const metadata = {
  title: "How it works",
  description:
    "Step-by-step guides for students and university teams: registration, profiles, verification, and course discovery.",
};
const steps = [
  {
    icon: UserRound,
    title: "Make it personal",
    detail:
      "Register as a student and verify your email if prompted. Add your name, passing year, mobile and parent’s number to build your profile. Marks and cutoff are optional.",
    note: "Your profile comes before your dashboard.",
  },
  {
    icon: Compass,
    title: "Discover your options",
    detail:
      "Sign in to explore published university profiles and courses. Filter by your interests and location, save favourites, and compare up to four universities.",
    note: "Build a shortlist around what matters to you.",
  },
];
const universitySteps = [
  {
    icon: Building2,
    title: "Register your university",
    detail:
      "Choose University on the registration page and create your representative account. Verify your email if prompted, then submit your university’s official details and contact information.",
    note: "Use an account belonging to your university representative.",
  },
  {
    icon: ShieldCheck,
    title: "Complete your profile",
    detail:
      "Complete your university profile, select your courses, and upload campus photographs. Your university appears automatically when setup is complete.",
    note: "Complete your profile, courses, and required gallery photos to publish.",
  },
];

export default function HowItWorks() {
  return (
    <div className="container guide-page">
      <section className="guide-hero">
        <p className="eyebrow">HOW IT WORKS</p>
        <h1>
          A big decision.
          <br />
          <em>A clear way forward.</em>
        </h1>
        <p>
          Two journeys. One place to connect.
          <br />
          Find the steps for students and university teams below.
        </p>
        <nav className="guide-audience-links" aria-label="Choose your guide">
          <a className="text-link" href="#student-journey">
            For students <ArrowRight size={18} />
          </a>
          <a className="text-link" href="#university-journey">
            For university teams <ArrowRight size={18} />
          </a>
        </nav>
        <div className="guide-chapters">
          <span>01 / YOUR PROFILE</span>
          <span>02 / YOUR OPTIONS</span>
          <span>03 / YOUR CONVERSATIONS</span>
          <span>04 / YOUR VISIT</span>
        </div>
      </section>
      <div className="guide-audiences">
        {[
          {
            id: "student-journey",
            title: "For students",
            description:
              "From discovering your options to planning your visit.",
            items: steps,
          },
          {
            id: "university-journey",
            title: "For university teams",
            description:
              "From publishing your profile to welcoming future students.",
            items: universitySteps,
          },
        ].map((audience) => (
          <section
            id={audience.id}
            className="guide-audience"
            aria-labelledby={`${audience.id}-title`}
            key={audience.id}
          >
            <header className="guide-audience-heading">
              <h2 id={`${audience.id}-title`}>{audience.title}</h2>
              <p>{audience.description}</p>
            </header>
            <ol className="guide-audience-steps">
              {audience.items.map(
                ({ icon: Icon, title, detail, note }, index) => (
                  <li className="guide-step" key={title}>
                    <span className="guide-number">0{index + 1}</span>
                    <div className="guide-step-body">
                      <Icon size={26} aria-hidden="true" />
                      <h3>{title}</h3>
                      <p>{detail}</p>
                      <span className="guide-note">
                        <Check size={16} aria-hidden="true" />
                        {note}
                      </span>
                    </div>
                  </li>
                ),
              )}
            </ol>
          </section>
        ))}
      </div>
      <section className="guide-expectations">
        <div>
          <p className="eyebrow">GOOD TO KNOW</p>
          <h2>
            Clear expectations.
            <br />
            Better decisions.
          </h2>
        </div>
        <div>
          <h3>Keep an eye on your dashboard</h3>
          <p>
            Keep your profile and saved university shortlist up to date.
          </p>
          <h3>Ask before you apply</h3>
          <p>
            Confirm fees, eligibility, and admission requirements directly with
            the university. Profile verification is a review of supporting
            information, not a ranking or admission guarantee.
          </p>
        </div>
      </section>
      <section className="about-next">
        <div>
          <p className="about-kicker">FOR STUDENTS</p>
          <h2>Your next chapter starts with you.</h2>
          <p>
            Create your student profile, discover universities, and connect with
            admissions teams to plan your future.
          </p>
        </div>
        <Link className="button" href="/register/student">
          Join as a student <ArrowUpRight size={18} />
        </Link>
      </section>
      <section className="about-next">
        <div>
          <p className="about-kicker">FOR UNIVERSITY TEAMS</p>
          <h2>Be part of someone’s next chapter.</h2>
          <p>
            Register your university, complete your profile, and publish your
            profile automatically after completing setup.
          </p>
        </div>
        <Link className="button" href="/register/institution">
          Join as a university <ArrowUpRight size={18} />
        </Link>
      </section>
    </div>
  );
}
