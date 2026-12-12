let handPose, video;
let hands = [];

let wordGroups = [];
let vesselLayers = [];

let progress = 0;
let targetProgress = 0;
let handRatio = 0;

let cameraStarted = false;
let mouseMode = false;
let showUI = true;
let showCamera = false;

let startButton;

// ---------- Settings ----------

const LAYERS = 40;
const FONT_SIZE = 10;
const LETTER_GAP = 6;

const MIN_DISTANCE = 2.0;
const MAX_DISTANCE = 5.5;

const keywords = [
  "curiosity",
  "knowledge",
  "learning",
  "experience",
  "patience",
  "passion",
  "journey",
  "practice",
  "touch",
  "material",
  "connection",
  "community",
  "sharing",
  "discovery",
  "care",
  "failure",
  "repair",
  "growth",
  "transformation",
  "memory"
];

// Vessel silhouette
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

// ---------- Setup ----------

function setup() {
  pixelDensity(1);
  createCanvas(windowWidth, windowHeight);
  frameRate(30);

  textFont("Georgia");
  textSize(FONT_SIZE);
  textAlign(CENTER, CENTER);

  createVessel();

  startButton = createButton("Start Camera");
  startButton.position(20, 20);
  startButton.mousePressed(startCamera);
}

// ---------- Camera ----------

async function startCamera() {

  if (cameraStarted) return;

  startButton.html("Loading...");
  startButton.attribute("disabled", "");

  try {

    handPose = await ml5.handPose({
      maxHands: 2,
      flipped: true
    });

    video = createCapture(VIDEO, () => {

      handPose.detectStart(video, results => {
        hands = results;
      });

      cameraStarted = true;
      startButton.hide();

    });

    video.size(320, 240);
    video.hide();

  } catch (error) {

    console.error(error);

    startButton.html("Retry Camera");
    startButton.removeAttribute("disabled");

  }
}

// ---------- Main Loop ----------

function draw() {

  background(8);

  updateInteraction();

  progress = lerp(progress, targetProgress, 0.18);

  if (abs(progress - targetProgress) < 0.002) {
    progress = targetProgress;
  }

  // Render completed layers as cached images
  for (let layer of vesselLayers) {

    if (progress >= layer.end) {
      image(layer.buffer, layer.x, layer.y);
    }

  }

  // Render scattered words and moving letters
  for (let group of wordGroups) {

    if (progress <= group.start) {

      drawWord(group);

    } else if (progress < group.end) {

      drawMovingLetters(group);

    }

  }

  if (showCamera && video) drawCamera();
  if (showUI) drawUI();
}

// ---------- Hand Tracking ----------

function getPalm(hand) {

  const p = hand.keypoints;

  return {
    x: (p[0].x + p[5].x + p[9].x +
        p[13].x + p[17].x) / 5,

    y: (p[0].y + p[5].y + p[9].y +
        p[13].y + p[17].y) / 5,

    size: dist(
      p[0].x, p[0].y,
      p[9].x, p[9].y
    )
  };
}

function updateInteraction() {

  // Mouse test
  if (mouseMode) {

    targetProgress = map(
      mouseX, 0, width, 0, 1, true
    );

    return;
  }

  if (hands.length < 2) return;

  let a = getPalm(hands[0]);
  let b = getPalm(hands[1]);

  let palmSize = (a.size + b.size) / 2;

  if (palmSize < 5) return;

  handRatio = dist(a.x, a.y, b.x, b.y) / palmSize;

  let value = map(
    handRatio,
    MIN_DISTANCE,
    MAX_DISTANCE,
    1, 0, true
  );

  if (
    abs(value - targetProgress) > 0.025 ||
    value === 0 ||
    value === 1
  ) {
    targetProgress = value;
  }
}

// ---------- Vessel Profile ----------

function getRadius(t) {

  for (let i = 0; i < profile.length - 1; i++) {

    let [a, r1] = profile[i];
    let [b, r2] = profile[i + 1];

    if (t >= a && t <= b) {
      return map(t, a, b, r1, r2);
    }

  }

  return 0.38;
}

// ---------- Generate Vessel ----------

function createVessel() {

  // Release old graphics buffers
  for (let layer of vesselLayers) {
    layer.buffer.remove();
  }

  wordGroups = [];
  vesselLayers = [];

  textSize(FONT_SIZE);

  let cx = width / 2;
  let baseY = height * 0.83;

  let maxRadius = min(
    width * 0.28,
    height * 0.28,
    240
  );

  let vesselHeight = maxRadius * 2.1;
  let wordIndex = 0;

  for (let row = 0; row < LAYERS; row++) {

    let t = row / (LAYERS - 1);

    let radius = maxRadius * getRadius(t);
    let y = baseY - t * vesselHeight;

    let circumference = TWO_PI * radius;

    // Each layer has its own formation time
    let start = t * 0.88;
    let end = start + 0.12;

    // Small graphics buffer for one ring
    let bw = ceil(radius * 2 + 30);
    let bh = ceil(radius * 0.38 + 30);

    let bx = cx - bw / 2;
    let by = y - bh / 2;

    let buffer = createGraphics(bw, bh);

    buffer.pixelDensity(1);
    buffer.clear();
    buffer.textFont("Georgia");
    buffer.textSize(FONT_SIZE);
    buffer.textAlign(CENTER, CENTER);
    buffer.noStroke();

    let offset = 0;
    let layerLetters = [];

    while (offset < circumference) {

      let word = keywords[wordIndex % keywords.length];

      let wordLength = word.length * LETTER_GAP;

      // Keep each word complete
      if (offset + wordLength > circumference) break;

      let homeX = random(width * 0.08, width * 0.92);
      let homeY = random(height * 0.08, height * 0.92);

      let group = {
        word,
        homeX,
        homeY,
        start,
        end,
        alpha: random(65, 155),
        letters: []
      };

      // Convert actual word into letters
      for (let i = 0; i < word.length; i++) {

        let angle =
          (offset + i * LETTER_GAP) / radius;

        let depth = sin(angle);

        let tx = cx + cos(angle) * radius;
        let ty = y + depth * radius * 0.19;

        // Original letter position inside word
        let before = word.substring(0, i);

        let hx = homeX
          - textWidth(word) / 2
          + textWidth(before)
          + textWidth(word[i]) / 2;

        let brightness = map(depth, -1, 1, 45, 240);

        let letter = {
          char: word[i],

          hx,
          hy: homeY,

          tx,
          ty,

          depth,
          brightness
        };

        group.letters.push(letter);
        layerLetters.push(letter);

      }

      wordGroups.push(group);

      offset += wordLength + LETTER_GAP;
      wordIndex++;

    }

    // Render back surface first
    layerLetters.sort((a, b) => a.depth - b.depth);

    for (let letter of layerLetters) {

      let b = letter.brightness;

      buffer.fill(b, b * 0.97, b * 0.90);

      buffer.text(
        letter.char,
        letter.tx - bx,
        letter.ty - by
      );

    }

    vesselLayers.push({
      buffer,
      x: bx,
      y: by,
      start,
      end
    });

  }
}

// ---------- Scattered Words ----------

function drawWord(group) {

  noStroke();

  fill(210, 205, 190, group.alpha);

  textSize(FONT_SIZE);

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
    0, 1, true
  );

  // Smooth movement
  amount = amount * amount * (3 - 2 * amount);

  noStroke();
  textSize(FONT_SIZE);

  for (let letter of group.letters) {

    let x = lerp(letter.hx, letter.tx, amount);
    let y = lerp(letter.hy, letter.ty, amount);

    let b = lerp(
      210,
      letter.brightness,
      amount
    );

    let alpha = lerp(
      group.alpha,
      255,
      amount
    );

    fill(b, b * 0.97, b * 0.90, alpha);

    text(letter.char, x, y);

  }
}

// ---------- Camera Preview ----------

function drawCamera() {

  push();

  translate(180, 20);
  scale(-1, 1);

  image(video, 0, 0, 160, 120);

  pop();

  let centers = hands.map(getPalm);

  fill(255, 170, 100);
  noStroke();

  for (let p of centers) {

    circle(
      20 + p.x / 320 * 160,
      20 + p.y / 240 * 120,
      7
    );

  }
}

// ---------- Debug Interface ----------

function drawUI() {

  noStroke();
  fill(200);
  textSize(16);

  text(
    "THE SHAPE OF BECOMING",
    width / 2, 35
  );

  textSize(12);

  text(
    `Formation: ${round(progress * 100)}%`,
    width / 2, height - 65
  );

  fill(140);

  text(
    `Hands: ${hands.length} | Ratio: ${handRatio.toFixed(2)} | FPS: ${round(frameRate())}`,
    width / 2, height - 45
  );

  text(
    `Words: ${wordGroups.length}`,
    width / 2, height - 30
  );

  text(
    "M: Mouse   V: Camera   H: Hide UI   R: Reset",
    width / 2, height - 15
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

    case "r":
      progress = targetProgress = 0;
      createVessel();
      break;

  }
}

function windowResized() {

  resizeCanvas(windowWidth, windowHeight);
  createVessel();

}