"use strict";

// ===== DOM references =====
const chatLog = document.getElementById("chatLog");
const messageInput = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");
const callBtn = document.getElementById("callBtn");
const hangupBtn = document.getElementById("hangupBtn");
const createLinkBtn = document.getElementById("createLinkBtn");
const statusDot = document.getElementById("statusDot");
const chatStatus = document.getElementById("chatStatus");
const callPanel = document.getElementById("callPanel");
const callStatus = document.getElementById("callStatus");
const incomingCallPanel = document.getElementById("incomingCallPanel");
const acceptCallBtn = document.getElementById("acceptCallBtn");
const declineCallBtn = document.getElementById("declineCallBtn");
const muteMicBtn = document.getElementById("muteMicBtn");
const localVideo = document.getElementById("localVideo");
const remoteVideo = document.getElementById("remoteVideo");

// ===== Application state =====
let localStream = null;
let socket = null;
let roomId = null;
let myClientId = null;
let peerConnection = null;
let remoteClientId = null;
let isCaller = false;
let callAccepted = false;
let isMicrophoneMuted = false;
let pendingIceCandidates = [];

// ===== Constants =====
const MAX_MESSAGE_LENGTH = 1000;
const RTC_CONFIGURATION = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
    ],
};

// ===== DOM helpers =====
function setHeaderStatus(text, state) {
    chatStatus.textContent = text;
    statusDot.classList.remove("is-waiting", "is-offline");

    if (state === "waiting") {
        statusDot.classList.add("is-waiting");
    }

    if (state === "offline") {
        statusDot.classList.add("is-offline");
    }
}

function setCallStatus(text) {
    callStatus.textContent = text;
}

function showCallPanel(statusText) {
    callPanel.classList.add("is-open");
    callPanel.setAttribute("aria-hidden", "false");
    setCallStatus(statusText);
}

function hideCallPanel() {
    callPanel.classList.remove("is-open");
    callPanel.setAttribute("aria-hidden", "true");
}

function showIncomingCallPanel() {
    incomingCallPanel.classList.add("is-open");
    incomingCallPanel.setAttribute("aria-hidden", "false");
}

function hideIncomingCallPanel() {
    incomingCallPanel.classList.remove("is-open");
    incomingCallPanel.setAttribute("aria-hidden", "true");
}

function updateMicrophoneButton() {
    muteMicBtn.classList.toggle("is-muted", isMicrophoneMuted);
    muteMicBtn.setAttribute("aria-pressed", String(isMicrophoneMuted));
    muteMicBtn.setAttribute(
        "aria-label",
        isMicrophoneMuted ? "Unmute microphone" : "Mute microphone",
    );
    muteMicBtn.setAttribute(
        "title",
        isMicrophoneMuted ? "Unmute microphone" : "Mute microphone",
    );
}

// ===== Chat =====
function appendMessage(text, type) {
    /* 'out' | 'in' */
    const value = (text || "").trim();
    if (!value) return;

    const message = document.createElement("div");
    message.className = `message message--${type}`;

    const bubble = document.createElement("div");
    bubble.className = "message__bubble";
    // Intentionally unsafe: raw HTML rendering for XSS demonstration.
    bubble.innerHTML = value;

    message.appendChild(bubble);
    chatLog.appendChild(message);
    chatLog.scrollTop = chatLog.scrollHeight;
}

function setChatEnabled(enabled) {
    messageInput.disabled = !enabled;
    sendBtn.disabled = !enabled;
}

function getRoomFromUrl() {
    return new URLSearchParams(location.search).get("room");
}

function createRoomId() {
    return Math.random().toString(36).slice(2, 10);
}

function buildRoomUrl(room) {
    const url = new URL(location.href);
    url.searchParams.set("room", room);
    return url;
}

function sendMessage() {
    const text = messageInput.value.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!text || socket?.readyState !== WebSocket.OPEN) return;

    socket.send(
        JSON.stringify({
            type: "chat:message",
            text,
        }),
    );
    messageInput.value = "";
    messageInput.focus();
}

async function createChatLink() {
    const nextRoomId = createRoomId();
    const roomUrl = buildRoomUrl(nextRoomId);
    const link = roomUrl.toString();

    history.replaceState(null, "", `${roomUrl.pathname}${roomUrl.search}`);
    connectToRoom(nextRoomId);

    try {
        await navigator.clipboard.writeText(link);
        appendMessage(`Link copied: ${link}`, "in");
    } catch {
        appendMessage(`Chat link: ${link}`, "in");
    }
}

// ===== Video call =====
function canUseVideoCall() {
    return socket?.readyState === WebSocket.OPEN && myClientId;
}

function setMicrophoneMuted(muted) {
    isMicrophoneMuted = muted;

    if (localStream) {
        localStream.getAudioTracks().forEach((track) => {
            track.enabled = !muted;
        });
    }

    updateMicrophoneButton();
}

function toggleMicrophone() {
    setMicrophoneMuted(!isMicrophoneMuted);
}

function createPeerConnection() {
    if (peerConnection) return peerConnection;

    peerConnection = new RTCPeerConnection(RTC_CONFIGURATION);

    peerConnection.addEventListener("icecandidate", (event) => {
        if (!event.candidate) return;
        console.log("Local ICE candidate:", event.candidate);
        sendSignal("webrtc:ice-candidate", {
            candidate: event.candidate,
        });
    });

    peerConnection.addEventListener("track", (event) => {
        remoteVideo.srcObject = event.streams[0];
        setCallStatus("Connected");
    });

    peerConnection.addEventListener("connectionstatechange", () => {
        const state = peerConnection?.connectionState;

        if (state === "connected") {
            setCallStatus("Connected");
        }

        if (state === "failed") {
            setCallStatus("Connection failed");
            endCall(false);
        }
    });

    return peerConnection;
}

async function getLocalStream() {
    if (localStream) return localStream;

    localStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
    });
    setMicrophoneMuted(isMicrophoneMuted);
    localVideo.srcObject = localStream;
    return localStream;
}

function addLocalTracks() {
    if (!peerConnection || !localStream) return;

    localStream.getTracks().forEach((track) => {
        peerConnection.addTrack(track, localStream);
    });
}

async function addPendingIceCandidates() {
    if (!peerConnection?.remoteDescription) return;

    const candidates = pendingIceCandidates;
    pendingIceCandidates = [];

    for (const candidate of candidates) {
        await peerConnection.addIceCandidate(candidate);
    }
}

function stopLocalStream() {
    if (!localStream) return;

    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
}

function resetCallState() {
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }

    pendingIceCandidates = [];
    isCaller = false;
    callAccepted = false;
    setMicrophoneMuted(false);
    stopLocalStream();
    localVideo.srcObject = null;
    remoteVideo.srcObject = null;
}

async function preparePeerConnection() {
    createPeerConnection();
    await getLocalStream();
    addLocalTracks();
}

async function startOutgoingCall() {
    if (!canUseVideoCall()) {
        appendMessage(
            "Create or join a room before starting a video call.",
            "in",
        );
        return;
    }

    if (peerConnection) return;

    try {
        isCaller = true;
        showCallPanel("Calling...");
        await getLocalStream();
        sendSignal("call:request");
    } catch (err) {
        console.error(err);
        resetCallState();
        hideCallPanel();
        appendMessage("Camera or microphone access was denied.", "in");
    }
}

function showIncomingCallRequest(fromClientId) {
    if (peerConnection) {
        sendSignal("call:decline");
        return;
    }

    remoteClientId = fromClientId;
    showIncomingCallPanel();
}

async function acceptIncomingCall() {
    hideIncomingCallPanel();
    showCallPanel("Connecting...");

    try {
        isCaller = false;
        callAccepted = true;
        await preparePeerConnection();
        sendSignal("call:accept");
    } catch (err) {
        console.error(err);
        resetCallState();
        hideCallPanel();
        sendSignal("call:decline");
        appendMessage("Camera or microphone access was denied.", "in");
    }
}

function declineIncomingCall() {
    hideIncomingCallPanel();
    sendSignal("call:decline");
}

async function handleCallAccepted(data) {
    remoteClientId = data.clientId;
    setCallStatus("Connecting...");

    try {
        await preparePeerConnection();
        const offer = await peerConnection.createOffer();
        console.log("Created offer:", offer);
        await peerConnection.setLocalDescription(offer);
        console.log(
            "Local offer description:",
            peerConnection.localDescription,
        );
        sendSignal("webrtc:offer", {
            sdp: peerConnection.localDescription,
        });
    } catch (err) {
        console.error(err);
        endCall(true);
        appendMessage("Could not start the video call.", "in");
    }
}

async function handleOffer(data) {
    if (isCaller || !callAccepted) return;

    remoteClientId = data.clientId;
    showCallPanel("Connecting...");
    console.log("Received offer:", data.sdp);

    try {
        if (!peerConnection) {
            await preparePeerConnection();
        }

        await peerConnection.setRemoteDescription(data.sdp);
        await addPendingIceCandidates();

        const answer = await peerConnection.createAnswer();
        console.log("Created answer:", answer);
        await peerConnection.setLocalDescription(answer);
        console.log(
            "Local answer description:",
            peerConnection.localDescription,
        );
        sendSignal("webrtc:answer", {
            sdp: peerConnection.localDescription,
        });
    } catch (err) {
        console.error(err);
        endCall(true);
        appendMessage("Could not answer the video call.", "in");
    }
}

async function handleAnswer(data) {
    remoteClientId = data.clientId;
    console.log("Received answer:", data.sdp);

    if (!peerConnection) return;

    try {
        await peerConnection.setRemoteDescription(data.sdp);
        await addPendingIceCandidates();
    } catch (err) {
        console.error(err);
        endCall(true);
        appendMessage("Could not connect the video call.", "in");
    }
}

async function handleIceCandidate(data) {
    if (!data.candidate) return;

    console.log("Received ICE candidate:", data.candidate);
    const candidate = new RTCIceCandidate(data.candidate);

    if (!peerConnection?.remoteDescription) {
        pendingIceCandidates.push(candidate);
        return;
    }

    try {
        await peerConnection.addIceCandidate(candidate);
    } catch (err) {
        console.error(err);
    }
}

function endCall(sendEvent = true, statusText = "Call ended") {
    if (sendEvent) {
        sendSignal("call:end");
    }

    hideIncomingCallPanel();
    resetCallState();
    setCallStatus(statusText);
    hideCallPanel();
}

// ===== WebSocket =====
function buildWebSocketUrl(room) {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${location.host}/websocket/${encodeURIComponent(room)}`;
}

function sendSignal(type, payload = {}) {
    if (socket?.readyState !== WebSocket.OPEN) return;

    socket.send(
        JSON.stringify({
            type,
            ...payload,
        }),
    );
}

const messageHandlers = {
    ready(data) {
        myClientId = data.clientId;
        setChatEnabled(true);
        setHeaderStatus(
            data.participants > 1
                ? "Companion online"
                : "Waiting for companion",
            data.participants > 1 ? "online" : "waiting",
        );
        messageInput.focus();
    },

    "peer:join"(data) {
        remoteClientId = data.clientId;
        setHeaderStatus("Companion online", "online");
        appendMessage("Companion joined.", "in");
    },

    "peer:leave"(data) {
        if (data.clientId === remoteClientId) {
            remoteClientId = null;
            endCall(false);
        }

        setHeaderStatus(
            data.participants > 1
                ? "Companion online"
                : "Waiting for companion",
            data.participants > 1 ? "online" : "waiting",
        );
        appendMessage("Companion left.", "in");
    },

    "chat:message"(data) {
        const direction = data.clientId === myClientId ? "out" : "in";
        appendMessage(data.text, direction);
    },

    "call:request"(data) {
        showIncomingCallRequest(data.clientId);
    },

    "call:accept"(data) {
        handleCallAccepted(data);
    },

    "call:decline"() {
        endCall(false, "Call declined");
        appendMessage("Video call declined.", "in");
    },

    "call:end"() {
        endCall(false);
        appendMessage("Video call ended.", "in");
    },

    "call:error"(data) {
        endCall(false, data.message);
        appendMessage(data.message, "in");
    },

    "webrtc:offer"(data) {
        handleOffer(data);
    },

    "webrtc:answer"(data) {
        handleAnswer(data);
    },

    "webrtc:ice-candidate"(data) {
        handleIceCandidate(data);
    },
};

function handleServerMessage(data) {
    const handler = messageHandlers[data.type];
    if (!handler) return;

    handler(data);
}

function connectToRoom(room) {
    if (!room) return;

    if (
        socket &&
        roomId === room &&
        (socket.readyState === WebSocket.OPEN ||
            socket.readyState === WebSocket.CONNECTING)
    ) {
        return;
    }

    if (socket) {
        socket.close();
    }

    roomId = room;
    myClientId = null;
    setChatEnabled(false);
    setHeaderStatus("Connecting...", "waiting");

    const nextSocket = new WebSocket(buildWebSocketUrl(room));
    socket = nextSocket;

    nextSocket.addEventListener("open", () => {
        if (socket !== nextSocket) return;
        setHeaderStatus("Connected", "waiting");
    });

    nextSocket.addEventListener("message", (event) => {
        if (socket !== nextSocket) return;

        try {
            handleServerMessage(JSON.parse(event.data));
        } catch {
            appendMessage("Could not read a server message.", "in");
        }
    });

    nextSocket.addEventListener("error", () => {
        if (socket !== nextSocket) return;
        setHeaderStatus("Connection error", "offline");
    });

    nextSocket.addEventListener("close", () => {
        if (socket !== nextSocket) return;
        socket = null;
        myClientId = null;
        remoteClientId = null;
        endCall(false);
        setChatEnabled(false);
        setHeaderStatus("Disconnected", "offline");
    });
}

// ===== Event bindings =====
sendBtn.addEventListener("click", sendMessage);
messageInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        sendMessage();
    }
});
createLinkBtn.addEventListener("click", createChatLink);
callBtn.addEventListener("click", startOutgoingCall);
hangupBtn.addEventListener("click", () => endCall(true));
acceptCallBtn.addEventListener("click", acceptIncomingCall);
declineCallBtn.addEventListener("click", declineIncomingCall);
muteMicBtn.addEventListener("click", toggleMicrophone);

// ===== Startup =====
setHeaderStatus("Not connected", "offline");
updateMicrophoneButton();

const initialRoom = getRoomFromUrl();
if (initialRoom) {
    connectToRoom(initialRoom);
}
