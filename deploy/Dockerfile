FROM rust:1-bookworm AS build
WORKDIR /src
COPY server/ .
RUN cargo build --release --locked
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* && useradd --system --uid 10001 svara
COPY --from=build /src/target/release/svara-server /usr/local/bin/
USER 10001
ENV SVARA_LISTEN=0.0.0.0:8080
ENTRYPOINT ["svara-server"]
