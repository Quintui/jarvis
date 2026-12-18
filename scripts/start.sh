#!/bin/bash
# Production: both Jarvis processes in one container.
pnpm start &        # the Mastra server: iMessage, tools, workflows, the 8am call
pnpm voice:start &  # the voice worker: answers and places phone calls

# If either one stops, stop the container. The host then restarts both.
wait -n
exit 1
