window.RinkRelay = (() => {
  const url = "https://frost-glide-party-relay.glorious-king.chatgpt.site";
  const hostId = "host";
  const textEncoder = new TextEncoder();
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

  async function post(path, body, keepalive = false) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(url + "/v1/" + path, {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
        headers: {"Content-Type":"text/plain;charset=UTF-8"}, body,
        signal: controller.signal, keepalive,
      });
      if (!response.ok) {
        const error = new Error("Party relay returned HTTP " + response.status + ".");
        error.status = response.status;
        throw error;
      }
      const message = await response.json();
      if (path !== "sync" && message?.ok !== true) throw new Error("Unrecognized party relay response.");
      return message;
    } finally {
      clearTimeout(timeout);
    }
  }

  function isTemporary(error) {
    return !error.status || error.status === 408 || error.status === 429 || error.status >= 500;
  }

  function snapshotKey(to, data) {
    if (data?.type === "PLAYER_STATE") return [to, "player", data.id || "", data.roundId].join("/");
    if (data?.type === "RACE_UPDATE" && !data.done) return [to, "race", data.roundId].join("/");
    if (data?.type === "SOCCER_STATE") return [to, "soccer", data.roundId].join("/");
    return null;
  }

  class RelayConnection {
    constructor(session, wireId, peer) {
      this.session = session;
      this.wireId = wireId;
      this.peer = peer;
      this.open = true;
      this.listeners = new Map();
    }

    on(event, handler) {
      if (event === "open") {
        if (this.open) queueMicrotask(() => { if (this.open) handler(); });
      } else {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event).push(handler);
      }
      return this;
    }

    emit(event, value) {
      for (const listener of this.listeners.get(event) || []) listener(value);
    }

    send(data) {
      if (this.open && data != null) this.session.enqueue(this.wireId, data);
    }

    closed() {
      if (!this.open) return;
      this.open = false;
      this.emit("close");
      this.listeners.clear();
    }

    close() {
      if (!this.open) return;
      if (this.session.id === hostId) {
        this.session.enqueue(this.wireId, null);
        this.session.connections.delete(this.wireId);
        this.closed();
      } else {
        this.session.close();
      }
    }
  }

  class Session {
    constructor(code, isHost, callbacks) {
      this.callbacks = callbacks;
      this.id = isHost ? hostId : uuid.test(callbacks.id || "") ? callbacks.id : crypto.randomUUID();
      this.token = isHost && /^[0-9a-f]{64}$/.test(callbacks.token || "") ? callbacks.token :
        Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
      this.identity = {code, id:this.id, token:this.token};
      this.connections = new Map();
      this.connection = null;
      this.queue = [];
      this.lastSnapshot = new Map();
      this.queueBytes = 0;
      this.after = 0;
      this.batch = 0;
      this.inFlight = null;
      this.busy = false;
      this.stopped = false;
      this.registered = false;
      this.lastActive = performance.now();
      this.lastSuccess = this.lastActive;
      this.failures = 0;
      this.timer = 0;
      this.pollAt = 0;
      this.onPageHide = event => { if (!event.persisted) this.close(); };
      this.onPageShow = event => { if (event.persisted) this.schedule(0); };
      this.ready = this.register(isHost);
    }

    async register(isHost) {
      const body = JSON.stringify(this.identity);
      for (let attempt = 0; ; attempt++) {
        if (this.stopped) throw new Error("Party connection cancelled.");
        try {
          await post(isHost ? "host" : "join", body);
          break;
        } catch (error) {
          if (attempt >= 1 || !isTemporary(error) || this.stopped) {
            // The registration may already have committed when its response was lost.
            if (isTemporary(error)) void post("leave", body, true).catch(() => {});
            throw error;
          }
          await new Promise(resolve => setTimeout(resolve, 250));
        }
      }
      if (this.stopped) {
        void post("leave", body, true).catch(() => {});
        throw new Error("Party connection cancelled.");
      }
      this.registered = true;
      this.lastSuccess = performance.now();
      if (!isHost) {
        this.connection = new RelayConnection(this, hostId, "frost-glide-aurora-v5-" + this.identity.code);
        this.connections.set(hostId, this.connection);
      }
      window.addEventListener("pagehide", this.onPageHide);
      window.addEventListener("pageshow", this.onPageShow);
      this.schedule(0);
      return this;
    }

    enqueue(to, data) {
      if (this.stopped) return;
      const raw = JSON.stringify({to, data});
      const size = textEncoder.encode(raw).length;
      if (size > 64 * 1024) {
        this.close("A party message was too large to relay.");
        return;
      }
      const key = snapshotKey(to, data);
      const previous = key && this.lastSnapshot.get(key);
      if (previous) {
        this.queueBytes -= previous.size;
        previous.raw = raw;
        previous.size = size;
      } else {
        const item = {raw, size, key};
        this.queue.push(item);
        // A control message separates snapshots on either side of it.
        if (key) this.lastSnapshot.set(key, item);
        else this.lastSnapshot.clear();
      }
      this.queueBytes += size;
      if (this.queue.length > 2048 || this.queueBytes > 2 * 1024 * 1024) {
        this.close("The relay connection fell too far behind.");
        return;
      }
      this.lastActive = performance.now();
      this.schedule(0);
    }

    takeBatch() {
      let size = 0, count = 0;
      for (const item of this.queue) {
        if (count >= 128 || size + item.size > 420 * 1024) break;
        size += item.size;
        count++;
      }
      this.queueBytes -= size;
      const items = this.queue.splice(0, count);
      for (const item of items) {
        if (item.key && this.lastSnapshot.get(item.key) === item) this.lastSnapshot.delete(item.key);
      }
      return {number: this.batch + 1, contents: items.map(item => item.raw).join(",")};
    }

    schedule(delay) {
      if (this.stopped || !this.registered || this.busy) return;
      const now = performance.now();
      const at = Math.max(now + delay, this.nextAllowed || 0);
      if (this.timer && this.pollAt <= at) return;
      clearTimeout(this.timer);
      this.pollAt = at;
      this.timer = setTimeout(() => {
        this.timer = 0;
        void this.sync();
      }, Math.max(0, at - now));
    }

    receive(event) {
      const id = event.from;
      if (event.kind === "open") {
        if (this.id !== hostId || !uuid.test(id) || this.connections.has(id)) return;
        const connection = new RelayConnection(this, id, id);
        this.connections.set(id, connection);
        this.callbacks.onConnection?.(connection);
      } else if (event.kind === "close") {
        if (id === hostId && this.id !== hostId) {
          this.close("The host closed the party.");
          return;
        }
        const connection = this.connections.get(id);
        this.connections.delete(id);
        connection?.closed();
      } else if (event.kind === "data") {
        this.connections.get(id)?.emit("data", event.data);
      }
    }

    async sync() {
      if (this.stopped || this.busy) return;
      this.busy = true;
      const started = performance.now();
      if (!this.inFlight && this.queue.length) this.inFlight = this.takeBatch();
      const current = this.inFlight;
      const envelope = {...this.identity, after:this.after, batch:current?.number ?? this.batch};
      const body = JSON.stringify(envelope).slice(0, -1) + ',"items":[' + (current?.contents || "") + "]}";
      let delay;
      try {
        const result = await post("sync", body);
        if (this.stopped) return;
        if (!Array.isArray(result?.events)) throw new Error("Invalid response from the party relay.");
        if (current) this.batch = current.number;
        this.inFlight = null;
        this.failures = 0;
        this.lastSuccess = performance.now();
        for (const event of result.events) {
          if (!Number.isSafeInteger(event.seq) || event.seq <= this.after) continue;
          this.after = event.seq;
          this.receive(event);
          if (this.stopped) return;
        }
        if (result.events.length || current) this.lastActive = this.lastSuccess;
        const active = this.lastSuccess - this.lastActive < 1800;
        delay = this.queue.length || result.more || active ? 0 : this.connections.size ? 420 : 850;
        this.nextAllowed = started + 100;
      } catch (error) {
        if (this.stopped) return;
        const guestTimedOut = this.id !== hostId && performance.now() - this.lastSuccess > 45000;
        if (!isTemporary(error) || guestTimedOut) {
          const roomGone = [401,403,404,410].includes(error.status);
          this.close(roomGone ? "The relay room closed." : "The party relay disconnected.", !roomGone, error.status);
          return;
        }
        this.failures++;
        delay = Math.min(3000, 250 * (2 ** Math.min(this.failures - 1, 4)));
        this.nextAllowed = performance.now() + delay;
      } finally {
        this.busy = false;
        if (!this.stopped) this.schedule(delay);
      }
    }

    close(reason, leave = true, status) {
      if (this.stopped) return;
      this.stopped = true;
      clearTimeout(this.timer);
      window.removeEventListener("pagehide", this.onPageHide);
      window.removeEventListener("pageshow", this.onPageShow);
      for (const connection of this.connections.values()) connection.closed();
      this.connections.clear();
      this.queue.length = 0;
      this.lastSnapshot.clear();
      this.inFlight = null;
      if (this.registered) {
        if (leave) void post("leave", JSON.stringify(this.identity), true).catch(() => {});
        if (reason) this.callbacks.onClose?.(reason, status);
      }
    }
  }

  return {
    url,
    releaseHost: (code, token) => post("leave", JSON.stringify({code, id:hostId, token})),
    host: (code, callbacks = {}) => new Session(code, true, callbacks),
    join: (code, callbacks = {}) => new Session(code, false, callbacks),
  };
})();
