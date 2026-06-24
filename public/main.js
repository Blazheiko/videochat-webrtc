'use strict';

// ===== DOM =====
const chatLog = document.getElementById('chatLog');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const callBtn = document.getElementById('callBtn');
const hangupBtn = document.getElementById('hangupBtn');
const createLinkBtn = document.getElementById('createLinkBtn');
const callPanel = document.getElementById('callPanel');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');

let localStream = null;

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

function sendMessage() {
  const text = messageInput.value;
  if (!text.trim()) return;
  appendMessage(text, 'out');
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
  const roomId = Math.random().toString(36).slice(2, 10);
  const link = `${location.origin}${location.pathname}?room=${roomId}`;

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
