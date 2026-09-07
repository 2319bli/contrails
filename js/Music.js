Music = new (function() {
    var self = this;

    var tracks = {
        menu: { src: 'sounds/quiet-menu.mp3', volume: 0.5 },
        game: { src: 'sounds/neon-arcade.m4a', volume: 0.5 }
    };

    var audios = {};
    var mode = null; // 'menu', 'game' or null (silent)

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

    function tryPlay(key) {
        if (!soundEnabled()) return;
        // play() returns a promise; ignore rejections (autoplay policies,
        // headless browsers, missing codec) so the game never breaks.
        var p = getAudio(key).play();
        if (p && p.catch) p.catch(function() {});
    }

    // Browsers block audio before the first user gesture, so retry then.
    function unlock() {
        if (mode) tryPlay(mode);
    }
    document.addEventListener('pointerdown', unlock);
    document.addEventListener('keydown', unlock);

    // Switch the current track ('menu', 'game' or null to stop all music).
    this.setMode = function(newMode) {
        if (mode === newMode) return;
        if (mode && audios[mode]) {
            audios[mode].pause();
            audios[mode].currentTime = 0;
        }
        mode = newMode;
        if (mode) tryPlay(mode);
    };

    this.pause = function() {
        if (mode && audios[mode]) audios[mode].pause();
    };

    this.resume = function() {
        if (mode) tryPlay(mode);
    };

    // Called when the sound setting is toggled: silence or restore the music.
    this.applySettings = function() {
        if (soundEnabled()) {
            if (mode) tryPlay(mode);
        } else if (mode && audios[mode]) {
            audios[mode].pause();
        }
    };
})();
