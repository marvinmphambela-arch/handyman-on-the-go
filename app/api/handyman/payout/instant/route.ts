import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { livePayoutPilot, verifyLivePayoutFunding } from "@/lib/paystack/live-payout-pilot";
import { liveBookingPayoutsEnabled } from "@/lib/paystack/live-booking-config";
import { getOrCreatePayoutRecipient } from "@/lib/paystack/payout-recipients";
import {
  assertLiveSouthAfricaRecipient,
  initiateSouthAfricaTransfer,
  verifySouthAfricaTransfer,
  zarToCents
} from "@/lib/paystack/transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function originIsAllowed(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originUrl = new URL(origin);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = forwardedHost || request.headers.get("host") || new URL(request.url).host;
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const protocol = forwardedProto || new URL(request.url).protocol.replace(":", "");
    return originUrl.host.toLowerCase() === host.toLowerCase()
      && originUrl.protocol === `${protocol}:`;
  } catch {
    return false;
  }
}

async function getHandymanId() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;
  return profile?.role === "handyman" ? user.id : null;
}

export async function POST(request: Request) {
  if (!originIsAllowed(request)) {
    return NextResponse.json({ error: "Request origin could not be verified." }, { status: 403 });
  }

  const transferKey = process.env.PAYSTACK_TRANSFER_SECRET_KEY;
  if (!transferKey) {
    return NextResponse.json({ error: "Payout transfers are not configured yet." }, { status: 503 });
  }

  const isLive = transferKey.startsWith("sk_live_");
  const pilot = isLive ? livePayoutPilot() : null;
  const generalLivePayouts = liveBookingPayoutsEnabled();
  const collectionsAreLive = process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_live_");
  if (isLive !== Boolean(collectionsAreLive)) {
    return NextResponse.json({ error: "Payment and payout modes do not match." }, { status: 503 });
  }
  if (!isLive && !transferKey.startsWith("sk_test_")) {
    return NextResponse.json({ error: "Payout mode is not configured." }, { status: 503 });
  }

  try {
    const handymanId = await getHandymanId();
    if (!handymanId) {
      return NextResponse.json({ error: "Only active handyman accounts can request withdrawals." }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const amountZar = Number(body?.amount_zar);
    if (!Number.isSafeInteger(amountZar) || amountZar <= 0) {
      return NextResponse.json({ error: "Enter a valid withdrawal amount." }, { status: 400 });
    }

    const admin = createAdminClient();

    // First look for an existing reservation. Recovery must not depend on the
    // handyman's current bank account, which may have changed or been deactivated.
    let recipientCode: string | null = null;

    // Recover one previously reserved request that failed before it was marked
    // processing. Never create a second request for the same reserved earnings.
    const { data: pendingRequests, error: pendingError } = await admin
      .from("handyman_payout_requests")
      .select("id, gross_amount_zar, fee_amount_zar, net_amount_zar, paystack_recipient_code_snapshot, transfer_reference, transfer_status, transfer_code, paystack_domain")
      .eq("handyman_id", handymanId)
      .eq("payout_type", "instant")
      .in("status", ["requested", "processing"])
      .order("requested_at", { ascending: false })
      .limit(2);

    if (pendingError) throw pendingError;
    if ((pendingRequests ?? []).length > 1) {
      throw new Error("More than one unprocessed withdrawal request exists. Please contact support before retrying.");
    }

    let payoutRequestId: string;
    let grossAmountZar: number;
    let feeAmountZar: number;
    let netAmountKobo: number;

    const pending = pendingRequests?.[0];
    const bookingPayout = pending ? pending.paystack_domain === "live" : generalLivePayouts;
    if (bookingPayout && !isLive) {
      return NextResponse.json({ error: "This withdrawal requires live Paystack configuration." }, { status: 503 });
    }
    if (isLive && !bookingPayout && (!pilot || handymanId !== pilot.handymanId || amountZar > pilot.maxZar)) {
      return NextResponse.json({ error: "This withdrawal is outside the live payout pilot." }, { status: 403 });
    }

    if (pending) {
      if (Number(pending.gross_amount_zar) !== amountZar) {
        return NextResponse.json({
          error: "An earlier withdrawal request is awaiting recovery. Please use the same amount or contact support."
        }, { status: 409 });
      }

      const savedRecipientCode = pending.paystack_recipient_code_snapshot as string | null;
      if (!savedRecipientCode) {
        throw new Error("The original payout recipient is not recorded for this withdrawal. Please contact support before retrying.");
      }
      // Recovery must use only the recipient saved with the original request.
      // Never fall back to the handyman's current bank account.
      recipientCode = savedRecipientCode;

      payoutRequestId = pending.id;
      grossAmountZar = Number(pending.gross_amount_zar);
      feeAmountZar = Number(pending.fee_amount_zar);
      // Convert the database decimal string to cents without relying on binary
      // floating-point rounding.
      const netAmountCents = zarToCents(pending.net_amount_zar);
      if (netAmountCents === null) {
        throw new Error("Saved payout amount is not a valid ZAR decimal.");
      }
      netAmountKobo = netAmountCents;
    } else {
      // Only a genuinely new withdrawal uses the current active bank account.
      // Existing requests above always recover against their saved recipient.
      recipientCode = await getOrCreatePayoutRecipient(admin, handymanId, isLive);
      if (!recipientCode) {
        return NextResponse.json({
          code: "payout_bank_required",
          error: "Add your bank details to withdraw your earnings."
        }, { status: 400 });
      }

      const { data: payout, error: payoutError } = bookingPayout
        ? await admin.rpc("reserve_booking_earnings_payout", {
          p_handyman_id: handymanId, p_type: "instant", p_amount_zar: amountZar,
          p_live: true, p_recipient_code: recipientCode
        })
        : await (await createClient()).rpc("request_instant_handyman_payout", { p_amount_zar: amountZar });

      if (payoutError?.code === "P0001") {
        return NextResponse.json({ error: payoutError.message }, { status: 409 });
      }
      if (payoutError) throw payoutError;

      payoutRequestId = payout?.payout_request_id;
      grossAmountZar = Number(payout?.gross_amount_zar);
      feeAmountZar = Number(payout?.fee_amount_zar);
      // Prefer the exact integer-kobo value returned by the reservation RPC.
      netAmountKobo = Number(payout?.net_amount_kobo);
    }

    if (typeof payoutRequestId !== "string"
      || !Number.isSafeInteger(netAmountKobo)
      || netAmountKobo <= 0
      || !Number.isFinite(grossAmountZar)
      || !Number.isFinite(feeAmountZar)) {
      throw new Error("Payout request was found or created without valid transfer amounts.");
    }

    // Paystack transfer references must be 16-50 chars and use lowercase letters,
    // digits, dash and underscore. The request UUID makes retries idempotent.
    const reference = `${bookingPayout ? "hmg_live_instant_" : "hmg_instant_"}${payoutRequestId.replaceAll("-", "")}`;

    // Always verify the deterministic reference before attempting another
    // transfer. A verification outage is not treated as "not found".
    let transfer = await verifySouthAfricaTransfer(reference);
    if (!transfer) {
      if (bookingPayout && !generalLivePayouts) {
        return NextResponse.json({ error: "New live transfers are paused. This withdrawal remains reserved." }, { status: 503 });
      }
      if (pending?.transfer_code || ["otp", "abandoned", "success", "failed", "reversed"].includes(pending?.transfer_status)) {
        return NextResponse.json({ error: "This withdrawal is awaiting Paystack verification." }, { status: 409 });
      }
      const liveScope = bookingPayout ? "bookings" : pilot;
      if (liveScope) {
        await verifyLivePayoutFunding(admin, payoutRequestId, liveScope);
        await assertLiveSouthAfricaRecipient(recipientCode);
      }
    }

    const { error: processingError } = await admin.rpc("mark_handyman_payout_processing", {
      p_payout_request_id: payoutRequestId, p_transfer_reference: reference
    });
    if (processingError) throw processingError;

    if (!transfer) {
      try {
        await initiateSouthAfricaTransfer({
          amountKobo: netAmountKobo,
          recipientCode,
          reference,
          reason: "Handyman On The Go instant withdrawal"
        });
        transfer = await verifySouthAfricaTransfer(reference);
      } catch {
        console.warn("Paystack transfer initiation needs verification.", { payoutRequestId });
      }
    }
    if (!transfer) {
      return NextResponse.json({
        success: true,
        payoutRequestId,
        grossAmountZar,
        feeAmountZar,
        netAmountZar: netAmountKobo / 100,
        netAmountKobo,
        transferStatus: "pending",
        transferReference: reference
      });
    }

    const verifiedRecipientCode = typeof transfer.data.recipient === "object"
      ? transfer.data.recipient?.recipient_code : null;
    if (transfer.data.reference !== reference || transfer.data.currency !== "ZAR"
      || transfer.data.amount !== netAmountKobo || (bookingPayout && transfer.data.domain !== "live")
      || verifiedRecipientCode !== recipientCode) {
      throw new Error("Paystack transfer differs from the saved withdrawal.");
    }

    const transferStatus = transfer.data.status === "abandoned" ? "failed" : transfer.data.status;

    // Persist the Paystack transfer code and current state for reconciliation.
    // OTP approval remains manual in the Paystack dashboard; never store OTPs.
    const transferCode = transfer.data.transfer_code;
    const { error: transferStateError } = await admin
      .from("handyman_payout_requests")
      .update({
        ...(transferCode ? { transfer_code: transferCode } : {}),
        transfer_status: transferStatus
      })
      .eq("id", payoutRequestId)
      .eq("transfer_reference", reference)
      .eq("status", "processing");
    if (transferStateError) throw transferStateError;

    if (transferStatus === "success" || transferStatus === "failed" || transferStatus === "reversed") {
      const { error: settleError } = await admin.rpc("settle_handyman_payout", {
        p_transfer_reference: reference,
        p_transfer_status: transferStatus,
        p_failure_reason: transfer.data.status === "abandoned" ? "Paystack verified that the transfer was abandoned." : transfer.data.failures
          ? JSON.stringify(transfer.data.failures)
          : null
      });
      if (settleError) throw settleError;
    }

    return NextResponse.json({
      success: true,
      payoutRequestId,
      grossAmountZar,
      feeAmountZar,
      netAmountZar: netAmountKobo / 100,
      netAmountKobo,
      transferStatus,
      transferReference: reference
    });
  } catch (error) {
    console.error("Instant payout failed.", { name: error instanceof Error ? error.name : "Database error" });
    return NextResponse.json({
      error: "We could not confirm this withdrawal. Check its status or contact HGO support."
    }, { status: 500 });
  }
}
