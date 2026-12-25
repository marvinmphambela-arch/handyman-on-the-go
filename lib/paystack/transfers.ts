import "server-only";

const PAYSTACK_API = "https://api.paystack.co";

export function zarToCents(value: unknown) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? ""));
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

function getTransferSecretKey() {
  const key = process.env.PAYSTACK_TRANSFER_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_TRANSFER_SECRET_KEY is not configured.");
  return key;
}

async function paystackRequest<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${PAYSTACK_API}${path}`, {
    signal: AbortSignal.timeout(10000),
    ...init,
    headers: {
      Authorization: `Bearer ${getTransferSecretKey()}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    },
    cache: "no-store"
  });

  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.status) {
    const message = typeof body?.message === "string" ? body.message : "Paystack request failed.";
    const error = new Error(message);
    (error as Error & { status?: number; paystackBody?: unknown }).status = response.status;
    (error as Error & { status?: number; paystackBody?: unknown }).paystackBody = body;
    throw error;
  }

  return body as T;
}

export type PaystackRecipientResponse = {
  status: true;
  message: string;
  data: {
    recipient_code: string;
    domain?: string;
    active: boolean;
    type: string;
    currency: string;
    details?: {
      account_number?: string | null;
      account_name?: string | null;
      bank_code?: string | null;
      bank_name?: string | null;
    };
  };
};

export async function isLiveSouthAfricaRecipient(recipientCode: string) {
  try {
    const { data } = await paystackRequest<PaystackRecipientResponse>(
      `/transferrecipient/${encodeURIComponent(recipientCode)}`, { method: "GET" }
    );
    return data.domain === "live" && data.active && data.currency === "ZAR" && data.recipient_code === recipientCode;
  } catch (error) {
    if ((error as Error & { status?: number }).status === 404) return false;
    throw error;
  }
}

export async function assertLiveSouthAfricaRecipient(recipientCode: string) {
  if (!await isLiveSouthAfricaRecipient(recipientCode)) {
    throw new Error("The saved recipient could not be verified for live ZAR payouts.");
  }
}

export async function createSouthAfricaRecipient(input: {
  name: string;
  accountNumber: string;
  bankCode: string;
  description?: string;
}) {
  return paystackRequest<PaystackRecipientResponse>("/transferrecipient", {
    method: "POST",
    body: JSON.stringify({
      type: "basa",
      name: input.name,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: "ZAR",
      description: input.description ?? "Handyman On The Go payout recipient"
    })
  });
}

export type PaystackTransferResponse = {
  status: true;
  message: string;
  data: {
    reference: string;
    transfer_code: string | null;
    amount: number;
    currency: string;
    status: "pending" | "success" | "otp" | "failed" | "reversed" | string;
    domain?: string;
    failures?: unknown;
    recipient?: {
      recipient_code?: string;
    } | number;
  };
};

export async function verifySouthAfricaTransfer(reference: string) {
  try {
    return await paystackRequest<PaystackTransferResponse>(
      `/transfer/verify/${encodeURIComponent(reference)}`,
      { method: "GET" }
    );
  } catch (error) {
    // A 404 means Paystack has no transfer for this reference. Other errors
    // remain errors so an outage is never mistaken for permission to retry.
    if ((error as Error & { status?: number }).status === 404) return null;
    throw error;
  }
}

export async function initiateSouthAfricaTransfer(input: {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason: string;
}) {
  return paystackRequest<PaystackTransferResponse>("/transfer", {
    method: "POST",
    body: JSON.stringify({
      source: "balance",
      amount: input.amountKobo,
      currency: "ZAR",
      recipient: input.recipientCode,
      reference: input.reference,
      reason: input.reason
    })
  });
}


export async function finalizeSouthAfricaTransfer(input: { transferCode: string; otp: string }) {
  return paystackRequest<PaystackTransferResponse>("/transfer/finalize_transfer", {
    method: "POST",
    body: JSON.stringify({ transfer_code: input.transferCode, otp: input.otp })
  });
}
