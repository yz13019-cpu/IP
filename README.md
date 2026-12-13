# Ceramic Tangram Recognition

1. Open Camo Camera on your iPhone and confirm that Camo Studio shows a live preview on Windows.
2. Run `node server.mjs` in the project folder, or open `CeramicProject/CeramicProject.html` with Live Server in VS Code.
3. Open the [ceramic page](http://127.0.0.1:8924/CeramicProject/CeramicProject.html). Click **Start Gesture Camera** to use the computer camera for hand tracking.
4. Place one complete tangram letter in the iPhone preview in Camo Studio. Click **Capture & Recognize** to take one frame from Camo. The page releases the phone camera after taking the photo. You can scan without starting the gesture camera. To scan a saved JPG, PNG, or WebP, click **Test a Photo**.

Photos stay in the browser. The page compares each photo with seven reference outlines. If the first comparison is unclear, it loads the [ISNet vision model](https://huggingface.co/onnx-community/ISNet-ONNX) through Transformers.js `pipeline()` to remove the background and try again. Downloading the model requires internet access. The page runs without Ollama or an API key.

The status shows the recognized letter and place, whether it was already scanned, or whether to try another photo. Each new letter colors its words against a black background. Progress counts each letter once. After all seven letters are scanned, hover over a word to show only its place and switch to its background. Move away to return to black and see all seven place colors again. Press **R** to reset the vessel shape, or refresh the page to start a new round.

The places, colors, and 24 words are in `CeramicProject/place-words.json`. The reference outlines are in `CeramicProject/tangram.js`.
