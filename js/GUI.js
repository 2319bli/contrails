GUI = new (function() {
    var self = this;
    this.touches = [];
    this.touchBoxes = [];

    this.initGameGUI = function() {

        for (var i = 0; i < 8; i++) {
            $('.player.p'+i)
                .css('backgroundColor', Worm.colors[i])
                .html('<img src="img/pu_bomb.png" class="powerup"><div class="content"><div class="name">Player '+(i+1)+'</div><div class="score">0</div></div>');
                //<div class="energy"><i></i></div>\

            $('.panel.p'+i).css('backgroundColor', Worm.colors[i]);
        }

        $(".sidebar .exit").click(function() {
            Game.quitGame();
            return false;
        });

        this.initTouchPanels();
    }


    
    this.initMenu = function() {

        setInterval(function() {
            $(".menu h1 b").each(function() {
                this.className = "c"+Math.floor(Math.random() * 9 + 1);
            });
        }, 2000);

        $(".menu a.start").click(function() {
            if ($(this).hasClass('disabled')) return false;
            //Settings.processForm();
            Game.startGame();
            return false;
        });

        if (window.location.href.match(/\?.*iframe/i)) {
            $(".menu").append('<a class="popout" href="index.html" target="_blank">Pop out <img src="img/icon_new_window.png"></a>');
            $(".menu .about a").attr("target", "_blank");
        }

        function updatePlayerBoxes (numPlayers) {
            $(".menu .numBox").removeClass("active");
            $(".menu .keys").removeClass("active");
            $(".menu .numBox").eq(numPlayers - 1).addClass("active").prevAll(".numBox").addClass("active");
            $(".menu .keys").eq(numPlayers - 1).addClass("active").prevAll(".keys").addClass("active");
            updateAIState();
            renderTeamBoxes();
        }

        updatePlayerBoxes (Settings.players);

        $(".menu .numBox").eq(Settings.players - 1).addClass("active").prevAll(".numBox").addClass("active");

        function updateAIState() {
            $(".menu .aiBox").each(function() {
                var player = $(this).data("player") * 1;
                var enabled = player < Settings.players;
                var on = !!(Settings.aiPlayers && Settings.aiPlayers[player]);
                $(this).toggleClass("inactive", !enabled);
                $(this).toggleClass("active", enabled && on);
                $(this).text(enabled ? (on ? "AI on" : "AI off") : "AI off");
                $(".menu .keys.c" + (player + 1)).toggleClass("ai", on);
            });
        }

        updateAIState();

        $(".menu .aiBox").click(function() {
            if ($(this).hasClass("inactive")) return false;
            var player = $(this).data("player") * 1;
            if (!Settings.aiPlayers) Settings.aiPlayers = [false, false, false, false, false, false, false, false];
            Settings.aiPlayers[player] = !Settings.aiPlayers[player];
            Settings.save();
            updateAIState();
            return false;
        });

        $(".menu .numBox").click(function() {
            Settings.players = Math.max(2, $(this).text() * 1);
            Settings.save();
            updatePlayerBoxes (Settings.players);
        });

        function bindKey (keyCode) {
            if (keyCode == 27) {
                $(".key.focused").removeClass("focused");
            }
            else if (keyCode == 8) {
                keyCode = 0;
            }

            var player = $(".key.focused").parent().index() - 2; // account for <label> and .labels siblings
            var keyNum = $(".key.focused").index();

            $(".menu .keys").eq(player).find(".key").eq(keyNum).html(Settings.getKeyName(keyCode)).removeClass("focused").next(".key").addClass("focused");
            Settings.keyBindings[player][keyNum] = keyCode;
            Settings.save();
        }

        $(".menu .keys").each(function( playerNum ) {
            $(this).find(".key").each(function(keyNum) {
                $(this).html( Settings.getKeyName( Settings.keyBindings[playerNum][keyNum] ) );
            });
        });

        $(".menu .key").click(function() {
            $(".key.focused").removeClass("focused");
            $(this).addClass("focused");
        });

        $(window).bind("keydown", function(e) {
            if (Game.state != "menu") return;

            if ($(".key.focused").size()) {
                bindKey(e.keyCode);
                return false;
            }
            else if (e.keyCode == 32) {
                if (!$(".menu a.start").hasClass('disabled')) Game.startGame();
            }
        });

        $(window).bind("mousedown", function(e) {
            if (Game.state != "menu") return;

            if ($(".key.focused").size()) {
                $(".key.focused").removeClass("focused");
            }
        });

        $(window).bind("keyup", function(e) {
            if (Game.state == "menu" && $(".key.focused").size()) return false;
        });

        $(".menu .checkbox").each(function() {
            if(Settings[$(this).data("option")]) $(this).addClass("active");
        });

        $(".menu .checkbox").click(function() {
            $(this).toggleClass("active");
            Settings[$(this).data("option")] = $(this).hasClass("active");
            Settings.save();
            if ($(this).data("option") === "darkMode") Settings.applyTheme();
            if ($(this).data("option") === "sound") Music.applySettings();
            return false;
        });

        $(".menu .radios").each(function() {
            var val = Settings[$(this).data("option")];

            $(this).find("> *").each(function() {
                if ($(this).data("value") == val) $(this).addClass("active");
            });
        });

        $(".menu .radios > *").click(function() {
            $(this).parent().find(">*").removeClass("active");
            $(this).addClass("active");
            var val = $(this).data("value");
            var option = $(this).parent().data("option");
            // Map values must stay strings so custom-map detection works reliably.
            if (option === "map") val = String(val);
            Settings[option] = val;
            Settings.save();
            if (option === "map") {
                setMapQuery();
                self.onMapOptionChanged(val);
            }
            if (option === "mode") updateTeamSelectionVisibility();
            return false;
        });

        function updateTeamSelectionVisibility() {
            $(".menu .teamSelection").toggle(Settings.mode === "team");
            renderTeamBoxes();
        }

        function renderTeamBoxes() {
            $(".menu .teamBox").each(function() {
                var player = $(this).data("player") * 1;
                var active = player < Settings.players;
                $(this).toggleClass("active", active);
                var team = Settings.playerTeams[player] % TeamColors.length;
                $(this).find(".ring").css({ borderColor: TeamColors[team].hex });
            });
            validateTeams();
        }

        function validateTeams() {
            var $start = $(".menu a.start");
            var $error = $(".menu .teamError");
            if (Settings.mode === "team") {
                var teams = [];
                for (var i = 0; i < Settings.players; i++) {
                    teams.push(Settings.playerTeams[i] % TeamColors.length);
                }
                var distinct = [];
                for (var i = 0; i < teams.length; i++) {
                    if (distinct.indexOf(teams[i]) === -1) distinct.push(teams[i]);
                }
                if (distinct.length < 2) {
                    $start.addClass("disabled");
                    $error.text("Team mode needs at least two different teams.");
                    return;
                }
            }
            $start.toggleClass('disabled', Settings.map === 'custom' && !GameMap.localMap);
            $error.text("");
        }
        self.validateTeams = validateTeams;

        $(".menu .teamBox").click(function() {
            var player = $(this).data("player") * 1;
            if (player >= Settings.players) return false;
            Settings.playerTeams[player] = (Settings.playerTeams[player] + 1) % TeamColors.length;
            Settings.save();
            renderTeamBoxes();
            return false;
        });

        updateTeamSelectionVisibility();

        function setMapQuery(publicId) {
            var url = new URL(window.location.href);
            if (publicId) url.searchParams.set('map', publicId);
            else if (url.searchParams.has('map')) url.searchParams.delete('map');
            else return;
            history.replaceState(history.state, '', url);
        }

        var $localMapFile = $(".localMapFile");
        $(".loadLocalMap").on('click', function() { $localMapFile.click(); });
        $localMapFile.on('change', async function() {
            var file = this.files[0];
            if (!file) return;
            var $error = $(".customMapInput .error");
            try {
                if (file.size > 1024 * 1024) throw new Error('Choose a map file under 1 MB');
                var map = JSON.parse(await file.text());
                if (map?.app !== 'contrails-map' || map.version !== 1 ||
                    typeof map.image !== 'string' || !map.image.startsWith('data:image/png;base64,') ||
                    !Array.isArray(map.spawns) || map.spawns.length !== 8 ||
                    !map.spawns.every(point => point && Number.isFinite(point.cx) && Number.isFinite(point.cy) &&
                        point.cx >= 0 && point.cx < cwidth && point.cy >= 0 && point.cy < cheight &&
                        Number.isFinite(point.angle ?? 0))) {
                    throw new Error('Choose a Contrails map file with eight valid spawn points');
                }
                var image = new Image();
                image.src = map.image;
                await image.decode();
                if (image.naturalWidth !== cwidth || image.naturalHeight !== cheight) {
                    throw new Error('The map must be 1000 by 720 pixels');
                }
                if (this.files[0] !== file) return;
                GameMap.localMap = map;
                Settings.map = 'custom';
                Settings.save();
                setMapQuery();
                $error.text('');
                self.onMapOptionChanged(Settings.map);
            } catch (error) {
                if (this.files[0] !== file) return;
                $localMapFile.val('');
                $error.text(error instanceof SyntaxError ? 'Choose a Contrails map file' : error.message);
            }
        });
        self.onMapOptionChanged(Settings.map);

        $(".menu .loadCustomMap").click(function() {
            var hex = $(".menu .customMapId").val().replace(/[^0-9a-fA-F]/g, '');
            if (hex.length !== 7) {
                $(".menu .customMapInput .error").text('Enter a 7-digit hex code');
                return false;
            }
            ContrailsApi.request({
                type: 'GET',
                url: '/api/maps/' + hex.toUpperCase()
            }).done(function(res) {
                Settings.map = 'custom:' + res.publicId;
                Settings.save();
                setMapQuery(res.publicId);
                validateTeams();
                $(".menu .customMapInput .error").text('');
                $(".menu .customMapPreview").attr('src', res.image).show();
                $(".menu .customMapName").text(res.name || 'Custom map');
                $(".menu .customMapAuthor").text('by ' + (res.author || 'Unknown'));
                $(".menu .customMapMeta").css('display', 'flex');
            }).fail(function() {
                $(".menu .customMapInput .error").text('Map not found');
                $(".menu .customMapPreview").hide();
                $(".menu .customMapMeta").hide();
            });
            return false;
        });

        var sharedMap = new URLSearchParams(window.location.search).get('map');
        var mapHex = /^[0-9a-f]{7}$/i.test(sharedMap || '') ? sharedMap.toUpperCase() : null;

        // The shared link takes precedence over the last map played on this browser.
        if (!mapHex && typeof Settings.map === 'string' && Settings.map.indexOf('custom:') === 0) {
            var hex = Settings.map.split(':')[1];
            $(".menu .radios > [data-value=custom]").addClass("active");
            $(".menu .customMapId").val(hex);
            $(".menu .customMapInput").show();
            ContrailsApi.request({
                type: 'GET',
                url: '/api/maps/' + hex.toUpperCase()
            }).done(function(res) {
                $(".menu .customMapPreview").attr('src', res.image).show();
                $(".menu .customMapName").text(res.name || 'Custom map');
                $(".menu .customMapAuthor").text('by ' + (res.author || 'Unknown'));
                $(".menu .customMapMeta").css('display', 'flex');
            });
        }

        // Allow linking directly to a custom map via ?map=PUBLICID (e.g. from Browse maps).
        if (mapHex) {
            Settings.map = 'custom:' + mapHex;
            Settings.save();
            validateTeams();
            $('.menu .radios[data-option="map"] > .active').removeClass("active");
            $(".menu .radios > [data-value=custom]").addClass("active");
            $(".menu .customMapInput").show();
            $(".menu .customMapId").val(mapHex);
            ContrailsApi.request({
                type: 'GET',
                url: '/api/maps/' + mapHex
            }).done(function(res) {
                $(".menu .customMapPreview").attr('src', res.image).show();
                $(".menu .customMapName").text(res.name || 'Custom map');
                $(".menu .customMapAuthor").text('by ' + (res.author || 'Unknown'));
                $(".menu .customMapMeta").css('display', 'flex');
            });
        }
    }

    this.onMapOptionChanged = function(value) {
        if (value === 'custom') {
            $(".menu .customMapInput").show();
            var local = GameMap.localMap;
            if (local) {
                $(".menu .customMapPreview").attr('src', local.image).show();
                $(".menu .customMapName").text(typeof local.name === 'string' && local.name ? local.name : 'Custom map');
                $(".menu .customMapAuthor").empty();
                $(".menu .customMapMeta").css('display', 'flex');
            } else {
                $(".menu .customMapPreview, .menu .customMapMeta").hide();
            }
        } else {
            $(".menu .customMapInput").hide();
            $(".menu .customMapPreview").hide();
            $(".menu .customMapMeta").hide();
        }
        self.validateTeams();
    }



    this.initTouchPanels = function() {
        
        var ontouch = function(e) {
            if (Game.state == "menu") return;
            self.touches = e.originalEvent.touches;
        }

        $(document).bind("touchstart", ontouch)
            .bind("touchend", ontouch)
            .bind("touchcancel", ontouch)
            .bind("touchleave", ontouch)
            .bind("touchmove", function(e) {
                if (Game.state == "menu") return;
                self.touches = e.originalEvent.touches;

                e.preventDefault();
            });
    }



    this.updateTouchBoundingBoxes = function() {

        self.touchBoxes = [];

        function whichToNum(which) {
            if (which == "left") return 0;
            if (which == "right") return 100;
            return 200;
        }
        
        $(".touchButton:visible").each(function() {
            self.touchBoxes.push( { rect: this.getBoundingClientRect(), player: $(this).data("player") * 1, which: whichToNum( $(this).data("which") ) } );
        });
    }



    this.processTouches = function() {
        
        var touched = {};

        var tb, tx, ty, i, j;
        for (j = 0; j < self.touches.length; j++) {
            tx = self.touches[j].clientX;
            ty = self.touches[j].clientY;

            for (i = 0; i < self.touchBoxes.length; i++) {
                tb = self.touchBoxes[i];
                
                if (tx >= tb.rect.left && tx < tb.rect.right && ty >= tb.rect.top && ty < tb.rect.bottom) touched[1000+tb.player+tb.which] = true;
            }
        }

        //if (self.touches.length) console.log(self.touches[0].clientX, self.touches[0].clientY, self.touchBoxes[0].left, self.touchBoxes[0].right);
        var keynum, p, k;

        for (p = 0; p < Game.numPlayers; p++) {
            for (k = 0; k <= 200; k += 100) {
                keynum = 1000 + p + k;

                if (Input.keysPressed[keynum] != touched[keynum] ) Input.keysChanged[keynum] = true;
                Input.keysPressed[keynum] = touched[keynum] ? true : false;
            }
        }
    }



    this.enableTouchInterface = function(enable) {
        
        if (enable) {
            $("body").addClass("touch");
            $("body > .sidebar").hide();
            $(".touchPanel").show();
            $(".touchPanel.top, .touchPanel.bottom").hide();

            if (Settings.players > 4) $(".touchPanel.bottom").show();
            if (Settings.players > 5) $(".touchPanel.top").show();
            if (Settings.players > 6)
                $(".touchPanel.bottom").addClass("two");
            else
                $(".touchPanel.bottom").removeClass("two");
            if (Settings.players > 7)
                $(".touchPanel.top").addClass("two");
            else
                $(".touchPanel.top").removeClass("two");

            Game.onResize();
        }
        else {
            $("body").removeClass("touch");
            $(".touchPanel").hide();
            $("body > .sidebar").show();
        }
    }



    this.showEndRoundPopup = function() {
                
        var playerAlive = -1;
        for (var i = 0; i < Game.numPlayers; i++) if (Game.players[i].alive) { playerAlive = i; break; }

        $(".game").append('\
        <div class="notification clickable">\
            <p class="playerName"></p>\
            <p class="close">Click or press SPACE to continue</p>\
        </div>\
        ');

        $(".notification .playerName").text("Round over");

        $(".notification.clickable").bind("click touchstart", function(e) {
            self.closeEndRoundPopup();
            Game.startRound();
            e.preventDefault();
            return false;
        });

        $(".game").append('<div class="statsPopup">\
            <div class="stats"></div>\
        </div>');

        if (playerAlive != -1) Game.addDeadPlayer(playerAlive);

        var places = [];
        var place = 1;
        var lastDeathTime = 0;
        for (var i = Game.playersDead.length - 1; i >= 0; i--) {
            if (i == Game.playersDead.length - 1)
                places.push( { player: Game.playersDead[i].player, place: 1 } );
            else if (i == Game.playersDead.length - 2 && playerAlive == -1) // needed because lastAlive timeout is > 50
                places.push( { player: Game.playersDead[i].player, place: 1 } );
            else if (Math.abs(Game.playersDead[i].time - lastDeathTime) > 50)
                places.push( { player: Game.playersDead[i].player, place: places[places.length - 1].place + 1 } );
            else
                places.push( { player: Game.playersDead[i].player, place: places[places.length - 1].place } );

            lastDeathTime = Game.playersDead[i].time;
        }

        if (places.length === 0) {
            // All players died at the exact same moment; award no points.
            Game.updateScores();
            return;
        }

        if (Game.teamMode) {
            // In team mode the surviving team (if any) wins the round.
            var winningTeam = null;
            if (playerAlive != -1) {
                winningTeam = Game.players[playerAlive].team;
            }

            var prevTeamScores = [];
            for (var i = 0; i < TeamColors.length; i++) prevTeamScores.push(0);
            for (var i = 0; i < Game.numPlayers; i++) {
                prevTeamScores[Game.players[i].team] = Math.max(prevTeamScores[Game.players[i].team], Game.players[i].score);
            }

            if (winningTeam !== null) {
                for (var i = 0; i < Game.numPlayers; i++) {
                    if (Game.players[i].team === winningTeam) {
                        Game.players[i].score = Math.min(Settings.ptsToWin, Game.players[i].score + 1);
                    }
                }
            }

            var teamScores = [];
            for (var i = 0; i < TeamColors.length; i++) teamScores.push(0);
            for (var i = 0; i < Game.numPlayers; i++) {
                teamScores[Game.players[i].team] = Math.max(teamScores[Game.players[i].team], Game.players[i].score);
            }

            function formatTeamScore(score, delta) {
                var prefix = delta >= 0 ? '+' : '';
                var suffix = score == 1 ? 'pt' : 'pts';
                return '<b class="dif">'+prefix+delta+'</b> <small> = </small> <b>'+score+'</b> <small>'+suffix+'</small>';
            }

            // Build a list of active teams ordered by score, but put the round
            // winner at the top regardless of its overall score.
            var activeTeams = [];
            for (var t = 0; t < TeamColors.length; t++) {
                if (Game._teamHasPlayers(t)) activeTeams.push(t);
            }
            activeTeams.sort(function(a, b) {
                if (a === winningTeam) return -1;
                if (b === winningTeam) return 1;
                return teamScores[b] - teamScores[a];
            });

            var place = 1;
            for (var i = 0; i < activeTeams.length; i++) {
                var t = activeTeams[i];
                if (i > 0 && teamScores[t] < teamScores[activeTeams[i - 1]]) place++;
                // The round winner always occupies 1st place; everyone else
                // follows from 2nd onward, with ties sharing a place.
                var rowPlace;
                if (winningTeam !== null && i === 0) {
                    rowPlace = 1;
                } else {
                    rowPlace = Math.max(2, place);
                }
                var color = TeamColors[t].hex;
                var delta = teamScores[t] - prevTeamScores[t];
                $(".stats").append('<div class="row team'+t+'"><span class="place">'+self._formatPlace(rowPlace)+'</span> '
                    +'<span class="pl" style="color:'+color+'">'+TeamColors[t].name+'</span> '
                    +'<div class="gauge"><b style="width: '+Math.max(2, teamScores[t] / Settings.ptsToWin * 100)+'%; background:'+color+';"></b></div> '
                    +'<span class="score">'+formatTeamScore(teamScores[t], delta)+'</span></div>');
            }

            Game.updateScores();
            return;
        }

        places = self._addScoringToPlaces (places, playerAlive == -1);

        function formatPoints(pts, currentScore) {
            var prefix = pts >= 0 ? '+' : '';
            var score = Math.max(0, currentScore + pts);
            var suffix = score == 1 ? 'pt' : 'pts';

            return '<b class="dif">'+prefix+pts+'</b> <small> = </small> <b>'+score+'</b> <small>'+suffix+'</small>';
        }

        for (var i = 0; i < places.length; i++) {
            $(".stats").append('<div class="row"><span class="place">'+self._formatPlace(places[i].place)+'</span> '
                +'<span class="pl c'+(places[i].player + 1)+'">Player '+(places[i].player + 1)+'</span> '
                +'<div class="gauge"><b class="b'+(places[i].player + 1)+'" data-score="'+Game.players[places[i].player].score+'" data-pts="'+places[i].points+'"></b></div> '
                +'<span class="score">'+formatPoints(places[i].points, Game.players[places[i].player].score)+'</span></div>');

            Game.players[places[i].player].score = Math.min(Settings.ptsToWin, Math.max(0, Game.players[places[i].player].score + places[i].points));
        }

        Game.updateScores();

        $(".stats .gauge b").each(function(i) {
            var from = Math.max(2, $(this).data("score") / Settings.ptsToWin * 100)+"%";
            var to = Math.max(2, ($(this).data("score") * 1 + $(this).data("pts")) / Settings.ptsToWin * 100)+"%";
            $(this).css("width", from).delay(800).animate({"width": to }, 800);
        });

        if(Settings.touch) {
            $("body").append('<div class="exitTouch">Exit to menu</div>');

            $(".exitTouch").click(function() {
                Game.quitGame();
                return false;
            });
        }
    }



    this.closeEndRoundPopup = function() {
        $(".notification, .exitTouch, .statsPopup").remove();
    }



    this.showPausePopup = function() {
        $(".game").append('<div class="pausePopup">\
            <div class="pauseTitle">Paused</div>\
            <a href="#" class="resume">Resume</a>\
            <a href="#" class="quit">Quit to menu</a>\
            <p class="hint">Press ESC to resume</p>\
        </div>');

        $(".pausePopup .resume").bind("click touchstart", function(e) {
            Game.resumeGame();
            e.preventDefault();
            return false;
        });

        $(".pausePopup .quit").bind("click touchstart", function(e) {
            Game.quitGame();
            e.preventDefault();
            return false;
        });
    }



    this.closePausePopup = function() {
        $(".pausePopup").remove();
    }



    this.showResultsScreen = function() {
        $(".game").append('<div class="resultsPopup">\
            <div class="confetti"></div>\
            <div class="winnerHeader">Winner</div>\
            <div class="winnerName"></div>\
            <div class="stats"></div>\
            <a href="#" class="exit">Exit to menu</a>\
        </div>');

        var confettiColors = ['#666699', '#FFCC00', '#ADC96B', '#81C6DD', '#25a6a8', '#6A6A5A', '#9E3B33', '#E48743', '#E49'];
        var $confetti = $(".resultsPopup .confetti");
        for (var c = 0; c < 60; c++) {
            $confetti.append('<span style="left:'+Math.random()*100+'%; animation-duration:'+(2+Math.random()*3)+'s; animation-delay:'+(Math.random()*3)+'s; background:'+confettiColors[Math.floor(Math.random()*confettiColors.length)]+';"></span>');
        }

        if (Game.teamMode) {
            var teamScores = [];
            for (var i = 0; i < TeamColors.length; i++) teamScores.push(0);
            for (var i = 0; i < Game.numPlayers; i++) {
                teamScores[Game.players[i].team] = Math.max(teamScores[Game.players[i].team], Game.players[i].score);
            }

            var activeTeams = [];
            for (var t = 0; t < TeamColors.length; t++) {
                if (Game._teamHasPlayers(t)) activeTeams.push(t);
            }
            activeTeams.sort(function(a, b) { return teamScores[b] - teamScores[a]; });

            var winningScore = teamScores[activeTeams[0]];
            var winners = activeTeams.filter(function(t) { return teamScores[t] === winningScore; });

            if (winners.length > 1) {
                $(".resultsPopup .winnerHeader").text("Winners");
                var list = [];
                for (var i = 0; i < winners.length; i++) {
                    list.push('<span style="color:'+TeamColors[winners[i]].hex+'">'+TeamColors[winners[i]].name+'</span>');
                }
                $(".resultsPopup .winnerName").addClass("more").append(list.join('<span class="and">AND</span>'));
            }
            else {
                $(".resultsPopup .winnerName").append('<span style="color:'+TeamColors[winners[0]].hex+'">'+TeamColors[winners[0]].name+'</span>');
            }

            // Show all active teams ordered by score, with team colours.
            var place = 1;
            for (var i = 0; i < activeTeams.length; i++) {
                var t = activeTeams[i];
                if (i > 0 && teamScores[t] < teamScores[activeTeams[i - 1]]) place++;
                var color = TeamColors[t].hex;
                $(".resultsPopup .stats").append('<div class="row team'+t+'"><span class="place">'+self._formatPlace(place)+'</span> '
                    +'<span class="pl" style="color:'+color+'">'+TeamColors[t].name+'</span> '
                    +'<div class="gauge"><b style="width: '+Math.max(2, teamScores[t] / Settings.ptsToWin * 100)+'%; background:'+color+';"></b></div> '
                    +'<span class="score"><b>'+teamScores[t]+'</b> '+(teamScores[t] == 1 ? 'pt' : 'pts')+'</span></div>');
            }
        }
        else {
            var players = [];
            for (var i = 0; i < Game.numPlayers; i++) {
                players.push({ number: Game.players[i].number, score: Game.players[i].score });
            }

            players = players.sort(function(a, b) { return b.score - a.score; });

            var place = 0;
            for (var i = 0; i < players.length; i++) {
                if (i == 0 || players[i].score != players[i - 1].score) place++;
                players[i].place = place;
            }

            var first = [];
            for (var i = 0; i < players.length; i++) if (players[i].place == 1) first.push(players[i].number);

            if (first.length > 1) {
                $(".resultsPopup .winnerHeader").text("Winners");
                var list = [];
                for (var i = 0; i < players.length; i++) if (players[i].place == 1) list.push('<span class="c'+(players[i].number+1)+'">Player '+(players[i].number+1)+'</span>');
                $(".resultsPopup .winnerName").addClass("more").append(list.join('<span class="and">AND</span>'));
            }
            else {
                $(".resultsPopup .winnerName").append('<span class="c'+(players[0].number+1)+'">Player '+(players[0].number+1)+'</span>');
            }

            for (var i = 0; i < players.length; i++) {
                $(".resultsPopup .stats").append('<div class="row"><span class="place">'+self._formatPlace(players[i].place)+'</span> '
                    +'<span class="pl c'+(players[i].number + 1)+'">Player '+(players[i].number + 1)+'</span> '
                    +'<div class="gauge"><b class="b'+(players[i].number + 1)+'" style="width: '+Math.max(2, players[i].score / Settings.ptsToWin * 100)+'%"></b></div> '
                    +'<span class="score"><b>'+players[i].score+'</b> '+(players[i].score == 1 ? 'pt' : 'pts')+'</span></div>');
            }
        }

        $(".resultsPopup .exit").bind("click", function() {
            Game.quitGame();
            return false;
        });
    }



    this.closeResultsScreen = function() {
        $(".game .resultsPopup").remove();
    }



    this._addScoringToPlaces = function ( places, draw ) {
        var scoring;

        switch (places[places.length - 1].place + (draw ? 100 : 0)) {
            case 1: scoring = [ 0 ]; break;
            case 2: scoring = [ 1, 0 ]; break;
            case 3: scoring = [ 1, 0, -1 ]; break;
            case 4: scoring = [ 2, 1, 0, -1 ]; break;
            case 5: scoring = [ 2, 1, 0, -1, -2 ]; break;
            case 6: scoring = [ 2, 1, 0, 0, -1, -2 ]; break;
            case 7: scoring = [ 3, 2, 1, 0, 0, -1, -2 ]; break;
            case 8: scoring = [ 3, 2, 1, 0, 0, -1, -2, -3 ]; break;
            //draw
            case 101: scoring = [ 0 ]; break;
            case 102: scoring = [ 1, 0 ]; break;
            case 103: scoring = [ 1, 0, -1 ]; break;
            case 104: scoring = [ 1, 1, 0, -1 ]; break;
            case 105: scoring = [ 1, 1, 0, -1, -2 ]; break;
            case 106: scoring = [ 1, 1, 0, 0, -1, -2 ]; break;
            case 107: scoring = [ 2, 2, 1, 1, 0, -1, -2 ]; break;
            case 108: scoring = [ 2, 2, 1, 1, 0, 0, -1, -2 ]; break;
            default: return places;
        }

        for (var i = 0; i < places.length; i++) {
            places[i].points = scoring[places[i].place - 1];
        }

        return places;
    }


    this._formatPlace = function (place) {
        switch(place) {
            case 1: return "1<small>st</small>";
            case 2: return "2<small>nd</small>";
            case 3: return "3<small>rd</small>";
            case 4: return "4<small>th</small>";
            case 5: return "5<small>th</small>";
            case 6: return "6<small>th</small>";
            case 7: return "7<small>th</small>";
            case 8: return "8<small>th</small>";
        }
    }


    return this;
});
