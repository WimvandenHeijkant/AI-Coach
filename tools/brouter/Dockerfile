# BRouter, the route planner on OpenStreetMap data (MIT licence): the official release, pinned by checksum.
# It runs without internet access; the maps service puts the map data in /segments4.
FROM eclipse-temurin:17-jre-jammy AS get
ARG VERSION=1.7.9
ARG SHA256=5f8ea4acc72d791589cbd7453c472df12ab955e2ad42e6ac84339ed883ce7987
ADD --checksum=sha256:${SHA256} https://github.com/abrensch/brouter/releases/download/v${VERSION}/brouter-${VERSION}.zip /brouter.zip
COPY profiles.sh /profiles.sh
RUN apt-get update -qq && apt-get install -qq -y --no-install-recommends unzip > /dev/null \
    && unzip -q /brouter.zip -d /x && mv /x/brouter-${VERSION}/brouter-${VERSION}-all.jar /brouter.jar \
    && mv /x/brouter-${VERSION}/profiles2 /profiles2 && sh /profiles.sh /profiles2

FROM eclipse-temurin:17-jre-jammy
COPY --from=get /brouter.jar /app/brouter.jar
COPY --from=get /profiles2 /app/profiles2
RUN useradd --uid 1000 --no-create-home brouter && mkdir -p /segments4 /tmp/custom && chown brouter /segments4 /tmp/custom
USER brouter
EXPOSE 17777
# segments, profiles, custom profiles (not used), port, threads, address
CMD ["sh", "-c", "exec java -Xmx${MEMORY:-192M} -DmaxRunningTime=60 -cp /app/brouter.jar btools.server.RouteServer /segments4 /app/profiles2 /tmp/custom 17777 ${THREADS:-2} 0.0.0.0"]
