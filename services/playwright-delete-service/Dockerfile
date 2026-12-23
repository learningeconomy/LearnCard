FROM oven/bun:1.5.0

WORKDIR /app

COPY package.json ./

RUN bun install

COPY . .

EXPOSE 3100

CMD ["bun", "run", "dev"]
