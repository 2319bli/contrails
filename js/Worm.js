Worm = function(number) {
    this.alive = false;
    this.number = number;
    this.powerup = false;
    this.color = Worm.colors[number];
    this.colorRGB = Worm.colorsRGB[number];
    this.angle = 0;
    this.x = 0;
    this.y = 0;
    this.score = 0;

    return this;
};

Worm.colors = [ "#666699", "#FFCC00", "#ADC96B", "#81C6DD", "#25a6a8", "#6A6A5A", "#9E3B33", "#E48743" ];
Worm.colorsRGB = [];
Worm.colors.forEach(function(hex) {
    var bigint = parseInt(hex.substr(1), 16);
    Worm.colorsRGB.push([ (bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255 ]);
})
Worm.thickness = 9;



Worm.prototype.spawn = function(x, y, angle, powerup) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.alive = true;
    this.lastDraw = false; // vykresli este 1 frame po zomreti

    this.powerupHUDangle = angle - 180;

    this.powerup = powerup || false;

    this.speedMultiplier = 1; // used by pu_speedup
    this.ghost = false; // used by pu_ghost
    this.oilyDistance = 0; // used by pu_oil / oil puddles - the distance it takes to get un-oiled
    this.wrap = false; // used by pu_wrap
    this.frozen = false; // used by pu_psychic
    this.ignoreSideSensorsCounter = 0; // used by pu_spikes
    this.ignoreFrontSensorCounter = 0; // used by pu_spikes
    this.ignoreCloneCollisionCounter = 0; // used by pu_split
    this.ignoreSensorDistance = 0; // used by pu_mini - pixels to travel with collision sensors off
    this.thickness = Worm.thickness; // reset each spawn; mini can change it

    this.spawnx = x;
    this.spawny = y;
    this.prevx = x;
    this.prevy = y;
    this.drawHead(true);
}


Worm.prototype.getStrokeColor = function() {
    if (this.oilyDistance > 0) { // oily
        var strength = 0.9 - (this.oilyDistance / Puddle.recoveryDistance) * 0.6;
        return "rgb("+Math.round(this.colorRGB[0] * strength)+","
            +Math.round(this.colorRGB[1] * strength)+","+Math.round(this.colorRGB[2] * strength)+")";
    }

    return this.color;
}



Worm.prototype.drawHead = function(writeCollision) {
    if (typeof Game == "undefined" || !Game.ctx) return;

    var x = cwidth/2 + this.x, y = cheight/2 - this.y;

    if (this.ghost) {
        Game.ctx.save();
        Game.ctx.globalAlpha = 0.1;
    }

    Game.ctx.beginPath();
    Game.ctx.arc(x, y, (this.thickness + 4) / 2, 0, Math.PI*2, false);
    Game.ctx.fillStyle = "rgba(0,0,0,0.35)";
    Game.ctx.fill();

    Game.ctx.beginPath();
    Game.ctx.arc(x, y, this.thickness / 2, 0, Math.PI*2, false);
    Game.ctx.fillStyle = this.getStrokeColor();
    Game.ctx.fill();

    if (this.ghost) Game.ctx.restore();

    if (writeCollision) {
        Game.writeHead(this, x, y, true);
    }
}



Worm.prototype.input = function(lkey, rkey, specialkey) {
    
    if (this.frozen) return;

    if ((Input.keyHeld (lkey) || Input.keyHeld ( 1000 + this.number)) && this.oilyDistance <= 0) {
        this.angle -= 360 / fps;
    }

    if ((Input.keyHeld (rkey) || Input.keyHeld ( 1100 + this.number)) && this.oilyDistance <= 0) {
        this.angle += 360 / fps;
    }

    if (this.powerup) this.powerup.step();

    if (Input.keyPressed(specialkey) || Input.keyPressed(1200 + this.number)) {
        if (this.powerup && this.powerup.energy && this.alive) this.powerup.use();
    }

    if (Input.keyReleased(specialkey) || Input.keyReleased(1200 + this.number)) {
        if (this.powerup) this.powerup.stopUsing();
    }
}



Worm.prototype.sanitizeState = function() {
    // Defensive: clear temporary power-up flags if the matching power-up is gone or depleted.
    if (this.ghost && (!this.powerup || this.powerup.type != "ghost" || this.powerup.energy <= 0)) {
        this.ghost = false;
    }
    if (this.digging && (!this.powerup || this.powerup.type != "dig" || this.powerup.energy <= 0)) {
        this.digging = false;
    }
    if (this.speedMultiplier != 1 && (!this.powerup || (this.powerup.type != "speedup" && this.powerup.type != "bullettime") || !this.powerup.inUse)) {
        this.speedMultiplier = 1;
    }
    if (this.wrap && (!this.powerup || this.powerup.type != "wrap")) {
        this.wrap = false;
    }
    if (this.shield && (!this.powerup || this.powerup.type != "shield" || this.powerup.energy <= 0)) {
        this.shield = false;
    }
    if (this.mini && (!this.powerup || this.powerup.type != "mini" || this.powerup.energy <= 0)) {
        this.mini = false;
        this.thickness = Worm.thickness;
    }
};

Worm.prototype.simulate = function() {
    if (!this.alive) return;

    this.sanitizeState();

    this.prevx = this.x;
    this.prevy = this.y;
    var mul = this.speedMultiplier;
    if (this.frozen) mul = 0;

    this.x += Math.sin (this.angle * 0.017453) * mul * 100 / fps;
    this.y += Math.cos (this.angle * 0.017453) * mul * 100 / fps;

    if (this.oilyDistance > 0) this.oilyDistance -= mul * 100 / fps;

    this._interactWithObjects ();

    if ( this._detectCollision() ) this.die();
}



Worm.prototype.draw = function() {
    if (!this.alive) {
        if (!this.lastDraw) this.lastDraw = true;
        else return;
    }

    var x = cwidth/2 + this.x, y = cheight/2 - this.y;
    var px = cwidth/2 + this.prevx, py = cheight/2 - this.prevy;

    if (x != px || y != py) {
        var strokeColor = this.getStrokeColor();

        if (this.ghost) {
            Game.ctx.save();
            Game.ctx.globalAlpha = 0.1;
            //Game.ctx.globalCompositeOperation = "destination-over";
        }

        Game.ctx.beginPath();
        Game.ctx.moveTo (px, py);
        Game.ctx.lineTo (x, y);
        Game.ctx.strokeStyle = strokeColor;
        Game.ctx.lineWidth = this.thickness;
        Game.ctx.lineCap = 'butt';
        Game.ctx.stroke ();

        // Round cap at the current head.
        Game.ctx.beginPath();
        Game.ctx.arc(x, y, this.thickness / 2, 0, Math.PI * 2, false);
        Game.ctx.fillStyle = strokeColor;
        Game.ctx.fill();

        // Round cap at the tail (spawn point).
        if (typeof this.spawnx !== "undefined") {
            var sx = cwidth / 2 + this.spawnx;
            var sy = cheight / 2 - this.spawny;
            Game.ctx.beginPath();
            Game.ctx.arc(sx, sy, this.thickness / 2, 0, Math.PI * 2, false);
            Game.ctx.fillStyle = strokeColor;
            Game.ctx.fill();
        }

        if (!this.ghost) {
            Game.writeTrail(this, px, py, x, y, this.thickness);
        }

        if (this.ghost) Game.ctx.restore();
    }

    // In team mode draw a coloured ring around the head on the foreground canvas
    // so you can tell teammates apart at a glance (does not leave a trail).
    if (Game.teamMode && typeof this.team !== "undefined" && TeamColors[this.team]) {
        Game.ctx_fg.save();
        Game.ctx_fg.beginPath();
        Game.ctx_fg.arc(x, y, this.thickness / 2 + 5, 0, Math.PI * 2, false);
        Game.ctx_fg.strokeStyle = TeamColors[this.team].hex;
        Game.ctx_fg.lineWidth = 3;
        Game.ctx_fg.stroke();
        Game.ctx_fg.restore();
    }

    // Draw an active shield bubble on the foreground canvas.
    if (this.shield && this.powerup && this.powerup.inUse) {
        var sr = this.shieldRadius || this.thickness * 2.2;
        var sx = cwidth / 2 + this.x;
        var sy = cheight / 2 - this.y;
        var rgb = this.colorRGB;
        Game.ctx_fg.save();
        Game.ctx_fg.shadowBlur = 14;
        Game.ctx_fg.shadowColor = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + ",0.9)";
        Game.ctx_fg.strokeStyle = "rgba(255,255,255,0.95)";
        Game.ctx_fg.lineWidth = 4;
        Game.ctx_fg.fillStyle = "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + ",0.35)";
        Game.ctx_fg.beginPath();
        Game.ctx_fg.arc(sx, sy, sr, 0, Math.PI * 2, false);
        Game.ctx_fg.fill();
        Game.ctx_fg.stroke();
        Game.ctx_fg.restore();
    }

    this.powerupHUDangle += ((this.angle - 180) - this.powerupHUDangle) / (fps / 8);
    // powerup
    if (this.powerup && this.powerup.energy > 0) {
        var img = Resources.images["img/pu_"+this.powerup.type+".png"];
        Game.ctx_fg.save();
        Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
        //Game.ctx_fg.translate( this.x + Math.sin (this.powerupHUDangle * 0.017453) * 20, -this.y - Math.cos (this.powerupHUDangle * 0.017453) * 20);
        Game.ctx_fg.translate( this.x, -this.y - 30);
        var scale = 0.3;
        Game.ctx_fg.scale( scale, scale );

        Game.ctx_fg.fillStyle = this.color;
        Game.ctx_fg.beginPath();
        Game.ctx_fg.arc(0, 0, img.width * 0.6, 0, Math.PI*2, false );
        Game.ctx_fg.fill();
        
        Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);

        Game.ctx_fg.fillStyle = "rgba(0,0,0,0.6)";
        Game.ctx_fg.beginPath();
        Game.ctx_fg.arc(0, 0, img.width * 0.5, 0, Math.PI*2 * (1 - this.powerup.energy / 100), false );
        Game.ctx_fg.lineTo(0, 0);
        Game.ctx_fg.fill();

        Game.ctx_fg.restore();
    }

    if (this.powerup && this.powerup.needsHUDUpdate) this.updateHUD();
}



Worm.prototype._isInShield = function(x, y) {
    var dx = x - this.x;
    var dy = y - this.y;
    return dx * dx + dy * dy <= this.shieldRadius * this.shieldRadius;
};



Worm.prototype._interactWithObjects = function() {

    if (this.ghost) return false;

    for (var i = 0; i < Game.objects.length; i++) {
        if (Game.objects[i].type == 'PowerupPickup' && Game.objects[i].inside (this.x, this.y, this.thickness) ) {
            // Clones pick up power-ups independently of their original.
            if (this.powerup) this.powerup.detach();
            this.powerup = Powerups.factory(Game.objects[i].powerupType, this);
            Game.removeObject (Game.objects[i]);
        }
        else if (Game.objects[i].type == 'Puddle' && Game.objects[i].inside (this.x, this.y, this.thickness) ) {
            this.oilyDistance = Puddle.recoveryDistance;
        }
        else if (Game.objects[i].type == 'Explosion' && Game.objects[i].inside (this.x, this.y, this.thickness) ) {
            // An active shield protects the worm from any explosion that would otherwise kill it.
            if (this.shield && this.powerup && this.powerup.inUse) {
                continue;
            }
            this.lastDraw = true;
            this.die();
        }
        else if (Game.objects[i].type == 'Mine' && Game.objects[i].active && (+new Date()) >= Game.objects[i].armedAt && Game.objects[i].inside (this.x, this.y, this.thickness) ) {
            Game.objects[i].explode();
        }
        else if (Game.objects[i].type == 'Bullet') {
            if (this.shield && this.powerup && this.powerup.inUse && this._isInShield(Game.objects[i].x, Game.objects[i].y)) {
                // Reflect the bullet off the shield surface using the vector normal.
                var bullet = Game.objects[i];
                var bdx = bullet.x - this.x;
                var bdy = bullet.y - this.y;
                var dist = Math.sqrt(bdx * bdx + bdy * bdy) || 1;
                var nx = bdx / dist;
                var ny = bdy / dist;

                var rad = bullet.angle * 0.017453;
                var bx = Math.sin(rad);
                var by = Math.cos(rad);
                var dot = bx * nx + by * ny;
                var rx = bx - 2 * dot * nx;
                var ry = by - 2 * dot * ny;

                bullet.angle = Math.atan2(rx, ry) / 0.017453;
                // Push the bullet just outside the shield so it doesn't reflect again next frame.
                var push = Math.max(10, this.shieldRadius - dist + 5);
                bullet.x += rx * push;
                bullet.y += ry * push;
                continue;
            }
            if (Game.objects[i].inside (this.x, this.y, this.thickness, this.number) ) {
                this.lastDraw = true;
                this.die();
            }
        }
    }
}



Worm.prototype._detectCollision = function() {

    for (var i = 0; i < Game.players.length; i++) {
        var p = Game.players[i];
        if (p == this) continue;
        if (this.ignoreCloneCollisionCounter > 0 && p.number == this.number) {
            //console.log("ignoring clone");
            continue;
        }
        var hitDist = (this.thickness + p.thickness) / 2;
        if ( p.alive && Math.pow(p.x - this.x, 2) + Math.pow(p.y - this.y, 2) < Math.pow(hitDist, 2) ) return 2; // crashed into another worm
    }

    if (this.ignoreCloneCollisionCounter > 0) this.ignoreCloneCollisionCounter -= 60 / fps;

    var x = cwidth/2 + this.x, y = cheight/2 - this.y;
    var t2 = this.thickness / 2;
    //var tb = Worm.thickness / 8; // "thickness of border"

    if (this.wrap) {
        // additional draw call - hopefully won't cause troubles
        if (x < t2) {
            this.draw();
            x += cwidth - this.thickness; this.x += cwidth - this.thickness; this.prevx = this.x;
        }
        else if (x >= cwidth - t2) {
            this.draw();
            x -= cwidth - this.thickness; this.x -= cwidth - this.thickness; this.prevx = this.x;
        }

        if (y < t2) {
            this.draw();
            y += cheight - this.thickness; this.y -= cheight - this.thickness; this.prevy = this.y;
        }
        else if (y >= cheight - t2) {
            this.draw();
            y -= cheight - this.thickness; this.y += cheight - this.thickness; this.prevy = this.y;
        }
    }
    /*else {
        if (x < t2 - 1 || y < t2 - 1 || x >= cwidth - t2 - 1 || y >= cheight - t2 - 1) return 2; // outer wall
    }*/

    if (this.ghost) return false;
    if (this.digging) return false;

    // sensor grace (pu_mini shrinking onto its own fat trail): ignore all
    // collision pixels until the worm has travelled away from them
    if (this.ignoreSensorDistance > 0) {
        this.ignoreSensorDistance -= Math.sqrt(Math.pow(this.x - this.prevx, 2) + Math.pow(this.y - this.prevy, 2));
        return false;
    }

    var collisionPixels = Game.getCollisionPixels(this.team).data;

    // The front sensor is ignored for a few frames after using spikes so the
    // freshly drawn spike collision does not instantly kill the user.
    if (this.ignoreFrontSensorCounter > 0) {
        this.ignoreFrontSensorCounter -= 60 / fps;
    } else {
        // center
        var px = getPixel(
            collisionPixels,
            Math.round (x + Math.sin (this.angle * 0.017453) * (t2+1)),
            Math.round (y - Math.cos (this.angle * 0.017453) * (t2+1))
        );

        //putPixel( collisionPixels, Math.round (x + Math.sin (this.angle * 0.017453) * (t2+1)), Math.round (y - Math.cos (this.angle * 0.017453) * (t2+1)), 255, 0, this.number * 200, 120 );

        if (this.wrap && px > 127 && px <= 255) { // inner wall
            //console.log("crashed - inner wall");
            return 1;
        }
        else if (!this.wrap && px > 127) { // inner (255) or outer (999) wall
            //console.log("crashed - inner or outer wall");
            return 1;
        }
    }

    if (this.ignoreSideSensorsCounter > 0) {
        //console.log("ignoring");
        this.ignoreSideSensorsCounter -= 60 / fps;
        return false;
    }

    var leftHit = false, rightHit = false;
    //left
    px = getPixel(
        collisionPixels,
        Math.round (x + Math.sin ((this.angle - 50) * 0.017453) * t2 * 1.4),
        Math.round (y - Math.cos ((this.angle - 50) * 0.017453) * t2 * 1.4)
    );

    //putPixel( collisionPixels, Math.round (x + Math.sin ((this.angle - 50) * 0.017453) * t2 * 1.4), Math.round (y - Math.cos ((this.angle - 50) * 0.017453) * t2 * 1.4), 255, 0, this.number * 200, 120 );
    
    if (px > 200) {

        this.angle += 90 / fps;
        //return 1;
        leftHit = true;
    }

    //right
    px = getPixel(
        collisionPixels,
        Math.round (x + Math.sin ((this.angle + 50) * 0.017453) * t2 * 1.4),
        Math.round (y - Math.cos ((this.angle + 50) * 0.017453) * t2 * 1.4)
    );

    //putPixel( collisionPixels, Math.round (x + Math.sin ((this.angle + 50) * 0.017453) * t2 * 1.4), Math.round (y - Math.cos ((this.angle + 50) * 0.017453) * t2 * 1.4), 255, 0, this.number * 200, 120 );
    
    if (px > 200) {

        this.angle -= 90 / fps;
        //return 1;
        rightHit = true;
    }

    if (leftHit && rightHit) {
        //console.log("crashed - too tight");
        return 3; // too tight space
    }

    return false;
}


Worm.prototype.updateHUD = function() {
    if (Game.players.indexOf(this) >= Game.numPlayers) return; // this worm is a clone

    $(".player.p"+this.number+" .score").text(this.score);
    if (!this.powerup || this.powerup.energy <= 0) {
        $(".player.p"+this.number+" .powerup").hide();
        $(".player.p"+this.number+" .energy i").css("width", "0%");
    }
    else {
        $(".player.p"+this.number+" .energy i").css("width", Math.max(0, this.powerup.energy)+"%");
        $(".player.p"+this.number+" .powerup").show().attr("src", "img/pu_"+this.powerup.type+".png");
        this.powerup.needsHUDUpdate = false;
    }

    if (this.alive)
        $(".player.p"+this.number).removeClass("dead");
    else
        $(".player.p"+this.number).addClass("dead");
}


Worm.prototype.die = function() {

    // Clean up any active power-up effects (ghost, dig, psychic freeze, etc.) so they don't linger.
    if (this.powerup) this.powerup.detach();

    var reallyDied = true; // e.g. was not a clone and couldn't be replaced by a clone

    var index = Game.players.indexOf(this);

    if (index >= Game.numPlayers) reallyDied = false; // clone

    if (index < Game.numPlayers && Game.players.length > Game.numPlayers) { // this worm is not a clone + there's possibly a clone of this player
        for (var i = Game.numPlayers; i < Game.players.length; i++) { // try to find clones of self
            if (Game.players[i].number == this.number && Game.players[i].alive) { // alive clone found, swap it with the (now deceased) original
                Game.players[index] = Game.players[i];
                Game.players.splice(i, 1);
                Game.players[index].updateHUD();
                reallyDied = false;
                break;
            }
        }
    }

    this.alive = false;
    this.updateHUD();

    if (reallyDied) Game.addDeadPlayer ( this.number );
}
