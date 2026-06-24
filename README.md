# Presentation WebRTC Chat

Small educational WebSocket and WebRTC demo app built with `uWebSockets.js`.

The project serves a browser chat UI, creates room links, lets two users exchange text messages, and supports a simple peer-to-peer video call flow.

## Features

- Create a shareable room link with `Create link`.
- Auto-join a room from a URL like `/?room=wlzb3k2h`.
- WebSocket-based room presence.
- Text messages between users in the same room.
- Incoming video call request with `Accept` and `Decline`.
- Peer-to-peer WebRTC video/audio call after acceptance.
- WebRTC signaling over the existing WebSocket connection.
- Browser console logging for WebRTC `offer`, `answer`, and ICE candidates.
- Local microphone mute/unmute during a video call.

## How It Works

The server keeps active WebSocket clients in memory and groups them by room.

The WebSocket server is used for:

- room join/leave notifications;
- text chat messages;
- video call request/accept/decline/end messages;
- WebRTC signaling messages: `offer`, `answer`, and ICE candidates.

The server does not process or relay audio/video streams. Media goes directly between browsers through `RTCPeerConnection`.

The client creates `RTCPeerConnection` with default public STUN servers:

```js
{
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}
```

## Requirements

- Node.js with ES module support.
- Browser with WebSocket, WebRTC, camera, and microphone support.

The app is intended for local educational use. `getUserMedia` works on `localhost`; when deploying to a real host, browsers require HTTPS for camera and microphone access.

## Install

```bash
npm install
```

## Run

```bash
node index.js
```

The server listens on:

```txt
http://localhost:9001/
```

## Text Chat Usage

1. Open `http://localhost:9001/`.
2. Click `Create link`.
3. Share or open the generated link in a second browser tab.
4. Wait until the header shows that the companion is online.
5. Type a message and press Enter or click Send.

## Video Call Usage

1. Open the same room in two browser tabs or two browsers.
2. Click the video call button in one tab.
3. The caller sees the video call panel.
4. The other user sees an incoming call panel.
5. Click `Accept` to start WebRTC negotiation, or `Decline` to reject the call.
6. Allow camera and microphone access when the browser asks.
7. Use the microphone button to mute or unmute your own microphone.
8. Use the red hangup button to end the call.

## Debugging WebRTC

Open the browser DevTools console to inspect:

- created offer;
- received offer;
- created answer;
- received answer;
- local ICE candidates;
- received ICE candidates.

These logs are intentionally visible for educational purposes.

## Limitations

- Rooms and clients are stored only in memory.
- Message history is not persisted.
- Video calls are designed for two participants in a room.
- Default public STUN servers are configured, but no TURN server is configured, so peer-to-peer media may fail across restrictive networks.
- `npm test` is currently a placeholder and does not run automated tests.
