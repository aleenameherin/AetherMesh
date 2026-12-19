# Multi-stage Docker build for AetherMesh Frontend (Render Web Service)
FROM node:22-alpine AS builder

WORKDIR /app

# Install dependencies
COPY package.json package-lock.json* ./
RUN npm ci

# Copy source
COPY . .

# Render passes Environment Variables as Docker build args automatically
ARG VITE_SNS_WEBHOOK_URL=""
ARG VITE_SNS_INSTRUCTION_WEBHOOK_URL=""
ARG VITE_SNS_APPROVAL_WEBHOOK_URL=""
ARG VITE_SNS_HEALTH_WEBHOOK_URL=""
ARG VITE_SNS_AUTH_TYPE="bearer"
ARG VITE_SNS_API_KEY=""
ARG VITE_SNS_AUTH_HEADER="Authorization"
ARG VITE_SNS_HTTP_METHOD="POST"
ARG VITE_SNS_TIMEOUT_SECONDS="90"
ARG VITE_SNS_EXECUTION_MODE="auto"
ARG VITE_SNS_SOURCE_ID="aethermesh-frontend"
ARG VITE_SNS_CUSTOM_HEADERS="{}"
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""

ENV VITE_SNS_WEBHOOK_URL=$VITE_SNS_WEBHOOK_URL \
    VITE_SNS_INSTRUCTION_WEBHOOK_URL=$VITE_SNS_INSTRUCTION_WEBHOOK_URL \
    VITE_SNS_APPROVAL_WEBHOOK_URL=$VITE_SNS_APPROVAL_WEBHOOK_URL \
    VITE_SNS_HEALTH_WEBHOOK_URL=$VITE_SNS_HEALTH_WEBHOOK_URL \
    VITE_SNS_AUTH_TYPE=$VITE_SNS_AUTH_TYPE \
    VITE_SNS_API_KEY=$VITE_SNS_API_KEY \
    VITE_SNS_AUTH_HEADER=$VITE_SNS_AUTH_HEADER \
    VITE_SNS_HTTP_METHOD=$VITE_SNS_HTTP_METHOD \
    VITE_SNS_TIMEOUT_SECONDS=$VITE_SNS_TIMEOUT_SECONDS \
    VITE_SNS_EXECUTION_MODE=$VITE_SNS_EXECUTION_MODE \
    VITE_SNS_SOURCE_ID=$VITE_SNS_SOURCE_ID \
    VITE_SNS_CUSTOM_HEADERS=$VITE_SNS_CUSTOM_HEADERS \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY

RUN npm run build

# Stage 2: Serve static bundle with Nginx bound to Render's $PORT
FROM nginx:1.27-alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf.template /etc/nginx/templates/default.conf.template

ENV PORT=8080
EXPOSE 8080

CMD ["/bin/sh", "-c", "envsubst '${PORT}' < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf && nginx -g 'daemon off;'"]
