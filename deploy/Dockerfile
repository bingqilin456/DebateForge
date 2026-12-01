FROM golang:1.27.1-trixie AS go-build
ENV CGO_ENABLED=0 GOTOOLCHAIN=local

FROM go-build AS app-build
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/cmd/server ./cmd/server
COPY backend/internal ./internal
RUN go build -mod=readonly -trimpath -o /out/server ./cmd/server

FROM go-build AS migrate-build
WORKDIR /src
COPY backend/tools/migrate/ ./
RUN go mod download && go build -mod=readonly -trimpath -o /out/migrate .

FROM alpine:3.24.4 AS go-runtime
# BYOK 需要容器内访问供应商 HTTPS 接口，时间戳也要按 UTC 落库与打日志。
RUN apk add --no-cache ca-certificates tzdata
USER 10001:10001
WORKDIR /opt/siyige

FROM go-runtime AS app
COPY --from=app-build /out/server /usr/local/bin/server
# 2C2G 主机的默认内存预算；编排层可用环境变量显式覆盖。
ENV GOMEMLIMIT=240MiB \
    GOGC=75
ENTRYPOINT ["/usr/local/bin/server"]

FROM go-runtime AS migrate
COPY --from=migrate-build /out/migrate /usr/local/bin/migrate
COPY backend/migrations/*.sql /opt/siyige/migrations/
ENTRYPOINT ["/usr/local/bin/migrate", "-env", "deploy", "-password-file", "/run/secrets/migrator_password", "-dir", "/opt/siyige/migrations"]

FROM node:24.11.1-bookworm-slim AS web-build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM nginx:1.30.6-alpine-slim AS edge
COPY --from=web-build /src/dist/ /usr/share/nginx/html/
COPY deploy/nginx/nginx.conf /etc/nginx/nginx.conf
COPY deploy/nginx/site.conf.template deploy/nginx/proxy.conf deploy/nginx/proxy-sse.conf /etc/nginx/siyige/
COPY deploy/nginx/entrypoint.sh /opt/siyige/entrypoint.sh
USER 101:101
ENTRYPOINT ["/bin/sh", "/opt/siyige/entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]

# 2C2G 生产边缘：Caddy 全自动 HTTPS，约 30MB 常驻内存。
# 保留上面的 nginx edge 目标，兼容既有 t07_nginx_test.go 的静态契约。
FROM caddy:2-alpine AS edge-caddy
COPY --from=web-build /src/dist/ /srv/
COPY deploy/caddy/Caddyfile /etc/caddy/Caddyfile
# 官方镜像默认 root 且没有 caddy 用户，这里显式创建最小权限账号。
# 命名卷第一次创建时会继承 /data、/config 的属主，因此运行期不需要再 chown。
RUN addgroup -S -g 10001 caddy \
    && adduser -S -D -H -u 10001 -G caddy caddy \
    && mkdir -p /data /config \
    && chown -R caddy:caddy /data /config \
    && chmod -R a+rX /srv
USER 10001:10001
EXPOSE 8080 8443 8443/udp
