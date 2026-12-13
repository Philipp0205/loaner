import { downscale } from "./photo.js";
import { clearDraft, setDraft } from "./draft.js";
import { PHOTO_COPY } from "./photos/copy.js";
import { pickOutcome } from "./photos/pure.js";
import { go, stayedPut } from "./state.js";
import { h, toast } from "./util.js";

const FORM = "#/mine/new/form";
let stream = null;
let generation = 0;
let overlay = null;

/** Stops the camera and removes an open overlay. Safe to call any time; app.js calls it whenever the route changes. */
export function stopCamera() {
  generation += 1;
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null;
  if (overlay) overlay.remove();
  overlay = null;
}

function fallbackText(error) {
  const name = error && error.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "We need permission to use the camera. Allow it in your browser settings, or pick a photo instead.";
  return "No camera found on this device. Pick a photo instead, or type it in.";
}

/** Starts the stream for `video`. A denied or missing camera calls onFail(error). */
function startStream(video, onFail) {
  const media = navigator.mediaDevices;
  if (!media || typeof media.getUserMedia !== "function") return onFail(null);
  const mine = generation;
  media
    .getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
    .then((s) => {
      if (mine !== generation) {
        for (const track of s.getTracks()) track.stop();
        return;
      }
      stream = s;
      video.srcObject = s;
      video.play().catch(() => {});
    })
    .catch((error) => {
      if (mine === generation) onFail(error);
    });
}

/**
 * The reusable camera view: live video, shutter, gallery fallback and close.
 * `have` is how many photos already exist (the limit counts them). onPhotos(blobs) gets the shrunk photos once,
 * onClose() is the x, `secondary` is an optional extra button for the bottom right.
 */
function cameraView({ have = 0, onPhotos, onClose, secondary = null }) {
  const video = h("video", { id: "camera-video", autoplay: true, playsinline: true, muted: true });
  video.muted = true;
  const status = h("p", { id: "camera-status", class: "cam-status", role: "status" });
  const fallback = h("p", { id: "camera-fallback", class: "cam-fallback hidden" });
  const shutter = h("button", { id: "camera-shutter", class: "cam-shutter", type: "button", "aria-label": PHOTO_COPY.takePhoto });
  const pick = h("input", { id: "camera-gallery", type: "file", accept: "image/*", multiple: true, class: "sr-only" });
  const gallery = h("label", { class: "cam-btn" }, PHOTO_COPY.fromGallery, pick);
  const close = h("button", { id: "camera-close", class: "cam-close", type: "button", "aria-label": "Close", onclick: onClose }, "\u00d7");

  const lock = (on) => {
    shutter.disabled = on;
    pick.disabled = on;
    gallery.classList.toggle("disabled", on);
  };

  let done = false;

  /** Shrinks the chosen photos (within the limit), then hands them to onPhotos. A bad file keeps the camera open. */
  async function useFiles(files) {
    const samePlace = stayedPut();
    const { kept, notice } = pickOutcome(files, have);
    lock(true);
    status.textContent = PHOTO_COPY.working;
    try {
      const blobs = [];
      for (const file of kept) blobs.push(await downscale(file));
      if (!samePlace() || done) return;
      if (notice) toast(PHOTO_COPY[notice]);
      done = true;
      onPhotos(blobs);
    } catch (e) {
      status.textContent = e.message || "Could not use that photo.";
      lock(false);
    }
  }

  shutter.addEventListener("click", () => {
    if (!video.videoWidth) {
      status.textContent = "The camera is still starting. Try again in a moment.";
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob((blob) => (blob ? useFiles([blob]) : (status.textContent = "Could not take the photo. Try again.")), "image/jpeg", 0.92);
  });

  pick.addEventListener("change", () => {
    const files = Array.from(pick.files);
    pick.value = "";
    if (files.length) useFiles(files);
  });

  startStream(video, (error) => {
    video.classList.add("hidden");
    shutter.classList.add("hidden");
    fallback.textContent = fallbackText(error);
    fallback.classList.remove("hidden");
  });

  return h("section", { id: "camera-add", class: "camera", "aria-label": "Add an item" },
    video,
    fallback,
    close,
    h("div", { class: "cam-bottom" },
      status,
      h("div", { class: "cam-controls" }, gallery, shutter, secondary || h("span")),
    ),
  );
}

/** The full-screen camera view for #/mine/new. Type it in opens an empty form. */
export function renderCamera() {
  stopCamera();
  clearDraft();
  const openForm = (blobs) => {
    setDraft({ blobs });
    stopCamera();
    go(FORM);
  };
  const type = h("button", { id: "camera-type", class: "cam-btn", type: "button", onclick: () => openForm([]) }, "Type it in");
  return cameraView({
    have: 0,
    onPhotos: openForm,
    onClose: () => { stopCamera(); go("#/mine"); },
    secondary: type,
  });
}

/** Opens the camera over the current page so the form keeps its state. One shutter photo, or gallery files up to the room left. */
export function openCameraOverlay({ have, onPhotos }) {
  stopCamera();
  const view = cameraView({
    have,
    onPhotos: (blobs) => { stopCamera(); onPhotos(blobs); },
    onClose: stopCamera,
  });
  view.classList.add("camera-overlay");
  overlay = view;
  document.body.append(view);
}
