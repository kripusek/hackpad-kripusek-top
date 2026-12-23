// Krip-pad Studio — WebSerial (połączenie USB jak w micro:bit)
(function () {
    const connectBtn = document.getElementById("connect-btn");
    const exportBtn = document.getElementById("export-json");
    const deviceNameEl = document.getElementById("device-name");
    const webserialWarning = document.getElementById("webserial-warning");
    const statusDot = document.getElementById("status-dot");
    const statusText = document.getElementById("status-text");
    const message = document.getElementById("message");

    const keyElements = document.querySelectorAll(".key");
    const selects = document.querySelectorAll(".key-select");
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
    const prevFrame = document.getElementById("prev-frame");
    const nextFrame = document.getElementById("next-frame");
    const addFrame = document.getElementById("add-frame");
    const duplicateFrame = document.getElementById("duplicate-frame");
    const deleteFrame = document.getElementById("delete-frame");
    const previewAnimation = document.getElementById("preview-animation");
    const loadFramesButton = document.getElementById("load-frames");
    const saveFramesButton = document.getElementById("save-frames");
    const downloadBinButton = document.getElementById("download-bin");

    const OLED_WIDTH = 128;
    const OLED_HEIGHT = 32;
    const FRAME_BYTES = 512;
    const MAX_FRAMES = 8;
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
        }, 2400);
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
            if (err && err.name === "NotFoundError") return; // użytkownik anulował wybór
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
