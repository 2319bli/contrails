GameMap = new (function() {
    var self = this;

    this.currentMap = -1;
    this.spawnLocations = [];

    
    this.loadRandomMap = function(callback) {
        if (typeof Settings != "undefined" && typeof Settings.map === "string" && Settings.map.indexOf("custom:") === 0) {
            this.currentMap = -2;
            var publicId = Settings.map.split(":")[1];
            self.loadCustomMap(publicId, callback);
            return;
        }

        var mapNum = -1;

        if (typeof Settings != "undefined" && Settings.map && Settings.map != "random") {
            mapNum = parseInt(Settings.map, 10); // UI map numbers match internal numbers: 1-10 = maps/1.png - maps/10.png
            if (isNaN(mapNum) || mapNum < 1 || mapNum > 10) mapNum = -1;
        }

        if (mapNum == -1) {
            do (mapNum = Math.floor(Math.random() * 11)); while (mapNum == self.currentMap);
        }

        this.currentMap = mapNum;

        if (mapNum == 0) {
            Game.ctx.clearRect(0, 0, cwidth, cheight);
            self._clearBackgroundMap();
            Game.virtualPixels = Game.ctx_fg.createImageData(cwidth, cheight);

            self.generateSpawnPoints();
            
            callback();
        } else {
            var img  = new Image();
            img.onload = function() {
                // Draw the visible map on the background layer (display only).
                Game.ctx.clearRect(0, 0, cwidth, cheight);
                self._drawBackgroundMap(img);

                // Use the embedded collision mask so wall collision works even
                // when the page is opened via file:// (which taints the canvas).
                var mask = new Image();
                mask.onload = function() {
                    var off = document.createElement('canvas');
                    off.width = cwidth;
                    off.height = cheight;
                    var offCtx = off.getContext('2d');
                    offCtx.drawImage(mask, 0, 0);
                    Game.virtualPixels = offCtx.getImageData(0, 0, cwidth, cheight);

                    self.generateSpawnPoints();
                    callback();
                };
                mask.onerror = function() {
                    Game.virtualPixels = Game.ctx_fg.createImageData(cwidth, cheight);
                    self.generateSpawnPoints();
                    callback();
                };
                mask.src = "data:image/png;base64," + MapMasks[mapNum - 1];
            };
            img.onerror = function() {
                Game.ctx.clearRect(0, 0, cwidth, cheight);
                Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
                Game.virtualPixels = Game.ctx_fg.createImageData(cwidth, cheight);
                self.generateSpawnPoints();
                callback();
            };
            img.src = "maps/" + mapNum + ".png";
        }
    }

    this.loadCustomMap = function(publicId, callback) {
        $.ajax({
            type: 'GET',
            url: '/api/maps/' + publicId.toUpperCase(),
            dataType: 'json'
        }).done(function(res) {
            var img = new Image();
            img.onload = function() {
                Game.ctx.clearRect(0, 0, cwidth, cheight);
                self._drawBackgroundMap(img);

                // Build the collision mask from the same image (same origin, so safe).
                var off = document.createElement('canvas');
                off.width = cwidth;
                off.height = cheight;
                var offCtx = off.getContext('2d');
                offCtx.drawImage(img, 0, 0);
                Game.virtualPixels = offCtx.getImageData(0, 0, cwidth, cheight);

                self.spawnLocations = [];
                for (var i = 0; i < res.spawns.length && i < 8; i++) {
                    var s = res.spawns[i];
                    self.spawnLocations.push([
                        s.cx - cwidth / 2,
                        cheight / 2 - s.cy,
                        typeof s.angle !== "undefined" ? s.angle : 0
                    ]);
                }
                self.spawnLocations.shuffle();
                callback();
            };
            img.onerror = function() {
                self.fallbackBlankMap(callback);
            };
            img.src = res.image;
        }).fail(function() {
            self.fallbackBlankMap(callback);
        });
    }

    this.fallbackBlankMap = function(callback) {
        Game.ctx.clearRect(0, 0, cwidth, cheight);
        self._clearBackgroundMap();
        Game.virtualPixels = Game.ctx_fg.createImageData(cwidth, cheight);
        self.generateSpawnPoints();
        callback();
    }

    this._clearBackgroundMap = function() {
        Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
        if (typeof Settings != "undefined" && Settings.darkMode) {
            Game.ctx_bg.fillStyle = '#1e222b';
            Game.ctx_bg.fillRect(0, 0, cwidth, cheight);
        }
    };

    this._drawBackgroundMap = function(img) {
        Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
        if (typeof Settings != "undefined" && Settings.darkMode) {
            // Dark arena: dark background with walls that keep their original
            // colour but are lightened if they would otherwise disappear.
            Game.ctx_bg.fillStyle = '#1e222b';
            Game.ctx_bg.fillRect(0, 0, cwidth, cheight);

            var off = document.createElement('canvas');
            off.width = cwidth;
            off.height = cheight;
            var offCtx = off.getContext('2d');
            offCtx.drawImage(img, 0, 0);
            var src = offCtx.getImageData(0, 0, cwidth, cheight);
            var data = src.data;
            var minL = 0.22, maxL = 0.45;
            for (var i = 0; i < data.length; i += 4) {
                if (data[i + 3] > 0) {
                    var r = data[i] / 255;
                    var g = data[i + 1] / 255;
                    var b = data[i + 2] / 255;
                    var fR = r <= 0.03928 ? r / 12.92 : Math.pow((r + 0.055) / 1.055, 2.4);
                    var fG = g <= 0.03928 ? g / 12.92 : Math.pow((g + 0.055) / 1.055, 2.4);
                    var fB = b <= 0.03928 ? b / 12.92 : Math.pow((b + 0.055) / 1.055, 2.4);
                    var L = 0.2126 * fR + 0.7152 * fG + 0.0722 * fB;
                    if (L < minL) {
                        var t = (minL - L) / (1 - L);
                        data[i] = Math.min(255, Math.round(data[i] + (255 - data[i]) * t));
                        data[i + 1] = Math.min(255, Math.round(data[i + 1] + (255 - data[i + 1]) * t));
                        data[i + 2] = Math.min(255, Math.round(data[i + 2] + (255 - data[i + 2]) * t));
                    } else if (L > maxL) {
                        var t = 1 - maxL / L;
                        data[i] = Math.round(data[i] * (1 - t));
                        data[i + 1] = Math.round(data[i + 1] * (1 - t));
                        data[i + 2] = Math.round(data[i + 2] * (1 - t));
                    }
                    data[i + 3] = 255;
                } else {
                    data[i + 3] = 0;
                }
            }
            Game.ctx_bg.putImageData(src, 0, 0);
        } else {
            Game.ctx_bg.drawImage(img, 0, 0);
        }
    };



    this.generateSpawnPoints = function() {

        this.spawnLocations = [];

        // Make sure every active player gets a spawn point, even on maps
        // that originally only defined 6 locations.
        var needed = (typeof Settings != "undefined" && Settings.players) ? Settings.players : 8;

        if (this.currentMap == 1) {
            this._genSpawnCircle ( Math.max(needed, 6), 100, 30, false );
        }
        else if (this.currentMap == 2) {
            var off = Math.random() * 30;
            this._genSpawnCircle ( Math.max(needed, 6), 140, off, false );
        }
        else if (this.currentMap == 3) {
            this.spawnLocations = [
                [300, 243, 30],
                [380, 290, 30],
                [460, 335, 30],
                [544, 384, 30],
                [620, 428, 30],
                [704, 478, 30]
            ];

            for (var i = 0; i < 6; i++) {
                this.spawnLocations[i][0] -= cwidth / 2;
                this.spawnLocations[i][1] = cheight / 2 - this.spawnLocations[i][1];
                if (Math.random() > 0.5) this.spawnLocations[i][2] += 180;
            }
        }
        else if (this.currentMap == 4) {
            this.spawnLocations = [
                [310 + 250 * 0, 70, 180],
                [310 + 250 * 1, 70, 180],
                [310 + 250 * 2, 70, 180],
                [188 + 250 * 0, 652, 0],
                [188 + 250 * 1, 652, 0],
                [188 + 250 * 2, 652, 0],
            ];

            for (var i = 0; i < 6; i++) {
                this.spawnLocations[i][0] -= cwidth / 2;
                this.spawnLocations[i][1] = cheight / 2 - this.spawnLocations[i][1];
            }
        }
        else if (this.currentMap == 5) {
            // Horizontal grey bar across the middle: the spawn circle must be
            // rotated so no spawn lands on the bar (90°/270° points would sit
            // exactly on it after the y-squash below).
            this._genSpawnCircle ( Math.max(needed, 8), 150, 22.5, false );
            for (var i = 0; i < this.spawnLocations.length; i++) {
                this.spawnLocations[i][1] /= 2;
            }
        }
        else if (this.currentMap == 8) {
            // Ring map: half the spawns inside the ring, half outside.
            var inside = Math.ceil(needed / 2);
            var outside = Math.floor(needed / 2);
            this._genSpawnCircle(inside, 80, Math.random() * 30, true);
            this._genSpawnCircle(outside, 340, Math.random() * 30, true);
        }
        else if (this.currentMap == 9) {
            // Plus-sign map: spawn in the four open quadrants.
            this.spawnLocations = [
                [250, 180, 126], [750, 180, 234], [250, 540, 54], [750, 540, 306],
                [150, 150, 121], [850, 150, 239], [150, 570, 59], [850, 570, 301]
            ];
            for (var i = 0; i < this.spawnLocations.length; i++) {
                this.spawnLocations[i][0] -= cwidth / 2;
                this.spawnLocations[i][1] = cheight / 2 - this.spawnLocations[i][1];
            }
        }
        else if (this.currentMap == 10) {
            // X map: spawn on the four sides and, for larger games, the corners.
            this.spawnLocations = [
                [500, 80, 180], [500, 640, 0], [80, 360, 90], [920, 360, 270],
                [250, 80, 180], [750, 80, 180], [250, 640, 0], [750, 640, 0]
            ];
            for (var i = 0; i < this.spawnLocations.length; i++) {
                this.spawnLocations[i][0] -= cwidth / 2;
                this.spawnLocations[i][1] = cheight / 2 - this.spawnLocations[i][1];
            }
        } else {
            if (Math.random() > 0.5)
                this._genSpawnCircle ( Math.max(needed, 9), 20, Math.random() * 30, false );
            else
                this._genSpawnCircle ( Math.max(needed, 9), 200, Math.random() * 30, true );
        }

        // Fill in extra spawns for 7-8 player games.
        while (this.spawnLocations.length < needed) {
            var extra = needed - this.spawnLocations.length;
            this._genSpawnCircle(extra, 250, Math.random() * 360, true);
        }

        this.spawnLocations.shuffle();
    }


    this._genSpawnCircle = function ( points, dist, angOffset, inwards) {

        for (var i = 0; i < points; i++) {
            var angle = 360 / points * i + angOffset;

            this.spawnLocations.push( [
                Math.sin (angle * 0.017453) * dist,
                Math.cos (angle * 0.017453) * dist,
                angle + (inwards ? 180 : 0)
            ] );
        }
    }

})();
