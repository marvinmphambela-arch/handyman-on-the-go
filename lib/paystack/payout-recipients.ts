import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { decryptBankAccountNumber } from "@/lib/security/bank-account-encryption";
import {
  assertLiveSouthAfricaRecipient, createSouthAfricaRecipient, isLiveSouthAfricaRecipient
} from "@/lib/paystack/transfers";

export async function getOrCreatePayoutRecipient(
  admin: ReturnType<typeof createAdminClient>, handymanId: string, live: boolean
) {
  const { data: bank, error } = await admin.from("handyman_bank_accounts")
    .select("id, bank_code, account_holder_name, account_number_ciphertext, paystack_recipient_code, updated_at")
    .eq("handyman_id", handymanId).eq("is_active", true).maybeSingle();
  if (error) throw error;
  if (!bank) return null;

  const savedRecipient = bank.paystack_recipient_code;
  if (savedRecipient && (!live || await isLiveSouthAfricaRecipient(savedRecipient))) return savedRecipient as string;

  const recipient = await createSouthAfricaRecipient({
    name: bank.account_holder_name,
    bankCode: bank.bank_code,
    accountNumber: decryptBankAccountNumber(bank.account_number_ciphertext)
  });
  const code = recipient.data.recipient_code;
  if (!code) throw new Error("Paystack did not return a payout recipient.");
  if (live) await assertLiveSouthAfricaRecipient(code);

  // A simultaneous bank detail change must never inherit the old recipient.
  const { data: saved, error: saveError } = await admin.from("handyman_bank_accounts")
    .update({ paystack_recipient_code: code, updated_at: new Date().toISOString() })
    .eq("id", bank.id).eq("is_active", true).eq("updated_at", bank.updated_at)
    .select("paystack_recipient_code").maybeSingle();
  if (saveError) throw saveError;
  if (!saved) throw new Error("The saved payout account changed. Try again.");
  return code;
}
