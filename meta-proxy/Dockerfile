FROM golang:1.24-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/meta-proxy ./cmd/meta-proxy

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
WORKDIR /app
COPY --from=builder /out/meta-proxy /app/meta-proxy
VOLUME ["/app/data"]
EXPOSE 8080
ENTRYPOINT ["/app/meta-proxy", "-config", "/app/config.yaml"]
