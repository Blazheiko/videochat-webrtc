'use strict';

// ===== DOM =====
const chatLog = document.getElementById('chatLog');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const callBtn = document.getElementById('callBtn');
const hangupBtn = document.getElementById('hangupBtn');
const createLinkBtn = document.getElementById('createLinkBtn');
const statusDot = document.getElementById('statusDot');
const chatStatus = document.getElementById('chatStatus');
const callPanel = document.getElementById('callPanel');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');

let localStream = null;
let socket = null;
let roomId = null;
let myClientId = null;

const MAX_MESSAGE_LENGTH = 1000;

// ===== Сообщения =====
function appendMessage(text, type /* 'out' | 'in' */) {
  const value = (text || '').trim();
  if (!value) return;

  const message = document.createElement('div');
  message.className = `message message--${type}`;

  const bubble = document.createElement('div');
  bubble.className = 'message__bubble';
  bubble.textContent = value;

  message.appendChild(bubble);
  chatLog.appendChild(message);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function setChatEnabled(enabled) {
  messageInput.disabled = !enabled;
  sendBtn.disabled = !enabled;
}

function setHeaderStatus(text, state) {
  chatStatus.textContent = text;
  statusDot.classList.remove('is-waiting', 'is-offline');

  if (state === 'waiting') {
    statusDot.classList.add('is-waiting');
  }

  if (state === 'offline') {
    statusDot.classList.add('is-offline');
  }
}

function getRoomFromUrl() {
  return new URLSearchParams(location.search).get('room');
}

function createRoomId() {
  return Math.random().toString(36).slice(2, 10);
}

function buildRoomUrl(room) {
  const url = new URL(location.href);
  url.searchParams.set('room', room);
  return url;
}

function buildWebSocketUrl(room) {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/websocket/${encodeURIComponent(room)}`;
}

function handleServerMessage(data) {
  if (data.type === 'ready') {
    myClientId = data.clientId;
    setChatEnabled(true);
    setHeaderStatus(
      data.participants > 1 ? 'Companion online' : 'Waiting for companion',
      data.participants > 1 ? 'online' : 'waiting',
    );
    messageInput.focus();
    return;
  }

  if (data.type === 'peer:join') {
    setHeaderStatus('Companion online', 'online');
    appendMessage('Собеседник подключился.', 'in');
    return;
  }

  if (data.type === 'peer:leave') {
    setHeaderStatus(
      data.participants > 1 ? 'Companion online' : 'Waiting for companion',
      data.participants > 1 ? 'online' : 'waiting',
    );
    appendMessage('Собеседник отключился.', 'in');
    return;
  }

  if (data.type === 'chat:message') {
    const direction = data.clientId === myClientId ? 'out' : 'in';
    appendMessage(data.text, direction);
  }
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
  setHeaderStatus('Connecting...', 'waiting');

  const nextSocket = new WebSocket(buildWebSocketUrl(room));
  socket = nextSocket;

  nextSocket.addEventListener('open', () => {
    if (socket !== nextSocket) return;
    setHeaderStatus('Connected', 'waiting');
  });

  nextSocket.addEventListener('message', (event) => {
    if (socket !== nextSocket) return;

    try {
      handleServerMessage(JSON.parse(event.data));
    } catch {
      appendMessage('Не удалось прочитать сообщение сервера.', 'in');
    }
  });

  nextSocket.addEventListener('error', () => {
    if (socket !== nextSocket) return;
    setHeaderStatus('Connection error', 'offline');
  });

  nextSocket.addEventListener('close', () => {
    if (socket !== nextSocket) return;
    socket = null;
    myClientId = null;
    setChatEnabled(false);
    setHeaderStatus('Disconnected', 'offline');
  });
}

function sendMessage() {
  const text = messageInput.value.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!text || socket?.readyState !== WebSocket.OPEN) return;

  socket.send(
    JSON.stringify({
      type: 'chat:message',
      text,
    }),
  );
  messageInput.value = '';
  messageInput.focus();
}

sendBtn.addEventListener('click', sendMessage);
messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    sendMessage();
  }
});

// ===== Создать ссылку для чата =====
createLinkBtn.addEventListener('click', async () => {
  const nextRoomId = createRoomId();
  const roomUrl = buildRoomUrl(nextRoomId);
  const link = roomUrl.toString();

  history.replaceState(null, '', `${roomUrl.pathname}${roomUrl.search}`);
  connectToRoom(nextRoomId);

  try {
    await navigator.clipboard.writeText(link);
    appendMessage(`Ссылка скопирована: ${link}`, 'in');
  } catch {
    appendMessage(`Ссылка для чата: ${link}`, 'in');
  }
});

// ===== Видеозвонок =====
async function openCall() {
  callPanel.classList.add('is-open');
  callPanel.setAttribute('aria-hidden', 'false');

  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    localVideo.srcObject = localStream;
    // remoteVideo подключается через WebRTC PeerConnection (здесь только верстка/демо)
  } catch (err) {
    appendMessage('Не удалось получить доступ к камере/микрофону.', 'in');
    console.error(err);
  }
}

function closeCall() {
  callPanel.classList.remove('is-open');
  callPanel.setAttribute('aria-hidden', 'true');

  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
  remoteVideo.srcObject = null;
}

callBtn.addEventListener('click', openCall);
hangupBtn.addEventListener('click', closeCall);

setHeaderStatus('Not connected', 'offline');

const initialRoom = getRoomFromUrl();
if (initialRoom) {
  connectToRoom(initialRoom);
}
