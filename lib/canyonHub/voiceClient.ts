export type VoiceMode = "radio" | "proximity";
type Signal = { from: string; kind: "offer" | "answer" | "ice"; data: unknown };
type RemoteAudio = { pc: RTCPeerConnection; audio: HTMLAudioElement; source: MediaStreamAudioSourceNode | null; pendingIce: RTCIceCandidateInit[]; gain: GainNode; analyser: AnalyserNode; speakingUntil: number };
export type VoiceCallbacks = { status: (value: string) => void; speaking: (local: boolean, remotes: Set<string>) => void };
export class VoiceClient {
  private peers = new Map<string, RemoteAudio>(); private stream: MediaStream | null = null; private context: AudioContext | null = null; private localAnalyser: AnalyserNode | null = null;
  private claimed = false; private channel: BroadcastChannel | null = null; private idWatch: ((e: MessageEvent) => void) | null = null; private timer = 0; private speakingTimer = 0; private polling = false; private stopped = true; private muted = false; private mode: VoiceMode = "radio"; private speakingUntil = 0;
  constructor(private id: string, private callbacks: VoiceCallbacks) {}
  private async post(action: string, extra: Record<string, unknown> = {}) {
    const response = await fetch("/api/canyon/voice", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, clientId: this.id, ...extra }) });
    const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Voice connection failed"); return body;
  }
  async join() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Voice needs a secure browser connection with microphone access.");
    await this.claimUniqueId();
    this.context = new AudioContext(); await this.context.resume().catch(() => {});
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // The microphone permission prompt can outlive the click's user activation, leaving the context suspended (silent playback).
    if (this.context.state === "suspended") await this.context.resume().catch(() => {});
    const localSource = this.context.createMediaStreamSource(this.stream); this.localAnalyser = this.context.createAnalyser(); this.localAnalyser.fftSize = 256; localSource.connect(this.localAnalyser);
    await this.post("join"); this.stopped = false; this.callbacks.status("Connected"); void this.poll(); this.timer = window.setInterval(() => void this.poll(), 750); this.speakingTimer = window.setInterval(() => this.publishSpeaking(), 50);
    window.addEventListener("pagehide", this.pagehide);
  }
  private pagehide = (event: PageTransitionEvent) => { if (event.persisted) return; void this.leave(true); };
  // A duplicated tab (or an installed web app window opened from a tab) copies sessionStorage, so two windows can share
  // one outpost.canyon.clientId. Identical ids make each side treat the other as itself and never connect. Ask other live
  // windows; if one already uses this id, switch this window to a fresh voice id.
  private async claimUniqueId() {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      const channel = new BroadcastChannel("outpost.voice.ids"); this.channel = channel; this.claimed = true;
      const nonce = Math.random().toString(36).slice(2);
      let taken = false;
      this.idWatch = (event: MessageEvent) => { const m = event.data as { type?: string; id?: string; nonce?: string } | null; if (!m) return; if (m.type === "who" && m.id === this.id && this.claimed) channel.postMessage({ type: "taken", id: this.id, nonce: m.nonce }); if (m.type === "taken" && m.id === this.id && m.nonce === nonce) taken = true; };
      channel.addEventListener("message", this.idWatch);
      channel.postMessage({ type: "who", id: this.id, nonce });
      await new Promise(resolve => window.setTimeout(resolve, 250));
      if (taken) { const bytes = new Uint8Array(12); crypto.getRandomValues(bytes); this.id = "v" + [...bytes].map(b => b.toString(16).padStart(2, "0")).join(""); }
    } catch { /* keep the original id */ }
  }
  private async poll() {
    if (this.stopped || this.polling) return; this.polling = true;
    if (this.context?.state === "suspended") void this.context.resume().catch(() => {});
    try { const result = await this.post("poll");
      const present = new Set(result.peers as string[]); for (const id of [...this.peers.keys()]) if (!present.has(id)) this.dropPeer(id); for (const p of result.peers as string[]) if (this.id < p) await this.ensurePeer(p, true); for (const msg of result.messages as Signal[]) await this.receive(msg); this.callbacks.status(`Connected · ${(result.peers as string[]).length} voice peer${(result.peers as string[]).length === 1 ? "" : "s"}`); this.publishSpeaking(); }
    catch { if (!this.stopped) this.callbacks.status("Voice connection interrupted"); }
    finally { this.polling = false; }
  }
  private async ensurePeer(id: string, offer: boolean) {
    if (this.peers.has(id) || !this.stream || !this.context) return;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }, { urls: "stun:stun.cloudflare.com:3478" }] });
    const audio = document.createElement("audio"); audio.autoplay = true; audio.setAttribute("playsinline", ""); audio.muted = true; audio.style.display = "none"; document.body.appendChild(audio);
    // Do NOT build the Web Audio source here: the remote stream has no tracks until ontrack, and Chrome throws
    // InvalidStateError ("MediaStream has no audio track"), which aborted every outgoing offer/answer.
    const gain = this.context.createGain(); gain.gain.value = this.mode === "radio" ? 1 : .55; const analyser = this.context.createAnalyser(); analyser.fftSize = 256; gain.connect(analyser); analyser.connect(this.context.destination);
    const entry: RemoteAudio = { pc, audio, source: null, pendingIce: [], gain, analyser, speakingUntil: 0 }; this.peers.set(id, entry);
    for (const track of this.stream.getTracks()) pc.addTrack(track, this.stream);
    pc.ontrack = e => {
      const remoteStream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = remoteStream; void audio.play().catch(() => {});
      if (!entry.source && this.context) { try { entry.source = this.context.createMediaStreamSource(remoteStream); entry.source.connect(gain); } catch { entry.source = null; } }
      if (this.context?.state === "suspended") void this.context.resume().catch(() => {});
    };
    pc.onicecandidate = e => { if (e.candidate) void this.post("signal", { to: id, kind: "ice", data: e.candidate.toJSON() }).catch(() => {}); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") { this.callbacks.status("Voice link unavailable on this network"); this.dropPeer(id); }
      else if (pc.connectionState === "closed") this.dropPeer(id);
    };
    if (offer) { const description = await pc.createOffer(); await pc.setLocalDescription(description); await this.post("signal", { to: id, kind: "offer", data: description }); }
  }
  private dropPeer(id: string) {
    const p = this.peers.get(id); if (!p) return; this.peers.delete(id);
    p.pc.onconnectionstatechange = null; p.pc.ontrack = null; p.pc.onicecandidate = null; try { p.pc.close(); } catch {}
    try { p.source?.disconnect(); } catch {} p.gain.disconnect(); p.analyser.disconnect(); p.audio.srcObject = null; p.audio.remove();
  }
  private async flushIce(entry: RemoteAudio) { const pending = entry.pendingIce.splice(0); for (const c of pending) { try { await entry.pc.addIceCandidate(c); } catch {} } }
  private async receive(msg: Signal) {
    // A fresh offer from a peer we already know means that peer re-joined (e.g. left and re-joined voice): rebuild the link.
    if (msg.kind === "offer" && this.peers.has(msg.from)) this.dropPeer(msg.from);
    await this.ensurePeer(msg.from, false); const entry = this.peers.get(msg.from); if (!entry) return;
    try { if (msg.kind === "offer") { await entry.pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit); await this.flushIce(entry); const answer = await entry.pc.createAnswer(); await entry.pc.setLocalDescription(answer); await this.post("signal", { to: msg.from, kind: "answer", data: answer }); }
      else if (msg.kind === "answer") { if (entry.pc.signalingState !== "have-local-offer") return; await entry.pc.setRemoteDescription(msg.data as RTCSessionDescriptionInit); await this.flushIce(entry); }
      else if (!entry.pc.remoteDescription) entry.pendingIce.push(msg.data as RTCIceCandidateInit); // ICE can arrive before the offer/answer (separate POSTs race)
      else await entry.pc.addIceCandidate(msg.data as RTCIceCandidateInit);
    } catch { this.callbacks.status("Voice link setup failed"); }
  }
  setMuted(value: boolean) { this.muted = value; for (const track of this.stream?.getAudioTracks() ?? []) track.enabled = !value; }
  setMode(value: VoiceMode) { this.mode = value; if (value === "radio") for (const peer of this.peers.values()) peer.gain.gain.setTargetAtTime(1, this.context?.currentTime ?? 0, .08); }
  updateProximity(x: number, z: number, positions: Map<string, { x: number; z: number }>) {
    if (this.mode !== "proximity" || !this.context) return;
    for (const [id, entry] of this.peers) { const p = positions.get(id); const distance = p ? Math.hypot(x - p.x, z - p.z) : 12; const gain = distance <= 5 ? 1 : distance >= 30 ? 0 : 1 - (distance - 5) / 25; entry.gain.gain.setTargetAtTime(gain, this.context.currentTime, .08); }
  }
  private rms(analyser: AnalyserNode) { const data = new Uint8Array(analyser.fftSize); analyser.getByteTimeDomainData(data); let sum = 0; for (const v of data) { const n = (v - 128) / 128; sum += n * n; } return Math.sqrt(sum / data.length); }
  private publishSpeaking() { const now = Date.now(); const local = !this.muted && !!this.localAnalyser && this.rms(this.localAnalyser) > .045; if (local) this.speakingUntil = now + 200; const remotes = new Set<string>(); for (const [id, p] of this.peers) { if (this.rms(p.analyser) > .045) p.speakingUntil = now + 200; if (now < p.speakingUntil) remotes.add(id); } this.callbacks.speaking(now < this.speakingUntil, remotes); }
  private closeChannel() { try { if (this.channel && this.idWatch) this.channel.removeEventListener("message", this.idWatch); this.channel?.close(); } catch {} this.channel = null; this.idWatch = null; this.claimed = false; }
  async leave(beacon = false) {
    if (this.stopped && !this.stream) { this.closeChannel(); return; } this.stopped = true; this.closeChannel(); window.clearInterval(this.timer); window.clearInterval(this.speakingTimer); window.removeEventListener("pagehide", this.pagehide);
    if (beacon) { try { navigator.sendBeacon("/api/canyon/voice", new Blob([JSON.stringify({ action: "leave", clientId: this.id })], { type: "application/json" })); } catch {} } else await this.post("leave").catch(() => {});
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    for (const track of this.stream?.getTracks() ?? []) track.stop(); this.stream = null; this.localAnalyser?.disconnect(); this.localAnalyser = null; await this.context?.close().catch(() => {}); this.context = null; this.callbacks.speaking(false, new Set());
  }
}
