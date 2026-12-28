# HGO retention worklist

Use a restricted HGO support case to record the account or submission involved, the customer or handyman notice, and decision history. In the private worklist use an opaque case reference only. Keep names, emails, ID numbers, file paths, document contents and screenshots out of the worklist.

## Start the clock

- Verification files. Use the date and time HGO communicated its verification decision, not the database review timestamp.
- Verification outcome and decision date. Use the account closure timestamp.
- Profile photo. Use account closure or approval of a deletion request, whichever applies to the case.

Add one worklist row per affected record type. Until tests pass, use a test Supabase project and synthetic files only.

## Review the worklist

```sql
select case_reference, record_type, deadline_at, hold_review_at, status
from hgo_privacy.retention_worklist
order by coalesce(hold_review_at, deadline_at) nulls first;
```

Assign a person at HGO to review the worklist every business day and arrange cover for approaching deadlines. The worklist shows cases due in the next seven days. It does not send reminders.

Record an appeal opening and closure using the actual timestamps. If an investigation, dispute or legal obligation requires a hold, add its category and review date. Keep the reason, reviewer and release decision in the restricted case history. Recheck the source case for open appeals or holds immediately before any removal. If a hold is released after the deadline, review the case promptly.

## Review before removing anything

1. Confirm the identity and scope of the request and the exact files or record linked to the case. For account closure, resolve any file references before closing the account, as deleting a profile can cascade to its verification submission row. Check whether a newer submission or another booking needs the material.
2. Use the authorised Supabase Storage interface for approved file removal. The verification bucket is `handyman-verification`. Remove only the specific approved objects. Do not delete rows in `storage.objects` to remove files.
3. Verify the objects are no longer accessible in active storage. Preserve the verification outcome while the account is active. For an approved outcome removal after closure, check whether it was already removed by the account closure process.
4. Record completion and any exceptions in the restricted case history, then set `completed_at` and an opaque `completion_reference` in the worklist. Keep no copies of files as proof of completion.

Before relying on the process, run three test cases and record the result in the restricted case history: an ordinary verification-file removal, an open appeal or hold and its release, and an account closure. Confirm handling of backups and manual copies separately. Keep the public wording about current practices until HGO can meet the proposed deadlines.
