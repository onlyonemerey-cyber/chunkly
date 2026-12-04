# --- frontend ---
FROM node:24-alpine AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- backend ---
FROM golang:1-alpine AS api
ENV GOTOOLCHAIN=auto CGO_ENABLED=0
WORKDIR /src
COPY backend/go.mod backend/go.sum* ./
RUN go mod download
COPY backend/ ./
RUN go build -ldflags="-s -w" -o /chunkly .

# --- runtime ---
FROM alpine:3
RUN apk add --no-cache ca-certificates
WORKDIR /app
COPY --from=api /chunkly /app/chunkly
COPY --from=web /web/dist /app/dist
ENV CHUNKLY_STATIC=/app/dist
EXPOSE 8080
CMD ["/app/chunkly"]
