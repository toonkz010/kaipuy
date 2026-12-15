// ============================================================
// js/cropper.js — Live ID Card Guide Camera + Interactive 1.586:1 Crop/Zoom/Rotate
// ============================================================

const CARD_ASPECT = 85.6 / 53.98; // Thai ID Card standard aspect ratio (~1.586)

let camStream = null;
let cropImg = null;
let cropZoom = 1;
let cropRot = 0; // 0, 90, 180, 270
let cropOffX = 0;
let cropOffY = 0;
let cropDragging = false;
let cropDragStartX = 0;
let cropDragStartY = 0;
let cropStartOffX = 0;
let cropStartOffY = 0;

// ---------- 1. Live Rear Camera with ID Card Guide Frame ----------

async function openCardCameraModal() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    // Fallback to native file camera input if getUserMedia unavailable
    document.getElementById('cardPhotoInput').click();
    return;
  }
  const modal = document.getElementById('cardCameraModal');
  const video = document.getElementById('cardCameraVideo');
  modal.classList.remove('hidden');
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });
    video.srcObject = camStream;
    await video.play();
  } catch (e) {
    console.warn('Camera fallback to file input:', e);
    closeCardCameraModal();
    document.getElementById('cardPhotoInput').click();
  }
}

function closeCardCameraModal() {
  const modal = document.getElementById('cardCameraModal');
  const video = document.getElementById('cardCameraVideo');
  if (modal) modal.classList.add('hidden');
  if (camStream) {
    camStream.getTracks().forEach(function(t) { t.stop(); });
    camStream = null;
  }
  if (video) video.srcObject = null;
}

function captureFromCardCamera() {
  const video = document.getElementById('cardCameraVideo');
  const guide = document.getElementById('cardCameraGuide');
  if (!video || !video.videoWidth || !guide) {
    showToast('กล้องกำลังเตรียมภาพ กรุณารอสักครู่แล้วกดใหม่', 'warning');
    return;
  }

  // คำนวณพิกัดของกรอบเล็งบัตรเทียบกับขนาดวิดีโอจริง (object-cover)
  const vRect = video.getBoundingClientRect();
  const gRect = guide.getBoundingClientRect();
  const vw = video.videoWidth;
  const vh = video.videoHeight;

  const scale = Math.max(vRect.width / vw, vRect.height / vh);
  const renderedW = vw * scale;
  const renderedH = vh * scale;
  const offsetX = (renderedW - vRect.width) / 2;
  const offsetY = (renderedH - vRect.height) / 2;

  const sx = Math.max(0, ((gRect.left - vRect.left) + offsetX) / scale);
  const sy = Math.max(0, ((gRect.top - vRect.top) + offsetY) / scale);
  const sw = Math.min(vw - sx, gRect.width / scale);
  const sh = Math.min(vh - sy, gRect.height / scale);

  const outW = 1400;
  const outH = Math.round(outW / CARD_ASPECT);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  canvas.getContext('2d').drawImage(video, sx, sy, sw, sh, 0, 0, outW, outH);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  closeCardCameraModal();
  applyCroppedCardDataUrl(dataUrl);
}

// ---------- 2. Interactive Crop / Zoom / Rotate Modal (1.586:1 Frame) ----------

function openCardCropModal(img) {
  cropImg = img;
  cropZoom = 1;
  cropRot = 0;
  cropOffX = 0;
  cropOffY = 0;

  const slider = document.getElementById('cropZoomSlider');
  if (slider) slider.value = '1';
  document.getElementById('cardCropModal').classList.remove('hidden');
  initCropCanvasEvents();
  requestAnimationFrame(drawCropPreview);
}

function closeCardCropModal() {
  document.getElementById('cardCropModal').classList.add('hidden');
  cropImg = null;
}

function rotateCropImage() {
  cropRot = (cropRot + 90) % 360;
  cropOffX = 0;
  cropOffY = 0;
  drawCropPreview();
}

function onCropZoomChange(val) {
  cropZoom = Math.max(1, Math.min(3.5, parseFloat(val) || 1));
  drawCropPreview();
}

function resetCropTransform() {
  cropZoom = 1;
  cropOffX = 0;
  cropOffY = 0;
  const slider = document.getElementById('cropZoomSlider');
  if (slider) slider.value = '1';
  drawCropPreview();
}

let cropEventsBound = false;
function initCropCanvasEvents() {
  if (cropEventsBound) return;
  const canvas = document.getElementById('cardCropCanvas');
  if (!canvas) return;
  cropEventsBound = true;

  const getPt = function(e) {
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX, y: t.clientY };
  };

  const onDown = function(e) {
    e.preventDefault();
    cropDragging = true;
    const pt = getPt(e);
    cropDragStartX = pt.x;
    cropDragStartY = pt.y;
    cropStartOffX = cropOffX;
    cropStartOffY = cropOffY;
  };

  const onMove = function(e) {
    if (!cropDragging) return;
    e.preventDefault();
    const pt = getPt(e);
    const rect = canvas.getBoundingClientRect();
    const ratio = canvas.width / (rect.width || 1);
    cropOffX = cropStartOffX + (pt.x - cropDragStartX) * ratio;
    cropOffY = cropStartOffY + (pt.y - cropDragStartY) * ratio;
    drawCropPreview();
  };

  const onUp = function() { cropDragging = false; };

  canvas.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  canvas.addEventListener('touchstart', onDown, { passive: false });
  canvas.addEventListener('touchmove', onMove, { passive: false });
  canvas.addEventListener('touchend', onUp, { passive: false });
}

function renderCroppedCardToCanvas(targetCanvas) {
  if (!cropImg || !targetCanvas) return;
  const ctx = targetCanvas.getContext('2d');
  const cw = targetCanvas.width;
  const ch = targetCanvas.height;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, cw, ch);

  const rotated = (cropRot % 180) !== 0;
  const iw = rotated ? cropImg.height : cropImg.width;
  const ih = rotated ? cropImg.width : cropImg.height;
  // Base scale fits full width/height (cover) so card fills frame cleanly
  const baseScale = Math.max(cw / iw, ch / ih);
  const scale = baseScale * cropZoom;

  // Clamp pan offset within bounds
  const maxPanX = Math.max(0, (iw * scale - cw) / 2);
  const maxPanY = Math.max(0, (ih * scale - ch) / 2);
  const previewCanvas = document.getElementById('cardCropCanvas');
  const scaleFactor = previewCanvas && previewCanvas.width ? (cw / previewCanvas.width) : 1;
  const effOffX = Math.max(-maxPanX, Math.min(maxPanX, cropOffX * scaleFactor));
  const effOffY = Math.max(-maxPanY, Math.min(maxPanY, cropOffY * scaleFactor));
  if (targetCanvas === previewCanvas) {
    cropOffX = effOffX;
    cropOffY = effOffY;
  }

  ctx.save();
  ctx.translate(cw / 2 + effOffX, ch / 2 + effOffY);
  ctx.rotate((cropRot * Math.PI) / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(cropImg, -cropImg.width / 2, -cropImg.height / 2);
  ctx.restore();
}

function drawCropPreview() {
  const canvas = document.getElementById('cardCropCanvas');
  if (!canvas || !cropImg) return;
  renderCroppedCardToCanvas(canvas);
}

function confirmCardCrop() {
  if (!cropImg) return;
  const out = document.createElement('canvas');
  out.width = 1400;
  out.height = Math.round(1400 / CARD_ASPECT);
  renderCroppedCardToCanvas(out);
  const dataUrl = out.toDataURL('image/jpeg', 0.92);
  closeCardCropModal();
  applyCroppedCardDataUrl(dataUrl);
}
