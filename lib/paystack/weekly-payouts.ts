import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { liveBookingPayoutsEnabled } from "@/lib/paystack/live-booking-config";
import { verifyLivePayoutFunding } from "@/lib/paystack/live-payout-pilot";
import { getOrCreatePayoutRecipient } from "@/lib/paystack/payout-recipients";
import {
  assertLiveSouthAfricaRecipient, initiateSouthAfricaTransfer, verifySouthAfricaTransfer, zarToCents
} from "@/lib/paystack/transfers";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export async function runWeeklyPayouts(request: Request, mode: "submit" | "reconcile") {
  const token = process.env.WEEKLY_PAYOUT_CRON_TOKEN;
  const authorization = request.headers.get("authorization") ?? "";
  if (!token || !timingSafeEqual(digest(authorization), digest(`Bearer ${token}`))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const transferKey = process.env.PAYSTACK_TRANSFER_SECRET_KEY;
  const live = transferKey?.startsWith("sk_live_") === true;
  if (live ? mode === "submit" && !liveBookingPayoutsEnabled()
    : !transferKey?.startsWith("sk_test_") || process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_live_")) {
    return NextResponse.json({ error: "Scheduled payouts are unavailable in this Paystack configuration." }, { status: 503 });
  }

  const admin = createAdminClient();
  const monday = new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short"
  }).format(new Date()) === "Mon";
  let errors = 0;
  let processed = 0;

  try {
    if (mode === "submit" && monday) {
      let lastHandymanId: string | undefined;
      for (;;) {
        let query = admin.from("handyman_bank_accounts")
          .select("handyman_id").eq("is_active", true)
          .order("handyman_id").limit(100);
        if (!live) query = query.not("paystack_recipient_code", "is", null);
        if (lastHandymanId) query = query.gt("handyman_id", lastHandymanId);
        const { data: accounts, error } = await query;
        if (error) throw error;
        for (const account of accounts) {
          try {
            const handymanId = account.handyman_id;
            if (live) {
              const { data: available, error: balanceError } = await admin.rpc("get_live_booking_withdrawable_zar", {
                p_handyman_id: handymanId
              });
              if (balanceError) throw balanceError;
              if (Number(available) <= 0) continue;
              const recipientCode = await getOrCreatePayoutRecipient(admin, handymanId, true);
              if (!recipientCode) continue;
              const { error: reserveError } = await admin.rpc("reserve_booking_earnings_payout", {
                p_handyman_id: handymanId, p_type: "weekly", p_amount_zar: null,
                p_live: true, p_recipient_code: recipientCode
              });
              if (reserveError) throw reserveError;
            } else {
              const { error: reserveError } = await admin.rpc("reserve_handyman_weekly_payout", {
                p_handyman_id: handymanId
              });
              if (reserveError) throw reserveError;
            }
          } catch {
            errors += 1;
            console.error("Weekly payout reservation needs review.", { handymanId: account.handyman_id });
          }
        }
        if (accounts.length < 100) break;
        lastHandymanId = accounts[accounts.length - 1].handyman_id;
      }
    }

    let lastPayoutId: string | undefined;
    for (;;) {
      let query = admin.from("handyman_payout_requests")
        .select("id, payout_type, net_amount_zar, status, transfer_code, transfer_status, transfer_reference, paystack_recipient_code_snapshot")
        .in("status", ["requested", "processing"])
        .order("id").limit(100);
      query = live ? query.eq("paystack_domain", "live") : query.is("paystack_domain", null);
      if (mode === "submit" || !live) query = query.eq("payout_type", "weekly");
      if (mode === "reconcile") {
        query = query.eq("status", "processing").not("transfer_reference", "is", null);
      }
      if (lastPayoutId) query = query.gt("id", lastPayoutId);
      const { data: payouts, error } = await query;
      if (error) throw error;

      for (const payout of payouts) {
        try {
          const reference = `hmg_${live ? "live_" : ""}${payout.payout_type}_${payout.id.replaceAll("-", "")}`;
          const amountCents = zarToCents(payout.net_amount_zar);
          const recipientCode = payout.paystack_recipient_code_snapshot;
          if (!recipientCode || amountCents === null || amountCents <= 0
              || (payout.transfer_reference && payout.transfer_reference !== reference)) {
            throw new Error("Invalid saved payout details.");
          }

          let transfer = await verifySouthAfricaTransfer(reference);
          if (!transfer && mode === "submit" && !payout.transfer_code
              && !["otp", "abandoned", "success", "failed", "reversed"].includes(payout.transfer_status)) {
            if (live) {
              await verifyLivePayoutFunding(admin, payout.id, "bookings");
              await assertLiveSouthAfricaRecipient(recipientCode);
            }
            const { error: processingError } = await admin.rpc("mark_handyman_payout_processing", {
              p_payout_request_id: payout.id,
              p_transfer_reference: reference
            });
            if (processingError) throw processingError;

            await initiateSouthAfricaTransfer({
              amountKobo: amountCents,
              recipientCode,
              reference,
              reason: "Handyman On The Go weekly payout"
            });
            transfer = await verifySouthAfricaTransfer(reference);
          }
          if (!transfer && mode === "reconcile") continue;
          if (!transfer) throw new Error("Transfer verification is pending.");

          const details = transfer.data;
          if (details.reference !== reference || details.currency !== "ZAR" || details.amount !== amountCents
              || (live && details.domain !== "live")
              || typeof details.recipient !== "object" || details.recipient?.recipient_code !== recipientCode) {
            throw new Error("Verified transfer does not match the saved payout.");
          }

          if (details.status !== "abandoned") {
            const { error: stateError } = await admin.from("handyman_payout_requests")
              .update({
                ...(details.transfer_code ? { transfer_code: details.transfer_code } : {}),
                transfer_status: details.status
              })
              .eq("id", payout.id).eq("status", "processing");
            if (stateError) throw stateError;
          }

          const settlementStatus = details.status === "abandoned" ? "failed" : details.status;
          if (["success", "failed", "reversed"].includes(settlementStatus)) {
            const { error: settleError } = await admin.rpc("settle_handyman_payout", {
              p_transfer_reference: reference,
              p_transfer_status: settlementStatus,
              p_failure_reason: details.status === "abandoned"
                ? "Paystack verified that the transfer was abandoned."
                : details.failures ? JSON.stringify(details.failures) : null
            });
            if (settleError) throw settleError;
          }
          processed += 1;
        } catch {
          errors += 1;
          console.error("Weekly payout requires reconciliation.", { payoutId: payout.id });
        }
      }
      if (payouts.length < 100) break;
      lastPayoutId = payouts[payouts.length - 1].id;
    }
  } catch {
    console.error("Weekly payout job could not complete.");
    errors += 1;
  }

  return NextResponse.json({ processed, errors }, { status: errors ? 500 : 200 });
}
