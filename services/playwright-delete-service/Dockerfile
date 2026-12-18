FROM oven/bun:1.4.5

WORKDIR /app

COPY package.json ./

RUN bun install

COPY . .

EXPOSE 3100

CMD ["bun", "run", "dev"]
