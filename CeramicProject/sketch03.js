let windSound;
let waterSound;
let windFilter;
let waterFilter;

let audioReady = false;
let audioLoading = false;
let lastAudioUpdate = -Infinity;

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

let rightRatio = null;
let leftRatio = null;

let cameraStarted = false;
let mouseMode = false;
let showUI = true;
let showCamera = true;
let swapHands = false;

let startButton;
let glyphAtlas;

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
  handPose = ml5.handPose({
    maxHands: 2,
    flipped: true
  });
}

// ---------- Setup ----------

function setup() {

  pixelDensity(1);
  createCanvas(windowWidth, windowHeight);
  frameRate(30);

  textFont("Georgia");
  textSize(FONT_SIZE);
  textAlign(CENTER, CENTER);

  createGlyphAtlas();
  createVessel();

  startButton = createButton("Start Camera");
  startButton.position(20, 20);
  startButton.mousePressed(startCamera);
}

// ---------- Camera ----------

function startCamera() {

  startNatureAudio();

  if (cameraStarted) return;

  // 기존 카메라 코드 그대로 유지

  startButton.html("Loading...");
  startButton.attribute("disabled", "");

  video = createCapture({
    video: {
      width: 640,
      height: 480
    },
    audio: false
  }, () => {

    handPose.detectStart(video, gotHands);

    cameraStarted = true;
    startButton.hide();

    console.log("Camera started");
  });

  video.size(640, 480);
  video.hide();
}

function gotHands(results) {
  hands = results;
  lastDetection = millis();
}

// ---------- Main Loop ----------

function draw() {

  background(8);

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

  // Rotate only when fully formed

  if (completed) {
    updateRotation();
  }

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

  // ---------- Right Hand ----------
  // Formation and disassembly

  if (rightRatio !== null) {

    // Release completed vessel

    if (
      completed &&
      rightRatio > RELEASE_THRESHOLD
    ) {
      releaseVessel();
    }

    // Formation and disassembly

    if (!completed) {

      const value = map(
        rightRatio,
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

  // ---------- Left Hand ----------
  // Rotation

  if (completed && leftRatio !== null) {

    targetRotationSpeed = map(
      leftRatio,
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

  // Stop rotation during disassembly

  rotationSpeed = 0;
  targetRotationSpeed = 0;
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
    GLYPH_SIZE * SHADES
  );

  glyphAtlas.pixelDensity(1);
  glyphAtlas.clear();

  glyphAtlas.textFont("Georgia");
  glyphAtlas.textSize(FONT_SIZE);
  glyphAtlas.textAlign(CENTER, CENTER);
  glyphAtlas.noStroke();

  for (let s = 0; s < SHADES; s++) {

    const b = map(
      s,
      0, SHADES - 1,
      45, 240
    );

    glyphAtlas.fill(
      b,
      b * 0.97,
      b * 0.90
    );

    for (let i = 0; i < 26; i++) {

      const char =
        String.fromCharCode(97 + i);

      glyphAtlas.text(
        char,
        i * GLYPH_SIZE + GLYPH_SIZE / 2,
        s * GLYPH_SIZE + GLYPH_SIZE / 2
      );
    }
  }
}

function drawGlyph(ctx, letter, x, y, depth) {

  const shade = constrain(
    round(
      (depth + 1) * 0.5 * (SHADES - 1)
    ),
    0,
    SHADES - 1
  );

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

      const group = {

        word,
        homeX,
        homeY,

        start,
        end,

        alpha: random(65, 155),

        letters: []

      };

      const fullWidth = textWidth(word);

      // Convert words into individual letters

      for (let i = 0; i < word.length; i++) {

        const angle =
          (offset + i * LETTER_GAP) / radius;

        const hx =
          homeX
          - fullWidth / 2
          + textWidth(word.substring(0, i))
          + textWidth(word[i]) / 2;

        const letter = {

          char: word[i],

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

  fill(
    210,
    205,
    190,
    group.alpha
  );

  text(
    group.word,
    group.homeX,
    group.homeY
  );
}

// ---------- Moving Letters ----------

function drawMovingLetters(group) {

  let amount = map(
    progress,
    group.start,
    group.end,
    0, 1,
    true
  );

  // Smooth formation and disassembly

  amount = amount * amount * (3 - 2 * amount);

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

    fill(
      b,
      b * 0.97,
      b * 0.90,
      alpha
    );

    text(letter.char, x, y);
  }
}

// ---------- Rotation ----------

function updateRotation() {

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

  // Update only when angle changes

  const angleChanged =
    abs(rotationAngle - renderedAngle) > 0.004;

  const enoughTime =
    millis() - lastRenderTime >= 1000 / ROTATION_FPS;

  if (
    angleChanged &&
    (enoughTime || rotationSpeed === 0)
  ) {

    refreshVesselBuffers(rotationAngle);

  }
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

  fill(210, 205, 190);
  textSize(16);

  text(
    "THE SHAPE OF BECOMING",
    width / 2,
    35
  );

  textSize(12);
  fill(190);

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
    "Right hand: Form / Release",
    width / 2,
    height - 90
  );

  text(
    "Left hand: Rotate",
    width / 2,
    height - 75
  );

  fill(210);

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

  fill(140);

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

// ---------- Sound Setup ----------

async function startNatureAudio() {

  if (audioReady || audioLoading) return;

  audioLoading = true;

  try {

    await Tone.start();

    // Wind filter
    windFilter = new Tone.Filter(
      2500, "lowpass"
    ).toDestination();

    // Water filter
    waterFilter = new Tone.Filter(
      4000, "lowpass"
    ).toDestination();

    // Wind sound
    windSound = new Tone.Player({
      url: "assets/wind.wav",
      loop: true,
      fadeIn: 2,
      fadeOut: 2,
      volume: -6
    }).connect(windFilter);

    // Water sound
    waterSound = new Tone.Player({
      url: "assets/water.wav",
      loop: true,
      fadeIn: 2,
      fadeOut: 2,
      volume: 8
    }).connect(waterFilter);

    await Tone.loaded();

    let startTime = Tone.now() + 0.1;

    windSound.start(startTime);
    waterSound.start(startTime);

    audioReady = true;

    console.log("Nature sounds loaded");

  } catch (error) {

    console.error("Audio error:", error);

    if (windSound) windSound.dispose();
    if (waterSound) waterSound.dispose();
    if (windFilter) windFilter.dispose();
    if (waterFilter) waterFilter.dispose();

  } finally {

    audioLoading = false;

  }
}