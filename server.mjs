import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const port = Number(process.env.PORT || 8924);

const files = {
  "/CeramicProject/wheel_throwing01.mp3": ["CeramicProject/wheel_throwing01.mp3", "audio/mpeg"],
  "/CeramicProject/wheel_throwing02.mp3": ["CeramicProject/wheel_throwing02.mp3", "audio/mpeg"],
  "/": ["index.html", "text/html"],
  "/index.html": ["index.html", "text/html"],
  "/CeramicProject/CeramicProject.html": ["CeramicProject/CeramicProject.html", "text/html"],
  "/CeramicProject/sketch02.js": ["CeramicProject/sketch02.js", "text/javascript"],
  "/CeramicProject/tangram.js": ["CeramicProject/tangram.js", "text/javascript"],
  "/CeramicProject/scan.js": ["CeramicProject/scan.js", "text/javascript"],
  "/CeramicProject/place-words.json": ["CeramicProject/place-words.json", "application/json"]
};

export const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    if (req.method !== "GET" || !Object.hasOwn(files, path)) {
      res.writeHead(404).end();
      return;
    }

    const [filename, mime] = files[path];
    const content = await readFile(new URL(filename, import.meta.url));
    res.writeHead(200, { "Content-Type": mime === "audio/mpeg" ? mime : mime + "; charset=utf-8" }).end(content);
  } catch (error) {
    res.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => {
  console.log("http://127.0.0.1:" + server.address().port + "/CeramicProject/CeramicProject.html");
});
