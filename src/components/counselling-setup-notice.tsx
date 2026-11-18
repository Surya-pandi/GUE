import Link from "next/link";
export function CounsellingSetupNotice() {
  return <section className="container page-content"><div className="form-card wide" role="status">
    <h1>Video session setup is being completed</h1>
    <p>The site administrator needs to finish the session update before calls can start. Your existing appointments are safe.</p>
    <Link className="button secondary" href="/dashboard">Back to dashboard</Link>
  </div></section>;
}
