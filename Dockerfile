FROM maven:3.9.11-eclipse-temurin-17 AS backend
WORKDIR /src
COPY pom.xml ./
COPY aid-admin/ aid-admin/
COPY aid-business/ aid-business/
COPY aid-common/ aid-common/
COPY aid-consumer/ aid-consumer/
COPY aid-interface/ aid-interface/
RUN mvn --batch-mode --no-transfer-progress clean package -DskipTests

FROM node:22.22.0-bookworm-slim AS node
RUN npm install --global npm@10.9.4

FROM node AS web
WORKDIR /src/frontend/web
COPY frontend/web/package.json frontend/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/web/ ./
RUN NODE_OPTIONS=--max-old-space-size=4096 npm run generate

FROM node AS admin
WORKDIR /src/frontend/admin
COPY frontend/admin/package.json frontend/admin/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/admin/ ./
RUN VITE_APP_CONTEXT_PATH=/admin/ npm run build

FROM eclipse-temurin:17-jre-jammy
RUN apt-get update && apt-get install -y --no-install-recommends nginx supervisor ffmpeg fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=backend /src/aid-admin/target/aid-admin.jar /app/aid-admin.jar
COPY --from=web /src/frontend/web/dist/public/ /var/www/aid/
COPY --from=admin /src/frontend/admin/dist/ /var/www/aid/admin/
COPY deploy/nginx/public.conf.template /app/public.conf.template
COPY deploy/railway/nginx.conf /etc/nginx/conf.d/aid.conf
COPY deploy/railway/supervisor.conf /app/supervisor.conf
RUN rm -f /etc/nginx/sites-enabled/default && \
    sed -e 's|${NGINX_BACKEND_ORIGIN}|http://127.0.0.1:8080|g' \
    -e 's|${NGINX_MAX_BODY_MB}|256|g' \
    -e 's|${NGINX_CONNECT_TIMEOUT_SECONDS}|10|g' \
    -e 's|${NGINX_READ_TIMEOUT_SECONDS}|300|g' \
    -e 's|${NGINX_TLS_DIRECTIVES}||g' \
    -e 's|${NGINX_EXTRA_DIRECTIVES}||g' \
    -e 's|X-Forwarded-Proto \$scheme|X-Forwarded-Proto $aid_scheme|g' \
    -e 's|X-Forwarded-Port \$aid_realtime_port|X-Forwarded-Port $aid_port|g' \
    /app/public.conf.template > /etc/nginx/aid-public.inc && nginx -t
ENV PORT=8000 AID_PROFILE=/data/uploads AID_FFMPEG_PATH=/usr/bin/ffmpeg AID_FFPROBE_PATH=/usr/bin/ffprobe \
    LOG_PATH=/app/logs SERVER_FORWARD_HEADERS_STRATEGY=native SERVER_TOMCAT_REMOTEIP_PORT_HEADER=X-Forwarded-Port \
    CANVAS_PUBLICATION_STORAGE_ROOT=/data/uploads-private/canvas-publication \
    JAVA_TOOL_OPTIONS="-Xms128m -Xmx640m -XX:+ExitOnOutOfMemoryError" ROCKETMQ_ENABLED=false
EXPOSE 8000
CMD ["/usr/bin/supervisord", "-n", "-c", "/app/supervisor.conf"]
