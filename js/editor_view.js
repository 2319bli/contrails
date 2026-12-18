// Screen transforms never modify the map bitmap or its spawn coordinates.
(function() {
    const viewport = document.querySelector('.viewport');
    const canvas = document.getElementById('mapEditorCanvas');
    const zoomIn = document.querySelector('.zoomIn');
    const zoomOut = document.querySelector('.zoomOut');
    const fit = document.querySelector('.zoomFit');
    const fullscreen = document.querySelector('.fullscreen');
    let zoom = 1, x = 0, y = 0;
    let panTool = false, space = false, drag = null;

    function layout() {
        const w = viewport.clientWidth, h = viewport.clientHeight;
        const margin = Math.min(20, w / 40, h / 24);
        const scale = Math.min((w - 2 * margin) / canvas.width, (h - 2 * margin) / canvas.height) * zoom;
        const maxX = Math.max(0, (canvas.width * scale - w) / 2 + margin);
        const maxY = Math.max(0, (canvas.height * scale - h) / 2 + margin);
        x = Math.max(-maxX, Math.min(maxX, x));
        y = Math.max(-maxY, Math.min(maxY, y));
        canvas.style.width = canvas.width * scale + 'px';
        canvas.style.transform = 'translate(-50%, -50%) translate(' + x + 'px,' + y + 'px)';
        fit.textContent = Math.round(zoom * 100) + '%';
        zoomIn.disabled = zoom >= 5;
        zoomOut.disabled = zoom <= 1;
    }

    function changeZoom(value, fx = 0, fy = 0) {
        const next = Math.max(1, Math.min(5, value));
        x = fx + (x - fx) * next / zoom;
        y = fy + (y - fy) * next / zoom;
        zoom = next;
        layout();
    }

    zoomIn.onclick = () => changeZoom(zoom + 0.25);
    zoomOut.onclick = () => changeZoom(zoom - 0.25);
    fit.onclick = () => changeZoom(1);
    viewport.addEventListener('wheel', e => {
        if (e.ctrlKey || e.metaKey || e.buttons) return;
        e.preventDefault();
        const rect = viewport.getBoundingClientRect();
        changeZoom(zoom - Math.sign(e.deltaY) * 0.25,
            e.clientX - rect.left - rect.width / 2, e.clientY - rect.top - rect.height / 2);
    }, { passive: false });
    new ResizeObserver(layout).observe(viewport);
    layout();

    function setHand() {
        viewport.classList.toggle('hand', space || panTool);
    }
    document.addEventListener('keydown', e => {
        if (e.code === 'Escape') {
            document.querySelector('.fileMenu').open = false;
            if (!document.querySelector('dialog[open]')) setFocusMode(false);
        }
        if (e.code !== 'Space' || e.target !== document.body) return;
        e.preventDefault();
        space = true;
        setHand();
    });
    function releaseSpace() { space = false; setHand(); }
    window.addEventListener('keyup', e => { if (e.code === 'Space') releaseSpace(); });
    window.addEventListener('blur', releaseSpace);

    // Capture hand gestures before the canvas starts a stroke.
    viewport.addEventListener('pointerdown', e => {
        if (!e.isPrimary || !(panTool || space || e.button === 1)) return;
        e.preventDefault();
        e.stopPropagation();
        viewport.setPointerCapture(e.pointerId);
        drag = { pointer: e.pointerId, dx: e.clientX - x, dy: e.clientY - y };
        viewport.classList.add('dragging');
    }, true);
    viewport.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.pointer) return;
        x = e.clientX - drag.dx;
        y = e.clientY - drag.dy;
        layout();
    });
    viewport.addEventListener('lostpointercapture', e => {
        if (drag && e.pointerId === drag.pointer) {
            drag = null;
            viewport.classList.remove('dragging');
        }
    });

    function setFocusMode(on) {
        document.body.classList.toggle('focusMode', on);
        fullscreen.setAttribute('aria-pressed', String(on));
        fullscreen.title = on ? 'Exit fullscreen' : 'Fullscreen';
        fullscreen.setAttribute('aria-label', fullscreen.title);
    }
    fullscreen.onclick = async () => {
        if (document.fullscreenElement) return document.exitFullscreen();
        if (document.body.classList.contains('focusMode')) return setFocusMode(false);
        try {
            await document.documentElement.requestFullscreen();
        } catch {
            // Embedded browsers may only support an expanded in-page view.
            setFocusMode(true);
        }
    };
    document.addEventListener('fullscreenchange', () => setFocusMode(!!document.fullscreenElement));

    // Keep Space available for hand-panning after pointer clicks. Keyboard
    // activation retains focus so Space still activates a tabbed-to button.
    document.addEventListener('click', e => {
        const button = e.target.closest('button');
        if (e.detail && button && button === document.activeElement) button.blur();
    });

    const fileMenu = document.querySelector('.fileMenu');
    document.addEventListener('click', e => {
        if (!fileMenu.contains(e.target) || e.target.closest('button')) fileMenu.open = false;
    });
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.querySelector('.close').onclick = () => dialog.close();
    });

    // Only change the two shared preferences, preserving the player's game settings.
    function preferences() {
        try { return JSON.parse(localStorage.settings || '{}'); } catch { return {}; }
    }
    function renderPreferences(settings) {
        const sound = document.querySelector('[data-option="sound"]');
        const theme = document.querySelector('[data-option="darkMode"]');
        sound.setAttribute('aria-pressed', String(settings.sound !== false));
        sound.title = settings.sound === false ? 'Unmute sound' : 'Mute sound';
        theme.title = settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode';
        theme.setAttribute('aria-label', theme.title);
        document.documentElement.dataset.theme = settings.darkMode ? 'dark' : 'light';
    }
    document.querySelectorAll('.bannerPreference').forEach(button => {
        button.onclick = () => {
            const settings = preferences();
            const option = button.dataset.option;
            settings[option] = option === 'sound' ? settings.sound === false : !settings.darkMode;
            renderPreferences(settings);
            try { localStorage.settings = JSON.stringify(settings); } catch {}
            window.MapEditor.setGrid(document.querySelector('.gridToggle').getAttribute('aria-pressed') === 'true');
        };
    });
    renderPreferences(preferences());

    const testWindow = document.querySelector('.testWindow');
    testWindow.addEventListener('close', () => testWindow.querySelector('iframe')?.remove());
    window.EditorView = {
        setPanTool(on) { panTool = on; setHand(); },
        reset() { changeZoom(1); },
        playtest(map) {
            const frame = document.createElement('iframe');
            frame.title = 'Playtest';
            frame.src = 'index.html?playtest=1';
            frame.playtestMap = map;
            frame.addEventListener('load', () => frame.focus());
            testWindow.showModal();
            testWindow.appendChild(frame);
        }
    };
})();
