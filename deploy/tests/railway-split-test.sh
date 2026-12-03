#!/usr/bin/env bash
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
cd "$repo"
for service in web admin api; do
  if [[ ! -f deploy/railway/$service.Dockerfile ]]; then
    echo "Missing independent Railway image for $service" >&2
    exit 1
  fi
done

# Run the real Nginx configs with a fixture API and static build outputs.
image=${AID_NGINX_TEST_IMAGE:-nginx:1.28-alpine}
network="aid-railway-test-$$"
work=$(mktemp -d)
cleanup() {
  docker rm -f "$network-web" "$network-admin" "$network-api" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/web/_next" "$work/admin/admin/static" "$work/templates"
printf 'creative frontend\n' > "$work/web/index.html"
printf 'admin frontend\n' > "$work/admin/admin/index.html"
printf 'admin js\n' > "$work/admin/admin/static/app.js"
cat > "$work/api.conf" <<'CONF'
server {
    listen 8080;
    # Tomcat rejects upstream hostnames containing underscores.
    if ($http_host ~ _) { return 400; }
    location = /captchaImage { return 200 "api ready"; }
    location = /seo/public/page { return 200 "seo $http_x_aid_public_path"; }
    location / { return 200 "$request_method $request_uri $http_x_forwarded_proto $http_x_forwarded_port $http_upgrade"; }
}
CONF
sh deploy/railway/render-public-config.sh deploy/nginx/public.conf.template > "$work/aid-public.inc"
cp deploy/railway/web.conf.template "$work/templates/default.conf.template"
docker network create "$network" >/dev/null
docker run -d --name "$network-api" --network "$network" --network-alias aid-api \
  -v "$work/api.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
docker run -d --name "$network-admin" --network "$network" --network-alias aid-admin \
  -v "$repo/deploy/railway/admin.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$work/admin:/var/www/aid:ro" "$image" >/dev/null
docker run -d --name "$network-web" --network "$network" -p 127.0.0.1::8000 \
  -e NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 -e AID_API_HOST=aid-api -e AID_ADMIN_HOST=aid-admin \
  -v "$work/templates:/etc/nginx/templates:ro" -v "$work/aid-public.inc:/etc/nginx/aid-public.inc:ro" \
  -v "$work/web:/var/www/aid:ro" "$image" >/dev/null
url="http://$(docker port "$network-web" 8000/tcp)"
for attempt in {1..20}; do
  if curl -fsS "$url/" >/dev/null 2>&1; then break; fi
  sleep 1
done
assert_body() {
  local expected=$1
  shift
  local body
  body=$(curl -fsS "$@")
  if [[ "$body" != "$expected" ]]; then
    printf 'Expected <%s>, got <%s>\n' "$expected" "$body" >&2
    exit 1
  fi
}
assert_body 'api ready' "$url/healthz"
assert_body 'creative frontend' "$url/"
assert_body 'admin frontend' "$url/admin/"
assert_body 'admin frontend' "$url/admin/system/user"
assert_body 'admin js' "$url/admin/static/app.js"
assert_body 'POST /auth/login https 443 ' -X POST -H 'X-Forwarded-Proto: https' "$url/aid/auth/login"
assert_body 'POST /login https 443 ' -X POST -H 'X-Forwarded-Proto: https' "$url/prod-api/login"
assert_body 'GET /ws/test https 443 websocket' -H 'X-Forwarded-Proto: https' -H 'Upgrade: websocket' "$url/aid/ws/test"
assert_body 'seo /public-post?x=1' "$url/public-post?x=1"
echo 'Railway split-service routing passed'
