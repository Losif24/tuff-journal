# API de Tuff Journal (Render o cualquier sitio con Docker).
# Debian y no Alpine: el cliente de Turso trae su binario para glibc.

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY tsconfig.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# /data: réplica embebida si hay disco (en Render gratis no hay: va directo a Turso).
RUN mkdir -p /data
EXPOSE 8080
CMD ["node", "dist/main.js"]
