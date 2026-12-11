import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import HandymanProfilePhoto from "@/components/handyman-profile-photo";
import { createClient } from "@/lib/supabase/server";

export default async function ReviewProfile({ params }: { params: Promise<{ role: string; id: string }> }) {
  const { role, id } = await params;
  if (!["handyman", "customer"].includes(role) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data, error } = await supabase.rpc("get_booking_review_profile", { p_role: role, p_context_id: id });
  if (!data && !error) notFound();
  const back = role === "handyman" ? "/account" : "/handyman";
  const profile = data as {
    name: string | null; verified: boolean; photo_path: string | null; average: number | null; count: number;
    reviews: { stars: number; comment: string | null; month: string; service: string | null }[];
  } | null;

  return <main className="request-page">
    <div className="container request-shell">
      <Link href={back} className="btn btn-outline-dark">Back to dashboard</Link>
      <section className="request-card">
        {profile ? <>
          <div className="customer-offer-provider">
            <HandymanProfilePhoto path={profile.photo_path} customer={role === "customer"} preview />
            <div><h1>{profile.name ?? (role === "handyman" ? "Handyman" : "Customer")}</h1>
              {profile.verified && <p className="customer-offer-verified">Identity verified</p>}</div>
          </div>
          <p>{profile.average === null ? "No reviews yet" : `${profile.average.toFixed(1)} out of 5 · ${profile.count} ${profile.count === 1 ? "review" : "reviews"}`}</p>
          {profile.reviews.length > 0 && <><h2>Recent reviews</h2>
            {profile.reviews.map((review, index) => <article className="review-row" key={index}>
              <b>{review.stars} out of 5 stars</b>
              <small>{[review.service, review.month].filter(Boolean).join(" · ")}</small>
              {review.comment && <p style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{review.comment}</p>}
            </article>)}</>}
          <Link href="/support" className="btn btn-outline-dark">Report a review</Link>
        </> : <p className="form-error" role="alert">Reviews couldn’t be loaded. Please try again.</p>}
      </section>
    </div>
  </main>;
}
