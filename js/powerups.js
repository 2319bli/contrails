Powerups = {}
Powerups.types = [ "speedup", "ghost", "oil", "bomb", "wrap", "psychic", "spikes", "shot", "split", "bullettime", "dig", "shield", "mini", "mine", "random" ];
Powerups.factory = function (type, player)
{
    return new window["Powerup" + type.charAt(0).toUpperCase() + type.slice(1)](player);
}



Powerup = function (player) {
    this.type = "abstract";
    this.player = player;
    this.energy = 100;
    this.depletionRate = 100; // 100 units / second
    this.inUse = false;
    this.needsHUDUpdate = true;
    return this;
};

Powerup.prototype.use = function () {
    if (this.energy <= 0) return;
    this.inUse = true;
    this.needsHUDUpdate = true;
}

Powerup.prototype.stopUsing = function () {
    this.inUse = false;
    this.needsHUDUpdate = true;
}

Powerup.prototype.detach = function () {
    this.stopUsing();
}

Powerup.prototype.step = function () {
    this.needsHUDUpdate = false;
    if (this.inUse)
    {
        this.energy -= this.depletionRate / fps;
        //this.needsHUDUpdate = true;
    }
    if (this.energy <= 0 && this.inUse) this.stopUsing();
}



PowerupSpeedup = function (player) {
    Powerup.call(this, player);
    this.type = "speedup";

    return this;
}

extend (PowerupSpeedup, Powerup);

PowerupSpeedup.prototype.use = function () {
    PowerupSpeedup._superClass.use.call(this);
    if (this.energy <= 0) return;

    this.player.speedMultiplier = 4;
}

PowerupSpeedup.prototype.stopUsing = function () {
    if (!this.inUse) return;
    PowerupSpeedup._superClass.stopUsing.call(this);

    this.player.speedMultiplier = 1;
}



PowerupGhost = function (player) {
    Powerup.call(this, player);
    this.type = "ghost";
    this.depletionRate = 50;

    return this;
}

extend (PowerupGhost, Powerup);

PowerupGhost.prototype.use = function () {
    PowerupGhost._superClass.use.call(this);
    if (this.energy <= 0) return;

    this.player.ghost = true;
}

PowerupGhost.prototype.stopUsing = function () {
    if (!this.inUse) return;
    PowerupGhost._superClass.stopUsing.call(this);

    this.player.ghost = false;
}





PowerupOil = function (player) {
    Powerup.call(this, player);
    this.type = "oil";

    return this;
}

extend (PowerupOil, Powerup);

PowerupOil.prototype.use = function () {
    if (this.energy <= 0) return;

    this.energy -= 17; // 6 uses per pickup
    this.needsHUDUpdate = true;

    Game.addObject(new OilDrop(this.player.x, this.player.y, this.player.number, this.player.angle));
}

PowerupOil.prototype.stopUsing = function () {}

PowerupOil.prototype.step = function() {}




PowerupBomb = function (player) {
    Powerup.call(this, player);
    this.type = "bomb";

    return this;
}

extend (PowerupBomb, Powerup);

PowerupBomb.prototype.use = function () {
    if (this.energy <= 0) return;

    this.energy -= 34;
    this.needsHUDUpdate = true;

    Game.addObject(new Bomb(this.player.x, this.player.y, this.player.number, this.player.angle));
}

PowerupBomb.prototype.stopUsing = function () {}

PowerupBomb.prototype.step = function() {}




PowerupMine = function (player) {
    Powerup.call(this, player);
    this.type = "mine";

    return this;
}

extend (PowerupMine, Powerup);

PowerupMine.prototype.use = function () {
    if (this.energy <= 0) return;

    this.energy -= 34;
    this.needsHUDUpdate = true;

    Game.addObject(new Mine(this.player.x, this.player.y, this.player.number));
}

PowerupMine.prototype.stopUsing = function () {}

PowerupMine.prototype.step = function() {}




PowerupRandom = function (player) {
    // Grant a random real power-up (not another random).
    var types = Powerups.types.filter(function (t) { return t != "random"; });
    var chosen = types[Math.floor(Math.random() * types.length)];
    return Powerups.factory(chosen, player);
}




PowerupWrap = function (player) {
    Powerup.call(this, player);
    this.type = "wrap";
    this.player.wrap = true;
    this.needsHUDUpdate = true;

    return this;
}

extend (PowerupWrap, Powerup);

PowerupWrap.prototype.use = function () {}

PowerupWrap.prototype.stopUsing = function () {}

PowerupWrap.prototype.step = function() { this.needsHUDUpdate = false; }

PowerupWrap.prototype.detach = function() { this.player.wrap = false; }



PowerupPsychic = function (player) {
    Powerup.call(this, player);
    this.type = "psychic";
    this.depletionRate = 136; // ~10% longer duration

    return this;
}

extend (PowerupPsychic, Powerup);

PowerupPsychic.prototype.use = function () {
    PowerupPsychic._superClass.use.call(this);
    if (this.energy <= 0) return;

    for (var i = 0; i < Game.players.length; i++)
    {
        var p = Game.players[i];
        if (p.number == this.player.number) continue;
        p.frozen = true;
    }
}

PowerupPsychic.prototype.stopUsing = function () {
    if (!this.inUse) return;
    PowerupPsychic._superClass.stopUsing.call(this);

    for (var i = 0; i < Game.players.length; i++)
    {
        var p = Game.players[i];
        if (p.number == this.player.number) continue;
        p.frozen = false;
    }
}



PowerupSpikes = function (player) {
    Powerup.call(this, player);
    this.type = "spikes";

    return this;
}

extend (PowerupSpikes, Powerup);

PowerupSpikes.prototype.use = function () {
    if (this.energy <= 0) return;

    this.energy -= 20; // 5 uses per pickup
    this.needsHUDUpdate = true;

    var x = cwidth/2 + this.player.x, y = cheight/2 - this.player.y;
    var angle = this.player.angle - 135;
    var len = 44; // +10% reach

    var t = this.player.thickness || Worm.thickness;
    Game.ctx.strokeStyle = this.player.color;
    Game.ctx.lineWidth = t;
    Game.ctx.lineCap = 'round'; // rounded spike tips

    for (var i = 0; i < 3; i++)
    {
        var vx = Math.sin (angle * 0.017453) * len, vy = Math.cos (angle * 0.017453) * len;
        Game.ctx.beginPath();
        Game.ctx.moveTo (x - vx, y + vy);
        Game.ctx.lineTo (x + vx, y - vy);
        Game.ctx.stroke ();

        function writeSpikeCollision(x1, y1, x2, y2, thick) {
            if (Game.teamMode && Game.teamPixels) {
                for (var tt = 0; tt < Game.teamPixels.length; tt++) {
                    drawLineThickness(Game.teamPixels[tt].data, Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2), thick, 255);
                    drawCircle(Game.teamPixels[tt].data, Math.round(x1), Math.round(y1), 4.5, 255);
                    drawCircle(Game.teamPixels[tt].data, Math.round(x2), Math.round(y2), 4.5, 255);
                }
            } else if (Game.virtualPixels) {
                drawLineThickness(Game.virtualPixels.data, Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2), thick, 255);
                drawCircle(Game.virtualPixels.data, Math.round(x1), Math.round(y1), 4.5, 255);
                drawCircle(Game.virtualPixels.data, Math.round(x2), Math.round(y2), 4.5, 255);
            }
        }
        writeSpikeCollision(x - vx, y + vy, x + vx, y - vy, t - 1);

        angle += 45;
    }

    Game.ctx.lineCap = 'butt'; // restore the default used by worm trails

    this.player.ignoreSideSensorsCounter = 4; // ignore side sensors for 4 60fps frames (or 2 30fps frames, etc)
    this.player.ignoreFrontSensorCounter = 4; // also ignore the front sensor so the user isn't killed by their own spikes
    //Game.addObject(new Bomb(this.player.x, this.player.y, this.player.number, this.player.angle));
}

PowerupSpikes.prototype.stopUsing = function () {}

PowerupSpikes.prototype.step = function() {}



PowerupShot = function (player) {
    Powerup.call(this, player);
    this.type = "shot";

    return this;
}

extend (PowerupShot, Powerup);

PowerupShot.prototype.use = function () {
    if (this.energy <= 0) return;

    for (var i = 0; i < Game.objects.length; i++) // allow only 1 bullet for each player at a time
    {
        if (Game.objects[i].type == "Bullet" && Game.objects[i].owner == this.player.number) return;
    }

    this.energy -= 34;
    this.needsHUDUpdate = true;

    var x = this.player.x + Math.sin (this.player.angle * 0.017453) * 7;
    var y = this.player.y + Math.cos (this.player.angle * 0.017453) * 7;
    Game.addObject(new Bullet(x, y, this.player.number, this.player.angle));
    if (typeof Sounds != "undefined") Sounds.play('bullet');
}

PowerupShot.prototype.stopUsing = function () {}

PowerupShot.prototype.step = function() {}



PowerupSplit = function (player) {
    Powerup.call(this, player);
    this.type = "split";

    return this;
}

extend (PowerupSplit, Powerup);

PowerupSplit.prototype.use = function () {
    if (this.energy <= 0) return;

    this.energy -= 100;
    this.needsHUDUpdate = true;

    // Consume the split power-up so the original no longer holds a reference.
    this.player.powerup = false;

    var clone = $.extend({}, this.player);
    this.player.angle -= 30;
    clone.angle += 30;
    this.player.ignoreCloneCollisionCounter = 10;
    clone.ignoreCloneCollisionCounter = 10;

    // Keep AI clones moving in lock-step with their original.
    clone.aiCloneOf = this.player;

    Game.players.push ( clone );

    this.player.updateHUD();
    clone.updateHUD();
}

PowerupSplit.prototype.stopUsing = function () {}

PowerupSplit.prototype.step = function() {}



PowerupBullettime = function (player) {
    Powerup.call(this, player);
    this.type = "bullettime";
    this.depletionRate = 33; // 50% longer duration

    return this;
}

extend (PowerupBullettime, Powerup);

PowerupBullettime.prototype.use = function () {
    PowerupBullettime._superClass.use.call(this);
    if (this.energy <= 0) return;

    this.player.speedMultiplier = 1/3;
}

PowerupBullettime.prototype.stopUsing = function () {
    if (!this.inUse) return;
    PowerupBullettime._superClass.stopUsing.call(this);

    this.player.speedMultiplier = 1;
}


PowerupDig = function (player) {
    Powerup.call(this, player);
    this.type = "dig";
    this.depletionRate = 33; // ~10% shorter duration

    return this;
}

extend(PowerupDig, Powerup);

PowerupDig.prototype.use = function () {
    PowerupDig._superClass.use.call(this);
    if (this.energy <= 0) return;

    this.player.digging = true;
    if (typeof Sounds != "undefined") Sounds.play('dig');
}

PowerupDig.prototype.stopUsing = function () {
    if (!this.inUse) return;
    PowerupDig._superClass.stopUsing.call(this);

    this.player.digging = false;
}

PowerupDig.prototype.detach = function () {
    this.stopUsing();
}

PowerupDig.prototype.step = function () {
    PowerupDig._superClass.step.call(this);

    if (this.inUse) {
        this._dig();
    }
}

PowerupDig.prototype._dig = function () {
    var p = this.player;
    var cx = cwidth / 2 + p.x;
    var cy = cheight / 2 - p.y;

    var radius = (this.player.thickness || Worm.thickness) * 2.2;
    // The dig hitbox is a semicircle ahead of the worm.
    var startAngle = (p.angle - 90) * 0.017453;
    var sa = startAngle - Math.PI / 2;
    var ea = startAngle + Math.PI / 2;

    var carve = function (ctx) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(cx, cy, radius, sa, ea, false);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    };

    // Carve a hole in the visible background map and trails.
    carve(Game.ctx_bg);
    carve(Game.ctx);

    // Also clear the collision buffer(s) so the worm can pass through.
    function clearDigPixels(data) {
        var x0 = Math.max(0, Math.floor(cx - radius));
        var x1 = Math.min(cwidth, Math.ceil(cx + radius));
        var y0 = Math.max(0, Math.floor(cy - radius));
        var y1 = Math.min(cheight, Math.ceil(cy + radius));
        var dirCX = Math.sin(p.angle * 0.017453);
        var dirCY = -Math.cos(p.angle * 0.017453);
        var r2 = radius * radius;
        for (var px = x0; px < x1; px++) {
            for (var py = y0; py < y1; py++) {
                var dx = px - cx;
                var dy = py - cy;
                if (dx * dx + dy * dy <= r2 && dx * dirCX + dy * dirCY > 0) {
                    data[(py * cwidth + px) * 4 + 3] = 0;
                }
            }
        }
    }
    if (Game.teamMode && Game.teamPixels) {
        for (var tt = 0; tt < Game.teamPixels.length; tt++) clearDigPixels(Game.teamPixels[tt].data);
    } else if (Game.virtualPixels) {
        clearDigPixels(Game.virtualPixels.data);
    }

    // Digging also kills other worms caught in the forward semicircle.
    var worldDirX = Math.sin(p.angle * 0.017453);
    var worldDirY = Math.cos(p.angle * 0.017453);
    var killRadius = radius + (this.player.thickness || Worm.thickness);
    var killRadius2 = killRadius * killRadius;
    for (var i = 0; i < Game.players.length; i++) {
        var other = Game.players[i];
        if (other == p || !other.alive) continue;
        var dx = other.x - p.x;
        var dy = other.y - p.y;
        if (dx * dx + dy * dy <= killRadius2 && dx * worldDirX + dy * worldDirY > 0) {
            // A shielded worm cannot be dug through.
            if (other.shield && other.powerup && other.powerup.inUse) continue;
            other.lastDraw = true;
            other.die();
        }
    }

    // Digging also detonates any mines caught in the forward semicircle.
    var now = +new Date();
    for (var i = Game.objects.length - 1; i >= 0; i--) {
        var obj = Game.objects[i];
        if (obj.type == 'Mine' && obj.active && now >= obj.armedAt) {
            var dx = obj.x - p.x;
            var dy = obj.y - p.y;
            var dist2 = dx * dx + dy * dy;
            var triggerRadius = killRadius + obj.diameter * 0.5;
            if (dist2 <= triggerRadius * triggerRadius && dx * worldDirX + dy * worldDirY > 0) {
                obj.explode();
            }
        }
    }
}



PowerupShield = function(player) {
    Powerup.call(this, player);
    this.type = "shield";
    this.depletionRate = 50; // same duration as ghost
    return this;
};
extend(PowerupShield, Powerup);

PowerupShield.prototype.use = function() {
    PowerupShield._superClass.use.call(this);
    if (this.energy <= 0) return;
    this.player.shield = true;
    this.player.shieldRadius = (this.player.thickness || Worm.thickness) * 2.2;
};

PowerupShield.prototype.stopUsing = function() {
    if (!this.inUse) return;
    PowerupShield._superClass.stopUsing.call(this);
    this.player.shield = false;
};

PowerupShield.prototype.detach = function() {
    this.stopUsing();
};



PowerupMini = function(player) {
    Powerup.call(this, player);
    this.type = "mini";
    this.depletionRate = 30;
    return this;
};
extend(PowerupMini, Powerup);

PowerupMini.prototype.use = function() {
    PowerupMini._superClass.use.call(this);
    if (this.energy <= 0) return;
    this.player.mini = true;
    this.player.thickness = Worm.thickness * 0.5;

    // The worm's own fat head/trail collision pixels surround the current
    // position and the shrunken sensors would immediately touch them (killing
    // the worm, especially right after spawning). Carve a small hole in the
    // collision mask around the current and previous head positions so the
    // shrunken worm can move clear, without turning off collision sensors.
    var r = Math.ceil(Worm.thickness / 2 + 2);
    Game.clearCollisionCircle(cwidth / 2 + this.player.x, cheight / 2 - this.player.y, r);
    Game.clearCollisionCircle(cwidth / 2 + this.player.prevx, cheight / 2 - this.player.prevy, r);
};

PowerupMini.prototype.stopUsing = function() {
    if (!this.inUse) return;
    PowerupMini._superClass.stopUsing.call(this);
    this.player.mini = false;
    this.player.thickness = Worm.thickness;
};

PowerupMini.prototype.detach = function() {
    this.stopUsing();
};
