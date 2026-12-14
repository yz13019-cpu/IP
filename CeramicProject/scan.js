let scanPlaces;
let takePhotoButton, testPhotoButton, scanStatus, scanProgress;
let cameraListRequest;
const PHONE_PREVIEW_MS = 1000;
const scanPlaceByWord = {};
const placePalette = {};
const scannedLetters = new Set();
const pageColors = {
  background: [[37, 37, 34], [236, 234, 229]],
  ink: [[208, 203, 192], [59, 55, 49]],
  border: [[94, 88, 78], [157, 151, 141]]
};

function setupScanner() {
  for (const letter of Object.keys(scanPlaces)) {
    placePalette[letter] = createPlacePalette(scanPlaces[letter].color);
    for (const word of scanPlaces[letter].words) {
      scanPlaceByWord[word] = letter;
    }
  }

  takePhotoButton = document.querySelector("#take-photo");
  testPhotoButton = document.querySelector("#test-photo");
  scanStatus = document.querySelector("#scan-status");
  scanProgress = document.querySelector("#scan-progress");
  const photoFile = document.querySelector("#photo-file");


  takePhotoButton.addEventListener("click", () => scanPhoto());
  testPhotoButton.addEventListener("click", () => photoFile.click());
  photoFile.addEventListener("change", () => {
    const file = photoFile.files[0];
    photoFile.value = "";
    if (file) scanPhoto(file);
  });
}

async function openProjectCamera(useCamo) {
  const cameras = navigator.mediaDevices;
  let devices = await cameras.enumerateDevices();
  let camera = findProjectCamera(devices, useCamo);

  // Some browsers expose camera names only while camera access is active.
  if (!camera && (!devices.length || devices.some(device => device.kind === "videoinput" && !device.label))) {
    if (!cameraListRequest) {
      cameraListRequest = revealCameraDevices(cameras).finally(() => {
        cameraListRequest = undefined;
      });
    }
    devices = await cameraListRequest;
    camera = findProjectCamera(devices, useCamo);
  }


  if (!camera) throw new Error(useCamo ? missingCamera(devices) : "Computer camera not found.");

  return cameras.getUserMedia({
    video: {
      deviceId: { exact: camera.deviceId },
      width: { ideal: useCamo ? 1280 : 640 },
      height: { ideal: useCamo ? 720 : 480 }
    }
  });
}

function missingCamera(devices) {
  const names = devices.filter(d => d.kind === "videoinput" && d.label).map(d => d.label);
  return "Camo not visible to browser. Cameras: " + (names.join(", ") || "none") + ". Check Camo Studio output, then try again.";
}

function cameraError(e) {
  const hint = {
    NotAllowedError: "Allow camera access for this site.",
    NotReadableError: "Camera busy or unavailable. Close other camera tabs and retry.",
    OverconstrainedError: "Camera settings unavailable. Try capturing again.",
    NotFoundError: "Camera disconnected. Reconnect and try again."
  }[e.name];
  return hint ? hint + " (" + e.name + ")" : e.name + ": " + e.message;
}

function findProjectCamera(devices, useCamo) {
  const cameras = devices.filter(device => device.kind === "videoinput" && device.label
    && device.deviceId && /camo|reincubate|iphone/i.test(device.label) === useCamo);
  if (useCamo) return cameras.find(d => /camo/i.test(d.label)) || cameras[0];
  return cameras.find(device => /integrated|built.in|internal|facetime|HP FHD/i.test(device.label)) || cameras[0];
}

async function revealCameraDevices(cameras) {
  const stream = await cameras.getUserMedia({ video: { facingMode: { ideal: "user" } } });
  try {
    return await cameras.enumerateDevices();
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

async function capturePhoneFrame() {
  if (!cameraStarted) throw new Error("Start Gesture Camera first.");
  // Keep tracking if the browser cannot see a phone camera.
  let devices;
  for (let attempt = 0; attempt < 5; attempt++) {
    devices = await navigator.mediaDevices.enumerateDevices();
    if (findProjectCamera(devices, true)) break;
    if (attempt === 4) throw new Error(missingCamera(devices));
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  handPose.detectStop();
  cameraStarted = false;
  hands = [];
  const previous = video;
  video = undefined;
  try {
    for (const track of previous.elt.srcObject.getTracks()) track.stop();
    previous.elt.srcObject = null;
    previous.remove();
    return await readPhoneFrame();
  } finally {
    await startCamera();
  }
}

async function readPhoneFrame() {
  const stream = await openProjectCamera(true);
  const phoneVideo = document.createElement("video");
  let frameRequest;
  try {
    phoneVideo.muted = true;
    phoneVideo.playsInline = true;
    phoneVideo.srcObject = stream;
    phoneVideo.style.cssText = "position:fixed;top:20px;left:20px;width:160px;height:120px;object-fit:contain;background:black;z-index:1";
    const showPhonePreview = showCamera;
    if (showPhonePreview) document.body.appendChild(phoneVideo);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No video frame after 10s. Check Camo Studio output.")), 10000);
      const ready = () => {
        if (phoneVideo.readyState >= 2 && phoneVideo.videoWidth && phoneVideo.videoHeight) {
          clearTimeout(timer);
          resolve();
        }
      };
      phoneVideo.play().then(() => {
        if (phoneVideo.requestVideoFrameCallback) frameRequest = phoneVideo.requestVideoFrameCallback(ready);
        else { phoneVideo.onloadeddata = ready; ready(); }
      }).catch(e => { clearTimeout(timer); reject(e); });
    });
    if (showPhonePreview) {
      scanStatus.textContent = "iPhone live preview. Hold the letter steady…";
      await new Promise(resolve => setTimeout(resolve, PHONE_PREVIEW_MS));
    }
    const [track] = stream.getVideoTracks();
    if (track?.readyState === "ended") throw new Error("iPhone video disconnected. Reconnect Camo and try again.");
    return copyScanFrame(phoneVideo, phoneVideo.videoWidth, phoneVideo.videoHeight);
  } finally {
    if (frameRequest !== undefined) phoneVideo.cancelVideoFrameCallback(frameRequest);
    phoneVideo.onloadeddata = null;
    for (const track of stream.getTracks()) track.stop();
    phoneVideo.srcObject = null;
    phoneVideo.remove();
  }
}

async function readPhotoFrame(file) {
  const photo = await createImageBitmap(file);
  try {
    return copyScanFrame(photo, photo.width, photo.height);
  } finally {
    photo.close();
  }
}

function copyScanFrame(source, width, height) {
  if (!width || !height) throw new Error("No image frame available.");
  const scale = Math.min(1, 1100 / Math.max(width, height));
  const frame = document.createElement("canvas");
  frame.width = Math.round(width * scale);
  frame.height = Math.round(height * scale);
  frame.getContext("2d").drawImage(source, 0, 0, frame.width, frame.height);
  return frame;
}

async function scanPhoto(file) {
  const total = Object.keys(scanPlaces).length;
  if (testPhotoButton.disabled || scannedLetters.size === total) return;

  takePhotoButton.disabled = true;
  testPhotoButton.disabled = true;
  scanStatus.textContent = file ? "Reading photo…" : "Opening the iPhone camera…";

  let frame;
  try {
    frame = file ? await readPhotoFrame(file) : await capturePhoneFrame();
    scanStatus.textContent = file ? "Recognizing photo…" : "iPhone photo captured. Recognizing…";
    const letter = await recognizeTangram(frame, () => {
      scanStatus.textContent = "Loading the vision model. This can take a moment…";
    });

    if (!Object.hasOwn(scanPlaces, letter)) {
      scanStatus.textContent = "No letter recognized. Center one complete tangram letter and try again.";
      return;
    }

    const place = scanPlaces[letter].name;
    if (scannedLetters.has(letter)) {
      scanStatus.textContent = letter + " already scanned (" + place + ").";
      return;
    }

    scannedLetters.add(letter);
    refreshVesselBuffers(rotationAngle);
    scanProgress.textContent = scannedLetters.size + " / " + total + " scanned";
    scanStatus.textContent = "Recognized " + letter + " (" + place + ").";
    if (scannedLetters.size === total) {
      scanStatus.textContent += " All seven places are lit. Hover over a word to focus on its place.";
    }
  } catch (error) {
    if (frame) {
      scanStatus.textContent = "Could not recognize the photo. Try again with a plain background.";
    } else if (file) {
      scanStatus.textContent = "Could not read the photo. Choose a JPG, PNG, or WebP.";
    } else {
      scanStatus.textContent = cameraError(error);
    }
  } finally {
    const finished = scannedLetters.size === total;
    takePhotoButton.disabled = finished || !cameraStarted;
    testPhotoButton.disabled = finished;
  }
}

function createPlacePalette(hex) {
  const rgb = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
  const dark = relativeLuminance(pageColors.background[0]);
  const light = relativeLuminance(pageColors.background[1]);
  const luminance = relativeLuminance(rgb);
  const lightBackground = colorContrast(luminance, light) > colorContrast(luminance, dark);
  const lightInk = lightBackground ? rgb : readablePlaceColor(rgb, light, 0);
  const darkInk = lightBackground ? readablePlaceColor(rgb, dark, 255) : rgb;

  return {
    lightBackground,
    lightInk,
    darkInk,
    rgb: darkInk,
    ink: rgbHex(darkInk),
    focus: 0,
    startFocus: 0,
    opacity: 1
  };
}

function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function colorContrast(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function readablePlaceColor(rgb, background, target) {
  // Keep the hue legible when showing it on the opposite background.
  let ink = rgb;
  for (let blend = 0.05; colorContrast(relativeLuminance(ink), background) < 4.5; blend += 0.05) {
    ink = rgb.map(channel => Math.round(channel + (target - channel) * blend));
  }
  return ink;
}

function mixRgb(from, to, amount) {
  return from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount));
}

function rgbHex(rgb) {
  return "#" + rgb.map(channel => channel.toString(16).padStart(2, "0")).join("").toUpperCase();
}
