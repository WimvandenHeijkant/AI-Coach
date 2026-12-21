# Portable version

AI Coach on your own computer, without Docker or a server. One folder holds everything it needs: nothing is installed.

## Start

Download the file for your computer from the **Releases** page of this project on GitHub, and unpack it.

| | File | Start with |
|---|---|---|
| Windows 10 or 11 | `ai-coach-windows.zip` | double-click `Start AI Coach.cmd` |
| Mac with an Apple chip | `ai-coach-mac.tar.gz` | `./start.sh` in Terminal |
| Linux (x64) | `ai-coach-linux.tar.gz` | `./start.sh` |

Your browser opens <http://localhost:3001>. Go to **Crawlers → Garmin Connect → Connect** and sign in. Close the window, or press Ctrl+C in it, to stop.

**First a look, with a made-up athlete?** Start `Demo.cmd`, or `./start.sh --demo`. It opens <http://localhost:3010> and keeps its data apart from yours.

The programs are not signed, so your computer may warn you the first time:

- **Windows**: choose **More info → Run anyway**.
- **Mac**: in Terminal, in the unpacked folder, run `xattr -dr com.apple.quarantine .` once.

## What is different

| | Portable | [Docker](https://docs.docker.com/get-started/) on a server |
|---|---|---|
| New data comes in | only while it is running | always |
| Open it on your phone | no, only on this computer | yes, with sign-in |
| Ask ChatGPT or Claude about your data | no, they cannot reach your computer | yes |
| The coach inside the app, with a Claude API key | yes, while it is running | yes |

There is no sign-in: anyone who uses your account on this computer can open it. It uses about 500 MB of memory.

The first sync goes back through your whole history and can take many hours. You can stop at any moment; it goes on where it was.

## Your data

| | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\AI Coach` |
| Mac | `~/Library/Application Support/AI Coach` |
| Linux | `~/.local/share/AI Coach` |

The demo uses `AI Coach demo` next to it. These folders also hold your Garmin session and your Claude API key, so treat a copy as you would a password.

- **Backup**: stop AI Coach and copy the folder.
- **Update**: stop AI Coach, unpack the new version and start that one. It finds your data by itself.
- **Remove**: delete the unpacked folder and the data folder.

Data does not move between the portable version and the Docker version: the new one copies your history from Garmin again.

## Options

Put these after `./start.sh`, or after `"Start AI Coach.cmd"` in a Command Prompt.

| Option | |
|---|---|
| `--port 3005` | another address, when 3001 is in use |
| `--data "D:\AI Coach"` | another data folder. Not one that OneDrive or iCloud synchronises: that can damage the database |
| `--no-browser` | do not open the browser |
| `--demo` | the made-up athlete |
