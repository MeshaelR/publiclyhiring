# Publicly Hiring on your own server: serves the site and re-reads the career sites on a schedule.
# See "Running it at home" in README.md. The collected postings live in the volume mounted at /app/data.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production TZ=America/Toronto
RUN apk add --no-cache tzdata && chown node:node /app

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --chown=node:node . .
# Postings collected so far, if any were copied in with the code; a new volume starts with them.
RUN mkdir -p data && chown node:node data

USER node
EXPOSE 4173
HEALTHCHECK --interval=1m --timeout=5s --start-period=2m CMD wget -q -O /dev/null http://127.0.0.1:${PORT:-4173}/status.json || exit 1
CMD ["node", "scripts/homelab.ts"]
