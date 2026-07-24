// animationframe polyfill

(function() {
    var lastTime = 0;
    var vendors = ['webkit', 'moz'];
    for(var x = 0; x < vendors.length && !window.requestAnimationFrame; ++x) {
        window.requestAnimationFrame = window[vendors[x]+'RequestAnimationFrame'];
        window.cancelAnimationFrame =
          window[vendors[x]+'CancelAnimationFrame'] || window[vendors[x]+'CancelRequestAnimationFrame'];
    }

    if (!window.requestAnimationFrame)
        window.requestAnimationFrame = function(callback, element) {
            var currTime = new Date().getTime();
            var timeToCall = Math.max(0, 16 - (currTime - lastTime));
            var id = window.setTimeout(function() { callback(currTime + timeToCall); },
              timeToCall);
            lastTime = currTime + timeToCall;
            return id;
        };

    if (!window.cancelAnimationFrame)
        window.cancelAnimationFrame = function(id) {
            clearTimeout(id);
        };
}());



// Fisher-Yates Shuffle

Array.prototype.shuffle = function(){
    var counter = this.length, temp, index;

    while (counter > 0) {
        index = (Math.random() * counter--) | 0;

        temp = this[counter];
        this[counter] = this[index];
        this[index] = temp;
    }
};



// basic prototype inheritance

extend = function(child, parent) {
    var F = function() {};
    F.prototype = parent.prototype;
    child.prototype = new F();
    child._superClass = parent.prototype;
    child.prototype.constructor = child;
};



function pow2 (x) { return x*x; }



// html5 canvas warning

$(function() {
    if (!document.createElement("canvas").getContext) {
        $("body").prepend('<div class="nocanvas">Your browser does not support HTML5 canvas. Please upgrade to a modern browser.</div>');
    }
});