const DEFAULT_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];

export class VoiceChat {
  constructor(socket, callbacks = {}) {
    this.socket = socket;
    this.onStateChange = callbacks.onStateChange || (() => {});
    this.onPeersChange = callbacks.onPeersChange || (() => {});
    this.onError = callbacks.onError || (() => {});

    this.iceServers = DEFAULT_ICE_SERVERS;
    this.localStream = null;
    this.processedStream = null;
    this.audioContext = null;
    this.sourceNode = null;
    this.analyser = null;
    this.noiseGate = null;
    this.compressor = null;
    this.destinationNode = null;
    this.rafId = null;

    this.peers = new Map(); // peerId -> peer record
    this.roomId = null;
    this.peerId = null;
    this.isActive = false;
    this.isMuted = false;
    this.isDeafened = false;
    this.wasMutedBeforeDeafen = false;
    this.isSpeaking = false;
    this.noiseSuppressionEnabled = true;
    this.selectedDeviceId = "";

    this._lastSpeakTime = 0;
    this._setupSocketListeners();

    window.addEventListener("beforeunload", () => {
      if (this.isActive) {
        this.stop();
      }
    });
  }

  getLocalStream() {
    return this.localStream;
  }

  getSelectedDeviceId() {
    return this.selectedDeviceId;
  }

  setIceServers(servers) {
    if (Array.isArray(servers) && servers.length > 0) {
      this.iceServers = servers;
    }
  }

  setNoiseSuppression(enabled) {
    this.noiseSuppressionEnabled = Boolean(enabled);

    if (!this.isActive || !this.localStream) {
      return;
    }

    const audioTrack = this.localStream.getAudioTracks()[0];
    if (audioTrack && typeof audioTrack.applyConstraints === "function") {
      audioTrack
        .applyConstraints({
          echoCancellation: true,
          noiseSuppression: this.noiseSuppressionEnabled,
          autoGainControl: true
        })
        .catch(() => {});
    }

    if (this.noiseGate && this.audioContext && !this.noiseSuppressionEnabled) {
      this.noiseGate.gain.setTargetAtTime(1.0, this.audioContext.currentTime, 0.02);
    }

    this._emitState();
  }

  async listInputDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return [];
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === "audioinput");
    } catch {
      return [];
    }
  }

  async setInputDevice(deviceId) {
    this.selectedDeviceId = deviceId || "";
    if (!this.isActive) {
      return;
    }

    try {
      const newStream = await this._captureMicrophone();
      const newRawTrack = newStream.getAudioTracks()[0];
      if (!newRawTrack) return;

      const oldStream = this.localStream;
      this.localStream = newStream;

      // Re-wire AudioContext source without tearing down peers
      if (this.audioContext && this.analyser) {
        if (this.sourceNode) {
          try {
            this.sourceNode.disconnect();
          } catch {
            // ignore
          }
        }
        this.sourceNode = this.audioContext.createMediaStreamSource(newStream);
        this.sourceNode.connect(this.analyser);
      } else {
        this.processedStream = newStream;
        const outgoingTrack = this.processedStream.getAudioTracks()[0];
        if (outgoingTrack) {
          outgoingTrack.enabled = !this.isMuted;
          await this._replaceOutgoingTrack(outgoingTrack);
        }
      }

      if (oldStream) {
        oldStream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      console.error("Failed switching input device:", err);
      this.onError("errMicPermission");
    }
  }

  async _captureMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("getUserMedia is not supported in this browser context");
    }

    const baseConstraints = {
      echoCancellation: true,
      noiseSuppression: this.noiseSuppressionEnabled,
      autoGainControl: true
    };

    if (this.selectedDeviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: { ...baseConstraints, deviceId: { ideal: this.selectedDeviceId } }
        });
      } catch (err) {
        if (err?.name !== "OverconstrainedError" && err?.name !== "NotFoundError") {
          throw err;
        }
        this.selectedDeviceId = "";
      }
    }

    return navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
  }

  async _replaceOutgoingTrack(newTrack) {
    const tasks = [];
    for (const peer of this.peers.values()) {
      const sender = peer.pc.getSenders().find((s) => s.track?.kind === "audio");
      if (sender) {
        tasks.push(sender.replaceTrack(newTrack).catch(() => {}));
      }
    }
    await Promise.all(tasks);
  }

  _setupAudioPipeline(rawStream) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      this.processedStream = rawStream;
      return;
    }

    if (!this.audioContext) {
      this.audioContext = new AudioCtx();
    }
    if (this.audioContext.state === "suspended") {
      this.audioContext.resume().catch(() => {});
    }

    this.sourceNode = this.audioContext.createMediaStreamSource(rawStream);

    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.85;

    this.noiseGate = this.audioContext.createGain();
    this.noiseGate.gain.value = 1.0;

    this.compressor = this.audioContext.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-48, this.audioContext.currentTime);
    this.compressor.knee.setValueAtTime(36, this.audioContext.currentTime);
    this.compressor.ratio.setValueAtTime(10, this.audioContext.currentTime);
    this.compressor.attack.setValueAtTime(0.003, this.audioContext.currentTime);
    this.compressor.release.setValueAtTime(0.25, this.audioContext.currentTime);

    this.destinationNode = this.audioContext.createMediaStreamDestination();

    this.sourceNode.connect(this.analyser);
    this.analyser.connect(this.noiseGate);
    this.noiseGate.connect(this.compressor);
    this.compressor.connect(this.destinationNode);

    this.processedStream = this.destinationNode.stream;
    this._startAudioMonitorLoop();
  }

  _startAudioMonitorLoop() {
    if (!this.analyser) return;
    const bufferLength = this.analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const gateThreshold = 18;
    const speakThreshold = 22;

    const tick = () => {
      if (!this.isActive || !this.analyser || !this.audioContext) {
        return;
      }

      this.analyser.getByteFrequencyData(dataArray);

      let sum = 0;
      for (let i = 0; i < bufferLength; i++) {
        sum += dataArray[i];
      }
      const average = sum / bufferLength;

      // Apply noise gate only when enabled and unmuted
      if (this.noiseGate) {
        const targetGain =
          !this.noiseSuppressionEnabled || average >= gateThreshold ? 1.0 : 0.08;
        this.noiseGate.gain.setTargetAtTime(
          targetGain,
          this.audioContext.currentTime,
          0.03
        );
      }

      const now = performance.now();
      const activeSpeech = !this.isMuted && !this.isDeafened && average >= speakThreshold;
      if (activeSpeech) {
        this._lastSpeakTime = now;
        if (!this.isSpeaking) {
          this.isSpeaking = true;
          this.socket.emit("voice_state", { speaking: true });
          this._emitState();
        }
      } else if (this.isSpeaking && now - this._lastSpeakTime > 260) {
        this.isSpeaking = false;
        this.socket.emit("voice_state", { speaking: false });
        this._emitState();
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  async start(roomId) {
    if (this.isActive) return;

    // Create & unlock AudioContext synchronously inside user gesture for mobile browsers
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && !this.audioContext) {
      this.audioContext = new AudioCtx();
      if (this.audioContext.state === "suspended") {
        this.audioContext.resume().catch(() => {});
      }
    }

    try {
      this.localStream = await this._captureMicrophone();
      this.isActive = true;
      this.roomId = roomId;
      this.isMuted = false;
      this.isDeafened = false;
      this.isSpeaking = false;

      this._setupAudioPipeline(this.localStream);
      this._applyMuteTrackState();

      await new Promise((resolve, reject) => {
        this.socket.emit(
          "voice_join",
          {
            roomId,
            muted: this.isMuted,
            deafened: this.isDeafened
          },
          (result) => {
            if (!result?.ok) {
              reject(new Error(result?.error || "Voice join rejected"));
              return;
            }
            this.peerId = result.peerId;
            if (Array.isArray(result.peers)) {
              for (const p of result.peers) {
                this._ensurePeerRecord(p.id, {
                  nickname: p.nickname,
                  color: p.color,
                  muted: Boolean(p.muted),
                  deafened: Boolean(p.deafened),
                  speaking: Boolean(p.speaking)
                });
              }
            }
            resolve();
          }
        );
      });

      this._emitState();
      this._emitPeers();
    } catch (err) {
      this.stop(false);
      throw err;
    }
  }

  stop(notifyServer = true) {
    const hadRoom = this.roomId;
    const wasActive = this.isActive;

    this.isActive = false;
    this.isSpeaking = false;

    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }

    if (this.processedStream) {
      this.processedStream.getTracks().forEach((t) => t.stop());
      this.processedStream = null;
    }

    if (this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }

    this.sourceNode = null;
    this.analyser = null;
    this.noiseGate = null;
    this.compressor = null;
    this.destinationNode = null;

    for (const peerId of Array.from(this.peers.keys())) {
      this._removePeer(peerId);
    }

    if (notifyServer && wasActive && hadRoom && this.socket.connected) {
      this.socket.emit("voice_leave");
    }

    this.roomId = null;
    this.peerId = null;
    this.isMuted = false;
    this.isDeafened = false;

    this._emitState();
    this._emitPeers();
  }

  toggleMute() {
    if (!this.isActive) return false;

    if (this.isDeafened && this.isMuted) {
      // Unmuting while deafened also undeafens
      this.isDeafened = false;
      this.isMuted = false;
      this._applyRemoteMuteState();
    } else {
      this.isMuted = !this.isMuted;
    }

    this._applyMuteTrackState();
    if (this.isMuted && this.isSpeaking) {
      this.isSpeaking = false;
    }

    this.socket.emit("voice_state", {
      muted: this.isMuted,
      deafened: this.isDeafened,
      speaking: this.isSpeaking
    });
    this._emitState();
    return this.isMuted;
  }

  toggleDeafen() {
    if (!this.isActive) return false;

    this.isDeafened = !this.isDeafened;
    if (this.isDeafened) {
      this.wasMutedBeforeDeafen = this.isMuted;
      this.isMuted = true;
      this.isSpeaking = false;
    } else {
      this.isMuted = this.wasMutedBeforeDeafen;
    }

    this._applyMuteTrackState();
    this._applyRemoteMuteState();

    this.socket.emit("voice_state", {
      muted: this.isMuted,
      deafened: this.isDeafened,
      speaking: this.isSpeaking
    });
    this._emitState();
    return this.isDeafened;
  }

  setPeerVolume(peerId, volume) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    const clamped = Math.max(0, Math.min(1.5, Number(volume)));
    peer.volume = clamped;

    if (peer.gainNode && peer.audioCtx) {
      const target = this.isDeafened ? 0 : clamped;
      peer.gainNode.gain.setTargetAtTime(target, peer.audioCtx.currentTime, 0.02);
    } else if (peer.audioEl) {
      peer.audioEl.volume = this.isDeafened ? 0 : Math.min(1, clamped);
    }

    this._emitPeers();
  }

  _applyMuteTrackState() {
    const enabled = !this.isMuted;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((t) => {
        t.enabled = enabled;
      });
    }
    if (this.processedStream) {
      this.processedStream.getAudioTracks().forEach((t) => {
        t.enabled = enabled;
      });
    }
  }

  _applyRemoteMuteState() {
    for (const peer of this.peers.values()) {
      if (peer.gainNode && peer.audioCtx) {
        const target = this.isDeafened ? 0 : peer.volume;
        peer.gainNode.gain.setTargetAtTime(target, peer.audioCtx.currentTime, 0.02);
      } else if (peer.audioEl) {
        peer.audioEl.muted = this.isDeafened;
      }
    }
  }

  _setupSocketListeners() {
    this.socket.on("voice_user_joined", ({ peerId, nickname, color, muted, deafened }) => {
      if (!this.isActive || peerId === this.peerId) return;
      const peer = this._ensurePeerRecord(peerId, {
        nickname,
        color,
        muted: Boolean(muted),
        deafened: Boolean(deafened),
        speaking: false
      });
      this._attachPeerConnection(peer, true);
      this._emitState();
      this._emitPeers();
    });

    this.socket.on("voice_offer", async ({ from, offer, nickname, color }) => {
      if (!this.isActive || !offer) return;
      try {
        const peer = this._ensurePeerRecord(from, { nickname, color });
        const pc = this._attachPeerConnection(peer, false);

        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await this._flushPendingCandidates(peer);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        this.socket.emit("voice_answer", {
          to: from,
          answer: pc.localDescription
        });
        this._emitPeers();
      } catch (err) {
        console.error("Error handling voice_offer:", err);
      }
    });

    this.socket.on("voice_answer", async ({ from, answer }) => {
      if (!this.isActive || !answer) return;
      const peer = this.peers.get(from);
      if (!peer?.pc) return;
      try {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(answer));
        await this._flushPendingCandidates(peer);
      } catch (err) {
        console.error("Error handling voice_answer:", err);
      }
    });

    this.socket.on("voice_ice_candidate", async ({ from, candidate }) => {
      if (!this.isActive || !candidate) return;
      const peer = this.peers.get(from);
      if (!peer?.pc) return;

      if (peer.pc.remoteDescription && peer.pc.remoteDescription.type) {
        try {
          await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.warn("ICE candidate error:", err);
        }
      } else {
        peer.pendingCandidates.push(candidate);
      }
    });

    this.socket.on("voice_state_updated", ({ peerId, muted, deafened, speaking }) => {
      const peer = this.peers.get(peerId);
      if (!peer) return;
      if (typeof muted === "boolean") peer.muted = muted;
      if (typeof deafened === "boolean") peer.deafened = deafened;
      if (typeof speaking === "boolean") peer.speaking = speaking;
      this._emitPeers();
    });

    this.socket.on("voice_user_left", ({ peerId }) => {
      this._removePeer(peerId);
      this._emitState();
      this._emitPeers();
    });
  }

  _ensurePeerRecord(peerId, meta = {}) {
    let peer = this.peers.get(peerId);
    if (!peer) {
      peer = {
        peerId,
        nickname: meta.nickname || "Guest",
        color: meta.color || "#3b82f6",
        muted: Boolean(meta.muted),
        deafened: Boolean(meta.deafened),
        speaking: Boolean(meta.speaking),
        volume: 1.0,
        pc: null,
        pendingCandidates: [],
        audioEl: null,
        audioCtx: null,
        gainNode: null
      };
      this.peers.set(peerId, peer);
    } else {
      if (meta.nickname) peer.nickname = meta.nickname;
      if (meta.color) peer.color = meta.color;
      if (typeof meta.muted === "boolean") peer.muted = meta.muted;
      if (typeof meta.deafened === "boolean") peer.deafened = meta.deafened;
      if (typeof meta.speaking === "boolean") peer.speaking = meta.speaking;
    }
    return peer;
  }

  _attachPeerConnection(peer, isInitiator) {
    if (peer.pc) {
      return peer.pc;
    }

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    peer.pc = pc;

    const streamToSend = this.processedStream || this.localStream;
    if (streamToSend) {
      streamToSend.getTracks().forEach((track) => {
        pc.addTrack(track, streamToSend);
      });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && this.isActive) {
        this.socket.emit("voice_ice_candidate", {
          to: peer.peerId,
          candidate: event.candidate
        });
      }
    };

    pc.ontrack = (event) => {
      const remoteStream = event.streams[0] || new MediaStream([event.track]);
      this._setupRemoteAudio(peer, remoteStream);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this._removePeer(peer.peerId);
        this._emitState();
        this._emitPeers();
      }
    };

    if (isInitiator) {
      this._initiateCall(peer.peerId, pc);
    }

    return pc;
  }

  _setupRemoteAudio(peer, remoteStream) {
    if (peer.audioEl) {
      peer.audioEl.srcObject = remoteStream;
      return;
    }

    // Keep an <audio> element attached so Chromium pulls the WebRTC stream continuously
    const audio = new Audio();
    audio.autoplay = true;
    audio.playsInline = true;
    audio.srcObject = remoteStream;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(remoteStream);
        const gainNode = ctx.createGain();
        gainNode.gain.value = this.isDeafened ? 0 : peer.volume;
        source.connect(gainNode);
        gainNode.connect(ctx.destination);

        // Mute HTMLAudioElement to prevent double audio output
        audio.muted = true;
        peer.audioCtx = ctx;
        peer.gainNode = gainNode;
      } catch {
        audio.muted = this.isDeafened;
        audio.volume = Math.min(1, peer.volume);
      }
    } else {
      audio.muted = this.isDeafened;
      audio.volume = Math.min(1, peer.volume);
    }

    audio.play().catch(() => {});
    peer.audioEl = audio;
  }

  async _initiateCall(peerId, pc) {
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.socket.emit("voice_offer", {
        to: peerId,
        offer: pc.localDescription
      });
    } catch (err) {
      console.error("Error creating voice offer:", err);
    }
  }

  async _flushPendingCandidates(peer) {
    if (!peer.pc || peer.pendingCandidates.length === 0) return;
    const queue = peer.pendingCandidates.splice(0);
    for (const candidate of queue) {
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn("Buffered ICE candidate error:", err);
      }
    }
  }

  _removePeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;

    if (peer.pc) {
      try {
        peer.pc.onicecandidate = null;
        peer.pc.ontrack = null;
        peer.pc.onconnectionstatechange = null;
        peer.pc.close();
      } catch {
        // ignore
      }
    }

    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl = null;
    }

    if (peer.audioCtx) {
      peer.audioCtx.close().catch(() => {});
      peer.audioCtx = null;
    }

    peer.gainNode = null;
    this.peers.delete(peerId);
  }

  syncParticipants(participants) {
    if (!Array.isArray(participants)) return;
    for (const p of participants) {
      const peer = this.peers.get(p.id);
      if (peer) {
        if (p.nickname) peer.nickname = p.nickname;
        if (p.color) peer.color = p.color;
        if (typeof p.muted === "boolean") peer.muted = p.muted;
        if (typeof p.deafened === "boolean") peer.deafened = p.deafened;
        if (typeof p.speaking === "boolean") peer.speaking = p.speaking;
      }
    }
  }

  getPeersList() {
    return Array.from(this.peers.values()).map((p) => ({
      peerId: p.peerId,
      nickname: p.nickname,
      color: p.color,
      muted: p.muted,
      deafened: p.deafened,
      speaking: p.speaking,
      volume: p.volume
    }));
  }

  getState() {
    return {
      isActive: this.isActive,
      isMuted: this.isMuted,
      isDeafened: this.isDeafened,
      isSpeaking: this.isSpeaking,
      noiseSuppressionEnabled: this.noiseSuppressionEnabled,
      peerCount: this.peers.size
    };
  }

  _emitState() {
    this.onStateChange(this.getState());
  }

  _emitPeers() {
    this.onPeersChange(this.getPeersList());
  }
}
