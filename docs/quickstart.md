# Quick start

This is for a machine that is always on, with Docker and Compose. It is built and used on Linux.
No such machine? Use the [portable version](portable.md) on your own computer.

## First a look, with a made-up athlete

```bash
tools/demo/start.sh
```

Open <http://localhost:3010>. The demo has its own database and does not touch a real set-up on the same machine. It needs Python 3 for the
demo data. The coach stays quiet until you enter a Claude API key. Remove it all with `tools/demo/start.sh down`.

## Your own data

1. Create the passwords and the data folder, and start:

    ```bash
    ./setup.sh
    docker compose up -d --build
    ```

2. Open <http://localhost:3001>. Is Docker on another machine? The port listens only on that machine itself, so use an SSH tunnel for now:
   `ssh -L 3001:localhost:3001 <machine>`.
3. Go to **Crawlers → Garmin Connect → Connect** and sign in. Garmin may ask for a code. Your password is used once and not stored.
4. The first sync starts. Recent days come first and then it goes back through your whole history. Requests are spaced out to be kind to
   Garmin, so years of data can take many hours. It goes on by itself, also after a restart.

## And then

- Turn on [sign-in](admin/authentication.md) before you publish the address.
- Connect [Withings](admin/sources.md#withings) for weight.
- Enter a Claude API key for [the coach](use/coach.md).
- Connect [ChatGPT or Claude](use/assistants.md).
- Arrange a [backup](admin/backup.md).
