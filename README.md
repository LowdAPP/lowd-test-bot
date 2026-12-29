# lowd-test-bot

A small WhatsApp bot for an internal testing group. It collects bug reports and ideas, announces releases, and lets the owner talk to coding agents running in Maestri terminals from a phone. The bot speaks European Portuguese.

> It uses [Baileys](https://github.com/WhiskeySockets/Baileys), an unofficial WhatsApp Web client. The number can be banned: use a spare one, never your own.

## Who can do what

| Where | Who | What |
| --- | --- | --- |
| Test group | Anyone | `bug <app>: …`, `ideia <app>: …`, `lista`, `ajuda`, or mention the bot |
| Private chat | Owner only (`OWNER_ID`) | Project status, questions to terminals, voice notes |
| Private chat | Owner + PIN | Any request that could change something |

Every other chat is ignored.

## Safeguards, and their limits

- The PIN approves one request, expires after 5 minutes and locks for an hour after 3 wrong attempts. Only a scrypt hash is stored. It is handled before the AI step and is not accepted by voice.
- Text is typed only into a terminal showing an open Claude Code input box, never into a shell or an approval menu.
- Production deploys are refused, even with the PIN.
- Questions are sent with a read-only instruction. That is **an instruction to the agent, not a sandbox**: an agent running with write access could still ignore it.
- Voice notes are transcribed locally with whisper.cpp and deleted. The resulting text goes to Claude.

## Memory

Kept in SQLite (`data/memoria.db`, built into Node): recent conversation, terminal answers and announcements for 30 days, and facts until deleted. Owner commands: `lembra-te que …`, `o que sabes?`, `esquece o 3`. The private chat can see group facts and announcements; the group never sees private memory. Exchanges that mention credentials or contain an email address are replaced by a note.

## Setup

Requires macOS, Node 22.18+, the `claude` CLI and Maestri. Voice also needs `brew install ffmpeg whisper-cpp`.

```sh
npm install
cp .env.example .env                  # group name and owner id
cp config.example.json config.json    # people, apps, repositories
npm run pin                           # choose the PIN, in a real terminal
npm start                             # open http://127.0.0.1:4791 and scan the QR code
```

For voice, save [`ggml-large-v3-turbo-q5_0.bin`](https://huggingface.co/ggerganov/whisper.cpp/tree/main) in `data/modelo/`.

`.env`, `config.json` and `data/` (WhatsApp session, PIN hash, reports, memory) are git-ignored. Keep them that way: the session gives access to the WhatsApp account.

## Commands

```sh
npm run announce -- <app> "<text>"            # release notice to the group
npm run announce -- --pedido <app> "<text>"   # test request with steps
npm test
npm run check
```
