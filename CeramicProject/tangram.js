const modelURL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
const shapeSize = 48;
let tangramModel;

// Outlines traced from tangram-guide.png. O and P also have an empty center.
const tangramShapes = {
  W: [[[11, 68], [54, 68], [77, 89], [120, 46], [164, 89], [186, 68], [229, 68], [164, 133], [120, 90], [77, 133]]],
  C: [[[310, 65], [355, 20], [387, 20], [409, 42], [387, 65], [387, 51], [355, 51], [355, 110], [374, 129], [406, 97], [406, 129], [374, 161], [342, 161], [310, 129]]],
  G: [[[550, 21], [618, 21], [643, 45], [618, 69], [596, 46], [574, 68], [574, 117], [582, 125], [600, 109], [582, 85], [650, 85], [643, 93], [643, 162], [574, 162], [550, 136]]],
  L: [[[752, 20], [858, 20], [823, 55], [823, 125], [894, 125], [928, 160], [752, 160], [787, 125], [787, 55]]],
  O: [[[50, 252], [102, 200], [139, 200], [175, 236], [175, 275], [191, 290], [138, 341], [102, 341], [65, 305], [65, 268]], [[102, 237], [138, 237], [138, 304], [102, 304]]],
  H: [[[307, 199], [342, 199], [342, 234], [377, 234], [388, 223], [364, 199], [413, 199], [413, 340], [378, 305], [378, 271], [342, 271], [342, 305], [307, 340]]],
  P: [[[547, 199], [617, 199], [653, 234], [653, 270], [617, 306], [583, 306], [583, 340], [547, 340]], [[583, 235], [617, 235], [617, 269], [583, 269]]]
};

async function loadTangramModel() {
  const module = await import(modelURL);
  return module.pipeline("background-removal", "onnx-community/ISNet-ONNX", {
    dtype: "q8"
  });
}

async function recognizeTangram(frame, onModelLoading) {
  const pixels = tangramPixels(frame);
  const masks = tangramMasks(pixels);
  const letter = matchTangram(masks, pixels.width, pixels.height);
  if (letter) return letter;

  // Use the vision model when the pieces and background are similar in color.
  if (!tangramModel) {
    onModelLoading();
    tangramModel = loadTangramModel().catch(error => {
      tangramModel = undefined;
      throw error;
    });
  }
  const model = await tangramModel;
  const [cutout] = await model([frame]);
  const foreground = tangramPixels(cutout.toCanvas());
  const alpha = new Uint8Array(foreground.width * foreground.height);
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = foreground.data[i * 4 + 3] >= 128;
  }
  return matchTangram([alpha], foreground.width, foreground.height);
}

function tangramPixels(source) {
  const canvas = document.createElement("canvas");
  const scale = 144 / Math.max(source.width, source.height);
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function tangramMasks({ data, width, height }) {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const j = i * 4;
    gray[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  }
  const masks = [];
  for (const level of [80, 115, 150, 180, 205, 225]) {
    for (const light of [true, false]) {
      const mask = gray.map(value => light ? value > level : value < level);
      masks.push(closeTangramGaps(mask, width, height));
    }
  }
  return masks;
}

// Join narrow seams between neighboring tangram pieces.
function closeTangramGaps(mask, width, height) {
  const expanded = mask.slice();
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    if (i % width > 0) expanded[i - 1] = 1;
    if (i % width < width - 1) expanded[i + 1] = 1;
    if (i >= width) expanded[i - width] = 1;
    if (i < mask.length - width) expanded[i + width] = 1;
  }
  for (let i = 0; i < mask.length; i++) {
    const x = i % width;
    if (i < width || i >= width * (height - 1) || x === 0 || x === width - 1) continue;
    mask[i] = expanded[i] && expanded[i - 1] && expanded[i + 1]
      && expanded[i - width] && expanded[i + width];
  }
  return mask;
}

function tangramParts(mask, width, height) {
  const parts = [];
  const labels = new Uint16Array(mask.length);
  for (let first = 0; first < mask.length; first++) {
    if (!mask[first] || labels[first]) continue;
    const part = [first];
    const id = parts.length + 1;
    labels[first] = id;
    let left = first % width;
    let right = left;
    let top = Math.floor(first / width);
    let bottom = top;
    for (const i of part) {
      const x = i % width;
      const y = Math.floor(i / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      const neighbors = [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        i - width,
        i + width
      ];
      for (const j of neighbors) {
        if (mask[j] && !labels[j]) {
          labels[j] = id;
          part.push(j);
        }
      }
    }
    parts.push({ id, area: part.length, left, right, top, bottom });
  }

  return parts
    .filter(part => part.area >= mask.length * 0.045 && part.area < mask.length * 0.65)
    .sort((a, b) => b.area - a.area)
    .slice(0, 2)
    .map(({ id, left, right, top, bottom }) => {
      return normalTangram(right - left + 1, bottom - top + 1, (x, y) => {
        return labels[(top + y) * width + left + x] === id;
      });
    });
}

function normalTangram(width, height, filled) {
  const result = new Uint8Array(shapeSize * shapeSize);
  const scale = (shapeSize - 4) / Math.max(width, height);
  const offsetX = (shapeSize - width * scale) / 2;
  const offsetY = (shapeSize - height * scale) / 2;
  for (let y = 0; y < shapeSize; y++) {
    for (let x = 0; x < shapeSize; x++) {
      const px = Math.floor((x + 0.5 - offsetX) / scale);
      const py = Math.floor((y + 0.5 - offsetY) / scale);
      if (px >= 0 && px < width && py >= 0 && py < height) {
        result[y * shapeSize + x] = filled(px, py);
      }
    }
  }
  return result;
}

function tangramReferences() {
  const references = {};
  for (const [letter, paths] of Object.entries(tangramShapes)) {
    references[letter] = [];
    for (const degrees of [-12, -6, 0, 6, 12]) {
      for (const aspect of [0.87, 1, 1.15]) {
        const angle = degrees * Math.PI / 180;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const rotated = paths.map(path => path.map(([x, y]) => [
          x * aspect * c - y * s, x * aspect * s + y * c
        ]));
        const points = rotated.flat();
        const xs = points.map(point => point[0]);
        const ys = points.map(point => point[1]);
        const left = Math.min(...xs);
        const top = Math.min(...ys);
        const width = Math.max(...xs) - left;
        const height = Math.max(...ys) - top;
        references[letter].push(normalTangram(width, height, (x, y) => {
          return rotated.reduce((inside, path) => inside !== insideTangram(x + left, y + top, path), false);
        }));
      }
    }
  }
  return references;
}

function insideTangram(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i];
    const [c, d] = points[j];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) inside = !inside;
  }
  return inside;
}

const tangramTemplates = tangramReferences();

function matchTangram(masks, width, height) {
  const shapes = masks.flatMap(mask => tangramParts(mask, width, height));
  const ranked = Object.entries(tangramTemplates).map(([letter, templates]) => {
    let best = 0;
    for (const shape of shapes) {
      for (const template of templates) {
        let shared = 0;
        let total = 0;
        for (let i = 0; i < shape.length; i++) {
          shared += shape[i] & template[i];
          total += shape[i] | template[i];
        }
        best = Math.max(best, shared / total);
      }
    }
    return { letter, score: best };
  }).sort((a, b) => b.score - a.score);

  if (ranked[0].score >= 0.7 && ranked[0].score - ranked[1].score >= 0.075) {
    return ranked[0].letter;
  }
  return null;
}
