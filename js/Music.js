Music = new (function() {
    var self = this;

    var audio = null;
    var src = 'sounds/neon-arcade.m4a';
    var volume = 0.5;

    function getAudio() {
        if (!audio) {
            audio = new Audio(src);
            audio.loop = true;
            audio.volume = volume;
        }
        return audio;
    }

    this.play = function() {
        var a = getAudio();
        // play() returns a promise; ignore rejections (autoplay policies,
        // headless browsers, missing codec) so the game never breaks.
        var p = a.play();
        if (p && p.catch) p.catch(function() {});
    };

    this.pause = function() {
        if (audio) audio.pause();
    };

    this.resume = function() {
        if (audio) this.play();
    };

    this.stop = function() {
        if (!audio) return;
        audio.pause();
        audio.currentTime = 0;
    };
})();
