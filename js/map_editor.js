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
    var mapId = null;
    var publicId = null;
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

    // Shape-tool state ('line' | 'rect' | 'ellipse').
    var shapeAnchor = null;
    var shapePos = null;

    // Spawn dragging state.
    var spawnDrag = null;      // { s, origCx, origCy, startX, startY, moved }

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
        mapId = null;
        publicId = null;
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

    function drawSpawnMarker(cx, cy, number, angle) {
        var rad = (angle || 0) * 0.0174532925;
        var dx = Math.sin(rad), dy = -Math.cos(rad);
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        // Direction arrow (angle 0 = up, matching the in-game steering convention).
        ctx.beginPath();
        ctx.moveTo(cx + dx * 6, cy + dy * 6);
        ctx.lineTo(cx + dx * 17, cy + dy * 17);
        ctx.strokeStyle = 'rgba(37, 166, 168, 0.9)';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + dx * 17, cy + dy * 17, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#25a6a8';
        ctx.fill();
        // Numbered marker.
        ctx.beginPath();
        ctx.arc(cx, cy, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#25a6a8';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(number, cx, cy);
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
            mapId: mapId,
            publicId: publicId
        };
    }

    function restoreHistoryState(state) {
        spawns = state.spawns.map(function(s) { return { cx: s.cx, cy: s.cy, angle: s.angle || 0 }; });
        mapId = state.mapId;
        publicId = state.publicId;
        wallCtx.putImageData(state.image, 0, 0);
        composite();
        updateCounters();
        updateHistoryButtons();
    }

    function pushHistory() {
        if (historyIndex < history.length - 1) {
            history = history.slice(0, historyIndex + 1);
        }
        history.push(getHistoryState());
        if (history.length > maxHistory) {
            history.shift();
        } else {
            historyIndex++;
        }
        updateHistoryButtons();
    }

    function undo() {
        if (historyIndex > 0) {
            historyIndex--;
            restoreHistoryState(history[historyIndex]);
        }
    }

    function redo() {
        if (historyIndex < history.length - 1) {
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
        ctx.strokeStyle = 'rgba(46, 52, 64, 0.10)';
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
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(selection.x, selection.y, selection.w, selection.h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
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

    function getMousePos(evt) {
        var rect = canvas.getBoundingClientRect();
        var scaleX = canvas.width / rect.width;
        var scaleY = canvas.height / rect.height;
        return {
            x: (evt.clientX - rect.left) * scaleX,
            y: (evt.clientY - rect.top) * scaleY
        };
    }

    function isWallPixel(cx, cy) {
        var ix = Math.floor(cx);
        var iy = Math.floor(cy);
        if (ix < 0 || ix >= W || iy < 0 || iy >= H) return false;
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
            if (dx * dx + dy * dy <= 100) {
                return spawns[i];
            }
        }
        return null;
    }

    function addSpawn(cx, cy) {
        if (spawns.length >= 8) return false;
        if (isWallPixel(cx, cy)) {
            $('#mapEditorModal .editorError').text('Spawn points cannot be placed inside walls');
            return false;
        }
        // Default the heading toward the centre of the map (angle 0 = up).
        var angle = Math.round(Math.atan2(W / 2 - cx, -(H / 2 - cy)) / 0.0174532925);
        angle = ((angle % 360) + 360) % 360;
        spawns.push({ cx: cx, cy: cy, angle: angle });
        $('#mapEditorModal .editorError').text('');
        composite();
        updateCounters();
        return true;
    }

    function updateCounters() {
        $('#mapEditorModal .spawnCount').text(spawns.length + '/8');
        $('#mapEditorModal .save').prop('disabled', uploadPending || imageLoading);
        $('#mapEditorModal .publish').prop('disabled', uploadPending || imageLoading || spawns.length !== 8);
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

    function loadMap(id, name, imageDataUrl, spawnList, pubId) {
        mapVersion++;
        var loadingVersion = mapVersion;
        imageLoading = !!imageDataUrl;
        mapId = id || null;
        publicId = pubId || null;
        updatePublishedLink();
        $('#mapEditorModal .mapName').val(name || '');
        spawns = spawnList ? spawnList.map(function(s) {
            return { cx: s.cx, cy: s.cy, angle: s.angle || 0 };
        }) : [];
        selection = null;
        moveState = 'idle';
        selectionImage = null;
        shapeAnchor = null;
        shapePos = null;
        spawnDrag = null;
        wallCtx.clearRect(0, 0, W, H);
        if (imageDataUrl) {
            updateCounters();
            var img = new Image();
            img.onload = function() {
                if (loadingVersion !== mapVersion) return;
                imageLoading = false;
                wallCtx.drawImage(img, 0, 0);
                composite();
                updateCounters();
                pushHistory();
            };
            img.onerror = function() {
                if (loadingVersion !== mapVersion) return;
                clearCanvas();
                $('#mapEditorModal .editorError').text('Could not open the map image');
            };
            img.src = imageDataUrl;
        } else {
            composite();
            updateCounters();
            pushHistory();
        }
    }

    function updatePublishedLink() {
        var $link = $('#mapEditorModal .publishedMapLink').prop('hidden', !publicId);
        if (publicId) $link.attr('href', 'index.html?map=' + encodeURIComponent(publicId));
        else $link.removeAttr('href');
    }

    function saveMap(publish) {
        if (uploadPending || imageLoading) return;
        var name = $('#mapEditorModal .mapName').val().trim();
        if (!name) {
            $('#mapEditorModal .editorError').text('Please enter a map name');
            return;
        }
        if (publish && spawns.length !== 8) {
            $('#mapEditorModal .editorError').text('You need exactly 8 spawn points to publish');
            return;
        }

        var payload = {
            id: mapId,
            name: name,
            image: getMapImage(),
            spawns: spawns
        };

        var endpoint = publish ? '/api/maps/publish' : '/api/maps/save';
        var uploadingVersion = mapVersion;
        uploadPending = true;
        updateCounters();
        api('POST', endpoint, payload)
            .done(function(res) {
                if (uploadingVersion === mapVersion) {
                    mapId = res.map.id;
                    if (res.publicId) publicId = res.publicId;
                    updatePublishedLink();
                    $('#mapEditorModal .editorError').text('');
                    $('#mapEditorModal .editorSuccess').text(publish ? 'Published! ID: ' + publicId : 'Saved to your account');
                }
                loadUserMaps();
            })
            .fail(function(xhr) {
                var err = xhr.responseJSON && xhr.responseJSON.error ? xhr.responseJSON.error : 'Save failed';
                if (xhr.status === 401) $('#mapEditorModal .mapSignIn').prop('hidden', false);
                $('#mapEditorModal .editorError').text(err);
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
        $('#mapEditorModal .editorSuccess').text('Downloaded ' + name + '.json');
    }

    function importMapData(data) {
        if (!data || typeof data !== 'object') throw new Error('not a map file');
        if (typeof data.image !== 'string' || data.image.indexOf('data:image') !== 0) {
            throw new Error('map file has no image');
        }
        var sp = Array.isArray(data.spawns) ? data.spawns.slice(0, 8).map(function(s) {
            return {
                cx: clamp(+s.cx || 0, 0, W),
                cy: clamp(+s.cy || 0, 0, H),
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
                $('#mapEditorModal .editorError').text('');
                $('#mapEditorModal .editorSuccess').text('Loaded map from file');
            } catch (err) {
                $('#mapEditorModal .editorError').text('Could not load file: ' + err.message);
            }
        };
        reader.onerror = function() {
            $('#mapEditorModal .editorError').text('Could not read file');
        };
        reader.readAsText(file);
    }

    function loadUserMaps() {
        api('GET', '/api/maps/mine')
            .done(function(res) {
                $('#mapEditorModal .mapSignIn').prop('hidden', true);
                var $list = $('#mapEditorModal .mapList').empty();
                res.maps.forEach(function(m) {
                    var label = (m.name || 'Untitled') + (m.published ? ' (' + m.public_id + ')' : ' [draft]');
                    var $item = $('<div class="mapListItem">').text(label);
                    $item.on('click', function() {
                        var endpoint = ContrailsApi.isCloud ? '/api/maps/mine/' + m.id : '/api/maps/' + (m.public_id || m.id);
                        api('GET', endpoint)
                            .done(function(mapRes) {
                                loadMap(mapRes.id || m.id, mapRes.name, mapRes.image, mapRes.spawns, mapRes.publicId);
                            })
                            .fail(function() {
                                $('#mapEditorModal .editorError').text('Could not load map');
                            });
                    });
                    $list.append($item);
                });
            })
            .fail(function(xhr) {
                var $list = $('#mapEditorModal .mapList').empty();
                $('#mapEditorModal .mapSignIn').prop('hidden', xhr.status !== 401);
                if (xhr.status !== 401) $list.text('Could not load your saved maps');
            });
    }

    // Tool selection -------------------------------------------------------

    function setTool(tool) {
        currentTool = tool;
        if (tool === 'pink' || tool === 'grey' || tool === 'brush') {
            lastColorTool = lastColorTool || 'pink';
        }
        $('#mapEditorModal .tool').removeClass('active');
        $('#mapEditorModal .tool[data-tool="' + tool + '"]').addClass('active');
        shapeAnchor = null;
        shapePos = null;
        spawnDrag = null;
        if (tool !== 'move') {
            selection = null;
            moveState = 'idle';
            selectionImage = null;
        }
        composite();
    }

    $('#mapEditorModal .tool').on('click', function() {
        setTool($(this).data('tool'));
    });

    function setColor(color) {
        lastColorTool = color;
        $('#mapEditorModal .colorSelected').css({ background: colors[color], borderColor: colors[color] });
        $('#mapEditorModal .colorOptions').removeClass('open');
    }

    $('#mapEditorModal .colorSelected').on('click', function(e) {
        e.stopPropagation();
        $('#mapEditorModal .colorOptions').toggleClass('open');
    });

    $('#mapEditorModal .colorOption').on('click', function(e) {
        e.stopPropagation();
        setColor($(this).data('color'));
    });

    $(document).on('click', function() {
        $('#mapEditorModal .colorOptions').removeClass('open');
    });

    setColor('pink');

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

    $canvas.on('mousedown', function(e) {
        e.preventDefault();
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
                    var list = spawnsInSelection();
                    for (var i = 0; i < list.length; i++) {
                        list[i]._origCx = list[i].cx;
                        list[i]._origCy = list[i].cy;
                    }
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
            if (hit) {
                if (e.shiftKey) {
                    // Shift-click rotates the spawn heading in 45° steps.
                    hit.angle = (((hit.angle || 0) + 45) % 360 + 360) % 360;
                    composite();
                    pushHistory();
                } else {
                    // Start a potential drag; released without moving = delete.
                    spawnDrag = { s: hit, origCx: hit.cx, origCy: hit.cy, startX: pos.x, startY: pos.y, moved: false };
                }
                return;
            }
            var p = maybeSnap(pos);
            if (addSpawn(p.x, p.y)) {
                pushHistory();
            }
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

    $canvas.on('mousemove', function(e) {
        var pos = getMousePos(e);

        if (spawnDrag) {
            var p = maybeSnap(pos);
            spawnDrag.s.cx = clamp(p.x, 0, W);
            spawnDrag.s.cy = clamp(p.y, 0, H);
            if (Math.abs(p.x - spawnDrag.startX) + Math.abs(p.y - spawnDrag.startY) > 2) {
                spawnDrag.moved = true;
            }
            composite();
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
                var dx = nx - selection.x;
                var dy = ny - selection.y;
                selection.x = nx;
                selection.y = ny;
                var list = spawnsInSelection();
                for (var i = 0; i < list.length; i++) {
                    list[i].cx = list[i]._origCx + dx;
                    list[i].cy = list[i]._origCy + dy;
                }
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

        if (!isDrawing || currentTool === 'spawn') {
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
            if (!d.moved) {
                if (isLeave) {
                    // Cancelled press: put the spawn back.
                    d.s.cx = d.origCx;
                    d.s.cy = d.origCy;
                    composite();
                    return;
                }
                // Plain click on a spawn removes it.
                var idx = spawns.indexOf(d.s);
                if (idx > -1) spawns.splice(idx, 1);
                composite();
                updateCounters();
                pushHistory();
            } else {
                // Don't allow dropping a spawn inside a wall.
                if (isWallPixel(d.s.cx, d.s.cy)) {
                    d.s.cx = d.origCx;
                    d.s.cy = d.origCy;
                }
                composite();
                updateCounters();
                pushHistory();
            }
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
                    var list = spawnsInSelection();
                    for (var i = 0; i < list.length; i++) {
                        delete list[i]._origCx;
                        delete list[i]._origCy;
                    }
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

    $canvas.on('mouseup', function() { finishInteraction(false); });
    $canvas.on('mouseleave', function() { finishInteraction(true); });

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
        $('#mapEditorModal .brushSize').removeClass('active');
        $('#mapEditorModal .brushSize[data-size="' + size + '"]').addClass('active');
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
        $('#mapEditorModal .mirrorBtn').removeClass('active');
        $('#mapEditorModal .mirrorBtn[data-mirror="' + mode + '"]').addClass('active');
    }

    $('#mapEditorModal .mirrorBtn').on('click', function() {
        setMirror($(this).data('mirror'));
    });

    function setGrid(on) {
        gridOn = !!on;
        $('#mapEditorModal .gridToggle').toggleClass('active', gridOn);
        composite();
    }

    function setSnap(on) {
        snapOn = !!on;
        $('#mapEditorModal .snapToggle').toggleClass('active', snapOn);
    }

    $('#mapEditorModal .gridToggle').on('click', function() { setGrid(!gridOn); });
    $('#mapEditorModal .snapToggle').on('click', function() { setSnap(!snapOn); });

    // Keyboard shortcuts -----------------------------------------------------

    var toolKeys = {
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
        if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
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

    loadUserMaps();

    // Record the initial blank state.
    pushHistory();

    // Expose helpers for the game client and tests.
    window.MapEditor = {
        loadMap: loadMap,
        getMapImage: getMapImage,
        getWallCanvas: function() { return wallCanvas; },
        setTool: setTool,
        drawLine: drawLine,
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
