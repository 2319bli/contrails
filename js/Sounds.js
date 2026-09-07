Sounds = new (function() {
    var self = this;

    // Volumes follow the guidance in sounds/SFX-README.txt:
    // bullet and dig sit lower beneath the music, bomb is the biggest impact.
    var defs = {
        bullet:     { src: 'sounds/bullet.wav',       volume: 0.35 },
        dig:        { src: 'sounds/dig.wav',          volume: 0.4 },
        bomb:       { src: 'sounds/bomb.wav',         volume: 0.9 },
        death:      { src: 'sounds/on_death.wav',     volume: 0.8 },
        endOfRound: { src: 'sounds/end_of_round.wav', volume: 0.8 }
    };

    var bases = {};

    this.play = function(name) {
        if (typeof Settings != "undefined" && !Settings.sound) return;

        var def = defs[name];
        if (!def) return;

        var base = bases[name];
        if (!base) {
            base = new Audio(def.src);
            base.volume = def.volume;
            bases[name] = base;
        }

        // If the effect is already playing, clone the element so
        // overlapping hits (e.g. rapid shots) all make a sound.
        var a = (base.paused || base.ended) ? base : base.cloneNode();
        a.currentTime = 0;
        var p = a.play();
        if (p && p.catch) p.catch(function() {});
    };
})();
