"""Startup behavior of the command line (contracts/cli.md)."""

import socket

from chiaro import cli


def test_plain_chiaro_starts_the_dashboard(monkeypatch, tmp_path):
    seen = {}
    monkeypatch.setattr(cli, "cmd_serve", lambda args, data_dir: seen.update(vars(args)) or 0)
    assert cli.main(["--data-dir", str(tmp_path)]) == 0
    assert seen["command"] == "serve" and seen["port"] == 8765 and not seen["no_open"]


def test_busy_port_is_reported(tmp_path, capsys):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        sock.listen()
        port = sock.getsockname()[1]
        code = cli.main(["--data-dir", str(tmp_path), "serve", "--no-open", "--port", str(port)])
    assert code == 2
    assert "in use by another program" in capsys.readouterr().err


def test_port_check_sees_listeners_but_not_a_just_stopped_server():
    import socket

    from chiaro.cli import _port_free

    with socket.socket() as srv:
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind(("127.0.0.1", 0))
        srv.listen()
        port = srv.getsockname()[1]
        assert not _port_free("127.0.0.1", port)
        # Leave a connection behind so the port has TIME_WAIT state, then stop listening.
        cli = socket.create_connection(("127.0.0.1", port))
        conn, _ = srv.accept()
        conn.close()
        cli.close()
    assert _port_free("127.0.0.1", port)
