"""UI route registration."""

from flask import send_from_directory


def register_ui_routes(app, static_dir):
    @app.route("/")
    def index():
        return send_from_directory(static_dir, "index.html")
