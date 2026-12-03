FROM node:22.22.0-bookworm-slim AS build
WORKDIR /src/frontend/admin
RUN npm install --global npm@10.9.4
COPY frontend/admin/package.json frontend/admin/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/admin/ ./
RUN VITE_APP_CONTEXT_PATH=/admin/ npm run build

FROM nginx:1.28-alpine
ENV PORT=8000
COPY --from=build /src/frontend/admin/dist/ /var/www/aid/admin/
COPY deploy/railway/admin.conf /etc/nginx/conf.d/default.conf
RUN nginx -t
EXPOSE 8000
