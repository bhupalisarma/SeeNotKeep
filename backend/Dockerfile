# syntax=docker/dockerfile:1

# ---- Build: compile with the Maven wrapper on a Java 21 JDK ----
FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /src
COPY mvnw pom.xml ./
COPY .mvn .mvn
# Resolve dependencies in their own layer so code changes don't re-download them.
RUN chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src src
# Tests run locally / in CI (./mvnw verify); skipped here to keep Render builds fast.
RUN ./mvnw -B -q -DskipTests package && cp target/app.jar /app.jar

# ---- Run: Java 21 JRE only, non-root ----
FROM eclipse-temurin:21-jre-alpine
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build /app.jar app.jar
USER app

# Sized for a 512 MB instance (Render free tier). Measured under load (8 x 5 MB uploads, 24
# concurrent opens): ~455 MB RSS with an in-memory test DB holding the blobs, less with Postgres.
#   heap 256 MB | metaspace ~75 MB (cap 128) | code cache 32 MB (C1 only) | symbols ~33 MB
# jdk.nio.maxCachedBufferSize stops the JDK caching multi-MB temporary direct buffers per thread.
# MALLOC_ARENA_MAX limits native allocator fragmentation.
# Override by setting JAVA_OPTS in the Render dashboard.
ENV MALLOC_ARENA_MAX=2
ENV JAVA_OPTS="-Xms64m -Xmx256m -XX:MaxMetaspaceSize=128m -XX:ReservedCodeCacheSize=32m -XX:TieredStopAtLevel=1 -Xss512k -XX:+UseSerialGC -XX:MaxDirectMemorySize=64m -Djdk.nio.maxCachedBufferSize=262144 -XX:+ExitOnOutOfMemoryError"
# Render sets PORT; the app reads it via server.port=${PORT:8080}.
ENV PORT=8080
EXPOSE 8080

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
