import Link from "next/link";
import { marketingUuid } from "@/lib/marketing";

export const metadata = {
  title: "Marketing preferences | Handyman on the Go",
  robots: { index: false, follow: false },
  referrer: "no-referrer"
};

export default async function UnsubscribePage({ searchParams }: {
  searchParams: Promise<{ token?: string; done?: string }>;
}) {
  const { token, done } = await searchParams;
  return <main className="request-page">
    <header className="request-nav"><div className="container request-nav-inner">
      <Link className="back-link" href="/">Handyman on the Go home</Link>
    </div></header>
    <div className="container request-shell">
      <section className="request-card">
        <h1>HGO marketing emails</h1>
        {done === "1" ? <p role="status">You’re unsubscribed from HGO marketing emails.</p>
          : typeof token === "string" && marketingUuid.test(token)
            ? <form action={`/api/marketing/unsubscribe?token=${token}&return=1`} method="post" className="form-step">
              <p>Unsubscribe to stop receiving HGO promotions and marketing material by email.</p>
              <div className="button-row"><button type="submit" className="btn btn-orange">Unsubscribe</button></div>
            </form>
            : <p>Open the unsubscribe link in your HGO email to update your preference.</p>}
      </section>
    </div>
  </main>;
}
