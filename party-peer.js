// PeerJS carries direct connections. Each room also listens for guests over HTTPS.
window.PartyPeer = (() => {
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
      if (this.canRelay) this.timer = setTimeout(() => this.tryRelay(), 1400);
      if (this.owner.direct?.open) this.tryDirect();
      else if (this.owner.directUnavailable) this.failDirect();
    }
    tryDirect() {
      if (this.closed || this.open || this.direct || this.directFailed) return;
      try {
        const direct = this.owner.direct.connect(this.peer, this.options);
        if (!direct) { this.failDirect(); return; }
        this.direct = direct;
        direct.on("data", data => { if (this.selected === direct) this.emit("data", data); });
        direct.on("open", () => this.select(direct));
        const lost = () => {
          if (this.closed) return;
          if (this.selected === direct) this.close();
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
      if (this.closed || this.open || this.relay || this.relayFailed) return;
      this.owner.emit("route", "Trying the party relay…");
      const relay = RinkRelay.join(this.peer.slice(this.owner.prefix.length), {id:this.owner.id});
      this.relay = relay;
      relay.ready.then(() => {
        if (this.closed || this.open) { relay.close(); return; }
        const connection = relay.connection;
        connection.on("data", data => { if (this.selected === connection) this.emit("data", data); });
        connection.on("close", () => { if (this.selected === connection) this.close(); });
        this.select(connection);
      }).catch(error => {
        if (this.closed || this.open) return;
        this.relayMissing = error.status === 404 || error.status === 410;
        if (this.relayMissing && !this.directMissing && !this.retriedRegistration) {
          this.retriedRegistration = true;
          this.relay = null;
          this.timer = setTimeout(() => this.tryRelay(), 1600);
          return;
        }
        this.relayFailed = true;
        this.checkFailed();
      });
    }
    checkFailed() {
      if (this.closed || !this.directFailed || !this.relayFailed) return;
      const missing = this.directMissing || (this.relayMissing && this.owner.directUnavailable);
      this.owner.emit("error", {type:missing || !this.canRelay ? "peer-unavailable" : "network",
        message:"Could not connect to peer " + this.peer});
    }
    select(connection) {
      if (this.closed || this.open) return;
      clearTimeout(this.timer);
      this.selected = connection;
      this.open = true;
      if (connection === this.direct) this.relay?.close();
      else this.direct?.close();
      this.emit("open");
    }
    send(data) { if (this.open) this.selected.send(data); }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      clearTimeout(this.timer);
      this.relay?.close();
      this.direct?.close();
      this.owner.links.delete(this);
      this.emit("close");
    }
  }

  return class PartyPeer extends Events {
    constructor(hostId, prefix) {
      super();
      this.prefix = prefix;
      this.hosting = Boolean(hostId);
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
      if (this.hosting) this.listenOnRelay();
      try {
        const direct = this.direct = new Peer(this.id);
        direct.on("open", () => {
          if (this.destroyed) return;
          this.directUnavailable = false;
          if (this.hosting) {
            this.announce();
            this.reportHostRoutes();
          } else for (const link of this.links) link.tryDirect();
        });
        direct.on("connection", conn => {
          if (!this.destroyed && this.hosting) this.emit("connection", conn);
          else conn.close();
        });
        direct.on("error", error => {
          if (this.destroyed) return;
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
    announce() {
      if (this.open || this.destroyed) return;
      this.open = true;
      this.emit("open", this.id);
    }
    lostDirectory() {
      if (this.destroyed) return;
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
      if (this.destroyed || !this.open) return;
      this.emit("route", this.relayReady ? "" : this.relayFailed
        ? "Direct connections are open. Reconnecting the party relay…" : "");
    }
    listenOnRelay() {
      if (this.destroyed) return;
      const code = this.id.slice(this.prefix.length);
      const retry = () => {
        if (this.destroyed) return;
        this.relayReady = false;
        this.relayFailed = true;
        this.reportHostRoutes();
        clearTimeout(this.relayRetry);
        this.relayRetry = setTimeout(() => this.listenOnRelay(), 4500);
      };
      const token = this.relay?.token;
      const relay = this.relay = RinkRelay.host(code, {
        token,
        onConnection: conn => this.emit("connection", conn), onClose: retry,
      });
      relay.ready.then(() => {
        if (this.destroyed) return;
        this.relayReady = true;
        this.relayFailed = false;
        this.announce();
        this.reportHostRoutes();
      }).catch(error => {
        if (this.destroyed) return;
        if (error.status === 409) this.emit("error", {type:"unavailable-id"});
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
      clearTimeout(this.relayRetry);
      clearTimeout(this.reconnectTimer);
      for (const link of this.links) link.close();
      this.relay?.close();
      this.direct?.destroy();
    }
  };
})();
