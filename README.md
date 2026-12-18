# Jarvis

An AI butler with a real phone number. You text Jarvis on iMessage, you call
Jarvis, and Jarvis calls you. It is one number, one agent and one memory.

Built with [Mastra](https://mastra.ai), [Photon 2.0](https://photon.codes/docs/beta)
(the phone number), [LiveKit](https://livekit.io) (the voice) and
[Composio](https://composio.dev) (calendar, email, GitHub).

## How it works

```
   Kristian's iPhone                                   any phone
        │  iMessage                                        │  call
        └───────────────►  the Photon number  ◄────────────┘
                              │           ▲ │
                   WebSocket  │   SIP/TLS │ │ SIP/TLS
                              ▼           │ ▼
 ┌──────────────────────────────┐   ┌──────────────────────────────────┐
 │ Mastra server    `pnpm dev`  │   │ LiveKit Cloud                    │
 │                              │   │  inbound trunk → dispatch rule   │
 │  Jarvis on iMessage          │   │  outbound trunk → Photon         │
 │  workflows:                  │   └───────────────┬──────────────────┘
 │   textSir                    │                   │ agent "mastra-voice"
 │   callSir ───────────────────┼── dial ──►        ▼
 │   callWhenBuildFinishes      │   ┌──────────────────────────────────┐
 │   morningBrief (8am, cron)   │   │ Voice worker    `pnpm voice`     │
 │                              │◄──┤  Kristian's number → Jarvis      │
 └──────────────┬───────────────┘   │  anyone else → the secretary     │
                │         start a   └───────────────┬──────────────────┘
                │         workflow                  │
                ▼                                   ▼
        ┌───────────────────────────────────────────────────┐
        │ jarvis.db: one memory, keyed by the phone number  │
        └───────────────────────────────────────────────────┘
```

**The shared memory.** Mastra memory belongs to a `resourceId`. On iMessage it
is the sender's phone number (`resolveResourceId` in
[src/mastra/agents/jarvis.ts](src/mastra/agents/jarvis.ts)). On a call it is the
caller's phone number, which LiveKit puts on the SIP participant as
`sip.phoneNumber` ([src/mastra/voice-worker.ts](src/mastra/voice-worker.ts)).
Both go through the same `normalizePhone()`, so `+371 2000 0000` in a text and
`sip:+37120000000@…` on a call are the same person. Working memory is scoped to
the resource, so a fact from a text is there on the next call.

**Two processes.** The Mastra server handles texts, workflows and the schedule.
The voice worker handles calls. They load the same code and open the same
database. `pnpm voice` sets `VOICE_WORKER=1`, which turns off the iMessage
listener and the workflows in the worker, so nothing runs twice.

**Work that outlives a call.** The worker's process for a call ends when the
call ends. So during a call Jarvis does not fix the deploy: the `textSir` tool
starts a workflow on the Mastra server, Jarvis hangs up, and the server texts
the result.

## The code

| File | What it does |
| - | - |
| [src/mastra/index.ts](src/mastra/index.ts) | The Mastra instance: agents, workflows, database. |
| [src/mastra/agents/jarvis.ts](src/mastra/agents/jarvis.ts) | Jarvis: persona, memory, tools, the iMessage channel. |
| [src/mastra/agents/secretary.ts](src/mastra/agents/secretary.ts) | Jarvis for strangers: can only take a message. |
| [src/mastra/voice-worker.ts](src/mastra/voice-worker.ts) | The LiveKit worker: who is calling, greeting, filler, hang-up. |
| [src/mastra/call.ts](src/mastra/call.ts) | Jarvis dials Kristian through the Photon trunk. |
| [src/mastra/workflows.ts](src/mastra/workflows.ts) | Text Kristian, call Kristian, the 8am brief, the build watcher. |
| [src/mastra/tools/handoff.ts](src/mastra/tools/handoff.ts) | Tools that start those workflows on the server. |
| [src/mastra/tools/composio.ts](src/mastra/tools/composio.ts) | Calendar, email and GitHub tools. |
| [src/mastra/phone.ts](src/mastra/phone.ts) | `normalizePhone()` and the owner check. |
| [scripts/scene.ts](scripts/scene.ts) | Triggers the scenes where Jarvis makes the first move. |
| [Dockerfile](Dockerfile), [scripts/start.sh](scripts/start.sh) | The deployed Jarvis: both processes in one container. |

## Setup

You need Node 22.13 or later, pnpm, and the GitHub CLI (`gh`) for the staged repo.

```sh
pnpm install
cp .env.example .env     # then fill it in, step by step below
pnpm voice:setup         # downloads the turn-detection model, once
```

### 1. Photon 2.0: the phone number

Use the **Beta (2.0)** dashboard at [app.beta.photon.codes](https://app.beta.photon.codes).
Do not use a Photon Stable (1.0, spectrum-ts) account, package or key.

1. Sign up, then create a project (**New project → Start from scratch**).
2. Open **API keys**. Copy the project ID (`pho_prj_…`) into `PHOTON_PROJECT_ID`.
   Create a key with `project:read` and `project:write` and copy it
   (`pho_sk_…`, shown once) into `PHOTON_API_KEY`.
3. Open **iMessage** and get a **dedicated line**. A shared line cannot take
   calls. Photon's plans page lists dedicated lines on the Business plan at
   $250 per line per month.
4. Write the number down. It goes into LiveKit twice (step 2).

### 2. LiveKit Cloud: the voice

Create a project at [cloud.livekit.io](https://cloud.livekit.io). From
**Settings → API keys**, fill in `LIVEKIT_URL` (`wss://…livekit.cloud`),
`LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. Speech-to-text and text-to-speech
run on LiveKit Inference and are billed to this project, so there are no other
voice keys.

These steps follow Photon's guide
[Connect Photon to LiveKit with SIP](https://photon.codes/docs/beta/cookbooks/voice/livekit).

**Shortcut.** With `PHOTON_NUMBER` in `.env`, [scripts/livekit-setup.ts](scripts/livekit-setup.ts)
does the LiveKit side for you: `pnpm livekit:setup inbound` replaces steps 1–2
and prints the username and password for step 3, and
`PHOTON_SIP_USERNAME=… PHOTON_SIP_PASSWORD=… pnpm livekit:setup outbound`
replaces steps 5–6.

**Calls to Jarvis**

1. **Telephony → SIP trunks → Create new trunk → Inbound.** Open the JSON
   editor and use this, with a username and password you make up:

   ```json
   {
     "name": "Photon inbound",
     "numbers": ["+1YOUR_PHOTON_NUMBER"],
     "authUsername": "photon-livekit",
     "authPassword": "A_STRONG_PASSWORD",
     "mediaEncryption": "SIP_MEDIA_ENCRYPT_ALLOW"
   }
   ```

2. **Telephony → Dispatch rules → Create new dispatch rule.**

   | Field | Value |
   | - | - |
   | Rule type | **Individual** (one room per call) |
   | Room prefix | `call-` |
   | Inbound routing | **Trunks** → the inbound trunk from step 1 |
   | Agent dispatch → Agent name | `mastra-voice` (must match `agentName` in the voice worker) |

   The worker runs on your Mac, not on LiveKit. If the form will not accept the
   agent name, start `pnpm voice` first, or put this in the rule's JSON editor:
   `"roomConfig": { "agents": [{ "agentName": "mastra-voice" }] }`.

3. In Photon, open **Voice**. If there is no profile, **Set up default → SIP →
   Create profile**. Under **Inbound calls → Enable inbound**:

   | Field | Value |
   | - | - |
   | SIP address | `sips:YOUR_PROJECT.sip.livekit.cloud` (the SIP URI on LiveKit's SIP trunks page) |
   | Transport | **TLS** |
   | SIP username / password | the `authUsername` / `authPassword` from step 1 |

**Calls from Jarvis**

4. In the same Photon Voice profile, **Outbound calls → SHA-256 → Enable
   outbound**. Save the password (shown once) and copy the username.
5. In LiveKit, **Telephony → SIP trunks → Create new trunk → Outbound.**

   | Field | Value |
   | - | - |
   | Address | `sip.photon.codes:5061` (use the value shown in your Photon profile) |
   | Transport | **TLS** |
   | Numbers | your Photon number (this is the caller ID) |
   | Media encryption | **Media encryption enabled** |
   | Username / Password | from step 4 |

6. Copy the trunk ID (`ST_…`) into `LIVEKIT_SIP_OUTBOUND_TRUNK_ID`.

### 3. The rest of `.env`

- `OWNER_PHONE`: your own mobile number, with `+` and country code. It must be
  the number your iPhone sends iMessages from (**Settings → Apps → Messages →
  Send & Receive**). An Apple Account email is a different sender.
- `ANTHROPIC_API_KEY`: from [console.anthropic.com](https://console.anthropic.com).
- `DATABASE_URL`: leave as it is. It must be an absolute path, because two
  processes open the same file.

### 4. Composio: calendar, email, GitHub

Put a project API key from [composio.dev](https://composio.dev) into
`COMPOSIO_API_KEY`. It starts with `ak_` and must be a full-access key: a scoped
key without "Tool execution" loads the tools but every call fails. Then:

```sh
pnpm composio:connect
```

It prints a sign-in link for Google Calendar, Gmail and GitHub, one at a time.
Or ask Jarvis: "text me the links to connect my accounts". He creates the links
himself (`connectionLinks` in `tools/composio.ts`) and texts them to you.

### 5. The staged repo for the deploy scene

```sh
../jarvis-deploy-demo/setup.sh
```

This creates a small GitHub repo with a "Deploy" workflow and one commit that
breaks it. Copy the `DEMO_REPO=…` line it prints into `.env`. See
[../jarvis-deploy-demo/README.md](../jarvis-deploy-demo/README.md).

### 6. On your iPhone

1. Save the Photon number as a contact named **Jarvis**.
2. Text Jarvis once ("Hello"). This creates the iMessage thread that Jarvis
   later texts into by itself. Until you do, `textSir` fails with
   `No iMessage chat with … yet`.

## Run it

Two terminals:

```sh
pnpm dev      # the Mastra server and Studio, on http://localhost:4747
pnpm voice    # the voice worker
```

Start `pnpm dev` first. Keep both running while you record.

Restart `pnpm voice` before each recording session, and after the Mac has
slept. A worker left running for days can lose its turn-detection process.
Jarvis then says his first line and never answers, and the log shows
`ERR_IPC_CHANNEL_CLOSED`.

Checks:

```sh
pnpm typecheck
pnpm test       # phone normalisation and the shared-memory test
pnpm build
```

## Deploy it

Jarvis also runs on Railway, so he answers when the Mac is closed. It is one
container that runs both processes ([scripts/start.sh](scripts/start.sh)),
with the database on a volume at `/data`.

```sh
railway up                # build the Dockerfile and deploy this folder
railway logs              # what Jarvis is doing
railway ssh               # a shell inside the container
railway down              # stop Jarvis in the cloud
```

Set up once (already done for the `jarvis` project):

```sh
railway init --name jarvis && railway add --service jarvis
railway service link jarvis && railway volume add --mount-path /data
railway variable set DATABASE_URL=file:/data/jarvis.db OWNER_PHONE=... # and the rest of .env
```

- **Only one Jarvis at a time.** The Mac and Railway share one phone number.
  If both run, both answer your texts. Before `pnpm dev` on the Mac, run
  `railway down`. To bring the cloud Jarvis back, `railway up`.
- **The cloud Jarvis has his own memory.** It started as a copy of
  `jarvis.db` from 14 December. After that the two files go their own way.
- **No public address.** The Mastra server has no login, so the service has
  no domain. Don't add one. The scripts that talk to the server run inside
  the container: `pnpm scene:cloud cold-open` instead of `pnpm scene cold-open`.
- **Changed `.env`?** Set the same value with `railway variable set`.
- **Cost.** About 3 GB of memory while idle. At Railway's $10 per GB per
  month that is roughly $1 a day. Most of it is the voice worker's
  turn-detection model.

## The scenes

| # | Scene | How to trigger it |
| - | - | - |
| 1 | **Cold open.** Jarvis calls: "Sir, this morning's deploy failed. Want me to take a look?" You say yes, Jarvis hangs up, and a minute later texts the pull request. Reply "Merge it": Jarvis merges, watches the deploy and calls back when it is green. | `../jarvis-deploy-demo/reset.sh`, then `pnpm scene cold-open` |
| 2 | **Text Jarvis.** | Text the number: "What's on my calendar tomorrow?", "Did the last deploy pass?" |
| 3 | **Call Jarvis.** Greeting, "One moment, sir" while a tool runs, and Jarvis hangs up. | Call the number. Ask "Did the last deploy pass?" to hear "One moment, sir, checking the logs." Say "That will be all." |
| 4a | **"Call me when the build finishes."** | Say or text it, then start a build: merge Jarvis's pull request. Without the LLM: `pnpm scene build`. |
| 4b | **The 8am morning brief.** | Runs by itself at 08:00 Europe/Riga while `pnpm dev` is up. To record it now: `pnpm scene morning-brief`. Jarvis reads the calendar, email and deploy before he dials, so the phone rings about 15 seconds after you start it and he answers at once. |
| 4c | **iPhone Call Screening.** | Delete the Jarvis contact and set **Settings → Apps → Phone → Screen Unknown Callers** to **Ask Reason for Calling**. Then `pnpm scene morning-brief`. Jarvis tells the screener who is calling and waits. |
| 5 | **The secretary.** A stranger is screened, leaves a message, and you get it as a text. | Call the number from any other phone. Afterwards call Jarvis yourself and ask "Any messages?" |
| 6 | **The memory test.** | Text: "Remember that my flight to Berlin is on Friday at 7am." Later, call: "When is my flight?" |

`pnpm scene text "…"` makes Jarvis do any job in the background and text you the result.

**Only one phone?** A hidden number does not get through (the line rejects it). Run
`pnpm scene stranger` and, for the next 10 minutes, a call from your own number gets the
secretary. `pnpm scene stranger off` ends it early. Calls Jarvis places still reach the real Jarvis.

Each scene, in the code:

- **Cold open:** `scripts/scene.ts` starts the `callSir` workflow → `call.ts`
  dials you and sends Jarvis into the room → you say yes → the `textSir` tool
  starts the `textSir` workflow on the server → `endCall` → the server runs
  Jarvis on your iMessage thread with the GitHub tools → the reply is posted to
  the chat.
- **Secretary:** the worker's `agent` resolver compares the caller's number with
  `OWNER_PHONE`. Anyone else gets `secretary`, whose only tools are
  `takeMessage` and `endCall`. The message is relayed with tools switched off
  (`untrusted: true`), so a caller's words cannot make Jarvis do anything.
- **Memory:** nothing to trigger. It is the `resourceId`.

## Good to know

- **The staged repo.** The deploy that fails is real GitHub Actions on a real
  repo, and Jarvis really reads the logs and opens a pull request. The repo
  itself is staged: a tiny app with a planted one-line typo, so the scene works
  the same on every take. Say so in the video.
- **Jarvis only texts with you.** Texts from other numbers are ignored. Other
  people can call and leave a message.
- **Jarvis asks first** before sending an email or changing your calendar, and
  never pushes to `main`. This is in the prompt, not enforced in code.
- **Calling out.** Jarvis is dispatched after you pick up, so expect a second
  or two before the first line. Don't redial right after a declined call:
  carriers can label the number as spam.
- **Port 4747.** Not Mastra's default 4111, so another Mastra project on this
  Mac can't get in the way. If you change it, set `MASTRA_URL` too.
- **The server will not start without `PHOTON_PROJECT_ID` and `PHOTON_API_KEY`.**
  The Photon adapter checks them at startup.
- **The voice.** `deepgram/aura-2:draco`, a stock British voice from LiveKit
  Inference. It is not a clone of anyone.
- **Private `DEMO_REPO`.** Set `GITHUB_TOKEN` in `.env` (`gh auth token` prints
  one), or the build watcher can't see the runs.
- **Two warnings at worker start are harmless:** "dev mode is deprecated" and
  "the text-based LiveKit turn detector is deprecated". Both still work in the
  installed versions.
