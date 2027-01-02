import { supportEmail, supportEmailHref } from "@/lib/support-contacts";
import CoordinatorCaseActions from "./coordinator-case-actions";
import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import CaseForm from "./case-form";
import styles from "./support.module.css";

export const metadata = { title: "Support | Handyman on the Go" };

const statuses = { open: "Open", awaiting_customer: "Awaiting your reply", resolved: "Resolved" };
const categories = { booking: "Booking", payment: "Payment", payout: "Payout", account: "Account", other: "Other", safety: "Safety concern", account_deletion: "Account deletion" };
const pageSize = 25;
const safetyPreviewSize = 5;

type SupportMessage = {
  id: string;
  from_support: boolean;
  body: string;
  created_at: string;
  screenshot_path?: string | null;
};

function elapsedLabel(time: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(time)) / 60_000));
  if (minutes < 1) return "Paused just now";
  if (minutes < 60) return `Paused for ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Paused for ${hours} hr`;
  const days = Math.floor(hours / 24);
  return `Paused for ${days} ${days === 1 ? "day" : "days"}`;
}

function uuid(value: string | string[] | undefined) {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value) ? value : undefined;
}

function reference(id: string) {
  return `HGO-${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}

function timeLabel(time: string) {
  return new Date(time).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short"
  });
}

export default async function SupportPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const caseId = uuid(params.case);
  const loginHref = caseId ? `/login?supportCase=${caseId}` : "/login";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user && caseId) redirect(loginHref);

  if (!user) return (
    <main className="request-page">
      <header className="request-nav">
        <div className="container request-nav-inner">
          <Link href="/" className="back-link">Handyman on the Go home</Link>
          <Link href="/help" className="back-link">Help</Link>
        </div>
      </header>
      <div className="container request-shell">
        <div className="request-heading">
          <h1>HGO support</h1>
          <p>Sign in to report an issue or follow up on a support case.</p>
        </div>
        <section className={`request-card ${styles.guestCard}`}>
          <div className="button-row">
            <Link href={loginHref} className="btn btn-orange">Sign in</Link>
            <Link href="/forgot-password" className="btn btn-outline-dark">Reset password</Link>
          </div>
          <h2>Can’t sign in?</h2>
          <p>Email us for help with your account.</p>
          <div className={styles.contactLinks}>
            <a href={supportEmailHref}>{supportEmail}</a>
          </div>
        </section>
      </div>
    </main>
  );

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  const admin = profile?.role === "admin";
  const { data: coordinatorAccess, error: coordinatorAccessError } = await supabase.rpc("is_hgo_support_coordinator");
  const coordinator = !admin && coordinatorAccess === true;
  const staff = admin || coordinator;
  const hasEscalations = staff && !coordinatorAccessError;
  const home = admin ? "/admin" : profile?.role === "handyman" ? "/handyman" : "/account";
  const safetyJobId = (profile?.role === "handyman" || profile?.role === "customer") ? uuid(params.safety) : undefined;
  const jobId = safetyJobId ?? uuid(params.job);
  const reportChat = !staff && !safetyJobId && Boolean(jobId) && params.report === "chat";
  const payoutId = jobId ? undefined : uuid(params.payout);
  const status = staff && params.status !== "all"
    ? (params.status === "resolved" || params.status === "awaiting_customer" || params.status === "safety" || params.status === "account_deletion" || (hasEscalations && params.status === "escalated") ? params.status : "open")
    : "all";
  const requestedPage = Number(params.page ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 4000 ? requestedPage : 1;
  const offset = (page - 1) * pageSize;
  const queueUrl = (targetStatus: string, targetPage = 1) =>
    `/support?status=${targetStatus}&page=${targetPage}`;
  const labelStatus = (value: keyof typeof statuses) =>
    staff && value === "awaiting_customer" ? "Awaiting customer or handyman" : statuses[value];

  const [detail, screenshotAccess] = await Promise.all([
    caseId ? supabase.from("support_cases")
      .select("id, subject, category, status, job_id, payout_id, requester_id").eq("id", caseId).maybeSingle() : null,
    caseId || (!staff && !safetyJobId) ? supabase.from("support_messages").select("screenshot_path").limit(0) : null
  ]);
  const screenshotsEnabled = screenshotAccess?.error === null;
  if (caseId && !detail?.error && !detail?.data) return <main className="request-page">
    <div className="container request-shell"><section className="request-card">
      <h1>Support case unavailable</h1>
      <p>Check that you’re signed in to HGO as a support admin or as the person who opened the case.</p>
      <div className="button-row">
        <Link href={loginHref} className="btn btn-orange">Sign in with another account</Link>
        <Link href="/support" className="btn btn-outline-dark">Back to support</Link>
      </div>
    </section></div>
  </main>;
  const selected = detail?.data;
  const [{ data: messages, error: messageError }, { data: context }] = selected
    ? await Promise.all([
      supabase.from("support_messages").select(screenshotsEnabled
        ? "id, from_support, body, created_at, screenshot_path"
        : "id, from_support, body, created_at").eq("case_id", selected.id)
        .order("created_at", { ascending: true }).order("id", { ascending: true })
        .overrideTypes<SupportMessage[], { merge: false }>(),
      supabase.rpc("get_support_case_context", { p_case_id: selected.id }).maybeSingle()
    ])
    : [{ data: null, error: null }, { data: null }];
  const related = context as { job_title: string | null; payout_reference: string | null } | null;

  const [{ data: staffContext }, { data: selectedEscalation }, { data: staffAuthors }] = await Promise.all([
    selected && hasEscalations && coordinator
      ? supabase.rpc("coordinator_case_details", { p_case_id: selected.id }).maybeSingle() : { data: null },
    selected && hasEscalations
      ? supabase.from("support_cases").select("escalated_at").eq("id", selected.id).maybeSingle() : { data: null },
    selected && admin ? supabase.rpc("admin_support_staff_authors", { p_case_id: selected.id }) : { data: null }
  ]);
  const senderNames = new Map(((staffAuthors ?? []) as { message_id: string; sender_name: string }[])
    .map(author => [author.message_id, author.sender_name]));
  const contact = staffContext as {
    full_name: string | null; phone: string | null; email: string | null; role: string;
    account_status: string; email_verified: boolean; verification_status: string | null;
    services: string[] | null; service_areas: string[] | null;
    job_title: string | null; job_status: string | null;
    payment_status: string | null; payout_status: string | null;
  } | null;

  const safetyOnly = staff && status === "safety";
  const showQueue = !caseId;
  const safetyPageSize = safetyOnly ? pageSize : safetyPreviewSize;
  const safetyOffset = safetyOnly ? offset : 0;

  let queue = supabase.from("support_cases").select("id, subject, category, status, updated_at");
  if (status === "escalated") queue = queue.not("escalated_at", "is", null).neq("status", "resolved");
  else if (status === "account_deletion") queue = queue.eq("category", "account_deletion").neq("status", "resolved");
  else if (staff) queue = queue.or("category.neq.safety,status.eq.resolved");
  else queue = queue.eq("requester_id", user.id);
  if (status === "open" || status === "awaiting_customer" || status === "resolved") queue = queue.eq("status", status);
  const [{ data: cases, error: queueError }, safetyResult] = await Promise.all([
    showQueue && !safetyOnly
      ? queue.order("updated_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + pageSize)
      : { data: null, error: null },
    showQueue && staff
      ? supabase.from("support_cases").select("id, subject, status, created_at", { count: "exact" })
        .eq("category", "safety").neq("status", "resolved")
        .order("created_at").order("id").range(safetyOffset, safetyOffset + safetyPageSize - 1)
      : { data: null, count: null, error: null }
  ]);
  const safetyCount = safetyResult.count ?? 0;

  return <main className="request-page">
    <header className="request-nav"><div className="container request-nav-inner">
      {!coordinator && <Link href={home} className="back-link">Back to dashboard</Link>}
      {staff && <Link href="/admin/saved-replies" className="back-link">Saved replies</Link>}
      {selected && <Link href="/support" className="back-link">{staff ? "Support queue" : "My cases"}</Link>}
    </div></header>
    <div className={`container request-shell ${styles.shell}`}>
      <div className="request-heading">
        <h1>{staff ? "Support queue" : "HGO support"}</h1>
        {!staff && <p className={styles.contactLinks}>Email <a href={supportEmailHref}>{supportEmail}</a>.</p>}
      </div>
      {detail?.error && <p className="form-error" role="alert">We couldn’t load this case. Try refreshing.</p>}
      {selected && <section className={`request-card ${styles.card}`}>
        <h2>{selected.subject}</h2>
        {staff && selected.category === "safety" && selected.status !== "resolved" &&
          <p><span className="support-safety-badge">High priority</span></p>}
        <p>{reference(selected.id)} · {categories[selected.category as keyof typeof categories]} · {labelStatus(selected.status as keyof typeof statuses)}</p>
        {staff && selected.category === "account_deletion" && selected.status !== "resolved" &&
          <p className="form-hint">Verify the requester and check outstanding bookings, balances, payouts and retention requirements before closing this request.</p>}
        {admin && <p className="form-hint">Requester ID {selected.requester_id}</p>}
        {selected.job_id && <p className="form-hint">
          Booking {contact?.job_title || related?.job_title || selected.job_id}
          {admin && <> · {selected.job_id} · <Link href="/admin#jobs-bookings">Open Jobs &amp; Bookings</Link></>}
        </p>}
        {selected.payout_id && <p className="form-hint">
          Payout {related?.payout_reference || selected.payout_id}
          {admin && <> · <Link href="/admin#payouts">Open Payouts</Link></>}
        </p>}
        {selectedEscalation?.escalated_at && <p className="form-hint">Escalated to admin</p>}
        {contact && <details>
          <summary>Requester and case details</summary>
          <dl>
            <dt>Name</dt><dd>{contact.full_name || "Not set"}</dd>
            <dt>Phone</dt><dd>{contact.phone || "Not set"}</dd>
            <dt>Email</dt><dd>{contact.email || "Not set"} · {contact.email_verified ? "Confirmed" : "Unconfirmed"}</dd>
            <dt>Account status</dt><dd>{contact.account_status}</dd>
            {contact.role === "handyman" && <>
              <dt>Identity verification</dt><dd>{contact.verification_status?.replaceAll("_", " ") || "Pending"}</dd>
              <dt>Service areas</dt><dd>{contact.service_areas?.join(", ") || "Not set"}</dd>
              <dt>Services offered</dt><dd>{contact.services?.join(", ") || "Not set"}</dd>
            </>}
            {contact.job_status && <><dt>Booking status</dt><dd>{contact.job_status.replaceAll("_", " ")}</dd></>}
            {contact.payment_status && <><dt>Payment status</dt><dd>{contact.payment_status.replaceAll("_", " ")}</dd></>}
            {contact.payout_status && <><dt>Payout status</dt><dd>{contact.payout_status.replaceAll("_", " ")}</dd></>}
          </dl>
        </details>}
        {coordinator && selected.status !== "resolved" && (
          <CoordinatorCaseActions key={selected.id} caseId={selected.id} escalated={Boolean(selectedEscalation?.escalated_at)}
            canRemind={contact?.role === "handyman" && contact.account_status === "active" && !contact.email_verified} />
        )}
        {messageError && <p className="form-error" role="alert">We couldn’t load the conversation.</p>}
        <div className={styles.list}>{messages?.map(message => <article className={styles.message} key={message.id}>
          <strong>{message.from_support ? senderNames.get(message.id) ?? "HGO support" : staff ? "Requester" : "You"}</strong>
          <p className="form-hint"><time dateTime={message.created_at}>{timeLabel(message.created_at)}</time></p>
          <p className={styles.messageBody}>{message.body}</p>
          {message.screenshot_path &&
            <a className={`btn btn-outline-dark ${styles.screenshotLink}`} href={`/api/support/screenshots/${message.id}`}
              target="_blank" rel="noopener noreferrer">View screenshot</a>}
        </article>)}</div>
        {!messageError && (!coordinator || selected.status !== "resolved") && <CaseForm key={selected.id} admin={admin} coordinator={coordinator} caseId={selected.id}
          canAttachScreenshot={screenshotsEnabled && !staff && selected.category !== "safety" && selected.category !== "account_deletion" && selected.requester_id === user.id}
          activeSafetyReview={selected.category === "safety" && selected.status !== "resolved"}
          closedSafetyReview={selected.category === "safety" && selected.status === "resolved"} />}
      </section>}
      {!caseId && <>
        {!staff && !queueError && <section className={`request-card ${styles.card}`}>
          <h2>{safetyJobId ? "Report a safety concern" : reportChat ? "Report booking chat" : "Get help"}</h2>
          {safetyJobId && <p className="privacy-note">Move somewhere safe before sending this report. If you’re in immediate danger, contact emergency services. Your report goes to HGO support and pauses the booking for review. The other party sees the booking status.</p>}
          {jobId && !safetyJobId && <p className="form-hint">This case will be linked to the booking you opened it from.</p>}
          {payoutId && <p className="form-hint">This case will be linked to the selected payout.</p>}
          <CaseForm admin={false} jobId={jobId} payoutId={payoutId} safetyJobId={safetyJobId} reportChat={reportChat}
            canAttachScreenshot={screenshotsEnabled && !safetyJobId && !reportChat} />
        </section>}
        {staff && <section className={`request-card ${styles.card} ${safetyCount > 0 ? styles.priorityCard : ""}`}>
          <h2>Active safety concerns{!safetyResult.error && ` (${safetyCount})`}</h2>
          {safetyResult.error ? <p className="form-error" role="alert">We couldn’t load safety concerns. Refresh to try again.</p>
            : safetyResult.data?.length ? <div className={styles.list}>{safetyResult.data.map(item =>
              <Link className={`${styles.caseLink} ${styles.priorityCase}`} key={item.id} href={`/support?case=${item.id}`}>
                <span className="support-safety-badge">High priority</span>
                <strong>{item.subject}</strong>
                <span className={styles.caseMeta}>
                  <span>{reference(item.id)}</span>
                  <span>{labelStatus(item.status as keyof typeof statuses)}</span>
                  <span>{elapsedLabel(item.created_at)}</span>
                  <time dateTime={item.created_at}>{timeLabel(item.created_at)}</time>
                </span>
              </Link>
            )}</div> : <p className="form-hint">No active safety concerns.</p>}
          {safetyOnly ? <nav className={`button-row ${styles.pagination}`} aria-label="Safety cases pages">
            <Link className="btn btn-outline-dark" href={queueUrl("open")}>All support cases</Link>
            {page > 1 && <Link className="btn btn-outline-dark" href={queueUrl("safety", page - 1)}>Previous</Link>}
            {offset + pageSize < safetyCount && <Link className="btn btn-outline-dark" href={queueUrl("safety", page + 1)}>Next</Link>}
          </nav> : safetyCount > safetyPreviewSize && <div className={`button-row ${styles.pagination}`}>
            <Link className="btn btn-outline-dark" href={queueUrl("safety")}>View all active safety concerns</Link>
          </div>}
        </section>}
        {!safetyOnly && <section className={`request-card ${styles.card}`}>
          <h2>{staff ? "Cases" : "My cases"}</h2>
          {staff && <nav className={`button-row ${styles.filters}`} aria-label="Filter support cases">
            {(["open", "awaiting_customer", "resolved", "all"] as const).map(item =>
              <Link key={item} href={queueUrl(item)} aria-current={status === item ? "page" : undefined}
                className={status === item ? "btn btn-navy" : "btn btn-outline-dark"}>
                {item === "all" ? "All" : labelStatus(item)}
              </Link>)}
            {hasEscalations && <Link href={queueUrl("escalated")} aria-current={status === "escalated" ? "page" : undefined}
              className={status === "escalated" ? "btn btn-navy" : "btn btn-outline-dark"}>Escalated</Link>}
            <Link href={queueUrl("account_deletion")} aria-current={status === "account_deletion" ? "page" : undefined}
              className={status === "account_deletion" ? "btn btn-navy" : "btn btn-outline-dark"}>Account deletion</Link>
          </nav>}
          {queueError ? <p className="form-error" role="alert">We couldn’t load support cases.</p>
            : cases?.length ? <div className={styles.list}>{cases.slice(0, pageSize).map(item =>
              <Link className={styles.caseLink} key={item.id} href={`/support?case=${item.id}`}>
                <strong>{item.subject}</strong>
                <span className={styles.caseMeta}>
                  <span>{reference(item.id)}</span>
                  <span>{labelStatus(item.status as keyof typeof statuses)}</span>
                  <time dateTime={item.updated_at}>{timeLabel(item.updated_at)}</time>
                </span>
              </Link>
            )}</div> : <p className="form-hint">No cases to show.</p>}
          {(page > 1 || (cases?.length ?? 0) > pageSize) && <div className={`button-row ${styles.pagination}`}>
            {page > 1 && <Link className="btn btn-outline-dark" href={queueUrl(status, page - 1)}>Previous</Link>}
            {(cases?.length ?? 0) > pageSize && <Link className="btn btn-outline-dark" href={queueUrl(status, page + 1)}>Next</Link>}
          </div>}
        </section>}
      </>}
    </div>
  </main>;
}
