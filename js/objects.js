GameObject = function(x, y, owner) {
    this.x = x;
    this.y = y;
    this.type = "GameObject";
    this.owner = owner == undefined ? -1 : owner;
    this.diameter = 10;

    return this;
}

GameObject.prototype.draw = function() {
    
}

GameObject.prototype.inside = function(x, y, thickness) {
    var maxdist = this.diameter/2 + thickness/2;
    return pow2(this.x - x) + pow2(this.y - y) <= pow2(maxdist);
}




/** powerup item **/

PowerupPickup = function(x, y, owner, type) {
    GameObject.call(this, x, y, owner);
    this.type = "PowerupPickup";
    this.powerupType = type;
    this.diameter = 30;
    this.phase = Math.random() * 5

    return this;
};

extend (PowerupPickup, GameObject);



PowerupPickup.prototype.draw = function() {
    var img = Resources.images["img/pu_"+this.powerupType+".png"];
    Game.ctx_fg.save();
    Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
    Game.ctx_fg.translate( this.x , -this.y );
    var scale = 0.5 + Math.sin ( (new Date() - Game.roundStartedTime) / 200 + this.phase ) / 12;
    Game.ctx_fg.scale( scale, scale );
    Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
    Game.ctx_fg.restore();
}




/** puddle **/

Puddle = function(x, y, owner) {
    GameObject.call(this, x, y, owner);
    this.type = "Puddle";
    this.diameter = 95; // +5% area
    this.team = (Game.players[owner] && typeof Game.players[owner].team !== "undefined") ? Game.players[owner].team : -1;

    return this;
};

extend (Puddle, GameObject);

Puddle.recoveryDistance = 50; // min 1

Puddle.prototype.draw = function() {
    // Draw on the under-layer so oil sits below walls, trails and worms.
    // Because puddles are redrawn every frame, any explosion/shot that erases
    // part of the background canvas is automatically restored on the next frame.
    var img = Resources.images['img/puddle2.png'];
    Game.ctx_under.save();
    Game.ctx_under.translate( cwidth / 2 , cheight / 2 );
    Game.ctx_under.translate( this.x , -this.y );

    Game.ctx_under.scale( 0.55, 0.55 );
    Game.ctx_under.drawImage(img, - img.width / 2, - img.height / 2);
    Game.ctx_under.restore();
}




/** oildrop (creates a puddle) **/

OilDrop = function(x, y, owner, angle) {
    GameObject.call(this, x, y, owner);
    this.origX = x;
    this.origY = y;
    this.type = "OilDrop";
    this.diameter = 0;
    this.angle = angle;
    this.targetDistance = 200;
    this.speed = 400;
    this.team = (Game.players[owner] && typeof Game.players[owner].team !== "undefined") ? Game.players[owner].team : -1;

    return this;
};

extend (OilDrop, GameObject);



OilDrop.prototype.draw = function() {

    this.x += Math.sin (this.angle * 0.017453) * this.speed / fps;
    this.y += Math.cos (this.angle * 0.017453) * this.speed / fps;

    // limit to edges
    if (this.x < -cwidth / 2 + 5 || this.x >= cwidth / 2 - 5 || this.y < -cheight / 2 + 5 || this.y > cheight / 2 - 5) {
        Game.removeObject(this);
        Game.addObject( new Puddle(this.x, this.y, this.owner) );
        return;
    }

    if (pow2(this.x - this.origX) + pow2(this.y - this.origY) >= pow2(this.targetDistance) ) {
        var x = this.origX + Math.sin (this.angle * 0.017453) * this.targetDistance;
        var y = this.origY + Math.cos (this.angle * 0.017453) * this.targetDistance;
        Game.removeObject(this);
        Game.addObject( new Puddle(x, y, this.owner) );
        return;
    }

    var img = Resources.images['img/oil_drop.png'];
    Game.ctx_fg.save();
    Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
    Game.ctx_fg.translate( this.x , -this.y );
    Game.ctx_fg.scale( 0.5, 0.5 );
    Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
    Game.ctx_fg.restore();
}



/** bomb **/

Bomb = function(x, y, owner, angle) {
    GameObject.call(this, x, y, owner);
    this.origX = x;
    this.origY = y;
    this.type = "Bomb";
    this.diameter = 0;
    this.angle = angle;
    this.targetDistance = 200;
    this.speed = 400;
    this.created = +new Date();
    this.team = (Game.players[owner] && typeof Game.players[owner].team !== "undefined") ? Game.players[owner].team : -1;

    return this;
};

extend (Bomb, GameObject);



Bomb.prototype.draw = function() {

    var t = ((+new Date()) - this.created);

    if (t < 500) {
        this.x = this.origX + Math.sin (this.angle * 0.017453) * this.targetDistance * (t / 500);
        this.y = this.origY + Math.cos (this.angle * 0.017453) * this.targetDistance * (t / 500);

        var img = Resources.images['img/bomb.png'];
        Game.ctx_fg.save();
        Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
        Game.ctx_fg.translate( this.x , -this.y );
        Game.ctx_fg.scale( 0.3, 0.3 );
        Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
        Game.ctx_fg.restore();

        // limit to edges
        if (this.x < -cwidth / 2 + 5 || this.x >= cwidth / 2 - 5 || this.y < -cheight / 2 + 5 || this.y > cheight / 2 - 5) {
            this.created -= (500 - t);
        }
    } else if (t < 1000) {
        //this.x = this.origX + Math.sin (this.angle * 0.017453) * this.targetDistance;
        //this.y = this.origY + Math.cos (this.angle * 0.017453) * this.targetDistance;

        var img = Resources.images['img/bomb.png'];
        var img_hot = Resources.images['img/bomb_hot.png'];
        Game.ctx_fg.save();
        Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
        Game.ctx_fg.translate( this.x , -this.y );
        
        // explosion outline
        Game.ctx_fg.strokeStyle = "#dddddd";
        Game.ctx_fg.beginPath();
        Game.ctx_fg.arc(0, 0, Explosion.diameter * 0.5, 0, Math.PI*2, true);
        Game.ctx_fg.closePath();
        Game.ctx_fg.stroke();

        Game.ctx_fg.scale( 0.3, 0.3 );
        Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
        Game.ctx_fg.globalAlpha = (t - 500) / 1000;
        Game.ctx_fg.drawImage(img_hot, - img_hot.width / 2, - img_hot.height / 2);
        Game.ctx_fg.restore();
    } else {
        Game.removeObject(this);
        Game.addObject ( new Explosion (this.x, this.y, this.owner) );
    }
}



/*** explosion ***/

Explosion = function(x, y, owner) {
    GameObject.call(this, x, y, owner);
    this.type = "Explosion";
    this.diameter = 0;
    this.created = +new Date();
    this.team = (Game.players[owner] && typeof Game.players[owner].team !== "undefined") ? Game.players[owner].team : -1;
    if (typeof Sounds != "undefined") Sounds.play('bomb');

    return this;
};

extend (Explosion, GameObject);

Explosion.diameter = 160;


Explosion.prototype.inside = function(x, y, thickness) {
    // The explosion expands over 300ms, so scale the kill radius with its current size.
    var t = (+new Date()) - this.created;
    var scale = t < 300 ? (0.1 + (t / 300) * 0.9) : 1;
    var maxdist = Explosion.diameter * 0.5 * scale + thickness / 2;
    return pow2(this.x - x) + pow2(this.y - y) <= pow2(maxdist);
};


Explosion.prototype.draw = function() {

    var t = ((+new Date()) - this.created);

    if (t < 300) {
        var img = Resources.images['img/explosion.png'];
        Game.ctx_fg.save();
        Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
        Game.ctx_fg.translate( this.x , -this.y );

        // outline
        Game.ctx_fg.strokeStyle = "#dddddd";
        Game.ctx_fg.beginPath();
        Game.ctx_fg.arc(0, 0, Explosion.diameter * 0.5, 0, Math.PI*2, true);
        Game.ctx_fg.closePath();
        Game.ctx_fg.stroke();

        // explosion
        var scale = 0.1 + (t / 300) * (Explosion.diameter / img.width);
        Game.ctx_fg.scale( scale, scale );
        Game.ctx_fg.globalAlpha = 1 - (t / 300);
        Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
        Game.ctx_fg.restore();

        // cut out pixels from main game canvas
        Game.ctx.save();
        Game.ctx.translate( cwidth / 2 , cheight / 2 );
        Game.ctx.translate( this.x , -this.y );
        Game.ctx.globalCompositeOperation = 'destination-out';
        Game.ctx.beginPath();
        scale = 0.1 + (t / 300) * 0.9;
        Game.ctx.arc(0, 0, Explosion.diameter * 0.5 * scale, 0, Math.PI*2, true);
        Game.ctx.closePath();
        Game.ctx.fill();
        Game.ctx.restore(); 

        // Also remove the visible background wall.
        Game.ctx_bg.save();
        Game.ctx_bg.translate( cwidth / 2 , cheight / 2 );
        Game.ctx_bg.translate( this.x , -this.y );
        Game.ctx_bg.globalCompositeOperation = 'destination-out';
        Game.ctx_bg.beginPath();
        Game.ctx_bg.arc(0, 0, Explosion.diameter * 0.5 * scale, 0, Math.PI*2, true);
        Game.ctx_bg.closePath();
        Game.ctx_bg.fill();
        Game.ctx_bg.restore();

        Game.clearCollisionCircle(
            Math.round(this.x + cwidth / 2), Math.round(cheight / 2 - this.y),
            Explosion.diameter * 0.5 * scale);

        this.diameter = Explosion.diameter * scale;

        // Chain reaction: any mine touched by the expanding blast explodes too.
        var blastRadius = this.diameter * 0.5;
        for (var i = Game.objects.length - 1; i >= 0; i--) {
            var obj = Game.objects[i];
            if (obj.type == 'Mine' && obj.active && (+new Date()) >= obj.armedAt) {
                var dx = obj.x - this.x;
                var dy = obj.y - this.y;
                if (dx * dx + dy * dy <= pow2(blastRadius + obj.diameter * 0.5)) {
                    obj.explode();
                }
            }
        }
    } else if (!this.scheduleRemove) {
        Game.ctx.save();
        Game.ctx.translate( cwidth / 2 , cheight / 2 );
        Game.ctx.translate( this.x , -this.y );
        Game.ctx.globalCompositeOperation = 'destination-out';
        Game.ctx.beginPath();
        Game.ctx.arc(0, 0, Explosion.diameter * 0.5, 0, Math.PI*2, true);
        Game.ctx.closePath();
        Game.ctx.fill();
        Game.ctx.restore();

        // Also remove the visible background wall.
        Game.ctx_bg.save();
        Game.ctx_bg.translate( cwidth / 2 , cheight / 2 );
        Game.ctx_bg.translate( this.x , -this.y );
        Game.ctx_bg.globalCompositeOperation = 'destination-out';
        Game.ctx_bg.beginPath();
        Game.ctx_bg.arc(0, 0, Explosion.diameter * 0.5, 0, Math.PI*2, true);
        Game.ctx_bg.closePath();
        Game.ctx_bg.fill();
        Game.ctx_bg.restore();

        Game.clearCollisionCircle(
            Math.round(this.x + cwidth / 2), Math.round(cheight / 2 - this.y),
            Explosion.diameter * 0.5 + 1);

        this.diameter = Explosion.diameter;

        // Chain reaction at full explosion radius.
        var blastRadius = Explosion.diameter * 0.5;
        for (var i = Game.objects.length - 1; i >= 0; i--) {
            var obj = Game.objects[i];
            if (obj.type == 'Mine' && obj.active && (+new Date()) >= obj.armedAt) {
                var dx = obj.x - this.x;
                var dy = obj.y - this.y;
                if (dx * dx + dy * dy <= pow2(blastRadius + obj.diameter * 0.5)) {
                    obj.explode();
                }
            }
        }

        this.scheduleRemove = true;
    } else {
        Game.removeObject(this);
    }
}



/*** mine ***/

Mine = function(x, y, owner) {
    GameObject.call(this, x, y, owner);
    this.type = "Mine";
    // Hitbox radius is half the bomb's kill radius (Explosion.diameter / 4).
    this.diameter = Explosion.diameter * 0.5;
    this.active = true;
    this.created = +new Date();
    this.armedAt = this.created + 2000; // 2s arming delay so the owner doesn't blow up instantly
    this.phase = Math.random() * Math.PI * 2;
    this.team = (Game.players[owner] && typeof Game.players[owner].team !== "undefined") ? Game.players[owner].team : -1;

    return this;
};

extend(Mine, GameObject);



Mine.prototype.draw = function() {
    // A direct hit from a bullet detonates the mine immediately.
    var now = +new Date();
    if (now < this.armedAt) {
        // Draw unarmed mine without checking triggers.
    } else {
        for (var i = 0; i < Game.objects.length; i++) {
            if (Game.objects[i].type == 'Bullet' && Game.objects[i].inside(this.x, this.y, this.diameter, -1)) {
                this.explode();
                return;
            }
        }
    }

    var img = Resources.images['img/mine.png'];
    Game.ctx_fg.save();
    Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
    Game.ctx_fg.translate( this.x , -this.y );

    var pulse = 0.9 + 0.1 * Math.sin ( ((+new Date()) - this.created) / 150 + this.phase );
    Game.ctx_fg.scale( pulse * 0.6, pulse * 0.6 );
    Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
    Game.ctx_fg.restore();
}



Mine.prototype.explode = function() {
    if (!this.active) return;
    this.active = false;
    Game.removeObject(this);
    Game.addObject( new Explosion (this.x, this.y, this.owner) );
}




/*** bullet ***/

Bullet = function(x, y, owner, angle) {
    GameObject.call(this, x, y, owner);
    this.type = "Bullet";
    this.diameter = 12;
    this.angle = angle;
    this.speed = 700;
    this.prevx = x;
    this.prevy = y;
    this.team = (Game.players[owner] && typeof Game.players[owner].team !== "undefined") ? Game.players[owner].team : -1;

    return this;
};

extend (Bullet, GameObject);



Bullet.prototype.draw = function() {
    this.prevx = this.x;
    this.prevy = this.y;
    this.x += Math.sin (this.angle * 0.017453) * this.speed / fps;
    this.y += Math.cos (this.angle * 0.017453) * this.speed / fps;

    var x = cwidth/2 + this.x, y = cheight/2 - this.y;
    var px = cwidth/2 + this.prevx, py = cheight/2 - this.prevy;

    var img = Resources.images["img/bullet.png"];
    Game.ctx_fg.save();
    Game.ctx_fg.translate( cwidth / 2 , cheight / 2 );
    Game.ctx_fg.translate( this.x , -this.y );
    Game.ctx_fg.rotate( this.angle * Math.PI / 180)
    var scale = 0.5;
    Game.ctx_fg.scale( scale, scale );
    Game.ctx_fg.drawImage(img, - img.width / 2, - img.height / 2);
    Game.ctx_fg.restore();

    Game.ctx.save();
    Game.ctx.globalCompositeOperation = 'destination-out';
    Game.ctx.lineWidth = Worm.thickness + 4;
    Game.ctx.lineCap = 'round';
    Game.ctx.lineJoin = 'round';
    Game.ctx.beginPath();
    Game.ctx.moveTo (px, py);
    Game.ctx.lineTo (x, y);
    Game.ctx.stroke ();
    Game.ctx.restore();

    // Also carve through the visible background wall.
    Game.ctx_bg.save();
    Game.ctx_bg.globalCompositeOperation = 'destination-out';
    Game.ctx_bg.lineWidth = Worm.thickness + 4;
    Game.ctx_bg.lineCap = 'round';
    Game.ctx_bg.lineJoin = 'round';
    Game.ctx_bg.beginPath();
    Game.ctx_bg.moveTo (px, py);
    Game.ctx_bg.lineTo (x, y);
    Game.ctx_bg.stroke ();
    Game.ctx_bg.restore();

    Game.clearCollisionLine(px, py, x, y, Worm.thickness + 4);

    if (x < 0 || x >= cwidth || y < 0 || y >= cheight) {
        Game.removeObject(this);
    }
}


Bullet.prototype.inside = function(x, y, thickness, playerNumber) {
    
    if (this.owner == playerNumber) return false;

    if (this.x == this.prevx && this.y == this.prevy) {
        return Bullet._superClass.inside.call(this, x, y, thickness);
    }
    var maxdist = this.diameter/2 + thickness/2;

    function dist2(v, w) { return pow2(v.x - w.x) + pow2(v.y - w.y) }
    function distToSegmentSquared(p, v, w) {
        var l2 = dist2(v, w);
        if (l2 == 0) return dist2(p, v);
        var t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
        if (t < 0) return dist2(p, v);
        if (t > 1) return dist2(p, w);
        return dist2(p, { x: v.x + t * (w.x - v.x),
                        y: v.y + t * (w.y - v.y) });
    }

    return distToSegmentSquared ( { x: x, y: y}, { x: this.x, y: this.y }, { x: this.prevx, y: this.prevy } ) <= pow2(maxdist);
}