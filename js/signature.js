// ============================================================
// js/signature.js — Touch & Mouse Digital Signature Pad
// ============================================================

let currentSigRole = null;
let sigCanvas = null;
let sigCtx = null;
let sigDrawing = false;
let sigHasStroke = false;
let formSignatures = { buyer: null, seller: null, witness: null };

const SIG_ROLE_LABELS = {
  buyer: 'ลายเซ็นผู้ซื้อ (ลูกค้า)',
  seller: 'ลายเซ็นผู้ขาย (ร้านค้า)',
  witness: 'ลายเซ็นพยาน'
};

function initSignaturePad() {
  sigCanvas = document.getElementById('sigCanvas');
  if (!sigCanvas) return;
  sigCtx = sigCanvas.getContext('2d');

  const getPos = function(e) {
    const rect = sigCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * (sigCanvas.width / rect.width),
      y: (clientY - rect.top) * (sigCanvas.height / rect.height)
    };
  };

  const start = function(e) {
    e.preventDefault();
    sigDrawing = true;
    sigHasStroke = true;
    const pos = getPos(e);
    sigCtx.beginPath();
    sigCtx.moveTo(pos.x, pos.y);
  };

  const move = function(e) {
    if (!sigDrawing) return;
    e.preventDefault();
    const pos = getPos(e);
    sigCtx.lineTo(pos.x, pos.y);
    sigCtx.strokeStyle = '#0f172a';
    sigCtx.lineWidth = 3;
    sigCtx.lineCap = 'round';
    sigCtx.lineJoin = 'round';
    sigCtx.stroke();
  };

  const end = function(e) {
    if (!sigDrawing) return;
    e.preventDefault();
    sigDrawing = false;
    sigCtx.closePath();
  };

  sigCanvas.addEventListener('mousedown', start);
  sigCanvas.addEventListener('mousemove', move);
  window.addEventListener('mouseup', end);

  sigCanvas.addEventListener('touchstart', start, { passive: false });
  sigCanvas.addEventListener('touchmove', move, { passive: false });
  sigCanvas.addEventListener('touchend', end, { passive: false });
}

function openSignatureModal(role) {
  currentSigRole = role;
  document.getElementById('sigModalTitle').innerText = SIG_ROLE_LABELS[role] || 'เซ็นชื่อ';
  document.getElementById('signatureModal').classList.remove('hidden');
  clearSigCanvas();

  if (formSignatures[role] && sigCtx) {
    const img = new Image();
    img.onload = function() {
      sigCtx.drawImage(img, 0, 0, sigCanvas.width, sigCanvas.height);
      sigHasStroke = true;
    };
    img.src = formSignatures[role];
  }
}

function closeSignatureModal() {
  document.getElementById('signatureModal').classList.add('hidden');
  currentSigRole = null;
}

function clearSigCanvas() {
  if (!sigCtx || !sigCanvas) return;
  sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
  sigHasStroke = false;
}

function saveSignatureFromModal() {
  if (!currentSigRole || !sigCanvas) return;
  if (!sigHasStroke) {
    formSignatures[currentSigRole] = null;
  } else {
    formSignatures[currentSigRole] = sigCanvas.toDataURL('image/png');
  }
  renderSignaturePreviews();
  closeSignatureModal();
  showToast(sigHasStroke ? 'บันทึกลายเซ็นแล้ว' : 'ล้างลายเซ็นแล้ว');
}

function clearFormSignature(role, e) {
  if (e) e.stopPropagation();
  formSignatures[role] = null;
  renderSignaturePreviews();
}

function renderSignaturePreviews() {
  ['buyer', 'seller', 'witness'].forEach(function(role) {
    const img = document.getElementById('sigPreview_' + role);
    const ph = document.getElementById('sigPlaceholder_' + role);
    const clr = document.getElementById('sigClear_' + role);
    if (!img || !ph) return;
    if (formSignatures[role]) {
      img.src = formSignatures[role];
      img.classList.remove('hidden');
      ph.classList.add('hidden');
      if (clr) clr.classList.remove('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
      ph.classList.remove('hidden');
      if (clr) clr.classList.add('hidden');
    }
  });
}

function resetFormSignatures() {
  formSignatures = { buyer: null, seller: null, witness: null };
  renderSignaturePreviews();
}
