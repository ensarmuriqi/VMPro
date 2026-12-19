FROM node:24-bookworm-slim
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
# Install dependencies in their own layer so code-only changes rebuild quickly.
COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force
COPY . .
RUN npm run build

EXPOSE 3000
CMD ["sh", "-ec", "./node_modules/.bin/prisma migrate deploy && npm run seed -- --demo && exec ./node_modules/.bin/next start --hostname 0.0.0.0"]
