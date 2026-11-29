/**
 * SecureTalk - DOM Controller, Timestamps, Encrypted Image Sharing,
 * Ephemeral Timer, Reply, Typing & Read Receipts
 */

import { SecureMeshEngine } from "./webrtc-e2ee.js";

const lobbyView = document.getElementById("lobbyView");
const chatView = document.getElementById("chatView");
const joinForm = document.getElementById("joinForm");
const deviceNameInput = document.getElementById("deviceNameInput");
const modeP2PBtn = document.getElementById("modeP2PBtn");
const modeGroupBtn = document.getElementById("modeGroupBtn");
const roomCodeInput = document.getElementById("roomCodeInput");
const generateRoomBtn = document.getElementById("generateRoomBtn");
const copyRoomBtn = document.getElementById("copyRoomBtn");
const ttlSelect = document.getElementById("ttlSelect");
const pinDigits = Array.from(document.querySelectorAll(".pin-digit"));
const lobbyError = document.getElementById("lobbyError");

const roomModeBadge = document.getElementById("roomModeBadge");
const sidebarRoomCode = document.getElementById("sidebarRoomCode");
const copySidebarRoomBtn = document.getElementById("copySidebarRoomBtn");
const sidebarPin = document.getElementById("sidebarPin");
const copySidebarPinBtn = document.getElementById("copySidebarPinBtn");
const pinCountdown = document.getElementById("pinCountdown");
const sidebarTtlLabel = document.getElementById("sidebarTtlLabel");
const sessionKeyFingerprint = document.getElementById("sessionKeyFingerprint");
const peerCount = document.getElementById("peerCount");
const peerList = document.getElementById("peerList");
const payloadInspector = document.getElementById("payloadInspector");
const leaveRoomBtn = document.getElementById("leaveRoomBtn");

const typingIndicator = document.getElementById("typingIndicator");
const privacyBlurBtn = document.getElementById("privacyBlurBtn");
const messagesContainer = document.getElementById("messagesContainer");
const replyPreviewBar = document.getElementById("replyPreviewBar");
const replyPreviewSender = document.getElementById("replyPreviewSender");
const replyPreviewText = document.getElementById("replyPreviewText");
const cancelReplyBtn = document.getElementById("cancelReplyBtn");

const imageFileInput = document.getElementById("imageFileInput");
const attachImageBtn = document.getElementById("attachImageBtn");
const imagePreviewBar = document.getElementById("imagePreviewBar");
const imagePreviewThumb = document.getElementById("imagePreviewThumb");
const imagePreviewName = document.getElementById("imagePreviewName");
const imagePreviewSize = document.getElementById("imagePreviewSize");
const cancelImageBtn = document.getElementById("cancelImageBtn");

const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");

const imageLightbox = document.getElementById("imageLightbox");
const lightboxImage = document.getElementById("lightboxImage");
const closeLightboxBtn = document.getElementById("closeLightboxBtn");

let selectedMode = "p2p";
let meshEngine = null;
let pinTimerInterval = null;
let activeReplyTarget = null;
let pendingImagePayload = null;
let typingDebounceTimer = null;
let isCurrentlyTyping = false;

const activeTypingPeers = new Map();
const messageBubbles = new Map();

const clientId =
  "peer-" + Math.random().toString(36).substring(2, 10).toUpperCase();

function generateRandomRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const part = () =>
    Array.from({ length: 3 }, () =>
      chars.charAt(Math.floor(Math.random() * chars.length))
    ).join("");
  return `ST-${part()}-${part()}`;
}

function getPinFromBoxes() {
  return pinDigits.map((input) => input.value.trim()).join("");
}

function setPinToBoxes(pin) {
  pin.split("").forEach((digit, idx) => {
    if (pinDigits[idx]) pinDigits[idx].value = digit;
  });
}

function showLobbyError(msg) {
  lobbyError.textContent = msg;
  lobbyError.classList.remove("hidden");
}

function clearLobbyError() {
  lobbyError.textContent = "";
  lobbyError.classList.add("hidden");
}

function formatTtlLabel(seconds) {
  if (seconds === 30) return "30 Detik";
  if (seconds === 300) return "5 Menit";
  if (seconds === 600) return "10 Menit";
  return "Sampai Keluar Room";
}

function formatCurrentTime(timestampMs = Date.now()) {
  const date = new Date(timestampMs);
  const hours = String(date.getHours()).padStart(2, "0");
  const mins = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${mins}`;
}

function getAvatarMeta(name) {
  const clean = (name || "?").trim();
  const words = clean.split(/\s+/);
  const initials =
    words.length >= 2
      ? (words[0][0] + words[1][0]).toUpperCase()
      : clean.slice(0, 2).toUpperCase();

  const palette = ["#2E86AB", "#8E44AD", "#16A085", "#D35400", "#2980B9", "#C0392B"];
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = clean.charCodeAt(i) + ((hash << 5) - hash);
  }
  const color = palette[Math.abs(hash) % palette.length];
  return { initials, color };
}

async function computeSessionFingerprint(roomCode, pin) {
  const data = new TextEncoder().encode(`${roomCode}:${pin}`);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(hashBuffer))
    .slice(0, 4)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join("");
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const maxDimension = 720;
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.72);
        const approxKb = Math.round((compressedDataUrl.length * 3) / 4 / 1024);
        resolve({
          dataUrl: compressedDataUrl,
          fileName: file.name,
          sizeKb: approxKb,
        });
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function startPinCountdown(initialSeconds) {
  if (pinTimerInterval) clearInterval(pinTimerInterval);
  let remaining = initialSeconds;

  const updateText = () => {
    const mins = String(Math.floor(remaining / 60)).padStart(2, "0");
    const secs = String(remaining % 60).padStart(2, "0");
    pinCountdown.textContent = `${mins}:${secs}`;
    if (remaining > 0) remaining -= 1;
  };

  updateText();
  pinTimerInterval = setInterval(updateText, 1000);
}

// Mode Toggle
[modeP2PBtn, modeGroupBtn].forEach((btn) => {
  btn.addEventListener("click", () => {
    modeP2PBtn.classList.remove("active");
    modeGroupBtn.classList.remove("active");
    btn.classList.add("active");
    selectedMode = btn.dataset.mode;
  });
});

// Room Code Generator & Copy
roomCodeInput.value = generateRandomRoomCode();
generateRoomBtn.addEventListener("click", () => {
  roomCodeInput.value = generateRandomRoomCode();
});

copyRoomBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(roomCodeInput.value.trim());
  copyRoomBtn.textContent = "✓";
  setTimeout(() => (copyRoomBtn.textContent = "❐"), 1200);
});

copySidebarRoomBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(sidebarRoomCode.textContent.trim());
  copySidebarRoomBtn.textContent = "✓";
  setTimeout(() => (copySidebarRoomBtn.textContent = "❐"), 1200);
});

copySidebarPinBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(sidebarPin.textContent.trim());
  copySidebarPinBtn.textContent = "✓";
  setTimeout(() => (copySidebarPinBtn.textContent = "❐"), 1200);
});

// Privacy Blur Toggle
privacyBlurBtn.addEventListener("click", () => {
  const isBlurred = messagesContainer.classList.toggle("privacy-blurred");
  privacyBlurBtn.classList.toggle("active", isBlurred);
  privacyBlurBtn.textContent = isBlurred ? "🙈 Tersembunyi" : "👁️ Blur";
});

// Lightbox Modal
closeLightboxBtn.addEventListener("click", () => {
  imageLightbox.classList.add("hidden");
  lightboxImage.src = "";
});

imageLightbox.addEventListener("click", (e) => {
  if (e.target === imageLightbox) {
    imageLightbox.classList.add("hidden");
    lightboxImage.src = "";
  }
});

// Image Attachment Handlers
attachImageBtn.addEventListener("click", () => {
  imageFileInput.click();
});

imageFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const compressed = await compressImageFile(file);
    if (compressed.sizeKb > 180) {
      alert("Ukuran foto setelah kompresi terlalu besar (>180 KB). Pilih foto lain yang lebih ringan.");
      imageFileInput.value = "";
      return;
    }
    pendingImagePayload = compressed;
    imagePreviewThumb.src = compressed.dataUrl;
    imagePreviewName.textContent = compressed.fileName;
    imagePreviewSize.textContent = `${compressed.sizeKb} KB • Siap dikirim terenkripsi`;
    imagePreviewBar.classList.remove("hidden");
    messageInput.focus();
  } catch {
    alert("Gagal memproses gambar.");
  }
});

function clearPendingImage() {
  pendingImagePayload = null;
  imageFileInput.value = "";
  imagePreviewThumb.src = "";
  imagePreviewBar.classList.add("hidden");
}

cancelImageBtn.addEventListener("click", clearPendingImage);

// 6-Digit PIN Box Navigation & Paste
pinDigits.forEach((box, index) => {
  box.addEventListener("input", () => {
    box.value = box.value.replace(/\D/g, "").slice(0, 1);
    if (box.value && index < pinDigits.length - 1) {
      pinDigits[index + 1].focus();
    }
  });

  box.addEventListener("keydown", (e) => {
    if (e.key === "Backspace" && !box.value && index > 0) {
      pinDigits[index - 1].focus();
    }
  });

  box.addEventListener("paste", (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData.getData("text") || "")
      .replace(/\D/g, "")
      .slice(0, 6);
    if (pasted) {
      setPinToBoxes(pasted);
      const focusIdx = Math.min(pasted.length, pinDigits.length - 1);
      pinDigits[focusIdx].focus();
    }
  });
});

// Reply Preview Handlers
function setReplyTarget({ messageId, senderName, text }) {
  activeReplyTarget = { messageId, senderName, text };
  replyPreviewSender.textContent = `Membalas ${senderName}`;
  replyPreviewText.textContent = text;
  replyPreviewBar.classList.remove("hidden");
  messageInput.focus();
}

function clearReplyTarget() {
  activeReplyTarget = null;
  replyPreviewBar.classList.add("hidden");
  replyPreviewSender.textContent = "";
  replyPreviewText.textContent = "";
}

cancelReplyBtn.addEventListener("click", clearReplyTarget);

// Typing Indicator Render
function refreshTypingIndicator() {
  if (activeTypingPeers.size === 0) {
    typingIndicator.classList.add("hidden");
    return;
  }
  const names = Array.from(activeTypingPeers.values()).map((p) => p.name);
  typingIndicator.textContent =
    names.length === 1
      ? `${names[0]} sedang mengetik...`
      : `${names.join(", ")} sedang mengetik...`;
  typingIndicator.classList.remove("hidden");
}

function handleIncomingTyping({ senderId, senderName, isTyping }) {
  const existing = activeTypingPeers.get(senderId);
  if (existing) clearTimeout(existing.timeoutId);

  if (!isTyping) {
    activeTypingPeers.delete(senderId);
    refreshTypingIndicator();
    return;
  }

  const timeoutId = setTimeout(() => {
    activeTypingPeers.delete(senderId);
    refreshTypingIndicator();
  }, 3000);

  activeTypingPeers.set(senderId, { name: senderName, timeoutId });
  refreshTypingIndicator();
}

// Render System & Chat Messages
function appendSystemMessage(text) {
  const div = document.createElement("div");
  div.className = "system-msg";
  div.textContent = text;
  messagesContainer.appendChild(div);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function renderChatBubble(msg, isOwn) {
  const bubble = document.createElement("div");
  bubble.className = `msg-bubble ${isOwn ? "own" : "peer"}`;
  bubble.dataset.messageId = msg.messageId;

  const topRow = document.createElement("div");
  topRow.className = "msg-top";

  const senderWrap = document.createElement("div");
  senderWrap.className = "msg-sender-wrap";

  const avatar = getAvatarMeta(msg.senderName);
  const avatarBadge = document.createElement("span");
  avatarBadge.className = "msg-avatar";
  avatarBadge.style.backgroundColor = avatar.color;
  avatarBadge.textContent = avatar.initials;

  const senderSpan = document.createElement("span");
  senderSpan.className = "msg-sender";
  senderSpan.textContent = isOwn ? `${msg.senderName} (Anda)` : msg.senderName;

  senderWrap.appendChild(avatarBadge);
  senderWrap.appendChild(senderSpan);

  const replyPreviewSnippet = msg.imageData
    ? msg.text
      ? `📷 ${msg.text}`
      : "📷 Foto terenkripsi"
    : msg.text;

  const replyBtn = document.createElement("button");
  replyBtn.type = "button";
  replyBtn.className = "reply-trigger-btn";
  replyBtn.textContent = "↩ Balas";
  replyBtn.addEventListener("click", () =>
    setReplyTarget({
      messageId: msg.messageId,
      senderName: msg.senderName,
      text: replyPreviewSnippet,
    })
  );

  topRow.appendChild(senderWrap);
  topRow.appendChild(replyBtn);
  bubble.appendChild(topRow);

  if (msg.replyTo) {
    const quoteBox = document.createElement("div");
    quoteBox.className = "quoted-reply";
    const quoteSender = document.createElement("strong");
    quoteSender.textContent = msg.replyTo.senderName;
    const quoteText = document.createElement("span");
    quoteText.textContent = msg.replyTo.text;
    quoteBox.appendChild(quoteSender);
    quoteBox.appendChild(quoteText);
    bubble.appendChild(quoteBox);
  }

  if (msg.imageData) {
    const imgEl = document.createElement("img");
    imgEl.src = msg.imageData;
    imgEl.alt = "Foto terenkripsi E2EE";
    imgEl.className = "msg-image-attachment";
    imgEl.addEventListener("click", () => {
      lightboxImage.src = msg.imageData;
      imageLightbox.classList.remove("hidden");
    });
    bubble.appendChild(imgEl);
  }

  if (msg.text) {
    const bodyP = document.createElement("p");
    bodyP.className = "msg-text";
    bodyP.textContent = msg.text;
    bubble.appendChild(bodyP);
  }

  const metaDiv = document.createElement("div");
  metaDiv.className = "msg-meta";

  const timeSpan = document.createElement("span");
  timeSpan.className = "msg-timestamp";
  timeSpan.textContent = formatCurrentTime(msg.sentAt || Date.now());
  metaDiv.appendChild(timeSpan);

  const dotSep = document.createElement("span");
  dotSep.textContent = "•";
  metaDiv.appendChild(dotSep);

  const ttlSpan = document.createElement("span");
  const ttlSec = Number(msg.ttlSeconds || 0);
  ttlSpan.textContent = ttlSec > 0 ? `⏳ ${ttlSec}d` : "♾️ Sesi";
  metaDiv.appendChild(ttlSpan);

  if (isOwn) {
    const tickSpan = document.createElement("span");
    tickSpan.className = "read-ticks";
    tickSpan.textContent = "✓";
    tickSpan.title = "Terkirim via P2P";
    metaDiv.appendChild(tickSpan);
    messageBubbles.set(msg.messageId, {
      element: bubble,
      tickSpan,
      readBy: new Set(),
    });
  }

  bubble.appendChild(metaDiv);
  messagesContainer.appendChild(bubble);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;

  // Ephemeral Auto-Delete Timer
  if (ttlSec > 0) {
    let left = ttlSec;
    const countdownTimer = setInterval(() => {
      left -= 1;
      if (left > 0) {
        ttlSpan.textContent = `⏳ ${left}d`;
      } else {
        clearInterval(countdownTimer);
        bubble.remove();
        messageBubbles.delete(msg.messageId);
      }
    }, 1000);
  }
}

function handleIncomingReadReceipt({ messageId, readerId }) {
  const entry = messageBubbles.get(messageId);
  if (!entry) return;
  entry.readBy.add(readerId);
  entry.tickSpan.textContent = "✓✓";
  entry.tickSpan.classList.add("read");
  entry.tickSpan.title = `Dibaca oleh ${entry.readBy.size} peer`;
}

// Form Submit: Create or Join Room
joinForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearLobbyError();

  const deviceName = deviceNameInput.value.trim();
  const roomCode = roomCodeInput.value.trim().toUpperCase();
  const enteredPin = getPinFromBoxes();
  const selectedTtl = Number(ttlSelect.value);

  if (!deviceName || !roomCode) {
    showLobbyError("Nama perangkat dan kode room wajib diisi.");
    return;
  }

  try {
    let activePin = enteredPin;
    let remainingSeconds = 3600;
    let finalMode = selectedMode;

    if (!enteredPin) {
      const res = await fetch("/api/rooms/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room_code: roomCode,
          mode: selectedMode,
          creator_name: deviceName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showLobbyError(data.detail || "Gagal membuat room baru.");
        return;
      }
      activePin = data.pin;
      remainingSeconds = data.remaining_seconds;
      finalMode = data.mode;
    } else {
      if (enteredPin.length !== 6) {
        showLobbyError("PIN Dinamis harus 6 digit angka.");
        return;
      }
      const res = await fetch("/api/rooms/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ room_code: roomCode, pin: enteredPin }),
      });
      const data = await res.json();
      if (!res.ok) {
        showLobbyError(data.detail || "PIN Dinamis salah atau room tidak ditemukan.");
        return;
      }
      remainingSeconds = data.remaining_seconds;
      finalMode = data.mode;
    }

    meshEngine = new SecureMeshEngine({
      roomCode,
      pin: activePin,
      clientId,
      deviceName,
      onPeerListChange: (peers) => {
        peerCount.textContent = peers.length;
        peerList.innerHTML = "";
        peers.forEach((p) => {
          const li = document.createElement("li");
          const avatar = getAvatarMeta(p.deviceName);
          const badge = document.createElement("span");
          badge.className = "peer-avatar";
          badge.style.backgroundColor = avatar.color;
          badge.textContent = avatar.initials;

          const label = document.createElement("span");
          label.textContent = `${p.deviceName} • ${p.state}`;

          li.appendChild(badge);
          li.appendChild(label);
          peerList.appendChild(li);
        });
      },
      onChatMessage: async (msg) => {
        renderChatBubble(msg, false);
        await meshEngine.sendReadReceipt(msg.messageId);
      },
      onTypingSignal: (sig) => handleIncomingTyping(sig),
      onReadReceipt: (ack) => handleIncomingReadReceipt(ack),
      onEncryptedPacketLog: (direction, envelope) => {
        payloadInspector.textContent = `[${direction}] AES-GCM-256\nIV: ${envelope.iv}\nCiphertext: ${envelope.ciphertext}`;
      },
      onSystemNotice: (notice) => appendSystemMessage(notice),
    });

    await meshEngine.connect();

    lobbyView.classList.add("hidden");
    chatView.classList.remove("hidden");

    sidebarRoomCode.textContent = roomCode;
    sidebarPin.textContent = activePin;
    roomModeBadge.textContent =
      finalMode === "p2p" ? "P2P 1-on-1" : "Group Mesh (Max 8)";
    sidebarTtlLabel.textContent = formatTtlLabel(selectedTtl);
    sessionKeyFingerprint.textContent = await computeSessionFingerprint(
      roomCode,
      activePin
    );
    startPinCountdown(remainingSeconds);

    appendSystemMessage(
      `Terhubung ke room ${roomCode} • ${formatCurrentTime()} (Auto-Delete: ${formatTtlLabel(selectedTtl)})`
    );
  } catch (err) {
    meshEngine?.disconnectAll();
    meshEngine = null;
    showLobbyError(
      err?.message || "Akses ditolak (403): Room P2P 1-on-1 sudah penuh atau kapasitas maksimal tercapai."
    );
  }
});

// Typing Event Emitter
messageInput.addEventListener("input", () => {
  if (!meshEngine) return;

  if (!isCurrentlyTyping && messageInput.value.trim().length > 0) {
    isCurrentlyTyping = true;
    meshEngine.sendTypingStatus(true);
  }

  clearTimeout(typingDebounceTimer);
  typingDebounceTimer = setTimeout(() => {
    if (isCurrentlyTyping) {
      isCurrentlyTyping = false;
      meshEngine.sendTypingStatus(false);
    }
  }, 1500);
});

// Send Chat Message (Text and/or Encrypted Image)
messageForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = messageInput.value.trim();
  if ((!text && !pendingImagePayload) || !meshEngine) return;

  const messageId =
    "msg-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const ttlSeconds = Number(ttlSelect.value);
  const sentAt = Date.now();

  const sentPayload = await meshEngine.sendChatMessage({
    messageId,
    text,
    imageData: pendingImagePayload ? pendingImagePayload.dataUrl : null,
    sentAt,
    ttlSeconds,
    replyTo: activeReplyTarget,
  });

  renderChatBubble(
    {
      ...sentPayload,
      imageData: pendingImagePayload ? pendingImagePayload.dataUrl : null,
      sentAt,
    },
    true
  );

  messageInput.value = "";
  clearReplyTarget();
  clearPendingImage();
  if (isCurrentlyTyping) {
    isCurrentlyTyping = false;
    clearTimeout(typingDebounceTimer);
    meshEngine.sendTypingStatus(false);
  }
});

// Leave & Purge Session
leaveRoomBtn.addEventListener("click", () => {
  meshEngine?.disconnectAll();
  if (pinTimerInterval) clearInterval(pinTimerInterval);
  messagesContainer.innerHTML = "";
  messageBubbles.clear();
  activeTypingPeers.clear();
  clearReplyTarget();
  clearPendingImage();
  chatView.classList.add("hidden");
  lobbyView.classList.remove("hidden");
});