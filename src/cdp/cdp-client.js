import EventEmitter from 'node:events';

/**
 * Lightweight zero-dependency Chrome DevTools Protocol client over Node.js native WebSocket.
 * Supports browser-level commands and flat target session commands (`sessionId`).
 */
export class CdpClient extends EventEmitter {
  constructor(wsUrl) {
    super();
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
  }

  connect(timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error(`CDP WebSocket connect timeout (${this.wsUrl})`));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(this);
      }, { once: true });

      ws.addEventListener('error', (ev) => {
        clearTimeout(timer);
        const err = new Error(`CDP WebSocket error: ${ev?.message || 'connection failed'}`);
        if (this.pending.size === 0 && !this.closed) reject(err);
        if (!this.closed && this.listenerCount('error') > 0) {
          this.emit('error', err);
        }
      });

      ws.addEventListener('close', () => {
        this.closed = true;
        for (const [id, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error('CDP connection closed'));
          this.pending.delete(id);
        }
        this.emit('close');
      });

      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString('utf8'));
        } catch {
          return;
        }
        if (msg.id !== undefined) {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          clearTimeout(entry.timer);
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${entry.method}: ${msg.error.message} (${msg.error.code})`));
          } else {
            entry.resolve(msg.result || {});
          }
          return;
        }
        if (msg.method) {
          this.emit('event', msg);
          this.emit(msg.method, msg.params || {}, msg.sessionId || null);
          if (msg.sessionId) {
            this.emit(`session:${msg.sessionId}:${msg.method}`, msg.params || {});
          }
        }
      });
    });
  }

  send(method, params = {}, sessionId = null, timeoutMs = 20000) {
    if (!this.ws || this.closed || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error(`CDP not connected (${method})`));
    }
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command timeout (${method})`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  close() {
    this.closed = true;
    try { this.ws?.close(); } catch {}
  }
}

export class CdpPageSession extends EventEmitter {
  constructor(client, targetId, sessionId, browserContextId) {
    super();
    this.client = client;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this.browserContextId = browserContextId;
    this._listeners = [];
  }

  onCdp(method, handler) {
    const key = `session:${this.sessionId}:${method}`;
    this.client.on(key, handler);
    this._listeners.push([key, handler]);
    return () => {
      this.client.off(key, handler);
    };
  }

  send(method, params = {}, timeoutMs = 20000) {
    return this.client.send(method, params, this.sessionId, timeoutMs);
  }

  async evaluate(expression, awaitPromise = true, timeoutMs = 20000) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise
    }, timeoutMs);
    if (res.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS evaluation error';
      throw new Error(desc);
    }
    return res.result ? res.result.value : undefined;
  }

  destroyListeners() {
    for (const [key, handler] of this._listeners) {
      this.client.off(key, handler);
    }
    this._listeners = [];
  }
}
