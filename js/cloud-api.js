(function() {
    var base = window.CONTRAILS_API_ORIGIN || '';
    var sessionKey = 'contrails.cloudSession';

    window.ContrailsApi = {
        isCloud: !!base,
        request: function(options) {
            if (!base) return $.ajax(options);

            var path = options.url;
            var token = sessionStorage.getItem(sessionKey);
            var headers = token ? { Authorization: 'Bearer ' + token } : {};
            var request = $.ajax($.extend({}, options, {
                url: base + path,
                headers: headers,
                dataType: 'json',
            }));

            if (path === '/api/login' || path === '/api/register') {
                request.done(function(response) {
                    if (response.token) sessionStorage.setItem(sessionKey, response.token);
                });
            } else if (path === '/api/logout') {
                request.done(function() { sessionStorage.removeItem(sessionKey); });
            } else if (path === '/api/me') {
                request.done(function(response) {
                    if (!response.loggedIn) sessionStorage.removeItem(sessionKey);
                });
            }
            return request;
        },
    };
})();
