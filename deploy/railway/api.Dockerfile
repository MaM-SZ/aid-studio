FROM maven:3.9.11-eclipse-temurin-17 AS build
WORKDIR /src
COPY pom.xml ./
COPY aid-admin/ aid-admin/
COPY aid-business/ aid-business/
COPY aid-consumer/ aid-consumer/
COPY aid-common/ aid-common/
COPY aid-interface/ aid-interface/
RUN mvn --batch-mode --no-transfer-progress clean package -DskipTests

FROM eclipse-temurin:17-jre-jammy
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/aid-admin/target/aid-admin.jar /app/aid-admin.jar
COPY deploy/railway/start-api.sh /app/start-api.sh
ENV PORT=8080 SERVER_PORT=8080 AID_PROFILE=/data/uploads \
    AID_FFMPEG_PATH=/usr/bin/ffmpeg AID_FFPROBE_PATH=/usr/bin/ffprobe LOG_PATH=/app/logs \
    SERVER_FORWARD_HEADERS_STRATEGY=native SERVER_TOMCAT_REMOTEIP_PORT_HEADER=X-Forwarded-Port \
    CANVAS_PUBLICATION_STORAGE_ROOT=/data/uploads-private/canvas-publication \
    JAVA_TOOL_OPTIONS="-Xms128m -Xmx640m -XX:+ExitOnOutOfMemoryError" ROCKETMQ_ENABLED=false
EXPOSE 8080
CMD ["sh", "/app/start-api.sh"]
