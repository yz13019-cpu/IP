let handPose, video;
let hands = [];

let wordGroups = [];
let vesselLayers = [];

let progress = 0;
let targetProgress = 0;
let completed = false;

let rotationAngle = 0;
let renderedAngle = 0;
let rotationSpeed = 0;
let targetRotationSpeed = 0;

// ---------- Wheel Audio ----------
// Left: formation/disassembly. Right: rotation.
const wheelTracks = {
  left:  { file: "wheel_throwing02.mp3", volume: 0.60, start: 1.0 },
  right: { file: "wheel_throwing01.mp3", volume: 0.30, start: 0.0 }
};
let wheelAudioContext;

let rightRatio = null;
let leftRatio = null;

let cameraStarted = false;
let mouseMode = false;
let showUI = true;
let showCamera = true;
let swapHands = false;

let startButton;
let glyphAtlas;
let themeBlend = 0;
let pageBackground = "#000000";
let pageInk = rgbHex(pageColors.ink[0]);
let pointerOnVessel = false;
let focusedPlace;
let hoverCandidate;
let hoverCandidateAt = 0;
let focusStartedAt;

let lastDetection = -Infinity;
let lastRenderTime = -Infinity;

// ---------- Settings ----------

const LAYERS = 40;
const FONT_SIZE = 10;
const LETTER_GAP = 6;

// Hand sensitivity

const PINCH_MIN = 0.30;
const PINCH_MAX = 1.25;
const RELEASE_THRESHOLD = 0.45;

const MAX_ROTATION_SPEED = 1.0;
const ROTATION_FPS = 20;

// Rendering optimization

const GLYPH_SIZE = 24;
const SHADES = 16;
const THEME_TRANSITION_MS = 380;
const HOVER_ENTER_MS = 90;
const HOVER_LEAVE_MS = 150;

const keywords = [
  "time", "years", "return", "memory",
"teaching", "motherhood", "retirement", "journey",
"touch", "clay", "wheel", "practice",
"chance", "unpredictability", "accident",
"crack", "smoke", "fire", "imperfection", "beauty",
"curiosity", "patience", "passion", "discovery"
];

// ---------- Vessel Silhouette ----------

const profile = [
  [0.00, 0.31],
  [0.04, 0.42],
  [0.12, 0.61],
  [0.24, 0.83],
  [0.38, 0.97],
  [0.52, 1.00],
  [0.65, 0.97],
  [0.75, 0.83],
  [0.85, 0.58],
  [0.92, 0.39],
  [0.96, 0.36],
  [1.00, 0.38]
];

// ---------- Preload ----------

function preload() {
  scanPlaces = loadJSON("place-words.json");
  handPose = ml5.handPose({
    maxHands: 2,
    flipped: true
  });
}

// ---------- Setup ----------

function setup() {

  pixelDensity(1);
  const vesselCanvas = createCanvas(windowWidth, windowHeight);
  vesselCanvas.elt.addEventListener("pointermove", event => {
    pointerOnVessel = event.pointerType !== "touch";
  });
  vesselCanvas.elt.addEventListener("pointerleave", () => {
    pointerOnVessel = false;
  });
  frameRate(30);

  textFont("Georgia");
  textSize(FONT_SIZE);
  textAlign(CENTER, CENTER);

  setupScanner();
  createGlyphAtlas();
  createVessel();

  startButton = createButton("Start Gesture Camera");
  startButton.position(20, 20);
  startButton.mousePressed(startCamera);

  // Do not leave the wheel sound running if the browser tab is hidden.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAllWheelSounds();
  });
}

// ---------- Camera ----------

async function startCamera() {

  // Resume audio from the button click, before awaiting camera access.
  unlockWheelSound();
  if (cameraStarted) return;

  startButton.html("Opening Gesture Camera…");
  startButton.attribute("disabled", "");
  const gestureStatus = document.querySelector("#gesture-status");
  gestureStatus.textContent = "";

  let stream;
  try {
    stream = await openProjectCamera(false);
    video = createVideo([]);
    video.elt.muted = true;
    video.elt.playsInline = true;
    video.elt.srcObject = stream;
    video.size(640, 480);
    video.hide();
    await video.elt.play();
    handPose.detectStart(video, gotHands);
    cameraStarted = true;
    startButton.hide();
    if (!testPhotoButton.disabled && scannedLetters.size < Object.keys(scanPlaces).length) {
      takePhotoButton.disabled = false;
      scanStatus.textContent = "Aim your iPhone at one letter, then click Capture & Recognize.";
    }
  } catch (error) {
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
    }
    if (video) video.remove();
    video = undefined;
    startButton.html("Start Gesture Camera");
    startButton.removeAttribute("disabled");
    startButton.show();
    gestureStatus.textContent = "Could not open the computer camera. Check browser camera access.";
  }
}

function gotHands(results) {
  if (!cameraStarted) return;
  hands = results;
  lastDetection = millis();
}

// ---------- Main Loop ----------

function draw() {

  const previousProgress = progress;
  updateInteraction();

  progress = lerp(
    progress,
    targetProgress,
    0.18
  );

  if (abs(progress - targetProgress) < 0.002) {
    progress = targetProgress;
  }

  // Complete the vessel

  if (
    !completed &&
    targetProgress === 1 &&
    progress >= 0.995
  ) {
    completed = true;
    progress = 1;
  }

  const recolorVessel = updateVesselTheme();
  // Use the same repaint for rotation and color changes.
  if (completed) {
    updateRotation(recolorVessel);
  } else if (recolorVessel) {
    refreshVesselBuffers(renderedAngle);
  }

  // Follow actual formation and rotation, not just hand presence.
  updateWheelSound(abs(progress - previousProgress));

  background(pageBackground);

  textFont("Georgia");
  textSize(FONT_SIZE);
  textAlign(CENTER, CENTER);
  noStroke();

  drawVessel();

  if (showCamera && video) drawCamera();
  if (showUI) drawUI();
}

// ---------- Hand Tracking ----------

function getHandLabel(hand) {

  let label = hand.handedness;

  if (swapHands) {

    if (label === "Right") return "Left";
    if (label === "Left") return "Right";

  }

  return label;
}

function getHand(label) {

  // Ignore old tracking data

  if (millis() - lastDetection > 700) {
    return null;
  }

  return hands.find(
    hand => getHandLabel(hand) === label
  );
}

// Normalized thumb-index distance

function getPinch(hand) {

  if (!hand || !hand.keypoints) return null;

  const p = hand.keypoints;

  if (p.length < 21) return null;

  const thumb = p[4];
  const index = p[8];

  const wrist = p[0];
  const palm = p[9];

  const pinchDistance = dist(
    thumb.x, thumb.y,
    index.x, index.y
  );

  const palmSize = dist(
    wrist.x, wrist.y,
    palm.x, palm.y
  );

  if (palmSize < 5) return null;

  return pinchDistance / palmSize;
}

// ---------- Interaction ----------

function updateInteraction() {

  // Mouse testing without camera

  if (mouseMode) {

    const value = map(
      mouseX,
      0, width,
      0, 1,
      true
    );

    if (completed && value < 0.95) {
      releaseVessel();
    }

    targetProgress = completed ? 1 : value;

    targetRotationSpeed =
      completed && mouseIsPressed
        ? MAX_ROTATION_SPEED
        : 0;

    return;
  }

  // Read hands independently

  const rightHand = getHand("Right");
  const leftHand = getHand("Left");

  rightRatio = getPinch(rightHand);
  leftRatio = getPinch(leftHand);

  // ---------- Left Hand ----------
  // Formation and disassembly

  if (leftRatio !== null) {

    // Release completed vessel

    if (
      completed &&
      leftRatio > RELEASE_THRESHOLD
    ) {
      releaseVessel();
    }

    // Formation and disassembly

    if (!completed) {

      const value = map(
        leftRatio,
        PINCH_MIN,
        PINCH_MAX,
        1, 0,
        true
      );

      // Reduce small hand movements

      if (
        abs(value - targetProgress) > 0.02 ||
        value === 0 ||
        value === 1
      ) {
        targetProgress = value;
      }

    } else {

      targetProgress = 1;

    }

  } else {

    // Hold current shape when hand disappears

    targetProgress = progress;
  }

  // ---------- Right Hand ----------
  // Rotation

  if (completed && rightRatio !== null) {

    targetRotationSpeed = map(
      rightRatio,
      PINCH_MIN,
      PINCH_MAX,
      MAX_ROTATION_SPEED,
      0,
      true
    );

    if (targetRotationSpeed < 0.08) {
      targetRotationSpeed = 0;
    }

  } else {

    targetRotationSpeed = 0;
  }
}

// ---------- Release Vessel ----------

function releaseVessel() {

  completed = false;

  // Keep the last visible rotation angle

  rotationAngle = renderedAngle;

  // Stop rotation and audio during disassembly.

  rotationSpeed = 0;
  targetRotationSpeed = 0;
  stopWheelTrack(wheelTracks.right);
}

// ---------- Vessel Profile ----------

function getRadius(t) {

  for (let i = 0; i < profile.length - 1; i++) {

    const [a, r1] = profile[i];
    const [b, r2] = profile[i + 1];

    if (t >= a && t <= b) {

      return map(t, a, b, r1, r2);

    }
  }

  return 0.38;
}

// ---------- Letter Cache ----------

// Pre-render letters in different shades

function createGlyphAtlas() {

  glyphAtlas = createGraphics(
    GLYPH_SIZE * 26,
    GLYPH_SIZE * SHADES * 2
  );

  glyphAtlas.pixelDensity(1);
  glyphAtlas.clear();

  glyphAtlas.textFont("Georgia");
  glyphAtlas.textSize(FONT_SIZE);
  glyphAtlas.textAlign(CENTER, CENTER);
  glyphAtlas.noStroke();

  for (let theme = 0; theme < 2; theme++) {
    for (let shade = 0; shade < SHADES; shade++) {
      const brightness = map(shade, 0, SHADES - 1, 45, 240);
      const row = theme * SHADES + shade;
      glyphAtlas.fill(...neutralInk(brightness, theme));

      for (let i = 0; i < 26; i++) {
        glyphAtlas.text(
          String.fromCharCode(97 + i),
          i * GLYPH_SIZE + GLYPH_SIZE / 2,
          row * GLYPH_SIZE + GLYPH_SIZE / 2
        );
      }
    }
  }
}

function neutralInk(brightness, blend) {
  const value = lerp(20 + brightness * 0.82, 214 - brightness * 0.65, blend);
  return [value, value * 0.97, value * 0.90];
}

function drawGlyph(ctx, letter, x, y, depth) {

  const palette = placePalette[letter.place];
  const opacity = palette?.opacity ?? 1;
  if (opacity <= 0) return;

  if (scannedLetters.has(letter.place)) {
    ctx.fillStyle = palette.ink;
    ctx.globalAlpha = opacity * map(depth, -1, 1, 0.25, 1);
    ctx.fillText(letter.char, x, y);
  } else {
    const shade = constrain(round((depth + 1) * 0.5 * (SHADES - 1)), 0, SHADES - 1);
    if (themeBlend < 1) drawNeutralGlyph(ctx, letter, x, y, shade, opacity * (1 - themeBlend));
    if (themeBlend > 0) drawNeutralGlyph(ctx, letter, x, y, shade + SHADES, opacity * themeBlend);
  }
  ctx.globalAlpha = 1;
}

function drawNeutralGlyph(ctx, letter, x, y, shade, opacity) {
  ctx.globalAlpha = opacity;
  ctx.drawImage(
    glyphAtlas.canvas,

    letter.glyphIndex * GLYPH_SIZE,
    shade * GLYPH_SIZE,

    GLYPH_SIZE,
    GLYPH_SIZE,

    x - GLYPH_SIZE / 2,
    y - GLYPH_SIZE / 2,

    GLYPH_SIZE,
    GLYPH_SIZE
  );
}

// ---------- Generate Vessel ----------

function createVessel() {
  if (focusedPlace) startPlaceFocus(undefined, millis());
  hoverCandidate = undefined;

  // Release previous graphic buffers

  for (let layer of vesselLayers) {
    layer.buffer.remove();
  }

  wordGroups = [];
  vesselLayers = [];

  textFont("Georgia");
  textSize(FONT_SIZE);

  const cx = width / 2;
  const baseY = height * 0.83;

  const maxRadius = min(
    width * 0.28,
    height * 0.28,
    240
  );

  const vesselHeight = maxRadius * 2.1;

  let wordIndex = 0;

  for (let row = 0; row < LAYERS; row++) {

    const t = row / (LAYERS - 1);

    const radius = maxRadius * getRadius(t);
    const y = baseY - t * vesselHeight;

    const circumference = TWO_PI * radius;

    // Formation timing

    const start = t * 0.88;
    const end = min(1, start + 0.12);

    // Small graphics buffer for each coil

    const bw = ceil(radius * 2 + 30);
    const bh = ceil(radius * 0.38 + 30);

    const bx = cx - bw / 2;
    const by = y - bh / 2;

    const buffer = createGraphics(bw, bh);

    buffer.pixelDensity(1);
    buffer.clear();

    const layer = {

      buffer,

      x: bx,
      y: by,

      cx,
      cy: y,

      radius,

      start,
      end,

      letters: []

    };

    let offset = 0;

    while (offset < circumference) {

      const word =
        keywords[wordIndex % keywords.length];
      const place = scanPlaceByWord[word];

      const wordLength =
        word.length * LETTER_GAP;

      // Keep words complete

      if (offset + wordLength > circumference) {
        break;
      }

      const homeX = random(
        width * 0.08,
        width * 0.92
      );

      const homeY = random(
        height * 0.08,
        height * 0.92
      );
      const fullWidth = textWidth(word);

      const group = {

        word,
        place,
        homeX,
        homeY,
        fullWidth,

        start,
        end,

        alpha: random(65, 155),

        letters: []

      };

      // Convert words into individual letters

      for (let i = 0; i < word.length; i++) {

        const angle =
          (offset + i * LETTER_GAP) / radius;

        const halfWidth = textWidth(word[i]) / 2;
        const hx =
          homeX
          - fullWidth / 2
          + textWidth(word.substring(0, i))
          + halfWidth;

        const letter = {

          char: word[i],
          place,
          group,
          halfWidth,

          glyphIndex: word.charCodeAt(i) - 97,

          hx,
          hy: homeY,

          cosAngle: cos(angle),
          sinAngle: sin(angle),

          tx: 0,
          ty: 0,

          depth: 0,
          brightness: 0

        };

        group.letters.push(letter);
        layer.letters.push(letter);
      }

      wordGroups.push(group);

      offset += wordLength + LETTER_GAP;
      wordIndex++;
    }

    vesselLayers.push(layer);
  }

  // Generate cached ring images

  refreshVesselBuffers(rotationAngle);
}

// ---------- Update Rotated Positions ----------

function refreshVesselBuffers(angle) {

  const c = cos(angle);
  const s = sin(angle);

  for (let layer of vesselLayers) {

    const ctx = layer.buffer.drawingContext;

    layer.buffer.clear();
    ctx.font = FONT_SIZE + "px Georgia";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Update the target position of every letter

    for (let letter of layer.letters) {

      const rotatedCos =
        letter.cosAngle * c
        - letter.sinAngle * s;

      const depth =
        letter.sinAngle * c
        + letter.cosAngle * s;

      letter.tx =
        layer.cx + rotatedCos * layer.radius;

      letter.ty =
        layer.cy + depth * layer.radius * 0.19;

      letter.depth = depth;

      letter.brightness = map(
        depth,
        -1, 1,
        45, 240
      );
    }

    // Render back surface first
    // Then render front surface

    for (let pass = 0; pass < 2; pass++) {

      for (let letter of layer.letters) {

        if (pass === 0 && letter.depth >= 0) {
          continue;
        }

        if (pass === 1 && letter.depth < 0) {
          continue;
        }

        drawGlyph(

          ctx,

          letter,

          letter.tx - layer.x,
          letter.ty - layer.y,

          letter.depth

        );
      }
    }
  }

  renderedAngle = angle;
  lastRenderTime = millis();
}

// ---------- Word Hover ----------

function updateVesselTheme() {
  const now = millis();
  let place;
  if (pointerOnVessel && scannedLetters.size === Object.keys(scanPlaces).length) {
    // Visible words take priority when they overlap a hidden group.
    const word = wordAtPointer(mouseX, mouseY, focusedPlace)
      ?? (focusedPlace ? wordAtPointer(mouseX, mouseY) : undefined);
    place = word?.place;
  }
  if (place !== hoverCandidate) {
    hoverCandidate = place;
    hoverCandidateAt = now;
  }

  // A short grace period keeps narrow gaps between letters from flashing.
  const hoverDelay = hoverCandidate ? HOVER_ENTER_MS : HOVER_LEAVE_MS;
  if (hoverCandidate !== focusedPlace && now - hoverCandidateAt >= hoverDelay) {
    startPlaceFocus(hoverCandidate, now);
  }

  return animatePlaceFocus(now);
}

function startPlaceFocus(place, now) {
  focusedPlace = place;
  focusStartedAt = now;
  document.documentElement.dataset.theme = placePalette[place]?.lightBackground ? "light" : "dark";
  for (const palette of Object.values(placePalette)) {
    palette.startFocus = palette.focus;
  }
}

function animatePlaceFocus(now) {
  if (focusStartedAt === undefined) return false;

  const progress = transitionProgress(now, focusStartedAt);
  let totalFocus = 0;
  let lightFocus = 0;
  for (const [place, palette] of Object.entries(placePalette)) {
    palette.focus = lerp(palette.startFocus, place === focusedPlace ? 1 : 0, progress);
    totalFocus += palette.focus;
    if (palette.lightBackground) lightFocus += palette.focus;
  }
  for (const palette of Object.values(placePalette)) {
    palette.opacity = constrain(1 - totalFocus + palette.focus, 0, 1);
  }
  updateVesselPaint(totalFocus, lightFocus);
  if (progress === 1) focusStartedAt = undefined;
  return true;
}

function transitionProgress(now, start) {
  const progress = Math.min(1, (now - start) / THEME_TRANSITION_MS);
  return progress * progress * (3 - 2 * progress);
}

function updateVesselPaint(totalFocus, lightFocus) {
  const page = document.documentElement.style;
  const [charcoal, grayWhite] = pageColors.background;
  const darkFocus = totalFocus - lightFocus;
  pageBackground = rgbHex(charcoal.map((dark, i) =>
    Math.round(dark * darkFocus + grayWhite[i] * lightFocus)
  ));
  page.setProperty("--page-background", pageBackground);

  const blend = constrain(lightFocus, 0, 1);
  if (blend === themeBlend) return;

  themeBlend = blend;
  pageInk = rgbHex(mixRgb(...pageColors.ink, blend));
  page.setProperty("--page-ink", pageInk);
  page.setProperty("--page-border", rgbHex(mixRgb(...pageColors.border, blend)));

  for (const palette of Object.values(placePalette)) {
    palette.rgb = mixRgb(palette.darkInk, palette.lightInk, blend);
    palette.ink = rgbHex(palette.rgb);
  }
}

function wordAtPointer(x, y, place) {
  if (showCamera && video && x >= 20 && x <= 180 && y >= 20 && y <= 140) return;

  // Scattered and moving words are drawn above the cached rings.
  if (!completed) {
    for (let i = wordGroups.length - 1; i >= 0; i--) {
      const group = wordGroups[i];
      if (place && group.place !== place) continue;
      if (progress <= group.start) {
        if (overLetter(x, y, group.homeX, group.homeY, group.fullWidth / 2)) return group;
      } else if (progress < group.end) {
        const amount = wordFormation(group);
        for (const letter of group.letters) {
          const lx = lerp(letter.hx, letter.tx, amount);
          const ly = lerp(letter.hy, letter.ty, amount);
          if (overLetter(x, y, lx, ly, letter.halfWidth)) return group;
        }
      }
    }
  }

  for (let i = vesselLayers.length - 1; i >= 0; i--) {
    const layer = vesselLayers[i];
    if (progress < layer.end || x < layer.x || x > layer.x + layer.buffer.width
        || y < layer.y || y > layer.y + layer.buffer.height) continue;

    // Check the side drawn on top first.
    for (const front of [true, false]) {
      for (let j = layer.letters.length - 1; j >= 0; j--) {
        const letter = layer.letters[j];
        if (place && letter.place !== place) continue;
        if ((letter.depth >= 0) === front && overLetter(x, y, letter.tx, letter.ty, letter.halfWidth)) {
          return letter.group;
        }
      }
    }
  }
}

function overLetter(x, y, centerX, centerY, halfWidth) {
  return Math.abs(x - centerX) <= halfWidth + 3
    && Math.abs(y - centerY) <= FONT_SIZE / 2 + 2;
}

// ---------- Draw Vessel ----------

function drawVessel() {

  // Completed rings use cached images

  for (let layer of vesselLayers) {

    if (progress >= layer.end) {

      image(
        layer.buffer,
        layer.x,
        layer.y
      );

    }
  }

  // No scattered words when fully formed

  if (completed) return;

  // Scattered words and moving letters

  for (let group of wordGroups) {

    if (placePalette[group.place]?.opacity === 0) continue;

    if (progress <= group.start) {

      drawWord(group);

    } else if (progress < group.end) {

      drawMovingLetters(group);

    }
  }
}

// ---------- Scattered Words ----------

function drawWord(group) {

  noStroke();

  fillWordInk(group.place, 210, group.alpha, 255);

  text(
    group.word,
    group.homeX,
    group.homeY
  );
}

// ---------- Moving Letters ----------

function wordFormation(group) {
  const amount = map(progress, group.start, group.end, 0, 1, true);
  return amount * amount * (3 - 2 * amount);
}

function drawMovingLetters(group) {
  const amount = wordFormation(group);

  for (let letter of group.letters) {

    const x = lerp(
      letter.hx,
      letter.tx,
      amount
    );

    const y = lerp(
      letter.hy,
      letter.ty,
      amount
    );

    const b = lerp(
      210,
      letter.brightness,
      amount
    );

    const alpha = lerp(
      group.alpha,
      255,
      amount
    );

    const colorAlpha = lerp(255, map(letter.depth, -1, 1, 64, 255), amount);
    fillWordInk(group.place, b, alpha, colorAlpha);

    text(letter.char, x, y);
  }
}

function fillWordInk(place, brightness, neutralAlpha, colorAlpha) {
  const palette = placePalette[place];
  const opacity = palette?.opacity ?? 1;
  if (scannedLetters.has(place)) {
    fill(...palette.rgb, colorAlpha * opacity);
  } else {
    fill(...neutralInk(brightness, themeBlend), neutralAlpha * opacity);
  }
}

// ---------- Rotation ----------

function updateRotation(recolorVessel) {

  // Smooth acceleration and deceleration

  rotationSpeed = lerp(
    rotationSpeed,
    targetRotationSpeed,
    0.12
  );

  if (
    targetRotationSpeed === 0 &&
    rotationSpeed < 0.005
  ) {
    rotationSpeed = 0;
  }

  const dt = min(deltaTime / 1000, 0.1);

  rotationAngle += rotationSpeed * dt;

  // Redraw for rotation or a new theme shade.

  const angleChanged =
    abs(rotationAngle - renderedAngle) > 0.004;

  const enoughTime =
    millis() - lastRenderTime >= 1000 / ROTATION_FPS;

  if (
    recolorVessel ||
    (angleChanged && (enoughTime || rotationSpeed === 0))
  ) {

    refreshVesselBuffers(rotationAngle);

  }
}

// ---------- Wheel Sound (native Web Audio API) ----------

function unlockWheelSound() {
  try {
    if (!wheelAudioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      wheelAudioContext = new AudioContextClass();
    }

    // Resume on the camera button click or the mouse-mode key press.
    wheelAudioContext.resume().catch(error => {
      console.warn("Could not enable wheel audio:", error);
    });

    for (const track of Object.values(wheelTracks)) {
      if (track.buffer || track.loading) continue;
      track.loading = fetch(track.file)
        .then(response => {
          if (!response.ok) throw new Error(`${track.file}: ${response.status}`);
          return response.arrayBuffer();
        })
        .then(data => wheelAudioContext.decodeAudioData(data))
        .then(buffer => { track.buffer = buffer; })
        .catch(error => console.warn("Could not load wheel audio:", error))
        .finally(() => { track.loading = null; });
    }
  } catch (error) {
    console.warn("Wheel audio unavailable:", error);
  }
}

function updateWheelSound(formationDelta) {
  if (document.hidden) {
    stopAllWheelSounds();
    return;
  }

  // Left hand: play 02 only while the vessel forms or disassembles.
  const leftMoving = (mouseMode || leftRatio !== null) && formationDelta > 0.0005;
  const formationLevel = leftMoving
    ? constrain(formationDelta * 30, 0.18, 1)
    : 0;
  updateWheelTrack(wheelTracks.left, formationLevel);

  // Right hand: play 01 only while the completed vessel rotates.
  const rotationLevel = completed && rotationSpeed > 0
    ? constrain(rotationSpeed / MAX_ROTATION_SPEED, 0, 1)
    : 0;
  updateWheelTrack(wheelTracks.right, rotationLevel);
}

function updateWheelTrack(track, level) {
  if (level <= 0) {
    stopWheelTrack(track);
    return;
  }
  if (!wheelAudioContext || !track.buffer ||
      wheelAudioContext.state !== "running") return;

  const now = wheelAudioContext.currentTime;
  if (!track.source) {
    const source = wheelAudioContext.createBufferSource();
    const gain = wheelAudioContext.createGain();
    source.buffer = track.buffer;
    source.loop = true;
    source.loopStart = Math.min(track.start, track.buffer.duration / 2);
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(wheelAudioContext.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    track.source = source;
    track.gain = gain;
    source.start(now, source.loopStart);
  }
  // Change loudness, preserving the original pitch of each recording.
  track.gain.gain.setTargetAtTime(level * track.volume, now, 0.045);
}

function stopWheelTrack(track) {
  if (!track.source) return;
  const now = wheelAudioContext.currentTime;
  const { source, gain } = track;
  track.source = null;
  track.gain = null;
  // A short fade avoids an audible click when the gesture stops.
  const volume = gain.gain;
  if (typeof volume.cancelAndHoldAtTime === "function") {
    volume.cancelAndHoldAtTime(now);
  } else {
    const current = volume.value;
    volume.cancelScheduledValues(now);
    volume.setValueAtTime(current, now);
  }
  volume.linearRampToValueAtTime(0, now + 0.03);
  source.stop(now + 0.03);
}

function stopAllWheelSounds() {
  for (const track of Object.values(wheelTracks)) stopWheelTrack(track);
}

// ---------- Camera Preview ----------

function drawCamera() {

  if (video.elt.readyState < 2) return;

  const w = 160;
  const h = 120;

  const vw = video.elt.videoWidth || 640;
  const vh = video.elt.videoHeight || 480;

  push();

  translate(20 + w, 20);
  scale(-1, 1);

  image(video, 0, 0, w, h);

  pop();

  if (millis() - lastDetection > 700) return;

  for (let hand of hands) {

    const p = hand.keypoints;

    if (!p || p.length < 21) continue;

    const label = getHandLabel(hand);

    const thumb = p[4];
    const index = p[8];

    const tx = 20 + thumb.x / vw * w;
    const ty = 20 + thumb.y / vh * h;

    const ix = 20 + index.x / vw * w;
    const iy = 20 + index.y / vh * h;

    // Right hand: orange
    // Left hand: blue

    const col = label === "Right"
      ? color(230, 170, 100)
      : color(120, 190, 230);

    stroke(col);
    strokeWeight(2);

    line(tx, ty, ix, iy);

    noStroke();
    fill(col);

    circle(tx, ty, 6);
    circle(ix, iy, 6);

    textSize(10);

    text(
      label,
      (tx + ix) / 2,
      (ty + iy) / 2 - 12
    );
  }
}

// ---------- Debug Interface ----------

function drawUI() {

  noStroke();

  fill(pageInk);
  textSize(16);

  text(
    "THE SHAPE OF BECOMING",
    width / 2,
    35
  );

  textSize(12);
  fill(lerp(184, 61, themeBlend));

  let state;

  if (completed) {

    state = "ROTATION";

  } else if (targetProgress > progress + 0.01) {

    state = "FORMATION";

  } else if (targetProgress < progress - 0.01) {

    state = "DISASSEMBLY";

  } else {

    state = "STILL";

  }

  text(
    state,
    width / 2,
    height - 110
  );

  text(
    "Left hand: Form / Release",
    width / 2,
    height - 90
  );

  text(
    "Right hand: Rotate + Sound",
    width / 2,
    height - 75
  );

  fill(lerp(204, 57, themeBlend));

  text(
    `Formation: ${round(progress * 100)}%`,
    width / 2,
    height - 55
  );

  const rightText = rightRatio === null
    ? "--"
    : rightRatio.toFixed(2);

  const leftText = leftRatio === null
    ? "--"
    : leftRatio.toFixed(2);

  const trackingCount =
    millis() - lastDetection < 700
      ? hands.length
      : 0;

  fill(lerp(158, 91, themeBlend));

  text(
    `Hands: ${trackingCount} | Right: ${rightText} | Left: ${leftText}`,
    width / 2,
    height - 40
  );

  text(
    `Rotation: ${rotationSpeed.toFixed(2)} | FPS: ${round(frameRate())}`,
    width / 2,
    height - 25
  );

  text(
    "M: Mouse | V: Camera | H: UI | S: Swap | R: Reset",
    width / 2,
    height - 10
  );
}

// ---------- Controls ----------

function keyPressed() {

  switch (key.toLowerCase()) {

    case "m":
      mouseMode = !mouseMode;
      if (mouseMode) unlockWheelSound();
      break;

    case "v":
      showCamera = !showCamera;
      break;

    case "h":
      showUI = !showUI;
      break;

    case "s":
      swapHands = !swapHands;
      break;

    case "r":
      resetVessel();
      break;
  }
}

// ---------- Reset ----------

function resetVessel() {

  progress = 0;
  targetProgress = 0;

  completed = false;

  rotationAngle = 0;
  renderedAngle = 0;

  rotationSpeed = 0;
  targetRotationSpeed = 0;
  stopAllWheelSounds();

  createVessel();
}

// ---------- Resize ----------

function windowResized() {

  resizeCanvas(
    windowWidth,
    windowHeight
  );

  createVessel();
}
