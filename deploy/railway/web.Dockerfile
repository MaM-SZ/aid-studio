FROM node:22.22.0-bookworm-slim AS build
WORKDIR /src/frontend/web
RUN npm install --global npm@10.9.4
COPY frontend/web/ ./
RUN npm ci --no-audit --no-fund
RUN NODE_OPTIONS=--max-old-space-size=4096 npm run generate

FROM nginx:1.28-alpine
ENV PORT=8000 NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    AID_API_HOST=aid-api.railway.internal AID_ADMIN_HOST=aid-admin.railway.internal
COPY --from=build /src/frontend/web/dist/public/ /var/www/aid/
COPY deploy/railway/web.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/railway/render-public-config.sh deploy/nginx/public.conf.template /tmp/
RUN sh /tmp/render-public-config.sh /tmp/public.conf.template > /etc/nginx/aid-public.inc && \
    rm /tmp/render-public-config.sh /tmp/public.conf.template
EXPOSE 8000
