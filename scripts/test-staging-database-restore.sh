#!/usr/bin/env bash
set -euo pipefail
umask 077

# Separate raw passwords avoid manual URI escaping on mobile.
for db in HGO_STAGING_DB HGO_RESTORE_TEST_DB; do
  password_var="${db}_PASSWORD"
  url_var="${db}_URL"
  if [[ -n "${!password_var:-}" ]]; then
    updated_url=$(python3 - "$url_var" "$password_var" <<'PY_URI'
import os
import sys
from urllib.parse import quote, urlsplit, urlunsplit

url_var, password_var = sys.argv[1:]
try:
    url = urlsplit(os.environ.get(url_var, ""))
    if not url.username or not url.hostname or url.port != 5432:
        raise ValueError
except ValueError:
    raise SystemExit(f"{url_var} must contain the correct Session pooler URI.")

password = quote(os.environ[password_var], safe="")
print(urlunsplit(url._replace(netloc=f"{url.username}:{password}@{url.hostname}:{url.port}")))
PY_URI
    )
    export "$url_var=$updated_url"
    unset "$password_var" updated_url
  fi
done

python3 - <<'PY'
import os
from urllib.parse import parse_qs, urlsplit

for name, project in (
    ("HGO_STAGING_DB_URL", "phmrdfoemdouhznxziei"),
    ("HGO_RESTORE_TEST_DB_URL", "jmfxarwfompnvcfmzpap"),
):
    raw = os.environ.get(name, "")
    try:
        url = urlsplit(raw)
        host = url.hostname or ""
        query = parse_qs(url.query, keep_blank_values=True)
        valid = (
            url.scheme in {"postgres", "postgresql"}
            and url.username == f"postgres.{project}"
            and host.endswith(".pooler.supabase.com")
            and url.port == 5432
            and url.path == "/postgres"
            and url.password not in {None, "", "[YOUR-PASSWORD]"}
            and not url.fragment
            and query in ({}, {"sslmode": ["require"]}, {"sslmode": ["verify-full"]})
        )
    except ValueError:
        valid = False
    if not valid:
        raise SystemExit(f"{name} must be the Session pooler URI for project {project}, with its password filled in.")

if len(os.environ.get("HGO_BACKUP_PASSPHRASE", "")) < 24:
    raise SystemExit("HGO_BACKUP_PASSPHRASE must be at least 24 characters.")
PY

export PGSSLMODE=require
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/export" "$scratch/restore"
export GNUPGHOME="$scratch/gnupg"
mkdir -m 700 "$GNUPGHOME"

psql17() {
  HGO_PSQL_URL="$1" docker run --rm -i --network host -e HGO_PSQL_URL -e PGSSLMODE postgres:17 \
    sh -c 'exec psql --dbname="$HGO_PSQL_URL" -X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose'
}

connection_diagnostic() {
  local log="$1"
  if grep -Eqi 'password authentication failed|no password supplied|SASL authentication failed' "$log"; then
    echo "::error::PostgreSQL rejected the database credentials."
  elif grep -Eqi 'Tenant or user not found' "$log"; then
    echo "::error::The Supabase pooler did not recognize the selected project or user."
  elif grep -Eqi 'could not translate host|could not connect|connection timed out|connection refused|network is unreachable' "$log"; then
    echo "::error::The runner could not reach the database pooler."
  elif grep -Eqi 'relation .* does not exist|permission denied for (table|schema)' "$log"; then
    echo "::error::The connection opened but an expected table could not be queried."
  elif grep -Eqi 'docker:|error response from daemon|pull access denied' "$log"; then
    echo "::error::The runner could not start the PostgreSQL client container."
  else
    echo "::error::PostgreSQL returned an unclassified connection or query error."
  fi
}

cat > "$scratch/counts.sql" <<'SQL'
select 'auth_users=' || count(*) from auth.users
union all select 'bookings=' || count(*) from public.jobs
union all select 'customer_payments=' || count(*) from public.customer_job_payments
union all select 'payouts=' || count(*) from public.handyman_payout_requests
union all select 'storage_metadata=' || count(*) from storage.objects
order by 1;
SQL

read_counts() {
  psql17 "$HGO_STAGING_DB_URL" < "$scratch/counts.sql" 2>"$scratch/psql.log"
}

if ! read_counts > "$scratch/export/counts.txt"; then
  echo "::error::Could not read staging counts."
  connection_diagnostic "$scratch/psql.log"
  exit 1
fi

dump() {
  local file="$1"
  shift
  if ! PGSSLMODE=require npm exec --yes --package=supabase@2.67.1 -- supabase db dump \
      --db-url "$HGO_STAGING_DB_URL" --file "$scratch/export/$file.sql" "$@" \
      >"$scratch/dump.log" 2>&1; then
    echo "::error::Supabase logical export failed at the $file step. Database output was kept out of the log."
    exit 1
  fi
  echo "Exported $file."
}

dump roles --role-only
dump schema
dump data --data-only --use-copy --exclude storage.buckets_vectors --exclude storage.vector_indexes

tar -czf "$scratch/backup.tar.gz" -C "$scratch/export" roles.sql schema.sql data.sql counts.txt
gpg --batch --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 --output "$scratch/backup.gpg" "$scratch/backup.tar.gz" \
  3<<<"$HGO_BACKUP_PASSPHRASE" 2>"$scratch/gpg.log"
mv "$scratch/backup.gpg" hgo-staging-backup.tar.gz.gpg
echo "Encrypted logical backup created."

gpg --batch --pinentry-mode loopback --passphrase-fd 3 --decrypt hgo-staging-backup.tar.gz.gpg \
  3<<<"$HGO_BACKUP_PASSPHRASE" 2>"$scratch/gpg.log" | tar -xzf - -C "$scratch/restore"

if ! read_counts > "$scratch/after.txt" || ! cmp -s "$scratch/after.txt" "$scratch/restore/counts.txt"; then
  echo "::error::Could not confirm stable staging counts during export."
  exit 1
fi

# The separate project must not already contain HGO tables.
if ! target_empty=$(psql17 "$HGO_RESTORE_TEST_DB_URL" 2>"$scratch/psql.log" <<'SQL'
select to_regclass('public.jobs') is null
   and to_regclass('public.handyman_payout_requests') is null
   and not exists (select 1 from auth.users);
SQL
); then
  echo "::error::Could not connect to HGO Restore Test."
  connection_diagnostic "$scratch/psql.log"
  exit 1
fi
if [[ "$target_empty" != t ]]; then
  echo "::error::HGO Restore Test already contains HGO tables or auth users."
  exit 1
fi

# Managed roles may already exist on the test project.
# Only make the archived CREATE ROLE statements conditional during replay.
python3 - "$scratch/restore/roles.sql" > "$scratch/restore/replay-roles.sql" <<'PY_ROLES'
import re
import sys

with open(sys.argv[1]) as roles:
    for line in roles:
        match = re.fullmatch(r'CREATE ROLE "((?:[^"]|"")+)";\n?', line)
        if match:
            role = match.group(1).replace('""', '"')
            literal = "'" + role.replace("'", "''") + "'"
            print(f"SELECT pg_catalog.format('CREATE ROLE %I', {literal}) "
                  f"WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = {literal})")
            print(r"\gexec")
        else:
            print(line, end="")
PY_ROLES

# Test the backup in one session and roll back the restored schema and data.
# Hold the target's existing Storage objects out of the way inside that transaction.
if ! {
  printf '%s\n' '\echo restore_phase=prepare' 'BEGIN;' 'SET session_replication_role = replica;'
  printf '%s\n' '\echo restore_phase=storage' 'DELETE FROM storage.objects;' 'DELETE FROM storage.buckets;'
  printf '\n\\echo restore_phase=roles\n'
  cat "$scratch/restore/replay-roles.sql"
  printf '\n\\echo restore_phase=schema\n'
  cat "$scratch/restore/schema.sql"
  printf '\n\\echo restore_phase=data\n'
  printf '%s\n' 'SET session_replication_role = replica;'
  cat "$scratch/restore/data.sql"
  printf '%s\n' '\echo restore_phase=counts'
  cat "$scratch/counts.sql"
  printf '%s\n' 'ROLLBACK;'
} | psql17 "$HGO_RESTORE_TEST_DB_URL" >"$scratch/restored.txt" 2>"$scratch/restore.log"; then
  phase=$(grep -E '^restore_phase=(prepare|storage|roles|schema|data|counts)$' "$scratch/restored.txt" | tail -1 || true)
  sqlstate=$(sed -nE 's/^ERROR: +([0-9A-Z]{5}):.*/\1/p' "$scratch/restore.log" | head -1)
  echo "::error::Restore SQL failed and rolled back. ${phase:-restore_phase=unknown}, SQLSTATE=${sqlstate:-unknown}."
  exit 1
fi

if ! grep -E '^(auth_users|bookings|customer_payments|payouts|storage_metadata)=[0-9]+$' \
    "$scratch/restored.txt" > "$scratch/restored-counts.txt" ||
    ! cmp -s "$scratch/restore/counts.txt" "$scratch/restored-counts.txt"; then
  echo "::error::Restored counts did not match the export baseline."
  exit 1
fi
cat "$scratch/restored-counts.txt"
echo "Counts matched. The test restore was rolled back."
