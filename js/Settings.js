var TeamColors = [
    { name: "Red", hex: "#e74c3c" },
    { name: "Orange", hex: "#e67e22" },
    { name: "Yellow", hex: "#f1c40f" },
    { name: "Green", hex: "#2ecc71" },
    { name: "Blue", hex: "#3498db" },
    { name: "Purple", hex: "#9b59b6" }
];

Settings = new (function() {
    var self = this;

    this.lowPerf = false;
    this.touch = 'ontouchstart' in window;// || !!(navigator.msMaxTouchPoints);
    this.players = 2;
    this.aiPlayers = [false, false, false, false, false, false, false, false];
    this.numPowerups = 8;
    this.ptsToWin = 5;
    this.map = "random";
    this.mode = "classic";
    this.playerTeams = [0, 4, 0, 4, 0, 4, 0, 4];
    this.startingPowerup = "none";
    this.darkMode = false;
    this.sound = true;
    this.keyBindings = [
        [37,40,39],
        [86,66,78],
        [54,55,56],
        [97,98,99],
        [188,190,191],
        [65,83,68],
        [82,84,89],
        [73,79,80]
    ];

    $(function() {
        if (localStorage.settings) {
            $.each(JSON.parse(localStorage.settings), function(i, v) {
                self[i] = v;
            });
        }
        self.applyTheme();
    });

    this.applyTheme = function() {
        document.documentElement.dataset.theme = self.darkMode ? 'dark' : 'light';
    };


    this.save = function() {
        var tmp = {}

        $.each(self, function(i, v) {
            if (i != "save" && i != "processForm" && i != "_keyNames" && i != "getKeyName") tmp[i] = v;
        });

        localStorage.settings = JSON.stringify(tmp);
        GUI.enableTouchInterface (self.touch);
    }

    this.processForm = function() {
        // Legacy form handler; settings are now controlled directly from the menu.
        // Keeping the function stub prevents external callers from breaking.
        return false;
    }

    this.getKeyName = function(keyCode) {
        return self._keyNames[keyCode] || "#"+keyCode;
    }

    this._keyNames = {
        0: "(none)",
        8: "backspace",
        9: "tab",
        13: "enter",
        16: "shift",
        17: "ctrl",
        18: "alt",
        19: "pause",
        20: "caps lock",
        27: "escape",
        32: "space",
        33: "page up",
        34: "page down",
        35: "end",
        36: "home",
        37: "left",
        38: "up",
        39: "right",
        40: "down",
        45: "insert",
        46: "delete",
        48: "0",
        49: "1",
        50: "2",
        51: "3",
        52: "4",
        53: "5",
        54: "6",
        55: "7",
        56: "8",
        57: "9",
        59: ";",
        61: "=",
        65: "a",
        66: "b",
        67: "c",
        68: "d",
        69: "e",
        70: "f",
        71: "g",
        72: "h",
        73: "i",
        74: "j",
        75: "k",
        76: "l",
        77: "m",
        78: "n",
        79: "o",
        80: "p",
        81: "q",
        82: "r",
        83: "s",
        84: "t",
        85: "u",
        86: "v",
        87: "w",
        88: "x",
        89: "y",
        90: "z",
        96: "num 0",
        97: "num 1",
        98: "num 2",
        99: "num 3",
        100: "num 4",
        101: "num 5",
        102: "num 6",
        103: "num 7",
        104: "num 8",
        105: "num 9",
        106: "num *",
        107: "num +",
        109: "num -",
        110: "num .",
        111: "num /",
        112: "f1",
        113: "f2",
        114: "f3",
        115: "f4",
        116: "f5",
        117: "f6",
        118: "f7",
        119: "f8",
        120: "f9",
        121: "f10",
        122: "f11",
        123: "f12",
        161: "!",
        162: "\"",
        166: "&",
        168: "(",
        169: ")",
        173: "-",
        186: ";",
        187: "=",
        188: ",",
        189: "-",
        190: ".",
        191: "/",
        192: "`",
        219: "[",
        220: "\\",
        221: "]",
        222: "'",
    }
})();