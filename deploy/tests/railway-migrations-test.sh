#!/usr/bin/env bash
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
mysql_image=${AID_MYSQL_TEST_IMAGE:-mysql:5.7.44}
api_image=${AID_RAILWAY_MIGRATION_TEST_IMAGE:-aid-railway-api-runtime:local}
arch=$(docker image inspect --format '{{.Architecture}}' "$mysql_image")
docker image inspect "$api_image" >/dev/null
name="aid-railway-migrations-$$"
work=$(mktemp -d)
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
mkdir "$work/sql"
cp "$repo/sql/v3.0.4.sql" "$work/sql/"
cat > "$work/sql/v3.0.5.sql" <<'SQL'
CREATE TABLE fixture_applied (id INT PRIMARY KEY);
DO SLEEP(2);
INSERT INTO fixture_applied VALUES (1);
SQL
printf 'INVALID SQL;\n' > "$work/sql/aid-init.sql"
printf 'INVALID SQL;\n' > "$work/sql/v3.0.3.sql"

docker network create "$name" >/dev/null
docker run -d --name "$name" --network "$name" --platform "linux/$arch" \
  -e MYSQL_ROOT_PASSWORD=fixture-password -e MYSQL_ROOT_HOST=% -e MYSQL_DATABASE=aid "$mysql_image" >/dev/null
query() {
  docker exec -e MYSQL_PWD=fixture-password "$name" mysql --user=root --host=127.0.0.1 --batch --skip-column-names aid -e "$1"
}
migrate() {
  docker run --rm --network "$name" -e DB_HOST="$name" -e DB_USERNAME=root \
    -e DB_PASSWORD=fixture-password "$@" --entrypoint /app/aid-db-migrate "$api_image"
}
for attempt in {1..60}; do
  if query 'SELECT 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
query 'SELECT 1' >/dev/null
# Production already has the v3.0.4 table from a manual migration.
docker exec -i -e MYSQL_PWD=fixture-password "$name" mysql --user=root aid < "$repo/sql/v3.0.4.sql"
migrate
[[ $(query "SELECT status FROM aid_schema_history WHERE script_name='v3.0.4.sql'") == SUCCESS ]]
fixture_mount="$work/sql:/app/sql:ro"
migrate -v "$fixture_mount" > "$work/first.log" 2>&1 &
first=$!
migrate -v "$fixture_mount" > "$work/second.log" 2>&1 &
second=$!
result=0
wait "$first" || result=1
wait "$second" || result=1
if [[ $result -ne 0 ]]; then
  cat "$work/first.log" "$work/second.log" >&2
  exit 1
fi
[[ $(query 'SELECT COUNT(*) FROM fixture_applied') == 1 ]]
[[ $(query "SELECT COUNT(*) FROM aid_schema_history WHERE status='SUCCESS'") == 2 ]]

# A failed version blocks the next one. After repair, only pending versions run.
printf 'INVALID SQL;\n' > "$work/sql/v3.0.6.sql"
printf 'INSERT INTO fixture_applied VALUES (3);\n' > "$work/sql/v3.0.7.sql"
if migrate -v "$fixture_mount"; then
  echo 'Expected the pre-deploy command to fail when migration fails' >&2
  exit 1
fi
[[ $(query "SELECT status FROM aid_schema_history WHERE script_name='v3.0.6.sql'") == FAILED ]]
[[ $(query 'SELECT COUNT(*) FROM fixture_applied') == 1 ]]
printf 'INSERT INTO fixture_applied VALUES (2);\n' > "$work/sql/v3.0.6.sql"
migrate -v "$fixture_mount"
[[ $(query 'SELECT COUNT(*) FROM fixture_applied') == 3 ]]
[[ $(query "SELECT COUNT(*) FROM aid_schema_history WHERE status='SUCCESS'") == 4 ]]
echo 'Railway migration tests passed'
