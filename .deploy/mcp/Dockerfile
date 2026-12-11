# Ever Jobs MCP server — standalone image for the internal k8s deployment (Streamable-HTTP mode).
# The MCP (apps/mcp) is a self-contained Node app (no @ever-jobs/* imports) that calls the Ever
# Jobs REST API over HTTP, so it builds independently of the rest of the monorepo.
# ── Build ──────────────────────────────────────────────
FROM node:26.14.0-alpine AS builder
WORKDIR /app
# apps/mcp/tsconfig.json extends ../../tsconfig.base.json — provide it at the repo-root path.
COPY tsconfig.base.json ./tsconfig.base.json
COPY package.json package-lock.json ./
COPY apps/mcp/package.json ./apps/mcp/package.json
RUN npm ci --workspace @ever-jobs/mcp --include-workspace-root=false --ignore-scripts
WORKDIR /app/apps/mcp
COPY apps/mcp/tsconfig.json ./tsconfig.json
COPY apps/mcp/src ./src
RUN npm run build
RUN npm prune --omit=dev --omit=optional --workspace @ever-jobs/mcp --include-workspace-root=false

# ── Runtime ────────────────────────────────────────────
FROM node:26.14.0-alpine AS runtime
WORKDIR /app/apps/mcp
RUN apk add --no-cache curl tini
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/apps/mcp/node_modules ./node_modules
COPY --from=builder /app/apps/mcp/dist ./dist
COPY --from=builder /app/apps/mcp/package.json ./package.json
# MCP_HTTP_TOKEN comes at run time as a secret. Never set it here.
ENV NODE_ENV=production \
    MCP_TRANSPORT=http \
    MCP_HTTP_HOST=0.0.0.0 \
    PORT=3002
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3002/health || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]
