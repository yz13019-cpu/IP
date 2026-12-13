let scanPlaces;
let takePhotoButton, testPhotoButton, scanStatus, scanProgress;
let cameraListRequest;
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

  if (!camera) throw new Error(useCamo ? "Camo camera not found." : "Computer camera not found.");

  return cameras.getUserMedia({
    video: {
      deviceId: { exact: camera.deviceId },
      width: { ideal: useCamo ? 1280 : 640 },
      height: { ideal: useCamo ? 720 : 480 }
    }
  });
}

function findProjectCamera(devices, useCamo) {
  const cameras = devices.filter(device => device.kind === "videoinput" && device.label
    && device.deviceId && /camo/i.test(device.label) === useCamo);
  if (useCamo) return cameras[0];
  return cameras.find(device => /integrated|built.in|internal|facetime/i.test(device.label)) || cameras[0];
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
  const stream = await openProjectCamera(true);
  const phoneVideo = document.createElement("video");
  try {
    phoneVideo.muted = true;
    phoneVideo.playsInline = true;
    phoneVideo.srcObject = stream;
    await phoneVideo.play();
    return copyScanFrame(phoneVideo, phoneVideo.videoWidth, phoneVideo.videoHeight);
  } finally {
    for (const track of stream.getTracks()) track.stop();
    phoneVideo.srcObject = null;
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
      scanStatus.textContent = "Could not capture from the iPhone. Check the live preview in Camo Studio.";
    }
  } finally {
    const finished = scannedLetters.size === total;
    takePhotoButton.disabled = finished;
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
