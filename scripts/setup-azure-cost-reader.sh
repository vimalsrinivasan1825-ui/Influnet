#!/usr/bin/env bash
# A sign-in for the morning service summary that may READ COSTS and nothing else.
#
# Run it yourself, signed in with `az login`, once. It creates an app
# registration with the "Cost Management Reader" role on the subscription and
# writes the four settings to a file only you can read. Nothing is printed that
# is secret, and nothing is changed on the running app: add the four settings to
# the server yourself (lines at the end).
set -euo pipefail
umask 077

NAME="influnet-cost-reader"
OUT="${1:-$HOME/.config/influnet/azure-cost-reader.env}"

SUB="$(az account show --query id -o tsv)"
TENANT="$(az account show --query tenantId -o tsv)"

echo "Subscription: $(az account show --query name -o tsv)"
echo "This creates a sign-in called $NAME that can read costs only."
read -r -p "Type yes to create it: " ok
[ "$ok" = "yes" ] || { echo "Nothing was done."; exit 1; }

# One command, captured: the password is shown by Azure only now.
read -r ID SECRET < <(az ad sp create-for-rbac --name "$NAME" \
  --role "Cost Management Reader" --scopes "/subscriptions/$SUB" \
  --years 1 --query "[appId, password]" -o tsv | tr '\n' ' ')
[ -n "${ID:-}" ] && [ -n "${SECRET:-}" ] || { echo "Azure did not create the sign-in. Nothing was written."; exit 1; }

mkdir -p "$(dirname "$OUT")"
cat > "$OUT" <<VARS
AZURE_COST_TENANT_ID=$TENANT
AZURE_COST_CLIENT_ID=$ID
AZURE_COST_CLIENT_SECRET=$SECRET
AZURE_COST_SUBSCRIPTION_ID=$SUB
VARS

echo "Written to $OUT (readable by you only). The password lasts one year."
echo "Add those four to the web app's settings, then delete the file."
