FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY main.go ./
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -o /community-api .

FROM alpine:3.23
WORKDIR /app
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /community-api /usr/local/bin/community-api
COPY --chmod=644 config.yaml ./config.yaml
# Keep the seven browser-facing bucket URLs in the shared application config.
# Restrict the local compose origin and skip request details that can contain credentials.
RUN awk '/^  allow_origins:/ { print "  allow_origins: [\"http://127.0.0.1:3000\", \"http://localhost:3000\"]"; next } \
         { print } /^  skip_paths:/ { print "    - \"/api\"" }' config.yaml > config.local-stack.yaml
USER 65534:65534
ENTRYPOINT ["community-api"]
