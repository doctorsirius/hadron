"""Serve a private one-piece torrent locally and verify Hadron's downloaded file."""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import socketserver
import struct
import subprocess
import sys
import tempfile
import threading


def encode(value):
    if isinstance(value, bytes):
        return str(len(value)).encode() + b":" + value
    if isinstance(value, int):
        return b"i%de" % value
    return b"d" + b"".join(encode(k) + encode(value[k]) for k in sorted(value)) + b"e"


def run(executable, root):
    data = bytes(range(251)) * 3000
    name = "hadron-test.bin"
    info = {b"length": len(data), b"name": name.encode(), b"piece length": 1048576,
            b"pieces": hashlib.sha1(data).digest(), b"private": 1}
    info_hash = hashlib.sha1(encode(info)).digest()
    header = b"\x13BitTorrent protocol"
    sent = threading.Event()

    class Peer(socketserver.StreamRequestHandler):
        def message(self, kind, body=b""):
            self.wfile.write(struct.pack(">IB", 1 + len(body), kind) + body)

        def handle(self):
            self.connection.settimeout(30)
            hello = self.rfile.read(68)
            if hello[:20] != header or hello[28:48] != info_hash:
                return
            self.wfile.write(header + bytes(8) + info_hash + b"-HD0001-123456789012")
            self.message(5, b"\x80")  # Bitfield: piece zero is available.
            while length := self.rfile.read(4):
                size, = struct.unpack(">I", length)
                if size == 0:
                    continue
                if size > 65536:
                    return
                message = self.rfile.read(size)
                if len(message) != size:
                    return
                if message[0] == 2:  # Interested
                    self.message(1)  # Unchoke
                elif message[0] == 6 and size == 13:
                    index, offset, count = struct.unpack(">III", message[1:])
                    if index or not 0 < count <= 16384 or offset + count > len(data):
                        return
                    self.message(7, message[1:9] + data[offset:offset + count])
                    sent.set()

    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), Peer) as seed:
        seed.daemon_threads = True
        address = socket.inet_aton("127.0.0.1") + struct.pack(">H", seed.server_address[1])

        class Tracker(BaseHTTPRequestHandler):
            def do_GET(self):
                body = encode({b"interval": 5, b"peers": address})
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        with ThreadingHTTPServer(("127.0.0.1", 0), Tracker) as tracker:
            for server in (seed, tracker):
                threading.Thread(target=server.serve_forever, daemon=True).start()
            torrent = root / "test.torrent"
            url = f"http://127.0.0.1:{tracker.server_port}/announce"
            torrent.write_bytes(encode({b"announce": url.encode(), b"info": info}))
            destination = root / "download"
            subprocess.run([executable, str(torrent), "--destino", str(destination)],
                           check=True, timeout=120)
            actual = (destination / name).read_bytes()
            assert sent.is_set() and actual == data, "Transfer verification failed"
            print(f"Verified {len(actual)} bytes. SHA-256 {hashlib.sha256(actual).hexdigest()}")
            tracker.shutdown()
            seed.shutdown()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        run(str(Path(sys.argv[1]).resolve()), Path(directory))
