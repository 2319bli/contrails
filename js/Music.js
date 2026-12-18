Music = new (function() {
    var self = this;

    var tracks = {
        menu: { src: 'sounds/quiet-menu.mp3', volume: 0.5 },
        game: { src: 'sounds/neon-arcade.m4a', volume: 0.5 }
    };

    var audios = {};
    var mode = null; // 'menu', 'game' or null (silent)
    var paused = false;

    function getAudio(key) {
        if (!audios[key]) {
            var a = new Audio(tracks[key].src);
            a.loop = true;
            a.volume = tracks[key].volume;
            audios[key] = a;
        }
        return audios[key];
    }

    function soundEnabled() {
        return typeof Settings == "undefined" || Settings.sound;
    }

    function tryPlay() {
        if (!mode || paused || !soundEnabled()) return;
        // play() returns a promise; ignore rejections (autoplay policies,
        // headless browsers, missing codec) so the game never breaks.
        var p = getAudio(mode).play();
        if (p && p.catch) p.catch(function() {});
    }

    // Browsers block audio before the first user gesture, so retry then.
    document.addEventListener('pointerdown', tryPlay);
    document.addEventListener('keydown', tryPlay);

    // Switch the current track ('menu', 'game' or null to stop all music).
    this.setMode = function(newMode) {
        if (mode === newMode) return;
        if (mode && audios[mode]) {
            audios[mode].pause();
            audios[mode].currentTime = 0;
        }
        mode = newMode;
        paused = false;
        tryPlay();
    };

    this.pause = function() {
        paused = true;
        if (mode && audios[mode]) audios[mode].pause();
    };

    this.resume = function() {
        paused = false;
        tryPlay();
    };

    // Called when the sound setting is toggled: silence or restore the music.
    this.applySettings = function() {
        if (soundEnabled()) {
            tryPlay();
        } else if (mode && audios[mode]) {
            audios[mode].pause();
        }
    };
})();
