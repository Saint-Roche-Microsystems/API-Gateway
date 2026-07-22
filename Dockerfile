# --- Stage 1: build ---
FROM node:22-alpine AS build
WORKDIR /app

# Instala dependencias (incluye devDeps para poder compilar TypeScript).
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# --- Stage 2: runtime ---
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# Solo dependencias de producción.
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Artefactos compilados desde el stage de build.
COPY --from=build /app/dist ./dist

EXPOSE 3000
CMD ["node", "dist/main"]
