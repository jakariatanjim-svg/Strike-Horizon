<div align="center">

# 🎯 Strike Horizon

**A team-based 3D shooter for the browser and Android.**

[![Platform](https://img.shields.io/badge/platform-Android%20%7C%20Browser-f2c14e)](https://github.com/jakariatanjim-svg/Strike-Horizon/releases/latest)
[![Status](https://img.shields.io/badge/status-in%20development-9aa6b2)](#-roadmap)
[![3D](https://img.shields.io/badge/3D-Three.js-111827)](https://threejs.org)

</div>

> [!NOTE]
> Strike Horizon is still in development. The match itself is not playable yet. The current build has the lobby, parties, friends and a gun viewer.

## 🎮 What it is

Strike Horizon is a 3D shooter played in teams. Every model in the game is drawn in code, so there are no large art files to download. It runs in a modern browser, and the Android app is the main way to install it.

## ✨ Features

| Feature | Where to find it |
|---|---|
| 🔫 56 weapons across six big-gun types, pistols and knives | Gun viewer |
| 🪖 Party lobby for up to 10 players | Lobby, Party |
| 🔑 Invite by party code or from your friend list | Party, Friends |
| 🔄 Switch places with another player, if they accept | Party |
| 🪙 TAKA balance | Gun viewer |
| 🎙️ Voice chat with your team, with an **All** button to talk to everyone | Party |
| 🔇 Mute any player on your own device only | Party |
| ⏱️ Solo match in 3D with a timer, bots and loot boxes | Lobby, Solo match |
| 🏹 Training range with targets that fall when hit | Lobby, Training range |
| 📦 Crates that give a random weapon, paid in TAKA | Lobby, Open crate |
| 🤝 Trade TAKA and stash items with a friend, both must confirm | Friends, Trade |
| 💾 Save kept on your device, encrypted | Automatic |

<details>
<summary>📋 <b>Game modes</b></summary>

| Mode | Players | Teams | Party |
|---|---|---|---|
| Solo | 16, bots fill empty places | none | not allowed |
| Duo | up to 10 | 5 teams of 2 | yes |
| Squad | up to 8 | 2 teams of 4 | yes, up to 8 |
| Free-for-all | up to 10 | none | yes |

Teams are random when a match starts. Party members stay in the same lobby. Solo works offline and has no voice chat.

</details>

## 🗺️ Roadmap

Planned, not promised yet:

- 🗺️ A bigger map with more places to explore
- 🧟 Smarter bots
- 📅 Timed match events with real effects
- 🏆 Final crate contents and prices

## 📱 Get the game

> [!IMPORTANT]
> There is no release yet. When the first one is out, the Android app and the browser version will appear on the releases page:
> **[Latest release](https://github.com/jakariatanjim-svg/Strike-Horizon/releases/latest)**

> [!TIP]
> When Android asks, allow installs from this source in your settings. Then tap **Install**.

## 🧰 Requirements

- A recent browser with WebGL, WebRTC and WebCrypto support, such as Chrome, Edge, Firefox or Safari
- Internet access for online parties
- Android: a version that can install APK files from outside the store

## 🔒 Privacy

- No account or sign-in is needed.
- Your save and your friend list stay on your device. The save is encrypted with a key made on your device.
- Your friend code is a random id. Share it only with people you want to add.
- Voice chat connects players directly when it can. Voice is not recorded or stored.
- Online play uses a public messaging service, ntfy.sh, to pass short connection messages between players.
- Players connect directly to the host of their party when they can. When a direct connection fails, traffic goes through a public relay, which can see the IP addresses of the two ends.
- The host can see your IP address, because your connection is made to them.

## 📄 License

No license has been chosen yet. Until one is added, all rights are reserved by the author.

## 🙏 Credits

- [Three.js](https://threejs.org) for 3D rendering (MIT License)
- [ntfy.sh](https://ntfy.sh) for connection messages
- [Open Relay Project by Metered](https://www.metered.ca/tools/openrelay/) for the public relay
- Google's public STUN servers for connection checks
