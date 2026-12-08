FROM maven:3.9.11-eclipse-temurin-17 AS build
WORKDIR /src
COPY pom.xml ./
COPY aid-admin/ aid-admin/
COPY aid-business/ aid-business/
COPY aid-consumer/ aid-consumer/
COPY aid-common/ aid-common/
COPY aid-interface/ aid-interface/
# Railway cache mounts require the literal aid-api service ID.
RUN --mount=type=cache,id=s/0bc188be-d3ce-42f7-9f80-e5c7816cd38d-/root/.m2/repository,target=/root/.m2/repository,sharing=locked \
    printf 'Maven cached JARs before package: %s\n' "$(find /root/.m2/repository -type f -name '*.jar' | wc -l | tr -d '[:space:]')" && \
    printf '%s\n' \
        '<settings>' \
        '  <mirrors>' \
        '    <mirror>' \
        '      <id>central-only</id>' \
        '      <mirrorOf>*</mirrorOf>' \
        '      <url>https://repo.maven.apache.org/maven2</url>' \
        '    </mirror>' \
        '  </mirrors>' \
        '</settings>' > /tmp/aid-maven-central.xml && \
    mvn --settings /tmp/aid-maven-central.xml --batch-mode --no-transfer-progress clean package -DskipTests

FROM golang:1.22.12-bookworm AS migration-build
WORKDIR /src
COPY deploy/updater/go.mod ./
COPY deploy/updater/cmd/aid-db-migrate/ cmd/aid-db-migrate/
COPY deploy/updater/internal/config/ internal/config/
COPY deploy/updater/internal/dbexec/ internal/dbexec/
RUN CGO_ENABLED=0 go build -trimpath -o /out/aid-db-migrate ./cmd/aid-db-migrate

FROM eclipse-temurin:17-jre-jammy AS api-runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk mysql-client && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=migration-build /out/aid-db-migrate /app/aid-db-migrate
COPY sql/v*.sql /app/sql/

FROM api-runtime
COPY --from=build /src/aid-admin/target/aid-admin.jar /app/aid-admin.jar
COPY deploy/railway/start-api.sh /app/start-api.sh
ENV PORT=8080 SERVER_PORT=8080 AID_PROFILE=/data/uploads \
    AID_FFMPEG_PATH=/usr/bin/ffmpeg AID_FFPROBE_PATH=/usr/bin/ffprobe LOG_PATH=/app/logs \
    SERVER_FORWARD_HEADERS_STRATEGY=native SERVER_TOMCAT_REMOTEIP_PORT_HEADER=X-Forwarded-Port \
    CANVAS_PUBLICATION_STORAGE_ROOT=/data/uploads-private/canvas-publication \
    JAVA_TOOL_OPTIONS="-Xms128m -Xmx640m -XX:+ExitOnOutOfMemoryError" ROCKETMQ_ENABLED=false
EXPOSE 8080
CMD ["sh", "/app/start-api.sh"]
