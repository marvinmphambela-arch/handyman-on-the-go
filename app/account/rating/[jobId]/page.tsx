import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import CustomerJobRating from "@/components/customer-job-rating";
import { createClient } from "@/lib/supabase/server";

export default async function JobRatingPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(jobId)) notFound();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data, error } = await supabase.rpc("get_customer_job_rating_details", { p_job_id: jobId }).maybeSingle();
  if (!error && !data) notFound();
  const details = data as { job_title: string; handyman_name: string | null; stars: number | null } | null;

  return <main className="request-page">
    <header className="request-nav">
      <div className="container request-nav-inner">
        <Link href="/account" className="back-link">Customer dashboard</Link>
      </div>
    </header>
    <div className="container request-shell">
      <div className="request-heading">
        <h1>Rate your job</h1>
        {details && <p>{details.job_title}</p>}
      </div>
      {details ? <CustomerJobRating jobId={jobId} existingRating={details.stars}
        handymanName={details.handyman_name || "your handyman"} />
        : <p className="form-error" role="alert">We couldn’t load the rating. You can try again from your dashboard.</p>}
      <div className="button-row form-actions">
        <Link href={`/account/receipt/${jobId}`} className="btn btn-outline-dark">View service receipt</Link>
      </div>
    </div>
  </main>;
}
