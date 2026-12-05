FROM cgr.dev/chainguard/minio@sha256:7cba7a29c46ea160cf4680fec4071732fb46837c2ef403bd322cd8ed8a7c2589 AS minio
FROM alpine:3.23
COPY --from=minio /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=minio /usr/bin/minio /usr/local/bin/minio
RUN mkdir /data && chown 65534:65534 /data
USER 65534:65534
ENTRYPOINT ["minio", "server", "/data"]
