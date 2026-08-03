AI = new (function() {
    var self = this;

    this.maxRayDistance = 500;
    this.rayStep = 4;
    this.lookaheadFrames = 55;

    var DEG = Math.PI / 180;
    var MAX_TURN_RATE = 360 / 60; // per frame at 60fps; actual fps value used in turnToward

    function playerThickness(player) {
        return player.thickness || Worm.thickness;
    }

    function normAngle(a) {
        a = a % 360;
        if (a < 0) a += 360;
        return a;
    }

    function angleDiff(a, b) {
        var d = normAngle(a - b);
        if (d > 180) d -= 360;
        return d;
    }

    function worldToScreen(x, y) {
        return [cwidth / 2 + x, cheight / 2 - y];
    }

    function pixelAt(sx, sy, data) {
        if (sx < 0 || sx >= cwidth || sy < 0 || sy >= cheight) return -1;
        var idx = (Math.round(sy) * cwidth + Math.round(sx)) * 4 + 3;
        return data[idx];
    }

    function solidAt(sx, sy, data) {
        return pixelAt(sx, sy, data) > 127;
    }

    function collisionData(team) {
        return Game.getCollisionPixels(team).data;
    }

    function isTeammate(a, b) {
        return Game.teamMode && typeof a.team !== "undefined" && typeof b.team !== "undefined" && a.team === b.team;
    }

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

    // True when the player is actually inside a firing beam (used to trigger shield/ghost).
    function laserHitAt(player, x, y) {
        if (Settings.mode !== 'laser') return false;
        if (typeof Lasers === 'undefined' || Lasers.state !== 'firing') return false;
        if (player.ghost) return false;
        if (player.shield && player.powerup && player.powerup.inUse) return false;

        var radius = Lasers.thickness / 2 + playerThickness(player) / 2 + 2;
        var r2 = radius * radius;
        for (var i = 0; i < Lasers.beams.length; i++) {
            var b = Lasers.beams[i];
            if (distToSegmentSquared({ x: x, y: y }, b.start, b.end) <= r2) return true;
        }
        return false;
    }

    // In team mode, returns true if a teammate is within the given arc and range.
    function teammateInArc(player, angle, arcWidth, range) {
        if (!Game.teamMode || typeof player.team === "undefined") return false;
        var range2 = range * range;
        for (var i = 0; i < Game.players.length; i++) {
            var p = Game.players[i];
            if (!p.alive || p == player || p.number == player.number) continue;
            if (typeof p.team === "undefined" || p.team !== player.team) continue;
            var dx = p.x - player.x;
            var dy = p.y - player.y;
            if (dx * dx + dy * dy > range2) continue;
            var a = Math.atan2(dx, dy) / DEG;
            if (Math.abs(angleDiff(a, angle)) <= arcWidth / 2) return true;
        }
        return false;
    }

    // In team mode, returns true if any teammate is within a circle around the player.
    function teammateWithinRange(player, range) {
        if (!Game.teamMode || typeof player.team === "undefined") return false;
        var range2 = range * range;
        for (var i = 0; i < Game.players.length; i++) {
            var p = Game.players[i];
            if (!p.alive || p == player || p.number == player.number) continue;
            if (typeof p.team === "undefined" || p.team !== player.team) continue;
            var dx = p.x - player.x;
            var dy = p.y - player.y;
            if (dx * dx + dy * dy <= range2) return true;
        }
        return false;
    }

    function collidesAt(player, x, y, angle) {
        var t2 = playerThickness(player) / 2;
        var ss = worldToScreen(x, y);
        var rad = angle * DEG;
        var sx = ss[0] + Math.sin(rad) * (t2 + 1);
        var sy = ss[1] - Math.cos(rad) * (t2 + 1);

        if (player.wrap) {
            sx = ((sx % cwidth) + cwidth) % cwidth;
            sy = ((sy % cheight) + cheight) % cheight;
        }
        else if (sx < 0 || sx >= cwidth || sy < 0 || sy >= cheight) {
            return true;
        }
        var data = collisionData(player.team);
        if (solidAt(sx, sy, data)) return true;

        // Also check the side sensors used by the real collision code.
        if (!player.wrap) {
            var sideDist = t2 * 1.4;
            for (var side of [-50, 50]) {
                var sa = (angle + side) * DEG;
                var ssx = ss[0] + Math.sin(sa) * sideDist;
                var ssy = ss[1] - Math.cos(sa) * sideDist;
                if (ssx < 0 || ssx >= cwidth || ssy < 0 || ssy >= cheight || solidAt(ssx, ssy, data)) return true;
            }
        }

        // Spatial awareness: don't steer into another worm's current position.
        var myR = playerThickness(player) / 2;
        for (var i = 0; i < Game.players.length; i++) {
            var p = Game.players[i];
            if (!p.alive || p == player) continue;
            if (player.ignoreCloneCollisionCounter > 0 && p.number == player.number) continue;
            var dx = p.x - x;
            var dy = p.y - y;
            var r = myR + (p.thickness || Worm.thickness) / 2;
            if (dx * dx + dy * dy < r * r) return true;
        }

        return false;
    }

    this.rayDistanceAt = function(x, y, angle, wrap, maxDist, thickness, team) {
        maxDist = maxDist || self.maxRayDistance;
        var rayStartOffset = (thickness || Worm.thickness) + 2;
        var ss = worldToScreen(x, y);
        var rad = angle * DEG;
        var dx = Math.sin(rad);
        var dy = Math.cos(rad);
        var data = collisionData(team);

        for (var dist = rayStartOffset; dist < maxDist; dist += self.rayStep) {
            var sx = ss[0] + dx * dist;
            var sy = ss[1] - dy * dist;

            if (wrap) {
                sx = ((sx % cwidth) + cwidth) % cwidth;
                sy = ((sy % cheight) + cheight) % cheight;
            }
            else if (sx < 0 || sx >= cwidth || sy < 0 || sy >= cheight) {
                return dist;
            }

            if (solidAt(sx, sy, data)) return dist;
        }
        return maxDist;
    };

    this.rayDistance = function(player, angle) {
        return self.rayDistanceAt(player.x, player.y, angle, player.wrap, self.maxRayDistance, player.thickness, player.team);
    };



    // Sample the virtual pixel value straight ahead up to maxDist.
    // Returns 0 for open space, 999 for the canvas edge, or the wall alpha.
    this.pixelAtAngle = function(x, y, angle, maxDist, thickness, team) {
        var ss = worldToScreen(x, y);
        var rad = angle * DEG;
        var dx = Math.sin(rad);
        var dy = Math.cos(rad);
        var start = (thickness || Worm.thickness) / 2 + 2;
        var data = collisionData(team);
        for (var d = start; d < maxDist; d += 2) {
            var sx = ss[0] + dx * d;
            var sy = ss[1] - dy * d;
            if (sx < 0 || sx >= cwidth || sy < 0 || sy >= cheight) return 999;
            var px = data[(Math.round(sy) * cwidth + Math.round(sx)) * 4 + 3];
            if (px > 127) return px;
        }
        return 0;
    };

    this.nearestOpponent = function(player) {
        var best = null;
        for (var i = 0; i < Game.players.length; i++) {
            var p = Game.players[i];
            if (!p.alive) continue;
            if (p.number == player.number) continue;
            if (Game.teamMode && typeof player.team !== "undefined" && player.team === p.team) continue;
            var dx = p.x - player.x;
            var dy = p.y - player.y;
            var d2 = dx * dx + dy * dy;
            if (!best || d2 < best.d2) {
                best = { player: p, d2: d2, dx: dx, dy: dy, dist: Math.sqrt(d2), angle: Math.atan2(dx, dy) / DEG };
            }
        }
        return best;
    };

    // Predicted threat avoidance for bombs, bullets and armed mines.
    // Returns the most urgent dodge angle (degrees) and its danger score, or null.
    this.predictedThreat = function(player) {
        var best = null;
        var bestScore = 0;

        function consider(angle, danger, time) {
            if (danger <= 0) return;
            var score = danger / (time + 1);
            if (score > bestScore) {
                bestScore = score;
                best = { angle: angle, danger: danger };
            }
        }

        for (var i = 0; i < Game.objects.length; i++) {
            var obj = Game.objects[i];
            if (obj.type == "Bullet") {
                if (obj.owner == player.number) continue;
                var speed = obj.speed / fps; // px/frame
                var rad = obj.angle * DEG;
                var vx = Math.sin(rad) * speed;
                var vy = Math.cos(rad) * speed;
                var dx = player.x - obj.x;
                var dy = player.y - obj.y;
                var v2 = vx * vx + vy * vy;
                if (v2 < 0.001) continue;
                var t = (dx * vx + dy * vy) / v2;
                if (t < -2 || t > 75) continue; // already passed or too far in the future
                var cx = obj.x + vx * t;
                var cy = obj.y + vy * t;
                var dist = Math.sqrt((player.x - cx) * (player.x - cx) + (player.y - cy) * (player.y - cy));
                var dangerRadius = obj.diameter / 2 + playerThickness(player) / 2 + 18;
                if (dist < dangerRadius) {
                    var awayX = player.x - cx;
                    var awayY = player.y - cy;
                    if (Math.abs(awayX) < 0.1 && Math.abs(awayY) < 0.1) {
                        // Player is almost exactly on the line; dodge perpendicular to trajectory.
                        awayX = -vy; awayY = vx;
                    }
                    var angle = Math.atan2(awayX, awayY) / DEG;
                    consider(angle, dangerRadius - dist, Math.max(0, t));
                }
            }
            else if (obj.type == "Bomb") {
                if (obj.owner == player.number) continue;
                var elapsed = (+new Date()) - obj.created;
                if (elapsed > 950) continue; // about to explode, no time to dodge
                var rad = obj.angle * DEG;
                var tx = obj.origX + Math.sin(rad) * obj.targetDistance;
                var ty = obj.origY + Math.cos(rad) * obj.targetDistance;
                // Distance from player to the bomb's trajectory segment.
                var px = player.x - obj.origX;
                var py = player.y - obj.origY;
                var segX = tx - obj.origX;
                var segY = ty - obj.origY;
                var segLen2 = segX * segX + segY * segY;
                var u = segLen2 < 0.001 ? 0 : Math.max(0, Math.min(1, (px * segX + py * segY) / segLen2));
                var cx = obj.origX + segX * u;
                var cy = obj.origY + segY * u;
                var dist = Math.sqrt((player.x - cx) * (player.x - cx) + (player.y - cy) * (player.y - cy));
                var dangerRadius = Explosion.diameter * 0.5 + playerThickness(player) / 2 + 12;
                if (dist < dangerRadius) {
                    var awayX = player.x - cx;
                    var awayY = player.y - cy;
                    var angle = Math.atan2(awayX, awayY) / DEG;
                    consider(angle, dangerRadius - dist, Math.max(0, (950 - elapsed) / 16));
                }
            }
            else if (obj.type == "Mine") {
                if (obj.owner == player.number) continue;
                if (!obj.active || (+new Date()) < obj.armedAt) continue;
                var dx = obj.x - player.x;
                var dy = obj.y - player.y;
                var dist = Math.sqrt(dx * dx + dy * dy);
                // React well before the trigger radius; the blast is large.
                var dangerRadius = obj.diameter + playerThickness(player) / 2 + 20;
                if (dist < dangerRadius) {
                    var angle = Math.atan2(-dx, -dy) / DEG; // run away from mine
                    consider(angle, dangerRadius - dist, 0);
                }
            }
        }

        // Active laser beams are treated like an incoming threat so the AI dodges
        // perpendicular to the nearest beam when inside the danger zone.
        if (Settings.mode === 'laser' && typeof Lasers !== 'undefined' && Lasers.state !== 'idle') {
            var margin = Lasers.state === 'firing' ? 6 : 40;
            var radius = Lasers.thickness / 2 + playerThickness(player) / 2 + margin;
            var r2 = radius * radius;
            for (var i = 0; i < Lasers.beams.length; i++) {
                var b = Lasers.beams[i];
                var d2 = distToSegmentSquared(player, b.start, b.end);
                if (d2 >= r2) continue;
                var d = Math.sqrt(d2);
                var l2 = dist2(b.start, b.end);
                var t = l2 === 0 ? 0 : Math.max(0, Math.min(1,
                    ((player.x - b.start.x) * (b.end.x - b.start.x) +
                     (player.y - b.start.y) * (b.end.y - b.start.y)) / l2));
                var cx = b.start.x + t * (b.end.x - b.start.x);
                var cy = b.start.y + t * (b.end.y - b.start.y);
                var awayX = player.x - cx;
                var awayY = player.y - cy;
                if (Math.abs(awayX) < 0.1 && Math.abs(awayY) < 0.1) {
                    awayX = 1; awayY = 0;
                }
                var angle = Math.atan2(awayX, awayY) / DEG;
                // Scale laser danger so even being just inside the firing zone triggers a dodge.
                consider(angle, (radius - d) * 3, Lasers.state === 'firing' ? 0 : 2);
            }
        }

        return best;
    };



    this.pickupBonus = function(player, dir) {
        var bonus = 0;
        for (var i = 0; i < Game.objects.length; i++) {
            var obj = Game.objects[i];
            if (obj.type != "PowerupPickup") continue;
            var dx = obj.x - player.x;
            var dy = obj.y - player.y;
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d > 350) continue;

            var angleTo = Math.atan2(dx, dy) / DEG;
            var diff = Math.abs(angleDiff(angleTo, dir));
            if (diff > 50) continue;

            var clear = self.rayDistanceAt(player.x, player.y, angleTo, player.wrap, d + 20, player.thickness, player.team);
            if (clear < d) continue;

            bonus += (350 - d) * (1 - diff / 50) * 0.8;
        }
        return bonus;
    };

    this.threatPenalty = function(player, dir) {
        var penalty = 0;
        for (var i = 0; i < Game.objects.length; i++) {
            var obj = Game.objects[i];
            if (obj.type != "Bomb" && obj.type != "Explosion" && obj.type != "Bullet" && obj.type != "Puddle" && obj.type != "OilDrop" && obj.type != "Mine") continue;

            var dx = obj.x - player.x;
            var dy = obj.y - player.y;
            var d = Math.sqrt(dx * dx + dy * dy);
            var range = 180;
            if (obj.type == "Bullet") range = 240;
            if (obj.type == "Explosion") range = Explosion.diameter * 0.5 + 60;
            if (obj.type == "Mine") {
                if (!obj.active || (+new Date()) < obj.armedAt) continue;
                range = obj.diameter * 0.5 + 50;
            }
            if (d > range) continue;

            var angleTo = Math.atan2(dx, dy) / DEG;
            var diff = Math.abs(angleDiff(angleTo, dir));
            if (diff > 80) continue;

            penalty += (range - d) * (1 - diff / 80) * 1.6;
        }
        return penalty;
    };

    // Penalise directions that lead toward an active laser beam. The warning phase
    // uses a large margin so the AI clears the beam path before the fire starts.
    this.laserThreatPenalty = function(player, dir) {
        if (Settings.mode !== 'laser') return 0;
        if (typeof Lasers === 'undefined' || Lasers.state === 'idle') return 0;
        if (player.ghost) return 0;
        if (player.shield && player.powerup && player.powerup.inUse) return 0;

        var margin = Lasers.state === 'firing' ? 6 : 40;
        var radius = Lasers.thickness / 2 + playerThickness(player) / 2 + margin;
        var r2 = radius * radius;
        var penalty = 0;

        for (var i = 0; i < Lasers.beams.length; i++) {
            var b = Lasers.beams[i];
            var d2 = distToSegmentSquared(player, b.start, b.end);
            if (d2 >= r2) continue;
            var d = Math.sqrt(d2);
            var l2 = dist2(b.start, b.end);
            var t = l2 === 0 ? 0 : Math.max(0, Math.min(1,
                ((player.x - b.start.x) * (b.end.x - b.start.x) +
                 (player.y - b.start.y) * (b.end.y - b.start.y)) / l2));
            var cx = b.start.x + t * (b.end.x - b.start.x);
            var cy = b.start.y + t * (b.end.y - b.start.y);
            var angleTo = Math.atan2(cx - player.x, cy - player.y) / DEG;
            var diff = Math.abs(angleDiff(angleTo, dir));
            if (diff > 90) continue;
            penalty += (radius - d) * (1 - diff / 90) * 4;
        }
        return penalty;
    };

    // Aggression: bias toward open directions that lead to the nearest opponent.
    this.opponentAttraction = function(player, dir) {
        var nearest = self.nearestOpponent(player);
        if (!nearest || nearest.dist > 700) return 0;

        var diff = Math.abs(angleDiff(nearest.angle, dir));
        if (diff > 55) return 0;

        var clear = self.rayDistanceAt(player.x, player.y, nearest.angle, player.wrap, nearest.dist + 30, player.thickness, player.team);
        if (clear < nearest.dist) return 0;

        return (700 - nearest.dist) * (1 - diff / 55) * 1.1;
    };

    // Aim for the centre of the widest open gap, while also hunting opponents.
    this.bestDirection = function(player) {
        var samples = [];
        var step = 10;
        var nearest = self.nearestOpponent(player);
        for (var off = -90; off <= 90; off += step) {
            var dir = player.angle + off;
            var dist = self.rayDistance(player, dir);
            var left = self.rayDistance(player, dir - 65);
            var right = self.rayDistance(player, dir + 65);
            var minSide = Math.min(left, right);
            var score = dist
                      + Math.min(minSide, 220) * 0.35   // prefer open sides (avoid corners)
                      - Math.max(0, 140 - minSide) * 0.6 // penalise tight gaps
                      + self.pickupBonus(player, dir)
                      - self.threatPenalty(player, dir)
                      - self.laserThreatPenalty(player, dir)
                      + self.opponentAttraction(player, dir)
                      - Math.abs(off) * 0.12;
            samples.push({ offset: off, angle: dir, dist: dist, score: score });
        }

        var blockedDist = 70;
        var bestSpan = null;
        var start = 0;

        for (var i = 0; i <= samples.length; i++) {
            var blocked = (i == samples.length) || samples[i].dist < blockedDist;
            if (blocked && start < i) {
                var spanScore = 0;
                for (var j = start; j < i; j++) spanScore += samples[j].score;
                if (!bestSpan || spanScore > bestSpan.score) {
                    bestSpan = { start: start, end: i, score: spanScore, count: i - start };
                }
            }
            if (blocked) start = i + 1;
        }

        if (bestSpan) {
            var idx = Math.floor((bestSpan.start + bestSpan.end - 1) / 2);
            if (self.isSafe(player)) {
                // Add a little span jitter for unpredictable paths, but stay near the centre.
                var jitter = Math.floor((Math.random() - 0.5) * 3); // -1, 0, or +1 samples (10° each)
                idx = Math.max(bestSpan.start, Math.min(bestSpan.end - 1, idx + jitter));
            }
            return samples[idx].angle;
        }

        var best = samples[0];
        for (var i = 1; i < samples.length; i++) {
            if (samples[i].score > best.score) best = samples[i];
        }
        return best.angle;
    };

    // Simulate turning toward a target angle for a short horizon.
    this.simulateToward = function(player, targetAngle, frames) {
        var x = player.x;
        var y = player.y;
        var angle = player.angle;
        var speed = 100 * player.speedMultiplier / fps;
        var f = 0;

        for (; f < frames; f++) {
            var diff = angleDiff(targetAngle, angle);
            var maxTurn = 360 / fps;
            if (diff > maxTurn) diff = maxTurn;
            if (diff < -maxTurn) diff = -maxTurn;
            angle += diff;

            x += Math.sin(angle * DEG) * speed;
            y += Math.cos(angle * DEG) * speed;

            if (collidesAt(player, x, y, angle)) {
                return { survived: f, x: x, y: y, angle: angle };
            }
        }

        var finalDist = self.rayDistanceAt(x, y, angle, player.wrap, self.maxRayDistance, player.thickness, player.team);
        return { survived: f, x: x, y: y, angle: angle, finalDist: finalDist };
    };

    this.chooseTargetAngle = function(player) {
        var primary = self.bestDirection(player);
        var simPrimary = self.simulateToward(player, primary, self.lookaheadFrames);
        var best = { angle: primary, score: simPrimary.survived * 12 + simPrimary.finalDist };

        // If a bomb/bullet/mine is about to hit, strongly consider dodging perpendicular to it.
        var threat = self.predictedThreat(player);
        if (threat && threat.danger > 10) {
            var simEvasive = self.simulateToward(player, threat.angle, self.lookaheadFrames);
            var scoreEvasive = simEvasive.survived * 16 + simEvasive.finalDist;
            if (scoreEvasive > best.score * 0.85) {
                best = { angle: threat.angle, score: scoreEvasive };
            }
        }

        if (best.score >= self.lookaheadFrames * 12 * 0.6 && !(threat && threat.danger > 10)) return best.angle;

        // The primary gap leads to trouble soon; try a handful of alternatives,
        // including a direct line to the nearest opponent if one is visible.
        var alternatives = [primary - 45, primary + 45, primary - 90, primary + 90, player.angle];
        if (threat && threat.danger > 12) alternatives.push(threat.angle);
        var nearest = self.nearestOpponent(player);
        if (nearest && nearest.dist <= 700) {
            var clear = self.rayDistanceAt(player.x, player.y, nearest.angle, player.wrap, nearest.dist + 30, player.thickness, player.team);
            if (clear >= nearest.dist) alternatives.push(nearest.angle);
        }

        for (var i = 0; i < alternatives.length; i++) {
            var a = alternatives[i];
            var s = self.simulateToward(player, a, self.lookaheadFrames);
            var score = s.survived * 12 + s.finalDist;
            if (score > best.score) {
                best = { angle: a, score: score };
            }
        }
        return best.angle;
    };

    this.isSafe = function(player) {
        var forwardDist = self.rayDistance(player, player.angle);
        if (forwardDist < 220) return false;
        if (self.threatPenalty(player, player.angle) > 15) return false;
        var nearest = self.nearestOpponent(player);
        if (nearest && nearest.dist < 350) return false;
        return true;
    };

    this.turnToward = function(player, targetAngle) {
        // When safe, add a little jitter so paths aren't perfectly predictable.
        if (self.isSafe(player)) {
            targetAngle += (Math.random() - 0.5) * 14;
        }
        var maxTurn = 360 / fps;
        var diff = angleDiff(targetAngle, player.angle);
        if (diff > maxTurn) diff = maxTurn;
        if (diff < -maxTurn) diff = -maxTurn;
        player.angle += diff;
    };

    this.handlePowerup = function(player) {
        if (!player.powerup) return;

        if (!player.aiState) player.aiState = {};
        var state = player.aiState;
        var now = +new Date();
        var powerup = player.powerup;
        var type = powerup.type;
        var nearest = self.nearestOpponent(player);
        var forwardDist = self.rayDistance(player, player.angle);

        function canUse() {
            return powerup.energy > 0 && (!state.lastPowerupUse || now - state.lastPowerupUse > 350);
        }

        function use() {
            powerup.use();
            state.lastPowerupUse = now;
        }

        var wantOn = false;

        if (type == "speedup") {
            wantOn = forwardDist > 160;
        }
        else if (type == "ghost") {
            wantOn = forwardDist < 80;
        }
        else if (type == "bullettime") {
            wantOn = forwardDist < 100 || self.threatPenalty(player, player.angle) > 55;
        }
        else if (type == "psychic") {
            wantOn = nearest && nearest.dist < 280 && !teammateWithinRange(player, 280);
        }
        else if (type == "dig") {
            wantOn = forwardDist < 120 && !teammateInArc(player, player.angle, 180, (player.thickness || Worm.thickness) * 3);
        }
        else if (type == "shield") {
            wantOn = forwardDist < 90 || self.threatPenalty(player, player.angle) > 40;
        }
        else if (type == "mini") {
            wantOn = forwardDist < 80 || self.threatPenalty(player, player.angle) > 50;
        }
        else if (type == "wrap") {
            return;
        }

        if (wantOn && !powerup.inUse && powerup.energy > 0) {
            powerup.use();
        }
        else if (!wantOn && powerup.inUse) {
            powerup.stopUsing();
        }

        if (!canUse()) return;

        if (type == "bomb") {
            // Offensive throw when an opponent is ahead with a clear(ish) line.
            if (nearest && nearest.dist < 420 && Math.abs(angleDiff(nearest.angle, player.angle)) < 40) {
                var clear = self.rayDistanceAt(player.x, player.y, nearest.angle, player.wrap, nearest.dist + 20, player.thickness, player.team);
                // The line-of-sight check already blocks teammates; only throw if clear.
                if (clear >= nearest.dist - 30) use();
            }
            // Defensive throw at a pursuer breathing down the neck.
            else if (nearest && nearest.dist < 220 && Math.abs(angleDiff(nearest.angle, player.angle)) > 140) {
                // In team mode don't throw a bomb forward if a teammate is in the blast area.
                if (!teammateInArc(player, player.angle, 120, 180)) use();
            }
        }
        else if (type == "shot") {
            var shouldShoot = false;
            if (nearest && nearest.dist < 800 && Math.abs(angleDiff(nearest.angle, player.angle)) < 18) {
                var clear = self.rayDistanceAt(player.x, player.y, nearest.angle, player.wrap, nearest.dist + 20, player.thickness, player.team);
                // Teammates in the line of sight block the ray, so a clear shot is safe.
                if (clear >= nearest.dist) shouldShoot = true;
            }
            // When cornered, blast a hole through the wall ahead to escape.
            // Don't waste shots on the indestructible canvas edge.
            if (!shouldShoot && forwardDist < 110) {
                var wallPx = self.pixelAtAngle(player.x, player.y, player.angle, 110, player.thickness, player.team);
                if (wallPx > 127 && wallPx < 999 && !teammateInArc(player, player.angle, 120, 120)) shouldShoot = true;
            }
            if (shouldShoot) use();
        }
        else if (type == "mine") {
            // Drop a mine to trap a pursuer or to create a hazard near a nearby opponent.
            if (nearest && nearest.dist < 380) {
                var diff = Math.abs(angleDiff(nearest.angle, player.angle));
                if ((diff > 130 || (diff < 45 && nearest.dist < 260)) && !teammateWithinRange(player, 180)) {
                    use();
                }
            }
            else if (forwardDist < 90 && self.threatPenalty(player, player.angle) > 25 && !teammateWithinRange(player, 180)) {
                use();
            }
        }
        else if (type == "oil") {
            if (nearest && nearest.dist < 300 && Math.abs(angleDiff(nearest.angle, player.angle)) > 130 && !teammateInArc(player, player.angle, 120, 220)) {
                use();
            }
        }
        else if (type == "spikes") {
            if (nearest && nearest.dist < 140 && !teammateWithinRange(player, 80)) use();
        }
        else if (type == "split") {
            if (forwardDist > 120 && nearest && nearest.dist < 500 && !teammateWithinRange(player, 60)) use();
        }
    };

    this.update = function(player) {
        if (!player.alive) return;
        if (!Game.virtualPixels) return;
        if (player.frozen) {
            if (player.powerup) player.powerup.step();
            return;
        }

        if (!player.aiState) player.aiState = {};

        // If this worm is a clone of another AI player, mirror its steering so
        // both worms follow the same "controls". Power-up state is NOT copied:
        // clones pick up and use their own power-ups independently.
        if (player.aiCloneOf && player.aiCloneOf.alive) {
            player.angle = player.aiCloneOf.angle + 60;
            if (player.powerup) {
                self.handlePowerup(player);
                player.powerup.step();
            }
            return;
        }
        if (player.aiCloneOf && !player.aiCloneOf.alive) {
            // The master died; the clone now steers for itself.
            delete player.aiCloneOf;
        }

        // Players caught in an oil spill cannot turn; the AI must respect that too.
        if (player.oilyDistance <= 0) {
            var targetAngle = self.chooseTargetAngle(player);
            self.turnToward(player, targetAngle);
        }

        self.handlePowerup(player);

        if (player.powerup) player.powerup.step();
    };

    return this;
})();
