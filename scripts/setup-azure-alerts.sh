#!/usr/bin/env bash
#
# Azure alert rules for the web app: tell a person when it starts failing.
#
#   scripts/setup-azure-alerts.sh --app influnet-dev             # preview, changes nothing
#   scripts/setup-azure-alerts.sh --app influnet-dev --apply     # create or update
#   scripts/setup-azure-alerts.sh --app influnet-dev --remove --apply
#   scripts/setup-azure-alerts.sh --app influnet-staging --apply --live
#
# Contacts come from your shell and are never committed (this repo is public):
#
#   ALERT_EMAILS       one or more addresses, comma separated
#   ALERT_TEAMS_EMAIL  the Teams channel's own address
#                      (channel > ... > Get email address). Treat it as a secret:
#                      anyone who has it can post in the channel.
#   ALERT_PHONES       optional, for SMS and calls: 91:XXXXXXXXXX, comma separated
#
# With no contacts the rules are still created and Azure still records every
# alert; nobody is told. A re-run REPLACES the contact list, so always pass the
# full set. New email addresses must be confirmed with a passcode Azure sends
# (within 30 minutes), including the Teams one, whose passcode arrives as a post
# in the channel.
#
# What each alert means and what to do: docs/operations/RUNBOOK.md.
set -euo pipefail

RG="influnet-rg"
APP=""
APPLY=0
REMOVE=0
LIVE=0
WATCHDOG=0

while [ $# -gt 0 ]; do
  case "$1" in
    --app) APP="${2:-}"; shift 2 ;;
    --apply) APPLY=1; shift ;;
    --remove) REMOVE=1; shift ;;
    --live) LIVE=1; shift ;;
    # Only once the app version that writes these lines is deployed: the "went
    # quiet" rule would otherwise fire for ever.
    --with-watchdog) WATCHDOG=1; shift ;;
    -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

case "$APP" in
  influnet-dev) TAG="dev" ;;
  influnet-staging) TAG="live" ;;
  *) echo "Pass --app influnet-dev or --app influnet-staging (staging is the live app)." >&2; exit 2 ;;
esac

if [ "$TAG" = "live" ] && [ "$APPLY" = 1 ] && [ "$LIVE" = 0 ]; then
  echo "influnet-staging serves real users. Add --live to confirm." >&2
  exit 2
fi

CRITICAL="influnet-$TAG-critical"
WARNING="influnet-$TAG-warning"

# Prints the command; runs it only with --apply. Contacts are never printed.
run() {
  local label="$1"; shift
  if [ "$APPLY" = 0 ]; then
    echo "  would run: $label"
    return
  fi
  "$@" --only-show-errors -o none
  echo "  done: $label"
}

if [ "$REMOVE" = 1 ]; then
  echo "Removing the $TAG alert rules and contact groups"
  for r in 5xx-critical 5xx-warning memory-high; do
    run "delete rule $TAG-$r" az monitor metrics alert delete -g "$RG" -n "$TAG-$r"
  done
  for r in provider-refused still-failing server-crashed watchdog-critical watchdog-warning watchdog-silent; do
    if [ "$APPLY" = 1 ] && ! az monitor scheduled-query show -g "$RG" -n "$TAG-$r" -o none 2>/dev/null; then
      continue
    fi
    run "delete rule $TAG-$r" az monitor scheduled-query delete -g "$RG" -n "$TAG-$r" --yes
  done
  for g in "$CRITICAL" "$WARNING"; do
    if [ "$APPLY" = 1 ] && ! az monitor action-group show -g "$RG" -n "$g" -o none 2>/dev/null; then
      continue
    fi
    run "delete contact group $g" az monitor action-group delete -g "$RG" -n "$g"
  done
  exit 0
fi

APP_ID="$(az containerapp show -g "$RG" -n "$APP" --query id -o tsv)"
LOCATION="$(az containerapp show -g "$RG" -n "$APP" --query location -o tsv)"
ENV_ID="$(az containerapp show -g "$RG" -n "$APP" --query properties.environmentId -o tsv)"
CUSTOMER_ID="$(az containerapp env show --ids "$ENV_ID" \
  --query properties.appLogsConfiguration.logAnalyticsConfiguration.customerId -o tsv)"
WORKSPACE_ID="$(az monitor log-analytics workspace list -g "$RG" \
  --query "[?customerId=='$CUSTOMER_ID'].id | [0]" -o tsv)"
[ -n "$WORKSPACE_ID" ] || { echo "Could not find the log workspace for $APP." >&2; exit 1; }

# ── Contacts ────────────────────────────────────────────────────────────────

CONTACTS=()
i=0
IFS=',' read -r -a emails <<< "${ALERT_EMAILS:-}"
for e in ${emails[@]+"${emails[@]}"}; do
  e="$(echo "$e" | tr -d '[:space:]')"
  [ -n "$e" ] || continue
  i=$((i + 1))
  CONTACTS+=(--action email "mail-$i" "$e" usecommonalertschema)
done
if [ -n "${ALERT_TEAMS_EMAIL:-}" ]; then
  CONTACTS+=(--action email teams-channel "$ALERT_TEAMS_EMAIL" usecommonalertschema)
fi

SMS=()
VOICE=()
n=0
IFS=',' read -r -a phones <<< "${ALERT_PHONES:-}"
for p in ${phones[@]+"${phones[@]}"}; do
  p="$(echo "$p" | tr -d '[:space:]')"
  [ -n "$p" ] || continue
  case "$p" in
    *:*) ;;
    *) echo "ALERT_PHONES must look like 91:XXXXXXXXXX" >&2; exit 2 ;;
  esac
  n=$((n + 1))
  SMS+=(--action sms "sms-$n" "${p%%:*}" "${p#*:}")
  VOICE+=(--action voice "call-$n" "${p%%:*}" "${p#*:}")
done

echo "Alerts for $APP ($TAG)"
echo "  contacts: $i email, $([ -n "${ALERT_TEAMS_EMAIL:-}" ] && echo 1 || echo 0) Teams channel, $n phone"

TO_CRITICAL=()
TO_WARNING=()
LOG_TO_CRITICAL=()
LOG_TO_WARNING=()
if [ $((${#CONTACTS[@]} + ${#SMS[@]})) -gt 0 ]; then
  # Only critical rings a phone.
  run "contact group $CRITICAL" az monitor action-group create -g "$RG" -n "$CRITICAL" \
    --short-name "infl-$TAG-C" ${CONTACTS[@]+"${CONTACTS[@]}"} ${SMS[@]+"${SMS[@]}"} ${VOICE[@]+"${VOICE[@]}"}
  run "contact group $WARNING" az monitor action-group create -g "$RG" -n "$WARNING" \
    --short-name "infl-$TAG-W" ${CONTACTS[@]+"${CONTACTS[@]}"} ${SMS[@]+"${SMS[@]}"}
  GROUPS_BASE="${APP_ID%%/providers/*}/providers/microsoft.insights/actionGroups"
  TO_CRITICAL=(--action "$GROUPS_BASE/$CRITICAL")
  TO_WARNING=(--action "$GROUPS_BASE/$WARNING")
  LOG_TO_CRITICAL=(--action-groups "$GROUPS_BASE/$CRITICAL")
  LOG_TO_WARNING=(--action-groups "$GROUPS_BASE/$WARNING")
else
  echo "  no contacts given: alerts will only show in Azure's own alert list"
fi

# ── Failed requests (free) ──────────────────────────────────────────────────
#
# The limits come from 88 days of live traffic: 20 in five minutes was crossed
# seven minutes into the 28 December 2026 outage and on one other night.

metric_rule() { # name, limit, severity, description, action...
  local name="$1" over="$2" sev="$3" text="$4"; shift 4
  run "rule $name (more than $over failed requests in 5 min)" \
    az monitor metrics alert create -g "$RG" -n "$name" --scopes "$APP_ID" \
    --condition "total Requests > $over where statusCodeCategory includes 5xx" \
    --window-size 5m --evaluation-frequency 1m --severity "$sev" \
    --description "$text" "$@"
}

metric_rule "$TAG-5xx-critical" 19 0 \
  "$APP: 20 or more requests failed in 5 minutes. Runbook: Alerts." ${TO_CRITICAL[@]+"${TO_CRITICAL[@]}"}
metric_rule "$TAG-5xx-warning" 9 2 \
  "$APP: 10 or more requests failed in 5 minutes. Runbook: Alerts." ${TO_WARNING[@]+"${TO_WARNING[@]}"}

# On 30 December 2026 live ran out of memory twice, each time after half a day of
# slow growth. 450 MB was passed 3 and 12 hours before, and on no normal day.
run "rule $TAG-memory-high (over 450 MB)" \
  az monitor metrics alert create -g "$RG" -n "$TAG-memory-high" --scopes "$APP_ID" \
  --condition "max WorkingSetBytes > 450000000" \
  --window-size 15m --evaluation-frequency 5m --severity 2 \
  --description "$APP: memory is high and may run out in hours. Runbook: Alerts." ${TO_WARNING[@]+"${TO_WARNING[@]}"}

# ── Log lines ($1.50 a month each at 5 minutes, $3 at 1 minute) ─────────────
#
# A query that sets `Problem` gets one alert per problem, and the message names
# it. That adds about $0.15 a month for each kind of problem seen.

LOGS="ContainerAppConsoleLogs_CL | where ContainerAppName_s == '$APP' and Log_s startswith '{' | extend j = parse_json(Log_s) | extend msg = tostring(j.msg)"

log_rule() { # name, condition, query, window, every, severity, description, extra...
  local name="$1" cond="$2" query="$3" window="$4" every="$5" sev="$6" text="$7"; shift 7
  run "rule $name" az monitor scheduled-query create -g "$RG" -n "$name" \
    --location "$LOCATION" --scopes "$WORKSPACE_ID" \
    --condition "count 'Lines' $cond" --condition-query Lines="$query" \
    --window-size "$window" --evaluation-frequency "$every" --severity "$sev" \
    --description "$text" "$@"
}

EACH="> 0 where Problem includes *"

log_rule "$TAG-provider-refused" "$EACH" \
  "$LOGS | where msg in ('[apify] key refused', '[circuit] opened') | extend Problem = iff(msg == '[circuit] opened', strcat(tostring(j.vendor), ' keeps failing'), strcat('Instagram checks: the ', tostring(j.key), ' Apify account refused us (', tostring(j.kind), ')'))" \
  5m 5m 2 "$APP: an outside service is refusing us. Runbook: Alerts." \
  --auto-mitigate true ${LOG_TO_WARNING[@]+"${LOG_TO_WARNING[@]}"}

# Repeats while the trouble lasts: one missed message must not be the only one.
log_rule "$TAG-still-failing" "> 19" \
  "$LOGS | where tostring(j.level) == 'error' or msg has 'provider error'" \
  15m 5m 0 "$APP: still failing. Repeats every 15 minutes until it stops. Runbook: Alerts." \
  --auto-mitigate false --mute-actions-duration PT15M ${LOG_TO_CRITICAL[@]+"${LOG_TO_CRITICAL[@]}"}

# The server process ended by itself. A normal release or scale-down is not one:
# in 30 days of live this matched the two real crashes and nothing else.
log_rule "$TAG-server-crashed" "> 0" \
  "ContainerAppSystemLogs_CL | where ContainerAppName_s == '$APP' and Reason_s == 'ContainerTerminated' and Log_s has 'ProcessExited'" \
  10m 5m 0 "$APP: the server crashed and restarted. Runbook: Alerts." \
  --auto-mitigate true ${LOG_TO_CRITICAL[@]+"${LOG_TO_CRITICAL[@]}"}

if [ "$WATCHDOG" = 1 ]; then
  log_rule "$TAG-watchdog-critical" "$EACH" \
    "$LOGS | where msg == '[alert]' and tostring(j.severity) == 'critical' | extend Problem = tostring(j.text)" \
    5m 1m 0 "$APP: the every-minute check found a critical problem. Runbook: Alerts." \
    --auto-mitigate false --mute-actions-duration PT15M ${LOG_TO_CRITICAL[@]+"${LOG_TO_CRITICAL[@]}"}
  # One message when a warning starts and one when it clears. These can stay true
  # for days, so repeating them would teach people to ignore the channel.
  log_rule "$TAG-watchdog-warning" "$EACH" \
    "$LOGS | where msg == '[alert]' and tostring(j.severity) == 'warning' | extend Problem = tostring(j.text)" \
    5m 5m 2 "$APP: the every-minute check found something to look at. Runbook: Alerts." \
    --auto-mitigate true ${LOG_TO_WARNING[@]+"${LOG_TO_WARNING[@]}"}
  # An app that is allowed to sleep goes quiet every night, so this would cry wolf.
  if [ "$(az containerapp show -g "$RG" -n "$APP" --query properties.template.scale.minReplicas -o tsv)" -ge 1 ] 2>/dev/null; then
    log_rule "$TAG-watchdog-silent" "< 1" \
      "$LOGS | where msg == '[watchdog] ok'" \
      10m 5m 1 "$APP: the every-minute check has stopped running. Runbook: Alerts." \
      --auto-mitigate true ${LOG_TO_CRITICAL[@]+"${LOG_TO_CRITICAL[@]}"}
  else
    echo "  skipped: $TAG-watchdog-silent ($APP sleeps when nobody uses it)"
  fi
fi

if [ "$APPLY" = 0 ]; then
  echo "Preview only. Add --apply to do it."
fi
