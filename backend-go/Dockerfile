# Stage 1 - Build
FROM golang:1.22-alpine AS build
WORKDIR /app
# Install ca-certificates in build stage so they're available to copy
RUN apk add --no-cache ca-certificates
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o server .

# Stage 2 - Run
FROM python:3.11-slim
WORKDIR /app

# Install system dependencies required for WeasyPrint
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpango-1.0-0 \
    libharfbuzz0b \
    libpangoft2-1.0-0 \
    libpangocairo-1.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Copy CA certificates from Alpine build stage (ensures Go crypto/tls can verify MongoDB Atlas TLS)
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt

# Install weasyprint and pypdf (fallback PDF text extractor)
RUN pip install --no-cache-dir weasyprint pypdf

# Copy Go binary
COPY --from=build /app/server .

# Copy python pdf scripts to both local app path and legacy ec2 path
RUN mkdir -p /app/scripts /home/ec2-user/scripts
COPY scripts/html_to_pdf.py /app/scripts/html_to_pdf.py
COPY scripts/html_to_pdf.py /home/ec2-user/scripts/html_to_pdf.py
COPY scripts/extract_pdf_text.py /app/scripts/extract_pdf_text.py
COPY scripts/extract_pdf_text.py /home/ec2-user/scripts/extract_pdf_text.py

EXPOSE 8080
CMD ["./server"]

