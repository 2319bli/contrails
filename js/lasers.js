Lasers = new (function() {
    var self = this;

    this.cycle = 6000;        // ms between volleys
    this.warning = 2000;      // ms of warning before firing
    this.duration = 1000;     // ms the beams stay active
    this.thickness = 18;
    this.state = 'idle';      // 'idle', 'warning', 'firing'
    this.nextWarning = 0;
    this.nextFire = 0;

    // Each laser type is an independent beam. Every volley randomly toggles each
    // type on or off (at least one type is always on).
    this.types = [
        { name: 'vLeftQuarter',    beam: { start: { x: -250, y:  360 }, end: { x: -250, y: -360 } } },
        { name: 'vLeftThird',      beam: { start: { x: -333.333, y:  360 }, end: { x: -333.333, y: -360 } } },
        { name: 'vHalf',           beam: { start: { x: 0, y:  360 }, end: { x: 0, y: -360 } } },
        { name: 'vRightThird',     beam: { start: { x: 333.333, y:  360 }, end: { x: 333.333, y: -360 } } },
        { name: 'vRightQuarter',   beam: { start: { x: 250, y:  360 }, end: { x: 250, y: -360 } } },
        { name: 'hTopThird',       beam: { start: { x: -500, y:  120 }, end: { x: 500, y:  120 } } },
        { name: 'hHalf',           beam: { start: { x: -500, y: 0 }, end: { x: 500, y: 0 } } },
        { name: 'hBottomThird',    beam: { start: { x: -500, y: -120 }, end: { x: 500, y: -120 } } },
        { name: 'leadingDiagonal', beam: { start: { x: -500, y:  360 }, end: { x: 500, y: -360 } } },
        { name: 'backwardsDiagonal', beam: { start: { x: 500, y:  360 }, end: { x: -500, y: -360 } } }
    ];

    this.typeMap = {};
    this.typeNames = [];
    for (var i = 0; i < this.types.length; i++) {
        this.typeMap[this.types[i].name] = this.types[i];
        this.typeNames.push(this.types[i].name);
    }

    this.activeTypes = [];
    this.patternName = '';
    this.beams = [];

    this.setTypes = function(names) {
        var active = [];
        for (var i = 0; i < names.length; i++) {
            if (self.typeMap[names[i]]) active.push(names[i]);
        }
        if (active.length === 0) active = [self.typeNames[0]];
        self.activeTypes = active;
        self.beams = active.map(function(n) { return self.typeMap[n].beam; });
        self.patternName = active.join('+');
    };

    this._pickPattern = function() {
        var active = [];
        do {
            active = [];
            for (var i = 0; i < self.typeNames.length; i++) {
                if (Math.random() < 0.5) active.push(self.typeNames[i]);
            }
        } while (active.length === 0);
        self.setTypes(active);
    };

    this.reset = function(roundStart) {
        if (Settings.mode !== 'laser') {
            self.state = 'idle';
            return;
        }
        self.nextFire = roundStart + self.cycle;
        self.nextWarning = self.nextFire - self.warning;
        self.state = 'idle';
        self._pickPattern();
    };

    this.update = function() {
        if (Settings.mode !== 'laser') return;

        var now = +new Date();

        while (now >= self.nextFire + self.duration) {
            self.nextFire += self.cycle;
            self.nextWarning += self.cycle;
            self._pickPattern();
        }

        if (now >= self.nextFire) {
            self.state = 'firing';
            self._carveBeams();
            self._killPlayers();
        } else if (now >= self.nextWarning) {
            self.state = 'warning';
        } else {
            self.state = 'idle';
        }
    };

    this._killPlayers = function() {
        if (!Game.players) return;
        for (var i = 0; i < Game.players.length; i++) {
            var p = Game.players[i];
            if (!p.alive) continue;
            if (p.ghost || (p.shield && p.powerup && p.powerup.inUse)) continue;
            for (var b = 0; b < self.beams.length; b++) {
                if (self._hitsBeam(p, self.beams[b])) {
                    p.die();
                    break;
                }
            }
        }
    };

    this._hitsBeam = function(p, beam) {
        // Use the same distance-to-segment check that bullets use for their hitbox.
        var maxdist = self.thickness / 2 + (Worm.thickness || 9) / 2;
        var maxdist2 = maxdist * maxdist;

        function dist2(v, w) {
            var dx = v.x - w.x, dy = v.y - w.y;
            return dx * dx + dy * dy;
        }
        function distToSegmentSquared(p, v, w) {
            var l2 = dist2(v, w);
            if (l2 === 0) return dist2(p, v);
            var t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
            if (t < 0) return dist2(p, v);
            if (t > 1) return dist2(p, w);
            return dist2(p, { x: v.x + t * (w.x - v.x), y: v.y + t * (w.y - v.y) });
        }

        var head = { x: p.x, y: p.y };
        var prev = { x: p.prevx, y: p.prevy };
        return distToSegmentSquared(head, beam.start, beam.end) <= maxdist2 ||
               distToSegmentSquared(prev, beam.start, beam.end) <= maxdist2;
    };

    this._carveBeams = function() {
        if (!Game.ctx || !Game.ctx_bg || !Game.virtualPixels) return;

        for (var i = 0; i < self.beams.length; i++) {
            var beam = self.beams[i];
            var absStart = self._toAbsolute(beam.start);
            var absEnd = self._toAbsolute(beam.end);

            // Erase from the foreground trail canvas.
            Game.ctx.save();
            Game.ctx.globalCompositeOperation = 'destination-out';
            Game.ctx.lineWidth = self.thickness + 4;
            Game.ctx.lineCap = 'round';
            Game.ctx.lineJoin = 'round';
            Game.ctx.beginPath();
            Game.ctx.moveTo(absStart.x, absStart.y);
            Game.ctx.lineTo(absEnd.x, absEnd.y);
            Game.ctx.stroke();
            Game.ctx.restore();

            // Erase from the background wall canvas.
            Game.ctx_bg.save();
            Game.ctx_bg.globalCompositeOperation = 'destination-out';
            Game.ctx_bg.lineWidth = self.thickness + 4;
            Game.ctx_bg.lineCap = 'round';
            Game.ctx_bg.lineJoin = 'round';
            Game.ctx_bg.beginPath();
            Game.ctx_bg.moveTo(absStart.x, absStart.y);
            Game.ctx_bg.lineTo(absEnd.x, absEnd.y);
            Game.ctx_bg.stroke();
            Game.ctx_bg.restore();

            // Erase from the collision mask for any beam orientation.
            var half = Math.ceil(self.thickness / 2) + 2;
            var minX = Math.min(absStart.x, absEnd.x);
            var maxX = Math.max(absStart.x, absEnd.x);
            var minY = Math.min(absStart.y, absEnd.y);
            var maxY = Math.max(absStart.y, absEnd.y);
            var x0 = Math.max(0, Math.floor(minX - half));
            var x1 = Math.min(cwidth - 1, Math.ceil(maxX + half));
            var y0 = Math.max(0, Math.floor(minY - half));
            var y1 = Math.min(cheight - 1, Math.ceil(maxY + half));

            var dx = absEnd.x - absStart.x;
            var dy = absEnd.y - absStart.y;
            var l2 = dx * dx + dy * dy;
            var half2 = half * half;

            for (var y = y0; y <= y1; y++) {
                for (var x = x0; x <= x1; x++) {
                    var dist2;
                    if (l2 === 0) {
                        var px = x - absStart.x, py = y - absStart.y;
                        dist2 = px * px + py * py;
                    } else {
                        var t = ((x - absStart.x) * dx + (y - absStart.y) * dy) / l2;
                        if (t < 0) {
                            var px = x - absStart.x, py = y - absStart.y;
                            dist2 = px * px + py * py;
                        } else if (t > 1) {
                            var px = x - absEnd.x, py = y - absEnd.y;
                            dist2 = px * px + py * py;
                        } else {
                            var projX = absStart.x + t * dx;
                            var projY = absStart.y + t * dy;
                            var px = x - projX, py = y - projY;
                            dist2 = px * px + py * py;
                        }
                    }
                    if (dist2 <= half2) {
                        Game.virtualPixels.data[(y * cwidth + x) * 4 + 3] = 0;
                    }
                }
            }
        }
    };

    this._toAbsolute = function(pt) {
        return {
            x: cwidth / 2 + pt.x,
            y: cheight / 2 - pt.y
        };
    };

    this.draw = function(ctx) {
        if (Settings.mode !== 'laser' || self.state === 'idle') return;

        ctx.save();
        var warning = self.state === 'warning';

        for (var i = 0; i < self.beams.length; i++) {
            var beam = self.beams[i];
            var a0 = self._toAbsolute(beam.start);
            var a1 = self._toAbsolute(beam.end);

            ctx.beginPath();
            ctx.moveTo(a0.x, a0.y);
            ctx.lineTo(a1.x, a1.y);

            if (warning) {
                ctx.globalAlpha = 0.55;
                ctx.strokeStyle = '#ff4d4d';
                ctx.lineWidth = 5;
                ctx.setLineDash([10, 10]);
                ctx.shadowBlur = 10;
                ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
            } else {
                ctx.globalAlpha = 0.9;
                ctx.strokeStyle = '#ff0000';
                ctx.lineWidth = self.thickness;
                ctx.setLineDash([]);
                ctx.lineCap = 'round';
                ctx.shadowBlur = 14;
                ctx.shadowColor = '#ff0000';
            }
            ctx.stroke();

            // Emitter marker.
            ctx.fillStyle = warning ? '#ff4d4d' : '#ff0000';
            ctx.globalAlpha = warning ? 0.5 : 1;
            ctx.beginPath();
            ctx.arc(a0.x, a0.y, 6, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    };
})();
