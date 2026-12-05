"""Download a private torrent from a local seed and compare its contents."""
import hashlib
import http.server
from pathlib import Path
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time

import libtorrent as lt


def run(executable, root):
    seed = lt.session({
        "listen_interfaces": "127.0.0.1:0",
        "enable_dht": False, "enable_lsd": False,
        "enable_upnp": False, "enable_natpmp": False,
        "allow_multiple_connections_per_ip": True,
    })
    port = seed.listen_port()
    assert port, "Seed did not open a port"

    class Tracker(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            peer = socket.inet_aton("127.0.0.1") + struct.pack("!H", port)
            body = lt.bencode({b"interval": 5, b"peers": peer})
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Tracker) as tracker:
        threading.Thread(target=tracker.serve_forever, daemon=True).start()
        source = root / "seed"
        source.mkdir()
        payload = bytes(range(251)) * 3000
        filename = "hadron-test.bin"
        (source / filename).write_bytes(payload)
        files = lt.file_storage()
        files.add_file(filename, len(payload))
        torrent = lt.create_torrent(files, 16384, flags=lt.create_torrent.v1_only)
        torrent.set_priv(True)
        torrent.add_tracker(f"http://127.0.0.1:{tracker.server_port}/announce")
        lt.set_piece_hashes(torrent, str(source))
        metadata = root / "test.torrent"
        metadata.write_bytes(lt.bencode(torrent.generate()))
        handle = seed.add_torrent({"ti": lt.torrent_info(str(metadata)), "save_path": str(source)})
        for _ in range(100):
            if handle.is_seed():
                break
            time.sleep(0.1)
        assert handle.is_seed(), "Seed failed to verify fixture"
        destination = root / "download"
        subprocess.run([executable, str(metadata), "--destino", str(destination)],
                       check=True, timeout=120)
        actual = (destination / filename).read_bytes()
        assert actual == payload, "Downloaded bytes differ"
        print(f"Verified {len(actual)} bytes. SHA-256 {hashlib.sha256(actual).hexdigest()}")
        tracker.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(str(Path(sys.argv[1]).resolve()), Path(directory))
