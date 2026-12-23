// Krip-pad Studio — WebSerial (połączenie USB jak w micro:bit)
(function () {
    const connectBtn = document.getElementById("connect-btn");
    const importBtn = document.getElementById("import-json");
    const importFileInput = document.getElementById("import-json-file");
    const exportBtn = document.getElementById("export-json");
    const deviceNameEl = document.getElementById("device-name");
    const webserialWarning = document.getElementById("webserial-warning");
    const statusDot = document.getElementById("status-dot");
    const statusText = document.getElementById("status-text");
    const message = document.getElementById("message");

    const keyElements = document.querySelectorAll(".key");
    const selects = document.querySelectorAll(".key-select");
    const presetButtons = document.querySelectorAll(".key-preset");
    const displayMode = document.getElementById("display-mode");
    const displaySpeed = document.getElementById("display-speed");
    const speedValue = document.getElementById("speed-value");
    const idleTime = document.getElementById("idle-time");
    const idleValue = document.getElementById("idle-value");

    const ledPreview = document.getElementById("led-preview");
    const ledState = document.getElementById("led-state");
    const ledRgb = document.getElementById("led-rgb");
    const ledMode = document.getElementById("led-mode");
    const ledBrightness = document.getElementById("led-brightness");
    const ledBrightnessValue = document.getElementById("led-brightness-value");
    const ledStaticSettings = document.getElementById("led-static-settings");
    const ledStatusSettings = document.getElementById("led-status-settings");
    const ledColorInputs = document.querySelectorAll(".led-color");

    const editor = document.getElementById("oled-editor");
    const ctx = editor.getContext("2d");
    const frameNumber = document.getElementById("frame-number");
    const storedInfo = document.getElementById("stored-info");
    const drawTool = document.getElementById("draw-tool");
    const eraseTool = document.getElementById("erase-tool");
    const clearFrame = document.getElementById("clear-frame");
    const invertFrame = document.getElementById("invert-frame");
    const flipFrame = document.getElementById("flip-frame");
    const shiftLeftBtn = document.getElementById("shift-left");
    const shiftUpBtn = document.getElementById("shift-up");
    const shiftDownBtn = document.getElementById("shift-down");
    const shiftRightBtn = document.getElementById("shift-right");
    const prevFrame = document.getElementById("prev-frame");
    const nextFrame = document.getElementById("next-frame");
    const addFrame = document.getElementById("add-frame");
    const duplicateFrame = document.getElementById("duplicate-frame");
    const deleteFrame = document.getElementById("delete-frame");
    const previewAnimation = document.getElementById("preview-animation");
    const importImageBtn = document.getElementById("import-image");
    const imageFileInput = document.getElementById("image-file");
    const importVideoBtn = document.getElementById("import-video");
    const videoFileInput = document.getElementById("video-file");
    const videoFramesInput = document.getElementById("video-frames");
    const imgFit = document.getElementById("img-fit");
    const imgAlgo = document.getElementById("img-algo");
    const imgThreshold = document.getElementById("img-threshold");
    const imgInvert = document.getElementById("img-invert");
    const oledTextInput = document.getElementById("oled-text-input");
    const stampTextBtn = document.getElementById("stamp-text");
    const loadFramesButton = document.getElementById("load-frames");
    const saveFramesButton = document.getElementById("save-frames");
    const importAnimBinBtn = document.getElementById("import-anim-bin");
    const animBinFileInput = document.getElementById("anim-bin-file");
    const exportAnimBinBtn = document.getElementById("export-anim-bin");
    const exportSheetPngBtn = document.getElementById("export-sheet-png");
    const downloadBinButton = document.getElementById("download-bin");

    const OLED_WIDTH = 128;
    const OLED_HEIGHT = 32;
    const FRAME_BYTES = 512;
    const MAX_FRAMES = 250;
    const EDIT_SCALE = 4;
    const CMD_TIMEOUT_MS = 2500;

    if (!("serial" in navigator)) {
        webserialWarning.classList.remove("is-hidden");
        connectBtn.disabled = true;
    }

    const keyOptions = [
        ["wyłączony", 0],
        ["A", 4], ["B", 5], ["C", 6], ["D", 7], ["E", 8], ["F", 9], ["G", 10], ["H", 11], ["I", 12], ["J", 13],
        ["K", 14], ["L", 15], ["M", 16], ["N", 17], ["O", 18], ["P", 19], ["Q", 20], ["R", 21], ["S", 22], ["T", 23],
        ["U", 24], ["V", 25], ["W", 26], ["X", 27], ["Y", 28], ["Z", 29],
        ["1", 30], ["2", 31], ["3", 32], ["4", 33], ["5", 34], ["6", 35], ["7", 36], ["8", 37], ["9", 38], ["0", 39],
        ["Enter", 40], ["Escape", 41], ["Backspace", 42], ["Tab", 43], ["Space", 44],
        ["-", 45], ["=", 46], ["[", 47], ["]", 48], ["\\", 49], [";", 51], ["'", 52], ["`", 53], [",", 54], [".", 55], ["/", 56],
        ["Caps Lock", 57],
        ["F1", 58], ["F2", 59], ["F3", 60], ["F4", 61], ["F5", 62], ["F6", 63], ["F7", 64], ["F8", 65], ["F9", 66], ["F10", 67], ["F11", 68], ["F12", 69],
        ["Print Screen", 70], ["Scroll Lock", 71], ["Pause", 72], ["Insert", 73], ["Home", 74], ["Page Up", 75], ["Delete", 76], ["End", 77], ["Page Down", 78],
        ["Right", 79], ["Left", 80], ["Down", 81], ["Up", 82]
    ];

    const defaultKeys = [26, 4, 22, 7]; // W, A, S, D
    selects.forEach((select, idx) => {
        for (const [name, code] of keyOptions) {
            const option = document.createElement("option");
            option.value = String(code);
            option.textContent = name;
            select.appendChild(option);
        }
        select.value = String(defaultKeys[idx] ?? 0);
    });

    let messageTimer = null;
    function showMessage(text) {
        message.textContent = text;
        if (messageTimer !== null) clearTimeout(messageTimer);
        messageTimer = setTimeout(() => {
            message.textContent = "Kliknij „Połącz przez USB” i wybierz swojego Krip-pada z listy urządzeń (jak w micro:bit).";
        }, 2600);
    }

    // WebSerial transport
    let port = null;
    let reader = null;
    let writer = null;
    let readLoopRunning = false;
    let connected = false;
    let pollTimer = null;
    let pollGeneration = 0;
    let busyWithFrames = false;
    let commandQueue = Promise.resolve();
    let pendingLineResolve = null;
    let pendingLineTimer = null;

    function sendSerialCommand(line) {
        const run = async () => {
            if (!connected || !writer) throw new Error("Nie połączono");
            const encoder = new TextEncoder();
            await writer.write(encoder.encode(`${line}\n`));

            return await new Promise((resolve, reject) => {
                pendingLineTimer = setTimeout(() => {
                    pendingLineResolve = null;
                    reject(new Error("Timeout odpowiedzi USB"));
                }, CMD_TIMEOUT_MS);

                pendingLineResolve = (responseLine) => {
                    clearTimeout(pendingLineTimer);
                    pendingLineTimer = null;
                    resolve(responseLine);
                };
            });
        };

        const next = commandQueue.then(run, run);
        commandQueue = next.catch(() => {});
        return next;
    }

    async function sendOK(cmd) {
        const reply = (await sendSerialCommand(cmd)).trim();
        if (reply !== "OK") throw new Error(`Urządzenie zwróciło: ${reply}`);
    }

    async function startReadLoop() {
        const decoder = new TextDecoderStream();
        const inputDone = port.readable.pipeTo(decoder.writable);
        reader = decoder.readable.getReader();
        readLoopRunning = true;
        let buffer = "";

        try {
            while (readLoopRunning) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += value;
                let newlineIdx;
                while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
                    const line = buffer.slice(0, newlineIdx).replace(/\r$/, "");
                    buffer = buffer.slice(newlineIdx + 1);
                    if (pendingLineResolve) {
                        const res = pendingLineResolve;
                        pendingLineResolve = null;
                        res(line);
                    }
                }
            }
        } catch (err) {
            if (connected) console.error("WebSerial read error:", err);
        } finally {
            try { reader.releaseLock(); } catch (_) {}
            try { await inputDone; } catch (_) {}
        }
    }

    async function disconnectPort(label = "Rozłączony") {
        connected = false;
        pollGeneration++;
        if (pollTimer) {
            clearTimeout(pollTimer);
            pollTimer = null;
        }
        readLoopRunning = false;
        if (pendingLineTimer) {
            clearTimeout(pendingLineTimer);
            pendingLineTimer = null;
            pendingLineResolve = null;
        }
        try { if (reader) await reader.cancel(); } catch (_) {}
        try { if (writer) writer.releaseLock(); } catch (_) {}
        try { if (port) await port.close(); } catch (_) {}
        port = null;
        reader = null;
        writer = null;

        connectBtn.textContent = "Połącz przez USB";
        deviceNameEl.textContent = "WebSerial (RP2040)";
        markDisconnected(label);
    }

    async function connectPort() {
        if (!("serial" in navigator)) return;
        try {
            port = await navigator.serial.requestPort();
            await port.open({ baudRate: 115200 });
            writer = port.writable.getWriter();
            connected = true;
            const gen = ++pollGeneration;

            const info = port.getInfo();
            if (info.usbVendorId !== undefined) {
                const vid = info.usbVendorId.toString(16).padStart(4, "0");
                const pid = (info.usbProductId || 0).toString(16).padStart(4, "0");
                deviceNameEl.textContent = `USB ${vid}:${pid}`;
            } else {
                deviceNameEl.textContent = "Połączono przez USB";
            }

            connectBtn.textContent = "Rozłącz";
            statusText.textContent = "Łączenie...";
            statusDot.classList.remove("ok", "err");

            startReadLoop();
            port.addEventListener("disconnect", () => disconnectPort("Odłączono USB"));
            statusLoop(gen, true);
        } catch (err) {
            if (err && err.name === "NotFoundError") return;
            console.error(err);
            showMessage("Nie udało się otworzyć portu USB");
            await disconnectPort("Brak połączenia");
        }
    }

    function requireConnection() {
        if (!connected) {
            showMessage("Najpierw kliknij „Połącz przez USB”");
            return false;
        }
        return true;
    }

    for (const select of selects) {
        select.addEventListener("change", async () => {
            if (!requireConnection()) return;
            try {
                await sendOK(`SET_KEY ${Number(select.dataset.key)} ${Number(select.value)}`);
                showMessage("Przypisanie klawisza zapisane");
            } catch (err) {
                console.error(err);
                showMessage("Nie udało się zapisać klawisza");
            }
        });
    }

    for (const btn of presetButtons) {
        btn.addEventListener("click", async () => {
            const codes = btn.dataset.keys.split(",").map(Number);
            selects.forEach((select, i) => {
                if (codes[i] !== undefined) select.value = String(codes[i]);
            });
            if (!connected) {
                showMessage(`Ustawiono preset ${btn.textContent} (połącz USB, aby zapisać na padzie)`);
                return;
            }
            try {
                for (let i = 0; i < 4; i++) {
                    await sendOK(`SET_KEY ${i} ${codes[i]}`);
                }
                showMessage(`Zapisano preset ${btn.textContent} ✓`);
            } catch (err) {
                console.error(err);
                showMessage("Błąd zapisu presetu");
            }
        });
    }

    async function sendDisplaySettings() {
        if (!requireConnection()) return;
        try {
            await sendOK(`SET_DISPLAY ${Number(displayMode.value)} ${Number(displaySpeed.value)} ${Number(idleTime.value)}`);
            showMessage("Ustawienia ekranu zapisane");
        } catch (err) {
            console.error(err);
            showMessage("Nie udało się zapisać ustawień ekranu");
        }
    }

    displayMode.addEventListener("change", sendDisplaySettings);
    displaySpeed.addEventListener("input", () => { speedValue.textContent = `${displaySpeed.value} ms`; });
    displaySpeed.addEventListener("change", () => { restartPreview(); sendDisplaySettings(); });
    idleTime.addEventListener("input", () => { idleValue.textContent = `${(Number(idleTime.value) / 1000).toFixed(1)} s`; });
    idleTime.addEventListener("change", sendDisplaySettings);

    const ledStateNames = ["czuwanie", "kliknięcie", "wgrywanie", "zapis flash", "błąd", "stały", "wyłączona"];

    function updateLedModeVisibility() {
        const mode = Number(ledMode.value);
        ledStaticSettings.classList.toggle("is-hidden", mode !== 1);
        ledStatusSettings.classList.toggle("is-hidden", mode !== 2);
    }

    function rgbToHex(r, g, b) {
        return "#" + [r, g, b].map(v => Number(v).toString(16).padStart(2, "0")).join("");
    }

    function hexToRgb(hex) {
        const clean = hex.replace("#", "");
        return {
            r: parseInt(clean.slice(0, 2), 16),
            g: parseInt(clean.slice(2, 4), 16),
            b: parseInt(clean.slice(4, 6), 16)
        };
    }

    ledMode.addEventListener("change", async () => {
        updateLedModeVisibility();
        if (!requireConnection()) return;
        try {
            await sendOK(`SET_LED_MODE ${Number(ledMode.value)}`);
            showMessage("Tryb LED zapisany");
        } catch (err) {
            console.error(err);
            showMessage("Nie udało się zapisać trybu LED");
        }
    });

    ledBrightness.addEventListener("input", () => {
        ledBrightnessValue.textContent = `${ledBrightness.value}%`;
    });

    ledBrightness.addEventListener("change", async () => {
        if (!requireConnection()) return;
        try {
            await sendOK(`SET_LED_BRIGHTNESS ${Number(ledBrightness.value)}`);
            showMessage("Jasność LED zapisana");
        } catch (err) {
            console.error(err);
            showMessage("Nie udało się zapisać jasności");
        }
    });

    for (const input of ledColorInputs) {
        input.addEventListener("change", async () => {
            if (!requireConnection()) return;
            const rgb = hexToRgb(input.value);
            const slot = Number(input.dataset.slot);
            try {
                await sendOK(`SET_LED_COLOR ${slot} ${rgb.r} ${rgb.g} ${rgb.b}`);
                showMessage("Kolor LED zapisany");
            } catch (err) {
                console.error(err);
                showMessage("Nie udało się zapisać koloru");
            }
        });
    }

    // OLED Pixel Editor
    let frames = [new Uint8Array(FRAME_BYTES)];
    let currentFrame = 0;
    let tool = "draw";
    let drawing = false;
    let drawingValue = true;
    let lastPixel = null;
    let playing = false;
    let previewTimer = null;
    let sourceBitmaps = null; // ImageBitmap[] do przeliczania live (próg/algorytm/rozciągnięcie)
    let sourceLums = null; // Float32Array[] cache dla aktualnego trybu dopasowania

    function pluralKlatka(count) {
        if (count === 1) return "klatka";
        if (count >= 2 && count <= 4) return "klatki";
        return "klatek";
    }

    function setFrameButtonsLocked(locked) {
        saveFramesButton.disabled = locked;
        loadFramesButton.disabled = locked;
        clearFrame.disabled = locked;
        invertFrame.disabled = locked;
        flipFrame.disabled = locked;
        shiftLeftBtn.disabled = locked;
        shiftUpBtn.disabled = locked;
        shiftDownBtn.disabled = locked;
        shiftRightBtn.disabled = locked;
        prevFrame.disabled = locked;
        nextFrame.disabled = locked;
        previewAnimation.disabled = locked;
        if (locked) {
            addFrame.disabled = true;
            duplicateFrame.disabled = true;
            deleteFrame.disabled = true;
        } else {
            addFrame.disabled = frames.length >= MAX_FRAMES;
            duplicateFrame.disabled = frames.length >= MAX_FRAMES;
            deleteFrame.disabled = frames.length <= 1;
        }
    }

    function pixelByteIndex(x, y) {
        return Math.floor(y / 8) * OLED_WIDTH + x;
    }

    function getPixel(frame, x, y) {
        return (frame[pixelByteIndex(x, y)] & (1 << (y & 7))) !== 0;
    }

    function setPixel(frame, x, y, enabled) {
        if (x < 0 || x >= OLED_WIDTH || y < 0 || y >= OLED_HEIGHT) return false;
        const index = pixelByteIndex(x, y);
        const mask = 1 << (y & 7);
        const prev = (frame[index] & mask) !== 0;
        if (prev === enabled) return false;
        if (enabled) frame[index] |= mask;
        else frame[index] &= (~mask) & 0xff;
        return true;
    }

    function drawFrame(frame) {
        ctx.fillStyle = "#0d0e11";
        ctx.fillRect(0, 0, editor.width, editor.height);
        ctx.fillStyle = "#f4f6fb";

        for (let y = 0; y < OLED_HEIGHT; y++) {
            for (let x = 0; x < OLED_WIDTH; x++) {
                if (getPixel(frame, x, y)) {
                    ctx.fillRect(x * EDIT_SCALE, y * EDIT_SCALE, EDIT_SCALE, EDIT_SCALE);
                }
            }
        }

        ctx.fillStyle = "#1c2028";
        for (let x = 0; x < editor.width; x += EDIT_SCALE) ctx.fillRect(x, 0, 1, editor.height);
        for (let y = 0; y < editor.height; y += EDIT_SCALE) ctx.fillRect(0, y, editor.width, 1);
    }

    function renderEditor() {
        if (currentFrame >= frames.length) currentFrame = frames.length - 1;
        if (currentFrame < 0) currentFrame = 0;
        drawFrame(frames[currentFrame]);
        frameNumber.textContent = `${currentFrame + 1} / ${frames.length}`;
        storedInfo.textContent = `${frames.length} ${pluralKlatka(frames.length)}`;
        setFrameButtonsLocked(busyWithFrames);
    }

    function updateToolButtons() {
        drawTool.classList.toggle("active", tool === "draw");
        drawTool.setAttribute("aria-pressed", String(tool === "draw"));
        eraseTool.classList.toggle("active", tool === "erase");
        eraseTool.setAttribute("aria-pressed", String(tool === "erase"));
    }

    drawTool.addEventListener("click", () => { tool = "draw"; updateToolButtons(); });
    eraseTool.addEventListener("click", () => { tool = "erase"; updateToolButtons(); });

    function getEventPixel(event) {
        const rect = editor.getBoundingClientRect();
        const style = getComputedStyle(editor);
        const borderLeft = parseFloat(style.borderLeftWidth) || 0;
        const borderTop = parseFloat(style.borderTopWidth) || 0;
        const contentX = event.clientX - rect.left - borderLeft;
        const contentY = event.clientY - rect.top - borderTop;
        return {
            x: Math.floor(contentX / editor.clientWidth * OLED_WIDTH),
            y: Math.floor(contentY / editor.clientHeight * OLED_HEIGHT)
        };
    }

    function paintLine(from, to) {
        let x0 = from.x, y0 = from.y;
        const x1 = to.x, y1 = to.y;
        const dx = Math.abs(x1 - x0);
        const dy = Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        let err = dx - dy;
        let changed = false;

        while (true) {
            if (setPixel(frames[currentFrame], x0, y0, drawingValue)) changed = true;
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 > -dy) { err -= dy; x0 += sx; }
            if (e2 < dx) { err += dx; y0 += sy; }
        }
        return changed;
    }

    function paintAtEvent(event) {
        if (busyWithFrames) return;
        const target = getEventPixel(event);
        const changed = lastPixel ? paintLine(lastPixel, target) : setPixel(frames[currentFrame], target.x, target.y, drawingValue);
        lastPixel = target;
        if (changed) renderEditor();
    }

    editor.addEventListener("contextmenu", event => event.preventDefault());
    editor.addEventListener("pointerdown", event => {
        if (busyWithFrames) return;
        event.preventDefault();
        stopPreview();
        drawing = true;
        lastPixel = null;
        drawingValue = event.button === 2 ? false : tool === "draw";
        try { editor.setPointerCapture(event.pointerId); } catch (_) {}
        paintAtEvent(event);
    });
    editor.addEventListener("pointermove", event => { if (drawing) paintAtEvent(event); });
    editor.addEventListener("pointerup", () => { drawing = false; lastPixel = null; });
    editor.addEventListener("pointercancel", () => { drawing = false; lastPixel = null; });

    clearFrame.addEventListener("click", () => {
        if (busyWithFrames) return;
        stopPreview();
        frames[currentFrame].fill(0);
        renderEditor();
    });

    invertFrame.addEventListener("click", () => {
        if (busyWithFrames) return;
        stopPreview();
        const frame = frames[currentFrame];
        for (let i = 0; i < frame.length; i++) frame[i] = (~frame[i]) & 0xff;
        renderEditor();
    });

    flipFrame.addEventListener("click", () => {
        if (busyWithFrames) return;
        stopPreview();
        const src = frames[currentFrame];
        const dst = new Uint8Array(FRAME_BYTES);
        for (let y = 0; y < OLED_HEIGHT; y++) {
            for (let x = 0; x < OLED_WIDTH; x++) {
                setPixel(dst, OLED_WIDTH - 1 - x, y, getPixel(src, x, y));
            }
        }
        frames[currentFrame] = dst;
        renderEditor();
    });

    function shiftCurrentFrame(dx, dy) {
        if (busyWithFrames) return;
        stopPreview();
        const src = frames[currentFrame];
        const dst = new Uint8Array(FRAME_BYTES);
        for (let y = 0; y < OLED_HEIGHT; y++) {
            for (let x = 0; x < OLED_WIDTH; x++) {
                if (getPixel(src, x, y)) {
                    setPixel(dst, x + dx, y + dy, true);
                }
            }
        }
        frames[currentFrame] = dst;
        renderEditor();
    }

    shiftLeftBtn.addEventListener("click", () => shiftCurrentFrame(-1, 0));
    shiftRightBtn.addEventListener("click", () => shiftCurrentFrame(1, 0));
    shiftUpBtn.addEventListener("click", () => shiftCurrentFrame(0, -1));
    shiftDownBtn.addEventListener("click", () => shiftCurrentFrame(0, 1));

    // Image / Video -> 128x32 OLED converter
    const BAYER_4X4 = [
        [ 0,  8,  2, 10],
        [12,  4, 14,  6],
        [ 3, 11,  1,  9],
        [15,  7, 13,  5]
    ];

    function extractNormalizedLum(source, srcW, srcH) {
        const off = document.createElement("canvas");
        off.width = OLED_WIDTH;
        off.height = OLED_HEIGHT;
        const octx = off.getContext("2d");
        octx.fillStyle = "#000000";
        octx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);

        const fit = imgFit ? imgFit.value : "fit";
        if (fit === "stretch") {
            octx.drawImage(source, 0, 0, OLED_WIDTH, OLED_HEIGHT);
        } else {
            const scale = fit === "cover"
                ? Math.max(OLED_WIDTH / srcW, OLED_HEIGHT / srcH)
                : Math.min(OLED_WIDTH / srcW, OLED_HEIGHT / srcH);
            const w = Math.round(srcW * scale);
            const h = Math.round(srcH * scale);
            const ox = Math.floor((OLED_WIDTH - w) / 2);
            const oy = Math.floor((OLED_HEIGHT - h) / 2);
            octx.drawImage(source, ox, oy, w, h);
        }

        const imgData = octx.getImageData(0, 0, OLED_WIDTH, OLED_HEIGHT).data;
        const lum = new Float32Array(OLED_WIDTH * OLED_HEIGHT);
        let minLum = 255;
        let maxLum = 0;

        for (let i = 0; i < lum.length; i++) {
            const p = i * 4;
            const alpha = imgData[p + 3] / 255;
            const v = (0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2]) * alpha;
            lum[i] = v;
            if (v < minLum) minLum = v;
            if (v > maxLum) maxLum = v;
        }

        // Delikatny autokontrast dla wyblakłych GIF-ów / wideo
        const span = maxLum - minLum;
        if (span > 24 && span < 230) {
            for (let i = 0; i < lum.length; i++) {
                lum[i] = ((lum[i] - minLum) / span) * 255;
            }
        }
        return lum;
    }

    function quantizeLumToFrame(baseLum) {
        const lum = new Float32Array(baseLum);
        const algo = imgAlgo.value;
        const threshold = Number(imgThreshold.value) || 128;
        const invert = imgInvert.checked;
        const dst = new Uint8Array(FRAME_BYTES);

        for (let y = 0; y < OLED_HEIGHT; y++) {
            for (let x = 0; x < OLED_WIDTH; x++) {
                const idx = y * OLED_WIDTH + x;
                const oldVal = lum[idx];
                let lit = false;

                if (algo === "bayer") {
                    const bias = ((BAYER_4X4[y & 3][x & 3] + 0.5) / 16 - 0.5) * 96;
                    lit = (oldVal + bias) >= threshold;
                } else {
                    lit = oldVal >= threshold;
                }

                const on = invert ? !lit : lit;
                setPixel(dst, x, y, on);

                if (algo === "floyd" || algo === "atkinson") {
                    const err = oldVal - (lit ? 255 : 0);
                    if (algo === "floyd") {
                        if (x + 1 < OLED_WIDTH) lum[idx + 1] += err * (7 / 16);
                        if (y + 1 < OLED_HEIGHT) {
                            if (x > 0) lum[idx + OLED_WIDTH - 1] += err * (3 / 16);
                            lum[idx + OLED_WIDTH] += err * (5 / 16);
                            if (x + 1 < OLED_WIDTH) lum[idx + OLED_WIDTH + 1] += err * (1 / 16);
                        }
                    } else {
                        const step = err / 8;
                        if (x + 1 < OLED_WIDTH) lum[idx + 1] += step;
                        if (x + 2 < OLED_WIDTH) lum[idx + 2] += step;
                        if (y + 1 < OLED_HEIGHT) {
                            if (x > 0) lum[idx + OLED_WIDTH - 1] += step;
                            lum[idx + OLED_WIDTH] += step;
                            if (x + 1 < OLED_WIDTH) lum[idx + OLED_WIDTH + 1] += step;
                        }
                        if (y + 2 < OLED_HEIGHT) {
                            lum[idx + OLED_WIDTH * 2] += step;
                        }
                    }
                }
            }
        }
        return dst;
    }

    function clearSourceCache() {
        if (sourceBitmaps) {
            for (const bmp of sourceBitmaps) {
                try { bmp.close(); } catch (_) {}
            }
        }
        sourceBitmaps = null;
        sourceLums = null;
    }

    function rebuildLumsFromBitmaps() {
        if (!sourceBitmaps) return;
        sourceLums = sourceBitmaps.map(bmp => extractNormalizedLum(bmp, bmp.width, bmp.height));
    }

    function reconvertSources(recalcFit = false) {
        if (recalcFit && sourceBitmaps) rebuildLumsFromBitmaps();
        if (!sourceLums || sourceLums.length === 0) return;
        if (sourceLums.length === 1 && frames.length > 1) {
            frames[currentFrame] = quantizeLumToFrame(sourceLums[0]);
        } else {
            frames = sourceLums.map(lum => quantizeLumToFrame(lum));
        }
        renderEditor();
    }

    function applyDetectedFrameMs(rawMs) {
        if (!Number.isFinite(rawMs) || rawMs <= 0) return null;
        const clamped = Math.max(50, Math.min(2000, Math.round(rawMs / 50) * 50));
        displaySpeed.value = String(clamped);
        speedValue.textContent = `${clamped} ms`;
        restartPreview();
        if (connected) {
            sendOK(`SET_DISPLAY ${Number(displayMode.value)} ${clamped} ${Number(idleTime.value)}`).catch(() => {});
        }
        return clamped;
    }

    async function applyImageToFrame(img) {
        stopPreview();
        clearSourceCache();
        sourceBitmaps = [await createImageBitmap(img)];
        rebuildLumsFromBitmaps();
        frames[currentFrame] = quantizeLumToFrame(sourceLums[0]);
        renderEditor();
    }

    function loadSingleImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error("Błąd wczytywania obrazka"));
            };
            img.src = url;
        });
    }

    async function decodeGifFile(file) {
        const buf = await file.arrayBuffer();
        const decoder = new ImageDecoder({ data: buf, type: file.type || "image/gif" });
        await decoder.tracks.ready;
        if (decoder.completed) {
            try { await decoder.completed; } catch (_) {}
        }
        const track = decoder.tracks.selectedTrack;
        const total = track ? track.frameCount : 1;
        const targetCount = Math.max(1, Math.min(MAX_FRAMES, total));
        const keepSet = new Set();
        for (let k = 0; k < targetCount; k++) {
            keepSet.add(targetCount === total ? k : Math.floor((k / targetCount) * total));
        }

        const nextBitmaps = [];
        let totalDurationUs = 0;
        let durationSamples = 0;

        for (let i = 0; i < total; i++) {
            const res = await decoder.decode({ frameIndex: i, completeFramesOnly: true });
            const frame = res.image;
            if (Number.isFinite(frame.duration) && frame.duration > 0) {
                totalDurationUs += frame.duration;
                durationSamples++;
            }
            if (keepSet.has(i)) {
                if (i % 5 === 0) showMessage(`Dekodowanie GIF: ${nextBitmaps.length + 1} / ${targetCount}...`);
                nextBitmaps.push(await createImageBitmap(frame));
            }
            frame.close();
        }
        decoder.close();

        let detectedMs = null;
        if (durationSamples > 0 && nextBitmaps.length > 0) {
            const totalMs = (totalDurationUs / 1000) * (total / durationSamples);
            detectedMs = applyDetectedFrameMs(totalMs / nextBitmaps.length);
        }
        return { bitmaps: nextBitmaps, frameMs: detectedMs };
    }

    async function loadImageFiles(fileList) {
        const files = Array.from(fileList || []).slice(0, MAX_FRAMES);
        if (files.length === 0) return;
        stopPreview();
        try {
            if (files.length === 1 && (files[0].type === "image/gif" || /\.gif$/i.test(files[0].name)) && "ImageDecoder" in window) {
                showMessage("Dekodowanie GIF...");
                const result = await decodeGifFile(files[0]);
                if (result.bitmaps.length > 0) {
                    clearSourceCache();
                    sourceBitmaps = result.bitmaps;
                    rebuildLumsFromBitmaps();
                    frames = sourceLums.map(lum => quantizeLumToFrame(lum));
                    currentFrame = 0;
                    renderEditor();
                    const fpsText = result.frameMs ? ` · ${result.frameMs} ms (~${(1000 / result.frameMs).toFixed(1)} FPS)` : "";
                    showMessage(`Zaimportowano GIF (${frames.length} ${pluralKlatka(frames.length)}${fpsText}) ✓`);
                    return;
                }
            }
            if (files.length === 1) {
                const img = await loadSingleImage(files[0]);
                await applyImageToFrame(img);
                showMessage("Obrazek przekonwertowany na 128×32");
                return;
            }
            const nextBitmaps = [];
            for (const file of files) {
                const img = await loadSingleImage(file);
                nextBitmaps.push(await createImageBitmap(img));
            }
            clearSourceCache();
            sourceBitmaps = nextBitmaps;
            rebuildLumsFromBitmaps();
            frames = sourceLums.map(lum => quantizeLumToFrame(lum));
            currentFrame = 0;
            renderEditor();
            showMessage(`Zaimportowano ${frames.length} ${pluralKlatka(frames.length)} ✓`);
        } catch (err) {
            console.error(err);
            showMessage("Nie udało się wczytać obrazka / GIF-a");
        }
    }

    async function convertVideoToFrames(file) {
        if (!file) return;
        stopPreview();
        const targetCount = Math.max(2, Math.min(MAX_FRAMES, Number(videoFramesInput.value) || 8));
        videoFramesInput.value = String(targetCount);

        const url = URL.createObjectURL(file);
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.preload = "auto";
        video.src = url;

        importVideoBtn.disabled = true;
        try {
            await new Promise((resolve, reject) => {
                video.onloadedmetadata = resolve;
                video.onerror = () => reject(new Error("Nieobsługiwany plik wideo"));
            });

            const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
            const convertedBitmaps = [];
            for (let i = 0; i < targetCount; i++) {
                showMessage(`Konwersja MP4: klatka ${i + 1} / ${targetCount}...`);
                const t = targetCount === 1 ? 0 : (i / targetCount) * Math.max(0.05, duration - 0.05);
                await new Promise((resolve, reject) => {
                    video.onseeked = resolve;
                    video.onerror = reject;
                    video.currentTime = t;
                });
                convertedBitmaps.push(await createImageBitmap(video));
            }

            clearSourceCache();
            sourceBitmaps = convertedBitmaps;
            rebuildLumsFromBitmaps();
            frames = sourceLums.map(lum => quantizeLumToFrame(lum));
            currentFrame = 0;
            const detectedMs = applyDetectedFrameMs((duration * 1000) / frames.length);
            renderEditor();
            const fpsText = detectedMs ? ` · ${detectedMs} ms (~${(1000 / detectedMs).toFixed(1)} FPS)` : "";
            showMessage(`Przekonwertowano wideo na ${frames.length} ${pluralKlatka(frames.length)}${fpsText} ✓`);
        } catch (err) {
            console.error(err);
            showMessage("Nie udało się przekonwertować wideo");
        } finally {
            importVideoBtn.disabled = false;
            URL.revokeObjectURL(url);
        }
    }

    importImageBtn.addEventListener("click", () => imageFileInput.click());
    imageFileInput.addEventListener("change", () => {
        if (imageFileInput.files && imageFileInput.files.length > 0) {
            loadImageFiles(imageFileInput.files);
            imageFileInput.value = "";
        }
    });
    importVideoBtn.addEventListener("click", () => videoFileInput.click());
    videoFileInput.addEventListener("change", () => {
        if (videoFileInput.files && videoFileInput.files[0]) {
            convertVideoToFrames(videoFileInput.files[0]);
            videoFileInput.value = "";
        }
    });
    if (imgFit) imgFit.addEventListener("change", () => reconvertSources(true));
    imgAlgo.addEventListener("change", () => reconvertSources(false));
    imgThreshold.addEventListener("input", () => reconvertSources(false));
    imgInvert.addEventListener("change", () => reconvertSources(false));

    document.addEventListener("paste", (event) => {
        const items = event.clipboardData && event.clipboardData.items;
        if (!items) return;
        for (const item of items) {
            if (item.type.startsWith("image/")) {
                loadImageFiles([item.getAsFile()]);
                break;
            }
        }
    });

    stampTextBtn.addEventListener("click", () => {
        const text = oledTextInput.value.trim();
        if (!text) return;
        stopPreview();
        const off = document.createElement("canvas");
        off.width = OLED_WIDTH;
        off.height = OLED_HEIGHT;
        const octx = off.getContext("2d");
        octx.fillStyle = "#000000";
        octx.fillRect(0, 0, OLED_WIDTH, OLED_HEIGHT);
        octx.fillStyle = "#ffffff";
        octx.textAlign = "center";
        octx.textBaseline = "middle";
        const size = text.length <= 6 ? 24 : (text.length <= 10 ? 16 : 12);
        octx.font = `bold ${size}px monospace`;
        octx.fillText(text, OLED_WIDTH / 2, OLED_HEIGHT / 2 + 1);

        const data = octx.getImageData(0, 0, OLED_WIDTH, OLED_HEIGHT).data;
        const dst = new Uint8Array(FRAME_BYTES);
        for (let y = 0; y < OLED_HEIGHT; y++) {
            for (let x = 0; x < OLED_WIDTH; x++) {
                const p = (y * OLED_WIDTH + x) * 4;
                if (data[p] > 110) setPixel(dst, x, y, true);
            }
        }
        frames[currentFrame] = dst;
        renderEditor();
        showMessage(`Wstawiono tekst "${text}"`);
    });

    prevFrame.addEventListener("click", () => {
        if (busyWithFrames) return;
        stopPreview();
        currentFrame = (currentFrame - 1 + frames.length) % frames.length;
        renderEditor();
    });

    nextFrame.addEventListener("click", () => {
        if (busyWithFrames) return;
        stopPreview();
        currentFrame = (currentFrame + 1) % frames.length;
        renderEditor();
    });

    addFrame.addEventListener("click", () => {
        if (busyWithFrames || frames.length >= MAX_FRAMES) return;
        stopPreview();
        frames.push(new Uint8Array(FRAME_BYTES));
        currentFrame = frames.length - 1;
        renderEditor();
    });

    duplicateFrame.addEventListener("click", () => {
        if (busyWithFrames || frames.length >= MAX_FRAMES) return;
        stopPreview();
        frames.splice(currentFrame + 1, 0, new Uint8Array(frames[currentFrame]));
        currentFrame++;
        renderEditor();
    });

    deleteFrame.addEventListener("click", () => {
        if (busyWithFrames || frames.length <= 1) return;
        stopPreview();
        frames.splice(currentFrame, 1);
        if (currentFrame >= frames.length) currentFrame = frames.length - 1;
        renderEditor();
    });

    function stopPreview() {
        playing = false;
        previewAnimation.textContent = "Podgląd";
        previewAnimation.setAttribute("aria-pressed", "false");
        if (previewTimer !== null) {
            clearTimeout(previewTimer);
            previewTimer = null;
        }
    }

    function previewStep() {
        if (!playing) return;
        currentFrame = (currentFrame + 1) % frames.length;
        renderEditor();
        previewTimer = setTimeout(previewStep, Math.max(50, Number(displaySpeed.value) || 300));
    }

    function startPreview() {
        stopPreview();
        playing = true;
        previewAnimation.textContent = "Stop";
        previewAnimation.setAttribute("aria-pressed", "true");
        previewTimer = setTimeout(previewStep, Math.max(50, Number(displaySpeed.value) || 300));
    }

    function restartPreview() {
        if (playing) startPreview();
    }

    previewAnimation.addEventListener("click", () => playing ? stopPreview() : startPreview());

    function applyStatus(data) {
        statusDot.classList.remove("err");
        statusDot.classList.add("ok");
        statusText.textContent = "Połączony (USB)";

        for (const key of keyElements) {
            const bit = Number(key.dataset.bit);
            key.classList.toggle("pressed", (Number(data.mask) & (1 << bit)) !== 0);
        }

        if (Array.isArray(data.keys)) {
            selects.forEach((select, index) => {
                if (data.keys[index] !== undefined && document.activeElement !== select) {
                    select.value = String(data.keys[index]);
                }
            });
        }

        if (data.mode !== undefined && document.activeElement !== displayMode) displayMode.value = String(data.mode);
        if (data.speed !== undefined && document.activeElement !== displaySpeed) {
            displaySpeed.value = String(data.speed);
            speedValue.textContent = `${data.speed} ms`;
        }
        if (data.idle !== undefined && document.activeElement !== idleTime) {
            idleTime.value = String(data.idle);
            idleValue.textContent = `${(Number(data.idle) / 1000).toFixed(1)} s`;
        }

        if (data.led) {
            const led = data.led;
            if (led.mode !== undefined && document.activeElement !== ledMode) ledMode.value = String(led.mode);
            if (led.brightness !== undefined && document.activeElement !== ledBrightness) {
                ledBrightness.value = String(led.brightness);
                ledBrightnessValue.textContent = `${led.brightness}%`;
            }
            if (Array.isArray(led.colors)) {
                for (const input of ledColorInputs) {
                    if (document.activeElement === input) continue;
                    const slot = Number(input.dataset.slot);
                    const color = led.colors[slot];
                    if (Array.isArray(color) && color.length >= 3) {
                        input.value = rgbToHex(color[0], color[1], color[2]);
                    }
                }
            }
            if (Array.isArray(led.rgb) && led.rgb.length >= 3) {
                const [r, g, b] = led.rgb.map(Number);
                ledPreview.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;
                ledRgb.textContent = `rgb(${r}, ${g}, ${b})`;
            }
            ledState.textContent = ledStateNames[Number(led.state)] ?? "nieznany";
            updateLedModeVisibility();
        }
    }

    function markDisconnected(label) {
        statusDot.classList.remove("ok");
        statusDot.classList.toggle("err", label === "Brak połączenia" || label === "Odłączono USB");
        statusText.textContent = label;
        for (const key of keyElements) key.classList.remove("pressed");
        ledState.textContent = "rozłączony";
        ledRgb.textContent = "rgb(0, 0, 0)";
        ledPreview.style.backgroundColor = "transparent";
    }

    function bytesToHex(bytes) {
        let output = "";
        for (const byte of bytes) output += byte.toString(16).padStart(2, "0");
        return output;
    }

    function hexToBytes(hex) {
        const clean = hex.trim();
        const bytes = new Uint8Array(clean.length / 2);
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
        }
        return bytes;
    }

    async function loadFramesFromPad(frameCount, gen) {
        stopPreview();
        busyWithFrames = true;
        setFrameButtonsLocked(true);
        try {
            let count = Math.max(1, Math.min(MAX_FRAMES, Number(frameCount) || 1));
            const loadedFrames = [];

            for (let i = 0; i < count; i++) {
                if (!connected || gen !== pollGeneration) return;
                showMessage(`Wczytywanie klatki ${i + 1} / ${count}...`);
                const line = await sendSerialCommand(`GET_FRAME ${i}`);
                const parts = line.trim().split(/\s+/);
                if (parts[0] !== "FRAME" || parts.length < 3) throw new Error("Niepoprawna odpowiedź klatki");
                const data = hexToBytes(parts[2]);
                if (data.length !== FRAME_BYTES) throw new Error(`Zły rozmiar klatki: ${data.length}`);
                loadedFrames.push(data);
            }

            if (!connected || gen !== pollGeneration) return;
            frames = loadedFrames;
            clearSourceCache();
            currentFrame = 0;
            showMessage("Klatki wczytane z pada");
        } finally {
            busyWithFrames = false;
            renderEditor();
        }
    }

    async function saveFramesToPad() {
        if (!requireConnection() || busyWithFrames) return;
        stopPreview();
        busyWithFrames = true;
        setFrameButtonsLocked(true);
        const snapshot = frames.map(f => new Uint8Array(f));

        try {
            await sendOK(`UPLOAD_BEGIN ${snapshot.length}`);
            for (let i = 0; i < snapshot.length; i++) {
                if (!connected) throw new Error("Rozłączono");
                showMessage(`Zapis klatki ${i + 1} / ${snapshot.length}...`);
                await sendOK(`UPLOAD_FRAME ${i} ${bytesToHex(snapshot[i])}`);
            }
            await sendOK("UPLOAD_COMMIT");
            showMessage("Animacja zapisana na padzie ✓");
        } catch (err) {
            console.error(err);
            showMessage("Błąd zapisu animacji");
        } finally {
            busyWithFrames = false;
            renderEditor();
        }
    }

    saveFramesButton.addEventListener("click", saveFramesToPad);
    loadFramesButton.addEventListener("click", async () => {
        if (!requireConnection()) return;
        if (busyWithFrames) {
            showMessage("Trwa operacja na klatkach...");
            return;
        }
        try {
            const gen = pollGeneration;
            const status = JSON.parse(await sendSerialCommand("STATUS"));
            await loadFramesFromPad(status.frames, gen);
        } catch (err) {
            console.error(err);
            showMessage("Nie udało się odczytać klatek");
        }
    });

    function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    downloadBinButton.addEventListener("click", () => {
        const blob = new Blob([frames[currentFrame]], { type: "application/octet-stream" });
        triggerDownload(blob, `krippad-frame-${currentFrame + 1}.bin`);
    });

    exportAnimBinBtn.addEventListener("click", () => {
        const combined = new Uint8Array(frames.length * FRAME_BYTES);
        frames.forEach((frame, idx) => combined.set(frame, idx * FRAME_BYTES));
        const blob = new Blob([combined], { type: "application/octet-stream" });
        triggerDownload(blob, `krippad-anim-${frames.length}f.bin`);
        showMessage(`Wyeksportowano animację (${frames.length} ${pluralKlatka(frames.length)})`);
    });

    importAnimBinBtn.addEventListener("click", () => animBinFileInput.click());
    animBinFileInput.addEventListener("change", async () => {
        const file = animBinFileInput.files && animBinFileInput.files[0];
        animBinFileInput.value = "";
        if (!file) return;
        try {
            const buf = new Uint8Array(await file.arrayBuffer());
            if (buf.length < FRAME_BYTES || buf.length % FRAME_BYTES !== 0) {
                showMessage("Niepoprawny plik .bin (rozmiar musi być wielokrotnością 512 B)");
                return;
            }
            stopPreview();
            const count = Math.min(MAX_FRAMES, buf.length / FRAME_BYTES);
            const loaded = [];
            for (let i = 0; i < count; i++) {
                loaded.push(buf.slice(i * FRAME_BYTES, (i + 1) * FRAME_BYTES));
            }
            frames = loaded;
            clearSourceCache();
            currentFrame = 0;
            renderEditor();
            showMessage(`Zaimportowano animację (${frames.length} ${pluralKlatka(frames.length)}) ✓`);
        } catch (err) {
            console.error(err);
            showMessage("Błąd odczytu pliku .bin");
        }
    });

    exportSheetPngBtn.addEventListener("click", () => {
        const sheet = document.createElement("canvas");
        sheet.width = OLED_WIDTH;
        sheet.height = OLED_HEIGHT * frames.length;
        const sctx = sheet.getContext("2d");
        sctx.fillStyle = "#000000";
        sctx.fillRect(0, 0, sheet.width, sheet.height);
        sctx.fillStyle = "#ffffff";
        frames.forEach((frame, fIdx) => {
            const yOff = fIdx * OLED_HEIGHT;
            for (let y = 0; y < OLED_HEIGHT; y++) {
                for (let x = 0; x < OLED_WIDTH; x++) {
                    if (getPixel(frame, x, y)) sctx.fillRect(x, yOff + y, 1, 1);
                }
            }
        });
        sheet.toBlob((blob) => {
            if (blob) {
                triggerDownload(blob, `krippad-sheet-${frames.length}f.png`);
                showMessage("Wyeksportowano arkusz PNG");
            }
        }, "image/png");
    });

    exportBtn.addEventListener("click", () => {
        const payload = {
            keys: Array.from(selects).map(s => Number(s.value)),
            displayMode: Number(displayMode.value),
            frameMs: Number(displaySpeed.value),
            idleMs: Number(idleTime.value),
            ledMode: Number(ledMode.value),
            ledBrightness: Number(ledBrightness.value),
            framesHex: frames.map(f => bytesToHex(f))
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        triggerDownload(blob, "krippad-config.json");
        showMessage("Wyeksportowano JSON");
    });

    importBtn.addEventListener("click", () => importFileInput.click());
    importFileInput.addEventListener("change", async () => {
        const file = importFileInput.files && importFileInput.files[0];
        importFileInput.value = "";
        if (!file) return;
        try {
            const data = JSON.parse(await file.text());
            if (Array.isArray(data.keys)) {
                selects.forEach((s, i) => {
                    if (data.keys[i] !== undefined) s.value = String(data.keys[i]);
                });
            }
            if (data.displayMode !== undefined) displayMode.value = String(data.displayMode);
            if (data.frameMs !== undefined) {
                displaySpeed.value = String(data.frameMs);
                speedValue.textContent = `${data.frameMs} ms`;
            }
            if (data.idleMs !== undefined) {
                idleTime.value = String(data.idleMs);
                idleValue.textContent = `${(Number(data.idleMs) / 1000).toFixed(1)} s`;
            }
            if (data.ledMode !== undefined) {
                ledMode.value = String(data.ledMode);
                updateLedModeVisibility();
            }
            if (data.ledBrightness !== undefined) {
                ledBrightness.value = String(data.ledBrightness);
                ledBrightnessValue.textContent = `${data.ledBrightness}%`;
            }
            if (Array.isArray(data.framesHex) && data.framesHex.length > 0) {
                frames = data.framesHex.slice(0, MAX_FRAMES).map(h => hexToBytes(h));
                currentFrame = 0;
                renderEditor();
            }
            if (connected) {
                for (let i = 0; i < 4; i++) await sendOK(`SET_KEY ${i} ${Number(selects[i].value)}`);
                await sendOK(`SET_DISPLAY ${Number(displayMode.value)} ${Number(displaySpeed.value)} ${Number(idleTime.value)}`);
                await sendOK(`SET_LED_MODE ${Number(ledMode.value)}`);
                await sendOK(`SET_LED_BRIGHTNESS ${Number(ledBrightness.value)}`);
                showMessage("Zaimportowano JSON i zapisano na padzie ✓");
            } else {
                showMessage("Zaimportowano JSON (połącz USB, aby wysłać na pad)");
            }
        } catch (err) {
            console.error(err);
            showMessage("Niepoprawny plik JSON");
        }
    });

    async function statusLoop(gen, isInitial = false) {
        if (!connected || gen !== pollGeneration) return;
        if (!busyWithFrames) {
            try {
                const raw = await sendSerialCommand("STATUS");
                if (!connected || gen !== pollGeneration) return;
                const data = JSON.parse(raw);
                applyStatus(data);
                if (isInitial) {
                    try {
                        await loadFramesFromPad(data.frames, gen);
                    } catch (err) {
                        console.error(err);
                    }
                }
            } catch (_) {
                if (!connected || gen !== pollGeneration) return;
                statusDot.classList.remove("ok");
                statusDot.classList.add("err");
                statusText.textContent = "Brak odpowiedzi (sprawdź firmware)";
            }
        }
        if (connected && gen === pollGeneration) {
            pollTimer = setTimeout(() => statusLoop(gen, false), 200);
        }
    }

    connectBtn.addEventListener("click", () => {
        if (connected) {
            disconnectPort("Rozłączony");
        } else {
            connectPort();
        }
    });

    updateToolButtons();
    updateLedModeVisibility();
    renderEditor();
})();
