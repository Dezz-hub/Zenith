/* ==========================================================================
   Stockwise — js/scanner.js
   Barcode scanner (BarcodeDetector + camera, manual entry fallback).
   ========================================================================== */
import { SCAN_INTERVAL_MS } from './constants.js';
import { findByBarcode, state } from './state.js';
import { dom } from './dom.js';
import { closeModal, openModal, toast } from './ui.js';
import { updateScanButton } from './inventory.js';
import { addToCart } from './cart.js';

/* ------------------------------------------------------------------------
   Barcode scanner
   ------------------------------------------------------------------------ */
const scanner = { stream: null, detector: null, timer: null, session: 0, torchOn: false };

export async function openScanner() {
  openModal(dom.scannerModal);
  const session = ++scanner.session;
  dom.manualInput.value = '';
  dom.torchBtn.disabled = true;
  dom.scanStatus.textContent = 'Starting camera…';

  if (!navigator.mediaDevices?.getUserMedia) {
    dom.scanStatus.textContent = 'Camera not available here — type the barcode below.';
    dom.manualInput.focus();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    // Modal closed while we waited for permission?
    if (session !== scanner.session || dom.scannerModal.classList.contains('hidden')) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    scanner.stream = stream;
    dom.scannerVideo.srcObject = stream;
    await dom.scannerVideo.play().catch(() => {});

    const track = stream.getVideoTracks()[0];
    const caps = track?.getCapabilities ? track.getCapabilities() : {};
    dom.torchBtn.disabled = !caps.torch;

    if ('BarcodeDetector' in window) {
      let formats;
      try { formats = await window.BarcodeDetector.getSupportedFormats(); } catch { formats = undefined; }
      scanner.detector = formats && formats.length
        ? new window.BarcodeDetector({ formats })
        : new window.BarcodeDetector();
      dom.scanStatus.textContent = 'Point camera at a barcode…';
      scanLoop(session);
    } else {
      dom.scanStatus.textContent = 'This browser cannot read barcodes from the camera — type it below.';
      dom.manualInput.focus();
    }
  } catch (err) {
    console.warn('Stockwise: camera error', err);
    dom.scanStatus.textContent = err && err.name === 'NotAllowedError'
      ? 'Camera permission denied — type the barcode below.'
      : 'Could not start the camera — type the barcode below.';
    dom.manualInput.focus();
  }
}

function scanLoop(session) {
  if (session !== scanner.session || !scanner.detector || !scanner.stream) return;
  const video = dom.scannerVideo;
  const next = () => { scanner.timer = setTimeout(() => scanLoop(session), SCAN_INTERVAL_MS); };

  if (video.readyState < 2) return next();
  scanner.detector.detect(video)
    .then((codes) => {
      if (session !== scanner.session) return;
      const code = codes && codes[0] && codes[0].rawValue;
      if (code) handleBarcode(code);
      if (session === scanner.session) next();
    })
    .catch(next);
}

export function stopScanner() {
  scanner.session++;
  clearTimeout(scanner.timer);
  scanner.timer = null;
  scanner.detector = null;
  if (scanner.stream) scanner.stream.getTracks().forEach((t) => t.stop());
  scanner.stream = null;
  scanner.torchOn = false;
  dom.scannerVideo.srcObject = null;
  dom.torchBtn.classList.remove('active');
}

export async function toggleTorch() {
  const track = scanner.stream?.getVideoTracks()[0];
  if (!track) return;
  try {
    scanner.torchOn = !scanner.torchOn;
    await track.applyConstraints({ advanced: [{ torch: scanner.torchOn }] });
    dom.torchBtn.classList.toggle('active', scanner.torchOn);
  } catch {
    scanner.torchOn = false;
    toast('Torch is not supported on this device.', 'warning');
  }
}

export function handleBarcode(raw) {
  const code = String(raw || '').trim();
  if (!code) return;
  if (code.length > 64) return toast('That barcode looks too long.', 'error');

  closeModal(dom.scannerModal);
  if (navigator.vibrate) navigator.vibrate(60);

  const existing = findByBarcode(code);
  if (existing) {
    if (existing.archived) {
      toast(`"${existing.name}" is archived and can't be sold. Edit it to make it active again.`, 'warning');
      return;
    }
    if (addToCart(existing.id, 1)) toast(`Added "${existing.name}" to cart.`, 'success');
    return;
  }
  state.pendingBarcode = code;
  updateScanButton();
  dom.name.focus();
  toast(`New barcode ${code} — fill in the details and add the item.`);
}
