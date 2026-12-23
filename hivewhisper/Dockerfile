# Abbild der Home-Assistant-App. Bauen aus dem Hauptordner: docker build -f hivewhisper/Dockerfile .
FROM debian:trixie-slim AS whisper
# Fester, geprüfter Stand wie in pi-server/whisper-installieren.sh – beide gemeinsam ändern
ARG WHISPER_VERSION=v1.9.6
ARG WHISPER_COMMIT=96ec4d9823e9d0211944172da35f9f29134af990
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates cmake build-essential
RUN git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$WHISPER_VERSION" \
      https://github.com/ggml-org/whisper.cpp.git /quelle \
  && test "$(git -C /quelle rev-parse HEAD)" = "$WHISPER_COMMIT"
# Eine Fassung je Prozessorgeneration, whisper-cli sucht sich beim Start die passende aus
RUN cmake -S /quelle -B /bau -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DGGML_NATIVE=OFF \
      -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
      -DCMAKE_BUILD_RPATH_USE_ORIGIN=ON \
  && cmake --build /bau -j"$(nproc)" \
  && mkdir -p /fertig && cp -P /bau/bin/whisper-cli /fertig/ \
  && find /bau -name '*.so*' -exec cp -P {} /fertig/ \;

FROM tailscale/tailscale:v1.106.6 AS tailscale

FROM debian:trixie-slim
# Feste Kontonummern: die Dateien in /data behalten nach einem Update ihren Besitzer
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ffmpeg ca-certificates tzdata libgomp1 \
  && rm -rf /var/lib/apt/lists/* \
  && for k in imker:880 tailscale:881; do \
       groupadd --system --gid "${k#*:}" "${k%:*}" \
       && useradd --system --uid "${k#*:}" --gid "${k#*:}" --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "${k%:*}"; \
     done
COPY --from=tailscale /usr/local/bin/tailscale /usr/local/bin/tailscaled /usr/local/bin/
COPY --from=whisper /fertig /opt/whisper.cpp/bin
COPY pi-server/server.py /opt/imker-app/server.py
COPY imker-app /opt/imker-app/imker-app
COPY hivewhisper/start.py hivewhisper/seite.html /opt/imker-app/
RUN chmod -R u=rwX,go=rX /opt/imker-app
ENV LD_LIBRARY_PATH=/opt/whisper.cpp/bin
LABEL org.opencontainers.image.source="https://github.com/T3flon/hivewhisper" \
      org.opencontainers.image.description="HiveWhisper als Home-Assistant-App" \
      org.opencontainers.image.licenses="MIT" \
      io.hass.type="app"
CMD ["python3", "-I", "/opt/imker-app/start.py"]
