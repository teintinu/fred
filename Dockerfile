FROM oven/bun:1.3.14

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json tsconfig.json ./
COPY src ./src
COPY public ./public
COPY .agents/skills ./.agents/skills

RUN bun build src/server.ts --target=bun --outfile=build/server.js

ENV NODE_ENV=production \
    PORT=17010 \
    DATA_DIR=/srv/fred/data

EXPOSE 17010
CMD ["bun", "build/server.js"]
