# forge's web app: builds app/ with Vite, then runs plugin/scripts/ui.mjs, which serves it and the API.
# Built from the repository root; started by `forge ui` through app/compose.yaml, which mounts the user's home at the same path.
FROM node:22-alpine AS app
WORKDIR /forge/app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /forge
COPY . .
COPY --from=app /forge/app/dist ./app/dist
ENV FORGE_UI_HOST=0.0.0.0
ENTRYPOINT ["node", "/forge/plugin/scripts/ui.mjs"]
