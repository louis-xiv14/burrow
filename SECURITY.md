# Security

Burrow runs a small server on `127.0.0.1` that receives Claude Code hook events. Every request needs a random local token (kept in `~/.burrow/config.json`, mode 600); the server checks the Host header and WebSocket origins, caps request sizes, and serves its pages with a strict Content-Security-Policy. Permission requests are never answered automatically: if nobody clicks, Claude Code shows its own prompt.

Please report a vulnerability privately through GitHub's "Report a vulnerability" button on this repository rather than in a public issue.
