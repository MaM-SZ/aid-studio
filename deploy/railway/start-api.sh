#!/bin/sh
set -eu

if [ -n "${RAILWAY_ENVIRONMENT_ID:-}" ] && [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" != /data ]; then
    echo 'Mount the existing AID application volume at /data before starting the API.' >&2
    exit 1
fi
exec java -jar /app/aid-admin.jar
