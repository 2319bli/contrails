$(function() {
    if (window.disableAuth) return;

    var $link = $('#authLink');
    if (!$link.length) return;

    function updateLink(username) {
        if (username) {
            $link.text('Account (' + username + ')');
        } else {
            $link.text('Log in');
        }
    }

    ContrailsApi.request({ type: 'GET', url: '/api/me' })
        .done(function(res) {
            updateLink(res.loggedIn ? res.user.username : null);
        })
        .fail(function() {
            updateLink(null);
        });
});
