// PeerJS carries direct connections. Each room also listens for guests over HTTPS.
window.PartyPeer = (() => {
  const hostRetryMs = 4500;
  const roomDiscoveryMs = hostRetryMs * 3;

  class Events {
    constructor() { this.handlers = new Map(); }
    on(event, fn) {
      if (!this.handlers.has(event)) this.handlers.set(event, []);
      this.handlers.get(event).push(fn);
      return this;
    }
    emit(event, value) {
      for (const fn of this.handlers.get(event) || []) fn(value);
    }
  }

  class GuestLink extends Events {
    constructor(owner, target, options) {
      super();
      this.owner = owner;
      this.peer = target;
      this.options = options;
      this.canRelay = target.startsWith(owner.prefix);
      this.open = false;
      this.closed = false;
      this.directFailed = false;
      this.relayFailed = !this.canRelay;
    }
    start() {
      if (this.closed) return;
      this.discoveryDeadline = performance.now() + roomDiscoveryMs;
      if (this.canRelay) this.timer = setTimeout(() => this.tryRelay(), 1400);
      if (this.owner.direct?.open) this.tryDirect();
      else if (this.owner.directUnavailable) this.failDirect();
    }
    tryDirect() {
      if (this.closed || this.acknowledged || this.direct || this.directFailed) return;
      try {
        const direct = this.owner.direct.connect(this.peer, this.options);
        if (!direct) { this.failDirect(); return; }
        this.direct = direct;
        const rtc = direct.peerConnection;
        rtc?.addEventListener("signalingstatechange", () => {
          if (rtc.remoteDescription?.type === "answer") this.hostAnswered = true;
        });
        direct.on("data", data => this.receive(direct, data));
        direct.on("open", () => this.select(direct));
        const lost = () => {
          if (this.closed) return;
          if (this.selected === direct && this.joinRequest && !this.acknowledged && this.canRelay && !this.relayFailed) {
            this.directFailed = true;
            this.tryRelay();
          } else if (this.selected === direct) this.close();
          else this.failDirect();
        };
        direct.on("error", lost);
        direct.on("close", lost);
      } catch { this.failDirect(); }
    }
    failDirect(missing = false) {
      if (this.closed || this.open) return;
      this.directFailed = true;
      this.directMissing ||= missing;
      if (this.canRelay && !this.relayFailed) this.tryRelay();
      this.checkFailed();
    }
    tryRelay() {
      clearTimeout(this.timer);
      if (this.closed || this.acknowledged || this.relay || this.relayFailed) return;
      this.owner.emit("route", "Trying the party relay…");
      const relay = RinkRelay.join(this.peer.slice(this.owner.prefix.length), {id:this.owner.id});
      this.relay = relay;
      relay.ready.then(() => {
        if (this.closed || this.acknowledged) { relay.close(); return; }
        const connection = relay.connection;
        connection.on("data", data => this.receive(connection, data));
        connection.on("close", () => {
          if (this.closed || this.selected !== connection) return;
          this.relayFailed = true;
          if (this.acknowledged || this.directFailed) this.close();
          else if (this.direct?.open) this.select(this.direct, true);
        });
        this.select(connection);
      }).catch(error => {
        if (this.closed || this.acknowledged) return;
        this.relayMissing = error.status === 404 || error.status === 410;
        const remaining = this.discoveryDeadline - performance.now();
        if (this.relayMissing && remaining > 0) {
          // A returning host can be absent from both directories while reclaiming its room.
          this.relay = null;
          this.timer = setTimeout(() => this.tryRelay(), Math.min(1600, remaining));
          return;
        }
        this.relayFailed = true;
        if (this.open && this.directFailed) { this.close(); return; }
        this.checkFailed();
      });
    }
    checkFailed() {
      if (this.closed || !this.directFailed || !this.relayFailed) return;
      const missing = this.directMissing || (this.relayMissing && this.owner.directUnavailable);
      const directOnly = this.hostAnswered && this.relayMissing;
      this.owner.emit("error", {type:directOnly ? "direct-only-room" : missing || !this.canRelay ? "peer-unavailable" : "network",
        message:"Could not connect to peer " + this.peer});
    }
    select(connection, retry = false) {
      if (this.closed || this.acknowledged || this.selected === connection) return;
      // A late RTC open must not undo an HTTPS join already in progress.
      if (this.open && ((connection === this.direct && this.selected?.open && !retry) || !this.joinRequest)) return;
      if (!this.relay && !this.relayMissing) clearTimeout(this.timer);
      const switching = this.open;
      this.selected = connection;
      this.open = true;
      if (switching) {
        this.joinRequest.joinAttempt++;
        connection.send(this.joinRequest);
      } else this.emit("open");
    }
    receive(connection, data) {
      if (this.closed || this.selected !== connection || !data) return;
      if (this.acknowledged && data.joinReplay) return;
      if (this.joinRequest && !this.acknowledged) {
        const rejected = ["KICKED","PARTY_CLOSED","ROUND_RUNNING","ROOM_FULL"].includes(data.type);
        const roster = ["ROSTER_UPDATE","INIT_MATCH","WATCH_MATCH","RETURN_TO_LOBBY"].includes(data.type);
        const present = roster && [data.players, data.spectators].some(list =>
          Array.isArray(list) && list.some(member => member.id === this.owner.id));
        if (!rejected && !present) return;
        this.acknowledged = true;
        clearTimeout(this.retryTimer);
        clearTimeout(this.timer);
        if (connection === this.direct) this.relay?.close();
        else this.direct?.close();
      }
      this.emit("data", data);
    }
    waitForRoster() {
      this.retryTimer = setTimeout(() => {
        if (this.closed || this.acknowledged) return;
        const previous = this.selected;
        if (previous === this.direct && this.canRelay && !this.relayFailed) {
          if (this.relay?.connection?.open) this.select(this.relay.connection, true);
          else this.tryRelay();
        } else if (this.joinRequest.joinAttempt < 2 && this.direct?.open) {
          this.select(this.direct, true);
        }
        if (this.selected === previous && previous?.open) previous.send(this.joinRequest);
        this.owner.emit("route", "Waiting for the host to answer. You can cancel and try again.");
        this.waitForRoster();
      }, this.retryTimer ? 10000 : 3500);
    }
    send(data) {
      if (!this.open) return;
      if (data.type === "JOIN_REQUEST" && !this.joinRequest) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const joinNonce = Array.from(bytes, byte => byte.toString(16).padStart(2,"0")).join("");
        this.joinRequest = {...data, joinNonce, joinAttempt:0};
        this.waitForRoster();
        this.selected.send(this.joinRequest);
      } else this.selected.send(data);
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      clearTimeout(this.timer);
      clearTimeout(this.retryTimer);
      this.relay?.close();
      this.direct?.close();
      this.owner.links.delete(this);
      this.emit("close");
    }
  }

  return class PartyPeer extends Events {
    constructor(hostId, prefix, {reserveDirectFirst = false} = {}) {
      super();
      this.prefix = prefix;
      this.hosting = Boolean(hostId);
      this.reserveDirectFirst = this.hosting && reserveDirectFirst;
      const guestId = () => {
        if (crypto.randomUUID) return crypto.randomUUID();
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
        return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
      };
      this.id = hostId || guestId();
      this.destroyed = false;
      this.open = false;
      this.links = new Set();
      queueMicrotask(() => this.start());
    }
    start() {
      if (this.destroyed) return;
      if (this.reserveDirectFirst) {
        this.emit("route", "Checking the old party code…");
        this.reservationTimer = setTimeout(() => this.failReservation(), 12000);
      } else if (this.hosting) this.listenOnRelay();
      try {
        const direct = this.direct = new Peer(this.id);
        direct.on("open", id => {
          if (this.destroyed) return;
          this.directUnavailable = false;
          if (this.hosting) {
            if (this.reserveDirectFirst) {
              if (id !== this.id) { this.failReservation(); return; }
              clearTimeout(this.reservationTimer);
              if (!this.relay) this.listenOnRelay();
            }
            this.reportHostRoutes();
          } else for (const link of this.links) link.tryDirect();
        });
        direct.on("connection", conn => {
          if (!this.destroyed && this.hosting && (!this.reserveDirectFirst || this.open)) this.emit("connection", conn);
          else conn.close();
        });
        direct.on("error", error => {
          if (this.destroyed) return;
          if (this.reserveDirectFirst && !this.open) {
            this.failReservation(error.type === "unavailable-id" ? error : undefined);
            return;
          }
          if (this.hosting && error.type === "unavailable-id") { this.emit("error", error); return; }
          if (error.type === "peer-unavailable") {
            for (const link of this.links) {
              if (error.message === "Could not connect to peer " + link.peer) link.failDirect(true);
            }
          } else if (!direct.open) this.lostDirectory();
        });
        direct.on("disconnected", () => this.lostDirectory());
        direct.on("close", () => this.lostDirectory());
      } catch { this.lostDirectory(); }
      if (!this.hosting) this.announce();
    }
    failReservation(error = {type:"direct-reservation-failed"}) {
      if (this.destroyed) return;
      this.destroy();
      this.emit("error", error);
    }
    announce() {
      if (this.open || this.destroyed) return;
      this.open = true;
      this.emit("open", this.id);
    }
    lostDirectory() {
      if (this.destroyed) return;
      if (this.reserveDirectFirst && !this.open) { this.failReservation(); return; }
      this.directUnavailable = true;
      for (const link of this.links) link.failDirect();
      if (!this.hosting) return;
      this.reportHostRoutes();
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => {
        if (!this.destroyed && this.direct?.disconnected && !this.direct.destroyed) {
          try { this.direct.reconnect(); } catch { this.lostDirectory(); }
        }
      }, 2500);
    }
    reportHostRoutes() {
      if (this.destroyed) return;
      this.emit("route", this.relayReady ? "" : this.open
        ? "Reconnecting your room code…" : "Registering your room code for online play…");
    }
    listenOnRelay() {
      if (this.destroyed) return;
      const code = this.id.slice(this.prefix.length);
      const retry = (delay = hostRetryMs) => {
        if (this.destroyed) return;
        this.relayReady = false;
        this.reportHostRoutes();
        clearTimeout(this.relayRetry);
        this.relayRetry = setTimeout(() => this.listenOnRelay(), delay);
      };
      const token = this.relay?.token;
      const relay = this.relay = RinkRelay.host(code, {
        token,
        onConnection: conn => this.emit("connection", conn),
        onClose: (reason, status) => retry(status === 410 ? 0 : hostRetryMs),
      });
      relay.ready.then(() => {
        if (this.destroyed) return;
        this.relayReady = true;
        this.announce();
        this.reportHostRoutes();
      }).catch(error => {
        if (this.destroyed) return;
        if (error.status === 409) {
          if (this.reserveDirectFirst) this.failReservation({type:"unavailable-id"});
          else this.emit("error", {type:"unavailable-id"});
        }
        else retry();
      });
    }
    connect(target, options) {
      const link = new GuestLink(this, target, options);
      this.links.add(link);
      queueMicrotask(() => link.start());
      return link;
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.open = false;
      clearTimeout(this.reservationTimer);
      clearTimeout(this.relayRetry);
      clearTimeout(this.reconnectTimer);
      for (const link of this.links) link.close();
      this.relay?.close();
      this.direct?.destroy();
    }
  };
})();
