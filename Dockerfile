# Jarvis in one container: the Mastra server and the voice worker, side by side,
# sharing one database file on a volume.
FROM node:22-slim

# The LiveKit SDK reads the system certificates, which the slim image leaves out.
RUN apt-get update -qq && apt-get install --no-install-recommends -y ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@11

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# The voice models, so the first call does not wait for a download.
RUN pnpm exec livekit-agents download-files

COPY . .
RUN pnpm build

CMD ["./scripts/start.sh"]
