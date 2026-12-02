# Ice

The game runs on GitHub Pages. A party host accepts direct WebRTC connections through PeerJS and listens on an HTTPS relay with the same four-character room code. Guests try both paths when needed. The host manages the game rules for everyone in the room.

The relay runs as a separate Worker with a D1 binding named `DB`. Its source is in `relay/worker.mjs`, with the database schema in `relay/migrations/`. When changing the relay, deploy the Worker and its migrations before publishing client code that depends on them. The browser endpoint is configured in `room-relay.js`.
