"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { marketingFlyerBucket, marketingFlyerFormat } from "@/lib/marketing";
import { createClient } from "@/lib/supabase/client";
import styles from "../communications.module.css";

type CampaignReview = {
  subject: string;
  body: string;
  trade: string | null;
  area: string | null;
  linkLabel: string | null;
  linkUrl: string | null;
  flyer: File | null;
  audience: number;
};

export default function CampaignForm({ trades, areas, emailReady }: { trades: string[]; areas: string[]; emailReady: boolean }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const campaignId = useRef<string | null>(null);
  const flyerInput = useRef<HTMLInputElement>(null);
  const [hasFlyer, setHasFlyer] = useState(false);
  const [review, setReview] = useState<CampaignReview | null>(null);
  const [flyerUrl, setFlyerUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [sendUnconfirmed, setSendUnconfirmed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!review?.flyer) {
      setFlyerUrl("");
      return;
    }
    const url = URL.createObjectURL(review.flyer);
    setFlyerUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [review]);

  async function preview(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    const values = new FormData(event.currentTarget);
    const subject = String(values.get("subject") ?? "").trim();
    const body = String(values.get("body") ?? "").trim();
    const trade = String(values.get("trade") ?? "") || null;
    const area = String(values.get("area") ?? "") || null;
    const label = String(values.get("linkLabel") ?? "").trim();
    const link = String(values.get("linkUrl") ?? "").trim();
    const flyer = flyerInput.current?.files?.[0] ?? null;
    if (subject.length < 3 || !body) {
      setError("Enter a subject and message.");
      return;
    }
    if (label && !link) {
      setError("Enter a link address for the email button.");
      return;
    }
    let linkUrl: string | null = null;
    if (link) {
      try {
        const address = new URL(link);
        if (address.protocol !== "https:" || address.username || address.password || address.href.length > 500) throw new Error();
        linkUrl = address.href;
      } catch {
        setError("Enter a valid HTTPS link.");
        return;
      }
    }

    setBusy(true);
    try {
      if (flyer && !await marketingFlyerFormat(flyer)) {
        setError("Choose a PNG or JPG flyer up to 5 MB.");
        return;
      }
      const { data, error: previewError } = await createClient().rpc("admin_handyman_marketing_preview", {
        p_trade: trade, p_area: area
      });
      if (previewError || !Number.isSafeInteger(data)) {
        setError("We couldn’t check the audience. Try again.");
        return;
      }
      campaignId.current ??= crypto.randomUUID();
      setSendUnconfirmed(false);
      setReview({ subject, body, trade, area, linkLabel: link ? label || "Learn more" : null,
        linkUrl, flyer, audience: data });
    } catch {
      setError("We couldn’t prepare the preview. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!review || !emailReady || !review.audience || !campaignId.current || busy) return;
    setError("");
    setBusy(true);
    let requested = false;
    try {
      const supabase = createClient();
      let flyerPath: string | null = null;
      if (review.flyer) {
        const format = await marketingFlyerFormat(review.flyer);
        const { data: { user } } = await supabase.auth.getUser();
        if (!format || !user) {
          setError("We couldn’t prepare the flyer. Sign in and try again.");
          return;
        }
        flyerPath = `${user.id}/${campaignId.current}.${format.extension}`;
        const image = review.flyer.slice(0, review.flyer.size, format.contentType);
        const { error: uploadError } = await supabase.storage.from(marketingFlyerBucket).upload(flyerPath, image, {
          contentType: format.contentType, upsert: false
        });
        if (uploadError && uploadError.status !== 409 && uploadError.statusCode !== "409") {
          setError("We couldn’t upload the flyer. Try again.");
          return;
        }
      }
      requested = true;
      const { data, error: sendError } = await supabase.rpc("admin_queue_handyman_campaign", {
        p_campaign_id: campaignId.current, p_subject: review.subject, p_body: review.body,
        p_trade: review.trade, p_area: review.area, p_flyer_path: flyerPath,
        p_link_url: review.linkUrl, p_link_label: review.linkLabel, p_expected_count: review.audience
      });
      if (sendError || typeof data !== "string") {
        if (sendError?.code === "P0001") {
          setSendUnconfirmed(false);
          setError(sendError.message);
        } else {
          setSendUnconfirmed(true);
          setError("We couldn’t confirm the campaign. Retry this preview to check the request.");
        }
        return;
      }
      setNotice(`Campaign queued for ${review.audience.toLocaleString("en-ZA")} opted-in ${review.audience === 1 ? "handyman" : "handymen"}.`);
      form.current?.reset();
      campaignId.current = null;
      setHasFlyer(false);
      setReview(null);
      router.refresh();
    } catch {
      setSendUnconfirmed(requested);
      setError("We couldn’t confirm the campaign. Retry this preview to check the request.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="request-card">
    <h2>{review ? "Preview email" : "New campaign"}</h2>
    {!emailReady && <p className="form-hint">Connect the branded email sender before sending a campaign.</p>}
    {notice && <p className="success-note" role="status">{notice}</p>}
    <form ref={form} className={`form-step ${styles.compose}`} hidden={Boolean(review)} onSubmit={preview}>
      <fieldset className={styles.fields} disabled={busy}>
        <div className={styles.field}>
          <label className="field-label" htmlFor="campaign-subject">Subject</label>
          <input id="campaign-subject" name="subject" maxLength={120} minLength={3} required />
        </div>
        <div className={styles.field}>
          <label className="field-label" htmlFor="campaign-body">Message</label>
          <textarea id="campaign-body" name="body" maxLength={3000} required rows={6} />
        </div>
        <div className={styles.field}>
          <label className="field-label" htmlFor="campaign-flyer">Flyer (optional)</label>
          <input id="campaign-flyer" type="file" ref={flyerInput} accept=".png,.jpg,.jpeg,image/png,image/jpeg"
            aria-describedby="campaign-flyer-hint" onChange={event => {
              setHasFlyer(Boolean(event.target.files?.length));
              campaignId.current = null;
            }} />
          <p className="form-hint" id="campaign-flyer-hint">PNG or JPG up to 5 MB.</p>
          {hasFlyer && <button type="button" className="btn btn-outline-dark" onClick={() => {
            if (flyerInput.current) flyerInput.current.value = "";
            setHasFlyer(false);
            campaignId.current = null;
          }}>Remove flyer</button>}
        </div>
        <div className={styles.audience}>
          <div className={styles.field}>
            <label className="field-label" htmlFor="campaign-link">Link address (optional)</label>
            <input id="campaign-link" name="linkUrl" type="url" maxLength={500} placeholder="https://" />
          </div>
          <div className={styles.field}>
            <label className="field-label" htmlFor="campaign-link-label">Link button text (optional)</label>
            <input id="campaign-link-label" name="linkLabel" maxLength={60} placeholder="Learn more" />
          </div>
          <div className={styles.field}>
            <label className="field-label" htmlFor="campaign-trade">Trade</label>
            <select id="campaign-trade" name="trade" className="choice-select">
              <option value="">All trades</option>
              {trades.map(trade => <option key={trade} value={trade}>{trade}</option>)}
            </select>
          </div>
          <div className={styles.field}>
            <label className="field-label" htmlFor="campaign-area">Service area</label>
            <select id="campaign-area" name="area" className="choice-select">
              <option value="">All service areas</option>
              {areas.map(area => <option key={area} value={area}>{area}</option>)}
            </select>
          </div>
        </div>
        <div className="button-row"><button type="submit" className="btn btn-orange">{busy ? "Checking audience…" : "Preview email"}</button></div>
      </fieldset>
    </form>
    {review && <div className={styles.preview}>
      <p><strong>{review.audience.toLocaleString("en-ZA")} opted-in {review.audience === 1 ? "handyman" : "handymen"}</strong>
        {" · "}{review.trade ?? "All trades"}{" · "}{review.area ?? "All service areas"}</p>
      <div className={styles.email}>
        <p className="form-hint">Handyman On The Go</p>
        <h3>{review.subject}</h3>
        <p>{review.body}</p>
        {review.flyer && flyerUrl && <Image src={flyerUrl} unoptimized width={540} height={360} alt="Campaign flyer" className={styles.flyer} />}
        {review.linkLabel && <a className="btn btn-outline-dark" href={review.linkUrl ?? undefined} target="_blank" rel="noreferrer">{review.linkLabel}</a>}
        <p className="form-hint">You opted in to HGO marketing emails. Unsubscribe</p>
      </div>
      {review.audience === 0 && <p className="form-hint">No opted-in handymen match this audience.</p>}
      <div className="button-row">
        <button type="button" className="btn btn-outline-dark" disabled={busy || sendUnconfirmed}
          onClick={() => { setReview(null); setError(""); }}>Edit campaign</button>
        <button type="button" className="btn btn-orange" disabled={busy || !emailReady || review.audience === 0} onClick={send}>
          {busy ? "Queuing campaign…" : "Send campaign"}
        </button>
      </div>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
