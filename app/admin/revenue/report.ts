export const pageSize = 50;
export const exportLimit = 10000;

export const labels = {
  platform_commission: "Service fees withheld from platform earnings",
  wallet_commission: "Service fees collected through Access Wallet",
  promotional_commission: "Promotional credit used for service fees",
  instant_withdrawal_fee: "Instant withdrawal fees",
  customer_payment: "Verified customer payments",
  payment_needs_review: "Payment exceptions"
} as const;

type EntryKind = keyof typeof labels;

export type RevenueReport = {
  totals: Record<Exclude<EntryKind, "promotional_commission"> | "entry_count", number>
    & { promotional_commission?: number };
  outstanding_commission: number;
  entries: {
    id: string;
    occurred_at: string;
    kind: EntryKind;
    amount_zar: number;
    job_id: string | null;
    reference: string | null;
  }[];
};

const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" });

export function dateRange(from: unknown, through: unknown) {
  const today = dateFormat.format(new Date());
  return {
    from: validDate(from) ? from : today.slice(0, 8) + "01",
    through: validDate(through) ? through : today
  };
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value && value >= "0001-01-01";
}

export const money = new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" });
export const reportTime = new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg", dateStyle: "medium", timeStyle: "short"
});

export function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
