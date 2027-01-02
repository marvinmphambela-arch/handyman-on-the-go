"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { recordWebsiteVisit } from "@/lib/website-visit";

type Role = "customer" | "handyman";

const roleDestination = { customer: "/request", handyman: "/handyman/verification" };

type Mode = "login" | "signup";

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

function isValidSouthAfricanPhone(value: string) {
  const compact = value.replace(/[\s()-]/g, "");
  return /^(?:0[1-8]\d{8}|\+27[1-8]\d{8})$/.test(compact);
}

export default function AuthForm({ mode, requestedRole, launchCreditOpen = false, referralCode, returnForDeletion = false }: {
  mode: Mode;
  requestedRole?: Role;
  launchCreditOpen?: boolean;
  referralCode?: string;
  returnForDeletion?: boolean;
}) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedRole, setRole] = useState<Role>("customer");
  const role = requestedRole ?? selectedRole;
  const roleQuery = requestedRole ? `?role=${requestedRole}` : "";
  const signupTitle = requestedRole === "customer" ? "Create a customer account." : requestedRole === "handyman" ? "Join as a handyman." : "Join the community.";
  const signupDescription = requestedRole === "customer" ? "Create an account to post a job and compare offers." : requestedRole === "handyman" ? "Create an account to get started with identity verification." : "Create an account to get started as a customer or handyman.";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("message") === "confirmation") {
      setMessage("Please confirm your email using the link we sent you, then sign in.");
    }
  }, []);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const normalizedEmail = email.trim();
      if (!isValidEmail(normalizedEmail)) {
        setError("Enter a valid email address, for example name@example.com.");
        return;
      }
      if (mode === "signup" && !isValidSouthAfricanPhone(phone)) {
        setError("Enter a valid South African phone number, for example 082 123 4567 or +27 82 123 4567.");
        return;
      }
      const supabase = createClient();
      if (mode === "signup") {
        const websiteVisitId = await recordWebsiteVisit();
        const callbackUrl = new URL("/auth/callback", window.location.origin);
        if (requestedRole) callbackUrl.searchParams.set("next", roleDestination[requestedRole]);
        const { data, error: authError } = await supabase.auth.signUp({
          email: normalizedEmail, password,
          options: {
            emailRedirectTo: callbackUrl.toString(),
            data: {
              full_name: fullName.trim(),
              phone: phone.trim(),
              role,
              ...(websiteVisitId ? { hgo_website_visit_id: websiteVisitId } : {}),
              ...(role === "handyman" && referralCode ? { handyman_referral_code: referralCode } : {}),
            }
          }
        });
        if (isAuthRetryableFetchError(authError) || authError?.status === 504 || authError?.code === "request_timeout") {
          setMessage("We couldn’t confirm whether sign-up finished. If a confirmation email arrives, open its link and sign in. If it doesn’t arrive after a few minutes, check spam before trying again.");
          return;
        }
        if (authError) throw authError;
        if (data.user?.identities?.length === 0) {
          setError("An account with this email address already exists. Please sign in instead.");
          return;
        }
        if (data.session) window.location.replace(requestedRole ? roleDestination[requestedRole] : "/account");
        else setMessage("Account created. Check your email for a confirmation link before signing in.");
      } else {
        const { data, error: authError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
        if (authError) throw authError;
        const supportCase = new URLSearchParams(window.location.search).get("supportCase");
        const validSupportCase = supportCase && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(supportCase);
        let destination = "/account";
        if (returnForDeletion) {
          destination = "/delete-account";
        } else if (validSupportCase) {
          destination = `/support?case=${supportCase}`;
        } else if (requestedRole) {
          const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
          if (profile?.role === requestedRole) destination = roleDestination[requestedRole];
        }
        window.location.replace(destination);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="request-page"><header className="request-nav"><div className="container request-nav-inner"><Link className="brand" href="/"><span className="brand-mark" aria-hidden="true" /><span className="brand-name">Handyman <span className="brand-accent">On The Go</span><sup>™</sup></span></Link><Link href="/" className="back-link">Back to home</Link></div></header>
    <div className="container request-shell"><div className="request-heading"><div className="eyebrow">YOUR HANDYMAN ON THE GO ACCOUNT</div><h1>{mode === "signup" ? signupTitle : "Welcome back."}</h1><p>{mode === "signup" ? signupDescription : "Sign in to continue to your account."}</p></div>
      <form className="request-card form-step account-auth-form" onSubmit={submit}>
        {mode === "signup" && <><label className="field-label" htmlFor="full-name">Full name</label><input id="full-name" autoComplete="name" required value={fullName} onChange={e=>setFullName(e.target.value)} maxLength={100} />
          <label className="field-label" htmlFor="phone">Phone number</label><input id="phone" type="tel" autoComplete="tel" placeholder="082 123 4567 or +27 82 123 4567" required minLength={10} maxLength={25} title="Enter a valid South African number, such as 082 123 4567 or +27 82 123 4567." value={phone} onChange={e=>setPhone(e.target.value)} />
          {!requestedRole && <fieldset className="choice-fieldset"><legend className="field-label">I want to join as</legend><p className="choice-help">Choose the type of account you want to create.</p><label className={role === "customer" ? "choice-card selected" : "choice-card"}><input type="radio" name="account-role" value="customer" checked={role === "customer"} onChange={() => setRole("customer")} /><span className="choice-card-copy"><strong>Customer</strong><small>I need help with a job.</small></span><span className="choice-indicator" aria-hidden="true" /></label><label className={role === "handyman" ? "choice-card selected" : "choice-card"}><input type="radio" name="account-role" value="handyman" checked={role === "handyman"} onChange={() => setRole("handyman")} /><span className="choice-card-copy"><strong>Handyman</strong><small>I offer home services.</small></span><span className="choice-indicator" aria-hidden="true" /></label></fieldset>}</>}
        {mode === "signup" && requestedRole !== "customer" && launchCreditOpen && (
          <p className="privacy-note">
            The first 500 new handymen to sign up and confirm their email get R100 in Access Wallet credit
            after HGO verifies their identity. Use the credit towards HGO service fees on completed jobs.
          </p>
        )}
        {mode === "signup" && referralCode && (
          <p className="privacy-note">You’re using a handyman referral link. HGO uses sign-up, verification and booking progress to track referral rewards.</p>
        )}
        <label className="field-label" htmlFor="email">Email address</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} />
        <label className="field-label" htmlFor="password">Password</label>
        <div style={{ position: "relative" }}>
          <input id="password" type={showPassword ? "text" : "password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} style={{ width: "100%", paddingRight: "4.5rem" }} />
          <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="password-toggle">
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}{message && <p className="privacy-note" role="status">{message}</p>}
        <button className="btn btn-orange" type="submit" disabled={busy}>{busy ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}</button>
        {mode === "login" && <p className="form-hint"><Link href="/forgot-password">Forgot password?</Link> · <Link href="/support">Get help signing in</Link></p>}
        <p className="form-hint">{mode === "signup" ? "Already registered? " : "New to Handyman On The Go? "}<Link href={`${mode === "signup" ? "/login" : "/signup"}${roleQuery}`}>{mode === "signup" ? "Sign in" : "Create an account"}</Link></p>
      </form>
    </div></main>;
}
