# Build context: app/ (the GUI and the API go into one image)
FROM node:24-slim AS ui
WORKDIR /ui
COPY ui/package*.json ./
RUN npm ci
COPY ui/ ./
RUN npm run build

FROM node:24-slim
WORKDIR /app
COPY api/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY api/src ./src
COPY --from=ui /ui/dist ./public
RUN install -d -o node -g node -m 700 /data/secrets /data/files
USER node
EXPOSE 3001
HEALTHCHECK --interval=5s --timeout=3s --retries=30 \
  CMD node -e "fetch('http://localhost:3001/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "src/index.js"]
