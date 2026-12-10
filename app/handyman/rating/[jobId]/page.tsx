import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import CustomerJobRating from "@/components/customer-job-rating";
import { createClient } from "@/lib/supabase/server";

export default async function RateCustomerPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(jobId)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await supabase.rpc("get_handyman_customer_rating_details", { p_job_id: jobId }).maybeSingle();
  if (!data && !error) notFound();
  const details = data as { job_title: string; customer_name: string | null; stars: number | null } | null;
  return <main className="request-page">
    <div className="container request-shell">
      <Link href="/handyman" className="btn btn-outline-dark">Back to handyman dashboard</Link>
      <div className="request-heading"><h1>Rate your customer</h1>{details && <p>{details.job_title}</p>}</div>
      {details ? <CustomerJobRating jobId={jobId} existingRating={details.stars}
        handymanName={details.customer_name ?? "your customer"} backHref="/handyman" />
        : <p role="alert" className="form-error">We couldn’t load the rating. Try again from your dashboard.</p>}
    </div>
  </main>;
}
