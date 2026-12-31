#!/usr/bin/env bash
# Migration 280: many people take the last places of the Pro offer at the same
# instant, on real separate connections. Point PG* at a THROWAWAY database that has
# the migrations: this one commits. Usage: pro_year_offer_race.sh [people] [places]
set -euo pipefail
people=${1:-40}; places=${2:-7}
q() { psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }
q <<SQL
UPDATE public.pro_offer SET enabled = TRUE, max_customers = (SELECT paid + held FROM public.pro_offer_taken()) + $places, ends_at = NULL;
DROP TABLE IF EXISTS race; CREATE TABLE race AS SELECT g AS n, gen_random_uuid() AS id FROM generate_series(1, $people) g;
INSERT INTO auth.users (id, email) SELECT id, id || '@race.test' FROM race;
INSERT INTO public.profiles (id, email, name, role) SELECT id, id || '@race.test', 'Race ' || n, 'influencer' FROM race
ON CONFLICT (id) DO UPDATE SET role = 'influencer';
INSERT INTO public.subscription_requests (user_id) SELECT id FROM race WHERE n % 2 = 0;
SQL
before=$(q -c "SELECT paid + held FROM public.pro_offer_taken()")
start=$(q -c "SELECT now() + interval '3 seconds'")
# Half pay online, half ask the team: both take from the same places.
for n in $(seq 1 "$people"); do
  if (( n % 2 )); then act="SELECT public.record_pro_order('race_' || id, id, 99900, 'INR', 365, TRUE) FROM race WHERE n = $n"
  else act="SELECT public.claim_pro_offer(r.id) FROM public.subscription_requests r JOIN race ON race.id = r.user_id WHERE n = $n"; fi
  psql -X -q -At -c "SELECT pg_sleep_until('$start')" -c "$act" >/dev/null 2>&1 &
done
wait || true
took=$(( $(q -c "SELECT paid + held FROM public.pro_offer_taken()") - before ))
echo "$people people, $places places: $took got one"
[ "$took" -eq "$places" ]
