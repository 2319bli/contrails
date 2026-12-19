$(function() {
    var $modal = $('#mapEditorModal');
    var $canvas = $('#mapEditorCanvas');
    if (!$canvas.length) return;

    var canvas = $canvas[0];
    var ctx = canvas.getContext('2d');
    var W = 1000, H = 720;
    canvas.width = W;
    canvas.height = H;

    var currentTool = 'brush';
    var lastColorTool = 'pink';     // shapes are stamped with this wall colour
    var brushSize = 10;
    var brushSizes = [4, 10, 20, 40];
    var isDrawing = false;
    var spawns = [];
    var blockedSpawns = [];
    // History states of the same document share its name and cloud identity.
    var currentMap = { id: null, publicId: null, name: '' };
    var draftKey = 'contrails.editorDraft';
    var draftTimer, messageTimer;
    var selectedSpawn = 0;
    var headingPreview = null;
    var arrowLength = 28;
    var picker = $modal.find('.spawnPicker')[0];
    var angleInput = $modal.find('.spawnAngle')[0];
    var compass = $modal.find('.angleField svg')[0];
    var activePointer = null;
    var uploadPending = false;
    var imageLoading = false;
    var mapVersion = 0;

    // Options.
    var mirrorMode = 'off';         // 'off' | 'h' | 'v' | 'both'
    var gridOn = false;
    var snapOn = false;
    var gridSize = 40;

    // Move-selection state.
    var selection = null;      // { x, y, w, h }
    var moveState = 'idle';    // 'idle' | 'selecting' | 'dragging'
    var moveOffset = { x: 0, y: 0 };
    var selectionImage = null;
    var movingSpawns = [];

    // Shape-tool state ('line' | 'rect' | 'ellipse').
    var shapeAnchor = null;
    var shapePos = null;

    // Spawn dragging state.
    var spawnDrag = null;      // Move a number, aim an arrow, or place and aim in one gesture.

    var colors = {
        pink: '#E49',
        grey: '#888'
    };

    var parsedColors = {};
    function parseColor(name) {
        if (!parsedColors[name]) {
            var c = document.createElement('canvas');
            c.width = 1; c.height = 1;
            var cx = c.getContext('2d');
            cx.fillStyle = colors[name] || name;
            cx.fillRect(0, 0, 1, 1);
            var d = cx.getImageData(0, 0, 1, 1).data;
            parsedColors[name] = { r: d[0], g: d[1], b: d[2], a: d[3] };
        }
        return parsedColors[name];
    }

    function isBrushTool(tool) { return tool === 'brush' || tool === 'erase'; }
    function isShapeTool(tool) { return tool === 'line' || tool === 'rect' || tool === 'ellipse' || tool === 'iceberg'; }

    function clearCanvas() {
        ctx.clearRect(0, 0, W, H);
        wallCtx.clearRect(0, 0, W, H);
        spawns = [];
        currentMap = { id: null, publicId: null, name: '' };
        $modal.find('.mapName').val('');
        EditorView.reset();
        imageLoading = false;
        mapVersion++;
        updatePublishedLink();
        selection = null;
        moveState = 'idle';
        selectionImage = null;
        shapeAnchor = null;
        shapePos = null;
        spawnDrag = null;
        updateCounters();
    }

    // Keep labels legible at fit-to-screen zoom without changing map coordinates.
    var markerScale = 1;
    new ResizeObserver(function(entries) {
        markerScale = clamp(W / entries[0].contentRect.width, 1, 4);
        composite();
    }).observe(canvas);

    function drawSpawnMarker(cx, cy, number, angle) {
        var blocked = blockedSpawns.includes(number);
        var editing = currentTool === 'spawn';
        var selected = editing && number === selectedSpawn + 1;
        if (selected && headingPreview !== null) angle = headingPreview;
        var length = editing ? arrowLength : 18;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(markerScale, markerScale);
        ctx.save();
        ctx.rotate(angle * Math.PI / 180);
        // The tip is also the drag handle. A white outline keeps it visible on walls.
        ctx.beginPath();
        ctx.moveTo(-2, -6);
        ctx.lineTo(-2, -length + 5);
        ctx.lineTo(-6, -length + 5);
        ctx.lineTo(0, -length - 4);
        ctx.lineTo(6, -length + 5);
        ctx.lineTo(2, -length + 5);
        ctx.lineTo(2, -6);
        ctx.closePath();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.fillStyle = blocked ? '#8a1925' : selected ? '#116669' : '#178386';
        ctx.fill();
        ctx.restore();
        if (selected) {
            ctx.beginPath();
            ctx.arc(0, 0, 11, 0, Math.PI * 2);
            ctx.strokeStyle = '#20b5b8';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        if (blocked) {
            ctx.beginPath();
            ctx.arc(0, 0, 13, 0, Math.PI * 2);
            ctx.strokeStyle = '#8a1925';
            ctx.lineWidth = 3;
            ctx.stroke();
        }
        // Numbered marker.
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fillStyle = blocked ? '#8a1925' : '#178386';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(number, 0, 0);
        ctx.restore();
    }

    // Use an offscreen canvas for walls so spawn markers can be toggled without erasing walls.
    var wallCanvas = document.createElement('canvas');
    wallCanvas.width = W;
    wallCanvas.height = H;
    var wallCtx = wallCanvas.getContext('2d');

    function drawRoundRect(ctx, x, y, w, h, r) {
        if (ctx.roundRect) {
            ctx.roundRect(x, y, w, h, r);
            return;
        }
        r = Math.min(r, w / 2, h / 2);
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
    }

    var objects = {
        iceberg: function(ctx) {
            ctx.beginPath();
            ctx.moveTo(130, 10);
            ctx.lineTo(90, 105);
            ctx.lineTo(20, 130);
            ctx.lineTo(-85, 95);
            ctx.lineTo(-130, -20);
            ctx.lineTo(-85, -100);
            ctx.lineTo(-18, -135);
            ctx.lineTo(70, -110);
            ctx.lineTo(115, -55);
            ctx.closePath();
            ctx.fillStyle = colors.pink;
            ctx.fill();
        },
        greyWallH: function(ctx) {
            ctx.beginPath();
            drawRoundRect(ctx, -350, -15, 700, 30, 15);
            ctx.fillStyle = colors.grey;
            ctx.fill();
        },
        greyWallV: function(ctx) {
            ctx.beginPath();
            drawRoundRect(ctx, -15, -350, 30, 700, 15);
            ctx.fillStyle = colors.grey;
            ctx.fill();
        },
        pinkPillar: function(ctx) {
            ctx.beginPath();
            drawRoundRect(ctx, -15, -350, 30, 700, 15);
            ctx.fillStyle = colors.pink;
            ctx.fill();
        },
        pinkCircle: function(ctx) {
            ctx.beginPath();
            ctx.arc(0, 0, 60, 0, Math.PI * 2);
            ctx.fillStyle = colors.pink;
            ctx.fill();
        }
    };

    function drawObject(cx, cy, name) {
        if (!objects[name]) return;
        wallCtx.save();
        wallCtx.translate(cx, cy);
        wallCtx.globalCompositeOperation = 'source-over';
        objects[name](wallCtx);
        wallCtx.restore();
        composite();
        pushHistory();
    }

    var history = [];
    var historyIndex = -1;
    var maxHistory = 30;
    var strokeMade = false;

    function getHistoryState() {
        return {
            image: wallCtx.getImageData(0, 0, W, H),
            spawns: spawns.map(function(s) { return { cx: s.cx, cy: s.cy, angle: s.angle || 0 }; }),
            map: currentMap
        };
    }

    function restoreHistoryState(state) {
        spawns = state.spawns.map(function(s) { return { cx: s.cx, cy: s.cy, angle: s.angle || 0 }; });
        currentMap = state.map;
        $modal.find('.mapName').val(currentMap.name);
        selection = null;
        updatePublishedLink();
        scheduleDraft();
        wallCtx.putImageData(state.image, 0, 0);
        updateCounters(state.image);
        composite();
        updateHistoryButtons();
    }

    function pushHistory() {
        if (history.length) scheduleDraft();
        if (historyIndex < history.length - 1) {
            history = history.slice(0, historyIndex + 1);
        }
        var state = getHistoryState();
        history.push(state);
        updateCounters(state.image);
        if (history.length > maxHistory) {
            history.shift();
        } else {
            historyIndex++;
        }
        updateHistoryButtons();
    }

    function undo() {
        if (!imageLoading && activePointer === null && historyIndex > 0) {
            historyIndex--;
            restoreHistoryState(history[historyIndex]);
        }
    }

    function redo() {
        if (!imageLoading && activePointer === null && historyIndex < history.length - 1) {
            historyIndex++;
            restoreHistoryState(history[historyIndex]);
        }
    }

    function updateHistoryButtons() {
        $('#mapEditorModal .undo').prop('disabled', historyIndex <= 0);
        $('#mapEditorModal .redo').prop('disabled', historyIndex >= history.length - 1);
    }

    function composite() {
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(wallCanvas, 0, 0);
        drawGrid();
        for (var i = 0; i < spawns.length; i++) {
            drawSpawnMarker(spawns[i].cx, spawns[i].cy, i + 1, spawns[i].angle);
        }
        drawSelectionOverlay();
        updateDuplicateButton();
    }

    function drawGrid() {
        if (!gridOn) return;
        ctx.save();
        ctx.strokeStyle = document.documentElement.dataset.theme === 'dark' ? 'rgba(255,255,255,.24)' : 'rgba(46,52,64,.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var x = gridSize; x < W; x += gridSize) {
            ctx.moveTo(x + 0.5, 0);
            ctx.lineTo(x + 0.5, H);
        }
        for (var y = gridSize; y < H; y += gridSize) {
            ctx.moveTo(0, y + 0.5);
            ctx.lineTo(W, y + 0.5);
        }
        ctx.stroke();
        ctx.restore();
    }

    function drawSelectionOverlay() {
        if (!selection) return;
        ctx.save();
        ctx.strokeStyle = '#18888b';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(selection.x, selection.y, selection.w, selection.h);
        ctx.fillStyle = 'rgba(37, 166, 168, 0.12)';
        ctx.fillRect(selection.x, selection.y, selection.w, selection.h);
        ctx.restore();
    }

    function drawBrushRing(pos) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, Math.max(brushSize / 2, 2), 0, Math.PI * 2);
        ctx.strokeStyle = currentTool === 'erase' ? 'rgba(192, 57, 43, 0.8)' : 'rgba(46, 52, 64, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.restore();
    }

    // Mirrored copies of a stroke segment, primary first.
    function mirrorVariants(x0, y0, x1, y1) {
        var segs = [[x0, y0, x1, y1]];
        if (mirrorMode === 'h' || mirrorMode === 'both') segs.push([W - x0, y0, W - x1, y1]);
        if (mirrorMode === 'v' || mirrorMode === 'both') segs.push([x0, H - y0, x1, H - y1]);
        if (mirrorMode === 'both') segs.push([W - x0, H - y0, W - x1, H - y1]);
        return segs;
    }

    function maybeSnap(p) {
        if (!snapOn) return p;
        return {
            x: Math.round(p.x / gridSize) * gridSize,
            y: Math.round(p.y / gridSize) * gridSize
        };
    }

    function drawLine(x0, y0, x1, y1) {
        wallCtx.lineCap = 'round';
        wallCtx.lineJoin = 'round';
        wallCtx.lineWidth = brushSize;
        if (currentTool === 'erase') {
            wallCtx.globalCompositeOperation = 'destination-out';
        } else {
            wallCtx.globalCompositeOperation = 'source-over';
            wallCtx.strokeStyle = colors[currentTool] || colors[lastColorTool] || colors.pink;
        }
        var segs = mirrorVariants(x0, y0, x1, y1);
        wallCtx.beginPath();
        for (var i = 0; i < segs.length; i++) {
            wallCtx.moveTo(segs[i][0], segs[i][1]);
            wallCtx.lineTo(segs[i][2], segs[i][3]);
        }
        wallCtx.stroke();
        wallCtx.globalCompositeOperation = 'source-over';
        composite();
    }

    function drawDot(x, y) {
        drawLine(x, y, x, y);
    }

    // Shape tools ---------------------------------------------------------

    function drawShapeOn(targetCtx, tool, ax, ay, bx, by, color, preview) {
        targetCtx.save();
        if (preview) targetCtx.globalAlpha = 0.55;
        targetCtx.fillStyle = color;
        targetCtx.strokeStyle = color;
        if (tool === 'line') {
            targetCtx.lineCap = 'round';
            targetCtx.lineWidth = brushSize;
            targetCtx.beginPath();
            targetCtx.moveTo(ax, ay);
            targetCtx.lineTo(bx, by);
            targetCtx.stroke();
        } else if (tool === 'rect') {
            var r = normalizeRect({ x: ax, y: ay, w: bx - ax, h: by - ay });
            targetCtx.fillRect(r.x, r.y, Math.max(r.w, 1), Math.max(r.h, 1));
        } else if (tool === 'ellipse') {
            var cx = (ax + bx) / 2, cy = (ay + by) / 2;
            var rx = Math.max(Math.abs(bx - ax) / 2, 1), ry = Math.max(Math.abs(by - ay) / 2, 1);
            targetCtx.beginPath();
            targetCtx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
            targetCtx.fill();
        } else if (tool === 'iceberg') {
            var r = normalizeRect({ x: ax, y: ay, w: bx - ax, h: by - ay });
            var cx = r.x + r.w / 2;
            var cy = r.y + r.h / 2;
            var icebergPoints = [[130,10],[90,105],[20,130],[-85,95],[-130,-20],[-85,-100],[-18,-135],[70,-110],[115,-55]];
            var minX = -130, maxX = 130, minY = -135, maxY = 130;
            var scale = Math.min(r.w / (maxX - minX), r.h / (maxY - minY));
            var ox = cx - scale * (minX + maxX) / 2;
            var oy = cy - scale * (minY + maxY) / 2;
            targetCtx.beginPath();
            targetCtx.moveTo(ox + scale * icebergPoints[0][0], oy + scale * icebergPoints[0][1]);
            for (var i = 1; i < icebergPoints.length; i++) {
                targetCtx.lineTo(ox + scale * icebergPoints[i][0], oy + scale * icebergPoints[i][1]);
            }
            targetCtx.closePath();
            targetCtx.fill();
        }
        targetCtx.restore();
    }

    function stampShape(tool, ax, ay, bx, by) {
        var boxes = mirrorVariants(ax, ay, bx, by);
        for (var i = 0; i < boxes.length; i++) {
            drawShapeOn(wallCtx, tool, boxes[i][0], boxes[i][1], boxes[i][2], boxes[i][3], colors[lastColorTool], false);
        }
        composite();
        pushHistory();
    }

    function getMousePos(evt, allowOutside) {
        var rect = canvas.getBoundingClientRect();
        var scaleX = canvas.width / rect.width;
        var scaleY = canvas.height / rect.height;
        var x = (evt.clientX - rect.left) * scaleX;
        var y = (evt.clientY - rect.top) * scaleY;
        // Keep the full pointer vector when aiming outwards near a map edge.
        return allowOutside ? { x: x, y: y } : { x: clamp(x, 0, W), y: clamp(y, 0, H) };
    }

    function isWallPixel(cx, cy, image) {
        var ix = Math.floor(cx);
        var iy = Math.floor(cy);
        if (ix < 0 || ix >= W || iy < 0 || iy >= H) return false;
        if (image) return image.data[(iy * W + ix) * 4 + 3] > 0;
        var pixel = wallCtx.getImageData(ix, iy, 1, 1).data;
        return pixel[3] > 0;
    }

    function normalizeRect(r) {
        var x = r.x, y = r.y, w = r.w, h = r.h;
        if (w < 0) { x += w; w = -w; }
        if (h < 0) { y += h; h = -h; }
        return { x: x, y: y, w: w, h: h };
    }

    function clamp(val, min, max) {
        return Math.max(min, Math.min(max, val));
    }

    function spawnsInSelection() {
        if (!selection) return [];
        var r = normalizeRect(selection);
        var list = [];
        for (var i = 0; i < spawns.length; i++) {
            var s = spawns[i];
            if (s.cx >= r.x && s.cx <= r.x + r.w && s.cy >= r.y && s.cy <= r.y + r.h) {
                list.push(s);
            }
        }
        return list;
    }

    function findSpawnAt(x, y) {
        for (var i = spawns.length - 1; i >= 0; i--) {
            var dx = spawns[i].cx - x;
            var dy = spawns[i].cy - y;
            if (dx * dx + dy * dy <= 100 * markerScale * markerScale) {
                return spawns[i];
            }
        }
        return null;
    }

    function wrapAngle(degrees) {
        var result = degrees % 360;
        return result < 0 ? result + 360 : result;
    }

    function direction(dx, dy) {
        // Canvas y increases downwards. Game headings turn clockwise from up.
        return wrapAngle(Math.round(Math.atan2(dx, -dy) * 180 / Math.PI));
    }

    function arrowAt(pos) {
        for (var i = spawns.length - 1; i >= 0; i--) {
            var s = spawns[i];
            var rad = s.angle * Math.PI / 180;
            var x = s.cx + arrowLength * markerScale * Math.sin(rad);
            var y = s.cy - arrowLength * markerScale * Math.cos(rad);
            if (Math.hypot(pos.x - x, pos.y - y) <= 12 * markerScale) return s;
        }
        return null;
    }

    function displayAngle(angle) {
        angleInput.value = angle;
        compass.style.transform = 'rotate(' + angle + 'deg)';
    }

    function syncSpawnControls() {
        selectedSpawn = clamp(selectedSpawn, 0, Math.max(0, spawns.length - 1));
        var editing = currentTool === 'spawn' && spawns.length > 0;
        $modal.find('.spawnControls').prop('hidden', !editing);
        $modal.find('.toolName').prop('hidden', editing);
        if (currentTool === 'spawn') {
            $modal.find('.toolHint').text(editing ?
                'Drag arrow to aim · Drag number to move · Tap number to remove' :
                'Tap to place or drag to aim');
        }
        if (!editing) return;
        if (picker.length !== spawns.length) {
            picker.length = 0;
            spawns.forEach(function(_, i) { picker.add(new Option('Spawn ' + (i + 1), i)); });
        }
        picker.selectedIndex = selectedSpawn;
        if (document.activeElement !== angleInput) displayAngle(spawns[selectedSpawn].angle);
    }

    function changeHeading(degrees) {
        var s = spawns[selectedSpawn];
        headingPreview = null;
        if (!s) return;
        var angle = Number.isFinite(degrees) ? wrapAngle(degrees) : s.angle;
        if (angle !== s.angle) {
            s.angle = angle;
            pushHistory();
        }
        displayAngle(angle);
        composite();
    }

    picker.addEventListener('change', function() {
        selectedSpawn = picker.selectedIndex;
        syncSpawnControls();
        composite();
    });
    angleInput.addEventListener('focus', function() { this.select(); });
    angleInput.addEventListener('input', function() {
        headingPreview = Number.isFinite(this.valueAsNumber) ? wrapAngle(this.valueAsNumber) : null;
        compass.style.transform = 'rotate(' + (headingPreview ?? spawns[selectedSpawn].angle) + 'deg)';
        composite();
    });
    angleInput.addEventListener('blur', function() {
        changeHeading(this.valueAsNumber);
    });
    angleInput.addEventListener('keydown', function(e) {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            var angle = headingPreview ?? spawns[selectedSpawn].angle;
            headingPreview = wrapAngle(angle + (e.key === 'ArrowUp' ? 1 : -1));
            displayAngle(headingPreview);
            composite();
            return;
        }
        if (e.key === 'Escape') {
            e.stopPropagation();
            this.value = spawns[selectedSpawn].angle;
        }
        if (e.key === 'Escape' || e.key === 'Enter') this.blur();
    });
    $modal.find('.rotate').on('click', function() {
        changeHeading(spawns[selectedSpawn].angle + 45);
    });

    function addSpawn(cx, cy) {
        if (spawns.length >= 8) {
            notice('All 8 spawn points are placed. Drag one to move it.');
            return false;
        }
        cx = clamp(cx, 0, W - 1);
        cy = clamp(cy, 0, H - 1);
        if (isWallPixel(cx, cy)) {
            notice('Spawn points cannot be placed inside walls', true);
            return false;
        }
        var angle = direction(W / 2 - cx, H / 2 - cy);
        selectedSpawn = spawns.length;
        spawns.push({ cx: cx, cy: cy, angle: angle });
        notice('');
        composite();
        updateCounters();
        return true;
    }

    function findBlockedSpawns(image) {
        var blocked = [];
        spawns.forEach(function(s, i) {
            if (isWallPixel(s.cx, s.cy, image)) blocked.push(i + 1);
        });
        return blocked;
    }

    function blockedMessage(blocked) {
        return 'Move the marked spawns or erase the walls covering ' + blocked.join(', ') + '.';
    }

    function updateCounters(image) {
        syncSpawnControls();
        // Reuse the undo snapshot after each edit, never the canvas with markers.
        var blocked = findBlockedSpawns(image);
        var changed = blocked.join() !== blockedSpawns.join();
        blockedSpawns = blocked;
        if (changed) composite();
        var busy = uploadPending || imageLoading;
        var ready = spawns.length === 8 && !blocked.length;
        var warning = blocked.length ? blockedMessage(blocked) : '';
        $modal.find('.spawnCount').text(blocked.length ? blocked.length + ' blocked' : spawns.length + '/8');
        $modal.find('.spawnStatus').toggleClass('ready', ready).toggleClass('blocked', !!warning)
            .attr('title', warning || 'Select the spawn tool. Place 8 spawn points to publish.');
        $modal.find('.save').prop('disabled', busy);
        $modal.find('.publish').prop('disabled', busy || !ready)
            .attr('title', warning || (ready ? (currentMap.publicId ? 'Update the published map' : 'Publish this map') : 'Place 8 spawn points to publish'));
        $modal.find('.playtest').prop('disabled', imageLoading || !!warning)
            .attr('title', warning || 'Playtest against the computer');
        $modal.find('.download').prop('disabled', imageLoading);
    }

    function checkSpawns() {
        var blocked = findBlockedSpawns();
        if (!blocked.length) return true;
        selectedSpawn = blocked[0] - 1;
        setTool('spawn');
        notice(blockedMessage(blocked), true);
        return false;
    }

    function updateDuplicateButton() {
        $('#mapEditorModal .duplicate').prop('disabled', !(currentTool === 'move' && selection));
    }

    function duplicateSelection() {
        if (!selection) return;
        var r = normalizeRect(selection);
        if (r.w < 1 || r.h < 1) return;
        var img = wallCtx.getImageData(r.x, r.y, r.w, r.h);
        var tmp = document.createElement('canvas');
        tmp.width = r.w;
        tmp.height = r.h;
        tmp.getContext('2d').putImageData(img, 0, 0);
        var nx = clamp(r.x + 24, 0, W - r.w);
        var ny = clamp(r.y + 24, 0, H - r.h);
        wallCtx.drawImage(tmp, nx, ny);
        composite();
        pushHistory();
    }

    function api(method, url, data) {
        return ContrailsApi.request({
            type: method,
            url: url,
            contentType: 'application/json',
            data: JSON.stringify(data)
        });
    }

    function getMapImage() {
        // Return wall canvas as PNG (without spawn markers so they don't become walls).
        return wallCanvas.toDataURL('image/png');
    }

    function notice(message, error, signIn) {
        clearTimeout(messageTimer);
        $modal.find('.editorSuccess').text(error ? '' : message);
        $modal.find('.editorError').text(error ? message : '');
        $modal.find('.mapSignIn').prop('hidden', !signIn);
        if (message && !signIn) messageTimer = setTimeout(function() { notice(''); }, 3600);
    }

    // A single recovery copy for reloads and the round trip through login.
    // Never upload a work-in-progress when the player is only drawing.
    function storeDraft() {
        if (!draftTimer) return;
        // Don't persist a partial gesture while dragging.
        if (spawnDrag || moveState === 'dragging') {
            clearTimeout(draftTimer);
            draftTimer = setTimeout(storeDraft, 350);
            return;
        }
        clearTimeout(draftTimer);
        draftTimer = null;
        try {
            var draft = exportMapData();
            draft.id = currentMap.id;
            draft.publicId = currentMap.publicId;
            sessionStorage.setItem(draftKey, JSON.stringify(draft));
            $modal.find('.draftStatus').text('Saved in this tab');
        } catch (err) {
            $modal.find('.draftStatus').text('Autosave unavailable');
            notice('Autosave unavailable. Download a copy from File.', true);
        }
    }

    function scheduleDraft() {
        clearTimeout(draftTimer);
        $modal.find('.draftStatus').text('Saving…');
        draftTimer = setTimeout(storeDraft, 350);
    }

    window.addEventListener('pagehide', function() {
        if (headingPreview !== null) changeHeading(headingPreview);
        storeDraft();
    });
    window.addEventListener('pageshow', function(event) {
        // A logout in this tab clears account drafts, including cached history.
        if (event.persisted && currentMap.id && !sessionStorage.getItem(draftKey)) location.reload();
    });
    $modal.find('.mapName').on('input', function() {
        currentMap.name = this.value;
        scheduleDraft();
    }).on('keydown', function(e) {
        if (e.key === 'Enter' || e.which === 13) this.blur();
    });

    function loadMap(id, name, imageDataUrl, spawnList, pubId) {
        var version = ++mapVersion;
        function commit(img) {
            if (version !== mapVersion) return;
            imageLoading = false;
            currentMap = { id: id || null, name: name || '', publicId: pubId || null };
            $modal.find('.mapName').val(currentMap.name);
            updatePublishedLink();
            selectedSpawn = 0;
            spawns = (spawnList || []).map(function(s) {
                return { cx: s.cx, cy: s.cy, angle: Number.isFinite(+s.angle) ? wrapAngle(+s.angle) : 0 };
            });
            selection = selectionImage = shapeAnchor = shapePos = spawnDrag = null;
            moveState = 'idle';
            wallCtx.clearRect(0, 0, W, H);
            if (img) wallCtx.drawImage(img, 0, 0);
            EditorView.reset();
            composite();
            updateCounters();
            pushHistory();
        }
        if (!imageDataUrl) return commit(null);
        // Decode first so a corrupt file cannot wipe the open map.
        imageLoading = true;
        updateCounters();
        var img = new Image();
        img.onload = function() { commit(img); };
        img.onerror = function() {
            if (version !== mapVersion) return;
            imageLoading = false;
            updateCounters();
            notice('Could not open the map image', true);
        };
        img.src = imageDataUrl;
    }

    function updatePublishedLink() {
        var code = currentMap.publicId;
        var $link = $modal.find('.publishedMapLink').prop('hidden', !code);
        if (code) $link.attr('href', 'index.html?map=' + encodeURIComponent(code)).text(code);
        else $link.removeAttr('href').empty();
        $modal.find('.save span').text(code ? 'Save copy' : 'Save');
        $modal.find('.save').attr('title', code ? 'Save as a new private draft' : 'Save to account');
        $modal.find('.publish span').text(code ? 'Update' : 'Publish');
    }

    function saveMap(publish) {
        if (uploadPending || imageLoading) return;
        var name = $modal.find('.mapName').val().trim();
        if (!name) {
            notice('Give your map a name first', true);
            $modal.find('.mapName').focus();
            return;
        }
        if (publish && !checkSpawns()) return;
        if (publish && spawns.length !== 8) {
            notice('Place 8 spawn points to publish', true);
            return;
        }

        // Saving an existing public ID updates the live map on the server.
        // Only the explicit Publish/Update action may do that.
        var target = currentMap;
        var copy = !publish && !!target.publicId;
        var payload = { id: copy ? null : target.id, name: name, image: getMapImage(), spawns: spawns };
        uploadPending = true;
        updateCounters();
        api('POST', publish ? '/api/maps/publish' : '/api/maps/save', payload)
            .done(function(res) {
                if (target !== currentMap) return;
                if (copy) {
                    currentMap = { id: res.map.id, name: currentMap.name, publicId: null };
                    pushHistory();
                } else {
                    currentMap.id = res.map.id;
                    if (res.publicId) currentMap.publicId = res.publicId;
                }
                updatePublishedLink();
                scheduleDraft();
                notice(publish ? 'Published · ' + currentMap.publicId : 'Saved to your account');
            })
            .fail(function(xhr) {
                if (xhr.status === 401) return notice('Log in to save or publish.', true, true);
                notice(xhr.responseJSON && xhr.responseJSON.error || 'Save failed', true);
            })
            .always(function() {
                uploadPending = false;
                updateCounters();
            });
    }

    // File export / import -------------------------------------------------

    function exportMapData() {
        return {
            app: 'contrails-map',
            version: 1,
            name: ($('#mapEditorModal .mapName').val() || '').trim(),
            image: getMapImage(),
            spawns: spawns.map(function(s) { return { cx: s.cx, cy: s.cy, angle: s.angle || 0 }; })
        };
    }

    function downloadMap() {
        var data = exportMapData();
        var name = (data.name || 'contrails-map').replace(/[^a-z0-9\-_]+/gi, '_');
        var blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function() {
            URL.revokeObjectURL(a.href);
            a.remove();
        }, 100);
        notice('Downloaded ' + name + '.json');
    }

    function importMapData(data) {
        if (!data || typeof data !== 'object') throw new Error('not a map file');
        if (typeof data.image !== 'string' || data.image.indexOf('data:image') !== 0) {
            throw new Error('map file has no image');
        }
        var sp = Array.isArray(data.spawns) ? data.spawns.slice(0, 8).map(function(s) {
            return {
                cx: clamp(+s.cx || 0, 0, W - 1),
                cy: clamp(+s.cy || 0, 0, H - 1),
                angle: +s.angle || 0
            };
        }) : [];
        loadMap(null, typeof data.name === 'string' ? data.name : '', data.image, sp, null);
    }

    function importMapFile(file) {
        var reader = new FileReader();
        reader.onload = function() {
            try {
                importMapData(JSON.parse(reader.result));
                notice('Loaded map from file');
            } catch (err) {
                notice('Could not load file. ' + err.message, true);
            }
        };
        reader.onerror = function() {
            notice('Could not read file', true);
        };
        reader.readAsText(file);
    }

    // Fetch previews only as the corresponding cards scroll into the dialog.
    var library = $modal.find('.library')[0];
    var previews = new IntersectionObserver(function(entries) {
        entries.forEach(function(entry) {
            if (!entry.isIntersecting) return;
            previews.unobserve(entry.target);
            $(entry.target).trigger('preview');
        });
    }, { root: library });

    function addMapCard(m) {
        var $item = $('<button class="mapListItem">').prop('disabled', true);
        var $image = $('<img alt="">').appendTo($item);
        $('<strong>').text(m.name || 'Untitled map').appendTo($item);
        var $status = $('<small>').text(m.published ? 'Published · ' + m.public_id : 'Draft').appendTo($item);
        $item.one('preview', function() {
            var path = ContrailsApi.isCloud ? '/api/maps/mine/' + m.id : '/api/maps/' + (m.public_id || m.id);
            api('GET', path).done(function(map) {
                $image.attr('src', map.image);
                $item.prop('disabled', false).on('click', function() {
                    library.close();
                    loadMap(m.id, map.name, map.image, map.spawns, map.publicId);
                });
            }).fail(function() {
                $status.text('Could not load map');
            });
        });
        $modal.find('.mapList').append($item);
        previews.observe($item[0]);
    }

    var libraryRequest;
    $modal.find('.myMaps').on('click', function() {
        var $status = $modal.find('.libraryStatus').text('Loading maps…');
        $modal.find('.libraryLogin').prop('hidden', true);
        notice('');
        library.showModal();
        libraryRequest = api('GET', '/api/maps/mine').done(function(res) {
            $status.text(res.maps.length ? '' : 'Your saved maps will appear here.');
            res.maps.forEach(addMapCard);
        }).fail(function(xhr) {
            $status.text(xhr.status === 401 ? '' : 'Could not load your saved maps');
            $modal.find('.libraryLogin').prop('hidden', xhr.status !== 401);
        });
    });
    library.addEventListener('close', function() {
        if (libraryRequest) libraryRequest.abort();
        previews.disconnect();
        $modal.find('.mapList').empty();
    });

    $modal.find('.playtest').on('click', function() {
        if (!checkSpawns()) return;
        if (spawns.length < 2) {
            setTool('spawn');
            notice('Place at least 2 spawn points to play against the AI', true);
            return;
        }
        notice('');
        EditorView.playtest(exportMapData());
    });

    // Tool selection -------------------------------------------------------

    function setTool(tool) {
        if (activePointer !== null) return;
        if (tool === 'pink' || tool === 'grey') {
            setColor(tool);
            tool = 'brush';
        }
        currentTool = tool;
        canvas.style.cursor = '';
        var $tool = $modal.find('.tool').removeClass('active').attr('aria-pressed', 'false')
            .filter('[data-tool="' + tool + '"]').addClass('active').attr('aria-pressed', 'true');
        $modal.find('.toolName').text($tool.attr('aria-label') || 'Brush');
        $modal.find('.brushSizes').prop('hidden', !isBrushTool(tool) && tool !== 'line');
        $modal.find('.wallColors').prop('hidden', tool !== 'brush' && tool !== 'fill' && !isShapeTool(tool));
        $modal.find('.duplicate').prop('hidden', tool !== 'move');
        var hints = {
            move: 'Drag to select, then drag inside to move',
            pan: 'Zoom in, then drag the map'
        };
        $modal.find('.toolHint').text(hints[tool] || '');
        syncSpawnControls();
        EditorView.setPanTool(tool === 'pan');
        shapeAnchor = shapePos = spawnDrag = null;
        if (tool !== 'move') {
            selection = selectionImage = null;
            moveState = 'idle';
        }
        composite();
    }

    $modal.find('.tool').on('click', function() { setTool($(this).data('tool')); });
    $modal.find('.spawnStatus').on('click', function() { if (checkSpawns()) setTool('spawn'); });

    function setColor(color) {
        lastColorTool = color;
        $modal.find('.colorOption').attr('aria-pressed', 'false')
            .filter('[data-color="' + color + '"]').attr('aria-pressed', 'true');
    }
    $modal.find('.colorOption').on('click', function() { setColor($(this).data('color')); });

    // Flood fill -----------------------------------------------------------

    function colorMatches(r1, g1, b1, a1, r2, g2, b2, a2) {
        var tol = 20;
        var tolA = 30;
        return Math.abs(r1 - r2) <= tol && Math.abs(g1 - g2) <= tol &&
               Math.abs(b1 - b2) <= tol && Math.abs(a1 - a2) <= tolA;
    }

    function fillArea(x, y, colorName) {
        x = Math.floor(x);
        y = Math.floor(y);
        if (x < 0 || x >= W || y < 0 || y >= H) return;

        var fill = parseColor(colorName);
        var imageData = wallCtx.getImageData(0, 0, W, H);
        var d = imageData.data;
        var i0 = (y * W + x) * 4;
        var tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2], ta = d[i0 + 3];

        if (colorMatches(tr, tg, tb, ta, fill.r, fill.g, fill.b, fill.a)) return;

        // Pixels with alpha above this are treated as solid walls/boundaries.
        // Lower-alpha pixels (anti-aliased edges) are included in the fill so
        // the result has no fuzzy fringe.
        var solidThreshold = 255;

        function shouldFill(idx) {
            var a = d[idx + 3];
            if (a < solidThreshold) return true;
            return colorMatches(d[idx], d[idx + 1], d[idx + 2], a, tr, tg, tb, ta);
        }

        var stack = [x, y];
        while (stack.length) {
            var cy = stack.pop();
            var cx = stack.pop();
            var idx = (cy * W + cx) * 4;
            if (!shouldFill(idx)) continue;
            d[idx] = fill.r;
            d[idx + 1] = fill.g;
            d[idx + 2] = fill.b;
            d[idx + 3] = fill.a;
            if (cx + 1 < W) stack.push(cx + 1, cy);
            if (cx - 1 >= 0) stack.push(cx - 1, cy);
            if (cy + 1 < H) stack.push(cx, cy + 1);
            if (cy - 1 >= 0) stack.push(cx, cy - 1);
        }

        wallCtx.putImageData(imageData, 0, 0);
        composite();
        pushHistory();
    }

    // Canvas interactions --------------------------------------------------

    canvas.addEventListener('pointerdown', function(e) {
        if (imageLoading || !e.isPrimary || e.button !== 0 || activePointer !== null) return;
        e.preventDefault();
        notice('');
        document.activeElement.blur();
        activePointer = e.pointerId;
        canvas.setPointerCapture(activePointer);
        var pos = getMousePos(e);
        isDrawing = true;

        if (currentTool === 'move') {
            isDrawing = false;
            if (selection) {
                var r = normalizeRect(selection);
                if (pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h) {
                    // Start dragging the existing selection.
                    moveState = 'dragging';
                    moveOffset = { x: pos.x - r.x, y: pos.y - r.y };
                    selection = r;
                    selectionImage = wallCtx.getImageData(r.x, r.y, r.w, r.h);
                    // Remove the original pixels so they don't show under the dragged copy.
                    wallCtx.clearRect(r.x, r.y, r.w, r.h);
                    // Remember spawn points inside the selection so they move with it.
                    movingSpawns = spawnsInSelection().map(function(s) {
                        return { spawn: s, x: s.cx - r.x, y: s.cy - r.y };
                    });
                    composite();
                    return;
                }
            }
            // Start a new selection.
            moveState = 'selecting';
            selection = { x: pos.x, y: pos.y, w: 0, h: 0 };
            selectionImage = null;
            composite();
            return;
        }

        if (currentTool === 'spawn') {
            isDrawing = false;
            var hit = findSpawnAt(pos.x, pos.y);
            var action = hit ? 'move' : 'aim';
            if (!hit) hit = arrowAt(pos);
            if (hit) {
                selectedSpawn = spawns.indexOf(hit);
                syncSpawnControls();
                if (e.shiftKey) {
                    changeHeading(hit.angle + 45);
                    return;
                }
                composite();
            } else {
                var p = maybeSnap(pos);
                if (!addSpawn(p.x, p.y)) return;
                action = 'place';
                hit = spawns[selectedSpawn];
            }
            spawnDrag = { s: hit, action: action, origCx: hit.cx, origCy: hit.cy, angle: hit.angle,
                startX: pos.x, startY: pos.y, moved: false };
        } else if (isShapeTool(currentTool)) {
            isDrawing = false;
            shapeAnchor = maybeSnap(pos);
            shapePos = shapeAnchor;
        } else if (currentTool.indexOf('object:') === 0) {
            isDrawing = false;
            drawObject(pos.x, pos.y, currentTool.replace('object:', ''));
        } else if (currentTool === 'fill') {
            isDrawing = false;
            fillArea(pos.x, pos.y, lastColorTool);
        } else if (currentTool.indexOf('fill_') === 0) {
            isDrawing = false;
            fillArea(pos.x, pos.y, currentTool.replace('fill_', ''));
        } else {
            lastX = pos.x;
            lastY = pos.y;
            strokeMade = true;
            drawDot(pos.x, pos.y);
        }
    });

    var lastX, lastY;

    canvas.addEventListener('pointermove', function(e) {
        if (!e.isPrimary || (activePointer !== null && activePointer !== e.pointerId)) return;
        var pos = getMousePos(e, spawnDrag && spawnDrag.action !== 'move');

        if (spawnDrag) {
            var drag = spawnDrag;
            if (!drag.moved && Math.hypot(pos.x - drag.startX, pos.y - drag.startY) < 3 * markerScale) return;
            drag.moved = true;
            if (drag.action === 'move') {
                var p = maybeSnap(pos);
                drag.s.cx = clamp(p.x, 0, W - 1);
                drag.s.cy = clamp(p.y, 0, H - 1);
            } else {
                drag.s.angle = direction(pos.x - drag.s.cx, pos.y - drag.s.cy);
                displayAngle(drag.s.angle);
            }
            composite();
            return;
        }
        if (currentTool === 'spawn') {
            canvas.style.cursor = findSpawnAt(pos.x, pos.y) ? 'move' : arrowAt(pos) ? 'grab' : '';
            return;
        }

        if (currentTool === 'move') {
            if (moveState === 'selecting') {
                selection.w = pos.x - selection.x;
                selection.h = pos.y - selection.y;
                composite();
            } else if (moveState === 'dragging' && selection && selectionImage) {
                var nx = clamp(pos.x - moveOffset.x, 0, W - selection.w);
                var ny = clamp(pos.y - moveOffset.y, 0, H - selection.h);
                selection.x = nx;
                selection.y = ny;
                movingSpawns.forEach(function(point) {
                    point.spawn.cx = clamp(nx + point.x, 0, W - 1);
                    point.spawn.cy = clamp(ny + point.y, 0, H - 1);
                });
                composite();
                ctx.save();
                ctx.globalAlpha = 0.75;
                ctx.putImageData(selectionImage, nx, ny);
                ctx.restore();
            }
            return;
        }

        if (shapeAnchor) {
            shapePos = maybeSnap(pos);
            composite();
            drawShapeOn(ctx, currentTool, shapeAnchor.x, shapeAnchor.y, shapePos.x, shapePos.y, colors[lastColorTool], true);
            return;
        }

        if (!isDrawing) {
            // Idle hover: show the brush outline.
            if (isBrushTool(currentTool)) {
                composite();
                drawBrushRing(pos);
            }
            return;
        }

        strokeMade = true;
        drawLine(lastX, lastY, pos.x, pos.y);
        lastX = pos.x;
        lastY = pos.y;
    });

    function finishInteraction(isLeave) {
        if (spawnDrag) {
            var d = spawnDrag;
            spawnDrag = null;
            if (isLeave) {
                if (d.action === 'place') spawns.pop();
                d.s.angle = d.angle;
                d.s.cx = d.origCx;
                d.s.cy = d.origCy;
            } else if (d.action === 'move' && !d.moved) {
                spawns.splice(spawns.indexOf(d.s), 1);
                pushHistory();
            } else if (d.action === 'move' && isWallPixel(d.s.cx, d.s.cy)) {
                d.s.cx = d.origCx;
                d.s.cy = d.origCy;
            } else if (d.action === 'place' || d.angle !== d.s.angle || d.origCx !== d.s.cx || d.origCy !== d.s.cy) {
                // Aim and placement form a single undo step, even for a long drag.
                pushHistory();
            }
            updateCounters();
            composite();
            return;
        }

        if (currentTool === 'move') {
            if (moveState === 'selecting') {
                if (selection) {
                    selection = normalizeRect(selection);
                    if (selection.w < 4 || selection.h < 4) selection = null;
                }
                moveState = 'idle';
            } else if (moveState === 'dragging') {
                if (selection && selectionImage) {
                    wallCtx.putImageData(selectionImage, selection.x, selection.y);
                    movingSpawns = [];
                    selectionImage = null;
                    pushHistory();
                }
                moveState = 'idle';
            }
            composite();
            return;
        }

        if (shapeAnchor) {
            var a = shapeAnchor, b = shapePos || shapeAnchor, tool = currentTool;
            shapeAnchor = null;
            shapePos = null;
            stampShape(tool, a.x, a.y, b.x, b.y);
            return;
        }

        if (strokeMade) {
            strokeMade = false;
            pushHistory();
        }
        isDrawing = false;
        if (isLeave) composite(); // clear the hover ring
    }

    function releasePointer(e) {
        if (activePointer !== e.pointerId) return;
        activePointer = null;
        finishInteraction(e.type !== 'pointerup');
    }
    canvas.addEventListener('pointerup', releasePointer);
    canvas.addEventListener('pointercancel', releasePointer);
    canvas.addEventListener('lostpointercapture', releasePointer);
    canvas.addEventListener('pointerleave', function() {
        if (activePointer === null) composite();
    });

    // Buttons & option toggles ----------------------------------------------

    $('#mapEditorModal .clear').on('click', function() {
        clearCanvas();
        pushHistory();
    });
    $('#mapEditorModal .save').on('click', function() { saveMap(false); });
    $('#mapEditorModal .publish').on('click', function() { saveMap(true); });
    $('#mapEditorModal .undo').on('click', undo);
    $('#mapEditorModal .redo').on('click', redo);
    $('#mapEditorModal .duplicate').on('click', duplicateSelection);
    $('#mapEditorModal .download').on('click', downloadMap);
    $('#mapEditorModal .upload').on('click', function() {
        $('#mapEditorModal .importFile').val('').click();
    });
    $('#mapEditorModal .importFile').on('change', function() {
        if (this.files && this.files[0]) importMapFile(this.files[0]);
    });

    function setBrushSize(size) {
        size = parseInt(size, 10);
        if (brushSizes.indexOf(size) === -1) return;
        brushSize = size;
        $modal.find('.brushSize').removeClass('active').attr('aria-pressed', 'false')
            .filter('[data-size="' + size + '"]').addClass('active').attr('aria-pressed', 'true');
    }

    function cycleBrush(dir) {
        var i = brushSizes.indexOf(brushSize);
        i = clamp(i + dir, 0, brushSizes.length - 1);
        setBrushSize(brushSizes[i]);
    }

    $('#mapEditorModal .brushSize').on('click', function() {
        setBrushSize($(this).data('size'));
    });

    function setMirror(mode) {
        if (['off', 'h', 'v', 'both'].indexOf(mode) === -1) return;
        mirrorMode = mode;
        $modal.find('.mirrorControl select').val(mode);
        $modal.find('.mirrorControl').toggleClass('active', mode !== 'off');
    }

    $modal.find('.mirrorControl select').on('change', function() { setMirror(this.value); });

    function setGrid(on) {
        gridOn = !!on;
        $modal.find('.gridToggle').attr('aria-pressed', String(gridOn));
        composite();
    }

    function setSnap(on) {
        snapOn = !!on;
        $modal.find('.snapToggle').attr('aria-pressed', String(snapOn));
    }

    $('#mapEditorModal .gridToggle').on('click', function() { setGrid(!gridOn); });
    $('#mapEditorModal .snapToggle').on('click', function() { setSnap(!snapOn); });

    // Keyboard shortcuts -----------------------------------------------------

    var toolKeys = {
        66: 'brush',   // B
        70: 'fill',    // F
        73: 'iceberg', // I
        72: 'pan',     // H
        80: 'pink',    // P
        71: 'grey',    // G
        69: 'erase',   // E
        83: 'spawn',   // S
        77: 'move',    // M
        76: 'line',    // L
        82: 'rect',    // R
        79: 'ellipse'  // O
    };

    $(document).on('keydown', function(e) {
        var tag = e.target.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable ||
                activePointer !== null || document.querySelector('dialog[open]')) return;
        if (e.ctrlKey || e.metaKey) {
            if (e.which === 90) {           // Ctrl+Z / Ctrl+Shift+Z
                e.preventDefault();
                if (e.shiftKey) redo(); else undo();
            } else if (e.which === 89) {    // Ctrl+Y
                e.preventDefault();
                redo();
            }
            return;
        }
        if (e.which === 219) {              // [
            cycleBrush(-1);
        } else if (e.which === 221) {       // ]
            cycleBrush(1);
        } else if (e.which === 68) {        // D
            duplicateSelection();
        } else if (toolKeys[e.which]) {
            setTool(toolKeys[e.which]);
        }
    });

    setTool('brush');
    setColor('pink');
    setBrushSize(10);
    updateCounters();
    pushHistory();
    try {
        var draft = JSON.parse(sessionStorage.getItem(draftKey));
        if (draft && draft.app === 'contrails-map' && /^data:image\/png;base64,/.test(draft.image)) {
            loadMap(draft.id, draft.name, draft.image, draft.spawns, draft.publicId);
        }
    } catch (err) {
        notice('Could not restore the draft from this tab', true);
    }

    // Expose helpers for the game client and tests.
    window.MapEditor = {
        loadMap: loadMap,
        getMapImage: getMapImage,
        getWallCanvas: function() { return wallCanvas; },
        setTool: setTool,
        drawLine: function(x0, y0, x1, y1) {
            drawLine(x0, y0, x1, y1);
            updateCounters();
        },
        fillArea: fillArea,
        drawObject: drawObject,
        addSpawn: function(cx, cy) { addSpawn(cx, cy); composite(); updateCounters(); },
        clear: clearCanvas,
        save: function() { saveMap(false); },
        publish: function() { saveMap(true); },
        getSpawns: function() { return spawns; },
        setBrushSize: setBrushSize,
        setMirror: setMirror,
        setGrid: setGrid,
        setSnap: setSnap,
        duplicateSelection: duplicateSelection,
        exportMapData: exportMapData,
        importMapData: importMapData
    };
});
