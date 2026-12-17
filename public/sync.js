/* WebSocket 連線 + 時鐘校正（類似 NTP 的做法）
 * 每次 ping 記下送出時間 t0，伺服器回傳它的時間 ts，收到時是 t1：
 *   RTT = t1 - t0
 *   時鐘偏移 offset ≈ ts + RTT/2 - t1
 * 取最近 12 次中 RTT 最小的那次來算偏移（RTT 越小，誤差越小）。
 */
class SyncClient {
  constructor() {
    this.handlers = {};
    this.samples = [];
    this.offset = 0;
    this.rtt = null;
    this.jitter = null;
    this.connected = false;
    this.backoff = 500;
    this.connect();
  }
  url() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'; }
  connect() {
    const ws = new WebSocket(this.url());
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = 500;
      this.connected = true;
      this.emit('status', true);
      this.burst();
      this.emit('open');
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'pong') this.onPong(m);
      else this.emit(m.type, m);
    };
    ws.onclose = () => {
      this.connected = false;
      this.emit('status', false);
      clearInterval(this.pingTimer);
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, 8000);
    };
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  now() { return performance.timeOrigin + performance.now(); }
  burst() {
    let n = 0;
    const b = setInterval(() => { this.ping(); if (++n >= 8) clearInterval(b); }, 120);
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.ping(), 2000);
  }
  ping() { this.send({ type: 'ping', t0: this.now() }); }
  onPong(m) {
    const t1 = this.now();
    const rtt = t1 - m.t0;
    this.samples.push({ rtt, offset: m.ts + rtt / 2 - t1 });
    if (this.samples.length > 12) this.samples.shift();
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    this.offset = best.offset;
    const rtts = this.samples.map((s) => s.rtt).sort((a, b) => a - b);
    this.rtt = rtts[Math.floor(rtts.length / 2)];
    // 抖動：相鄰兩次 RTT 差的平均
    let j = 0;
    for (let i = 1; i < this.samples.length; i++) j += Math.abs(this.samples[i].rtt - this.samples[i - 1].rtt);
    this.jitter = this.samples.length > 1 ? j / (this.samples.length - 1) : 0;
    this.emit('clock', this.stats());
  }
  serverNow() { return this.now() + this.offset; }
  stats() { return { rtt: this.rtt, offset: this.offset, jitter: this.jitter, samples: this.samples.length }; }
  on(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }
  emit(t, m) { (this.handlers[t] || []).forEach((f) => f(m)); }
}
