#!/bin/sh
set -eu
sed -e 's|${NGINX_BACKEND_ORIGIN}|http://aid-api-upstream|g' \
    -e 's|${NGINX_MAX_BODY_MB}|256|g' \
    -e 's|${NGINX_CONNECT_TIMEOUT_SECONDS}|10|g' \
    -e 's|${NGINX_READ_TIMEOUT_SECONDS}|300|g' \
    -e 's|${NGINX_TLS_DIRECTIVES}||g' \
    -e 's|${NGINX_EXTRA_DIRECTIVES}||g' \
    -e 's|X-Forwarded-Proto \$scheme;|X-Forwarded-Proto $aid_scheme;\n    proxy_set_header X-Forwarded-Port $aid_port;|g' \
    -e '/proxy_set_header X-Forwarded-Port \$aid_realtime_port;/d' \
    "$1"
