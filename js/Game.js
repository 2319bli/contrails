var cwidth, cheight, windowFocused; // global!



Input = new (function() {
    var self = this;
    this.keysPressed = {}
    this.keysChanged = {}
    // 1000+playerNum = virtual keys for LEFT touch button, 1100+playerNum = RIGHT, 1200+playerNum = SPECIAL


    this.reset = function() {
        this.keysChanged = {}
    }

    this.init = function() {
        $(window).bind("keydown", function(e) { self.keysPressed[e.keyCode] = true; self.keysChanged[e.keyCode] = true; }); 
        $(window).bind("keyup", function(e) { self.keysPressed[e.keyCode] = false; self.keysChanged[e.keyCode] = true; }); 
    }

    this.keyHeld = function(keyCode) {
        return self.keysPressed[keyCode];
    }

    this.keyPressed = function(keyCode) {
        return self.keysPressed[keyCode] && self.keysChanged[keyCode];
    }

    this.keyReleased = function(keyCode) {
        return !self.keysPressed[keyCode] && self.keysChanged[keyCode];
    }
})();



FPS = new (function() {
    // performance.now shim
    var performance = performance || {}
    performance.now = performance.now || performance.mozNow || performance.msNow
        || performance.oNow || performance.webkitNow || function() { return new Date().getTime(); };

    var lastTime = 0;
    var fpsSampleTime = 0;
    var frameCounter = 0;
    var delta = 16.667;
    var fpsStat = 0; // measured every second
    var fps = 60; // measured every frame
    
    this.onTick = function() {
        var curTime = performance.now();
        delta = curTime - lastTime;
        fps = Math.max ( Math.min ( 60, 1000 / delta ), 20);
        window.fps = fps; // global shorthand!
        lastTime = curTime;
        
        if (curTime - fpsSampleTime >= 1000) {
            fpsSampleTime = curTime;
            fpsStat = frameCounter;
            frameCounter = 0;
        }
        
        frameCounter++;
    }
    
    this.reset = function() {
        lastTime = performance.now() - 16.667;
        fpsSampleTime = performance.now();
    }
    
    this.getDelta = function() {
        return delta;
    }
    
    this.getFPS = function() {
        return fps;
    }

    this.getFPSStat = function() {
        return fpsStat;
    }
    
    this.reset();
})();



Resources = new (function() {
    var self = this;

    this.images = {};

    this.load = function(cb) {
        var imgs = [
            'img/bomb.png',
            'img/bomb_hot.png',
            'img/bullet.png',
            'img/explosion.png',
            'img/mine.png',
            'img/oil_drop.png',
            'img/pu_bomb.png',
            'img/pu_bullettime.png',
            'img/pu_dig.png',
            'img/pu_ghost.png',
            'img/pu_mine.png',
            'img/pu_mini.png',
            'img/pu_oil.png',
            'img/pu_psychic.png',
            'img/pu_random.png',
            'img/pu_shot.png',
            'img/pu_shield.png',
            'img/pu_speedup.png',
            'img/pu_spikes.png',
            'img/pu_split.png',
            'img/pu_wrap.png',
            'img/puddle2.png',
            'bgs/skelatal_weave.png',
            'bgs/grey.png',
            'bgs/noisy_grid.png',
            'bgs/straws.png',
            'bgs/swirl.png'
        ];
        var loaded = 0;

        var onLoad = function() {
            loaded++;
            if (loaded == imgs.length) cb();
        }

        for (var i = 0; i < imgs.length; i++) {
            this.images[imgs[i]] = new Image();
            this.images[imgs[i]].onload = onLoad;
            this.images[imgs[i]].src = imgs[i];
        }
    }
})();



Game = new (function() {
    var self = this;
    
    this.ctx = null;
    this.ctx_bg = null;
    this.ctx_fg = null;
    this.numPlayers = 2;
    this.players = [];
    this.objects = [];
    this.state = "menu"; // "menu", "loading", "started", "roundEnd", "results"
    this.quit = false;
    
    this.playersDead = [];
    this.lastPlayerOvertime = 5/60; // the time last players needs to stay alive after everyone's dead so he can be considered a winner

    this._initialSlowdown = 1; // slows down time at the beginning of a round

    this.virtualPixels = null // software rendered "canvas" used for collision detection

    this.teamMode = false;
    this.teamPixels = null; // per-team collision masks (team mode only)

    this.getCollisionPixels = function(team) {
        if (self.teamMode && self.teamPixels && typeof team !== "undefined") {
            return self.teamPixels[team];
        }
        return self.virtualPixels;
    };

    this.writeTrail = function(player, px, py, x, y, thickness) {
        if (self.teamMode && self.teamPixels) {
            for (var t = 0; t < self.teamPixels.length; t++) {
                if (t == player.team) continue;
                drawLineThickness(self.teamPixels[t].data, Math.round(px), Math.round(py), Math.round(x), Math.round(y), thickness, 255);
                drawCircleAccurate(self.teamPixels[t].data, x, y, Math.round((thickness - 1) / 2), 255);
            }
        } else if (self.virtualPixels) {
            drawLineThickness(self.virtualPixels.data, Math.round(px), Math.round(py), Math.round(x), Math.round(y), thickness, 255);
            drawCircleAccurate(self.virtualPixels.data, x, y, Math.round((thickness - 1) / 2), 255);
        }
    };

    this.writeHead = function(player, sx, sy, writeCollision) {
        if (!writeCollision || player.ghost) return;
        if (self.teamMode && self.teamPixels) {
            for (var t = 0; t < self.teamPixels.length; t++) {
                if (t == player.team) continue;
                drawCircleAccurate(self.teamPixels[t].data, sx, sy, Math.round((player.thickness - 1) / 2), 255);
            }
        } else if (self.virtualPixels) {
            drawCircleAccurate(self.virtualPixels.data, sx, sy, Math.round((player.thickness - 1) / 2), 255);
        }
    };

    this.clearCollisionCircle = function(x, y, r) {
        if (self.teamMode && self.teamPixels) {
            for (var t = 0; t < self.teamPixels.length; t++) {
                drawCircle(self.teamPixels[t].data, Math.round(x), Math.round(y), r, 0);
            }
        } else if (self.virtualPixels) {
            drawCircle(self.virtualPixels.data, Math.round(x), Math.round(y), r, 0);
        }
    };

    this.clearCollisionLine = function(px, py, x, y, thickness) {
        if (self.teamMode && self.teamPixels) {
            for (var t = 0; t < self.teamPixels.length; t++) {
                drawLineThickness(self.teamPixels[t].data, Math.round(px), Math.round(py), Math.round(x), Math.round(y), thickness, 0);
                drawCircleAccurate(self.teamPixels[t].data, x, y, Math.round((thickness - 1) / 2), 0);
            }
        } else if (self.virtualPixels) {
            drawLineThickness(self.virtualPixels.data, Math.round(px), Math.round(py), Math.round(x), Math.round(y), thickness, 0);
            drawCircleAccurate(self.virtualPixels.data, x, y, Math.round((thickness - 1) / 2), 0);
        }
    };

    this._lowPerfCoeff = 0.6;

    this.roundStartedTime = 0;

    // One time base for hazards, AI and scoring. Loading and pauses cost no play time.
    var pausedAt = null, pausedMs = 0;
    this.now = function() {
        return (pausedAt === null ? Date.now() : pausedAt) - pausedMs;
    };


    this.init = function() {
        this.ctx = $("#canvas_main")[0].getContext('2d');
        this.ctx_under = $("#canvas_under")[0].getContext('2d');
        this.ctx_bg = $("#canvas_bg")[0].getContext('2d');
        this.ctx_fg = $("#canvas_fg")[0].getContext('2d');
        this.dbg = $("#dbg")[0];

        GUI.initGameGUI();

        self.onResize();
        $(window).resize(function() {
            self.onResize();
        });

        // An editor playtest is an in-memory snapshot in a same-origin frame.
        // Skip menu initialisation so these temporary settings are never saved.
        if (window.frameElement && window.frameElement.playtestMap) {
            GameMap.playtestMap = window.frameElement.playtestMap;
            Settings.players = 2;
            Settings.aiPlayers = [false, true];
            Settings.mode = "classic";
            GUI.enableTouchInterface(Settings.touch);
            $(".sidebar .exit").text("Back to editor");
            self.startGame();
            return;
        }

        GUI.initMenu ();

        GUI.enableTouchInterface(Settings.touch);

        Music.setMode('menu');

        //self.startGame();
    }



    this.startGame = function() {
        this.players = [];
        this.teamScores = [];
        for (var i = 0; i < TeamColors.length; i++) this.teamScores.push(0);

        this.numPlayers = Settings.players;

        if (Settings.mode === "team") {
            var distinct = [];
            for (var i = 0; i < this.numPlayers; i++) {
                var t = Settings.playerTeams[i] % TeamColors.length;
                if (distinct.indexOf(t) === -1) distinct.push(t);
            }
            if (distinct.length < 2) return;
        }

        for (var i = 0; i < 8; i++) {
            if (i < this.numPlayers) {
                this.players.push ( new Worm(i) );
                $('.player.p'+i).show();
                $('.panel.p'+i).show();
            }
            else {
                $('.player.p'+i).hide();
                $('.panel.p'+i).hide();
            }
        }

        if (Settings.lowPerf)
            $("#canvas_fg").attr("width", Math.floor(cwidth * this._lowPerfCoeff)).attr("height", Math.floor(cheight * this._lowPerfCoeff));
        else
            $("#canvas_fg").attr("width", cwidth).attr("height", cheight);

        $("body").removeClass("menuActive");

        Music.setMode('game');

        self.onResize();
        
        this.startRound();

        this.step();
    }



    this.startRound = function() {
        if (self.hasWinner()) {
            this.state = "results";
            GUI.showResultsScreen();
            return;
        }

        this.state = "loading";

        this.ctx.clearRect (0, 0, cwidth, cheight);
        this.ctx_under.clearRect (0, 0, cwidth, cheight);
        this.ctx_bg.clearRect (0, 0, cwidth, cheight);

        this.players.length = this.numPlayers; // kvoli pu_split
        this.playersDead = [];
        this.lastPlayerOvertime = 5/60;

        $("body").attr("id", "bg"+Math.floor(Math.random() * 6));

        $('body').scrollTop(0);
        
        this.objects = [];

        GameMap.loadRandomMap(function() {
            pausedAt = null;
            pausedMs = 0;
            self.roundStartedTime = self.now();
            if (typeof Lasers != "undefined") Lasers.reset(self.roundStartedTime);
            self.state = "started";

            self._initialSlowdown = 5;

            self.teamMode = Settings.mode === "team";
            // Team mode uses the same global collision mask as classic mode
            // (friendly fire is on), so everyone collides with every trail.
            self.teamPixels = null;

            if (self.teamMode) $('body').addClass('teamMode');
            else $('body').removeClass('teamMode');

            for (var i = 0; i < self.numPlayers; i++) {
                self.players[i].spawn.apply(self.players[i], GameMap.spawnLocations[i]);
                if (self.teamMode) self.players[i].team = Settings.playerTeams[i];
                else delete self.players[i].team;
                if (Settings.startingPowerup != "none") self.players[i].powerup = Powerups.factory(Settings.startingPowerup, self.players[i]);
                self.players[i].updateHUD();

                // Visual team indicators on the HUD and touch panels.
                $('.player.p'+i+', .panel.p'+i).removeClass(function(idx, cls) {
                    return (cls.match(/team\d+/g) || []).join(' ');
                });
                if (self.teamMode) {
                    $('.player.p'+i+', .panel.p'+i).addClass('team' + self.players[i].team);
                }
            }

            self.updateScores();

            // All configured power-ups spawn immediately at round start.
            for (var i = 0; i < Settings.numPowerups; i++) self.spawnPowerup(true);
            
            /*// testovaci drist

            var bla = function(i) {
                return function() {
                    if (self.players[i].alive) self.players[i].die();
                }
            }
            var nd = Math.floor (Math.random() * self.numPlayers);
            for (var i = 0; i < self.numPlayers; i++) {
                //if (i != nd)
                setTimeout(bla(i), Math.floor(Math.random() * 1500) + 1);
            }*/
        }, function() {
            self.quitGame();
            if (!GameMap.playtestMap) GUI.customMapFailed('Could not load this map. Try loading it again.');
        });
    }



    this._teamHasPlayers = function(teamIndex) {
        for (var i = 0; i < self.numPlayers; i++) {
            if (typeof self.players[i].team !== "undefined" && self.players[i].team === teamIndex) return true;
        }
        return false;
    }

    this.hasWinner = function() {
        if (self.teamMode) {
            var teamScores = [];
            for (var i = 0; i < TeamColors.length; i++) teamScores.push(0);
            for (var i = 0; i < self.numPlayers; i++) {
                var t = self.players[i].team;
                if (typeof t !== "undefined" && self.players[i].score > teamScores[t]) {
                    teamScores[t] = self.players[i].score;
                }
            }
            for (var t = 0; t < teamScores.length; t++) {
                if (teamScores[t] >= Settings.ptsToWin) return true;
            }
            return false;
        }

        for (var i = 0; i < self.numPlayers; i++) {
            //if (self.players[i].score >= 1) return true;
            if (self.players[i].score >= Settings.ptsToWin) return true;
        }

        return false;
    }


    this.pauseGame = function() {
        if (self.state != "started") return;
        pausedAt = Date.now();
        self.state = "paused";
        Music.pause();
        GUI.showPausePopup();
    }



    this.resumeGame = function() {
        if (self.state != "paused") return;
        pausedMs += Date.now() - pausedAt;
        pausedAt = null;
        FPS.reset();
        GUI.closePausePopup();
        self.state = "started";
        Music.resume();
    }



    this.quitGame = function() {
        GameMap.cancelLoad();
        if (GameMap.playtestMap) {
            Music.setMode(null);
            self.quit = true;
            window.frameElement.closest("dialog").close();
            return;
        }
        self.state = "menu";
        Music.setMode('menu');
        $("body").addClass("menuActive").removeClass('teamMode');
        GUI.closeEndRoundPopup();
        GUI.closeResultsScreen();
        GUI.closePausePopup();
        self.quit = true;
    }



    this.addObject = function(obj) {
        this.objects.push(obj);
    }



    this.removeObject = function(obj) {
        var index = this.objects.indexOf(obj);
        if (index > -1)
            this.objects.splice(index, 1);
    }



    this.spawnPowerup = function(persistent) {
        var type = Powerups.types [ Math.floor ( Math.random() * Powerups.types.length ) ]

        var minDistPU = 200;
        var minDistPlayer = 100;
        // At round start we must place every configured pickup, so keep trying
        // and gradually relax the spacing rules instead of silently giving up.
        var attempts = persistent ? 250 : 10;
        var isTooClose = function (x, y) {
            for (var i = 0; i < self.objects.length; i++) {
                if (self.objects[i].type != "PowerupPickup") continue;
                if ( pow2(self.objects[i].x - x) + pow2(self.objects[i].y - y) < pow2(minDistPU) ) return true;
            }

            for (var i = 0; i < self.players.length; i++) {
                if ( pow2(self.players[i].x - x) + pow2(self.players[i].y - y) < pow2(minDistPlayer) ) return true;
            }
            return false;
        }

        var isOccupied = function (x, y) {
            if (getPixel(self.virtualPixels.data, x + cwidth / 2, cheight / 2 - y) > 0 ) return true;

            return false;
        }

        for (var i = 0; i < attempts; i++) {
            if (persistent && i > 0 && i % 60 === 0) {
                minDistPU *= 0.7;
                minDistPlayer *= 0.7;
            }
            var x = Math.floor( 20 + (cwidth - 40) * Math.random() - cwidth / 2 );
            var y = Math.floor( 20 + (cheight - 40) * Math.random() - cheight / 2 );

            if (!isTooClose(x,y) && !isOccupied(x,y)) {
                this.addObject ( new PowerupPickup(x, y, -1, type) );
                return true;
            }
            //else console.log("too close!");
        }
        return false;
    }



    this.step = function() {
        if (!windowFocused) {
            if (self.state == "started") {
                for (var i = 0; i < self.players.length; i++) {
                    if (self.players[i].alive) self.players[i].drawHead(false);
                }
            }
            setTimeout(self.step, 100);
            return;
        }

        /*if (Input.keyHeld(20) && ++framecounter < 60) {
            requestAnimationFrame(self.step);
            return;
        }*/

        framecounter = 0;

        if (Input.keyPressed(27)) {
            if (self.state == "started") {
                self.pauseGame();
            }
            else if (self.state == "paused") {
                self.resumeGame();
            }
            else {
                if (self.hasWinner()) {
                    GUI.closeEndRoundPopup();

                    this.state = "results";
                    GUI.showResultsScreen();
                }

                self.quitGame();
            }
        }

        if (self.quit) {
            self.quit = false;
            return;
        }

        FPS.onTick();
        //self.dbg.innerHTML = FPS.getFPSStat(); //fps;

        if (self.state == "started" && self._initialSlowdown > 1) {
            self._initialSlowdown = Math.max(1, self._initialSlowdown - 3 / fps);
            window.fps *= self._initialSlowdown;
        }

        if (self.state == "started") {
            //self.ctx_bg.clearRect (0, 0, cwidth, cheight);
            if (Settings.lowPerf) {
                self.ctx_fg.clearRect (0, 0, Math.floor(cwidth * self._lowPerfCoeff), Math.floor(cheight * self._lowPerfCoeff));
                self.ctx_fg.save();
                self.ctx_fg.scale(self._lowPerfCoeff, self._lowPerfCoeff);
            }
            else {
                self.ctx_fg.clearRect (0, 0, cwidth, cheight);
            }

            var numPowerups = 0;
            for (var i = 0; i < self.objects.length; i++) {
                if (self.objects[i].type == 'PowerupPickup') numPowerups++;
            }

            if (numPowerups < Settings.numPowerups) {
                self.spawnPowerup();
            }

            if (Settings.touch) GUI.processTouches();

            for (var i = 0; i < self.players.length; i++) {
                var num = self.players[i].number;

                if (Settings.aiPlayers && Settings.aiPlayers[num]) {
                    AI.update(self.players[i]);
                }
                else if (Settings.keyBindings[num]) {
                    self.players[i].input ( Settings.keyBindings[num][0], Settings.keyBindings[num][2], Settings.keyBindings[num][1] );
                }

                self.players[i].simulate ();

            }

            for (var i = 0; i < self.players.length; i++) {
                self.players[i].draw ();
            }

            //self.ctx_fg.putImageData(self.virtualPixels, 0, 0); // debug drawing
            for (var i = 0; i < self.objects.length; i++) {
                self.objects[i].draw ();
            }

            if (typeof Lasers != "undefined") {
                Lasers.update();
                Lasers.draw(self.ctx_fg);
            }

            if (Settings.lowPerf) {
                self.ctx_fg.restore();
            }

            var alive = 0;
            var winningTeam = null;
            var multipleTeamsAlive = false;
            for (var i = 0; i < self.numPlayers; i++) {
                if (self.players[i].alive) {
                    alive++;
                    if (self.teamMode) {
                        if (winningTeam === null) winningTeam = self.players[i].team;
                        else if (winningTeam !== self.players[i].team) multipleTeamsAlive = true;
                    }
                }
            }

            var roundOver = false;
            if (alive == 0) {
                roundOver = true;
            } else if (self.teamMode) {
                if (!multipleTeamsAlive) roundOver = true;
            } else {
                if (alive == 1) {
                    self.lastPlayerOvertime -= 1 / fps;
                    if (self.lastPlayerOvertime <= 0) roundOver = true;
                }
            }

            if (roundOver) {
                self.state = "roundEnd";
                Sounds.play('endOfRound');
                GUI.showEndRoundPopup();
            }
        }
        else if (self.state == "roundEnd" && (Input.keyPressed(32) || Input.keyPressed(13)) ) {
            GUI.closeEndRoundPopup();
            self.startRound();
        }

        Input.reset ();

        requestAnimationFrame (self.step);
    }



    this.updateScores = function() {

        for (var i = 0; i < self.numPlayers; i++) {
            $(".player.p"+i+" .score").text(self.players[i].score);
        }

        if (self.teamMode) {
            var teamScores = [];
            for (var i = 0; i < TeamColors.length; i++) teamScores.push(0);
            for (var i = 0; i < self.numPlayers; i++) {
                var t = self.players[i].team;
                if (typeof t !== "undefined" && self.players[i].score > teamScores[t]) {
                    teamScores[t] = self.players[i].score;
                }
            }
            var html = '';
            for (var t = 0; t < TeamColors.length; t++) {
                if (!self._teamHasPlayers(t)) continue;
                var suffix = teamScores[t] == 1 ? 'pt' : 'pts';
                html += '<span class="t'+t+'" style="color:'+TeamColors[t].hex+'">' + TeamColors[t].name + ': ' + teamScores[t] + ' ' + suffix + '</span><br>';
            }
            $(".teamScores").html(html);
        } else {
            $(".teamScores").empty();
        }
    }



    this.addDeadPlayer = function (playerNum) {

        self.playersDead.push({
            time: self.now(),
            player: playerNum,
            team: self.players[playerNum] ? self.players[playerNum].team : undefined
        });
    }



    this.onResize = function() {

        var w = $(window).width();
        var h = $(window).height();

        if (navigator.userAgent.match(/iPad/i) && window.innerHeight > 672 - 4 && window.innerHeight < 672 + 4) {
            $("html").addClass("ipadFix");
            h = 672;
        }
        else {
            $("html").removeClass("ipadFix");
        }

        var th, tw, ot = 0, ol = 0;

        if ($("body").hasClass("touch")) {
            var bar = Math.min(80, Math.floor(Math.min(w, h) / 6));
            var topBar = self.numPlayers > 5 ? bar : 0;
            var bottomBar = self.numPlayers > 4 ? bar : 0;
            GUI.layoutTouchPanels(w, h, bar, topBar, bottomBar);
            ol = bar;
            ot = topBar;
            w -= 2 * bar;
            h -= topBar + bottomBar;
        }
        else {
            w -= 152;
        }
        
        if (w/h >= cwidth/cheight) {
            th = h;
            tw = h * (cwidth/cheight);
            ol += (w - tw) / 2;
        }
        else {
            tw = w;
            th = w / (cwidth/cheight);
            ot += (h - th) / 2;
        }

        $(".game .container").css({
            width: Math.round(tw)+"px",
            height: Math.round(th)+"px",
            top: Math.round(ot)+"px",
            left: Math.round(ol)+"px",
        });

        if (Settings.touch) {
            GUI.updateTouchBoundingBoxes();
        }
    }

    return this;
});



$(function() {
    cwidth = $("canvas").attr("width")*1;
    cheight = $("canvas").attr("height")*1;

    framecounter = 0;

    $(window).bind("focus", function() { windowFocused = true; FPS.reset(); });
    $(window).bind("blur", function() { windowFocused = false; Game.pauseGame(); });
    $(document).bind("visibilitychange", function() {
        if (document.hidden) { windowFocused = false; Game.pauseGame(); }
    });
    windowFocused = true;
    
    $("#dbg").text("loading...");
    Resources.load(function() {
        $("#dbg").text("");
        Input.init();
        Game.init();
    });
});
